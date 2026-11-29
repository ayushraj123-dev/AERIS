import { getDb } from '../db.js';
import type {
  ProviderErrorCategory,
  ProviderId,
  ProvidersStatusResponse,
  ProviderTelemetry,
} from '../../shared/types.js';

export type PersistableProvider =
  | 'open_meteo_aq'
  | 'open_meteo_weather'
  | 'met_no_weather'
  | 'openaq'
  | 'xkdr'
  | 'geocode'
  | 'radar';

interface ProviderPolicy {
  provider: ProviderId;
  displayName: string;
  dataType: ProviderTelemetry['dataType'];
  cacheEligible: boolean;
  maxConcurrent: number;
  timeoutMs: number;
  maxRetries: number;
  failureThreshold: number;
  cooldownMs: number;
  attribution: string;
  termsNote: string;
}

const PROVIDER_POLICIES: Record<ProviderId, ProviderPolicy> = {
  waqi: {
    provider: 'waqi',
    displayName: 'WAQI Ground Network',
    dataType: 'measured_station',
    cacheEligible: false, // WAQI ToS prohibits caching/archiving/redistribution
    maxConcurrent: 4,
    timeoutMs: 6500,
    maxRetries: 1,
    failureThreshold: 3,
    cooldownMs: 60_000,
    attribution: 'World Air Quality Index Project + originating EPA',
    termsNote: 'Ephemeral live-only fetch; never persisted or archived in DB.',
  },
  openaq: {
    provider: 'openaq',
    displayName: 'OpenAQ v3',
    dataType: 'measured_station',
    cacheEligible: true,
    maxConcurrent: 3,
    timeoutMs: 6500,
    maxRetries: 1,
    failureThreshold: 3,
    cooldownMs: 60_000,
    attribution: 'OpenAQ v3 Open Air Quality Network',
    termsNote: 'Respects X-RateLimit headers; short TTL persistent cache permitted.',
  },
  xkdr: {
    provider: 'xkdr',
    displayName: 'xKDR India Air Quality',
    dataType: 'historical_context',
    cacheEligible: true,
    maxConcurrent: 2,
    timeoutMs: 8000,
    maxRetries: 1,
    failureThreshold: 3,
    cooldownMs: 120_000,
    attribution: 'XKDR Forum (CC BY 4.0) — Historical CPCB CAAQM & US Embassy',
    termsNote: 'Periodic archive (not real-time); CC BY 4.0 attribution required.',
  },
  open_meteo_aq: {
    provider: 'open_meteo_aq',
    displayName: 'Open-Meteo CAMS Air Quality',
    dataType: 'modeled_air_quality',
    cacheEligible: true,
    maxConcurrent: 2,
    timeoutMs: 7000,
    maxRetries: 1,
    failureThreshold: 2,
    cooldownMs: 300_000,
    attribution: 'Open-Meteo CAMS Atmospheric Model',
    termsNote: 'Modeled forecast/analysis; persistent cache + SWR enabled.',
  },
  open_meteo_weather: {
    provider: 'open_meteo_weather',
    displayName: 'Open-Meteo Weather',
    dataType: 'weather',
    cacheEligible: true,
    maxConcurrent: 3,
    timeoutMs: 7000,
    maxRetries: 1,
    failureThreshold: 3,
    cooldownMs: 180_000,
    attribution: 'Open-Meteo Weather Forecast',
    termsNote: 'Meteorological context; persistent cache + SWR enabled.',
  },
  cloudflare_weather_proxy: {
    provider: 'cloudflare_weather_proxy',
    displayName: 'Cloudflare Weather Proxy',
    dataType: 'weather',
    cacheEligible: false,
    maxConcurrent: 3,
    timeoutMs: 8500,
    maxRetries: 1,
    failureThreshold: 3,
    cooldownMs: 120_000,
    attribution: 'Open-Meteo Weather via Cloudflare Worker',
    termsNote: 'Edge-cached proxy for Open-Meteo Weather; shared-secret authenticated.',
  },
  met_no_weather: {
    provider: 'met_no_weather',
    displayName: 'MET Norway Locationforecast',
    dataType: 'weather',
    cacheEligible: true,
    maxConcurrent: 2,
    timeoutMs: 7500,
    maxRetries: 1,
    failureThreshold: 3,
    cooldownMs: 300_000,
    attribution: 'MET Norway Locationforecast 2.0',
    termsNote: 'Modeled forecast backup; minimum 3h identical-coordinate interval + Expires/If-Modified-Since.',
  },
  rainviewer: {
    provider: 'rainviewer',
    displayName: 'RainViewer Radar',
    dataType: 'radar',
    cacheEligible: true,
    maxConcurrent: 2,
    timeoutMs: 6000,
    maxRetries: 1,
    failureThreshold: 3,
    cooldownMs: 120_000,
    attribution: 'RainViewer Weather Radar',
    termsNote: 'Radar tile metadata; cached for 5 minutes.',
  },
};

interface ProviderRuntimeState {
  circuitState: 'closed' | 'open' | 'half_open';
  consecutiveFailures: number;
  circuitOpenUntilMs: number;
  cooldownUntilMs: number;
  lastSuccessAt: string | null;
  lastObservationTime: string | null;
  lastFetchTime: string | null;
  lastErrorCategory: ProviderErrorCategory | null;
  lastErrorMessage: string | null;
  recent429Timestamps: number[];
  totalRequests: number;
  cacheHits: number;
  staleCacheHits: number;
  activeRequests: number;
  waitQueue: Array<() => void>;
}

const runtimeStates = new Map<ProviderId, ProviderRuntimeState>();
const inFlightRequests = new Map<string, Promise<unknown>>();
const memoryCache = new Map<
  string,
  {
    provider: PersistableProvider;
    payload: unknown;
    observedAt: string | null;
    fetchedAt: string;
    freshUntilMs: number;
    staleUntilMs: number;
  }
>();

const MAX_MEMORY_CACHE_ENTRIES = 250;
const MAX_DB_CACHE_ENTRIES = 500;
let lastDbCleanupMs = 0;
let testCacheEpoch = 0;
const TEST_PROCESS_NONCE = Math.random().toString(36).slice(2, 8);

function buildCacheKey(provider: PersistableProvider, cacheKey: string): string {
  return testCacheEpoch > 0
    ? `t${TEST_PROCESS_NONCE}_${testCacheEpoch}:${provider}:${cacheKey}`
    : `${provider}:${cacheKey}`;
}

function getState(provider: ProviderId): ProviderRuntimeState {
  let state = runtimeStates.get(provider);
  if (!state) {
    state = {
      circuitState: 'closed',
      consecutiveFailures: 0,
      circuitOpenUntilMs: 0,
      cooldownUntilMs: 0,
      lastSuccessAt: null,
      lastObservationTime: null,
      lastFetchTime: null,
      lastErrorCategory: null,
      lastErrorMessage: null,
      recent429Timestamps: [],
      totalRequests: 0,
      cacheHits: 0,
      staleCacheHits: 0,
      activeRequests: 0,
      waitQueue: [],
    };
    runtimeStates.set(provider, state);
  }
  return state;
}

export function coordCacheKey(lat: number, lon: number, decimals = 2): string {
  return `${lat.toFixed(decimals)},${lon.toFixed(decimals)}`;
}

export function isProviderConfigured(provider: ProviderId): boolean {
  switch (provider) {
    case 'waqi':
      return Boolean((process.env.WAQI_API_TOKEN || process.env.WAQI_API_KEY || '').trim());
    case 'openaq':
      return Boolean((process.env.OPENAQ_API_KEY || '').trim());
    case 'xkdr':
      return Boolean((process.env.XKDR_API_KEY || '').trim() || process.env.VITEST !== 'true');
    case 'cloudflare_weather_proxy':
      return Boolean(
        (process.env.OPEN_METEO_WEATHER_PROXY_URL || '').trim() &&
          (process.env.OPEN_METEO_WEATHER_PROXY_SECRET || '').trim()
      );
    case 'met_no_weather':
      return Boolean(
        (process.env.METNO_USER_AGENT || '').trim() ||
          'AERIS/1.0 (https://aeris-inm2.onrender.com; https://aeris-inm2.onrender.com/contact)'
      );
    case 'open_meteo_aq':
    case 'open_meteo_weather':
    case 'rainviewer':
      return true;
  }
}

export function parseRetryAfterMs(headerValue: string | null, defaultMs: number): number {
  if (!headerValue) return defaultMs;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(15 * 60_000, Math.max(1000, Math.round(seconds * 1000)));
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.min(15 * 60_000, Math.max(1000, parsedDate - Date.now()));
  }
  return defaultMs;
}

function jitteredBackoffMs(attempt: number, baseMs = 450): number {
  const exp = baseMs * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(5000, exp + jitter);
}

async function acquireSlot(provider: ProviderId): Promise<void> {
  const policy = PROVIDER_POLICIES[provider];
  const state = getState(provider);
  if (state.activeRequests < policy.maxConcurrent) {
    state.activeRequests += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    state.waitQueue.push(() => {
      state.activeRequests += 1;
      resolve();
    });
  });
}

function releaseSlot(provider: ProviderId): void {
  const state = getState(provider);
  state.activeRequests = Math.max(0, state.activeRequests - 1);
  const next = state.waitQueue.shift();
  if (next) next();
}

export function recordProviderSuccess(
  provider: ProviderId,
  observationTime?: string | null
): void {
  const state = getState(provider);
  const nowIso = new Date().toISOString();
  state.circuitState = 'closed';
  state.consecutiveFailures = 0;
  state.circuitOpenUntilMs = 0;
  state.cooldownUntilMs = 0;
  state.lastSuccessAt = nowIso;
  state.lastFetchTime = nowIso;
  if (observationTime) {
    state.lastObservationTime = observationTime;
  }
  state.lastErrorCategory = null;
  state.lastErrorMessage = null;

  void getDb()
    .then((db) => db.run(`DELETE FROM provider_circuit_state WHERE provider = ?`, [provider]))
    .catch(() => {});
}

function persistCircuitCooldown(
  provider: ProviderId,
  untilMs: number,
  category: ProviderErrorCategory,
  message: string
): void {
  const epochAtWrite = testCacheEpoch;
  void getDb()
    .then((db) => {
      if (epochAtWrite !== testCacheEpoch) return;
      return db.run(
        `INSERT INTO provider_circuit_state (provider, cooldown_until, last_error_category, last_error_message, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(provider) DO UPDATE SET
           cooldown_until = excluded.cooldown_until,
           last_error_category = excluded.last_error_category,
           last_error_message = excluded.last_error_message,
           updated_at = excluded.updated_at`,
        [provider, new Date(untilMs).toISOString(), category, message, new Date().toISOString()]
      );
    })
    .catch(() => {});
}

export async function hydrateProviderCircuitState(provider: ProviderId): Promise<void> {
  if (testCacheEpoch > 0) return;
  const state = getState(provider);
  if (state.cooldownUntilMs > Date.now()) return;
  try {
    const db = await getDb();
    const row = await db.get<{
      cooldown_until: string | null;
      last_error_category: ProviderErrorCategory | null;
      last_error_message: string | null;
    }>(
      `SELECT cooldown_until, last_error_category, last_error_message FROM provider_circuit_state WHERE provider = ?`,
      [provider]
    );
    if (!row?.cooldown_until) return;
    const untilMs = Date.parse(row.cooldown_until);
    if (Number.isFinite(untilMs) && untilMs > Date.now()) {
      state.cooldownUntilMs = untilMs;
      state.circuitOpenUntilMs = untilMs;
      state.circuitState = 'open';
      state.lastErrorCategory = row.last_error_category;
      state.lastErrorMessage = row.last_error_message;
    }
  } catch {
    // Non-fatal
  }
}

export function recordProviderFailure(
  provider: ProviderId,
  category: ProviderErrorCategory,
  message: string,
  cooldownMsOverride?: number
): void {
  const policy = PROVIDER_POLICIES[provider];
  const state = getState(provider);
  const now = Date.now();
  state.lastFetchTime = new Date(now).toISOString();
  state.lastErrorCategory = category;
  state.lastErrorMessage = message;
  state.consecutiveFailures += 1;

  if (category === 'rate_limit') {
    state.recent429Timestamps = state.recent429Timestamps.filter((ts) => now - ts < 3600_000);
    state.recent429Timestamps.push(now);
    const cd = cooldownMsOverride ?? policy.cooldownMs;
    state.cooldownUntilMs = Math.max(state.cooldownUntilMs, now + cd);
    state.circuitState = 'open';
    state.circuitOpenUntilMs = state.cooldownUntilMs;
    persistCircuitCooldown(provider, state.cooldownUntilMs, category, message);
    return;
  }

  if (state.consecutiveFailures >= policy.failureThreshold) {
    state.circuitState = 'open';
    state.circuitOpenUntilMs = now + (cooldownMsOverride ?? policy.cooldownMs);
    persistCircuitCooldown(provider, state.circuitOpenUntilMs, category, message);
  }
}

export function canAttemptProvider(provider: ProviderId): { allowed: boolean; reason?: string } {
  if (!isProviderConfigured(provider)) {
    return { allowed: false, reason: `${provider} is not configured` };
  }
  const state = getState(provider);
  const now = Date.now();
  if (state.cooldownUntilMs > now) {
    return { allowed: false, reason: `${provider} rate-limit cooldown active` };
  }
  if (state.circuitState === 'open') {
    if (now >= state.circuitOpenUntilMs) {
      state.circuitState = 'half_open';
      return { allowed: true };
    }
    return { allowed: false, reason: `${provider} circuit breaker open` };
  }
  return { allowed: true };
}

export class ProviderRequestError extends Error {
  readonly category: ProviderErrorCategory;
  readonly httpStatus?: number;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    category: ProviderErrorCategory,
    httpStatus?: number,
    retryAfterMs?: number
  ) {
    super(message);
    this.name = 'ProviderRequestError';
    this.category = category;
    this.httpStatus = httpStatus;
    this.retryAfterMs = retryAfterMs;
  }
}

export async function executeProviderFetch<T>(options: {
  provider: ProviderId;
  dedupeKey?: string;
  url: string;
  headers?: Record<string, string>;
  parse: (res: Response) => Promise<{ data: T; observationTime?: string | null }>;
}): Promise<T> {
  const { provider, dedupeKey, url, headers, parse } = options;
  const fullDedupeKey = dedupeKey ? `${provider}:${dedupeKey}` : null;

  if (fullDedupeKey) {
    const existing = inFlightRequests.get(fullDedupeKey);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const runPromise = (async (): Promise<T> => {
    await hydrateProviderCircuitState(provider);
    const gate = canAttemptProvider(provider);
    if (!gate.allowed) {
      throw new ProviderRequestError(
        gate.reason || `${provider} unavailable`,
        isProviderConfigured(provider) ? 'rate_limit' : 'unconfigured'
      );
    }

    const policy = PROVIDER_POLICIES[provider];
    const state = getState(provider);
    await acquireSlot(provider);

    try {
      let lastErr: ProviderRequestError | null = null;
      for (let attempt = 0; attempt <= policy.maxRetries; attempt += 1) {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, jitteredBackoffMs(attempt - 1)));
        }

        state.totalRequests += 1;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), policy.timeoutMs);

        try {
          const res = await fetch(url, { headers, signal: controller.signal });

          // Respect OpenAQ X-RateLimit-Remaining if exhausted
          const remainingHeader = res.headers.get('x-ratelimit-remaining');
          const resetHeader = res.headers.get('x-ratelimit-reset');
          if (remainingHeader !== null && Number(remainingHeader) === 0 && resetHeader) {
            const resetSec = Number(resetHeader);
            if (Number.isFinite(resetSec) && resetSec > 0) {
              const resetMs = resetSec > 1_000_000_000 ? resetSec * 1000 - Date.now() : resetSec * 1000;
              if (resetMs > 0) {
                state.cooldownUntilMs = Math.max(state.cooldownUntilMs, Date.now() + Math.min(resetMs, 300_000));
              }
            }
          }

          if (res.status === 429) {
            const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), policy.cooldownMs);
            const err = new ProviderRequestError(
              `${policy.displayName} returned HTTP 429`,
              'rate_limit',
              429,
              retryAfterMs
            );
            recordProviderFailure(provider, 'rate_limit', err.message, retryAfterMs);
            throw err;
          }

          if (res.status === 401 || res.status === 403) {
            const err = new ProviderRequestError(
              `${policy.displayName} authentication failed (HTTP ${res.status})`,
              'auth',
              res.status
            );
            recordProviderFailure(provider, 'auth', err.message);
            throw err;
          }

          if (res.status >= 400 && res.status < 500) {
            const err = new ProviderRequestError(
              `${policy.displayName} client error HTTP ${res.status}`,
              'upstream_error',
              res.status
            );
            recordProviderFailure(provider, 'upstream_error', err.message);
            throw err;
          }

          if (!res.ok) {
            lastErr = new ProviderRequestError(
              `${policy.displayName} returned HTTP ${res.status}`,
              'upstream_error',
              res.status
            );
            continue;
          }

          const parsed = await parse(res);
          recordProviderSuccess(provider, parsed.observationTime);
          return parsed.data;
        } catch (err) {
          if (err instanceof ProviderRequestError) {
            // Never retry 429 or 401/403/4xx
            if (err.category === 'rate_limit' || err.category === 'auth' || (err.httpStatus && err.httpStatus < 500)) {
              throw err;
            }
            lastErr = err;
          } else if (err instanceof Error && err.name === 'AbortError') {
            lastErr = new ProviderRequestError(`${policy.displayName} timed out`, 'timeout');
          } else {
            lastErr = new ProviderRequestError(
              `${policy.displayName} network failure`,
              'network'
            );
          }
        } finally {
          clearTimeout(timer);
        }
      }

      const finalErr =
        lastErr || new ProviderRequestError(`${policy.displayName} failed`, 'upstream_error');
      recordProviderFailure(provider, finalErr.category, finalErr.message);
      throw finalErr;
    } finally {
      releaseSlot(provider);
    }
  })();

  if (fullDedupeKey) {
    inFlightRequests.set(fullDedupeKey, runPromise);
    runPromise
      .finally(() => {
        inFlightRequests.delete(fullDedupeKey);
      })
      .catch(() => {});
  }

  return runPromise;
}

export interface PersistentCacheResult<T> {
  data: T;
  isStale: boolean;
  observedAt: string | null;
  fetchedAt: string;
}

/**
 * Reads from terms-compliant cache (memory L1 + Neon/SQLite L2).
 * NEVER reads or stores WAQI data.
 */
export async function readCompliantCache<T>(
  provider: PersistableProvider,
  cacheKey: string,
  allowStale = false
): Promise<PersistentCacheResult<T> | null> {
  const fullKey = buildCacheKey(provider, cacheKey);
  const now = Date.now();
  const state =
    provider === 'geocode'
      ? null
      : getState(provider === 'radar' ? 'rainviewer' : provider);

  const mem = memoryCache.get(fullKey);
  if (mem) {
    if (mem.freshUntilMs > now) {
      if (state) state.cacheHits += 1;
      return {
        data: mem.payload as T,
        isStale: false,
        observedAt: mem.observedAt,
        fetchedAt: mem.fetchedAt,
      };
    }
    if (allowStale && mem.staleUntilMs > now) {
      if (state) state.staleCacheHits += 1;
      return {
        data: mem.payload as T,
        isStale: true,
        observedAt: mem.observedAt,
        fetchedAt: mem.fetchedAt,
      };
    }
  }

  try {
    const db = await getDb();
    const row = await db.get<{
      payload_json: string;
      observed_at: string | null;
      fetched_at: string;
      fresh_until: string;
      stale_until: string;
    }>(
      `SELECT payload_json, observed_at, fetched_at, fresh_until, stale_until
       FROM provider_response_cache
       WHERE cache_key = ? AND provider = ?`,
      [fullKey, provider]
    );

    if (!row) return null;
    const freshUntilMs = Date.parse(row.fresh_until);
    const staleUntilMs = Date.parse(row.stale_until);
    if (!Number.isFinite(staleUntilMs) || staleUntilMs <= now) {
      return null;
    }

    const isFresh = Number.isFinite(freshUntilMs) && freshUntilMs > now;
    if (!isFresh && !allowStale) {
      return null;
    }

    const parsed = JSON.parse(row.payload_json) as T;
    if (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey) memoryCache.delete(oldestKey);
    }
    memoryCache.set(fullKey, {
      provider,
      payload: parsed,
      observedAt: row.observed_at,
      fetchedAt: row.fetched_at,
      freshUntilMs: Number.isFinite(freshUntilMs) ? freshUntilMs : now,
      staleUntilMs,
    });

    if (isFresh) {
      if (state) state.cacheHits += 1;
    } else {
      if (state) state.staleCacheHits += 1;
    }

    return {
      data: parsed,
      isStale: !isFresh,
      observedAt: row.observed_at,
      fetchedAt: row.fetched_at,
    };
  } catch {
    return null;
  }
}

/**
 * Writes to terms-compliant cache (memory L1 + Neon/SQLite L2).
 * Explicitly rejects WAQI to enforce WAQI Terms of Service.
 */
export async function writeCompliantCache<T>(options: {
  provider: PersistableProvider;
  cacheKey: string;
  dataType: string;
  coordKey?: string | null;
  payload: T;
  observedAt?: string | null;
  freshTtlMs: number;
  staleTtlMs: number;
}): Promise<void> {
  const { provider, cacheKey, dataType, coordKey, payload, observedAt, freshTtlMs, staleTtlMs } =
    options;
  if ((provider as string) === 'waqi') {
    throw new Error('Compliance violation: WAQI data must never be persisted to cache.');
  }

  const fullKey = buildCacheKey(provider, cacheKey);
  const now = Date.now();
  const fetchedAt = new Date(now).toISOString();
  const freshUntilMs = now + freshTtlMs;
  const staleUntilMs = now + Math.max(freshTtlMs, staleTtlMs);

  if (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(fullKey, {
    provider,
    payload,
    observedAt: observedAt ?? null,
    fetchedAt,
    freshUntilMs,
    staleUntilMs,
  });

  try {
    const db = await getDb();
    await db.run(
      `INSERT INTO provider_response_cache (
         cache_key, provider, data_type, coord_key, payload_json, observed_at, fetched_at, fresh_until, stale_until
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET
         payload_json = excluded.payload_json,
         observed_at = excluded.observed_at,
         fetched_at = excluded.fetched_at,
         fresh_until = excluded.fresh_until,
         stale_until = excluded.stale_until`,
      [
        fullKey,
        provider,
        dataType,
        coordKey ?? null,
        JSON.stringify(payload),
        observedAt ?? null,
        fetchedAt,
        new Date(freshUntilMs).toISOString(),
        new Date(staleUntilMs).toISOString(),
      ]
    );

    if (now - lastDbCleanupMs > 5 * 60_000) {
      lastDbCleanupMs = now;
      await db.run(`DELETE FROM provider_response_cache WHERE stale_until <= ?`, [
        new Date(now).toISOString(),
      ]);
      const countRow = await db.get<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM provider_response_cache`
      );
      const count = Number(countRow?.cnt ?? 0);
      if (count > MAX_DB_CACHE_ENTRIES) {
        const excess = count - MAX_DB_CACHE_ENTRIES;
        await db.run(
          `DELETE FROM provider_response_cache
           WHERE cache_key IN (
             SELECT cache_key FROM provider_response_cache
             ORDER BY fetched_at ASC
             LIMIT ?
           )`,
          [excess]
        );
      }
    }
  } catch {
    // Non-fatal if DB write fails; memory L1 still holds the entry
  }
}

export async function getProvidersStatus(): Promise<ProvidersStatusResponse> {
  const now = Date.now();
  const providerList: ProviderTelemetry[] = (Object.keys(PROVIDER_POLICIES) as ProviderId[]).map(
    (id) => {
      const policy = PROVIDER_POLICIES[id];
      const state = getState(id);
      const configured = isProviderConfigured(id);
      state.recent429Timestamps = state.recent429Timestamps.filter((ts) => now - ts < 3600_000);

      let availability: ProviderTelemetry['availability'] = 'healthy';
      if (!configured) {
        availability = 'unconfigured';
      } else if (state.cooldownUntilMs > now) {
        availability = 'rate_limited';
      } else if (state.circuitState === 'open' && state.circuitOpenUntilMs > now) {
        availability = 'circuit_open';
      } else if (state.lastErrorCategory && state.consecutiveFailures > 0) {
        availability = 'degraded';
      } else if (
        state.totalRequests === 0 &&
        state.cacheHits === 0 &&
        state.staleCacheHits === 0
      ) {
        availability = 'untested';
      }

      return {
        provider: id,
        displayName: policy.displayName,
        dataType: policy.dataType,
        configured,
        availability,
        circuitState:
          state.circuitState === 'open' && now >= state.circuitOpenUntilMs
            ? 'half_open'
            : state.circuitState,
        circuitOpenUntil:
          state.circuitOpenUntilMs > now ? new Date(state.circuitOpenUntilMs).toISOString() : null,
        cooldownUntil:
          state.cooldownUntilMs > now ? new Date(state.cooldownUntilMs).toISOString() : null,
        lastSuccessAt: state.lastSuccessAt,
        lastObservationTime: state.lastObservationTime,
        lastFetchTime: state.lastFetchTime,
        lastErrorCategory: state.lastErrorCategory,
        lastErrorMessage: state.lastErrorMessage,
        recent429Count: state.recent429Timestamps.length,
        totalRequests: state.totalRequests,
        cacheHits: state.cacheHits,
        staleCacheHits: state.staleCacheHits,
        cacheEligible: policy.cacheEligible,
        attribution: policy.attribution,
        termsNote: policy.termsNote,
      };
    }
  );

  let persistentEntries = 0;
  try {
    const db = await getDb();
    const row = await db.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM provider_response_cache`
    );
    persistentEntries = Number(row?.cnt ?? 0);
  } catch {
    persistentEntries = 0;
  }

  const healthyCore = providerList.some(
    (p) =>
      (p.provider === 'waqi' || p.provider === 'open_meteo_aq' || p.provider === 'openaq') &&
      p.configured &&
      p.availability === 'healthy'
  );
  const anyAvailable = providerList.some((p) => p.configured && p.availability !== 'circuit_open');

  return {
    timestamp: new Date(now).toISOString(),
    overallStatus: healthyCore ? 'healthy' : anyAvailable ? 'degraded' : 'unavailable',
    cacheStats: {
      persistentEntries,
      inFlightRequests: inFlightRequests.size,
      waqiPersistedCount: 0,
    },
    providers: providerList,
  };
}

export function resetProviderOrchestratorForTests(): void {
  runtimeStates.clear();
  inFlightRequests.clear();
  memoryCache.clear();
  lastDbCleanupMs = 0;
  testCacheEpoch += 1;
}
