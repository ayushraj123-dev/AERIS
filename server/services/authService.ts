import crypto from 'crypto';
import type {
  ActionLedgerEntry,
  AuthProvidersInfo,
  AuthSessionBundle,
  AuthUser,
  FamilyContextProfile,
  LocationInfo,
  SavedLocation,
  UserModulePreferences,
  UserProfile,
} from '../../shared/types.js';
import {
  DEFAULT_FAMILY_CONTEXT,
  DEFAULT_MODULE_PREFERENCES,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_PRIVACY_PREFERENCES,
} from '../../shared/defaults.js';
import { getDb, withTransaction } from '../db.js';
import { redactSecrets } from './aiService.js';

const SESSION_SHORT_MS = 24 * 60 * 60 * 1000; // 1 day
const SESSION_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_AVATAR_BYTES = 256 * 1024;
const MAX_SAVED_LOCATIONS = 20;

export class AuthServiceError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AuthServiceError';
    this.status = status;
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const norm = normalizeEmail(email);
  return norm.length >= 5 && norm.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm);
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Password must be at most 128 characters.' };
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return { valid: false, reason: 'Password must include at least one letter and one number.' };
  }
  return { valid: true };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function validateAvatarDataUrl(dataUrl: unknown): string {
  if (typeof dataUrl !== 'string') {
    throw new AuthServiceError('Avatar payload must be an image data URL.', 400);
  }
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new AuthServiceError('Avatar must be a valid PNG, JPEG, or WebP image.', 400);
  }
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) {
    throw new AuthServiceError('Avatar image must be 256 KB or smaller.', 400);
  }

  const isPng =
    mime === 'image/png' &&
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpeg = mime === 'image/jpeg' && buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8;
  const isWebp =
    mime === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!isPng && !isJpeg && !isWebp) {
    throw new AuthServiceError('Image signature does not match declared PNG/JPEG/WebP format.', 400);
  }
  return `data:${mime};base64,${match[2]}`;
}

export function getAuthProvidersInfo(): AuthProvidersInfo {
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
  const emailDeliveryEnabled = Boolean(process.env.RESEND_API_KEY?.trim());
  return { googleEnabled, emailDeliveryEnabled };
}

function getAppBaseUrl(): string {
  const configured = process.env.APP_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  return 'http://localhost:5173';
}

async function deliverAuthEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ delivered: boolean }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { delivered: false };
  }
  const from = process.env.EMAIL_FROM?.trim() || 'AERIS <onboarding@resend.dev>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
    return { delivered: res.ok };
  } catch (err) {
    const msg = err instanceof Error ? redactSecrets(err.message) : 'Email delivery error';
    console.warn(`[AERIS Auth] Failed to send email (${msg}).`);
    return { delivered: false };
  }
}

function createSessionForUser(
  userId: string,
  rememberMe: boolean
): { token: string; maxAgeMs: number } {
  const db = getDb();
  const now = new Date();
  const maxAgeMs = rememberMe ? SESSION_REMEMBER_MS : SESSION_SHORT_MS;
  const expiresAt = new Date(now.getTime() + maxAgeMs).toISOString();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const sessionId = `ses_${crypto.randomUUID()}`;

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, remember_me, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    userId,
    sha256Hex(rawToken),
    rememberMe ? 1 : 0,
    expiresAt,
    now.toISOString(),
    now.toISOString()
  );

  // Opportunistic expired session cleanup
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());

  return { token: rawToken, maxAgeMs };
}

function createOneTimeToken(
  userId: string,
  purpose: 'email_verify' | 'password_reset',
  ttlMs: number
): string {
  const db = getDb();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  const rawToken = crypto.randomBytes(32).toString('base64url');

  // Invalidate previous unused tokens for same user + purpose to avoid token accumulation
  db.prepare(
    `UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL`
  ).run(now.toISOString(), userId, purpose);

  db.prepare(
    `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`
  ).run(`tok_${crypto.randomUUID()}`, userId, purpose, sha256Hex(rawToken), expiresAt, now.toISOString());

  return rawToken;
}

export function resolveSessionUser(rawToken: string): AuthUser | null {
  if (!rawToken) return null;
  const db = getDb();
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.password_hash, u.google_sub, u.email_verified, u.created_at, s.id AS session_id
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(sha256Hex(rawToken), nowIso) as
    | {
        id: string;
        email: string;
        full_name: string;
        password_hash: string | null;
        google_sub: string | null;
        email_verified: number;
        created_at: string;
        session_id: string;
      }
    | undefined;

  if (!row) return null;

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(nowIso, row.session_id);

  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    emailVerified: Boolean(row.email_verified),
    hasPassword: Boolean(row.password_hash),
    hasGoogleLinked: Boolean(row.google_sub),
    createdAt: row.created_at,
  };
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getUserBundle(userId: string): AuthSessionBundle {
  const db = getDb();

  const userRow = db
    .prepare(
      `SELECT id, email, full_name, password_hash, google_sub, email_verified, created_at
       FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: string;
        email: string;
        full_name: string;
        password_hash: string | null;
        google_sub: string | null;
        email_verified: number;
        created_at: string;
      }
    | undefined;

  if (!userRow) {
    throw new AuthServiceError('User account not found.', 404);
  }

  const profileRow = db
    .prepare('SELECT * FROM profiles WHERE user_id = ?')
    .get(userId) as
    | {
        user_id: string;
        display_name: string;
        avatar_data_url: string | null;
        preferred_location_json: string | null;
        aqi_scale: 'us_aqi' | 'eu_aqi';
        temperature_unit: 'celsius' | 'fahrenheit';
        wind_unit: 'kmh' | 'mph';
        theme_preference: 'kinetic_light' | 'high_contrast';
        notifications_json: string;
        privacy_json: string;
        onboarding_completed: number;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  const locationRows = db
    .prepare(
      `SELECT id, name, region, country, latitude, longitude, timezone, location_source, is_default, created_at
       FROM saved_locations WHERE user_id = ? ORDER BY is_default DESC, created_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    name: string;
    region: string | null;
    country: string;
    latitude: number;
    longitude: number;
    timezone: string;
    location_source: string | null;
    is_default: number;
    created_at: string;
  }>;

  const familyRow = db
    .prepare('SELECT data_json FROM family_contexts WHERE user_id = ?')
    .get(userId) as { data_json: string } | undefined;

  const ledgerRows = db
    .prepare(
      `SELECT id, timestamp, title, category, notes, transport_comparison_json, exposure_note
       FROM impact_ledger_entries WHERE user_id = ? ORDER BY timestamp DESC`
    )
    .all(userId) as Array<{
    id: string;
    timestamp: string;
    title: string;
    category: ActionLedgerEntry['category'];
    notes: string;
    transport_comparison_json: string | null;
    exposure_note: string;
  }>;

  const modRow = db
    .prepare(
      'SELECT planner_prefs_json, simulator_prefs_json, indoor_prefs_json FROM user_module_preferences WHERE user_id = ?'
    )
    .get(userId) as
    | {
        planner_prefs_json: string;
        simulator_prefs_json: string;
        indoor_prefs_json: string;
      }
    | undefined;

  const user: AuthUser = {
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    emailVerified: Boolean(userRow.email_verified),
    hasPassword: Boolean(userRow.password_hash),
    hasGoogleLinked: Boolean(userRow.google_sub),
    createdAt: userRow.created_at,
  };

  const profile: UserProfile = profileRow
    ? {
        userId: profileRow.user_id,
        displayName: profileRow.display_name,
        avatarDataUrl: profileRow.avatar_data_url,
        preferredLocation: parseJsonSafe<LocationInfo | null>(profileRow.preferred_location_json, null),
        aqiScale: profileRow.aqi_scale,
        temperatureUnit: profileRow.temperature_unit,
        windUnit: profileRow.wind_unit,
        themePreference: profileRow.theme_preference,
        notifications: parseJsonSafe(profileRow.notifications_json, DEFAULT_NOTIFICATION_PREFERENCES),
        privacy: parseJsonSafe(profileRow.privacy_json, DEFAULT_PRIVACY_PREFERENCES),
        onboardingCompleted: Boolean(profileRow.onboarding_completed),
        createdAt: profileRow.created_at,
        updatedAt: profileRow.updated_at,
      }
    : {
        userId,
        displayName: userRow.full_name,
        avatarDataUrl: null,
        preferredLocation: null,
        aqiScale: 'us_aqi',
        temperatureUnit: 'celsius',
        windUnit: 'kmh',
        themePreference: 'kinetic_light',
        notifications: DEFAULT_NOTIFICATION_PREFERENCES,
        privacy: DEFAULT_PRIVACY_PREFERENCES,
        onboardingCompleted: false,
        createdAt: userRow.created_at,
        updatedAt: userRow.created_at,
      };

  const savedLocations: SavedLocation[] = locationRows.map((row) => ({
    id: row.id,
    name: row.name,
    region: row.region ?? undefined,
    country: row.country,
    latitude: row.latitude,
    longitude: row.longitude,
    timezone: row.timezone,
    locationSource: (row.location_source as LocationInfo['locationSource']) ?? undefined,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
  }));

  const familyContext = familyRow
    ? parseJsonSafe<FamilyContextProfile>(familyRow.data_json, DEFAULT_FAMILY_CONTEXT)
    : DEFAULT_FAMILY_CONTEXT;

  const ledger: ActionLedgerEntry[] = ledgerRows.map((row) => ({
    id: row.id,
    timestamp: row.timestamp,
    title: row.title,
    category: row.category,
    notes: row.notes,
    transportComparison: parseJsonSafe(row.transport_comparison_json, undefined),
    exposureNote: row.exposure_note,
  }));

  const modulePreferences: UserModulePreferences = modRow
    ? {
        planner: parseJsonSafe(modRow.planner_prefs_json, DEFAULT_MODULE_PREFERENCES.planner),
        simulator: parseJsonSafe(modRow.simulator_prefs_json, DEFAULT_MODULE_PREFERENCES.simulator),
        indoor: parseJsonSafe(modRow.indoor_prefs_json, DEFAULT_MODULE_PREFERENCES.indoor),
      }
    : DEFAULT_MODULE_PREFERENCES;

  return {
    authenticated: true,
    user,
    profile,
    savedLocations,
    familyContext,
    ledger,
    modulePreferences,
  };
}

export async function registerUser(params: {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptedTerms: boolean;
}): Promise<{
  bundle: AuthSessionBundle;
  session: { token: string; maxAgeMs: number };
  verificationDelivered: boolean;
  devVerificationPath?: string;
}> {
  const fullName = params.fullName?.trim();
  if (!fullName || fullName.length < 2 || fullName.length > 80) {
    throw new AuthServiceError('Please enter your full name (2–80 characters).', 400);
  }
  if (!isValidEmail(params.email || '')) {
    throw new AuthServiceError('Please provide a valid email address.', 400);
  }
  const passCheck = validatePasswordStrength(params.password);
  if (!passCheck.valid) {
    throw new AuthServiceError(passCheck.reason || 'Invalid password.', 400);
  }
  if (params.password !== params.confirmPassword) {
    throw new AuthServiceError('Password confirmation does not match.', 400);
  }
  if (!params.acceptedTerms) {
    throw new AuthServiceError('Please acknowledge the privacy and usage terms to continue.', 400);
  }

  const email = normalizeEmail(params.email);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    throw new AuthServiceError('An account with this email already exists.', 409);
  }

  const userId = `usr_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const passwordHash = hashPassword(params.password);

  withTransaction((tx) => {
    tx.prepare(
      `INSERT INTO users (id, email, password_hash, full_name, google_sub, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, 0, ?, ?)`
    ).run(userId, email, passwordHash, fullName, nowIso, nowIso);

    tx.prepare(
      `INSERT INTO profiles (
        user_id, display_name, avatar_data_url, preferred_location_json,
        aqi_scale, temperature_unit, wind_unit, theme_preference,
        notifications_json, privacy_json, onboarding_completed, created_at, updated_at
      ) VALUES (?, ?, NULL, NULL, 'us_aqi', 'celsius', 'kmh', 'kinetic_light', ?, ?, 0, ?, ?)`
    ).run(
      userId,
      fullName,
      JSON.stringify(DEFAULT_NOTIFICATION_PREFERENCES),
      JSON.stringify(DEFAULT_PRIVACY_PREFERENCES),
      nowIso,
      nowIso
    );

    tx.prepare(
      `INSERT INTO family_contexts (user_id, data_json, updated_at) VALUES (?, ?, ?)`
    ).run(
      userId,
      JSON.stringify({ ...DEFAULT_FAMILY_CONTEXT, householdName: `${fullName.split(' ')[0]}'s Household` }),
      nowIso
    );

    tx.prepare(
      `INSERT INTO user_module_preferences (user_id, planner_prefs_json, simulator_prefs_json, indoor_prefs_json, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      userId,
      JSON.stringify(DEFAULT_MODULE_PREFERENCES.planner),
      JSON.stringify(DEFAULT_MODULE_PREFERENCES.simulator),
      JSON.stringify(DEFAULT_MODULE_PREFERENCES.indoor),
      nowIso
    );
  });

  const verifyToken = createOneTimeToken(userId, 'email_verify', VERIFY_TOKEN_TTL_MS);
  const verifyPath = `/verify-email?token=${encodeURIComponent(verifyToken)}`;
  const verifyUrl = `${getAppBaseUrl()}${verifyPath}`;

  const emailResult = await deliverAuthEmail({
    to: email,
    subject: 'Verify your AERIS account email',
    text: `Welcome to AERIS, ${fullName}. Verify your email using this link: ${verifyUrl}`,
    html: `<p>Welcome to AERIS, <strong>${fullName}</strong>.</p><p><a href="${verifyUrl}">Verify your email address</a></p>`,
  });

  const session = createSessionForUser(userId, true);
  const bundle = getUserBundle(userId);

  return {
    bundle,
    session,
    verificationDelivered: emailResult.delivered,
    ...(process.env.NODE_ENV !== 'production' && !emailResult.delivered
      ? { devVerificationPath: verifyPath }
      : {}),
  };
}

export function loginUser(params: {
  email: string;
  password: string;
  rememberMe?: boolean;
}): {
  bundle: AuthSessionBundle;
  session: { token: string; maxAgeMs: number };
} {
  if (!isValidEmail(params.email || '')) {
    throw new AuthServiceError('Please enter a valid email address.', 400);
  }
  if (!params.password) {
    throw new AuthServiceError('Password is required.', 400);
  }

  const email = normalizeEmail(params.email);
  const db = getDb();
  const userRow = db
    .prepare('SELECT id, password_hash FROM users WHERE email = ?')
    .get(email) as { id: string; password_hash: string | null } | undefined;

  if (!userRow || !userRow.password_hash) {
    throw new AuthServiceError('Invalid email or password.', 401);
  }

  if (!verifyPassword(params.password, userRow.password_hash)) {
    throw new AuthServiceError('Invalid email or password.', 401);
  }

  const session = createSessionForUser(userRow.id, params.rememberMe !== false);
  const bundle = getUserBundle(userRow.id);
  return { bundle, session };
}

export function logoutSession(rawToken: string | undefined): void {
  if (!rawToken) return;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(rawToken));
}

export async function requestPasswordReset(emailRaw: string): Promise<{
  message: string;
  delivered: boolean;
  devResetPath?: string;
}> {
  if (!isValidEmail(emailRaw || '')) {
    throw new AuthServiceError('Please enter a valid email address.', 400);
  }
  const email = normalizeEmail(emailRaw);
  const db = getDb();
  const userRow = db
    .prepare('SELECT id, full_name FROM users WHERE email = ?')
    .get(email) as { id: string; full_name: string } | undefined;

  const genericMessage =
    'If an account matches that email, password recovery instructions have been prepared.';

  if (!userRow) {
    return { message: genericMessage, delivered: false };
  }

  const resetToken = createOneTimeToken(userRow.id, 'password_reset', RESET_TOKEN_TTL_MS);
  const resetPath = `/reset-password?token=${encodeURIComponent(resetToken)}`;
  const resetUrl = `${getAppBaseUrl()}${resetPath}`;

  const delivery = await deliverAuthEmail({
    to: email,
    subject: 'AERIS password reset instructions',
    text: `Hello ${userRow.full_name}, reset your AERIS password within 15 minutes: ${resetUrl}`,
    html: `<p>Hello ${userRow.full_name},</p><p><a href="${resetUrl}">Reset your AERIS password</a> (expires in 15 minutes).</p>`,
  });

  return {
    message: genericMessage,
    delivered: delivery.delivered,
    ...(process.env.NODE_ENV !== 'production' && !delivery.delivered
      ? { devResetPath: resetPath }
      : {}),
  };
}

export function resetPasswordWithToken(params: {
  token: string;
  newPassword: string;
  confirmPassword: string;
}): void {
  const rawToken = params.token?.trim();
  if (!rawToken) {
    throw new AuthServiceError('Recovery token is required.', 400);
  }
  const passCheck = validatePasswordStrength(params.newPassword);
  if (!passCheck.valid) {
    throw new AuthServiceError(passCheck.reason || 'Invalid password.', 400);
  }
  if (params.newPassword !== params.confirmPassword) {
    throw new AuthServiceError('Password confirmation does not match.', 400);
  }

  const db = getDb();
  const nowIso = new Date().toISOString();
  const tokenHash = sha256Hex(rawToken);
  const tokenRow = db
    .prepare(
      `SELECT id, user_id, expires_at, used_at FROM auth_tokens
       WHERE token_hash = ? AND purpose = 'password_reset'`
    )
    .get(tokenHash) as
    | { id: string; user_id: string; expires_at: string; used_at: string | null }
    | undefined;

  if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= nowIso) {
    throw new AuthServiceError('This password recovery link is invalid or has expired.', 400);
  }

  const nextHash = hashPassword(params.newPassword);
  withTransaction((tx) => {
    tx.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      nextHash,
      nowIso,
      tokenRow.user_id
    );
    tx.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').run(nowIso, tokenRow.id);
    // Revoke all active sessions on password reset
    tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(tokenRow.user_id);
  });
}

export function verifyEmailWithToken(rawToken: string): { emailVerified: boolean; email: string } {
  const token = rawToken?.trim();
  if (!token) {
    throw new AuthServiceError('Verification token is required.', 400);
  }
  const db = getDb();
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email
       FROM auth_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.purpose = 'email_verify'`
    )
    .get(sha256Hex(token)) as
    | { id: string; user_id: string; expires_at: string; used_at: string | null; email: string }
    | undefined;

  if (!row || row.used_at !== null || row.expires_at <= nowIso) {
    throw new AuthServiceError('Verification link is invalid or has expired.', 400);
  }

  withTransaction((tx) => {
    tx.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(
      nowIso,
      row.user_id
    );
    tx.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').run(nowIso, row.id);
  });

  return { emailVerified: true, email: row.email };
}

export async function resendVerificationForUser(userId: string): Promise<{
  delivered: boolean;
  devVerificationPath?: string;
}> {
  const db = getDb();
  const row = db
    .prepare('SELECT email, full_name, email_verified FROM users WHERE id = ?')
    .get(userId) as { email: string; full_name: string; email_verified: number } | undefined;

  if (!row) throw new AuthServiceError('Account not found.', 404);
  if (row.email_verified) {
    return { delivered: false };
  }
  const verifyToken = createOneTimeToken(userId, 'email_verify', VERIFY_TOKEN_TTL_MS);
  const verifyPath = `/verify-email?token=${encodeURIComponent(verifyToken)}`;
  const verifyUrl = `${getAppBaseUrl()}${verifyPath}`;

  const delivery = await deliverAuthEmail({
    to: row.email,
    subject: 'Verify your AERIS account email',
    text: `Verify your AERIS email: ${verifyUrl}`,
    html: `<p><a href="${verifyUrl}">Verify your AERIS email address</a></p>`,
  });

  return {
    delivered: delivery.delivered,
    ...(process.env.NODE_ENV !== 'production' && !delivery.delivered
      ? { devVerificationPath: verifyPath }
      : {}),
  };
}

export function updateUserProfile(
  userId: string,
  updates: Partial<{
    displayName: string;
    preferredLocation: LocationInfo | null;
    aqiScale: 'us_aqi' | 'eu_aqi';
    temperatureUnit: 'celsius' | 'fahrenheit';
    windUnit: 'kmh' | 'mph';
    themePreference: 'kinetic_light' | 'high_contrast';
    notifications: UserProfile['notifications'];
    privacy: UserProfile['privacy'];
    onboardingCompleted: boolean;
  }>
): UserProfile {
  const db = getDb();
  const current = getUserBundle(userId).profile;
  const nowIso = new Date().toISOString();

  const displayName =
    updates.displayName !== undefined ? updates.displayName.trim() : current.displayName;
  if (!displayName || displayName.length < 2 || displayName.length > 80) {
    throw new AuthServiceError('Display name must be between 2 and 80 characters.', 400);
  }

  const aqiScale =
    updates.aqiScale === 'us_aqi' || updates.aqiScale === 'eu_aqi'
      ? updates.aqiScale
      : current.aqiScale;
  const temperatureUnit =
    updates.temperatureUnit === 'celsius' || updates.temperatureUnit === 'fahrenheit'
      ? updates.temperatureUnit
      : current.temperatureUnit;
  const windUnit =
    updates.windUnit === 'kmh' || updates.windUnit === 'mph'
      ? updates.windUnit
      : current.windUnit;
  const themePreference =
    updates.themePreference === 'kinetic_light' || updates.themePreference === 'high_contrast'
      ? updates.themePreference
      : current.themePreference;

  const preferredLocation =
    updates.preferredLocation !== undefined ? updates.preferredLocation : current.preferredLocation;

  const notifications = updates.notifications
    ? {
        emailAlertsEnabled: Boolean(updates.notifications.emailAlertsEnabled),
        aqiThreshold: Math.max(50, Math.min(300, Number(updates.notifications.aqiThreshold) || 150)),
        dailyBriefingDigest: Boolean(updates.notifications.dailyBriefingDigest),
      }
    : current.notifications;

  const privacy = updates.privacy
    ? {
        allowAiPersonalization: Boolean(updates.privacy.allowAiPersonalization),
        saveSimulatorHistory: Boolean(updates.privacy.saveSimulatorHistory),
        locationPrecision:
          updates.privacy.locationPrecision === 'exact' ? ('exact' as const) : ('city' as const),
      }
    : current.privacy;

  const onboardingCompleted =
    updates.onboardingCompleted !== undefined
      ? Boolean(updates.onboardingCompleted)
      : current.onboardingCompleted;

  db.prepare(
    `UPDATE profiles
     SET display_name = ?, preferred_location_json = ?, aqi_scale = ?, temperature_unit = ?,
         wind_unit = ?, theme_preference = ?, notifications_json = ?, privacy_json = ?,
         onboarding_completed = ?, updated_at = ?
     WHERE user_id = ?`
  ).run(
    displayName,
    preferredLocation ? JSON.stringify(preferredLocation) : null,
    aqiScale,
    temperatureUnit,
    windUnit,
    themePreference,
    JSON.stringify(notifications),
    JSON.stringify(privacy),
    onboardingCompleted ? 1 : 0,
    nowIso,
    userId
  );

  return getUserBundle(userId).profile;
}

export function updateUserAvatar(userId: string, dataUrl: string | null): UserProfile {
  const db = getDb();
  const validated = dataUrl === null ? null : validateAvatarDataUrl(dataUrl);
  const nowIso = new Date().toISOString();
  db.prepare('UPDATE profiles SET avatar_data_url = ?, updated_at = ? WHERE user_id = ?').run(
    validated,
    nowIso,
    userId
  );
  return getUserBundle(userId).profile;
}

export function changeUserPassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  currentSessionToken?: string;
}): { session: { token: string; maxAgeMs: number } } {
  const db = getDb();
  const userRow = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(params.userId) as { password_hash: string | null } | undefined;

  if (!userRow) {
    throw new AuthServiceError('User account not found.', 404);
  }
  if (userRow.password_hash && !verifyPassword(params.currentPassword, userRow.password_hash)) {
    throw new AuthServiceError('Current password is incorrect.', 401);
  }
  const strength = validatePasswordStrength(params.newPassword);
  if (!strength.valid) {
    throw new AuthServiceError(strength.reason || 'Invalid new password.', 400);
  }
  if (params.newPassword !== params.confirmPassword) {
    throw new AuthServiceError('Password confirmation does not match.', 400);
  }

  const nowIso = new Date().toISOString();
  const nextHash = hashPassword(params.newPassword);

  withTransaction((tx) => {
    tx.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      nextHash,
      nowIso,
      params.userId
    );
    tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(params.userId);
  });

  const session = createSessionForUser(params.userId, true);
  return { session };
}

export function deleteUserAccount(params: {
  userId: string;
  confirmation: string;
  currentPassword?: string;
}): void {
  if (params.confirmation?.trim() !== 'DELETE') {
    throw new AuthServiceError('Type DELETE to permanently confirm account deletion.', 400);
  }
  const db = getDb();
  const userRow = db
    .prepare('SELECT id, password_hash FROM users WHERE id = ?')
    .get(params.userId) as { id: string; password_hash: string | null } | undefined;

  if (!userRow) {
    throw new AuthServiceError('User account not found.', 404);
  }
  if (userRow.password_hash && !verifyPassword(params.currentPassword || '', userRow.password_hash)) {
    throw new AuthServiceError('Current password is required to delete your account.', 401);
  }

  withTransaction((tx) => {
    tx.prepare('DELETE FROM users WHERE id = ?').run(params.userId);
  });
}

export function addSavedLocationForUser(
  userId: string,
  loc: LocationInfo,
  makeDefault = true
): SavedLocation[] {
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id FROM saved_locations
       WHERE user_id = ? AND ABS(latitude - ?) < 0.01 AND ABS(longitude - ?) < 0.01`
    )
    .get(userId, loc.latitude, loc.longitude) as { id: string } | undefined;

  const nowIso = new Date().toISOString();
  withTransaction((tx) => {
    if (makeDefault) {
      tx.prepare('UPDATE saved_locations SET is_default = 0 WHERE user_id = ?').run(userId);
      tx.prepare('UPDATE profiles SET preferred_location_json = ?, updated_at = ? WHERE user_id = ?').run(
        JSON.stringify(loc),
        nowIso,
        userId
      );
    }

    if (existing) {
      tx.prepare(
        `UPDATE saved_locations
         SET name = ?, region = ?, country = ?, timezone = ?, location_source = ?, is_default = ?
         WHERE id = ? AND user_id = ?`
      ).run(
        loc.name,
        loc.region ?? null,
        loc.country,
        loc.timezone,
        loc.locationSource ?? null,
        makeDefault ? 1 : 0,
        existing.id,
        userId
      );
    } else {
      const countRow = tx
        .prepare('SELECT COUNT(*) AS cnt FROM saved_locations WHERE user_id = ?')
        .get(userId) as { cnt: number };
      if (countRow.cnt >= MAX_SAVED_LOCATIONS) {
        throw new AuthServiceError(`Saved location limit (${MAX_SAVED_LOCATIONS}) reached.`, 400);
      }
      tx.prepare(
        `INSERT INTO saved_locations
         (id, user_id, name, region, country, latitude, longitude, timezone, location_source, is_default, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `loc_${crypto.randomUUID()}`,
        userId,
        loc.name,
        loc.region ?? null,
        loc.country,
        loc.latitude,
        loc.longitude,
        loc.timezone,
        loc.locationSource ?? null,
        makeDefault ? 1 : 0,
        nowIso
      );
    }
  });

  return getUserBundle(userId).savedLocations;
}

export function setDefaultSavedLocationForUser(userId: string, locationId: string): {
  savedLocations: SavedLocation[];
  preferredLocation: LocationInfo;
} {
  const db = getDb();
  const target = db
    .prepare('SELECT * FROM saved_locations WHERE id = ? AND user_id = ?')
    .get(locationId, userId) as
    | {
        id: string;
        name: string;
        region: string | null;
        country: string;
        latitude: number;
        longitude: number;
        timezone: string;
        location_source: string | null;
      }
    | undefined;

  if (!target) {
    throw new AuthServiceError('Saved location not found.', 404);
  }

  const preferredLocation: LocationInfo = {
    name: target.name,
    region: target.region ?? undefined,
    country: target.country,
    latitude: target.latitude,
    longitude: target.longitude,
    timezone: target.timezone,
    locationSource: (target.location_source as LocationInfo['locationSource']) ?? undefined,
  };

  const nowIso = new Date().toISOString();
  withTransaction((tx) => {
    tx.prepare('UPDATE saved_locations SET is_default = 0 WHERE user_id = ?').run(userId);
    tx.prepare('UPDATE saved_locations SET is_default = 1 WHERE id = ? AND user_id = ?').run(
      locationId,
      userId
    );
    tx.prepare('UPDATE profiles SET preferred_location_json = ?, updated_at = ? WHERE user_id = ?').run(
      JSON.stringify(preferredLocation),
      nowIso,
      userId
    );
  });

  return {
    savedLocations: getUserBundle(userId).savedLocations,
    preferredLocation,
  };
}

export function removeSavedLocationForUser(userId: string, locationId: string): SavedLocation[] {
  const db = getDb();
  const result = db
    .prepare('DELETE FROM saved_locations WHERE id = ? AND user_id = ?')
    .run(locationId, userId);
  if (result.changes === 0) {
    throw new AuthServiceError('Saved location not found.', 404);
  }
  return getUserBundle(userId).savedLocations;
}

export function saveFamilyContextForUser(
  userId: string,
  profile: FamilyContextProfile
): FamilyContextProfile {
  const db = getDb();
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO family_contexts (user_id, data_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
  ).run(userId, JSON.stringify(profile), nowIso);
  return getUserBundle(userId).familyContext;
}

export function addLedgerEntryForUser(
  userId: string,
  entry: Omit<ActionLedgerEntry, 'id' | 'timestamp'>
): ActionLedgerEntry {
  const db = getDb();
  const created: ActionLedgerEntry = {
    ...entry,
    id: `act_${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO impact_ledger_entries
     (id, user_id, timestamp, title, category, notes, transport_comparison_json, exposure_note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    created.id,
    userId,
    created.timestamp,
    created.title,
    created.category,
    created.notes,
    created.transportComparison ? JSON.stringify(created.transportComparison) : null,
    created.exposureNote
  );
  return created;
}

export function removeLedgerEntryForUser(userId: string, entryId: string): void {
  const db = getDb();
  const res = db
    .prepare('DELETE FROM impact_ledger_entries WHERE id = ? AND user_id = ?')
    .run(entryId, userId);
  if (res.changes === 0) {
    throw new AuthServiceError('Impact ledger entry not found.', 404);
  }
}

export function updateModulePreferencesForUser(
  userId: string,
  patch: Partial<UserModulePreferences>
): UserModulePreferences {
  const db = getDb();
  const current = getUserBundle(userId).modulePreferences;
  const next: UserModulePreferences = {
    planner: patch.planner ? { ...current.planner, ...patch.planner } : current.planner,
    simulator: patch.simulator ? { ...current.simulator, ...patch.simulator } : current.simulator,
    indoor: patch.indoor ? { ...current.indoor, ...patch.indoor } : current.indoor,
  };
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO user_module_preferences
     (user_id, planner_prefs_json, simulator_prefs_json, indoor_prefs_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       planner_prefs_json = excluded.planner_prefs_json,
       simulator_prefs_json = excluded.simulator_prefs_json,
       indoor_prefs_json = excluded.indoor_prefs_json,
       updated_at = excluded.updated_at`
  ).run(
    userId,
    JSON.stringify(next.planner),
    JSON.stringify(next.simulator),
    JSON.stringify(next.indoor),
    nowIso
  );

  return next;
}

export function buildGoogleAuthorizeUrl(state: string): string {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI?.trim() || 'http://localhost:3001/api/auth/google/callback';
  if (!clientId) {
    throw new AuthServiceError('Google OAuth is not configured on the server.', 501);
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function completeGoogleOAuth(code: string): Promise<{
  bundle: AuthSessionBundle;
  session: { token: string; maxAgeMs: number };
}> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI?.trim() || 'http://localhost:3001/api/auth/google/callback';

  if (!clientId || !clientSecret) {
    throw new AuthServiceError('Google OAuth credentials are not configured.', 501);
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
  });
  if (!tokenRes.ok) {
    throw new AuthServiceError('Google token exchange failed.', 401);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new AuthServiceError('Missing access token from Google.', 401);
  }

  const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  if (!infoRes.ok) {
    throw new AuthServiceError('Failed to fetch Google user profile.', 401);
  }
  const info = (await infoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  if (!info.sub || !info.email) {
    throw new AuthServiceError('Google account did not return an email identity.', 400);
  }

  const googleSub = info.sub;
  const isVerified = info.email_verified ? 1 : 0;
  const email = normalizeEmail(info.email);
  const fullName = info.name?.trim() || email.split('@')[0];
  const db = getDb();
  const nowIso = new Date().toISOString();

  let userRow = db
    .prepare('SELECT id FROM users WHERE google_sub = ? OR email = ?')
    .get(googleSub, email) as { id: string } | undefined;

  let userId: string;
  if (userRow) {
    userId = userRow.id;
    db.prepare(
      `UPDATE users SET google_sub = COALESCE(google_sub, ?), email_verified = CASE WHEN ? = 1 THEN 1 ELSE email_verified END, updated_at = ?
       WHERE id = ?`
    ).run(googleSub, isVerified, nowIso, userId);
  } else {
    userId = `usr_${crypto.randomUUID()}`;
    withTransaction((tx) => {
      tx.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, google_sub, email_verified, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`
      ).run(userId, email, fullName, googleSub, isVerified, nowIso, nowIso);

      tx.prepare(
        `INSERT INTO profiles (
          user_id, display_name, avatar_data_url, preferred_location_json,
          aqi_scale, temperature_unit, wind_unit, theme_preference,
          notifications_json, privacy_json, onboarding_completed, created_at, updated_at
        ) VALUES (?, ?, NULL, NULL, 'us_aqi', 'celsius', 'kmh', 'kinetic_light', ?, ?, 0, ?, ?)`
      ).run(
        userId,
        fullName,
        JSON.stringify(DEFAULT_NOTIFICATION_PREFERENCES),
        JSON.stringify(DEFAULT_PRIVACY_PREFERENCES),
        nowIso,
        nowIso
      );

      tx.prepare(
        `INSERT INTO family_contexts (user_id, data_json, updated_at) VALUES (?, ?, ?)`
      ).run(userId, JSON.stringify(DEFAULT_FAMILY_CONTEXT), nowIso);

      tx.prepare(
        `INSERT INTO user_module_preferences (user_id, planner_prefs_json, simulator_prefs_json, indoor_prefs_json, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        userId,
        JSON.stringify(DEFAULT_MODULE_PREFERENCES.planner),
        JSON.stringify(DEFAULT_MODULE_PREFERENCES.simulator),
        JSON.stringify(DEFAULT_MODULE_PREFERENCES.indoor),
        nowIso
      );
    });
  }

  const session = createSessionForUser(userId, true);
  return { bundle: getUserBundle(userId), session };
}
