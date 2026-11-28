import crypto from 'crypto';
import {
  CONTACT_DESTINATION_EMAIL,
  type ContactCategory,
} from '../../shared/contact.js';
import { redactSecrets } from './aiService.js';

export interface ContactSubmissionInput {
  fullName: string;
  email: string;
  category: ContactCategory;
  subject: string;
  message: string;
}

export class ContactServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ContactServiceError';
    this.status = status;
    this.code = code;
  }
}

const DUPLICATE_WINDOW_MS = 60_000;
const recentSubmissionHashes = new Map<string, number>();

export function resetContactServiceForTests(): void {
  recentSubmissionHashes.clear();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildContactEmailContent(
  input: ContactSubmissionInput,
  submittedAtIso: string
): {
  to: string;
  replyTo: string;
  subject: string;
  text: string;
  html: string;
} {
  const safeReplyName = input.fullName.replace(/["<>\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  const replyTo = safeReplyName ? `${safeReplyName} <${input.email}>` : input.email;
  const emailSubject = `[AERIS Contact · ${input.category}] ${input.subject}`;
  const text = [
    'AERIS Contact Submission',
    '========================',
    `From: ${input.fullName} <${input.email}>`,
    `Category: ${input.category}`,
    `Subject: ${input.subject}`,
    `Submitted At: ${submittedAtIso}`,
    '',
    'Message:',
    input.message,
  ].join('\n');

  const escapedMessageHtml = escapeHtml(input.message).replace(/\r?\n/g, '<br />');
  const html = `
<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#EDF2F8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0E1726;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;margin:0 auto;background:#FFFFFF;border:1px solid #D3DCE8;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:20px 24px;background:#0E1726;color:#FFFFFF;">
          <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#38BDF8;font-weight:700;">AERIS Environmental Intelligence</div>
          <h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;">New ${escapeHtml(input.category)}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:20px;font-size:13px;">
            <tr>
              <td style="padding:8px 0;color:#64748B;width:130px;border-bottom:1px solid #E2EAF3;">Sender Name</td>
              <td style="padding:8px 0;color:#0E1726;font-weight:600;border-bottom:1px solid #E2EAF3;">${escapeHtml(input.fullName)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0;color:#64748B;border-bottom:1px solid #E2EAF3;">Reply-To Email</td>
              <td style="padding:8px 0;color:#1D4ED8;font-weight:600;border-bottom:1px solid #E2EAF3;">${escapeHtml(input.email)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0;color:#64748B;border-bottom:1px solid #E2EAF3;">Category</td>
              <td style="padding:8px 0;color:#0E1726;border-bottom:1px solid #E2EAF3;">${escapeHtml(input.category)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0;color:#64748B;border-bottom:1px solid #E2EAF3;">Subject</td>
              <td style="padding:8px 0;color:#0E1726;font-weight:600;border-bottom:1px solid #E2EAF3;">${escapeHtml(input.subject)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0;color:#64748B;border-bottom:1px solid #E2EAF3;">Submitted At</td>
              <td style="padding:8px 0;color:#334155;border-bottom:1px solid #E2EAF3;">${escapeHtml(submittedAtIso)}</td>
            </tr>
          </table>
          <div style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#64748B;font-weight:700;margin-bottom:8px;">Message</div>
          <div style="padding:16px;background:#F7FAFD;border:1px solid #D3DCE8;border-radius:12px;font-size:14px;line-height:1.6;color:#0E1726;">
            ${escapedMessageHtml}
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  return {
    to: CONTACT_DESTINATION_EMAIL,
    replyTo,
    subject: emailSubject,
    text,
    html,
  };
}

function checkAndRecordDuplicate(input: ContactSubmissionInput): void {
  const now = Date.now();
  for (const [k, ts] of recentSubmissionHashes.entries()) {
    if (now - ts >= DUPLICATE_WINDOW_MS) {
      recentSubmissionHashes.delete(k);
    }
  }

  const fingerprint = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        email: input.email,
        category: input.category,
        subject: input.subject,
        message: input.message,
      })
    )
    .digest('hex');

  const lastAt = recentSubmissionHashes.get(fingerprint);
  if (lastAt !== undefined && now - lastAt < DUPLICATE_WINDOW_MS) {
    throw new ContactServiceError(
      'This message was just submitted. Please wait a minute before sending it again.',
      429,
      'DUPLICATE_SUBMISSION'
    );
  }
  recentSubmissionHashes.set(fingerprint, now);
}

/**
 * Delivers a validated contact submission to the fixed AERIS destination via Resend.
 */
export async function sendContactSubmission(input: ContactSubmissionInput): Promise<{
  id: string;
  deliveredAt: string;
}> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new ContactServiceError(
      'Email delivery is not configured on the server yet (missing RESEND_API_KEY). Please configure Resend or use the direct email link.',
      503,
      'EMAIL_SERVICE_UNCONFIGURED'
    );
  }

  checkAndRecordDuplicate(input);

  const submittedAtIso = new Date().toISOString();
  const formatted = buildContactEmailContent(input, submittedAtIso);
  const fromAddress = process.env.EMAIL_FROM?.trim() || 'AERIS <onboarding@resend.dev>';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [formatted.to],
        reply_to: formatted.replyTo,
        subject: formatted.subject,
        html: formatted.html,
        text: formatted.text,
      }),
    });
  } catch (err) {
    const safeMsg = err instanceof Error ? redactSecrets(err.message) : 'Network failure';
    console.warn(`[AERIS Contact] Delivery request failed (${safeMsg}).`);
    throw new ContactServiceError(
      'Unable to reach the email delivery provider right now. Please try again shortly.',
      502,
      'EMAIL_PROVIDER_UNREACHABLE'
    );
  } finally {
    clearTimeout(timer);
  }

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    message?: string;
    error?: string;
  };

  if (!res.ok || !data.id) {
    console.warn(`[AERIS Contact] Email provider rejected submission (HTTP ${res.status}, category=${input.category}).`);
    throw new ContactServiceError(
      'Email delivery was rejected by the mail provider. Verify RESEND_API_KEY and sender domain configuration.',
      502,
      'EMAIL_PROVIDER_REJECTED'
    );
  }

  return {
    id: data.id,
    deliveredAt: submittedAtIso,
  };
}
