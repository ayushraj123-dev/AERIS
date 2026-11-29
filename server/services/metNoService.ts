import {
  coordCacheKey,
  executeProviderFetch,
  ProviderRequestError,
  readCompliantCache,
  recordProviderSuccess,
  writeCompliantCache,
} from './providerOrchestrator.js';

export const DEFAULT_METNO_USER_AGENT =
  'AERIS/1.0 (https://aeris-inm2.onrender.com; https://aeris-inm2.onrender.com/contact)';
export const METNO_MIN_REFRESH_INTERVAL_MS = 3 * 60 * 60_000; // 3 hours
const METNO_STALE_TTL_MS = 12 * 60 * 60_000; // 12 hours

export interface MetNoCachedPayload {
  forecastTime: string;
  temperatureC: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  surfacePressureHpa: number | null;
  precipitationMm: number | null;
  lastModified?: string | null;
  expiresAt?: string | null;
}

export function getMetNoUserAgent(): string {
  const configured = (process.env.METNO_USER_AGENT || '').trim();
  const ua = configured || DEFAULT_METNO_USER_AGENT;
  const lower = ua.toLowerCase();
  if (
    !ua ||
    ua.length < 10 ||
    lower.startsWith('mozilla/') ||
    lower.startsWith('curl/') ||
    lower.startsWith('python-requests') ||
    lower === 'node-fetch'
  ) {
    throw new ProviderRequestError(
      'METNO_USER_AGENT must be a genuine identifying application User-Agent',
      'auth'
    );
  }
  return ua;
}

export function normalizeMetNoCoord(val: number): string {
  return Number(val.toFixed(4)).toString();
}

function toFiniteOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function parseMetNoLocationforecast(
  rawJson: unknown,
  nowMs = Date.now()
): MetNoCachedPayload {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new ProviderRequestError('Malformed MET Norway Locationforecast payload', 'parse_error');
  }
  const properties = (rawJson as { properties?: unknown }).properties as
    | {
        timeseries?: Array<{
          time?: unknown;
          data?: {
            instant?: {
              details?: {
                air_temperature?: unknown;
                relative_humidity?: unknown;
                wind_speed?: unknown;
                wind_from_direction?: unknown;
                air_pressure_at_sea_level?: unknown;
              };
            };
            next_1_hours?: {
              details?: { precipitation_amount?: unknown };
            };
          };
        }>;
      }
    | undefined;

  const series = properties?.timeseries;
  if (!Array.isArray(series) || series.length === 0) {
    throw new ProviderRequestError('MET Norway Locationforecast timeseries missing', 'parse_error');
  }

  let bestEntry = series[0];
  let bestDiff = Infinity;
  for (const entry of series) {
    if (typeof entry?.time !== 'string') continue;
    const ts = Date.parse(entry.time);
    if (!Number.isFinite(ts)) continue;
    const diff = Math.abs(ts - nowMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestEntry = entry;
    }
  }

  const forecastTime =
    typeof bestEntry?.time === 'string' && bestEntry.time.trim()
      ? bestEntry.time
      : new Date(nowMs).toISOString();
  const details = bestEntry?.data?.instant?.details ?? {};
  const windMs = toFiniteOrNull(details.wind_speed);

  return {
    forecastTime,
    temperatureC: toFiniteOrNull(details.air_temperature),
    humidityPct: toFiniteOrNull(details.relative_humidity),
    windSpeedKmh: windMs !== null ? Number((windMs * 3.6).toFixed(1)) : null,
    windDirectionDeg: toFiniteOrNull(details.wind_from_direction),
    surfacePressureHpa: toFiniteOrNull(details.air_pressure_at_sea_level),
    precipitationMm: toFiniteOrNull(bestEntry?.data?.next_1_hours?.details?.precipitation_amount),
  };
}

export async function fetchMetNoWeather(
  latitude: number,
  longitude: number
): Promise<{ data: MetNoCachedPayload; isStale: boolean }> {
  const cKey = coordCacheKey(latitude, longitude, 2);
  const cacheKey = `metno:${cKey}`;

  const cached = await readCompliantCache<MetNoCachedPayload>('met_no_weather', cacheKey, true);
  if (cached && !cached.isStale) {
    return { data: cached.data, isStale: false };
  }

  const userAgent = getMetNoUserAgent();
  const latStr = normalizeMetNoCoord(latitude);
  const lonStr = normalizeMetNoCoord(longitude);
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${encodeURIComponent(
    latStr
  )}&lon=${encodeURIComponent(lonStr)}`;

  const headers: Record<string, string> = {
    'User-Agent': userAgent,
    Accept: 'application/json',
  };
  if (cached?.data?.lastModified) {
    headers['If-Modified-Since'] = cached.data.lastModified;
  }

  try {
    const result = await executeProviderFetch<{
      payload: MetNoCachedPayload;
      freshTtlMs: number;
    }>({
      provider: 'met_no_weather',
      dedupeKey: cacheKey,
      url,
      headers,
      parse: async (res) => {
        if (res.status === 304 && cached?.data) {
          const expiresHeader = res.headers.get('Expires');
          const expiresMs = expiresHeader ? Date.parse(expiresHeader) - Date.now() : 0;
          const freshTtlMs = Math.max(
            METNO_MIN_REFRESH_INTERVAL_MS,
            Number.isFinite(expiresMs) ? expiresMs : 0
          );
          recordProviderSuccess('met_no_weather', cached.data.forecastTime);
          return {
            data: { payload: cached.data, freshTtlMs },
            observationTime: cached.data.forecastTime,
          };
        }

        const rawJson = (await res.json()) as unknown;
        const parsed = parseMetNoLocationforecast(rawJson);
        const lastModified = res.headers.get('Last-Modified');
        const expiresHeader = res.headers.get('Expires');
        const expiresMs = expiresHeader ? Date.parse(expiresHeader) - Date.now() : 0;
        const freshTtlMs = Math.max(
          METNO_MIN_REFRESH_INTERVAL_MS,
          Number.isFinite(expiresMs) ? expiresMs : 0
        );

        const payload: MetNoCachedPayload = {
          ...parsed,
          ...(lastModified ? { lastModified } : {}),
          ...(expiresHeader ? { expiresAt: expiresHeader } : {}),
        };
        return {
          data: { payload, freshTtlMs },
          observationTime: payload.forecastTime,
        };
      },
    });

    await writeCompliantCache({
      provider: 'met_no_weather',
      cacheKey,
      dataType: 'met_no_forecast',
      coordKey: cKey,
      payload: result.payload,
      observedAt: result.payload.forecastTime,
      freshTtlMs: result.freshTtlMs,
      staleTtlMs: Math.max(METNO_STALE_TTL_MS, result.freshTtlMs * 2),
    });

    return { data: result.payload, isStale: false };
  } catch (err) {
    if (cached) {
      return { data: cached.data, isStale: true };
    }
    throw err;
  }
}
