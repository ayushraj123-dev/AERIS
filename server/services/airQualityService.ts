import type {
  AirQualityMetrics,
  AirQualitySnapshot,
  AqiCategory,
  CanonicalObservation,
  DataProvenance,
  HourlyTrendPoint,
  LocationInfo,
  MapGridPoint,
  MapGridResponse,
  MeasuredStationSummary,
  WeatherMetrics,
} from '../../shared/types.js';
import {
  coordCacheKey,
  executeProviderFetch,
  ProviderRequestError,
  readCompliantCache,
  recordProviderSuccess,
  resetProviderOrchestratorForTests,
  writeCompliantCache,
} from './providerOrchestrator.js';
import { fetchMetNoWeather, type MetNoCachedPayload } from './metNoService.js';

export const PRESET_LOCATIONS: LocationInfo[] = [
  {
    name: 'New Delhi',
    region: 'Delhi',
    country: 'India',
    latitude: 28.6139,
    longitude: 77.209,
    timezone: 'Asia/Kolkata',
  },
  {
    name: 'Lahore',
    region: 'Punjab',
    country: 'Pakistan',
    latitude: 31.5497,
    longitude: 74.3436,
    timezone: 'Asia/Karachi',
  },
  {
    name: 'Beijing',
    region: 'Beijing',
    country: 'China',
    latitude: 39.9042,
    longitude: 116.4074,
    timezone: 'Asia/Shanghai',
  },
  {
    name: 'London',
    region: 'Greater London',
    country: 'United Kingdom',
    latitude: 51.5072,
    longitude: -0.1276,
    timezone: 'Europe/London',
  },
  {
    name: 'Los Angeles',
    region: 'California',
    country: 'United States',
    latitude: 34.0522,
    longitude: -118.2437,
    timezone: 'America/Los_Angeles',
  },
];

export function formatOffsetIso(naiveTime: string, utcOffsetSeconds?: number): string {
  if (!naiveTime) return new Date().toISOString();
  // Already has explicit timezone offset or UTC Z
  if (/([Zz]|[+-]\d{2}:\d{2})$/.test(naiveTime)) {
    return naiveTime;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(naiveTime)
    ? `${naiveTime}:00`
    : naiveTime;
  if (typeof utcOffsetSeconds !== 'number' || !Number.isFinite(utcOffsetSeconds)) {
    return normalized;
  }
  if (utcOffsetSeconds === 0) {
    return `${normalized}Z`;
  }
  const sign = utcOffsetSeconds >= 0 ? '+' : '-';
  const abs = Math.abs(Math.round(utcOffsetSeconds));
  const hours = String(Math.floor(abs / 3600)).padStart(2, '0');
  const mins = String(Math.floor((abs % 3600) / 60)).padStart(2, '0');
  return `${normalized}${sign}${hours}:${mins}`;
}

export function categorizeUsAqi(aqi: number | null): AqiCategory {
  if (aqi === null || Number.isNaN(aqi)) return 'Moderate';
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for Sensitive Groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

function buildBoundaryLayerNote(windKmh: number | null, humidityPct: number | null): string {
  if (windKmh === null) {
    return 'Wind dispersion data unavailable; check local updates before outdoor exertion.';
  }
  if (windKmh < 6 && (humidityPct ?? 0) >= 65) {
    return 'Low wind speed combined with elevated humidity can trap winter particulates near ground level.';
  }
  if (windKmh < 8) {
    return 'Light surface winds suggest slower pollutant dispersion; peak traffic hours may accumulate particulates.';
  }
  if (windKmh >= 18) {
    return 'Moderate-to-brisk winds are aiding horizontal dispersion of surface pollutants.';
  }
  return 'Moderate airflow; local concentrations still vary near major roadways and during evening cooling.';
}

const MAX_MEASURED_STATION_DISTANCE_KM = 50;

const POLLUTANT_LABELS: Record<'pm25' | 'pm10' | 'no2' | 'o3' | 'so2' | 'co', string> = {
  pm25: 'PM2.5',
  pm10: 'PM10',
  no2: 'NO₂',
  o3: 'O₃',
  so2: 'SO₂',
  co: 'CO',
};

type FusablePollutant = keyof typeof POLLUTANT_LABELS;

/** Computes great-circle distance in kilometers between two WGS84 coordinates. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

const SNAPSHOT_FRESH_TTL_MS = 10 * 60_000;
const WEATHER_FRESH_TTL_MS = 30 * 60_000;
const SNAPSHOT_STALE_TTL_MS = 6 * 3600_000;
const GRID_FRESH_TTL_MS = 15 * 60_000;
const GRID_STALE_TTL_MS = 6 * 3600_000;
const GEOCODE_TTL_MS = 30 * 60_000;
const REVERSE_GEOCODE_TTL_MS = 60 * 60_000;
const MAX_RETRY_DELAY_MS = 2_500;
const AQ_COOLDOWN_DEFAULT_MS = 45_000;
const AQ_COOLDOWN_MAX_MS = 120_000;

interface CachedEntry<T> {
  freshUntil: number;
  staleUntil: number;
  data: T;
}

const snapshotCache = new Map<string, CachedEntry<AirQualitySnapshot>>();
const snapshotInFlight = new Map<string, Promise<AirQualitySnapshot>>();
const mapGridCache = new Map<string, CachedEntry<MapGridResponse>>();
const mapGridInFlight = new Map<string, Promise<MapGridResponse>>();
const geocodeCache = new Map<string, { expiresAt: number; data: { results: LocationInfo[]; isFallback: boolean } }>();
const geocodeInFlight = new Map<string, Promise<{ results: LocationInfo[]; isFallback: boolean }>>();
const reverseGeocodeCache = new Map<
  string,
  { expiresAt: number; data: { location: LocationInfo; reverseGeocoded: boolean } }
>();
const reverseGeocodeInFlight = new Map<
  string,
  Promise<{ location: LocationInfo; reverseGeocoded: boolean }>
>();

let openMeteoAqCooldownUntil = 0;

/**
 * Clears in-memory air-quality, map-grid, geocoding caches and cooldown timers (for tests).
 */
export function resetAirQualityCachesForTests(): void {
  snapshotCache.clear();
  snapshotInFlight.clear();
  mapGridCache.clear();
  mapGridInFlight.clear();
  geocodeCache.clear();
  geocodeInFlight.clear();
  reverseGeocodeCache.clear();
  reverseGeocodeInFlight.clear();
  openMeteoAqCooldownUntil = 0;
  resetProviderOrchestratorForTests();
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isFinite(sec) && sec >= 0 ? Math.round(sec * 1000) : null;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, parsed - Date.now());
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 6000,
  headers?: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers });
    return res;
  } finally {
    clearTimeout(id);
  }
}

async function fetchOpenMeteoWithResilience(
  url: string,
  timeoutMs: number,
  isAirQualityEndpoint: boolean
): Promise<Response | null> {
  const now = Date.now();
  if (isAirQualityEndpoint && now < openMeteoAqCooldownUntil) {
    return null;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let res: Response;
    try {
      res = await fetchWithTimeout(url, timeoutMs);
    } catch {
      if (attempt === 0) {
        await sleepMs(250 + Math.round(Math.random() * 200));
        continue;
      }
      return null;
    }

    if (res.ok) {
      if (isAirQualityEndpoint) openMeteoAqCooldownUntil = 0;
      return res;
    }

    const isTransient = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
    if (!isTransient) {
      return res;
    }

    const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'));
    if (attempt === 0 && (retryAfterMs === null || retryAfterMs <= MAX_RETRY_DELAY_MS)) {
      const waitMs =
        retryAfterMs !== null
          ? retryAfterMs + Math.round(Math.random() * 150)
          : 400 + Math.round(Math.random() * 300);
      await sleepMs(Math.min(MAX_RETRY_DELAY_MS, waitMs));
      continue;
    }

    if (isAirQualityEndpoint && res.status === 429) {
      const cooldownMs = Math.min(
        AQ_COOLDOWN_MAX_MS,
        Math.max(AQ_COOLDOWN_DEFAULT_MS, retryAfterMs ?? AQ_COOLDOWN_DEFAULT_MS)
      );
      openMeteoAqCooldownUntil = Date.now() + cooldownMs;
    }
    return res;
  }

  return null;
}

export async function searchLocations(query: string): Promise<{
  results: LocationInfo[];
  isFallback: boolean;
}> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: PRESET_LOCATIONS, isFallback: false };
  }

  const cacheKey = trimmed.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const existing = geocodeInFlight.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        trimmed
      )}&count=6&language=en&format=json`;
      const res = await fetchWithTimeout(url, 5000);
      if (!res.ok) throw new Error(`Geocoding HTTP ${res.status}`);
      const data = (await res.json()) as {
        results?: Array<{
          name: string;
          admin1?: string;
          country?: string;
          latitude: number;
          longitude: number;
          timezone?: string;
        }>;
      };

      const mapped: LocationInfo[] = (data.results ?? []).map((item) => ({
        name: item.name,
        region: item.admin1,
        country: item.country ?? 'Unknown',
        latitude: item.latitude,
        longitude: item.longitude,
        timezone: item.timezone ?? 'auto',
      }));

      const result =
        mapped.length === 0
          ? {
              results: PRESET_LOCATIONS.filter(
                (loc) =>
                  loc.name.toLowerCase().includes(cacheKey) ||
                  loc.country.toLowerCase().includes(cacheKey)
              ),
              isFallback: false,
            }
          : { results: mapped, isFallback: false };

      if (geocodeCache.size > 200) geocodeCache.clear();
      geocodeCache.set(cacheKey, { expiresAt: Date.now() + GEOCODE_TTL_MS, data: result });
      return result;
    } catch {
      const localMatches = PRESET_LOCATIONS.filter(
        (loc) =>
          loc.name.toLowerCase().includes(cacheKey) ||
          loc.country.toLowerCase().includes(cacheKey)
      );
      return {
        results: localMatches.length > 0 ? localMatches : PRESET_LOCATIONS,
        isFallback: true,
      };
    } finally {
      geocodeInFlight.delete(cacheKey);
    }
  })();

  geocodeInFlight.set(cacheKey, promise);
  return promise;
}

export function buildSampleSnapshot(location: LocationInfo, reason: string): AirQualitySnapshot {
  const now = new Date();
  const hourlyTrend: HourlyTrendPoint[] = [];

  for (let offset = -12; offset <= 12; offset += 1) {
    const t = new Date(now.getTime() + offset * 3600 * 1000);
    const hour = t.getHours();
    // Typical winter diurnal curve: higher morning & late evening, slight afternoon dip
    const diurnal = hour >= 7 && hour <= 10 ? 28 : hour >= 19 || hour <= 2 ? 36 : hour >= 13 && hour <= 16 ? -24 : 0;
    const basePm25 = 92 + diurnal;
    const baseAqi = Math.round(basePm25 * 1.82);
    hourlyTrend.push({
      time: t.toISOString(),
      label: t.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }),
      usAqi: baseAqi,
      pm25: basePm25,
      pm10: Math.round(basePm25 * 1.55),
      windSpeedKmh: hour >= 13 && hour <= 16 ? 11 : 5,
      provenance: 'sample',
    });
  }

  return {
    location,
    timestamp: now.toISOString(),
    fetchedAt: now.toISOString(),
    source: 'AERIS Offline Sample Profile (Winter Smog Scenario)',
    primaryProvenance: 'sample',
    isFallbackSample: true,
    fallbackReason: reason,
    airQuality: {
      usAqi: 168,
      europeanAqi: 86,
      category: categorizeUsAqi(168),
      pm25: { value: 88.4, unit: 'µg/m³', provenance: 'sample' },
      pm10: { value: 142.0, unit: 'µg/m³', provenance: 'sample' },
      no2: { value: 54.2, unit: 'µg/m³', provenance: 'sample' },
      o3: { value: 38.0, unit: 'µg/m³', provenance: 'sample' },
      so2: { value: 14.5, unit: 'µg/m³', provenance: 'sample' },
      co: { value: 980, unit: 'µg/m³', provenance: 'sample' },
    },
    weather: {
      temperatureC: 12.4,
      humidityPct: 74,
      windSpeedKmh: 5.2,
      windDirectionDeg: 305,
      precipitationMm: 0.0,
      surfacePressureHpa: 1018,
      weatherTimestamp: now.toISOString(),
      boundaryLayerNote: `${buildBoundaryLayerNote(5.2, 74)} (Illustrative sample weather values.)`,
      provenance: 'sample',
      availability: 'sample',
      providerSource: 'sample',
      attribution: 'AERIS Illustrative Sample Dataset',
    },
    hourlyTrend,
  };
}

function parseFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '-' || typeof raw === 'boolean') return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

interface WaqiFusionResult {
  measuredStation?: MeasuredStationSummary;
  stationSearchNote?: string;
  usAqi?: number;
  timestamp?: string | null;
  source?: string;
  sourceUrl?: string;
}

function parseWaqiStationFusion(rawJson: unknown, location: LocationInfo): WaqiFusionResult {
  if (!rawJson || typeof rawJson !== 'object') return {};
  const payload = rawJson as {
    status?: unknown;
    data?: {
      idx?: unknown;
      aqi?: unknown;
      city?: { name?: unknown; geo?: unknown; url?: unknown };
      time?: { iso?: unknown; s?: unknown };
      iaqi?: Record<string, { v?: unknown }>;
    };
  };
  if (payload.status !== 'ok' || !payload.data || typeof payload.data !== 'object') {
    return {};
  }

  const data = payload.data;
  const geo = Array.isArray(data.city?.geo) ? data.city.geo : [];
  if (geo.length < 2) return {};
  const stationLat = parseFiniteNumber(geo[0]);
  const stationLon = parseFiniteNumber(geo[1]);
  if (
    stationLat === null ||
    stationLon === null ||
    stationLat < -90 ||
    stationLat > 90 ||
    stationLon < -180 ||
    stationLon > 180
  ) {
    return {};
  }

  const distanceKm = haversineKm(location.latitude, location.longitude, stationLat, stationLon);
  const waqiAqi = parseFiniteNumber(data.aqi);
  const uid = data.idx !== undefined && data.idx !== null ? String(data.idx) : 'nearest';
  const stationName =
    typeof data.city?.name === 'string' && data.city.name.trim()
      ? data.city.name.trim()
      : `WAQI Station ${uid}`;

  if (distanceKm > MAX_MEASURED_STATION_DISTANCE_KM) {
    return {
      stationSearchNote: `Nearest WAQI station is ${Math.round(distanceKm)} km away (>50 km); showing Open-Meteo CAMS regional model.`,
    };
  }

  if (waqiAqi === null || waqiAqi < 0) {
    return {
      stationSearchNote: `Nearest WAQI station (${stationName}, ${distanceKm.toFixed(1)} km) has no valid current AQI; showing Open-Meteo CAMS regional model.`,
    };
  }

  const timestamp =
    typeof data.time?.iso === 'string' && data.time.iso.trim()
      ? data.time.iso.trim()
      : typeof data.time?.s === 'string' && data.time.s.trim()
      ? data.time.s.trim()
      : null;
  const stationUrl =
    typeof data.city?.url === 'string' &&
    (data.city.url.startsWith('https://') || data.city.url.startsWith('http://'))
      ? data.city.url
      : undefined;

  const pollutants: MeasuredStationSummary['pollutants'] = [];
  const supportedParams: FusablePollutant[] = ['pm25', 'pm10', 'no2', 'o3', 'so2', 'co'];
  for (const param of supportedParams) {
    const val = parseFiniteNumber(data.iaqi?.[param]?.v);
    if (val !== null) {
      pollutants.push({
        parameter: param,
        label: POLLUTANT_LABELS[param],
        value: val,
        unit: 'US AQI sub-index',
      });
    }
  }

  return {
    usAqi: waqiAqi,
    timestamp,
    source: `WAQI Ground Station (${stationName}, ${distanceKm.toFixed(1)} km) + Open-Meteo CAMS Forecast`,
    sourceUrl: stationUrl,
    measuredStation: {
      id: `waqi:${uid}`,
      name: stationName,
      provider: 'World Air Quality Index (WAQI)',
      distanceKm: Number(distanceKm.toFixed(1)),
      aqi: waqiAqi,
      timestamp,
      pollutants,
      stationUrl,
    },
  };
}

function fuseOpenAqMeasurements(
  rawJson: unknown,
  location: LocationInfo,
  airQuality: AirQualityMetrics
): { fusedCount: number; nearestStationName?: string; nearestDistanceKm?: number } {
  if (!rawJson || typeof rawJson !== 'object') return { fusedCount: 0 };
  const payload = rawJson as {
    results?: Array<{
      id?: unknown;
      name?: unknown;
      coordinates?: { latitude?: unknown; longitude?: unknown };
      sensors?: Array<{
        parameter?: { name?: unknown; units?: unknown };
        latest?: { value?: unknown };
      }>;
    }>;
  };
  if (!Array.isArray(payload.results)) return { fusedCount: 0 };

  const candidates = payload.results
    .map((loc) => {
      const lat = parseFiniteNumber(loc.coordinates?.latitude);
      const lon = parseFiniteNumber(loc.coordinates?.longitude);
      if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        return null;
      }
      const distanceKm = haversineKm(location.latitude, location.longitude, lat, lon);
      return { loc, distanceKm };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null && item.distanceKm <= MAX_MEASURED_STATION_DISTANCE_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const paramMap = new Map<string, FusablePollutant>([
    ['pm25', 'pm25'],
    ['pm10', 'pm10'],
    ['no2', 'no2'],
    ['o3', 'o3'],
    ['so2', 'so2'],
    ['co', 'co'],
  ]);

  let fusedCount = 0;
  let nearestStationName: string | undefined;
  let nearestDistanceKm: number | undefined;

  for (const { loc, distanceKm } of candidates) {
    if (!Array.isArray(loc.sensors)) continue;
    let stationContributed = false;
    for (const sensor of loc.sensors) {
      const rawParam = typeof sensor.parameter?.name === 'string' ? sensor.parameter.name.toLowerCase() : '';
      const mapped = paramMap.get(rawParam);
      if (!mapped || airQuality[mapped].provenance === 'measured') continue;

      const rawUnit =
        typeof sensor.parameter?.units === 'string'
          ? sensor.parameter.units.trim().toLowerCase().replace(/\u03bc/g, 'µ')
          : '';
      if (rawUnit !== 'µg/m³' && rawUnit !== 'ug/m3') continue;

      const val = parseFiniteNumber(sensor.latest?.value);
      if (val === null || val < 0) continue;

      airQuality[mapped] = {
        value: val,
        unit: 'µg/m³',
        provenance: 'measured',
      };
      fusedCount += 1;
      stationContributed = true;
    }

    if (stationContributed && !nearestStationName) {
      nearestStationName =
        typeof loc.name === 'string' && loc.name.trim()
          ? loc.name.trim()
          : `OpenAQ Station ${loc.id ?? ''}`.trim();
      nearestDistanceKm = distanceKm;
    }
  }

  return { fusedCount, nearestStationName, nearestDistanceKm };
}

interface OpenMeteoAqPayload {
  timezone?: string;
  utc_offset_seconds?: number;
  current?: {
    time: string;
    us_aqi?: number | null;
    european_aqi?: number | null;
    pm10?: number | null;
    pm2_5?: number | null;
    carbon_monoxide?: number | null;
    nitrogen_dioxide?: number | null;
    sulphur_dioxide?: number | null;
    ozone?: number | null;
  };
  hourly?: {
    time: string[];
    us_aqi?: Array<number | null>;
    pm2_5?: Array<number | null>;
    pm10?: Array<number | null>;
  };
}

interface OpenMeteoWxPayload {
  utc_offset_seconds?: number;
  current?: {
    time?: string;
    temperature_2m?: number | null;
    relative_humidity_2m?: number | null;
    precipitation?: number | null;
    surface_pressure?: number | null;
    wind_speed_10m?: number | null;
    wind_direction_10m?: number | null;
  };
  hourly?: { wind_speed_10m?: Array<number | null> };
}

function buildWeatherMetrics(params: {
  wxData: OpenMeteoWxPayload | null;
  wxIsStale: boolean;
  wxErrorMsg: string | null;
  metNoResult?: { data: MetNoCachedPayload; isStale: boolean } | null;
  fallbackUtcOffset?: number;
}): WeatherMetrics {
  const { wxData, wxIsStale, wxErrorMsg, metNoResult, fallbackUtcOffset } = params;

  // Prefer fresh Open-Meteo; if unavailable, use fresh MET Norway; then stale cache
  const useMetNo =
    metNoResult &&
    (!wxData || (wxIsStale && !metNoResult.isStale));

  if (useMetNo && metNoResult) {
    const m = metNoResult.data;
    const coreCount = [m.temperatureC, m.humidityPct, m.windSpeedKmh].filter((v) => v !== null).length;
    if (coreCount > 0) {
      const availability: WeatherMetrics['availability'] = metNoResult.isStale
        ? 'cached'
        : coreCount < 3
        ? 'partial'
        : 'fresh';
      const baseNote = buildBoundaryLayerNote(m.windSpeedKmh, m.humidityPct);
      const boundaryLayerNote = metNoResult.isStale
        ? `${baseNote} (Cached MET Norway forecast from ${m.forecastTime}.)`
        : coreCount < 3
        ? `${baseNote} (Partial MET Norway forecast; some fields omitted.)`
        : baseNote;

      return {
        temperatureC: m.temperatureC,
        humidityPct: m.humidityPct,
        windSpeedKmh: m.windSpeedKmh,
        windDirectionDeg: m.windDirectionDeg,
        precipitationMm: m.precipitationMm,
        surfacePressureHpa: m.surfacePressureHpa,
        weatherTimestamp: m.forecastTime,
        boundaryLayerNote,
        provenance: 'modeled',
        availability,
        ...(metNoResult.isStale ? { isStale: true } : {}),
        providerSource: 'met_no_weather',
        attribution: 'MET Norway Locationforecast 2.0',
      };
    }
  }

  const current = wxData?.current;

  const temperatureC = parseFiniteNumber(current?.temperature_2m);
  const humidityPct = parseFiniteNumber(current?.relative_humidity_2m);
  const windSpeedKmh = parseFiniteNumber(current?.wind_speed_10m);
  const windDirectionDeg = parseFiniteNumber(current?.wind_direction_10m);
  const precipitationMm = parseFiniteNumber(current?.precipitation);
  const surfacePressureHpa = parseFiniteNumber(current?.surface_pressure);

  const weatherTimestamp = current?.time
    ? formatOffsetIso(current.time, wxData?.utc_offset_seconds ?? fallbackUtcOffset)
    : undefined;

  const coreCount = [temperatureC, humidityPct, windSpeedKmh].filter((v) => v !== null).length;

  if (!wxData || !current || coreCount === 0) {
    const reason = wxErrorMsg || 'Weather telemetry temporarily unavailable';
    return {
      temperatureC: null,
      humidityPct: null,
      windSpeedKmh: null,
      windDirectionDeg: null,
      precipitationMm: null,
      surfacePressureHpa: null,
      weatherTimestamp,
      boundaryLayerNote: `${reason}; check local weather updates before outdoor exertion.`,
      provenance: 'unavailable',
      availability: 'unavailable',
      unavailableReason: reason,
      providerSource: 'unavailable',
    };
  }

  const availability: WeatherMetrics['availability'] = wxIsStale
    ? 'cached'
    : coreCount < 3
    ? 'partial'
    : 'fresh';

  const baseNote = buildBoundaryLayerNote(windSpeedKmh, humidityPct);
  const boundaryLayerNote = wxIsStale
    ? `${baseNote} (Cached weather from ${weatherTimestamp ?? 'recent fetch'}.)`
    : coreCount < 3
    ? `${baseNote} (Partial weather telemetry; some sensors omitted.)`
    : baseNote;

  return {
    temperatureC,
    humidityPct,
    windSpeedKmh,
    windDirectionDeg,
    precipitationMm,
    surfacePressureHpa,
    weatherTimestamp,
    boundaryLayerNote,
    provenance: 'modeled',
    availability,
    ...(wxIsStale ? { isStale: true } : {}),
    providerSource: 'open_meteo_weather',
    attribution: 'Open-Meteo Weather Forecast',
  };
}

export async function fetchAirQualitySnapshot(location: LocationInfo): Promise<AirQualitySnapshot> {
  const cKey = coordCacheKey(location.latitude, location.longitude, 2);
  const exactInFlightKey = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;

  const existingInFlight = snapshotInFlight.get(exactInFlightKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const work = (async (): Promise<AirQualitySnapshot> => {
    const fetchedAt = new Date().toISOString();
    const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${location.latitude}&longitude=${location.longitude}&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&hourly=pm10,pm2_5,us_aqi&past_hours=12&forecast_hours=24&timezone=auto`;

    const waqiToken = (process.env.WAQI_API_TOKEN || process.env.WAQI_API_KEY || '').trim();
    const openaqKey = (process.env.OPENAQ_API_KEY || '').trim();

    let aqErrorMsg: string | null = null;
    let aqIsStale = false;
    let wxErrorMsg: string | null = null;
    let wxIsStale = false;

    // 1. Open-Meteo CAMS Air Quality (persistent cache + SWR; never blocks WAQI)
    const aqPromise = (async (): Promise<OpenMeteoAqPayload | null> => {
      const cachedAq = await readCompliantCache<OpenMeteoAqPayload>('open_meteo_aq', `aq:${cKey}`, true);
      if (cachedAq && !cachedAq.isStale) {
        return cachedAq.data;
      }
      try {
        const fresh = await executeProviderFetch<OpenMeteoAqPayload>({
          provider: 'open_meteo_aq',
          dedupeKey: `aq:${cKey}`,
          url: aqUrl,
          parse: async (res) => {
            const data = (await res.json()) as OpenMeteoAqPayload;
            return { data, observationTime: data.current?.time ?? null };
          },
        });
        await writeCompliantCache({
          provider: 'open_meteo_aq',
          cacheKey: `aq:${cKey}`,
          dataType: 'air_quality_snapshot',
          coordKey: cKey,
          payload: fresh,
          observedAt: fresh.current?.time ?? null,
          freshTtlMs: SNAPSHOT_FRESH_TTL_MS,
          staleTtlMs: SNAPSHOT_STALE_TTL_MS,
        });
        return fresh;
      } catch (err) {
        aqErrorMsg = err instanceof Error ? err.message : 'Open-Meteo Air Quality unavailable';
        if (cachedAq) {
          aqIsStale = true;
          return cachedAq.data;
        }
        return null;
      }
    })();

    let metNoResult: { data: MetNoCachedPayload; isStale: boolean } | null = null;

    // 2. Open-Meteo Weather via Cloudflare Worker proxy -> MET Norway -> stale cache (never bypasses proxy directly)
    const wxPromise = (async (): Promise<OpenMeteoWxPayload | null> => {
      const cachedWx = await readCompliantCache<OpenMeteoWxPayload>('open_meteo_weather', `wx:${cKey}`, true);
      if (cachedWx && !cachedWx.isStale) {
        return cachedWx.data;
      }

      const proxyUrl = (process.env.OPEN_METEO_WEATHER_PROXY_URL || '').trim();
      const proxySecret = (process.env.OPEN_METEO_WEATHER_PROXY_SECRET || '').trim();

      try {
        if (!proxyUrl || !proxySecret) {
          throw new ProviderRequestError(
            'Open-Meteo Weather proxy unconfigured (OPEN_METEO_WEATHER_PROXY_URL / OPEN_METEO_WEATHER_PROXY_SECRET missing)',
            'unconfigured'
          );
        }

        const targetUrl = new URL(proxyUrl);
        targetUrl.searchParams.set('latitude', location.latitude.toFixed(2));
        targetUrl.searchParams.set('longitude', location.longitude.toFixed(2));

        const fresh = await executeProviderFetch<OpenMeteoWxPayload>({
          provider: 'cloudflare_weather_proxy',
          dedupeKey: `wx:${cKey}`,
          url: targetUrl.toString(),
          headers: { 'x-aeris-proxy-secret': proxySecret },
          parse: async (res) => {
            const data = (await res.json()) as OpenMeteoWxPayload;
            if (!data || typeof data !== 'object' || !data.current || typeof data.current !== 'object') {
              throw new ProviderRequestError('Malformed Open-Meteo Weather response', 'parse_error');
            }
            return { data, observationTime: data.current.time ?? null };
          },
        });
        recordProviderSuccess('open_meteo_weather', fresh.current?.time ?? null);
        await writeCompliantCache({
          provider: 'open_meteo_weather',
          cacheKey: `wx:${cKey}`,
          dataType: 'weather_snapshot',
          coordKey: cKey,
          payload: fresh,
          observedAt: fresh.current?.time ?? null,
          freshTtlMs: WEATHER_FRESH_TTL_MS,
          staleTtlMs: SNAPSHOT_STALE_TTL_MS,
        });
        return fresh;
      } catch (err) {
        wxErrorMsg = err instanceof Error ? err.message : 'Open-Meteo Weather unavailable';

        // Secondary independent backup: MET Norway Locationforecast (only called when primary fails or is unconfigured)
        try {
          metNoResult = await fetchMetNoWeather(location.latitude, location.longitude);
        } catch (metErr) {
          const metMsg = metErr instanceof Error ? metErr.message : 'MET Norway unavailable';
          wxErrorMsg = `${wxErrorMsg}; ${metMsg}`;
        }

        if (cachedWx) {
          wxIsStale = true;
          return cachedWx.data;
        }
        return null;
      }
    })();

    // 3. WAQI Ground Station (ephemeral live-only; NEVER persisted to DB/cache per WAQI ToS)
    const waqiPromise = (async (): Promise<WaqiFusionResult> => {
      if (!waqiToken) return {};
      try {
        const raw = await executeProviderFetch<unknown>({
          provider: 'waqi',
          dedupeKey: `geo:${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`,
          url: `https://api.waqi.info/feed/geo:${location.latitude};${location.longitude}/?token=${encodeURIComponent(
            waqiToken
          )}`,
          parse: async (res) => {
            const json = (await res.json()) as { data?: { time?: { iso?: string } } };
            return { data: json, observationTime: json?.data?.time?.iso ?? null };
          },
        });
        return parseWaqiStationFusion(raw, location);
      } catch {
        return {};
      }
    })();

    // 4. OpenAQ v3 Ground Measurements (persistent cache + SWR when OPENAQ_API_KEY configured)
    const openaqPromise = (async (): Promise<unknown> => {
      if (!openaqKey) return null;
      const oaKey = `oa:${cKey}`;
      const cachedOa = await readCompliantCache<unknown>('openaq', oaKey, true);
      if (cachedOa && !cachedOa.isStale) {
        return cachedOa.data;
      }
      try {
        const fresh = await executeProviderFetch<unknown>({
          provider: 'openaq',
          dedupeKey: oaKey,
          url: `https://api.openaq.org/v3/locations?coordinates=${location.latitude},${location.longitude}&radius=25000&limit=5`,
          headers: { 'X-API-Key': openaqKey },
          parse: async (res) => {
            const json = (await res.json()) as {
              results?: Array<{ datetimeLast?: { utc?: string } }>;
            };
            return {
              data: json,
              observationTime: json?.results?.[0]?.datetimeLast?.utc ?? null,
            };
          },
        });
        await writeCompliantCache({
          provider: 'openaq',
          cacheKey: oaKey,
          dataType: 'openaq_nearby',
          coordKey: cKey,
          payload: fresh,
          observedAt: fetchedAt,
          freshTtlMs: 3 * 60_000,
          staleTtlMs: 30 * 60_000,
        });
        return fresh;
      } catch {
        return cachedOa ? cachedOa.data : null;
      }
    })();

    const [aqData, wxData, waqiFusion, openaqJson] = await Promise.all([
      aqPromise,
      wxPromise,
      waqiPromise,
      openaqPromise,
    ]);

    const wxHourlyWind = wxData?.hourly?.wind_speed_10m ?? [];

    const observations: CanonicalObservation[] = [];
    const attributionNotes: string[] = [];

    if (waqiFusion.measuredStation) {
      attributionNotes.push(
        `World Air Quality Index Project + ${waqiFusion.measuredStation.provider}`
      );
      observations.push({
        provider: 'waqi',
        dataType: 'measured_station',
        provenance: 'measured',
        freshness: 'live',
        originalAqi: waqiFusion.usAqi ?? null,
        aqiScale: 'us_aqi',
        concentrations: {},
        latitude: location.latitude,
        longitude: location.longitude,
        stationDistanceKm: waqiFusion.measuredStation.distanceKm,
        observationTime: waqiFusion.timestamp ?? null,
        fetchTime: fetchedAt,
        attribution: `World Air Quality Index Project + ${waqiFusion.measuredStation.provider}`,
        cacheEligible: false,
      });
    }

    // If CAMS AQ failed (e.g. 429) and no cached CAMS data exists, serve partial-live WAQI + Weather
    if (!aqData) {
      if (waqiFusion.measuredStation && waqiFusion.usAqi !== undefined) {
        const partialAirQuality: AirQualityMetrics = {
          usAqi: waqiFusion.usAqi,
          europeanAqi: null,
          category: categorizeUsAqi(waqiFusion.usAqi),
          pm25: { value: null, unit: 'µg/m³', provenance: 'modeled' },
          pm10: { value: null, unit: 'µg/m³', provenance: 'modeled' },
          no2: { value: null, unit: 'µg/m³', provenance: 'modeled' },
          o3: { value: null, unit: 'µg/m³', provenance: 'modeled' },
          so2: { value: null, unit: 'µg/m³', provenance: 'modeled' },
          co: { value: null, unit: 'µg/m³', provenance: 'modeled' },
        };

        if (openaqJson) {
          const oaFusion = fuseOpenAqMeasurements(openaqJson, location, partialAirQuality);
          if (oaFusion.fusedCount > 0) {
            attributionNotes.push('OpenAQ v3 Open Air Quality Network');
          }
        }
        const weatherMetrics = buildWeatherMetrics({ wxData, wxIsStale, wxErrorMsg, metNoResult });
        if (weatherMetrics.providerSource === 'met_no_weather') {
          attributionNotes.push('MET Norway Locationforecast 2.0');
        } else if (wxData) {
          attributionNotes.push('Open-Meteo Weather Forecast');
        }

        const aqStatusMsg = aqErrorMsg || 'Open-Meteo Air Quality temporarily unavailable';
        return {
          location,
          timestamp: waqiFusion.timestamp || fetchedAt,
          fetchedAt,
          source: `WAQI Ground Station (${waqiFusion.measuredStation.name}, ${waqiFusion.measuredStation.distanceKm} km) · ${aqStatusMsg}`,
          sourceUrl: waqiFusion.sourceUrl,
          primaryProvenance: 'measured',
          aqiScale: 'us_aqi',
          isFallbackSample: false,
          isPartialLive: true,
          fallbackReason: `${aqStatusMsg}. Showing live WAQI ground station AQI${
            weatherMetrics.availability !== 'unavailable'
              ? ` and ${weatherMetrics.attribution ?? 'Weather'}`
              : ''
          }; hourly CAMS trend unavailable.`,
          attributionNotes,
          measuredStation: {
            ...waqiFusion.measuredStation,
            aqiScale: 'us_aqi',
            attribution: `World Air Quality Index Project + ${waqiFusion.measuredStation.provider}`,
          },
          observations,
          airQuality: partialAirQuality,
          weather: weatherMetrics,
          hourlyTrend: [],
        };
      }

      return buildSampleSnapshot(
        location,
        aqErrorMsg || 'External air-quality API unavailable'
      );
    }

    const current = aqData.current;
    let usAqi = current?.us_aqi ?? null;
    const utcOffset = aqData.utc_offset_seconds;
    const currentTimeStr = current?.time
      ? formatOffsetIso(current.time, utcOffset)
      : fetchedAt;
    const currentEpoch = Date.parse(currentTimeStr);

    attributionNotes.push('Open-Meteo CAMS Atmospheric Model');
    const normalWeatherMetrics = buildWeatherMetrics({
      wxData,
      wxIsStale,
      wxErrorMsg,
      metNoResult,
      fallbackUtcOffset: utcOffset,
    });
    if (normalWeatherMetrics.providerSource === 'met_no_weather') {
      attributionNotes.push('MET Norway Locationforecast 2.0');
    } else if (wxData) {
      attributionNotes.push('Open-Meteo Weather Forecast');
    }

    observations.push({
      provider: 'open_meteo_aq',
      dataType: 'modeled_air_quality',
      provenance: 'modeled',
      freshness: aqIsStale ? 'stale' : 'live',
      originalAqi: current?.us_aqi ?? null,
      aqiScale: 'us_aqi',
      concentrations: {
        ...(current?.pm2_5 != null ? { pm25: { value: current.pm2_5, unit: 'µg/m³' } } : {}),
        ...(current?.pm10 != null ? { pm10: { value: current.pm10, unit: 'µg/m³' } } : {}),
        ...(current?.nitrogen_dioxide != null
          ? { no2: { value: current.nitrogen_dioxide, unit: 'µg/m³' } }
          : {}),
        ...(current?.ozone != null ? { o3: { value: current.ozone, unit: 'µg/m³' } } : {}),
      },
      latitude: location.latitude,
      longitude: location.longitude,
      observationTime: currentTimeStr,
      fetchTime: fetchedAt,
      attribution: 'Open-Meteo CAMS Atmospheric Model',
      cacheEligible: true,
    });

    const hourlyTimes = aqData.hourly?.time ?? [];
    const hourlyTrend: HourlyTrendPoint[] = hourlyTimes.map((rawTimeStr, idx) => {
      const timeStr = formatOffsetIso(rawTimeStr, utcOffset);
      const pointEpoch = Date.parse(timeStr);
      const isForecast =
        !Number.isNaN(currentEpoch) && !Number.isNaN(pointEpoch) && pointEpoch > currentEpoch;
      return {
        time: timeStr,
        label: rawTimeStr.slice(11, 16),
        usAqi: aqData?.hourly?.us_aqi?.[idx] ?? null,
        pm25: aqData?.hourly?.pm2_5?.[idx] ?? null,
        pm10: aqData?.hourly?.pm10?.[idx] ?? null,
        windSpeedKmh: wxHourlyWind[idx] ?? null,
        provenance: isForecast ? 'forecast' : 'modeled',
      };
    });

    let timestamp = currentTimeStr;
    let source = 'Open-Meteo CAMS Atmospheric Model & Weather API';
    let sourceUrl = 'https://open-meteo.com/en/docs/air-quality-api';
    let primaryProvenance: DataProvenance = 'modeled';
    let measuredStation: MeasuredStationSummary | undefined;
    let stationSearchNote: string | undefined;

    if (waqiFusion.measuredStation && waqiFusion.usAqi !== undefined) {
      usAqi = waqiFusion.usAqi;
      primaryProvenance = 'measured';
      timestamp = waqiFusion.timestamp || currentTimeStr;
      source = waqiFusion.source ?? source;
      if (waqiFusion.sourceUrl) sourceUrl = waqiFusion.sourceUrl;
      measuredStation = {
        ...waqiFusion.measuredStation,
        aqiScale: 'us_aqi',
        attribution: `World Air Quality Index Project + ${waqiFusion.measuredStation.provider}`,
      };
    } else if (waqiFusion.stationSearchNote) {
      stationSearchNote = waqiFusion.stationSearchNote;
    }

    const airQuality: AirQualityMetrics = {
      usAqi,
      europeanAqi: current?.european_aqi ?? null,
      category: categorizeUsAqi(usAqi),
      pm25: { value: current?.pm2_5 ?? null, unit: 'µg/m³', provenance: 'modeled' },
      pm10: { value: current?.pm10 ?? null, unit: 'µg/m³', provenance: 'modeled' },
      no2: { value: current?.nitrogen_dioxide ?? null, unit: 'µg/m³', provenance: 'modeled' },
      o3: { value: current?.ozone ?? null, unit: 'µg/m³', provenance: 'modeled' },
      so2: { value: current?.sulphur_dioxide ?? null, unit: 'µg/m³', provenance: 'modeled' },
      co: { value: current?.carbon_monoxide ?? null, unit: 'µg/m³', provenance: 'modeled' },
    };

    if (openaqJson) {
      const openaqFusion = fuseOpenAqMeasurements(openaqJson, location, airQuality);
      if (openaqFusion.fusedCount > 0) {
        attributionNotes.push('OpenAQ v3 Open Air Quality Network');
        if (!measuredStation && openaqFusion.nearestStationName) {
          source = `Open-Meteo CAMS Atmospheric Model + OpenAQ (${openaqFusion.nearestStationName}, ${(
            openaqFusion.nearestDistanceKm ?? 0
          ).toFixed(1)} km)`;
        }
      }
    }

    const staleNote =
      aqIsStale || wxIsStale
        ? 'Serving cached Open-Meteo CAMS telemetry while upstream cools down.'
        : undefined;

    return {
      location: {
        ...location,
        timezone: aqData.timezone ?? location.timezone,
      },
      timestamp,
      fetchedAt,
      source: aqIsStale ? `${source} (Cached CAMS)` : source,
      sourceUrl,
      primaryProvenance,
      aqiScale: 'us_aqi',
      isFallbackSample: false,
      isPartialLive: aqIsStale || wxIsStale,
      ...(staleNote ? { fallbackReason: staleNote } : {}),
      attributionNotes,
      ...(measuredStation ? { measuredStation } : {}),
      ...(stationSearchNote ? { stationSearchNote } : {}),
      observations,
      airQuality,
      weather: normalWeatherMetrics,
      hourlyTrend,
    };
  })();

  snapshotInFlight.set(exactInFlightKey, work);
  try {
    return await work;
  } finally {
    snapshotInFlight.delete(exactInFlightKey);
  }
}

export async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number
): Promise<{ location: LocationInfo; reverseGeocoded: boolean }> {
  const fallbackName = `Location (${latitude.toFixed(3)}, ${longitude.toFixed(3)})`;
  const cacheKey = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const existing = reverseGeocodeInFlight.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        latitude
      )}&lon=${encodeURIComponent(longitude)}&zoom=10&addressdetails=1`;

      const res = await fetchWithTimeout(url, 5000, {
        'User-Agent': 'AERIS-Urban-Air-Assistant/1.0',
        Accept: 'application/json',
      });

      if (!res.ok) {
        throw new Error(`Reverse geocode HTTP ${res.status}`);
      }

      const data = (await res.json()) as {
        name?: string;
        address?: {
          city?: string;
          town?: string;
          village?: string;
          municipality?: string;
          county?: string;
          state?: string;
          country?: string;
        };
      };

      const addr = data.address ?? {};
      const city =
        addr.city || addr.town || addr.village || addr.municipality || data.name || addr.county;
      const result =
        !city && !addr.country
          ? {
              location: {
                name: fallbackName,
                country: 'Unknown',
                latitude,
                longitude,
                timezone: 'auto',
              },
              reverseGeocoded: false,
            }
          : {
              location: {
                name: city || fallbackName,
                region: addr.state || addr.county,
                country: addr.country || 'Unknown',
                latitude,
                longitude,
                timezone: 'auto',
              },
              reverseGeocoded: true,
            };

      if (reverseGeocodeCache.size > 200) reverseGeocodeCache.clear();
      reverseGeocodeCache.set(cacheKey, {
        expiresAt: Date.now() + REVERSE_GEOCODE_TTL_MS,
        data: result,
      });
      return result;
    } catch {
      return {
        location: {
          name: fallbackName,
          country: 'Unknown',
          latitude,
          longitude,
          timezone: 'auto',
        },
        reverseGeocoded: false,
      };
    } finally {
      reverseGeocodeInFlight.delete(cacheKey);
    }
  })();

  reverseGeocodeInFlight.set(cacheKey, promise);
  return promise;
}

export interface ViewportGridParams {
  north: number;
  south: number;
  east: number;
  west: number;
  zoom: number;
  spansAntimeridian?: boolean;
}

export async function fetchMapGridByViewport(
  params: ViewportGridParams
): Promise<MapGridResponse> {
  const zoom = Math.max(1, Math.min(18, Math.round(params.zoom || 8)));
  // Keep grid weight compact (9 / 16 / 25 coords) to respect Open-Meteo per-coordinate rate budgets
  const rows = zoom <= 4 ? 3 : zoom <= 8 ? 4 : 5;
  const cols = rows;

  const south = Math.max(-85, Math.min(84.9, params.south));
  const north = Math.max(south + 0.01, Math.min(85, params.north));
  const west = Math.max(-180, Math.min(180, params.west));
  const east = Math.max(-180, Math.min(180, params.east));
  const spansAntimeridian = Boolean(params.spansAntimeridian || west > east);

  const precision = zoom >= 10 ? 2 : zoom >= 6 ? 1 : 0;
  const cacheKey = `${north.toFixed(precision)},${south.toFixed(precision)},${east.toFixed(
    precision
  )},${west.toFixed(precision)},${rows}x${cols}`;
  const cached = mapGridCache.get(cacheKey);
  if (cached && cached.freshUntil > Date.now()) {
    return cached.data;
  }

  const existingGridInFlight = mapGridInFlight.get(cacheKey);
  if (existingGridInFlight) {
    return existingGridInFlight;
  }

  const work = (async (): Promise<MapGridResponse> => {
    const coords: Array<{ lat: number; lon: number }> = [];
    const latStep = (north - south) / Math.max(1, rows - 1);
    const unwrappedEast = spansAntimeridian ? east + 360 : east;
    const lonSpan = Math.max(0.01, unwrappedEast - west);
    const lonStep = lonSpan / Math.max(1, cols - 1);

    for (let r = 0; r < rows; r++) {
      const lat = Number((south + r * latStep).toFixed(4));
      for (let c = 0; c < cols; c++) {
        let lon = west + c * lonStep;
        if (lon > 180) lon -= 360;
        if (lon < -180) lon += 360;
        coords.push({ lat, lon: Number(lon.toFixed(4)) });
      }
    }

    const bounds: [[number, number], [number, number]] = [
      [south, west],
      [north, unwrappedEast],
    ];

    const lats = coords.map((c) => c.lat).join(',');
    const lons = coords.map((c) => c.lon).join(',');
    const fetchedAt = new Date().toISOString();

    try {
      const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&current=us_aqi,pm2_5&timezone=auto`;
      const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=wind_speed_10m,wind_direction_10m,precipitation&timezone=auto`;

      const [aqRes, wxRes] = await Promise.all([
        fetchOpenMeteoWithResilience(aqUrl, 8000, true),
        fetchOpenMeteoWithResilience(wxUrl, 8000, false),
      ]);

      let wxArr: Array<{
        current?: {
          wind_speed_10m?: number | null;
          wind_direction_10m?: number | null;
          precipitation?: number | null;
        };
      }> = [];
      if (wxRes && wxRes.ok) {
        const wxJson = (await wxRes.json()) as typeof wxArr | (typeof wxArr)[number];
        wxArr = Array.isArray(wxJson) ? wxJson : [wxJson];
      }

      if (!aqRes || !aqRes.ok) {
        if (cached && cached.staleUntil > Date.now()) {
          return cached.data;
        }
        // Preserve live Weather wind/precipitation vectors even if Open-Meteo AQ is 429
        if (wxRes && wxRes.ok && wxArr.length > 0) {
          const partialPoints: MapGridPoint[] = coords.map((c, idx) => ({
            latitude: c.lat,
            longitude: c.lon,
            usAqi: null,
            pm25: null,
            windSpeedKmh: wxArr[idx]?.current?.wind_speed_10m ?? null,
            windDirectionDeg: wxArr[idx]?.current?.wind_direction_10m ?? null,
            precipitationMm: wxArr[idx]?.current?.precipitation ?? null,
            provenance: 'modeled',
          }));
          return {
            points: partialPoints,
            bounds,
            gridRows: rows,
            gridCols: cols,
            modelTime: fetchedAt,
            fetchedAt,
            source: 'Open-Meteo Weather Wind & Precip (CAMS Air Quality throttled)',
            provenance: 'modeled',
            isFallback: false,
          };
        }
        throw new Error(`Grid AQ HTTP ${aqRes?.status ?? 429}`);
      }

      const aqJson = (await aqRes.json()) as
        | Array<{
            utc_offset_seconds?: number;
            current?: { time?: string; us_aqi?: number | null; pm2_5?: number | null };
          }>
        | {
            utc_offset_seconds?: number;
            current?: { time?: string; us_aqi?: number | null; pm2_5?: number | null };
          };
      const aqArr = Array.isArray(aqJson) ? aqJson : [aqJson];

      const firstAq = aqArr[0];
      const modelTime = firstAq?.current?.time
        ? formatOffsetIso(firstAq.current.time, firstAq.utc_offset_seconds)
        : fetchedAt;

      const points: MapGridPoint[] = coords.map((c, idx) => ({
        latitude: c.lat,
        longitude: c.lon,
        usAqi: aqArr[idx]?.current?.us_aqi ?? null,
        pm25: aqArr[idx]?.current?.pm2_5 ?? null,
        windSpeedKmh: wxArr[idx]?.current?.wind_speed_10m ?? null,
        windDirectionDeg: wxArr[idx]?.current?.wind_direction_10m ?? null,
        precipitationMm: wxArr[idx]?.current?.precipitation ?? null,
        provenance: 'modeled',
      }));

      const response: MapGridResponse = {
        points,
        bounds,
        gridRows: rows,
        gridCols: cols,
        modelTime,
        fetchedAt,
        source: 'Open-Meteo CAMS Atmospheric Model & Weather API',
        provenance: 'modeled',
        isFallback: false,
      };

      if (mapGridCache.size > 120) mapGridCache.clear();
      const cachedAt = Date.now();
      mapGridCache.set(cacheKey, {
        freshUntil: cachedAt + GRID_FRESH_TTL_MS,
        staleUntil: cachedAt + GRID_STALE_TTL_MS,
        data: response,
      });

      return response;
    } catch {
      if (cached && cached.staleUntil > Date.now()) {
        return cached.data;
      }
      const points: MapGridPoint[] = coords.map((c) => ({
        latitude: c.lat,
        longitude: c.lon,
        usAqi: null,
        pm25: null,
        windSpeedKmh: null,
        windDirectionDeg: null,
        precipitationMm: null,
        provenance: 'sample',
      }));
      return {
        points,
        bounds,
        gridRows: rows,
        gridCols: cols,
        modelTime: fetchedAt,
        fetchedAt,
        source: 'Open-Meteo Unavailable (No Grid Data)',
        provenance: 'sample',
        isFallback: true,
      };
    } finally {
      mapGridInFlight.delete(cacheKey);
    }
  })();

  mapGridInFlight.set(cacheKey, work);
  return work;
}

export async function fetchMapGrid(
  centerLat: number,
  centerLon: number,
  spanDeg = 0.6
): Promise<MapGridResponse> {
  const clampedSpan = Math.min(2.5, Math.max(0.2, spanDeg));
  return fetchMapGridByViewport({
    north: Math.min(85, centerLat + clampedSpan),
    south: Math.max(-85, centerLat - clampedSpan),
    east: Math.min(180, centerLon + clampedSpan),
    west: Math.max(-180, centerLon - clampedSpan),
    zoom: 8,
  });
}
