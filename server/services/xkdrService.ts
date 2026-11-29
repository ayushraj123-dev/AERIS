import type { GroundStation, StationPollutantReading } from '../../shared/types.js';
import {
  coordCacheKey,
  executeProviderFetch,
  readCompliantCache,
  writeCompliantCache,
} from './providerOrchestrator.js';

const XKDR_BASE_URL = 'https://airquality.xkdr.org/v1';
const XKDR_PUBLIC_DEMO_KEY = 'aqi_demo_wbf92Qx21zX-Wa_Tg8Dx1nXe';
const XKDR_ATTRIBUTION = 'XKDR Forum (CC BY 4.0) — Historical CPCB CAAQM & US Embassy archive';

interface XkdrRawStation {
  station_id?: unknown;
  station_name?: unknown;
  state_name?: unknown;
  city_name?: unknown;
  source?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  first_seen?: unknown;
  last_seen?: unknown;
  parameters?: unknown;
}

interface XkdrRawMeasurement {
  station_id?: unknown;
  parameter_name?: unknown;
  unit?: unknown;
  collected_at?: unknown;
  value?: unknown;
  source?: unknown;
}

function getXkdrApiKey(): string {
  return (process.env.XKDR_API_KEY || '').trim() || XKDR_PUBLIC_DEMO_KEY;
}

export function normalizeXkdrTimestamp(
  naiveTimestamp: string | null | undefined,
  source: string | null | undefined
): string | null {
  if (!naiveTimestamp || typeof naiveTimestamp !== 'string') return null;
  const trimmed = naiveTimestamp.trim();
  if (!trimmed) return null;
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  // Per xKDR /v1/meta: cpcb_caaqm is IST (+05:30), us_embassy is UTC
  const offset = source === 'us_embassy' ? 'Z' : '+05:30';
  return `${trimmed}${offset}`;
}

export function normalizeXkdrStation(raw: unknown): GroundStation | null {
  if (!raw || typeof raw !== 'object') return null;
  const st = raw as XkdrRawStation;
  const id = typeof st.station_id === 'string' ? st.station_id.trim() : '';
  const lat = Number(st.latitude);
  const lon = Number(st.longitude);
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  const sourceStr = typeof st.source === 'string' ? st.source : 'cpcb_caaqm';
  const lastSeenIso = normalizeXkdrTimestamp(
    typeof st.last_seen === 'string' ? st.last_seen : null,
    sourceStr
  );
  const city = typeof st.city_name === 'string' ? st.city_name.trim() : '';
  const name =
    typeof st.station_name === 'string' && st.station_name.trim()
      ? st.station_name.trim()
      : city
      ? `CPCB Station (${city})`
      : `xKDR Station ${id}`;

  return {
    id: `xkdr:${id}`,
    providerId: id,
    provider: 'xkdr',
    providerName: sourceStr === 'us_embassy' ? 'xKDR (US Embassy Archive)' : 'xKDR (CPCB Archive)',
    name,
    latitude: lat,
    longitude: lon,
    aqi: null, // xKDR provides raw pollutant concentrations, not US EPA AQI
    aqiScale: 'raw_concentration',
    pollutants: [],
    timestamp: lastSeenIso,
    freshness: 'historical', // Never label xKDR periodic export as live
    provenance: 'measured',
    stationUrl: 'https://airquality.xkdr.org/',
    attribution: XKDR_ATTRIBUTION,
  };
}

export async function fetchXkdrStationsCatalog(): Promise<GroundStation[]> {
  const cacheKey = 'stations_catalog_v1';
  const cached = await readCompliantCache<GroundStation[]>('xkdr', cacheKey, true);
  if (cached && !cached.isStale) {
    return cached.data;
  }

  try {
    const stations = await executeProviderFetch<GroundStation[]>({
      provider: 'xkdr',
      dedupeKey: cacheKey,
      url: `${XKDR_BASE_URL}/stations?limit=1000`,
      headers: { Authorization: `Bearer ${getXkdrApiKey()}` },
      parse: async (res) => {
        const json = (await res.json()) as unknown;
        const rows = Array.isArray(json)
          ? json
          : json && typeof json === 'object' && Array.isArray((json as { data?: unknown[] }).data)
          ? (json as { data: unknown[] }).data
          : [];
        const normalized: GroundStation[] = [];
        for (const r of rows) {
          const s = normalizeXkdrStation(r);
          if (s) normalized.push(s);
        }
        return { data: normalized, observationTime: normalized[0]?.timestamp ?? null };
      },
    });

    await writeCompliantCache({
      provider: 'xkdr',
      cacheKey,
      dataType: 'station_catalog',
      coordKey: 'india',
      payload: stations,
      observedAt: new Date().toISOString(),
      freshTtlMs: 24 * 60 * 60_000,
      staleTtlMs: 72 * 60 * 60_000,
    });
    return stations;
  } catch (err) {
    if (cached) return cached.data;
    throw err;
  }
}

export async function fetchXkdrStationsInBounds(params: {
  north: number;
  south: number;
  east: number;
  west: number;
  limit?: number;
}): Promise<GroundStation[]> {
  // India bounding box quick guard so global queries outside India don't add irrelevant stations
  const overlapsIndia =
    params.north >= 6 && params.south <= 38 && params.east >= 67 && params.west <= 98;
  if (!overlapsIndia) return [];

  const all = await fetchXkdrStationsCatalog();
  const filtered = all.filter(
    (s) =>
      s.latitude >= params.south &&
      s.latitude <= params.north &&
      s.longitude >= params.west &&
      s.longitude <= params.east
  );
  return filtered.slice(0, params.limit ?? 30);
}

export async function fetchXkdrStationDetail(
  stationId: string
): Promise<{ station: GroundStation | null; error?: string }> {
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(stationId)) {
    return { station: null, error: 'Invalid xKDR station identifier.' };
  }

  const cacheKey = `station_detail_${stationId}`;
  const cached = await readCompliantCache<GroundStation>('xkdr', cacheKey, true);
  if (cached && !cached.isStale) {
    return { station: cached.data };
  }

  try {
    const catalog = await fetchXkdrStationsCatalog();
    const base = catalog.find((s) => s.providerId === stationId);
    if (!base) {
      return { station: null, error: 'xKDR station not found.' };
    }

    const endDate = base.timestamp ? base.timestamp.slice(0, 10) : '2026-11-24';
    const endMs = Date.parse(endDate);
    const startDate = Number.isFinite(endMs)
      ? new Date(endMs - 14 * 86_400_000).toISOString().slice(0, 10)
      : '2026-11-10';

    const measurements = await executeProviderFetch<XkdrRawMeasurement[]>({
      provider: 'xkdr',
      dedupeKey: `${cacheKey}_${coordCacheKey(base.latitude, base.longitude)}`,
      url: `${XKDR_BASE_URL}/measurements?station_id=${encodeURIComponent(
        stationId
      )}&start=${startDate}&end=${endDate}&agg=hourly&limit=50`,
      headers: { Authorization: `Bearer ${getXkdrApiKey()}` },
      parse: async (res) => {
        const json = (await res.json()) as unknown;
        const rows = Array.isArray(json)
          ? (json as XkdrRawMeasurement[])
          : json && typeof json === 'object' && Array.isArray((json as { data?: unknown[] }).data)
          ? ((json as { data: unknown[] }).data as XkdrRawMeasurement[])
          : [];
        return { data: rows };
      },
    });

    const paramMap = new Map<string, StationPollutantReading['parameter']>([
      ['PM2.5', 'pm25'],
      ['PM10', 'pm10'],
      ['NO2', 'no2'],
      ['Ozone', 'o3'],
      ['O3', 'o3'],
      ['SO2', 'so2'],
      ['CO', 'co'],
    ]);
    const labels: Record<StationPollutantReading['parameter'], string> = {
      pm25: 'PM2.5',
      pm10: 'PM10',
      no2: 'NO₂',
      o3: 'O₃',
      so2: 'SO₂',
      co: 'CO',
    };

    const latestByParam = new Map<StationPollutantReading['parameter'], StationPollutantReading>();
    for (const row of measurements) {
      const rawParam = typeof row.parameter_name === 'string' ? row.parameter_name.trim() : '';
      const mapped = paramMap.get(rawParam);
      const val = Number(row.value);
      if (!mapped || !Number.isFinite(val)) continue;
      if (latestByParam.has(mapped)) continue;
      const ts = normalizeXkdrTimestamp(
        typeof row.collected_at === 'string' ? row.collected_at : null,
        typeof row.source === 'string' ? row.source : 'cpcb_caaqm'
      );
      latestByParam.set(mapped, {
        parameter: mapped,
        label: labels[mapped],
        value: Number(val.toFixed(2)),
        unit: typeof row.unit === 'string' && row.unit.trim() ? row.unit.trim() : 'µg/m³',
        isSubIndex: false,
        timestamp: ts ?? undefined,
      });
    }

    const detailed: GroundStation = {
      ...base,
      pollutants: Array.from(latestByParam.values()),
      freshness: 'historical',
      attribution: XKDR_ATTRIBUTION,
    };

    await writeCompliantCache({
      provider: 'xkdr',
      cacheKey,
      dataType: 'station_detail',
      coordKey: coordCacheKey(base.latitude, base.longitude),
      payload: detailed,
      observedAt: detailed.timestamp,
      freshTtlMs: 6 * 60 * 60_000,
      staleTtlMs: 24 * 60 * 60_000,
    });

    return { station: detailed };
  } catch (err) {
    if (cached) return { station: cached.data };
    return {
      station: null,
      error: err instanceof Error ? err.message : 'xKDR station detail unavailable.',
    };
  }
}
