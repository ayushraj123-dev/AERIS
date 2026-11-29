import crypto from 'crypto';
import type {
  AIRecommendationOutput,
  ChatMessage,
  DailyPlanBlock,
  PlannerResponse,
  StructuredAIContext,
} from '../../shared/types.js';

export type AiProviderId = 'gemini' | 'groq';
export type ProviderFailureKind =
  | 'rate_limit'
  | 'daily_quota_exhausted'
  | 'monthly_quota_exhausted'
  | 'quota_exhausted'
  | 'auth'
  | 'invalid_model'
  | 'invalid_request'
  | 'server_unavailable'
  | 'timeout'
  | 'network'
  | 'malformed_response'
  | 'empty_response';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_RETRIES_PER_PROVIDER = 2;
const BASE_BACKOFF_MS = 350;
const MAX_RETRY_WAIT_MS = 8_000;
const TRANSIENT_COOLDOWN_MS = 45_000;
const PERMANENT_COOLDOWN_MS = 180_000;
const QUOTA_EXHAUSTED_COOLDOWN_MS = 15 * 60_000;
const TRANSIENT_FAILURE_THRESHOLD = 2;
const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 100;
const MAX_CHAT_HISTORY_MESSAGES = 6;
const MAX_CHAT_HISTORY_CHARS = 400;
const MAX_CHAT_MESSAGE_CHARS = 1500;

const SYSTEM_PROMPT = `You are AERIS, a grounded Urban Air Quality & Environmental Intelligence Assistant.
STRICT SAFETY & ACCURACY RULES:
1. NEVER invent, estimate, or hallucinate live AQI measurements, forecast values, pollutant concentrations, percentage exposure reductions, or emissions numbers not present in the provided StructuredAIContext.
2. Base all environmental statements strictly on the numbers and timestamps in StructuredAIContext. Distinguish modeled, forecast, measured, and sample data when referencing them.
3. Use reliable public-health guidance (WHO Air Quality Guidelines, US EPA AQI activity guidance).
4. NEVER provide medical diagnosis, prescribe treatment, or claim guaranteed safety.
5. State confidence or uncertainty clearly (e.g., modeled regional grids may differ from street-level traffic corridors; indoor PM2.5 depends on building airtightness and filtration).
6. Respect the user's budgetConstraint (low, moderate, flexible), indoor equipment, sensitivities, and schedule.`;

interface ProviderHealthState {
  consecutiveFailures: number;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  cooldownUntil: number;
  lastErrorKind: ProviderFailureKind | null;
  totalRequests: number;
  totalSuccesses: number;
  totalFailures: number;
  estimatedTokensUsed: number;
  remainingRequests: number | null;
  remainingTokens: number | null;
  quotaWarning: boolean;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface AiResilienceHooks {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
}

const defaultHooks: AiResilienceHooks = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: () => Math.random(),
};

let hooks: AiResilienceHooks = { ...defaultHooks };

function createEmptyHealth(): Record<AiProviderId, ProviderHealthState> {
  const empty = (): ProviderHealthState => ({
    consecutiveFailures: 0,
    lastFailureAt: null,
    lastSuccessAt: null,
    cooldownUntil: 0,
    lastErrorKind: null,
    totalRequests: 0,
    totalSuccesses: 0,
    totalFailures: 0,
    estimatedTokensUsed: 0,
    remainingRequests: null,
    remainingTokens: null,
    quotaWarning: false,
  });
  return {
    gemini: empty(),
    groq: empty(),
  };
}

let providerHealth = createEmptyHealth();
const responseCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

/**
 * Resets in-memory provider health circuits, response cache, and in-flight tracking.
 * Intended for unit tests.
 */
export function resetAiServiceState(): void {
  providerHealth = createEmptyHealth();
  responseCache.clear();
  inFlightRequests.clear();
  hooks = { ...defaultHooks };
}

/**
 * Allows unit tests to inject deterministic time, sleep, and RNG implementations.
 */
export function setAiResilienceHooksForTests(overrides?: Partial<AiResilienceHooks>): void {
  hooks = { ...defaultHooks, ...overrides };
}

/**
 * Resolves configured Gemini and OpenAI model identifiers.
 */
export function getConfiguredAiModels(): { gemini: string; groq: string | null } {
  const groqModel = process.env.GROQ_MODEL?.trim() || null;
  return {
    gemini: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    groq: groqModel,
  };
}

export function isGeminiAudienceEligible(): { eligible: boolean; reason: string | null } {
  if (process.env.GEMINI_ENABLED?.trim().toLowerCase() === 'false') {
    return { eligible: false, reason: 'Disabled via GEMINI_ENABLED=false' };
  }
  if (process.env.GEMINI_ELIGIBLE_FOR_AUDIENCE?.trim().toLowerCase() === 'false') {
    return {
      eligible: false,
      reason: 'Disabled for under-18 audience compliance (GEMINI_ELIGIBLE_FOR_AUDIENCE=false)',
    };
  }
  return { eligible: true, reason: null };
}

const RETIRED_GROQ_MODELS = new Set([
  'llama-3.1-8b-instant',
  'llama-3.3-70b-versatile',
]);

function getGroqEligibility(): { eligible: boolean; reason: string | null } {
  if (process.env.GROQ_ENABLED?.trim().toLowerCase() === 'false') {
    return { eligible: false, reason: 'Disabled via GROQ_ENABLED=false' };
  }
  const model = process.env.GROQ_MODEL?.trim();
  if (process.env.GROQ_API_KEY?.trim() && !model) {
    return {
      eligible: false,
      reason: 'GROQ_MODEL not set; refusing to guess an unverified model ID',
    };
  }
  if (model && RETIRED_GROQ_MODELS.has(model)) {
    return {
      eligible: false,
      reason: `Configured GROQ_MODEL (${model}) was retired on August 16, 2026; use an active Free Plan model such as qwen/qwen3.8-27b`,
    };
  }
  return { eligible: true, reason: null };
}

function getProviderOrder(): AiProviderId[] {
  const pref = process.env.AI_PRIMARY_PROVIDER?.trim().toLowerCase();
  const geminiElig = isGeminiAudienceEligible().eligible;
  if (!geminiElig || pref === 'groq') {
    return geminiElig ? ['groq', 'gemini'] : ['groq'];
  }
  return ['gemini', 'groq'];
}

function getRequestTimeoutMs(): number {
  const raw = Number(process.env.AI_REQUEST_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 500 && raw <= 60_000) {
    return raw;
  }
  return DEFAULT_TIMEOUT_MS;
}

function hasProviderKey(provider: AiProviderId): boolean {
  if (provider === 'gemini') return Boolean(process.env.GEMINI_API_KEY?.trim());
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

function isProviderEligibleForRouting(provider: AiProviderId, now: number): boolean {
  if (!hasProviderKey(provider)) return false;
  if (provider === 'gemini' && !isGeminiAudienceEligible().eligible) return false;
  if (provider === 'groq' && !getGroqEligibility().eligible) return false;
  return isProviderHealthy(provider, now);
}

/**
 * Returns non-secret AI provider configuration and lightweight circuit health telemetry.
 */
export function getAiProviderStatus() {
  const now = hooks.now();
  const order = getProviderOrder();
  const models = getConfiguredAiModels();
  const geminiConfigured = hasProviderKey('gemini');
  const groqConfigured = hasProviderKey('groq');

  const formatHealth = (provider: AiProviderId, configured: boolean) => {
    const state = providerHealth[provider];
    const inCooldown = state.cooldownUntil > now;
    const elig = provider === 'gemini' ? isGeminiAudienceEligible() : getGroqEligibility();
    const isQuotaErr =
      state.lastErrorKind === 'quota_exhausted' ||
      state.lastErrorKind === 'daily_quota_exhausted' ||
      state.lastErrorKind === 'monthly_quota_exhausted';

    let status:
      | 'unconfigured'
      | 'ineligible'
      | 'quota_exhausted'
      | 'degraded_cooldown'
      | 'degraded'
      | 'healthy' = 'healthy';
    if (!configured) {
      status = 'unconfigured';
    } else if (!elig.eligible) {
      status = 'ineligible';
    } else if (inCooldown) {
      status = 'degraded_cooldown';
    } else if (isQuotaErr) {
      status = 'quota_exhausted';
    } else if (state.consecutiveFailures >= TRANSIENT_FAILURE_THRESHOLD) {
      status = 'degraded';
    }

    const circuitState: 'closed' | 'open' | 'half_open' = !inCooldown
      ? state.lastErrorKind && state.cooldownUntil > 0
        ? 'half_open'
        : 'closed'
      : 'open';

    return {
      configured,
      eligible: elig.eligible,
      eligibilityReason: elig.reason,
      model: models[provider] ?? 'unconfigured',
      status,
      availability: status,
      circuitState,
      cooldownRemainingMs: inCooldown ? state.cooldownUntil - now : 0,
      lastSuccessAt: state.lastSuccessAt ? new Date(state.lastSuccessAt).toISOString() : null,
      consecutiveFailures: state.consecutiveFailures,
      lastErrorKind: state.lastErrorKind,
      lastErrorCategory: state.lastErrorKind,
      requestsAttempted: state.totalRequests,
      requestsSucceeded: state.totalSuccesses,
      requestsFailed: state.totalFailures,
      totalRequests: state.totalRequests,
      totalFailures: state.totalFailures,
      eligibleForRouting: configured && elig.eligible && !inCooldown && !isQuotaErr,
      estimatedTokensUsed: state.estimatedTokensUsed,
      remainingRequests: state.remainingRequests,
      remainingTokens: state.remainingTokens,
      quotaWarning: state.quotaWarning,
    };
  };

  const healthByProvider: Record<AiProviderId, ReturnType<typeof formatHealth>> = {
    gemini: formatHealth('gemini', geminiConfigured),
    groq: formatHealth('groq', groqConfigured),
  };

  const healthyConfigured = order.find((p) => healthByProvider[p].status === 'healthy');
  const anyConfiguredAndEligible = order.some(
    (p) => healthByProvider[p].configured && healthByProvider[p].eligible
  );
  const effectiveMode = healthyConfigured ?? 'deterministic_fallback';
  const overallStatus: 'healthy' | 'degraded' | 'unavailable' = healthyConfigured
    ? 'healthy'
    : anyConfiguredAndEligible
    ? 'degraded'
    : 'unavailable';

  return {
    primaryProvider: order[0],
    fallbackProvider: order[1] ?? null,
    effectiveMode,
    overallStatus,
    openaiExcluded: true,
    models,
    providers: healthByProvider,
  };
}

/**
 * Strips any configured API keys or bearer/query credentials from diagnostic strings.
 */
export function redactSecrets(input: string): string {
  let out = input;
  const secrets = [
    process.env.GEMINI_API_KEY,
    process.env.GROQ_API_KEY,
    process.env.OPENAI_API_KEY,
    process.env.WAQI_API_TOKEN,
    process.env.OPENAQ_API_KEY,
  ];
  for (const secret of secrets) {
    const trimmed = secret?.trim();
    if (trimmed && trimmed.length >= 6) {
      out = out.split(trimmed).join('[REDACTED]');
    }
  }
  return out
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+=/]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:key|token|api_key)=)[^&\s]+/gi, '$1[REDACTED]');
}

/**
 * Parses HTTP Retry-After header values (integer seconds or HTTP date) into milliseconds.
 */
export function parseRetryAfterMs(headerVal: string | null, nowMs = hooks.now()): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs)) return null;
  return Math.max(0, dateMs - nowMs);
}

class ProviderCallError extends Error {
  readonly kind: ProviderFailureKind;
  readonly status?: number;
  readonly retryable: boolean;
  readonly tripCircuitImmediately: boolean;
  readonly retryAfterMs: number | null;

  constructor(params: {
    message: string;
    kind: ProviderFailureKind;
    status?: number;
    retryable: boolean;
    tripCircuitImmediately?: boolean;
    retryAfterMs?: number | null;
  }) {
    super(redactSecrets(params.message));
    this.name = 'ProviderCallError';
    this.kind = params.kind;
    this.status = params.status;
    this.retryable = params.retryable;
    this.tripCircuitImmediately = Boolean(params.tripCircuitImmediately);
    this.retryAfterMs = params.retryAfterMs ?? null;
  }
}

function classifyHttpFailure(
  provider: AiProviderId,
  status: number,
  bodyText: string,
  retryAfterMs: number | null
): ProviderCallError {
  const lower = bodyText.toLowerCase();
  const label = provider === 'gemini' ? 'Gemini' : 'Groq';

  if (status === 401 || status === 403) {
    return new ProviderCallError({
      message: `${label} HTTP ${status} authentication error`,
      kind: 'auth',
      status,
      retryable: false,
      tripCircuitImmediately: true,
    });
  }

  if (status === 429) {
    const isMonthlyQuota =
      lower.includes('monthly') || lower.includes('per_month') || lower.includes('permonth');
    const isDailyQuota =
      lower.includes('perday') ||
      lower.includes('per_day') ||
      lower.includes('requestsperday') ||
      lower.includes('requests per day') ||
      lower.includes('tokens per day') ||
      lower.includes('tpd') ||
      lower.includes('rpd');
    const isQuotaExhausted =
      isMonthlyQuota ||
      isDailyQuota ||
      lower.includes('insufficient_quota') ||
      lower.includes('credit_balance_exhausted') ||
      lower.includes('quota exceeded') ||
      lower.includes('exceeded your current quota') ||
      lower.includes('limit: 0') ||
      (lower.includes('resource_exhausted') && lower.includes('quota')) ||
      lower.includes('billing');

    if (isQuotaExhausted) {
      const kind: ProviderFailureKind = isMonthlyQuota
        ? 'monthly_quota_exhausted'
        : isDailyQuota
        ? 'daily_quota_exhausted'
        : 'quota_exhausted';
      return new ProviderCallError({
        message: `${label} HTTP 429 ${kind.replace(/_/g, ' ')}`,
        kind,
        status,
        retryable: false,
        tripCircuitImmediately: true,
        retryAfterMs,
      });
    }
    return new ProviderCallError({
      message: `${label} HTTP 429 rate limit exceeded`,
      kind: 'rate_limit',
      status,
      retryable: true,
      retryAfterMs,
    });
  }

  if (
    status === 404 ||
    (status === 400 &&
      (lower.includes('model_not_found') ||
        lower.includes('does not exist') ||
        lower.includes('is not found')))
  ) {
    return new ProviderCallError({
      message: `${label} HTTP ${status} invalid model identifier`,
      kind: 'invalid_model',
      status,
      retryable: false,
      tripCircuitImmediately: true,
    });
  }

  if (status === 400 || status === 422) {
    return new ProviderCallError({
      message: `${label} HTTP ${status} invalid request or schema`,
      kind: 'invalid_request',
      status,
      retryable: false,
      tripCircuitImmediately: false,
    });
  }

  if (status === 408 || status >= 500) {
    return new ProviderCallError({
      message: `${label} HTTP ${status} temporarily unavailable`,
      kind: 'server_unavailable',
      status,
      retryable: true,
      retryAfterMs,
    });
  }

  return new ProviderCallError({
    message: `${label} HTTP ${status} request failed`,
    kind: 'server_unavailable',
    status,
    retryable: false,
  });
}

function toProviderCallError(provider: AiProviderId, err: unknown): ProviderCallError {
  if (err instanceof ProviderCallError) return err;
  const label = provider === 'gemini' ? 'Gemini' : 'Groq';
  if (err instanceof Error && err.name === 'AbortError') {
    return new ProviderCallError({
      message: `${label} request timed out`,
      kind: 'timeout',
      retryable: true,
    });
  }
  const msg = err instanceof Error ? err.message : 'Network failure';
  return new ProviderCallError({
    message: `${label} network error: ${msg}`,
    kind: 'network',
    retryable: true,
  });
}

function computeRetryDelayMs(attemptIndex: number, retryAfterMs: number | null): number | null {
  if (retryAfterMs !== null) {
    if (retryAfterMs > MAX_RETRY_WAIT_MS) {
      return null;
    }
    const jitter = Math.round(hooks.random() * 150);
    return Math.min(MAX_RETRY_WAIT_MS, retryAfterMs + jitter);
  }
  const ceiling = BASE_BACKOFF_MS * Math.pow(2, attemptIndex);
  const equalJitter = ceiling / 2 + hooks.random() * (ceiling / 2);
  return Math.min(MAX_RETRY_WAIT_MS, Math.round(equalJitter));
}

function isProviderHealthy(provider: AiProviderId, now: number): boolean {
  const state = providerHealth[provider];
  return state.cooldownUntil === 0 || now >= state.cooldownUntil;
}

function recordProviderSuccess(provider: AiProviderId, estimatedTokens = 0): void {
  const state = providerHealth[provider];
  state.consecutiveFailures = 0;
  state.cooldownUntil = 0;
  state.lastErrorKind = null;
  state.totalSuccesses += 1;
  state.lastSuccessAt = hooks.now();
  if (estimatedTokens > 0) {
    state.estimatedTokensUsed += estimatedTokens;
  }
}

function recordProviderFailure(provider: AiProviderId, err: ProviderCallError, now: number): void {
  const state = providerHealth[provider];
  state.consecutiveFailures += 1;
  state.totalFailures += 1;
  state.lastFailureAt = now;
  state.lastErrorKind = err.kind;

  if (err.tripCircuitImmediately) {
    const isQuota =
      err.kind === 'quota_exhausted' ||
      err.kind === 'daily_quota_exhausted' ||
      err.kind === 'monthly_quota_exhausted';
    const baseCooldown = isQuota ? QUOTA_EXHAUSTED_COOLDOWN_MS : PERMANENT_COOLDOWN_MS;
    state.cooldownUntil = now + Math.max(baseCooldown, err.retryAfterMs ?? 0);
    return;
  }

  if (state.consecutiveFailures >= TRANSIENT_FAILURE_THRESHOLD) {
    const cooldownMs =
      err.retryAfterMs !== null
        ? Math.min(120_000, Math.max(TRANSIENT_COOLDOWN_MS, err.retryAfterMs))
        : TRANSIENT_COOLDOWN_MS;
    state.cooldownUntil = now + cooldownMs;
  }
}

export function parseLlmJson<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const cleaned = fenceMatch ? fenceMatch[1].trim() : trimmed;
  return JSON.parse(cleaned) as T;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = getRequestTimeoutMs()
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Strips personal identifiers, exact coordinates, and free-text family notes
 * before sending context to unpaid/free-tier AI providers.
 */
export function compactContextForLlm(ctx: StructuredAIContext) {
  return {
    location: {
      name: ctx.location.name,
      region: ctx.location.region,
      country: ctx.location.country,
      timezone: ctx.location.timezone,
    },
    dataTimestamps: ctx.dataTimestamps,
    environmentalData: ctx.environmentalData,
    userPreferences: {
      commuteMode: ctx.userPreferences.commuteMode,
      commuteDistanceKm: ctx.userPreferences.commuteDistanceKm,
      activityPreferences: ctx.userPreferences.activityPreferences,
      sensitivities: ctx.userPreferences.sensitivities,
      // notes intentionally omitted so private family details are never sent to unpaid models
    },
    availableResources: ctx.availableResources,
    userSchedule: ctx.userSchedule,
  };
}

export function sanitizeTextForUnpaidProvider(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})\b/g, '[REDACTED_PHONE]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_ID]');
}

export function containsSensitivePersonalData(text: string): boolean {
  return (
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text) ||
    /\b\d{3}-\d{2}-\d{4}\b/.test(text) ||
    /\b(?:password|ssn|aadhaar|passport|credit\s*card)\b/i.test(text)
  );
}

function hashKey(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function getCachedValue<T>(key: string, now: number): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (now >= entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCachedValue<T>(key: string, value: T, now: number): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) {
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(key, { value, expiresAt: now + CACHE_TTL_MS });
}

function updateRateLimitTelemetry(provider: AiProviderId, headers: Headers): void {
  const state = providerHealth[provider];
  const remReq = headers.get('x-ratelimit-remaining-requests');
  const limReq = headers.get('x-ratelimit-limit-requests');
  const remTok = headers.get('x-ratelimit-remaining-tokens');
  const limTok = headers.get('x-ratelimit-limit-tokens');

  if (remReq !== null && Number.isFinite(Number(remReq))) {
    state.remainingRequests = Number(remReq);
  }
  if (remTok !== null && Number.isFinite(Number(remTok))) {
    state.remainingTokens = Number(remTok);
  }

  const reqRatio =
    remReq !== null && limReq !== null && Number(limReq) > 0
      ? Number(remReq) / Number(limReq)
      : null;
  const tokRatio =
    remTok !== null && limTok !== null && Number(limTok) > 0
      ? Number(remTok) / Number(limTok)
      : null;

  state.quotaWarning =
    (reqRatio !== null && reqRatio < 0.15) || (tokRatio !== null && tokRatio < 0.15);
  if (state.quotaWarning) {
    console.warn(`[AERIS AI] ${provider} approaching free-tier usage limit.`);
  }
}

async function callGeminiJson(
  prompt: string,
  maxOutputTokens = 2048
): Promise<{ text: string; model: string; provider: AiProviderId; estimatedTokens: number } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = getConfiguredAiModels().gemini;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const supportsThinkingBudget = /^gemini-(?:3|4)/i.test(model);
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens,
        responseMimeType: 'application/json',
        ...(supportsThinkingBudget ? { thinkingConfig: { thinkingBudget: 512 } } : {}),
      },
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'), hooks.now());
    throw classifyHttpFailure('gemini', res.status, bodyText, retryAfterMs);
  }

  let json: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
    usageMetadata?: { totalTokenCount?: number };
  };
  try {
    json = (await res.json()) as typeof json;
  } catch {
    throw new ProviderCallError({
      message: 'Malformed JSON payload from Gemini API',
      kind: 'malformed_response',
      retryable: false,
    });
  }

  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text as string)
    .join('')
    .trim();

  if (!text) {
    throw new ProviderCallError({
      message: 'Empty response from Gemini API',
      kind: 'empty_response',
      retryable: true,
    });
  }
  const estimatedTokens =
    json.usageMetadata?.totalTokenCount ?? Math.ceil((prompt.length + text.length) / 4);
  return { text, model, provider: 'gemini', estimatedTokens };
}

async function callGroqJson(
  prompt: string,
  maxOutputTokens = 1400
): Promise<{ text: string; model: string; provider: AiProviderId; estimatedTokens: number } | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  const model = process.env.GROQ_MODEL?.trim();
  if (!apiKey || !model) return null;
  const baseUrl = (process.env.GROQ_BASE_URL?.trim() || DEFAULT_GROQ_BASE_URL).replace(/\/+$/, '');
  // Cap output tokens conservatively to stay within Groq Free Plan's 8,000 TPM ceiling
  const safeMaxTokens = Math.min(maxOutputTokens, 1800);

  const res = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: safeMaxTokens,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    }),
  });

  updateRateLimitTelemetry('groq', res.headers);

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'), hooks.now());
    throw classifyHttpFailure('groq', res.status, bodyText, retryAfterMs);
  }

  let json: {
    choices?: Array<{ message?: { content?: string | null } }>;
    usage?: { total_tokens?: number };
  };
  try {
    json = (await res.json()) as typeof json;
  } catch {
    throw new ProviderCallError({
      message: 'Malformed JSON payload from Groq API',
      kind: 'malformed_response',
      retryable: false,
    });
  }

  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new ProviderCallError({
      message: 'Empty response from Groq API',
      kind: 'empty_response',
      retryable: true,
    });
  }
  const estimatedTokens =
    json.usage?.total_tokens ?? Math.ceil((prompt.length + text.length) / 4);
  return { text, model, provider: 'groq', estimatedTokens };
}

async function callProviderWithRetries(
  provider: AiProviderId,
  prompt: string,
  maxOutputTokens: number
): Promise<{ text: string; model: string; provider: AiProviderId; estimatedTokens: number } | null> {
  if (!hasProviderKey(provider)) return null;
  providerHealth[provider].totalRequests += 1;

  for (let attempt = 0; attempt <= MAX_RETRIES_PER_PROVIDER; attempt += 1) {
    try {
      const result =
        provider === 'gemini'
          ? await callGeminiJson(prompt, maxOutputTokens)
          : await callGroqJson(prompt, maxOutputTokens);
      if (result) {
        recordProviderSuccess(provider, result.estimatedTokens);
      }
      return result;
    } catch (rawErr) {
      const err = toProviderCallError(provider, rawErr);
      const canRetry = err.retryable && attempt < MAX_RETRIES_PER_PROVIDER;
      if (canRetry) {
        const delayMs = computeRetryDelayMs(attempt, err.retryAfterMs);
        if (delayMs !== null) {
          await hooks.sleep(delayMs);
          continue;
        }
      }
      recordProviderFailure(provider, err, hooks.now());
      throw err;
    }
  }
  return null;
}

async function invokeLlmJson(
  prompt: string,
  maxOutputTokens = 1400,
  options?: { skipUnpaidGemini?: boolean }
): Promise<{ text: string; model: string; provider: AiProviderId } | null> {
  const now = hooks.now();
  const orderedToTry = getProviderOrder().filter((provider) => {
    if (options?.skipUnpaidGemini && provider === 'gemini') return false;
    return isProviderEligibleForRouting(provider, now);
  });

  if (orderedToTry.length === 0) {
    console.warn('[AERIS AI] No eligible healthy cloud AI providers available; using deterministic guidance.');
    return null;
  }

  for (const provider of orderedToTry) {
    try {
      const result = await callProviderWithRetries(provider, prompt, maxOutputTokens);
      if (result) {
        return { text: result.text, model: result.model, provider: result.provider };
      }
    } catch (err) {
      const msg = err instanceof Error ? redactSecrets(err.message) : 'Unavailable';
      console.warn(`[AERIS AI] ${provider} unavailable (${msg}).`);
    }
  }
  return null;
}

export type StreamChatEvent =
  | { type: 'token'; provider: AiProviderId; model: string; text: string }
  | { type: 'done'; provider: AiProviderId; model: string }
  | { type: 'interrupted'; provider: AiProviderId; message: string; retryProvider: AiProviderId | null }
  | { type: 'fallback'; message: string };

/**
 * Streams a chat response with pre-first-token failover across Gemini -> Groq.
 * Never concatenates partial output from two models.
 */
export async function streamChatReply(
  ctx: StructuredAIContext,
  userMessage: string,
  onEvent: (event: StreamChatEvent) => void
): Promise<void> {
  const now = hooks.now();
  const scrubbedMsg = sanitizeTextForUnpaidProvider(userMessage.trim().slice(0, MAX_CHAT_MESSAGE_CHARS));
  const skipGemini = containsSensitivePersonalData(userMessage);
  const compactCtx = compactContextForLlm(ctx);
  const prompt = `Answer concisely using ONLY StructuredAIContext:\nUser: ${scrubbedMsg}\nContext: ${JSON.stringify(
    compactCtx
  )}`;

  const candidates = getProviderOrder().filter((p) => {
    if (skipGemini && p === 'gemini') return false;
    return isProviderEligibleForRouting(p, now);
  });

  for (let i = 0; i < candidates.length; i += 1) {
    const provider = candidates[i];
    let emittedFirstToken = false;
    try {
      providerHealth[provider].totalRequests += 1;
      if (provider === 'gemini') {
        const apiKey = process.env.GEMINI_API_KEY?.trim();
        const model = getConfiguredAiModels().gemini;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:streamGenerateContent?alt=sse`;
        const res = await fetchWithTimeout(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey! },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.3, maxOutputTokens: 1024 },
          }),
        });
        if (!res.ok || !res.body) {
          const bodyText = await res.text().catch(() => '');
          throw classifyHttpFailure('gemini', res.status, bodyText, parseRetryAfterMs(res.headers.get('Retry-After')));
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          for (const line of chunk.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload) as {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              };
              const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
              if (text) {
                emittedFirstToken = true;
                onEvent({ type: 'token', provider: 'gemini', model, text });
              }
            } catch {
              // ignore partial SSE line
            }
          }
        }
        if (!emittedFirstToken) {
          throw new ProviderCallError({
            message: 'Empty stream from Gemini',
            kind: 'empty_response',
            retryable: true,
          });
        }
        recordProviderSuccess('gemini');
        onEvent({ type: 'done', provider: 'gemini', model });
        return;
      } else {
        const apiKey = process.env.GROQ_API_KEY?.trim();
        const model = process.env.GROQ_MODEL?.trim();
        const baseUrl = (process.env.GROQ_BASE_URL?.trim() || DEFAULT_GROQ_BASE_URL).replace(/\/+$/, '');
        const res = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            stream: true,
            temperature: 0.3,
            max_tokens: 1024,
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: prompt },
            ],
          }),
        });
        updateRateLimitTelemetry('groq', res.headers);
        if (!res.ok || !res.body) {
          const bodyText = await res.text().catch(() => '');
          throw classifyHttpFailure('groq', res.status, bodyText, parseRetryAfterMs(res.headers.get('Retry-After')));
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          for (const line of chunk.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const text = parsed.choices?.[0]?.delta?.content;
              if (text) {
                emittedFirstToken = true;
                onEvent({ type: 'token', provider: 'groq', model: model!, text });
              }
            } catch {
              // ignore partial SSE line
            }
          }
        }
        if (!emittedFirstToken) {
          throw new ProviderCallError({
            message: 'Empty stream from Groq',
            kind: 'empty_response',
            retryable: true,
          });
        }
        recordProviderSuccess('groq');
        onEvent({ type: 'done', provider: 'groq', model: model! });
        return;
      }
    } catch (rawErr) {
      const err = toProviderCallError(provider, rawErr);
      recordProviderFailure(provider, err, hooks.now());
      if (emittedFirstToken) {
        onEvent({
          type: 'interrupted',
          provider,
          message: err.message,
          retryProvider: candidates[i + 1] ?? null,
        });
        return;
      }
      // Failed before first token: fail over cleanly to next provider
    }
  }

  onEvent({
    type: 'fallback',
    message: buildAiAvailabilityNote(),
  });
}

async function runDeduplicated<T>(dedupeKey: string, work: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(dedupeKey) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }
  const promise = work().finally(() => {
    inFlightRequests.delete(dedupeKey);
  });
  inFlightRequests.set(dedupeKey, promise);
  return promise;
}

export function buildDeterministicRecommendation(ctx: StructuredAIContext): AIRecommendationOutput {
  const aqi = ctx.environmentalData.usAqi;
  const pm25 = ctx.environmentalData.pm25;
  const wind = ctx.environmentalData.windSpeedKmh;
  const hasSensitive = ctx.userPreferences.sensitivities.some((s) => s !== 'none');
  const hasHepa = ctx.availableResources.equipment.hepaPurifiers > 0 || ctx.availableResources.equipment.hasCorsiRosenthalBox;
  const prov = ctx.environmentalData.primaryProvenance;
  const nowIso = new Date().toISOString();

  const refs = [
    `Location: ${ctx.location.name}, ${ctx.location.country}`,
    `US AQI: ${aqi ?? 'N/A'} (${ctx.environmentalData.category}, ${prov})`,
    `PM2.5: ${pm25 !== null ? `${pm25} µg/m³` : 'Unavailable'}`,
    `Wind: ${wind !== null ? `${wind} km/h` : 'Unavailable'}`,
    `Observation timestamp: ${ctx.dataTimestamps.observationTime}`,
  ];

  let title = 'Maintain Balanced Routine with Air Awareness';
  let recommendation =
    'Current particulate levels are within the Good-to-Moderate range. Normal outdoor routines are generally appropriate, while keeping kitchen exhaust active during cooking.';
  let alternativeAction =
    'If anyone in the household notices irritation near busy roads, shift walking or exercise to parks set back from traffic.';

  if (aqi !== null && aqi > 150) {
    title = 'Activate Clean-Air Indoor Protocol & Shift Exertion Indoors';
    recommendation = `With US AQI at ${aqi} (${ctx.environmentalData.category}), keep windows closed during peak hours, run ${
      hasHepa ? 'your existing HEPA/DIY filtration continuously in occupied rooms' : 'a fan-filter setup or designate one sealed low-source room'
    }, and move vigorous outdoor activity indoors.`;
    alternativeAction =
      ctx.environmentalData.next12hLowestAqi !== null
        ? `If outdoor errands are unavoidable, target the lowest forecast window (projected ~${ctx.environmentalData.next12hLowestAqi} AQI) and wear a well-fitted N95/KF94 respirator.`
        : 'If outdoor travel is unavoidable during your commute window, wear a well-fitted N95/KF94 respirator and avoid high-traffic corridors.';
  } else if (aqi !== null && (aqi > 100 || (hasSensitive && aqi > 75))) {
    title = 'Reduce Prolonged Outdoor Exertion & Time Ventilation Carefully';
    recommendation = `At US AQI ${aqi} (${ctx.environmentalData.category}), sensitive household members should shorten prolonged outdoor exertion. Schedule ${ctx.userSchedule.outdoorExerciseWindow} for lighter activity or move it indoors.`;
    alternativeAction =
      'Use recirculation mode in vehicles during your commute and run indoor filtration in bedrooms 1–2 hours before sleep.';
  }

  return {
    id: `rec-${Date.now()}`,
    title,
    recommendation,
    reasoning: `Derived from US EPA AQI activity guidance for ${ctx.environmentalData.category} conditions${
      pm25 !== null ? ` (PM2.5 at ${pm25} µg/m³)` : ''
    }, combined with your household sensitivity profile (${
      hasSensitive ? ctx.userPreferences.sensitivities.join(', ') : 'standard'
    }) and ${ctx.availableResources.budgetConstraint} budget tier.`,
    confidenceOrUncertainty: `Moderate confidence: ${prov} data from ${ctx.environmentalData.source} reflects regional grid conditions and may differ from street-level traffic hotspots or indoor concentrations.`,
    relevantDataReferences: refs,
    alternativeAction,
    assumptions: [
      'Regional outdoor AQI is used as a proxy because real-time indoor sensor telemetry is not connected.',
      'Individual health responses vary; consult a clinician for personal respiratory care.',
    ],
    generatedBy: 'deterministic_fallback',
    generatedAt: nowIso,
  };
}

function buildAiAvailabilityNote(): string {
  const status = getAiProviderStatus();
  const primary = status.providers[status.primaryProvider];
  if (!primary?.configured) {
    return 'Live AI inference is unconfigured; displaying deterministic EPA/WHO guidance.';
  }
  if (primary.status === 'quota_exhausted' || primary.lastErrorKind === 'quota_exhausted') {
    return 'Live AI quota is currently exhausted; displaying deterministic EPA/WHO guidance.';
  }
  if (primary.status === 'degraded_cooldown' || primary.status === 'degraded') {
    return 'Live AI provider is temporarily in cooldown; displaying deterministic EPA/WHO guidance.';
  }
  return 'Live AI provider temporarily unavailable; displaying deterministic EPA/WHO guidance.';
}

export async function generateRecommendation(ctx: StructuredAIContext): Promise<AIRecommendationOutput> {
  const compactCtx = compactContextForLlm(ctx);
  const cacheKey = hashKey({
    op: 'recommend',
    models: getConfiguredAiModels(),
    order: getProviderOrder(),
    ctx: compactCtx,
  });

  const cached = getCachedValue<AIRecommendationOutput>(cacheKey, hooks.now());
  if (cached) {
    return {
      ...cached,
      id: `rec-${hooks.now()}`,
      generatedAt: new Date(hooks.now()).toISOString(),
    };
  }

  return runDeduplicated(`recommend:${cacheKey}`, async () => {
    const prompt = `Analyze this StructuredAIContext and return a JSON object with exact keys:
{
  "title": "short actionable headline (max 10 words)",
  "recommendation": "clear, practical priority recommendation tailored to the family's schedule, equipment, and budget",
  "reasoning": "transparent explanation linking the environmental metrics and household context",
  "confidenceOrUncertainty": "explicit statement of data provenance, spatial uncertainty, and limitations",
  "relevantDataReferences": ["array of exact metrics/timestamps referenced from context"],
  "alternativeAction": "practical backup option if primary recommendation isn't feasible",
  "assumptions": ["array of explicit assumptions"]
}

StructuredAIContext:
${JSON.stringify(compactCtx)}`;

    const llmResult = await invokeLlmJson(prompt, 4096);
    if (!llmResult) {
      return {
        ...buildDeterministicRecommendation(ctx),
        aiAvailabilityNote: buildAiAvailabilityNote(),
      };
    }

    try {
      const parsed = parseLlmJson<Partial<AIRecommendationOutput>>(llmResult.text);
      const output: AIRecommendationOutput = {
        id: `rec-${hooks.now()}`,
        title: parsed.title || 'Contextual Air Quality Guidance',
        recommendation: parsed.recommendation || buildDeterministicRecommendation(ctx).recommendation,
        reasoning: parsed.reasoning || 'Generated from current environmental context and family profile.',
        confidenceOrUncertainty:
          parsed.confidenceOrUncertainty ||
          `Based on ${ctx.environmentalData.primaryProvenance} data; street-level and indoor levels may vary.`,
        relevantDataReferences: Array.isArray(parsed.relevantDataReferences)
          ? parsed.relevantDataReferences
          : [`US AQI: ${ctx.environmentalData.usAqi ?? 'N/A'}`],
        alternativeAction:
          parsed.alternativeAction || 'Move strenuous activity indoors and use well-fitted particulate masks outdoors.',
        assumptions: Array.isArray(parsed.assumptions)
          ? parsed.assumptions
          : ['Outdoor regional data used as baseline guidance.'],
        generatedBy: 'llm',
        providerName: llmResult.provider,
        modelName: llmResult.model,
        generatedAt: new Date(hooks.now()).toISOString(),
      };
      setCachedValue(cacheKey, output, hooks.now());
      return output;
    } catch {
      return buildDeterministicRecommendation(ctx);
    }
  });
}

export function buildDeterministicPlanner(ctx: StructuredAIContext): PlannerResponse {
  const summary = buildDeterministicRecommendation(ctx);
  const aqi = ctx.environmentalData.usAqi ?? 100;
  const highSmog = aqi > 150;
  const moderateSmog = aqi > 100 && aqi <= 150;
  const hasHepa = ctx.availableResources.equipment.hepaPurifiers > 0 || ctx.availableResources.equipment.hasCorsiRosenthalBox;

  const blocks: DailyPlanBlock[] = [
    {
      id: 'plan-morning',
      timeWindow: ctx.userSchedule.morningCommuteWindow,
      period: 'Morning',
      title: highSmog
        ? 'Protected Morning Commute & School Drop-off'
        : 'Morning Commute & Exposure Check',
      category: 'commute',
      guidance: highSmog
        ? `US AQI is ${aqi}. Keep vehicle windows closed on recirculation mode or wear a well-fitted N95/KF94 mask if using ${ctx.userPreferences.commuteMode.replace('_', ' ')}.`
        : `Monitor morning traffic corridors during ${ctx.userSchedule.morningCommuteWindow}. Prefer side streets away from idling diesel traffic when walking or cycling.`,
      alternative:
        ctx.userPreferences.commuteMode === 'car'
          ? 'If feasible, consolidate errands or shift to off-peak transit to reduce local tailpipe emissions.'
          : 'If irritation occurs, switch to enclosed transit or delay non-essential trips until midday.',
      reasoning: 'Morning temperature inversions in winter often trap vehicle emissions near breathing height.',
      completed: false,
    },
    {
      id: 'plan-midday',
      timeWindow: '12:00 – 15:00',
      period: 'Midday',
      title: highSmog ? 'Keep Sealed & Avoid Midday Cooking Smoke' : 'Assess Brief Midday Ventilation Window',
      category: 'indoor_air',
      guidance: highSmog
        ? 'Keep exterior doors/windows sealed. Run kitchen exhaust fan during lunch prep and avoid frying or burning incense/candles.'
        : 'Check hourly forecast: if outdoor AQI dips below indoor levels during afternoon warming, briefly cross-ventilate for 10–15 minutes.',
      alternative:
        ctx.availableResources.budgetConstraint === 'low'
          ? 'Use wet mopping/damp dusting instead of dry sweeping to keep settled dust out of the air.'
          : 'Run portable air purifier on medium-high in the main living area.',
      reasoning: 'Indoor combustion and resuspended dust can rival outdoor smog in closed winter homes.',
      completed: false,
    },
    {
      id: 'plan-afternoon',
      timeWindow: ctx.userSchedule.outdoorExerciseWindow,
      period: 'Afternoon',
      title: highSmog || moderateSmog ? 'Indoor Movement Alternative' : 'Timed Outdoor Activity',
      category: 'outdoor_alt',
      guidance:
        highSmog || moderateSmog
          ? `With AQI at ${aqi}, swap vigorous outdoor ${ctx.userPreferences.activityPreferences[0] || 'exercise'} for indoor bodyweight mobility, yoga, or stationary cycling.`
          : `Outdoor ${ctx.userPreferences.activityPreferences[0] || 'activity'} is reasonable; keep intensity moderate if anyone experiences throat or eye irritation.`,
      alternative: 'Short 15-minute low-intensity walk in a green space away from arterial roads.',
      reasoning: 'Higher breathing rates during vigorous exercise increase total inhaled particulate dose.',
      completed: false,
    },
    {
      id: 'plan-evening',
      timeWindow: ctx.userSchedule.eveningReturnWindow,
      period: 'Evening',
      title: 'Sleep-Zone Clean Air Prep & Sustainable Reset',
      category: 'sustainable_routine',
      guidance: hasHepa
        ? 'Close bedroom doors and run your HEPA purifier / Corsi-Rosenthal box on medium 1 hour before bedtime.'
        : 'Seal bedroom window gaps with draft stoppers or rolled towels and avoid indoor smoke sources before sleep.',
      alternative: 'Prepare tomorrow’s transit pass or mask kit tonight to avoid last-minute solo car trips.',
      reasoning: 'Clean bedroom air supports overnight recovery, especially when evening cooling traps winter smog.',
      completed: false,
    },
  ];

  return { summary, blocks };
}

export async function generateDailyPlanner(ctx: StructuredAIContext): Promise<PlannerResponse> {
  const compactCtx = compactContextForLlm(ctx);
  const cacheKey = hashKey({
    op: 'planner',
    models: getConfiguredAiModels(),
    order: getProviderOrder(),
    ctx: compactCtx,
  });

  const cached = getCachedValue<PlannerResponse>(cacheKey, hooks.now());
  if (cached) {
    return {
      ...cached,
      summary: {
        ...cached.summary,
        id: `plan-sum-${hooks.now()}`,
        generatedAt: new Date(hooks.now()).toISOString(),
      },
    };
  }

  return runDeduplicated(`planner:${cacheKey}`, async () => {
    const prompt = `Create a personalized 4-block Daily Air Quality Plan for this family. Return JSON with exact keys:
{
  "summary": {
    "title": "short headline",
    "recommendation": "overall daily strategy",
    "reasoning": "why this fits the data and family context",
    "confidenceOrUncertainty": "clear uncertainty note",
    "relevantDataReferences": ["exact numbers/timestamps from context"],
    "alternativeAction": "backup strategy",
    "assumptions": ["explicit assumptions"]
  },
  "blocks": [
    {
      "id": "plan-1",
      "timeWindow": "from userSchedule or logical time",
      "period": "Morning" | "Midday" | "Afternoon" | "Evening",
      "title": "concise action title",
      "category": "commute" | "outdoor_alt" | "indoor_air" | "sustainable_routine",
      "guidance": "specific practical guidance using their equipment and budget",
      "alternative": "practical alternative",
      "reasoning": "brief scientific/public-health rationale"
    }
  ]
}

StructuredAIContext:
${JSON.stringify(compactCtx)}`;

    const llmResult = await invokeLlmJson(prompt, 2560);
    if (!llmResult) {
      const fallback = buildDeterministicPlanner(ctx);
      return {
        ...fallback,
        summary: {
          ...fallback.summary,
          providerName: 'deterministic_fallback',
          aiAvailabilityNote: buildAiAvailabilityNote(),
        },
      };
    }

    try {
      const parsed = parseLlmJson<{
        summary?: Partial<AIRecommendationOutput>;
        blocks?: Array<Partial<DailyPlanBlock>>;
      }>(llmResult.text);
      const fallback = buildDeterministicPlanner(ctx);
      const blocks: DailyPlanBlock[] =
        Array.isArray(parsed.blocks) && parsed.blocks.length > 0
          ? parsed.blocks.slice(0, 6).map((b, i) => ({
              id: b.id || `plan-${i + 1}`,
              timeWindow: b.timeWindow || fallback.blocks[i % fallback.blocks.length].timeWindow,
              period: (['Morning', 'Midday', 'Afternoon', 'Evening'].includes(String(b.period))
                ? b.period
                : fallback.blocks[i % fallback.blocks.length].period) as DailyPlanBlock['period'],
              title: b.title || fallback.blocks[i % fallback.blocks.length].title,
              category: (['commute', 'outdoor_alt', 'indoor_air', 'sustainable_routine'].includes(String(b.category))
                ? b.category
                : 'indoor_air') as DailyPlanBlock['category'],
              guidance: b.guidance || fallback.blocks[i % fallback.blocks.length].guidance,
              alternative: b.alternative || fallback.blocks[i % fallback.blocks.length].alternative,
              reasoning: b.reasoning || fallback.blocks[i % fallback.blocks.length].reasoning,
              completed: false,
            }))
          : fallback.blocks;

      const output: PlannerResponse = {
        summary: {
          ...fallback.summary,
          ...parsed.summary,
          id: `plan-sum-${hooks.now()}`,
          generatedBy: 'llm',
          providerName: llmResult.provider,
          modelName: llmResult.model,
          generatedAt: new Date(hooks.now()).toISOString(),
        },
        blocks,
      };
      setCachedValue(cacheKey, output, hooks.now());
      return output;
    } catch {
      return buildDeterministicPlanner(ctx);
    }
  });
}

export async function generateChatReply(
  ctx: StructuredAIContext,
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<ChatMessage> {
  const compactCtx = compactContextForLlm(ctx);
  const rawMessage = userMessage.trim().slice(0, MAX_CHAT_MESSAGE_CHARS);
  const skipUnpaidGemini = containsSensitivePersonalData(rawMessage);
  const trimmedMessage = sanitizeTextForUnpaidProvider(rawMessage);
  const trimmedHistory = history.slice(-MAX_CHAT_HISTORY_MESSAGES).map((m) => ({
    role: m.role,
    content: sanitizeTextForUnpaidProvider(m.content.trim().slice(0, MAX_CHAT_HISTORY_CHARS)),
  }));

  const dedupeKey = `chat:${hashKey({
    models: getConfiguredAiModels(),
    order: getProviderOrder(),
    ctx: compactCtx,
    message: trimmedMessage,
    history: trimmedHistory,
  })}`;

  return runDeduplicated(dedupeKey, async () => {
    const prompt = `Answer the user's question using ONLY the provided StructuredAIContext and reliable public-health guidance.
Return a JSON object with exact keys:
{
  "answer": "clear, helpful, non-diagnostic conversational response",
  "recommendation": "concise takeaway action",
  "reasoning": "brief reasoning grounded in context",
  "confidenceOrUncertainty": "explicit uncertainty / data-limitation statement",
  "relevantDataReferences": ["exact figures/timestamps from context used"],
  "alternativeAction": "practical alternative if applicable",
  "assumptions": ["any assumptions made"]
}

Recent conversation:
${trimmedHistory.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n')}

User question: ${trimmedMessage}

StructuredAIContext:
${JSON.stringify(compactCtx)}`;

    const llmResult = await invokeLlmJson(prompt, 2048, { skipUnpaidGemini });
    if (llmResult) {
      try {
        const parsed = parseLlmJson<{
          answer?: string;
          recommendation?: string;
          reasoning?: string;
          confidenceOrUncertainty?: string;
          relevantDataReferences?: string[];
          alternativeAction?: string;
          assumptions?: string[];
        }>(llmResult.text);
        return {
          id: `msg-${hooks.now()}`,
          role: 'assistant',
          content: parsed.answer || 'Here is my assessment based on your current air quality and household context.',
          timestamp: new Date(hooks.now()).toISOString(),
          structured: {
            recommendation: parsed.recommendation,
            reasoning: parsed.reasoning,
            confidenceOrUncertainty: parsed.confidenceOrUncertainty,
            relevantDataReferences: parsed.relevantDataReferences,
            alternativeAction: parsed.alternativeAction,
            assumptions: parsed.assumptions,
            generatedBy: 'llm',
            providerName: llmResult.provider,
            modelName: llmResult.model,
          },
        };
      } catch {
        // fall through to deterministic grounded reply
      }
    }

  // Deterministic grounded chat fallback (never invents metrics)
  const aqi = ctx.environmentalData.usAqi;
  const pm25 = ctx.environmentalData.pm25;
  const pm10 = ctx.environmentalData.pm10;
  const no2 = ctx.environmentalData.no2;
  const o3 = ctx.environmentalData.o3;
  const equip = ctx.availableResources.equipment;
  const hasHepa = equip.hepaPurifiers > 0 || equip.hasCorsiRosenthalBox;
  const q = userMessage.toLowerCase();
  const baseRec = buildDeterministicRecommendation(ctx);

  let answer = `For ${ctx.location.name}, the latest ${ctx.environmentalData.primaryProvenance} reading (${ctx.dataTimestamps.observationTime}) shows US AQI ${
    aqi ?? 'unavailable'
  } (${ctx.environmentalData.category})${pm25 !== null ? ` and PM2.5 at ${pm25} µg/m³` : ''}. `;

  let tailoredRecommendation = baseRec.recommendation;
  let tailoredAlternative = baseRec.alternativeAction;

  const isRespiratoryQuery =
    q.includes('asthma') ||
    q.includes('breath') ||
    q.includes('lung') ||
    q.includes('health') ||
    q.includes('protect') ||
    q.includes('respirat') ||
    q.includes('inhaler');
  const isNo2Query = q.includes('no2') || q.includes('nitrogen') || q.includes('traffic') || q.includes('exhaust');
  const isPm25Query = q.includes('pm2.5') || q.includes('pm25') || q.includes('fine particle') || q.includes('particulate');
  const isPm10Query = q.includes('pm10') || q.includes('dust') || q.includes('coarse');
  const isOzoneQuery = q.includes('o3') || q.includes('ozone');
  const isPurifierBudgetQuery =
    q.includes('purifier') ||
    q.includes('hepa') ||
    q.includes('filter') ||
    q.includes('budget') ||
    q.includes('corsi') ||
    q.includes('cost') ||
    q.includes('cheap');

  if (isRespiratoryQuery) {
    const elevated = aqi !== null && aqi > 100;
    const filtrationTip = hasHepa
      ? 'Run your HEPA purifier or Corsi-Rosenthal box continuously in occupied rooms, especially the bedroom.'
      : equip.hasMerv13Hvac
      ? 'Run your MERV-13 HVAC fan on circulate and keep exterior doors and windows closed.'
      : 'Designate one low-source interior room with closed windows and consider a portable HEPA purifier or DIY Corsi-Rosenthal box.';
    const maskTip = elevated
      ? `Because US AQI is ${aqi} (>100), wear a well-fitted N95/KF94 respirator for unavoidable outdoor trips and limit prolonged or vigorous outdoor exertion.`
      : 'If outdoor air worsens above AQI 100 or symptoms feel triggered near roadways, wear a well-fitted N95/KF94 respirator and limit exertion.';

    answer += `For general public-health respiratory protection (not medical advice), follow your clinician's asthma or respiratory action plan and keep rescue inhalers accessible. Avoid triggers such as traffic exhaust, indoor cooking smoke, incense, and candles. ${filtrationTip} ${maskTip}`;
    tailoredRecommendation = `${filtrationTip} Keep rescue medications handy per your clinician's plan and avoid pollution triggers.`;
    tailoredAlternative =
      ctx.environmentalData.next12hLowestAqi !== null
        ? `Schedule essential errands during the lowest 12h forecast window (~${ctx.environmentalData.next12hLowestAqi} AQI) using a fitted N95/KF94 mask.`
        : 'Use a fitted N95/KF94 mask outdoors and shift exercise indoors.';
  } else if (isNo2Query) {
    answer += `Current NO2 is ${no2 !== null ? `${no2} µg/m³` : 'unavailable'}. Nitrogen dioxide concentrates along busy traffic corridors and near unvented gas cooking appliances. Walk or cycle on side streets away from idling vehicles, set car climate control to recirculation in heavy traffic, and run your kitchen exhaust fan while cooking.`;
  } else if (isPm25Query) {
    answer += `Fine particulate matter (PM2.5) is ${pm25 !== null ? `${pm25} µg/m³` : 'unavailable'}. Because PM2.5 particles are small enough to infiltrate indoors and reach deep airways, keeping windows closed when outdoor AQI is elevated, running HEPA/MERV-13 filtration, and wearing a fitted N95/KF94 outdoors are the most effective exposure-reduction steps.`;
  } else if (isPm10Query) {
    answer += `Coarse particulate matter (PM10) is ${pm10 !== null ? `${pm10} µg/m³` : 'unavailable'}. PM10 is often elevated near road dust, construction, and dry windblown corridors. Limit outdoor exertion near dusty roadways, wipe indoor surfaces with a damp cloth rather than dry sweeping, and keep entry doors sealed.`;
  } else if (isOzoneQuery) {
    answer += `Surface ozone (O3) is ${o3 !== null ? `${o3} µg/m³` : 'unavailable'}. Ground-level ozone typically rises during sunny afternoon hours and can irritate airways even when skies look clear. Schedule outdoor workouts earlier in the morning or move high-exertion sessions indoors if ozone climbs.`;
  } else if (isPurifierBudgetQuery) {
    const wantsLowCost =
      ctx.availableResources.budgetConstraint === 'low' ||
      q.includes('low budget') ||
      q.includes('cheap') ||
      q.includes('corsi');
    const budgetGuidance = wantsLowCost
      ? 'For a low-budget setup, a DIY Corsi-Rosenthal box (box fan + MERV-13 filters) delivers high clean-air delivery rate at low cost; pair it with sealing window gaps, damp mopping, and avoiding indoor smoke or incense.'
      : ctx.availableResources.budgetConstraint === 'moderate'
      ? 'On a moderate budget, prioritize a true-HEPA purifier (without ionizers) sized for the main bedroom first, keep windows sealed during smog peaks, and replace pre-filters on schedule.'
      : 'With a flexible budget, run true-HEPA purifiers in bedrooms and living areas continuously, pair with MERV-13 central filtration if available, and use an indoor PM2.5 monitor to time brief ventilation.';
    answer += `You currently list ${equip.hepaPurifiers} HEPA purifier(s), ${
      equip.hasCorsiRosenthalBox ? 'a Corsi-Rosenthal box' : 'no DIY box filter'
    }, and ${equip.hasMerv13Hvac ? 'MERV-13 HVAC' : 'standard HVAC/no MERV-13'}. ${budgetGuidance}`;
  } else if (q.includes('window') || q.includes('ventilat')) {
    answer +=
      aqi !== null && aqi > 100
        ? `Because outdoor AQI is ${aqi}, keeping windows closed and running indoor filtration is generally preferable right now. If you need fresh air, wait for a lower-AQI window (next 12h forecast low: ${
            ctx.environmentalData.next12hLowestAqi ?? 'not available'
          }) and ventilate briefly.`
        : `Outdoor AQI is ${aqi ?? 'moderate'}, so brief cross-ventilation away from busy roads is reasonable, especially if indoor cooking smoke is present.`;
  } else if (q.includes('mask') || q.includes('commut') || q.includes('school')) {
    answer += `For your ${ctx.userPreferences.commuteMode.replace('_', ' ')} commute (${ctx.userSchedule.morningCommuteWindow}), ${
      aqi !== null && aqi > 150
        ? 'a well-fitted N95/KF94 respirator is recommended outdoors, and vehicle recirculation mode helps limit cabin intake.'
        : 'reducing time near idling traffic and monitoring sensitive household members is prudent.'
    }`;
  } else if (q.includes('run') || q.includes('exercis') || q.includes('outdoor')) {
    answer +=
      aqi !== null && aqi > 120
        ? `During your ${ctx.userSchedule.outdoorExerciseWindow} window, moving vigorous exercise indoors will reduce inhaled particulate dose compared with exercising outdoors at AQI ${aqi}.`
        : `Moderate outdoor activity is reasonable at AQI ${aqi ?? 'current levels'}, though sensitive individuals should pace exertion.`;
  } else {
    answer += baseRec.recommendation;
  }

    return {
      id: `msg-${hooks.now()}`,
      role: 'assistant',
      content: answer,
      timestamp: new Date(hooks.now()).toISOString(),
      structured: {
        recommendation: tailoredRecommendation,
        reasoning: baseRec.reasoning,
        confidenceOrUncertainty: `${baseRec.confidenceOrUncertainty} (Running in deterministic public-health mode; configure GEMINI_API_KEY or GROQ_API_KEY on the server for live LLM dialogue.)`,
        relevantDataReferences: baseRec.relevantDataReferences,
        alternativeAction: tailoredAlternative,
        assumptions: baseRec.assumptions,
        generatedBy: 'deterministic_fallback',
        providerName: 'deterministic_fallback',
        aiAvailabilityNote: buildAiAvailabilityNote(),
      },
    };
  });
}
