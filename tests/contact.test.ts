import { beforeEach, describe, expect, it, vi } from 'vitest';
import type http from 'http';
import { createApp } from '../server/index';
import { initDatabase, resetDbForTests } from '../server/db';
import {
  buildContactEmailContent,
  resetContactServiceForTests,
} from '../server/services/contactService';
import { CONTACT_DESTINATION_EMAIL } from '../shared/contact';

function extractCookie(setCookieHeader: string | null): string | null {
  if (!setCookieHeader) return null;
  const part = setCookieHeader.split(';')[0]?.trim();
  return part && part.startsWith('aeris_session=') ? part : null;
}

async function withAuthenticatedContactServer(
  fn: (ctx: {
    baseUrl: string;
    cookie: string;
    userEmail: string;
    userName: string;
    postContact: (
      body: unknown,
      overrideCookie?: string | null
    ) => Promise<{ res: Response; json: Record<string, unknown> }>;
  }) => Promise<void>
) {
  const prevDbPath = process.env.AERIS_DB_PATH;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.AERIS_DB_PATH = ':memory:';
  process.env.NODE_ENV = 'test';
  await resetDbForTests();
  await initDatabase();

  const app = createApp();
  let server!: http.Server;
  const baseUrl = await new Promise<string>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3095;
      resolve(`http://127.0.0.1:${port}`);
    });
  });

  const userEmail = 'karan.verified@example.com';
  const userName = 'Karan Mehta';
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: userName,
      email: userEmail,
      password: 'Password123',
      confirmPassword: 'Password123',
      acceptedTerms: true,
    }),
  });
  const cookie = extractCookie(regRes.headers.get('set-cookie')) || '';

  async function postContact(body: unknown, overrideCookie: string | null = cookie) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (overrideCookie) headers.Cookie = overrideCookie;
    const res = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { res, json };
  }

  try {
    await fn({ baseUrl, cookie, userEmail, userName, postContact });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await resetDbForTests();
    if (prevDbPath !== undefined) process.env.AERIS_DB_PATH = prevDbPath;
    else delete process.env.AERIS_DB_PATH;
    if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    else delete process.env.NODE_ENV;
  }
}

describe('AERIS Authenticated Contact Us & Resend Delivery', () => {
  beforeEach(() => {
    resetContactServiceForTests();
  });

  it('formats contact emails with named Reply-To, escaped HTML, and fixed destination', () => {
    const formatted = buildContactEmailContent(
      {
        fullName: 'Aarav "Admin" <Test>',
        email: 'aarav@example.com',
        category: 'Bug Report',
        subject: 'AQI chart tooltip <script>',
        message: 'Line 1 <img src=x onerror=alert(1)>\nLine 2 details.',
      },
      '2026-11-28T17:30:00.000Z'
    );

    expect(formatted.to).toBe(CONTACT_DESTINATION_EMAIL);
    expect(formatted.replyTo).toBe('Aarav Admin Test <aarav@example.com>');
    expect(formatted.subject).toBe('[AERIS Contact · Bug Report] AQI chart tooltip <script>');
    expect(formatted.text).toContain('Aarav "Admin" <Test>');
    expect(formatted.text).toContain('2026-11-28T17:30:00.000Z');
    expect(formatted.html).not.toContain('<script>');
    expect(formatted.html).toContain('&lt;script&gt;');
    expect(formatted.html).toContain('&lt;img src=x onerror=alert(1)&gt;<br />Line 2 details.');
  });

  it('requires authentication, blocks email spoofing, and validates inputs & honeypot trap', async () => {
    await withAuthenticatedContactServer(async ({ postContact }) => {
      // Unauthenticated request denied
      const anon = await postContact(
        {
          category: 'General Inquiry',
          subject: 'Hello AERIS',
          message: 'Trying to send without signing into an account.',
        },
        null
      );
      expect(anon.res.status).toBe(401);

      // Spoofed email differing from authenticated session rejected (403)
      const spoofed = await postContact({
        email: 'victim@example.com',
        category: 'General Inquiry',
        subject: 'Spoof attempt',
        message: 'Trying to spoof another user email in the contact form.',
      });
      expect(spoofed.res.status).toBe(403);

      // Validation errors
      const tooShort = await postContact({
        category: 'General Inquiry',
        subject: 'Hi',
        message: 'Too short',
      });
      expect(tooShort.res.status).toBe(400);

      const tooLong = await postContact({
        category: 'Feedback',
        subject: 'Valid subject',
        message: 'x'.repeat(3005),
      });
      expect(tooLong.res.status).toBe(400);

      const honeypotBot = await postContact({
        category: 'Other',
        subject: 'Buy links',
        message: 'Automated spam message trying to submit the contact form.',
        website: 'https://spam.example.com',
      });
      expect(honeypotBot.res.status).toBe(400);
    });
  });

  it('never simulates success when RESEND_API_KEY is missing and handles Resend rejection safely', async () => {
    await withAuthenticatedContactServer(async ({ baseUrl, postContact }) => {
      const prevKey = process.env.RESEND_API_KEY;
      const prevFetch = globalThis.fetch;
      delete process.env.RESEND_API_KEY;

      try {
        const unconfigured = await postContact({
          category: 'Feature Request',
          subject: 'Add pollen forecast layer',
          message: 'Would love to see seasonal pollen alongside PM2.5 and ozone!',
        });
        expect(unconfigured.res.status).toBe(503);
        expect(unconfigured.json.code).toBe('EMAIL_SERVICE_UNCONFIGURED');

        process.env.RESEND_API_KEY = 're_test_key_secret_123';
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.startsWith(baseUrl)) {
            return prevFetch(input, init);
          }
          return new Response(JSON.stringify({ message: 'Domain not verified' }), { status: 422 });
        }) as typeof fetch;

        const rejected = await postContact({
          category: 'Feature Request',
          subject: 'Add pollen forecast layer',
          message: 'Would love to see seasonal pollen alongside PM2.5 and ozone!',
        });
        expect(rejected.res.status).toBe(502);
        expect(rejected.json.code).toBe('EMAIL_PROVIDER_REJECTED');
        expect(JSON.stringify(rejected.json)).not.toContain('re_test_key_secret_123');
      } finally {
        globalThis.fetch = prevFetch;
        if (prevKey !== undefined) process.env.RESEND_API_KEY = prevKey;
        else delete process.env.RESEND_API_KEY;
      }
    });
  });

  it('derives sender identity from session, sets Resend reply_to & EMAIL_FROM, blocks duplicates, and enforces rate limits', async () => {
    await withAuthenticatedContactServer(async ({ baseUrl, userEmail, userName, postContact }) => {
      const prevKey = process.env.RESEND_API_KEY;
      const prevFrom = process.env.EMAIL_FROM;
      const prevFetch = globalThis.fetch;
      process.env.RESEND_API_KEY = 're_test_live_mock_key';
      process.env.EMAIL_FROM = 'AERIS <onboarding@resend.dev>';

      const capturedPayloads: Array<Record<string, unknown>> = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith(baseUrl)) {
          return prevFetch(input, init);
        }
        capturedPayloads.push(JSON.parse(String(init?.body || '{}')));
        return new Response(JSON.stringify({ id: `email_${capturedPayloads.length}` }), {
          status: 200,
        });
      }) as typeof fetch;

      try {
        // Valid authenticated submission without passing email/fullName in body (derived from session!)
        const validPayload = {
          category: 'Data Accuracy Issue',
          subject: 'Jaipur station offset check',
          message: 'Checking why Sanganer Tehsil shows modeled CAMS instead of Delhi station.',
          to: 'attacker@evil.example',
        };
        const ok = await postContact(validPayload);
        expect(ok.res.status).toBe(200);
        expect(ok.json.success).toBe(true);
        expect(ok.json.id).toBe('email_1');
        expect(ok.json.replyTo).toBe(userEmail);
        expect(capturedPayloads).toHaveLength(1);
        expect(capturedPayloads[0].to).toEqual([CONTACT_DESTINATION_EMAIL]);
        expect(capturedPayloads[0].reply_to).toBe(`${userName} <${userEmail}>`);
        expect(capturedPayloads[0].from).toBe('AERIS <onboarding@resend.dev>');

        // Duplicate identical submission within 60s -> blocked (429), Resend NOT called again
        const dup = await postContact(validPayload);
        expect(dup.res.status).toBe(429);
        expect(dup.json.code).toBe('DUPLICATE_SUBMISSION');
        expect(capturedPayloads).toHaveLength(1);

        // Rate limit enforcement: 5 requests per 15 min window (2 calls used above, 3 more succeed, 6th returns 429)
        for (let i = 0; i < 3; i += 1) {
          const res = await postContact({
            ...validPayload,
            subject: `Unique subject ${i}`,
          });
          expect(res.res.status).toBe(200);
        }
        const rateLimited = await postContact({
          ...validPayload,
          subject: 'One request too many',
        });
        expect(rateLimited.res.status).toBe(429);
        expect(rateLimited.res.headers.get('Retry-After')).toBeTruthy();
      } finally {
        globalThis.fetch = prevFetch;
        if (prevKey !== undefined) process.env.RESEND_API_KEY = prevKey;
        else delete process.env.RESEND_API_KEY;
        if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
        else delete process.env.EMAIL_FROM;
      }
    });
  });
});
