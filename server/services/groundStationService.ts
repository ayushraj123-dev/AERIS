import type {
  GroundStation,
  GroundStationsResponse,
  ProviderStatusInfo,
  StationFreshness,
  StationPollutantReading,
  StationProvider,
} from '../../shared/types.js';
import {
  coordCacheKey,
  executeProviderFetch,
  isProviderConfigured,
  ProviderRequestError,
  readCompliantCache,
  writeCompliantCache,
} from './providerOrchestrator.js';
import { fetchXkdrStationDetail, fetchXkdrStationsInBounds } from './xkdrService.js';

const MAX_STATIONS_RETURNED = 80;

const PARAM_LABELS: Record<StationPollutantReading['parameter'], string> = {
  pm25: 'PM2.5',
  pm10: 'PM10',
  no2: 'NO₂',
  o3: 'O₃',
  so2: 'SO₂',
  co: 'CO',
};

export function classifyFreshness(
  isoTimestamp: string | null | undefined,
  nowMs = Date.now()
): StationFreshness {
  if (!isoTimestamp) return 'unknown';
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return 'unknown';
  const ageHours = (nowMs - parsed) / (1000 * 3600);
  if (ageHours < 0) return 'live';
  if (ageHours <= 2) return 'live';
  if (ageHours <= 6) return 'recent';
  return 'stale';
}

export function normalizeWaqiBoundsItem(raw: unknown): GroundStation | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as {
    lat?: unknown;
    lon?: unknown;
    uid?: unknown;
    aqi?: unknown;
    station?: { name?: unknown; time?: unknown };
  };

  const lat = Number(item.lat);
  const lon = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }

  const uid = item.uid !== undefined && item.uid !== null ? String(item.uid) : '';
  if (!uid) return null;

  const rawAqi = item.aqi;
  const parsedAqi =
    rawAqi !== '-' && rawAqi !== null && rawAqi !== undefined && Number.isFinite(Number(rawAqi))
      ? Number(rawAqi)
      : null;

  const timestamp = typeof item.station?.time === 'string' ? item.station.time : null;
  const name =
    typeof item.station?.name === 'string' && item.station.name.trim()
      ? item.station.name.trim()
      : `WAQI Station ${uid}`;

  return {
    id: `waqi:${uid}`,
    providerId: uid,
    provider: 'waqi',
    providerName: 'World Air Quality Index (WAQI)',
    name,
    latitude: lat,
    longitude: lon,
    aqi: parsedAqi,
    aqiScale: parsedAqi !== null ? 'US EPA AQI (WAQI reported)' : undefined,
    pollutants: [],
    timestamp,
    freshness: classifyFreshness(timestamp),
    provenance: 'measured',
  };
}

export function normalizeWaqiFeed(raw: unknown, fallbackUid: string): GroundStation | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as {
    idx?: unknown;
    aqi?: unknown;
    city?: { name?: unknown; geo?: unknown; url?: unknown };
    time?: { iso?: unknown; s?: unknown };
    attributions?: Array<{ name?: unknown; url?: unknown }>;
    iaqi?: Record<string, { v?: unknown }>;
  };

  const geo = Array.isArray(data.city?.geo) ? data.city.geo : [];
  const lat = Number(geo[0]);
  const lon = Number(geo[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const uid = data.idx !== undefined && data.idx !== null ? String(data.idx) : fallbackUid;
  const parsedAqi =
    data.aqi !== '-' && data.aqi !== null && data.aqi !== undefined && Number.isFinite(Number(data.aqi))
      ? Number(data.aqi)
      : null;

  const timestamp =
    typeof data.time?.iso === 'string'
      ? data.time.iso
      : typeof data.time?.s === 'string'
      ? data.time.s
      : null;

  const pollutants: StationPollutantReading[] = [];
  const supported: Array<StationPollutantReading['parameter']> = [
    'pm25',
    'pm10',
    'no2',
    'o3',
    'so2',
    'co',
  ];
  for (const param of supported) {
    const val = data.iaqi?.[param]?.v;
    if (val !== undefined && val !== null && Number.isFinite(Number(val))) {
      pollutants.push({
        parameter: param,
        label: PARAM_LABELS[param],
        value: Number(val),
        unit: 'US AQI sub-index',
        isSubIndex: true,
        timestamp: timestamp ?? undefined,
      });
    }
  }

  const cityUrl =
    typeof data.city?.url === 'string' && data.city.url.startsWith('https://')
      ? data.city.url
      : undefined;

  const firstAttr = data.attributions?.find((a) => typeof a?.name === 'string')?.name;

  return {
    id: `waqi:${uid}`,
    providerId: uid,
    provider: 'waqi',
    providerName: 'World Air Quality Index (WAQI)',
    name:
      typeof data.city?.name === 'string' && data.city.name.trim()
        ? data.city.name.trim()
        : `WAQI Station ${uid}`,
    latitude: lat,
    longitude: lon,
    aqi: parsedAqi,
    aqiScale: parsedAqi !== null ? 'US EPA AQI (WAQI reported)' : undefined,
    pollutants,
    timestamp,
    freshness: classifyFreshness(timestamp),
    provenance: 'measured',
    stationUrl: cityUrl,
    attribution: typeof firstAttr === 'string' ? firstAttr : undefined,
  };
}

export function normalizeOpenAqLocation(raw: unknown): GroundStation | null {
  if (!raw || typeof raw !== 'object') return null;
  const loc = raw as {
    id?: unknown;
    name?: unknown;
    coordinates?: { latitude?: unknown; longitude?: unknown };
    datetimeLast?: { utc?: unknown };
    provider?: { name?: unknown };
    sensors?: Array<{
      parameter?: { name?: unknown; units?: unknown };
      latest?: { value?: unknown; datetime?: { utc?: unknown } };
    }>;
  };

  const lat = Number(loc.coordinates?.latitude);
  const lon = Number(loc.coordinates?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }

  const id = loc.id !== undefined && loc.id !== null ? String(loc.id) : '';
  if (!id) return null;

  const timestamp = typeof loc.datetimeLast?.utc === 'string' ? loc.datetimeLast.utc : null;
  const paramMap = new Map<string, StationPollutantReading['parameter']>([
    ['pm25', 'pm25'],
    ['pm10', 'pm10'],
    ['no2', 'no2'],
    ['o3', 'o3'],
    ['so2', 'so2'],
    ['co', 'co'],
  ]);

  const pollutants: StationPollutantReading[] = [];
  if (Array.isArray(loc.sensors)) {
    for (const s of loc.sensors) {
      const pName = typeof s.parameter?.name === 'string' ? s.parameter.name.toLowerCase() : '';
      const mapped = paramMap.get(pName);
      const val = s.latest?.value;
      if (mapped && val !== undefined && val !== null && Number.isFinite(Number(val))) {
        pollutants.push({
          parameter: mapped,
          label: PARAM_LABELS[mapped],
          value: Number(val),
          unit: typeof s.parameter?.units === 'string' ? s.parameter.units : 'µg/m³',
          isSubIndex: false,
          timestamp: typeof s.latest?.datetime?.utc === 'string' ? s.latest.datetime.utc : undefined,
        });
      }
    }
  }

  return {
    id: `openaq:${id}`,
    providerId: id,
    provider: 'openaq',
    providerName:
      typeof loc.provider?.name === 'string' && loc.provider.name.trim()
        ? `OpenAQ (${loc.provider.name.trim()})`
        : 'OpenAQ v3',
    name:
      typeof loc.name === 'string' && loc.name.trim()
        ? loc.name.trim()
        : `OpenAQ Station ${id}`,
    latitude: lat,
    longitude: lon,
    aqi: null, // OpenAQ reports raw concentrations, not overall AQI
    aqiScale: 'raw_concentration',
    pollutants,
    timestamp,
    freshness: classifyFreshness(timestamp),
    provenance: 'measured',
    stationUrl: `https://explore.openaq.org/locations/${encodeURIComponent(id)}`,
    attribution: 'OpenAQ v3 Open Air Quality Network',
  };
}

export function deduplicateStations(stations: GroundStation[]): GroundStation[] {
  const seen = new Map<string, GroundStation>();
  for (const s of stations) {
    if (!seen.has(s.id)) {
      seen.set(s.id, s);
    }
  }
  return Array.from(seen.values());
}

export interface StationBoundsParams {
  north: number;
  south: number;
  east: number;
  west: number;
  zoom?: number;
  spansAntimeridian?: boolean;
}

export async function fetchGroundStationsByBounds(
  params: StationBoundsParams
): Promise<GroundStationsResponse> {
  const south = Math.max(-85, Math.min(84.9, params.south));
  const north = Math.max(south + 0.01, Math.min(85, params.north));
  const west = Math.max(-180, Math.min(180, params.west));
  const east = Math.max(-180, Math.min(180, params.east));
  const zoom = Math.max(1, Math.min(18, Math.round(params.zoom ?? 8)));
  const spansAntimeridian = Boolean(params.spansAntimeridian || west > east);

  const centerLat = Number(((north + south) / 2).toFixed(4));
  const centerLon = spansAntimeridian
    ? Number(
        (((west + east + 360) / 2) > 180
          ? (west + east + 360) / 2 - 360
          : (west + east + 360) / 2
        ).toFixed(4)
      )
    : Number(((west + east) / 2).toFixed(4));
  const approxRadiusKm = Math.round(((north - south) * 111) / 2);

  const precision = zoom >= 10 ? 2 : zoom >= 6 ? 1 : 0;
  const boundsKey = `${north.toFixed(precision)},${south.toFixed(precision)},${east.toFixed(
    precision
  )},${west.toFixed(precision)},z${zoom}`;

  const waqiToken = (process.env.WAQI_API_TOKEN || process.env.WAQI_API_KEY || '').trim();
  const openaqKey = (process.env.OPENAQ_API_KEY || '').trim();
  const fetchedAt = new Date().toISOString();

  const waqiStatus: ProviderStatusInfo = waqiToken
    ? { configured: true, status: 'ok' }
    : { configured: false, status: 'unconfigured', message: 'WAQI_API_TOKEN not set' };
  const openaqStatus: ProviderStatusInfo = openaqKey
    ? { configured: true, status: 'ok' }
    : { configured: false, status: 'unconfigured', message: 'OPENAQ_API_KEY not set' };
  const xkdrEnabled = isProviderConfigured('xkdr');
  const xkdrStatus: ProviderStatusInfo = xkdrEnabled
    ? { configured: true, status: 'ok' }
    : { configured: false, status: 'unconfigured', message: 'XKDR_API_KEY not set in test mode' };

  const results: GroundStation[] = [];

  // 1. WAQI Viewport Bounds Query (ephemeral live-only; never persisted to Neon/SQLite cache)
  const waqiPromise = (async () => {
    if (!waqiToken) return;
    try {
      const queryBoxes = spansAntimeridian
        ? [
            `${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},180.0000`,
            `${south.toFixed(4)},-180.0000,${north.toFixed(4)},${east.toFixed(4)}`,
          ]
        : [`${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)}`];

      for (let idx = 0; idx < queryBoxes.length; idx += 1) {
        const box = queryBoxes[idx];
        const url = `https://api.waqi.info/v2/map/bounds?latlng=${box}&token=${encodeURIComponent(
          waqiToken
        )}`;
        const stations = await executeProviderFetch<GroundStation[]>({
          provider: 'waqi',
          dedupeKey: `bounds:${boundsKey}:${idx}`,
          url,
          parse: async (res) => {
            const json = (await res.json()) as { status?: string; data?: unknown };
            if (json.status !== 'ok' || !Array.isArray(json.data)) {
              throw new ProviderRequestError(
                'Invalid WAQI response or authentication failed',
                'parse_error'
              );
            }
            const mapped: GroundStation[] = [];
            for (const item of json.data) {
              const normalized = normalizeWaqiBoundsItem(item);
              if (normalized) {
                normalized.attribution =
                  normalized.attribution || 'World Air Quality Index Project + originating EPA';
                mapped.push(normalized);
              }
            }
            return { data: mapped, observationTime: mapped[0]?.timestamp ?? null };
          },
        });
        results.push(...stations);
      }
    } catch (err) {
      if (err instanceof ProviderRequestError && err.category === 'rate_limit') {
        waqiStatus.status = 'rate_limited';
        waqiStatus.message = err.message;
      } else {
        waqiStatus.status = 'error';
        waqiStatus.message = err instanceof Error ? err.message : 'WAQI request failed';
      }
    }
  })();

  // 2. OpenAQ v3 Locations Query (terms-compliant persistent cache + SWR)
  const openaqPromise = (async () => {
    if (!openaqKey) return;
    const openaqCacheKey = `bounds:${coordCacheKey(centerLat, centerLon, 2)}:r${Math.min(
      25_000,
      Math.max(5_000, approxRadiusKm * 1000)
    )}`;
    const cached = await readCompliantCache<GroundStation[]>('openaq', openaqCacheKey, true);
    if (cached && !cached.isStale) {
      results.push(...cached.data);
      return;
    }

    try {
      const radiusMeters = Math.min(25_000, Math.max(5_000, approxRadiusKm * 1000));
      const url = `https://api.openaq.org/v3/locations?coordinates=${centerLat.toFixed(
        4
      )},${centerLon.toFixed(4)}&radius=${radiusMeters}&limit=40`;
      const stations = await executeProviderFetch<GroundStation[]>({
        provider: 'openaq',
        dedupeKey: openaqCacheKey,
        url,
        headers: { 'X-API-Key': openaqKey },
        parse: async (res) => {
          const json = (await res.json()) as { results?: unknown };
          if (!Array.isArray(json.results)) {
            throw new ProviderRequestError('Invalid OpenAQ response', 'parse_error');
          }
          const mapped: GroundStation[] = [];
          for (const item of json.results) {
            const normalized = normalizeOpenAqLocation(item);
            if (normalized) mapped.push(normalized);
          }
          return { data: mapped, observationTime: mapped[0]?.timestamp ?? null };
        },
      });
      await writeCompliantCache({
        provider: 'openaq',
        cacheKey: openaqCacheKey,
        dataType: 'ground_stations',
        coordKey: coordCacheKey(centerLat, centerLon),
        payload: stations,
        observedAt: stations[0]?.timestamp ?? null,
        freshTtlMs: 3 * 60_000,
        staleTtlMs: 30 * 60_000,
      });
      results.push(...stations);
    } catch (err) {
      if (cached) {
        results.push(...cached.data);
      }
      if (err instanceof ProviderRequestError && err.category === 'rate_limit') {
        openaqStatus.status = 'rate_limited';
        openaqStatus.message = err.message;
      } else {
        openaqStatus.status = 'error';
        openaqStatus.message = err instanceof Error ? err.message : 'OpenAQ request failed';
      }
    }
  })();

  // 3. xKDR Historical CPCB CAAQM Archive (India viewport only, explicitly labeled historical)
  const xkdrPromise = (async () => {
    if (!xkdrEnabled) return;
    try {
      const xkdrStations = await fetchXkdrStationsInBounds({
        north,
        south,
        east,
        west,
        limit: 20,
      });
      results.push(...xkdrStations);
    } catch (err) {
      xkdrStatus.status =
        err instanceof ProviderRequestError && err.category === 'rate_limit'
          ? 'rate_limited'
          : 'error';
      xkdrStatus.message = err instanceof Error ? err.message : 'xKDR catalog unavailable';
    }
  })();

  await Promise.all([waqiPromise, openaqPromise, xkdrPromise]);

  const deduped = deduplicateStations(results).slice(0, MAX_STATIONS_RETURNED);
  return {
    stations: deduped,
    center: { latitude: centerLat, longitude: centerLon },
    radiusKm: approxRadiusKm,
    fetchedAt,
    providers: {
      waqi: waqiStatus,
      openaq: openaqStatus,
      xkdr: xkdrStatus,
    },
  };
}

export async function fetchGroundStations(
  lat: number,
  lon: number,
  radiusKm = 35
): Promise<GroundStationsResponse> {
  const safeRadiusKm = Math.min(100, Math.max(5, radiusKm));
  const latDelta = safeRadiusKm / 111;
  const lonDelta = safeRadiusKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return fetchGroundStationsByBounds({
    north: Math.min(85, lat + latDelta),
    south: Math.max(-85, lat - latDelta),
    east: Math.min(180, lon + lonDelta),
    west: Math.max(-180, lon - lonDelta),
    zoom: 10,
  });
}

export async function fetchStationDetail(
  provider: StationProvider,
  providerId: string
): Promise<{ station: GroundStation | null; error?: string }> {
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(providerId)) {
    return { station: null, error: 'Invalid station identifier.' };
  }

  if (provider === 'xkdr') {
    return fetchXkdrStationDetail(providerId);
  }

  if (provider === 'waqi') {
    const waqiToken = (process.env.WAQI_API_TOKEN || process.env.WAQI_API_KEY || '').trim();
    if (!waqiToken) return { station: null, error: 'WAQI_API_TOKEN is not configured.' };

    try {
      const url = `https://api.waqi.info/feed/@${encodeURIComponent(
        providerId
      )}/?token=${encodeURIComponent(waqiToken)}`;
      const station = await executeProviderFetch<GroundStation>({
        provider: 'waqi',
        dedupeKey: `detail:${providerId}`,
        url,
        parse: async (res) => {
          const json = (await res.json()) as { status?: string; data?: unknown };
          if (json.status !== 'ok') {
            throw new ProviderRequestError('WAQI station feed unavailable.', 'upstream_error');
          }
          const parsed = normalizeWaqiFeed(json.data, providerId);
          if (!parsed) {
            throw new ProviderRequestError('Unable to parse WAQI station feed.', 'parse_error');
          }
          return { data: parsed, observationTime: parsed.timestamp };
        },
      });
      return { station };
    } catch (err) {
      return {
        station: null,
        error: err instanceof Error ? err.message : 'WAQI station request failed.',
      };
    }
  }

  const openaqKey = (process.env.OPENAQ_API_KEY || '').trim();
  if (!openaqKey) return { station: null, error: 'OPENAQ_API_KEY is not configured.' };

  const cacheKey = `detail:${providerId}`;
  const cached = await readCompliantCache<GroundStation>('openaq', cacheKey, true);
  if (cached && !cached.isStale) {
    return { station: cached.data };
  }

  try {
    const url = `https://api.openaq.org/v3/locations/${encodeURIComponent(providerId)}`;
    const station = await executeProviderFetch<GroundStation>({
      provider: 'openaq',
      dedupeKey: cacheKey,
      url,
      headers: { 'X-API-Key': openaqKey },
      parse: async (res) => {
        const json = (await res.json()) as { results?: unknown[] };
        const rawLoc = Array.isArray(json.results) ? json.results[0] : null;
        const parsed = normalizeOpenAqLocation(rawLoc);
        if (!parsed) {
          throw new ProviderRequestError('OpenAQ station not found.', 'upstream_error');
        }
        return { data: parsed, observationTime: parsed.timestamp };
      },
    });
    await writeCompliantCache({
      provider: 'openaq',
      cacheKey,
      dataType: 'station_detail',
      coordKey: coordCacheKey(station.latitude, station.longitude),
      payload: station,
      observedAt: station.timestamp,
      freshTtlMs: 3 * 60_000,
      staleTtlMs: 30 * 60_000,
    });
    return { station };
  } catch (err) {
    if (cached) return { station: cached.data };
    return {
      station: null,
      error: err instanceof Error ? err.message : 'OpenAQ station request failed.',
    };
  }
}
