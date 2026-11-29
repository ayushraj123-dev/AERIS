import './env.js';
import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchAirQualitySnapshot,
  fetchMapGrid,
  fetchMapGridByViewport,
  PRESET_LOCATIONS,
  reverseGeocodeCoordinates,
  searchLocations,
} from './services/airQualityService.js';
import {
  generateChatReply,
  generateDailyPlanner,
  generateRecommendation,
  getAiProviderStatus,
} from './services/aiService.js';
import {
  validateBoundsQuery,
  validateContactPayload,
  validateCoordinates,
  validateFamilyProfilePayload,
  validateLedgerEntryPayload,
  validateLocationPayload,
  validateStructuredContext,
} from './validation.js';
import {
  ContactServiceError,
  sendContactSubmission,
} from './services/contactService.js';
import { createRateLimiter } from './rateLimit.js';
import { fetchRainViewerMetadata } from './services/radarService.js';
import {
  fetchGroundStations,
  fetchGroundStationsByBounds,
  fetchStationDetail,
} from './services/groundStationService.js';
import { getProvidersStatus } from './services/providerOrchestrator.js';
import { getEnvDiagnostics } from './env.js';
import {
  attachSessionUser,
  clearSessionCookie,
  parseCookies,
  requireAuth,
  setSessionCookie,
  type AuthenticatedRequest,
} from './middleware/auth.js';
import {
  addLedgerEntryForUser,
  addSavedLocationForUser,
  AuthServiceError,
  buildGoogleAuthorizeUrl,
  changeUserPassword,
  completeGoogleOAuth,
  deleteUserAccount,
  getAuthProvidersInfo,
  getUserBundle,
  isValidEmail,
  loginUser,
  logoutSession,
  registerUser,
  removeLedgerEntryForUser,
  removeSavedLocationForUser,
  requestPasswordReset,
  resendVerificationForUser,
  resetPasswordWithToken,
  saveFamilyContextForUser,
  setDefaultSavedLocationForUser,
  updateModulePreferencesForUser,
  updateUserAvatar,
  updateUserProfile,
  verifyEmailWithToken,
} from './services/authService.js';
import { getActiveDbDialect, initDatabase } from './db.js';
import type { FamilyContextProfile, StructuredAIContext } from '../shared/types.js';
import { DEFAULT_FAMILY_CONTEXT } from '../shared/defaults.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function buildAllowedOrigins(): Set<string> {
  const allowedOrigins = new Set<string>([
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
  ]);
  const envCandidates = [
    process.env.APP_BASE_URL,
    process.env.RENDER_EXTERNAL_URL,
    ...(process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : []),
  ];
  for (const raw of envCandidates) {
    const cleaned = raw?.trim().replace(/\/+$/, '');
    if (!cleaned) continue;
    try {
      allowedOrigins.add(new URL(cleaned).origin);
    } catch {
      allowedOrigins.add(cleaned);
    }
  }
  return allowedOrigins;
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = buildAllowedOrigins();

  app.use(
    '/api',
    cors((req, callback) => {
      const rawOrigin = Array.isArray(req.headers.origin)
        ? req.headers.origin[0]
        : req.headers.origin;
      const originHeader = rawOrigin?.trim().replace(/\/+$/, '');
      if (!originHeader) {
        callback(null, { origin: false, credentials: true });
        return;
      }

      const rawForwardedHost = Array.isArray(req.headers['x-forwarded-host'])
        ? req.headers['x-forwarded-host'][0]
        : req.headers['x-forwarded-host'];
      const forwardedHost = rawForwardedHost?.split(',')[0]?.trim();
      const rawHost = Array.isArray(req.headers.host) ? req.headers.host[0] : req.headers.host;
      const host = forwardedHost || rawHost?.trim();
      const isSameOrigin =
        Boolean(host) &&
        (originHeader === `https://${host}` || originHeader === `http://${host}`);

      if (isSameOrigin || allowedOrigins.has(originHeader)) {
        callback(null, { origin: true, credentials: true });
        return;
      }

      callback(null, { origin: false, credentials: true });
    })
  );

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self)');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const aiRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });
  const stationRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 45 });
  const authRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });
  const contactRateLimiter = createRateLimiter({ windowMs: 15 * 60_000, maxRequests: 5 });

  function handleRouteError(res: express.Response, err: unknown, fallbackMessage: string): void {
    if (err instanceof AuthServiceError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const rawMsg = err instanceof Error ? err.message : fallbackMessage;
    const msg = process.env.NODE_ENV === 'production' ? fallbackMessage : rawMsg;
    res.status(500).json({ error: msg });
  }

  async function applyAiPrivacyPolicy(
    req: AuthenticatedRequest,
    context: StructuredAIContext
  ): Promise<StructuredAIContext> {
    if (!req.authUser) return context;
    try {
      const bundle = await getUserBundle(req.authUser.id);
      if (bundle.profile.privacy.allowAiPersonalization) {
        return context;
      }
      return {
        ...context,
        userSchedule: DEFAULT_FAMILY_CONTEXT.schedule,
        userPreferences: {
          commuteMode: DEFAULT_FAMILY_CONTEXT.commuteMode,
          commuteDistanceKm: DEFAULT_FAMILY_CONTEXT.commuteDistanceKm,
          activityPreferences: [],
          sensitivities: ['none'],
          notes: '',
        },
        availableResources: {
          budgetConstraint: 'moderate',
          equipment: DEFAULT_FAMILY_CONTEXT.equipment,
        },
      };
    } catch {
      return context;
    }
  }

  app.get('/api/health', async (_req, res) => {
    const aiStatus = getAiProviderStatus();
    const envDiag = getEnvDiagnostics();
    const envProviders = await getProvidersStatus().catch(() => null);
    const environmentalStatus = envProviders?.overallStatus ?? 'degraded';
    const aiOverallStatus = aiStatus.overallStatus;
    const productStatus =
      environmentalStatus === 'unavailable'
        ? 'unavailable'
        : environmentalStatus === 'degraded' || aiOverallStatus !== 'healthy'
        ? 'degraded'
        : 'healthy';

    res.json({
      status: productStatus === 'healthy' ? 'ok' : productStatus,
      productStatus,
      environmentalStatus,
      aiStatus: aiOverallStatus,
      service: 'aeris-api',
      aiMode: aiStatus.effectiveMode,
      ai: aiStatus,
      environmental: envProviders
        ? {
            overallStatus: envProviders.overallStatus,
            cacheStats: envProviders.cacheStats,
            providers: envProviders.providers.map((p) => ({
              provider: p.provider,
              configured: p.configured,
              availability: p.availability,
              lastSuccessAt: p.lastSuccessAt,
              lastObservationTime: p.lastObservationTime,
            })),
          }
        : null,
      database: {
        dialect: getActiveDbDialect(),
        externalConfigured: Boolean(process.env.DATABASE_URL?.trim()),
      },
      airQualityProvider: 'open-meteo',
      env:
        process.env.NODE_ENV === 'production'
          ? {
              envFileFound: envDiag.envFileFound,
              envLoadSucceeded: envDiag.envLoadSucceeded,
              waqiTokenNonEmpty: envDiag.waqiTokenNonEmpty,
              openaqKeyNonEmpty: envDiag.openaqKeyNonEmpty,
            }
          : envDiag,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/providers/status', async (_req, res) => {
    try {
      const status = await getProvidersStatus();
      const ai = getAiProviderStatus();
      res.json({
        ...status,
        ai,
      });
    } catch {
      res.status(503).json({ error: 'Provider diagnostics temporarily unavailable.' });
    }
  });

  app.get('/api/geocode', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const data = await searchLocations(q);
    res.json(data);
  });

  app.get('/api/reverse-geocode', async (req, res) => {
    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }
    const result = await reverseGeocodeCoordinates(coordCheck.lat, coordCheck.lon);
    res.json(result);
  });

  app.get('/api/map-grid', async (req, res) => {
    const hasBounds =
      req.query.north !== undefined &&
      req.query.south !== undefined &&
      req.query.east !== undefined &&
      req.query.west !== undefined;

    if (hasBounds) {
      const check = validateBoundsQuery(req.query as Record<string, unknown>);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const result = await fetchMapGridByViewport(check);
      res.json(result);
      return;
    }

    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }
    const span = req.query.span !== undefined ? Number(req.query.span) : 0.6;
    const result = await fetchMapGrid(
      coordCheck.lat,
      coordCheck.lon,
      Number.isFinite(span) ? span : 0.6
    );
    res.json(result);
  });

  app.get('/api/radar-meta', async (_req, res) => {
    const meta = await fetchRainViewerMetadata();
    res.json(meta);
  });

  app.get('/api/ground-stations', stationRateLimiter, async (req, res) => {
    const hasBounds =
      req.query.north !== undefined &&
      req.query.south !== undefined &&
      req.query.east !== undefined &&
      req.query.west !== undefined;

    if (hasBounds) {
      const check = validateBoundsQuery(req.query as Record<string, unknown>);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const data = await fetchGroundStationsByBounds(check);
      res.json(data);
      return;
    }

    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }
    const radiusRaw = req.query.radius !== undefined ? Number(req.query.radius) : 35;
    const radiusKm = Number.isFinite(radiusRaw) ? radiusRaw : 35;
    const data = await fetchGroundStations(coordCheck.lat, coordCheck.lon, radiusKm);
    res.json(data);
  });

  app.get('/api/ground-stations/detail', stationRateLimiter, async (req, res) => {
    const provider = req.query.provider;
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (provider !== 'waqi' && provider !== 'openaq' && provider !== 'xkdr') {
      res.status(400).json({ error: 'Invalid provider (expected waqi, openaq, or xkdr).' });
      return;
    }
    if (!id) {
      res.status(400).json({ error: 'Station id is required.' });
      return;
    }
    const result = await fetchStationDetail(provider, id);
    if (!result.station) {
      res.status(404).json({ error: result.error || 'Station detail unavailable.' });
      return;
    }
    res.json(result.station);
  });

  app.get('/api/air-quality', async (req, res) => {
    const defaultLoc = PRESET_LOCATIONS[0];
    const hasCoords = req.query.lat !== undefined && req.query.lon !== undefined;

    if (!hasCoords) {
      const snapshot = await fetchAirQualitySnapshot(defaultLoc);
      res.json(snapshot);
      return;
    }

    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }

    const location = {
      name: typeof req.query.name === 'string' && req.query.name.trim() ? req.query.name.trim() : 'Selected Location',
      region: typeof req.query.region === 'string' ? req.query.region : undefined,
      country: typeof req.query.country === 'string' && req.query.country.trim() ? req.query.country.trim() : 'Unknown',
      latitude: coordCheck.lat,
      longitude: coordCheck.lon,
      timezone: typeof req.query.timezone === 'string' && req.query.timezone.trim() ? req.query.timezone.trim() : 'auto',
    };

    const snapshot = await fetchAirQualitySnapshot(location);
    res.json(snapshot);
  });

  app.post('/api/ai/recommend', aiRateLimiter, attachSessionUser, async (req: AuthenticatedRequest, res) => {
    const check = validateStructuredContext(req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    try {
      const safeContext = await applyAiPrivacyPolicy(req, check.context);
      const result = await generateRecommendation(safeContext);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate recommendation';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ai/planner', aiRateLimiter, attachSessionUser, async (req: AuthenticatedRequest, res) => {
    const check = validateStructuredContext(req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    try {
      const safeContext = await applyAiPrivacyPolicy(req, check.context);
      const result = await generateDailyPlanner(safeContext);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate daily plan';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ai/chat', aiRateLimiter, attachSessionUser, async (req: AuthenticatedRequest, res) => {
    const check = validateStructuredContext(req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Chat message cannot be empty.' });
      return;
    }
    if (message.length > 1500) {
      res.status(400).json({ error: 'Chat message exceeds 1500 characters.' });
      return;
    }

    const history = Array.isArray(req.body?.history)
      ? req.body.history.filter(
          (m: unknown): m is { role: 'user' | 'assistant'; content: string } =>
            Boolean(m) &&
            typeof m === 'object' &&
            ((m as { role?: string }).role === 'user' || (m as { role?: string }).role === 'assistant') &&
            typeof (m as { content?: unknown }).content === 'string'
        )
      : [];

    try {
      const safeContext = await applyAiPrivacyPolicy(req, check.context);
      const reply = await generateChatReply(safeContext, message, history);
      res.json(reply);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate chat response';
      res.status(500).json({ error: msg });
    }
  });

  // ==========================================
  // Authentication, Profile & User Data APIs
  // ==========================================

  app.get('/api/auth/providers', (_req, res) => {
    res.json(getAuthProvidersInfo());
  });

  app.get('/api/auth/session', attachSessionUser, async (req: AuthenticatedRequest, res) => {
    if (!req.authUser) {
      res.json({ authenticated: false });
      return;
    }
    try {
      const bundle = await getUserBundle(req.authUser.id);
      res.json(bundle);
    } catch {
      clearSessionCookie(res);
      res.json({ authenticated: false });
    }
  });

  app.post('/api/auth/register', authRateLimiter, async (req, res) => {
    try {
      const result = await registerUser({
        fullName: String(req.body?.fullName || ''),
        email: String(req.body?.email || ''),
        password: String(req.body?.password || ''),
        confirmPassword: String(req.body?.confirmPassword || ''),
        acceptedTerms: Boolean(req.body?.acceptedTerms),
      });
      setSessionCookie(res, result.session.token, result.session.maxAgeMs, req);
      res.status(201).json({
        ...result.bundle,
        verificationDelivered: result.verificationDelivered,
        ...(result.devVerificationPath ? { devVerificationPath: result.devVerificationPath } : {}),
      });
    } catch (err) {
      handleRouteError(res, err, 'Registration failed.');
    }
  });

  app.post('/api/auth/login', authRateLimiter, async (req, res) => {
    try {
      const result = await loginUser({
        email: String(req.body?.email || ''),
        password: String(req.body?.password || ''),
        rememberMe: req.body?.rememberMe !== false,
      });
      setSessionCookie(res, result.session.token, result.session.maxAgeMs, req);
      res.json(result.bundle);
    } catch (err) {
      handleRouteError(res, err, 'Sign in failed.');
    }
  });

  app.post('/api/auth/logout', attachSessionUser, async (req: AuthenticatedRequest, res) => {
    await logoutSession(req.authSessionToken);
    clearSessionCookie(res);
    res.json({ success: true });
  });

  app.post('/api/auth/forgot-password', authRateLimiter, async (req, res) => {
    try {
      const result = await requestPasswordReset(String(req.body?.email || ''));
      res.json(result);
    } catch (err) {
      handleRouteError(res, err, 'Could not process recovery request.');
    }
  });

  app.post('/api/auth/reset-password', authRateLimiter, async (req, res) => {
    try {
      await resetPasswordWithToken({
        token: String(req.body?.token || ''),
        newPassword: String(req.body?.newPassword || ''),
        confirmPassword: String(req.body?.confirmPassword || ''),
      });
      clearSessionCookie(res);
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, 'Password reset failed.');
    }
  });

  app.post('/api/auth/verify-email', authRateLimiter, async (req, res) => {
    try {
      const result = await verifyEmailWithToken(String(req.body?.token || ''));
      res.json(result);
    } catch (err) {
      handleRouteError(res, err, 'Email verification failed.');
    }
  });

  app.post('/api/auth/resend-verification', authRateLimiter, requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await resendVerificationForUser(req.authUser!.id);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err, 'Failed to prepare verification link.');
    }
  });

  app.get('/api/auth/google', (_req, res) => {
    try {
      const state = crypto.randomBytes(24).toString('base64url');
      res.cookie('aeris_oauth_state', state, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 10 * 60 * 1000,
      });
      const redirectUrl = buildGoogleAuthorizeUrl(state);
      res.redirect(redirectUrl);
    } catch (err) {
      handleRouteError(res, err, 'Google authentication unavailable.');
    }
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const expectedState = cookies.aeris_oauth_state;
    res.clearCookie('aeris_oauth_state', { path: '/' });

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !state || !expectedState || state !== expectedState) {
      res.redirect('/signin?error=oauth_state_invalid');
      return;
    }

    try {
      const result = await completeGoogleOAuth(code);
      setSessionCookie(res, result.session.token, result.session.maxAgeMs, req);
      res.redirect(result.bundle.profile.onboardingCompleted ? '/' : '/onboarding');
    } catch {
      res.redirect('/signin?error=oauth_failed');
    }
  });

  app.get('/api/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const bundle = await getUserBundle(req.authUser!.id);
      res.json({ user: bundle.user, profile: bundle.profile });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load profile.');
    }
  });

  app.patch('/api/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const updates: Record<string, unknown> = { ...req.body };
      if (updates.preferredLocation !== undefined && updates.preferredLocation !== null) {
        const locCheck = validateLocationPayload(updates.preferredLocation);
        if (!locCheck.valid) {
          res.status(400).json({ error: locCheck.error });
          return;
        }
        updates.preferredLocation = locCheck.location;
      }
      const profile = await updateUserProfile(req.authUser!.id, updates as never);
      res.json({ profile });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update profile.');
    }
  });

  app.post('/api/profile/avatar', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const profile = await updateUserAvatar(req.authUser!.id, req.body?.dataUrl);
      res.json({ profile });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update avatar.');
    }
  });

  app.delete('/api/profile/avatar', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const profile = await updateUserAvatar(req.authUser!.id, null);
      res.json({ profile });
    } catch (err) {
      handleRouteError(res, err, 'Failed to remove avatar.');
    }
  });

  app.post('/api/profile/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await changeUserPassword({
        userId: req.authUser!.id,
        currentPassword: String(req.body?.currentPassword || ''),
        newPassword: String(req.body?.newPassword || ''),
        confirmPassword: String(req.body?.confirmPassword || ''),
        currentSessionToken: req.authSessionToken,
      });
      setSessionCookie(res, result.session.token, result.session.maxAgeMs, req);
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update password.');
    }
  });

  app.delete('/api/account', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      await deleteUserAccount({
        userId: req.authUser!.id,
        confirmation: String(req.body?.confirmation || ''),
        currentPassword:
          typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : undefined,
      });
      clearSessionCookie(res);
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, 'Account deletion failed.');
    }
  });

  app.get('/api/locations', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const bundle = await getUserBundle(req.authUser!.id);
      res.json({ savedLocations: bundle.savedLocations });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load saved locations.');
    }
  });

  app.post('/api/locations', requireAuth, async (req: AuthenticatedRequest, res) => {
    const locCheck = validateLocationPayload(req.body?.location ?? req.body);
    if (!locCheck.valid) {
      res.status(400).json({ error: locCheck.error });
      return;
    }
    try {
      const savedLocations = await addSavedLocationForUser(
        req.authUser!.id,
        locCheck.location,
        req.body?.makeDefault !== false
      );
      res.status(201).json({ savedLocations });
    } catch (err) {
      handleRouteError(res, err, 'Failed to save location.');
    }
  });

  app.patch('/api/locations/:id/default', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await setDefaultSavedLocationForUser(req.authUser!.id, String(req.params.id));
      res.json(result);
    } catch (err) {
      handleRouteError(res, err, 'Failed to set default location.');
    }
  });

  app.delete('/api/locations/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const savedLocations = await removeSavedLocationForUser(req.authUser!.id, String(req.params.id));
      res.json({ savedLocations });
    } catch (err) {
      handleRouteError(res, err, 'Failed to delete saved location.');
    }
  });

  app.get('/api/family-context', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const bundle = await getUserBundle(req.authUser!.id);
      res.json({ familyContext: bundle.familyContext });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load family context.');
    }
  });

  app.put('/api/family-context', requireAuth, async (req: AuthenticatedRequest, res) => {
    const check = validateFamilyProfilePayload(req.body?.familyContext ?? req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    try {
      const familyContext = await saveFamilyContextForUser(
        req.authUser!.id,
        check.profile as FamilyContextProfile
      );
      res.json({ familyContext });
    } catch (err) {
      handleRouteError(res, err, 'Failed to save family context.');
    }
  });

  app.get('/api/ledger', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const bundle = await getUserBundle(req.authUser!.id);
      res.json({ ledger: bundle.ledger });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load impact ledger.');
    }
  });

  app.post('/api/ledger', requireAuth, async (req: AuthenticatedRequest, res) => {
    const check = validateLedgerEntryPayload(req.body?.entry ?? req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    try {
      const entry = await addLedgerEntryForUser(req.authUser!.id, check.entry);
      res.status(201).json({ entry });
    } catch (err) {
      handleRouteError(res, err, 'Failed to add impact ledger entry.');
    }
  });

  app.delete('/api/ledger/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      await removeLedgerEntryForUser(req.authUser!.id, String(req.params.id));
      res.json({ success: true });
    } catch (err) {
      handleRouteError(res, err, 'Failed to delete ledger entry.');
    }
  });

  app.get('/api/preferences/modules', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const bundle = await getUserBundle(req.authUser!.id);
      res.json({ modulePreferences: bundle.modulePreferences });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load module preferences.');
    }
  });

  app.patch('/api/preferences/modules', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const modulePreferences = await updateModulePreferencesForUser(req.authUser!.id, req.body || {});
      res.json({ modulePreferences });
    } catch (err) {
      handleRouteError(res, err, 'Failed to update module preferences.');
    }
  });

  // ==========================================
  // Contact Us & Email Delivery
  // ==========================================

  app.post('/api/contact', requireAuth, contactRateLimiter, async (req: AuthenticatedRequest, res) => {
    const check = validateContactPayload(req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    try {
      const bundle = await getUserBundle(req.authUser!.id);
      const authEmail = bundle.user.email.trim().toLowerCase();
      if (!isValidEmail(authEmail)) {
        res.status(400).json({ error: 'Authenticated account does not have a valid email address.' });
        return;
      }
      if (check.contact.claimedEmail && check.contact.claimedEmail !== authEmail) {
        res.status(403).json({
          error: 'Email mismatch: contact submissions must use your authenticated account email.',
        });
        return;
      }

      const senderName =
        (bundle.profile.displayName || bundle.user.fullName || 'AERIS User').trim().slice(0, 80);

      const result = await sendContactSubmission({
        fullName: senderName,
        email: authEmail,
        category: check.contact.category,
        subject: check.contact.subject,
        message: check.contact.message,
      });

      res.status(200).json({
        success: true,
        id: result.id,
        deliveredAt: result.deliveredAt,
        replyTo: authEmail,
        message: 'Your message has been sent successfully. Thank you for reaching out to AERIS!',
      });
    } catch (err) {
      if (err instanceof ContactServiceError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      handleRouteError(res, err, 'Unable to deliver your message right now.');
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve built frontend in production
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, '../dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const port = Number(process.env.PORT) || 3001;
  initDatabase()
    .then(() => {
      const app = createApp();
      app.listen(port, () => {
        console.log(`[AERIS API] Server listening on http://localhost:${port} (db=${getActiveDbDialect()})`);
      });
    })
    .catch((err) => {
      console.error(
        `[AERIS DB] Startup aborted: database initialization failed (${
          err instanceof Error ? err.message : 'Unknown error'
        }).`
      );
      process.exit(1);
    });
}
