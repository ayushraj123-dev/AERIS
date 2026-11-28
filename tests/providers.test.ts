import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, initDatabase, resetDbForTests } from '../server/db.js';
import { createApp } from '../server/index.js';
import {
  fetchAirQualitySnapshot,
  PRESET_LOCATIONS,
  resetAirQualityCachesForTests,
} from '../server/services/airQualityService.js';
import { fetchGroundStationsByBounds } from '../server/services/groundStationService.js';
import {
  canAttemptProvider,
  executeProviderFetch,
  parseRetryAfterMs,
  readCompliantCache,
  resetProviderOrchestratorForTests,
  writeCompliantCache,
} from '../server/services/providerOrchestrator.js';
import {
  normalizeXkdrStation,
  normalizeXkdrTimestamp,
} from '../server/services/xkdrService.js';

const originalFetch = globalThis.fetch;
const originalWaqi = process.env.WAQI_API_TOKEN;
const originalOpenAq = process.env.OPENAQ_API_KEY;
const originalDbUrl = process.env.DATABASE_URL;
const originalSqlitePath = process.env.SQLITE_DB_PATH;

async function withServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = await createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe('Multi-Provider Environmental Intelligence & Resilience', () => {
  beforeEach(async () => {
    process.env.DATABASE_URL = '';
    process.env.SQLITE_DB_PATH = ':memory:';
    await resetDbForTests();
    await initDatabase();
    resetAirQualityCachesForTests();
    resetProviderOrchestratorForTests();
    process.env.WAQI_API_TOKEN = 'test-waqi-token';
    process.env.OPENAQ_API_KEY = '';
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (originalWaqi === undefined) delete process.env.WAQI_API_TOKEN;
    else process.env.WAQI_API_TOKEN = originalWaqi;
    if (originalOpenAq === undefined) delete process.env.OPENAQ_API_KEY;
    else process.env.OPENAQ_API_KEY = originalOpenAq;
    if (originalDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDbUrl;
    if (originalSqlitePath === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = originalSqlitePath;
    resetAirQualityCachesForTests();
    resetProviderOrchestratorForTests();
    await resetDbForTests();
  });

  it('enforces WAQI cache prohibition at both orchestrator and SQLite/Neon DB levels', async () => {
    await expect(
      writeCompliantCache({
        provider: 'waqi' as unknown as 'open_meteo_aq',
        cacheKey: 'forbidden',
        dataType: 'measured_station',
        payload: { aqi: 150 },
        freshTtlMs: 60_000,
        staleTtlMs: 120_000,
      })
    ).rejects.toThrow(/Compliance violation/);

    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('api.waqi.info')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              aqi: 210,
              city: {
                name: 'Mandir Marg, Delhi',
                geo: [28.63, 77.2],
                url: 'https://aqicn.org/city/delhi',
              },
              time: { iso: '2026-11-29T04:00:00+05:30' },
              attributions: [
                { name: 'CPCB - India Central Pollution Control Board' },
                { name: 'World Air Quality Index Project' },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(
          JSON.stringify({
            timezone: 'Asia/Kolkata',
            utc_offset_seconds: 19800,
            current: {
              time: '2026-11-29T04:30',
              us_aqi: 240,
              european_aqi: 110,
              pm2_5: 160,
              pm10: 165,
            },
            hourly: {
              time: ['2026-11-29T04:00'],
              us_aqi: [240],
              pm2_5: [160],
              pm10: [165],
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 19800,
          current: {
            time: '2026-11-29T04:30',
            temperature_2m: 15,
            relative_humidity_2m: 80,
            wind_speed_10m: 4,
          },
          hourly: { wind_speed_10m: [4] },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const snap = await fetchAirQualitySnapshot(PRESET_LOCATIONS[0]);
    expect(snap.isFallbackSample).toBe(false);
    expect(snap.primaryProvenance).toBe('measured');
    expect(snap.aqiScale).toBe('us_aqi');
    expect(snap.attributionNotes?.some((n) => n.includes('World Air Quality Index Project'))).toBe(
      true
    );

    const db = await getDb();
    const waqiRows = await db.all<{ cache_key: string }>(
      `SELECT cache_key FROM provider_response_cache WHERE provider = 'waqi'`
    );
    expect(waqiRows).toHaveLength(0);
  });

  it('degrades to partial-live WAQI + Weather when Open-Meteo AQ returns HTTP 429', async () => {
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response('Too Many Requests', {
          status: 429,
          headers: { 'Retry-After': '120' },
        });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              aqi: 159,
              city: { name: 'Shastri Nagar, Jaipur', geo: [26.92, 75.79] },
              time: { iso: '2026-11-29T00:00:00+05:30' },
              attributions: [{ name: 'CPCB' }],
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 19800,
          current: {
            time: '2026-11-29T04:30',
            temperature_2m: 15.1,
            relative_humidity_2m: 68,
            wind_speed_10m: 5.1,
          },
          hourly: { wind_speed_10m: [5.1] },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const jaipur = {
      name: 'Jaipur',
      country: 'India',
      latitude: 26.9124,
      longitude: 75.7873,
      timezone: 'Asia/Kolkata',
    };
    const snap = await fetchAirQualitySnapshot(jaipur);
    expect(snap.isFallbackSample).toBe(false);
    expect(snap.isPartialLive).toBe(true);
    expect(snap.primaryProvenance).toBe('measured');
    expect(snap.airQuality.usAqi).toBe(159);
    expect(snap.weather.temperatureC).toBe(15.1);

    const gate = canAttemptProvider('open_meteo_aq');
    expect(gate.allowed).toBe(false);
  });

  it('serves stale permitted Open-Meteo cache when upstream later returns 429', async () => {
    await writeCompliantCache({
      provider: 'open_meteo_aq',
      cacheKey: 'aq:12.97,77.59',
      dataType: 'air_quality_snapshot',
      coordKey: '12.97,77.59',
      payload: {
        timezone: 'Asia/Kolkata',
        utc_offset_seconds: 19800,
        current: {
          time: '2026-11-29T03:00',
          us_aqi: 72,
          european_aqi: 42,
          pm2_5: 18,
          pm10: 20,
        },
        hourly: { time: ['2026-11-29T03:00'], us_aqi: [72], pm2_5: [18], pm10: [20] },
      },
      observedAt: '2026-11-29T03:00+05:30',
      freshTtlMs: -1000,
      staleTtlMs: 6 * 3600_000,
    });

    const staleHit = await readCompliantCache('open_meteo_aq', 'aq:12.97,77.59', true);
    expect(staleHit?.isStale).toBe(true);

    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify({ status: 'error' }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 19800,
          current: {
            time: '2026-11-29T04:30',
            temperature_2m: 18.9,
            relative_humidity_2m: 95,
            wind_speed_10m: 11.6,
          },
          hourly: { wind_speed_10m: [11.6] },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const bengaluru = {
      name: 'Bengaluru',
      country: 'India',
      latitude: 12.9716,
      longitude: 77.5946,
      timezone: 'Asia/Kolkata',
    };
    const snap = await fetchAirQualitySnapshot(bengaluru);
    expect(snap.isFallbackSample).toBe(false);
    expect(snap.isPartialLive).toBe(true);
    expect(snap.source).toContain('Cached CAMS');
    expect(snap.airQuality.usAqi).toBe(72);
  });

  it('coalesces concurrent identical requests via in-flight deduplication', async () => {
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const [a, b, c] = await Promise.all([
      executeProviderFetch({
        provider: 'open_meteo_weather',
        dedupeKey: 'dedupe-test',
        url: 'https://api.open-meteo.com/v1/forecast?latitude=28.61&longitude=77.21',
        parse: async (res) => ({ data: await res.json() }),
      }),
      executeProviderFetch({
        provider: 'open_meteo_weather',
        dedupeKey: 'dedupe-test',
        url: 'https://api.open-meteo.com/v1/forecast?latitude=28.61&longitude=77.21',
        parse: async (res) => ({ data: await res.json() }),
      }),
      executeProviderFetch({
        provider: 'open_meteo_weather',
        dedupeKey: 'dedupe-test',
        url: 'https://api.open-meteo.com/v1/forecast?latitude=28.61&longitude=77.21',
        parse: async (res) => ({ data: await res.json() }),
      }),
    ]);

    expect(fetchCalls).toBe(1);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
    expect(c).toEqual({ ok: true });
  });

  it('normalizes xKDR historical stations strictly as historical raw concentrations (never live or US AQI)', () => {
    const station = normalizeXkdrStation({
      station_id: 'site_117',
      station_name: 'ITO, Delhi - CPCB',
      city_name: 'Delhi',
      source: 'cpcb_caaqm',
      latitude: 28.6286,
      longitude: 77.241,
      last_seen: '2026-11-24T06:00:00',
    });

    expect(station).toBeTruthy();
    expect(station?.provider).toBe('xkdr');
    expect(station?.freshness).toBe('historical');
    expect(station?.aqi).toBeNull();
    expect(station?.aqiScale).toBe('raw_concentration');
    expect(station?.timestamp).toBe('2026-11-24T06:00:00+05:30');
    expect(station?.attribution).toContain('XKDR Forum (CC BY 4.0)');

    expect(normalizeXkdrTimestamp('2026-11-24T06:30:00', 'us_embassy')).toBe(
      '2026-11-24T06:30:00Z'
    );
  });

  it('handles complete multi-provider failure gracefully and exposes /api/providers/status without secrets', async () => {
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      if (String(input).startsWith('http://127.0.0.1:')) {
        return originalFetch(input, init);
      }
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;

    const snap = await fetchAirQualitySnapshot(PRESET_LOCATIONS[0]);
    expect(snap.isFallbackSample).toBe(true);
    expect(snap.primaryProvenance).toBe('sample');

    const boundsRes = await fetchGroundStationsByBounds({
      north: 51.6,
      south: 51.4,
      east: 0.1,
      west: -0.3,
      zoom: 10,
    });
    expect(boundsRes.stations).toHaveLength(0);
    expect(boundsRes.providers.openaq.status).toBe('unconfigured');

    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/providers/status`);
      expect(res.status).toBe(200);
      const body = await res.text();
      expect(body).not.toContain('test-waqi-token');
      const json = JSON.parse(body) as {
        cacheStats: { waqiPersistedCount: number };
        providers: Array<{ provider: string; cacheEligible: boolean }>;
      };
      expect(json.cacheStats.waqiPersistedCount).toBe(0);
      const waqiEntry = json.providers.find((p) => p.provider === 'waqi');
      expect(waqiEntry?.cacheEligible).toBe(false);
    });
  });

  it('parses Retry-After seconds cleanly', () => {
    expect(parseRetryAfterMs('45', 60_000)).toBe(45_000);
    expect(parseRetryAfterMs(null, 60_000)).toBe(60_000);
  });
});
