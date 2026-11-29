import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initDatabase, resetDbForTests } from '../server/db.js';
import {
  buildSampleSnapshot,
  fetchAirQualitySnapshot,
  PRESET_LOCATIONS,
  resetAirQualityCachesForTests,
} from '../server/services/airQualityService.js';
import {
  resetProviderOrchestratorForTests,
  writeCompliantCache,
} from '../server/services/providerOrchestrator.js';
import { getProvenanceBadge } from '../src/lib/utils.js';

const originalFetch = globalThis.fetch;
const originalWaqi = process.env.WAQI_API_TOKEN;

const delhi = PRESET_LOCATIONS[0];

const validAqPayload = {
  timezone: 'Asia/Kolkata',
  utc_offset_seconds: 19800,
  current: { time: '2026-11-29T16:45', us_aqi: 210, european_aqi: 105, pm2_5: 135, pm10: 155 },
  hourly: { time: ['2026-11-29T16:00'], us_aqi: [210], pm2_5: [135], pm10: [155] },
};

const validWaqiPayload = {
  status: 'ok',
  data: {
    aqi: 215,
    city: { name: 'Mandir Marg, Delhi', geo: [28.63, 77.2] },
    time: { iso: '2026-11-29T16:00:00+05:30' },
    attributions: [{ name: 'CPCB' }],
  },
};

describe('Boundary Dispersion Weather Availability & Resilience', () => {
  beforeEach(async () => {
    process.env.DATABASE_URL = '';
    process.env.SQLITE_DB_PATH = ':memory:';
    await resetDbForTests();
    await initDatabase();
    resetAirQualityCachesForTests();
    resetProviderOrchestratorForTests();
    process.env.WAQI_API_TOKEN = 'test-waqi-token';
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (originalWaqi === undefined) delete process.env.WAQI_API_TOKEN;
    else process.env.WAQI_API_TOKEN = originalWaqi;
    resetAirQualityCachesForTests();
    resetProviderOrchestratorForTests();
    await resetDbForTests();
  });

  it('returns fresh modeled weather when Open-Meteo Weather succeeds', async () => {
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify(validAqPayload), { status: 200 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 19800,
          current: {
            time: '2026-11-29T16:45',
            temperature_2m: 21.2,
            relative_humidity_2m: 63,
            wind_speed_10m: 2.3,
            wind_direction_10m: 23,
            precipitation: 0,
            surface_pressure: 995,
          },
          hourly: { wind_speed_10m: [2.3] },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const snap = await fetchAirQualitySnapshot(delhi);
    expect(snap.weather.availability).toBe('fresh');
    expect(snap.weather.provenance).toBe('modeled');
    expect(snap.weather.temperatureC).toBe(21.2);
    expect(snap.weather.humidityPct).toBe(63);
    expect(snap.weather.windSpeedKmh).toBe(2.3);
  });

  it('marks malformed/missing weather response as unavailable (never sample)', async () => {
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify(validAqPayload), { status: 200 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response(JSON.stringify({ utc_offset_seconds: 19800 }), { status: 200 });
    }) as typeof fetch;

    const snap = await fetchAirQualitySnapshot(delhi);
    expect(snap.weather.availability).toBe('unavailable');
    expect(snap.weather.provenance).toBe('unavailable');
    expect(snap.weather.temperatureC).toBeNull();
    expect(snap.weather.unavailableReason).toContain('Malformed');
  });

  it('marks weather HTTP 429 as unavailable while WAQI measured data survives', async () => {
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response('Too Many Requests', { status: 429 });
    }) as typeof fetch;

    const snap = await fetchAirQualitySnapshot(delhi);
    expect(snap.isFallbackSample).toBe(false);
    expect(snap.primaryProvenance).toBe('measured');
    expect(snap.airQuality.usAqi).toBe(215);
    expect(snap.weather.availability).toBe('unavailable');
    expect(snap.weather.provenance).toBe('unavailable');
    expect(snap.weather.unavailableReason).toContain('429');
  });

  it('handles weather HTTP 5xx and network timeouts cleanly as unavailable', async () => {
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify(validAqPayload), { status: 200 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response('Service Unavailable', { status: 503 });
    }) as typeof fetch;

    const snap503 = await fetchAirQualitySnapshot(delhi);
    expect(snap503.weather.availability).toBe('unavailable');
    expect(snap503.weather.provenance).toBe('unavailable');
    expect(snap503.weather.unavailableReason).toContain('503');

    resetAirQualityCachesForTests();
    resetProviderOrchestratorForTests();

    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify(validAqPayload), { status: 200 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch;

    const snapTimeout = await fetchAirQualitySnapshot(delhi);
    expect(snapTimeout.weather.availability).toBe('unavailable');
    expect(snapTimeout.weather.provenance).toBe('unavailable');
    expect(snapTimeout.weather.unavailableReason).toContain('timed out');
  });

  it('recovers stale cached weather on 429 and discloses cached status', async () => {
    await writeCompliantCache({
      provider: 'open_meteo_weather',
      cacheKey: 'wx:28.61,77.21',
      dataType: 'weather_snapshot',
      coordKey: '28.61,77.21',
      payload: {
        utc_offset_seconds: 19800,
        current: {
          time: '2026-11-29T15:00',
          temperature_2m: 20.5,
          relative_humidity_2m: 60,
          wind_speed_10m: 3.1,
        },
        hourly: { wind_speed_10m: [3.1] },
      },
      observedAt: '2026-11-29T15:00+05:30',
      freshTtlMs: -1000,
      staleTtlMs: 6 * 3600_000,
    });

    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify(validAqPayload), { status: 200 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response('Too Many Requests', { status: 429 });
    }) as typeof fetch;

    const snap = await fetchAirQualitySnapshot(delhi);
    expect(snap.weather.availability).toBe('cached');
    expect(snap.weather.isStale).toBe(true);
    expect(snap.weather.provenance).toBe('modeled');
    expect(snap.weather.temperatureC).toBe(20.5);
    expect(snap.weather.boundaryLayerNote).toContain('Cached weather');
  });

  it('handles partial weather fields and fully null weather fields accurately', async () => {
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify(validAqPayload), { status: 200 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 19800,
          current: {
            time: '2026-11-29T16:45',
            temperature_2m: 21.2,
            relative_humidity_2m: null,
            wind_speed_10m: 2.3,
          },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const partialSnap = await fetchAirQualitySnapshot(delhi);
    expect(partialSnap.weather.availability).toBe('partial');
    expect(partialSnap.weather.provenance).toBe('modeled');
    expect(partialSnap.weather.temperatureC).toBe(21.2);
    expect(partialSnap.weather.humidityPct).toBeNull();
    expect(partialSnap.weather.windSpeedKmh).toBe(2.3);

    resetAirQualityCachesForTests();
    resetProviderOrchestratorForTests();

    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify(validAqPayload), { status: 200 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 19800,
          current: {
            time: '2026-11-29T16:45',
            temperature_2m: null,
            relative_humidity_2m: null,
            wind_speed_10m: null,
          },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const emptySnap = await fetchAirQualitySnapshot(delhi);
    expect(emptySnap.weather.availability).toBe('unavailable');
    expect(emptySnap.weather.provenance).toBe('unavailable');
  });

  it('preserves Weather when CAMS AQ fails (429) and distinguishes Unavailable vs Sample badges', async () => {
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      if (url.includes('api.waqi.info')) {
        return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 19800,
          current: {
            time: '2026-11-29T16:45',
            temperature_2m: 22.6,
            relative_humidity_2m: 45,
            wind_speed_10m: 6.1,
          },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const snap = await fetchAirQualitySnapshot(delhi);
    expect(snap.isPartialLive).toBe(true);
    expect(snap.primaryProvenance).toBe('measured');
    expect(snap.weather.availability).toBe('fresh');
    expect(snap.weather.provenance).toBe('modeled');
    expect(snap.weather.temperatureC).toBe(22.6);

    const sample = buildSampleSnapshot(delhi, 'Offline');
    expect(sample.weather.availability).toBe('sample');
    expect(sample.weather.provenance).toBe('sample');
    expect(sample.weather.temperatureC).not.toBeNull();

    expect(getProvenanceBadge('unavailable').label).toBe('Unavailable');
    expect(getProvenanceBadge('sample').label).toBe('Sample Data');
  });
});
