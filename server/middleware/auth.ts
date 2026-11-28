import type { NextFunction, Request, Response } from 'express';
import type { AuthUser } from '../../shared/types.js';
import { resolveSessionUser } from '../services/authService.js';

export const SESSION_COOKIE_NAME = 'aeris_session';

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authSessionToken?: string;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function setSessionCookie(
  res: Response,
  token: string,
  maxAgeMs: number,
  req: Request
): void {
  const isSecure =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (process.env.NODE_ENV === 'production' &&
      !req.hostname.includes('localhost') &&
      req.hostname !== '127.0.0.1');

  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isSecure),
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
}

/**
 * Attaches the validated authenticated user (if a valid HTTP-only session cookie is present).
 */
export async function attachSessionUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      const user = await resolveSessionUser(token);
      if (user) {
        req.authUser = user;
        req.authSessionToken = token;
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Enforces an authenticated session derived exclusively from the server-validated cookie.
 */
export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      const user = await resolveSessionUser(token);
      if (user) {
        req.authUser = user;
        req.authSessionToken = token;
        next();
        return;
      }
    }
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
  } catch (err) {
    next(err);
  }
}
