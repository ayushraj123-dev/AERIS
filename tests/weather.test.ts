import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initDatabase, resetDbForTests } from '../server/db.js';
import {
  buildSampleSnapshot,
  fetchAirQualitySnapshot,
  PRESET_LOCATIONS,
  resetAirQualityCachesForTests,
} from '../server/services/airQualityService.js';
import {
  getProvidersStatus,
  resetProviderOrchestratorForTests,
  writeCompliantCache,
} from '../server/services/providerOrchestrator.js';
import {
  fetchMetNoWeather,
  getMetNoUserAgent,
  METNO_MIN_REFRESH_INTERVAL_MS,
  parseMetNoLocationforecast,
} from '../server/services/metNoService.js';
import { handleWeatherProxyRequest } from '../cloudflare/open-meteo-weather-proxy/src/index.js';
import { getProvenanceBadge } from '../src/lib/utils.js';

const originalFetch = globalThis.fetch;
const originalWaqi = process.env.WAQI_API_TOKEN;
const originalProxyUrl = process.env.OPEN_METEO_WEATHER_PROXY_URL;
const originalProxySecret = process.env.OPEN_METEO_WEATHER_PROXY_SECRET;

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
    process.env.OPEN_METEO_WEATHER_PROXY_URL =
      'https://aeris-weather-proxy.ayushraj20062007.workers.dev/weather';
    process.env.OPEN_METEO_WEATHER_PROXY_SECRET = 'test-proxy-secret';
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (originalWaqi === undefined) delete process.env.WAQI_API_TOKEN;
    else process.env.WAQI_API_TOKEN = originalWaqi;
    if (originalProxyUrl === undefined) delete process.env.OPEN_METEO_WEATHER_PROXY_URL;
    else process.env.OPEN_METEO_WEATHER_PROXY_URL = originalProxyUrl;
    if (originalProxySecret === undefined) delete process.env.OPEN_METEO_WEATHER_PROXY_SECRET;
    else process.env.OPEN_METEO_WEATHER_PROXY_SECRET = originalProxySecret;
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

  it('validates Cloudflare Weather proxy auth, coordinates, caching, 429 forwarding, and timeout', async () => {
    const env = { AERIS_PROXY_SECRET: 'super-secret-proxy-token' };
    const memCache = new Map<string, Response>();
    const mockCache = {
      match: async (req: Request) => memCache.get(req.url)?.clone(),
      put: async (req: Request, res: Response) => {
        memCache.set(req.url, res);
      },
    } as unknown as Cache;

    // Invalid secret -> 401
    const unauth = await handleWeatherProxyRequest(
      new Request('https://proxy.example/weather?latitude=28.61&longitude=77.21', {
        headers: { 'x-aeris-proxy-secret': 'wrong' },
      }),
      env,
      undefined,
      mockCache
    );
    expect(unauth.status).toBe(401);

    // Invalid coordinates -> 400
    const badCoords = await handleWeatherProxyRequest(
      new Request('https://proxy.example/weather?latitude=999&longitude=77.21', {
        headers: { 'x-aeris-proxy-secret': 'super-secret-proxy-token' },
      }),
      env,
      undefined,
      mockCache
    );
    expect(badCoords.status).toBe(400);

    // Valid proxy request -> normalizes to 2dp, caches hit
    let upstreamCalls = 0;
    globalThis.fetch = (async (input: string | URL) => {
      upstreamCalls += 1;
      const url = String(input);
      expect(url).toContain('https://api.open-meteo.com/v1/forecast');
      expect(url).toContain('latitude=28.61');
      expect(url).toContain('longitude=77.21');
      return new Response(
        JSON.stringify({ current: { time: '2026-11-29T16:45', temperature_2m: 21.2 } }),
        { status: 200 }
      );
    }) as typeof fetch;

    const r1 = await handleWeatherProxyRequest(
      new Request('https://proxy.example/weather?latitude=28.6139&longitude=77.2090', {
        headers: { 'x-aeris-proxy-secret': 'super-secret-proxy-token' },
      }),
      env,
      undefined,
      mockCache
    );
    expect(r1.status).toBe(200);
    expect(r1.headers.get('X-AERIS-Cache')).toBe('MISS');

    const r2 = await handleWeatherProxyRequest(
      new Request('https://proxy.example/weather?latitude=28.6141&longitude=77.2110', {
        headers: { 'x-aeris-proxy-secret': 'super-secret-proxy-token' },
      }),
      env,
      undefined,
      mockCache
    );
    expect(r2.status).toBe(200);
    expect(r2.headers.get('X-AERIS-Cache')).toBe('HIT');
    expect(upstreamCalls).toBe(1);

    // Upstream 429 forwarded with Retry-After
    globalThis.fetch = (async () =>
      new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '90' } })) as typeof fetch;
    const r429 = await handleWeatherProxyRequest(
      new Request('https://proxy.example/weather?latitude=12.97&longitude=77.59', {
        headers: { 'x-aeris-proxy-secret': 'super-secret-proxy-token' },
      }),
      env,
      undefined,
      mockCache
    );
    expect(r429.status).toBe(429);
    expect(r429.headers.get('Retry-After')).toBe('90');

    // Upstream timeout -> 504
    globalThis.fetch = (async () => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch;
    const rTimeout = await handleWeatherProxyRequest(
      new Request('https://proxy.example/weather?latitude=26.82&longitude=75.79', {
        headers: { 'x-aeris-proxy-secret': 'super-secret-proxy-token' },
      }),
      env,
      undefined,
      mockCache
    );
    expect(rTimeout.status).toBe(504);
  });

  it('integrates MET Norway fallback with 3h caching, unit conversion, User-Agent validation, and observability', async () => {
    const prevProxyUrl = process.env.OPEN_METEO_WEATHER_PROXY_URL;
    const prevProxySecret = process.env.OPEN_METEO_WEATHER_PROXY_SECRET;
    const prevUa = process.env.METNO_USER_AGENT;

    process.env.OPEN_METEO_WEATHER_PROXY_URL = 'https://weather-proxy.workers.dev';
    process.env.OPEN_METEO_WEATHER_PROXY_SECRET = 'proxy-secret-123';

    try {
      // Rejects generic User-Agent
      process.env.METNO_USER_AGENT = 'Mozilla/5.0';
      expect(() => getMetNoUserAgent()).toThrow(/identifying/);
      delete process.env.METNO_USER_AGENT;
      expect(getMetNoUserAgent()).toContain('AERIS/1.0');

      const parsed = parseMetNoLocationforecast({
        properties: {
          timeseries: [
            {
              time: new Date().toISOString(),
              data: {
                instant: {
                  details: {
                    air_temperature: 22.5,
                    relative_humidity: 48,
                    wind_speed: 2.5,
                    wind_from_direction: 110,
                    air_pressure_at_sea_level: 1012,
                  },
                },
              },
            },
          ],
        },
      });
      expect(parsed.temperatureC).toBe(22.5);
      expect(parsed.windSpeedKmh).toBe(9.0); // 2.5 m/s * 3.6

      // Open-Meteo proxy returns 429 -> AERIS falls back to MET Norway cleanly
      let metNoCalls = 0;
      globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('air-quality-api.open-meteo.com')) {
          return new Response(JSON.stringify(validAqPayload), { status: 200 });
        }
        if (url.includes('api.waqi.info')) {
          return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
        }
        if (url.includes('weather-proxy.workers.dev')) {
          expect((init?.headers as Record<string, string>)['x-aeris-proxy-secret']).toBe('proxy-secret-123');
          return new Response(JSON.stringify({ error: 'rate limited' }), { status: 429 });
        }
        if (url.includes('api.met.no/weatherapi/locationforecast/2.0/compact')) {
          metNoCalls += 1;
          expect(url).toContain('lat=28.6139&lon=77.209');
          return new Response(
            JSON.stringify({
              properties: {
                timeseries: [
                  {
                    time: '2026-11-29T17:00:00Z',
                    data: {
                      instant: {
                        details: {
                          air_temperature: 21.8,
                          relative_humidity: 55,
                          wind_speed: 2.0,
                          wind_from_direction: 90,
                          air_pressure_at_sea_level: 1013,
                        },
                      },
                    },
                  },
                ],
              },
            }),
            {
              status: 200,
              headers: {
                Expires: new Date(Date.now() + METNO_MIN_REFRESH_INTERVAL_MS).toUTCString(),
                'Last-Modified': 'Sun, 29 Nov 2026 16:00:00 GMT',
              },
            }
          );
        }
        return new Response('{}', { status: 404 });
      }) as typeof fetch;

      const snap = await fetchAirQualitySnapshot(delhi);
      expect(snap.weather.providerSource).toBe('met_no_weather');
      expect(snap.weather.provenance).toBe('modeled');
      expect(snap.weather.availability).toBe('fresh');
      expect(snap.weather.temperatureC).toBe(21.8);
      expect(snap.weather.windSpeedKmh).toBe(7.2);
      expect(snap.weather.attribution).toBe('MET Norway Locationforecast 2.0');
      expect(metNoCalls).toBe(1);

      // Second MET Norway call within 3h hits cache (0 additional upstream calls)
      await fetchMetNoWeather(delhi.latitude, delhi.longitude);
      expect(metNoCalls).toBe(1);

      const status = await getProvidersStatus();
      const proxyEntry = status.providers.find((p) => p.provider === 'cloudflare_weather_proxy');
      const metEntry = status.providers.find((p) => p.provider === 'met_no_weather');
      expect(proxyEntry?.configured).toBe(true);
      expect(proxyEntry?.recent429Count).toBe(1);
      expect(metEntry?.availability).toBe('healthy');
      expect(metEntry?.lastObservationTime).toBe('2026-11-29T17:00:00Z');
      expect(JSON.stringify(status)).not.toContain('proxy-secret-123');

      // 2) Missing proxy URL/secret -> never bypasses directly to api.open-meteo.com/v1/forecast
      resetAirQualityCachesForTests();
      resetProviderOrchestratorForTests();
      delete process.env.OPEN_METEO_WEATHER_PROXY_URL;
      delete process.env.OPEN_METEO_WEATHER_PROXY_SECRET;
      const directCalls: string[] = [];
      globalThis.fetch = (async (input: string | URL) => {
        const url = String(input);
        directCalls.push(url);
        if (url.includes('air-quality-api.open-meteo.com')) {
          return new Response(JSON.stringify(validAqPayload), { status: 200 });
        }
        if (url.includes('api.waqi.info')) {
          return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
        }
        return new Response('{}', { status: 503 });
      }) as typeof fetch;

      const unconfiguredSnap = await fetchAirQualitySnapshot(delhi);
      expect(directCalls.some((u) => u.includes('api.open-meteo.com/v1/forecast'))).toBe(false);
      expect(unconfiguredSnap.weather.availability).toBe('unavailable');
      const unconfStatus = await getProvidersStatus();
      const unconfProxy = unconfStatus.providers.find((p) => p.provider === 'cloudflare_weather_proxy');
      expect(unconfProxy?.configured).toBe(false);
      expect(unconfProxy?.availability).toBe('unconfigured');

      // 3) Proxy HTTP 401 unauthorized -> safe fallback without crashing
      resetAirQualityCachesForTests();
      resetProviderOrchestratorForTests();
      process.env.OPEN_METEO_WEATHER_PROXY_URL =
        'https://aeris-weather-proxy.ayushraj20062007.workers.dev/weather';
      process.env.OPEN_METEO_WEATHER_PROXY_SECRET = 'wrong-secret';
      globalThis.fetch = (async (input: string | URL) => {
        const url = String(input);
        if (url.includes('air-quality-api.open-meteo.com')) {
          return new Response(JSON.stringify(validAqPayload), { status: 200 });
        }
        if (url.includes('api.waqi.info')) {
          return new Response(JSON.stringify(validWaqiPayload), { status: 200 });
        }
        if (url.includes('workers.dev')) {
          return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
        }
        return new Response('{}', { status: 503 });
      }) as typeof fetch;

      const unauthSnap = await fetchAirQualitySnapshot(delhi);
      expect(unauthSnap.weather.availability).toBe('unavailable');
      expect(unauthSnap.weather.unavailableReason).toContain('401');
    } finally {
      if (prevProxyUrl === undefined) delete process.env.OPEN_METEO_WEATHER_PROXY_URL;
      else process.env.OPEN_METEO_WEATHER_PROXY_URL = prevProxyUrl;
      if (prevProxySecret === undefined) delete process.env.OPEN_METEO_WEATHER_PROXY_SECRET;
      else process.env.OPEN_METEO_WEATHER_PROXY_SECRET = prevProxySecret;
      if (prevUa === undefined) delete process.env.METNO_USER_AGENT;
      else process.env.METNO_USER_AGENT = prevUa;
    }
  });
});
