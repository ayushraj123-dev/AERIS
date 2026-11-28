import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type http from 'http';
import { createApp } from '../server/index';
import { getDb, initDatabase, resetDbForTests } from '../server/db';
import { DEFAULT_FAMILY_CONTEXT } from '../shared/defaults';
import { buildRouteUrl, parseLocationRoute } from '../src/lib/routes';

const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function extractCookie(setCookieHeader: string | null): string | null {
  if (!setCookieHeader) return null;
  const part = setCookieHeader.split(';')[0]?.trim();
  return part && part.startsWith('aeris_session=') ? part : null;
}

describe('AERIS Authentication, Profiles, Routing & Data Isolation', () => {
  let server: http.Server;
  let baseUrl = '';
  const prevDbPath = process.env.AERIS_DB_PATH;
  const prevNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    process.env.AERIS_DB_PATH = ':memory:';
    process.env.NODE_ENV = 'test';
    await resetDbForTests();
    await initDatabase();
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3097;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await resetDbForTests();
    if (prevDbPath !== undefined) process.env.AERIS_DB_PATH = prevDbPath;
    else delete process.env.AERIS_DB_PATH;
    if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    else delete process.env.NODE_ENV;
  });

  beforeEach(async () => {
    await resetDbForTests();
    await initDatabase();
  });

  async function api(
    path: string,
    options?: RequestInit & { cookie?: string | null; jsonBody?: unknown }
  ) {
    const headers: Record<string, string> = {};
    if (options?.jsonBody !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options?.cookie) {
      headers.Cookie = options.cookie;
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method: options?.method || (options?.jsonBody !== undefined ? 'POST' : 'GET'),
      headers,
      body: options?.jsonBody !== undefined ? JSON.stringify(options.jsonBody) : undefined,
    });
    const body = await res.json().catch(() => ({}));
    return { res, body, cookie: extractCookie(res.headers.get('set-cookie')) };
  }

  it('parses application routes safely and prevents open redirects', () => {
    expect(parseLocationRoute('/signin', '?redirect=/profile')).toEqual({
      route: 'signin',
      token: null,
      redirectTo: '/profile',
      error: null,
    });
    expect(parseLocationRoute('/signin', '?redirect=//evil.com').redirectTo).toBeNull();
    expect(parseLocationRoute('/reset-password', '?token=abc123')).toEqual({
      route: 'reset-password',
      token: 'abc123',
      redirectTo: null,
      error: null,
    });
    expect(buildRouteUrl('signin', { redirectTo: '/onboarding' })).toBe('/signin?redirect=%2Fonboarding');
    expect(buildRouteUrl('signin', { redirectTo: '//evil.com' })).toBe('/signin');
  });

  it('enforces registration validation and supports registration, verification, session restore, login, and logout', async () => {
    const weak = await api('/api/auth/register', {
      jsonBody: {
        fullName: 'Alice Verma',
        email: 'alice@example.com',
        password: 'short',
        confirmPassword: 'short',
        acceptedTerms: true,
      },
    });
    expect(weak.res.status).toBe(400);

    const reg = await api('/api/auth/register', {
      jsonBody: {
        fullName: 'Alice Verma',
        email: 'alice@example.com',
        password: 'Password123',
        confirmPassword: 'Password123',
        acceptedTerms: true,
      },
    });
    expect(reg.res.status).toBe(201);
    expect(reg.body.user.email).toBe('alice@example.com');
    expect(reg.body.user.id).toMatch(/^usr_/);
    expect(reg.cookie).toBeTruthy();
    expect(reg.body.devVerificationPath).toContain('/verify-email?token=');

    // Duplicate email rejected
    const dup = await api('/api/auth/register', {
      jsonBody: {
        fullName: 'Alice Dup',
        email: 'ALICE@example.com',
        password: 'Password123',
        confirmPassword: 'Password123',
        acceptedTerms: true,
      },
    });
    expect(dup.res.status).toBe(409);

    // Session restoration works with HTTP-only cookie and fails cleanly without cookie
    const restored = await api('/api/auth/session', { cookie: reg.cookie });
    expect(restored.body.authenticated).toBe(true);
    expect(restored.body.user.id).toBe(reg.body.user.id);

    const anon = await api('/api/auth/session');
    expect(anon.body.authenticated).toBe(false);

    // Email verification using issued token
    const verifyToken = new URLSearchParams(reg.body.devVerificationPath.split('?')[1]).get('token');
    const verified = await api('/api/auth/verify-email', {
      jsonBody: { token: verifyToken },
    });
    expect(verified.res.status).toBe(200);
    expect(verified.body.emailVerified).toBe(true);

    // Reusing verification token fails
    const reused = await api('/api/auth/verify-email', {
      jsonBody: { token: verifyToken },
    });
    expect(reused.res.status).toBe(400);

    // Logout revokes session cookie cleanly
    const logout = await api('/api/auth/logout', { method: 'POST', cookie: reg.cookie });
    expect(logout.res.status).toBe(200);

    const afterLogout = await api('/api/profile', { cookie: reg.cookie });
    expect(afterLogout.res.status).toBe(401);

    // Login fails on wrong password and succeeds with valid password
    const badLogin = await api('/api/auth/login', {
      jsonBody: { email: 'alice@example.com', password: 'WrongPassword1' },
    });
    expect(badLogin.res.status).toBe(401);

    const goodLogin = await api('/api/auth/login', {
      jsonBody: { email: 'alice@example.com', password: 'Password123', rememberMe: true },
    });
    expect(goodLogin.res.status).toBe(200);
    expect(goodLogin.cookie).toBeTruthy();
    expect(goodLogin.body.user.emailVerified).toBe(true);
  });

  it('supports password recovery, invalidates old sessions, and rejects expired or reused tokens', async () => {
    const reg = await api('/api/auth/register', {
      jsonBody: {
        fullName: 'Rohan Nair',
        email: 'rohan@example.com',
        password: 'OldPassword1',
        confirmPassword: 'OldPassword1',
        acceptedTerms: true,
      },
    });
    const oldCookie = reg.cookie;

    const forgot = await api('/api/auth/forgot-password', {
      jsonBody: { email: 'rohan@example.com' },
    });
    expect(forgot.res.status).toBe(200);
    expect(forgot.body.devResetPath).toContain('/reset-password?token=');
    const resetToken = new URLSearchParams(forgot.body.devResetPath.split('?')[1]).get('token');

    const reset = await api('/api/auth/reset-password', {
      jsonBody: {
        token: resetToken,
        newPassword: 'NewPassword2',
        confirmPassword: 'NewPassword2',
      },
    });
    expect(reset.res.status).toBe(200);

    // Prior session must be revoked after password reset
    const staleSession = await api('/api/profile', { cookie: oldCookie });
    expect(staleSession.res.status).toBe(401);

    // Reuse reset token fails
    const reused = await api('/api/auth/reset-password', {
      jsonBody: {
        token: resetToken,
        newPassword: 'AnotherPassword3',
        confirmPassword: 'AnotherPassword3',
      },
    });
    expect(reused.res.status).toBe(400);

    // Old password rejected, new password accepted
    const oldLogin = await api('/api/auth/login', {
      jsonBody: { email: 'rohan@example.com', password: 'OldPassword1' },
    });
    expect(oldLogin.res.status).toBe(401);

    const newLogin = await api('/api/auth/login', {
      jsonBody: { email: 'rohan@example.com', password: 'NewPassword2' },
    });
    expect(newLogin.res.status).toBe(200);
  });

  it('persists profile updates, validated avatars, saved locations, onboarding, and module preferences', async () => {
    const reg = await api('/api/auth/register', {
      jsonBody: {
        fullName: 'Maya Kapoor',
        email: 'maya@example.com',
        password: 'Password123',
        confirmPassword: 'Password123',
        acceptedTerms: true,
      },
    });
    const cookie = reg.cookie;

    // Profile & onboarding update
    const patch = await api('/api/profile', {
      method: 'PATCH',
      cookie,
      jsonBody: {
        displayName: 'Dr. Maya K',
        aqiScale: 'eu_aqi',
        temperatureUnit: 'fahrenheit',
        windUnit: 'mph',
        onboardingCompleted: true,
        privacy: {
          allowAiPersonalization: false,
          saveSimulatorHistory: true,
          locationPrecision: 'city',
        },
      },
    });
    expect(patch.res.status).toBe(200);
    expect(patch.body.profile.displayName).toBe('Dr. Maya K');
    expect(patch.body.profile.aqiScale).toBe('eu_aqi');
    expect(patch.body.profile.onboardingCompleted).toBe(true);
    expect(patch.body.profile.privacy.allowAiPersonalization).toBe(false);

    // Avatar validation: SVG rejected, valid PNG accepted, delete cleared
    const badAvatar = await api('/api/profile/avatar', {
      cookie,
      jsonBody: { dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
    });
    expect(badAvatar.res.status).toBe(400);

    const goodAvatar = await api('/api/profile/avatar', {
      cookie,
      jsonBody: { dataUrl: VALID_PNG_DATA_URL },
    });
    expect(goodAvatar.res.status).toBe(200);
    expect(goodAvatar.body.profile.avatarDataUrl).toBe(VALID_PNG_DATA_URL);

    const delAvatar = await api('/api/profile/avatar', { method: 'DELETE', cookie });
    expect(delAvatar.res.status).toBe(200);
    expect(delAvatar.body.profile.avatarDataUrl).toBeNull();

    // Saved locations CRUD + default switch
    const loc1 = await api('/api/locations', {
      cookie,
      jsonBody: {
        name: 'New Delhi',
        region: 'Delhi',
        country: 'India',
        latitude: 28.6139,
        longitude: 77.209,
        timezone: 'Asia/Kolkata',
      },
    });
    expect(loc1.res.status).toBe(201);
    const delhiId = loc1.body.savedLocations[0].id;

    const loc2 = await api('/api/locations', {
      cookie,
      jsonBody: {
        name: 'London',
        region: 'Greater London',
        country: 'United Kingdom',
        latitude: 51.5072,
        longitude: -0.1276,
        timezone: 'Europe/London',
      },
    });
    expect(loc2.body.savedLocations).toHaveLength(2);
    expect(loc2.body.savedLocations.find((l: { name: string }) => l.name === 'London').isDefault).toBe(true);

    const switchDefault = await api(`/api/locations/${delhiId}/default`, {
      method: 'PATCH',
      cookie,
    });
    expect(switchDefault.res.status).toBe(200);
    expect(switchDefault.body.preferredLocation.name).toBe('New Delhi');

    // Module preferences persistence
    const modPrefs = await api('/api/preferences/modules', {
      method: 'PATCH',
      cookie,
      jsonBody: {
        indoor: { defaultRoom: 'kids' },
        planner: { completedBlockIds: ['plan-morning'], completedDate: '2026-11-28' },
      },
    });
    expect(modPrefs.res.status).toBe(200);
    expect(modPrefs.body.modulePreferences.indoor.defaultRoom).toBe('kids');
    expect(modPrefs.body.modulePreferences.planner.completedBlockIds).toEqual(['plan-morning']);
  });

  it('strictly isolates profiles, saved locations, Family Context, and Impact Ledger across users and cleanly deletes accounts', async () => {
    // Unauthenticated boundaries denied
    expect((await api('/api/profile')).res.status).toBe(401);
    expect((await api('/api/locations')).res.status).toBe(401);
    expect((await api('/api/family-context')).res.status).toBe(401);
    expect((await api('/api/ledger')).res.status).toBe(401);
    expect((await api('/api/preferences/modules')).res.status).toBe(401);
    expect((await api('/api/account', { method: 'DELETE', jsonBody: { confirmation: 'DELETE' } })).res.status).toBe(401);

    const userA = await api('/api/auth/register', {
      jsonBody: {
        fullName: 'User Alpha',
        email: 'alpha@example.com',
        password: 'Password123',
        confirmPassword: 'Password123',
        acceptedTerms: true,
      },
    });
    const userB = await api('/api/auth/register', {
      jsonBody: {
        fullName: 'User Beta',
        email: 'beta@example.com',
        password: 'Password123',
        confirmPassword: 'Password123',
        acceptedTerms: true,
      },
    });

    // User A sets private family context, saved location, and ledger item
    await api('/api/family-context', {
      method: 'PUT',
      cookie: userA.cookie,
      jsonBody: {
        ...DEFAULT_FAMILY_CONTEXT,
        householdName: 'Alpha Secret Household',
        notes: 'Alpha medical inhaler note',
      },
    });
    const locA = await api('/api/locations', {
      cookie: userA.cookie,
      jsonBody: {
        name: 'Tokyo',
        country: 'Japan',
        latitude: 35.6762,
        longitude: 139.6503,
        timezone: 'Asia/Tokyo',
      },
    });
    const locAId = locA.body.savedLocations[0].id;

    const ledgerA = await api('/api/ledger', {
      cookie: userA.cookie,
      jsonBody: {
        title: 'Alpha Private HEPA Action',
        category: 'indoor_air',
        notes: 'Private Alpha record',
        exposureNote: 'Bedroom clean-air prep',
      },
    });
    const ledgerAId = ledgerA.body.entry.id;

    // User B tries to read with spoofed userId query/body or access User A's resource IDs
    const spoofedFamily = await api(`/api/family-context?userId=${userA.body.user.id}`, {
      cookie: userB.cookie,
    });
    expect(spoofedFamily.res.status).toBe(200);
    expect(spoofedFamily.body.familyContext.householdName).not.toBe('Alpha Secret Household');

    const crossLocDelete = await api(`/api/locations/${locAId}`, {
      method: 'DELETE',
      cookie: userB.cookie,
    });
    expect(crossLocDelete.res.status).toBe(404);

    const crossLocDefault = await api(`/api/locations/${locAId}/default`, {
      method: 'PATCH',
      cookie: userB.cookie,
    });
    expect(crossLocDefault.res.status).toBe(404);

    const crossLedgerDelete = await api(`/api/ledger/${ledgerAId}`, {
      method: 'DELETE',
      cookie: userB.cookie,
    });
    expect(crossLedgerDelete.res.status).toBe(404);

    const userBLedger = await api('/api/ledger', { cookie: userB.cookie });
    expect(userBLedger.body.ledger).toHaveLength(0);

    // User A still owns all their records intact
    const userALedger = await api('/api/ledger', { cookie: userA.cookie });
    expect(userALedger.body.ledger).toHaveLength(1);
    expect(userALedger.body.ledger[0].title).toBe('Alpha Private HEPA Action');

    // Account deletion validation & cascading purge
    const badDel = await api('/api/account', {
      method: 'DELETE',
      cookie: userA.cookie,
      jsonBody: { confirmation: 'WRONG', currentPassword: 'Password123' },
    });
    expect(badDel.res.status).toBe(400);

    const delOk = await api('/api/account', {
      method: 'DELETE',
      cookie: userA.cookie,
      jsonBody: { confirmation: 'DELETE', currentPassword: 'Password123' },
    });
    expect(delOk.res.status).toBe(200);

    // Cookie revoked + login fails + cascading rows removed
    expect((await api('/api/profile', { cookie: userA.cookie })).res.status).toBe(401);
    expect(
      (
        await api('/api/auth/login', {
          jsonBody: { email: 'alpha@example.com', password: 'Password123' },
        })
      ).res.status
    ).toBe(401);

    const db = await getDb();
    const leftoverLedger = await db.get<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM impact_ledger_entries WHERE user_id = ?',
      [userA.body.user.id]
    );
    expect(Number(leftoverLedger?.cnt ?? 0)).toBe(0);
  });

  it('allows same-origin Render requests and configured CORS origins without 500 errors while blocking untrusted cross-origins', async () => {
    const prevRender = process.env.RENDER_EXTERNAL_URL;
    const prevAppUrl = process.env.APP_BASE_URL;
    const prevCors = process.env.CORS_ORIGIN;
    process.env.RENDER_EXTERNAL_URL = 'https://aeris-inm2.onrender.com/';
    process.env.APP_BASE_URL = 'https://custom-aeris.example.com/';
    process.env.CORS_ORIGIN = 'https://preview1.example.com/, https://preview2.example.com';

    const corsApp = createApp();
    let corsServer!: http.Server;
    const corsBase = await new Promise<string>((resolve) => {
      corsServer = corsApp.listen(0, '127.0.0.1', () => {
        const addr = corsServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3090;
        resolve(`http://127.0.0.1:${port}`);
      });
    });

    try {
      // 1) Same-origin browser request (host matches Origin) even without env vars
      const sameOriginRes = await fetch(`${corsBase}/api/auth/session`, {
        headers: {
          Origin: 'https://any-deployed-host.onrender.com',
          'X-Forwarded-Host': 'any-deployed-host.onrender.com',
        },
      });
      expect(sameOriginRes.status).toBe(200);
      expect(sameOriginRes.headers.get('access-control-allow-origin')).toBe(
        'https://any-deployed-host.onrender.com'
      );
      expect(sameOriginRes.headers.get('access-control-allow-credentials')).toBe('true');

      // 2) Configured RENDER_EXTERNAL_URL & CORS_ORIGIN with trailing slashes normalized
      const renderRes = await fetch(`${corsBase}/api/health`, {
        headers: { Origin: 'https://aeris-inm2.onrender.com' },
      });
      expect(renderRes.status).toBe(200);
      expect(renderRes.headers.get('access-control-allow-origin')).toBe(
        'https://aeris-inm2.onrender.com'
      );

      const commaOriginRes = await fetch(`${corsBase}/api/health`, {
        headers: { Origin: 'https://preview2.example.com' },
      });
      expect(commaOriginRes.status).toBe(200);
      expect(commaOriginRes.headers.get('access-control-allow-origin')).toBe(
        'https://preview2.example.com'
      );

      // 3) Untrusted cross-origin does NOT receive Access-Control-Allow-Origin and does NOT 500
      const evilRes = await fetch(`${corsBase}/api/health`, {
        headers: { Origin: 'https://evil-site.example' },
      });
      expect(evilRes.status).toBe(200);
      expect(evilRes.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      await new Promise<void>((resolve) => corsServer.close(() => resolve()));
      if (prevRender !== undefined) process.env.RENDER_EXTERNAL_URL = prevRender;
      else delete process.env.RENDER_EXTERNAL_URL;
      if (prevAppUrl !== undefined) process.env.APP_BASE_URL = prevAppUrl;
      else delete process.env.APP_BASE_URL;
      if (prevCors !== undefined) process.env.CORS_ORIGIN = prevCors;
      else delete process.env.CORS_ORIGIN;
    }
  });
});
