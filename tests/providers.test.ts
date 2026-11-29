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
  getProvidersStatus,
  parseRetryAfterMs,
  readCompliantCache,
  resetProviderOrchestratorForTests,
  writeCompliantCache,
} from '../server/services/providerOrchestrator.js';
import {
  compactContextForLlm,
  generateChatReply,
  generateRecommendation,
  getAiProviderStatus,
  resetAiServiceState,
  streamChatReply,
  type StreamChatEvent,
} from '../server/services/aiService.js';
import { fetchRainViewerMetadata } from '../server/services/radarService.js';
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
    process.env.OPEN_METEO_WEATHER_PROXY_URL =
      'https://aeris-weather-proxy.ayushraj20062007.workers.dev/weather';
    process.env.OPEN_METEO_WEATHER_PROXY_SECRET = 'test-proxy-secret';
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

  it('distinguishes untested vs healthy providers and tracks RainViewer metadata', async () => {
    const initial = await getProvidersStatus();
    const rvBefore = initial.providers.find((p) => p.provider === 'rainviewer');
    expect(rvBefore?.availability).toBe('untested');

    globalThis.fetch = (async (input: string | URL) => {
      if (String(input).includes('rainviewer.com')) {
        return new Response(
          JSON.stringify({
            host: 'https://tilecache.rainviewer.com',
            radar: { past: [{ time: 1795925400, path: '/v2/radar/1795925400' }] },
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const meta = await fetchRainViewerMetadata();
    expect(meta.available).toBe(true);
    const after = await getProvidersStatus();
    const rvAfter = after.providers.find((p) => p.provider === 'rainviewer');
    expect(rvAfter?.availability).toBe('healthy');
    expect(rvAfter?.lastObservationTime).toBe(meta.radarTime);
  });

  it('distinguishes Gemini quota_exhausted, avoids retrying it, and separates AI vs environmental health in /api/health', async () => {
    resetAiServiceState();
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevGroq = process.env.GROQ_API_KEY;
    const prevOpenAi = process.env.OPENAI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-gemini-quota-key';
    process.env.GROQ_API_KEY = '';
    process.env.OPENAI_API_KEY = '';

    let geminiCalls = 0;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
      if (url.includes('generativelanguage.googleapis.com')) {
        geminiCalls += 1;
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              status: 'RESOURCE_EXHAUSTED',
              message: 'You exceeded your current quota, please check your plan and billing details.',
            },
          }),
          { status: 429 }
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const ctx = {
      location: PRESET_LOCATIONS[0],
      environmentalData: {
        usAqi: 180,
        category: 'Unhealthy' as const,
        pm25: 110,
        pm10: 140,
        no2: 35,
        o3: 40,
        temperatureC: 16,
        humidityPct: 75,
        windSpeedKmh: 5,
        primaryProvenance: 'measured' as const,
        source: 'WAQI',
        next12hPeakAqi: 190,
        next12hLowestAqi: 150,
      },
      dataTimestamps: {
        observationTime: '2026-11-29T04:00:00+05:30',
        fetchedAt: '2026-11-29T04:05:00Z',
      },
      userSchedule: {
        morningCommuteWindow: '08:00-09:00',
        schoolOrCareWindow: '08:30-14:30',
        outdoorExerciseWindow: '06:30-07:30',
        eveningReturnWindow: '17:30-19:00',
      },
      userPreferences: {
        commuteMode: 'public_transit' as const,
        commuteDistanceKm: 10,
        activityPreferences: ['walking'],
        sensitivities: ['none' as const],
        notes: '',
      },
      availableResources: {
        budgetConstraint: 'low' as const,
        equipment: {
          hepaPurifiers: 0,
          hasMerv13Hvac: false,
          hasCorsiRosenthalBox: false,
          hasIndoorPmMonitor: false,
          hasWindowSeals: false,
          hasKitchenExhaust: false,
        },
      },
    };

    try {
      const rec = await generateRecommendation(ctx);
      expect(geminiCalls).toBe(1); // Must not retry permanent quota_exhausted
      expect(rec.generatedBy).toBe('deterministic_fallback');
      expect(rec.aiAvailabilityNote).toContain('quota');

      const aiStatus = getAiProviderStatus();
      expect(aiStatus.providers.gemini.status).toBe('degraded_cooldown');
      expect(aiStatus.providers.gemini.lastErrorKind).toBe('quota_exhausted');
      expect(aiStatus.effectiveMode).toBe('deterministic_fallback');
      expect(aiStatus.overallStatus).toBe('degraded');

      await withServer(async (baseUrl) => {
        const healthRes = await fetch(`${baseUrl}/api/health`);
        expect(healthRes.status).toBe(200);
        const healthText = await healthRes.text();
        expect(healthText).not.toContain('test-gemini-quota-key');
        const health = JSON.parse(healthText) as {
          status: string;
          productStatus: string;
          aiStatus: string;
          aiMode: string;
        };
        expect(health.productStatus).toBe('degraded');
        expect(health.status).toBe('degraded');
        expect(health.aiStatus).toBe('degraded');
        expect(health.aiMode).toBe('deterministic_fallback');
      });
    } finally {
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
      if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroq;
      if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenAi;
      resetAiServiceState();
    }
  });

  it('fails over from Gemini daily quota exhaustion to Groq and excludes sensitive context from unpaid Gemini', async () => {
    resetAiServiceState();
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevGroqKey = process.env.GROQ_API_KEY;
    const prevGroqModel = process.env.GROQ_MODEL;
    process.env.GEMINI_API_KEY = 'gem-quota-key';
    process.env.GROQ_API_KEY = 'groq-backup-key';
    process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';

    const ctx = {
      location: PRESET_LOCATIONS[0],
      environmentalData: {
        usAqi: 175,
        category: 'Unhealthy' as const,
        pm25: 105,
        pm10: 130,
        no2: 30,
        o3: 35,
        temperatureC: 16,
        humidityPct: 70,
        windSpeedKmh: 5,
        primaryProvenance: 'measured' as const,
        source: 'WAQI',
        next12hPeakAqi: 185,
        next12hLowestAqi: 140,
      },
      dataTimestamps: {
        observationTime: '2026-11-29T04:00:00+05:30',
        fetchedAt: '2026-11-29T04:05:00Z',
      },
      userSchedule: {
        morningCommuteWindow: '08:00-09:00',
        schoolOrCareWindow: '08:30-14:30',
        outdoorExerciseWindow: '06:30-07:30',
        eveningReturnWindow: '17:30-19:00',
      },
      userPreferences: {
        commuteMode: 'public_transit' as const,
        commuteDistanceKm: 10,
        activityPreferences: ['walking'],
        sensitivities: ['none' as const],
        notes: 'PRIVATE_FAMILY_NOTE_DO_NOT_SEND_JOHN_DOE',
      },
      availableResources: {
        budgetConstraint: 'low' as const,
        equipment: {
          hepaPurifiers: 1,
          hasMerv13Hvac: false,
          hasCorsiRosenthalBox: false,
          hasIndoorPmMonitor: false,
          hasWindowSeals: false,
          hasKitchenExhaust: false,
        },
      },
    };

    // 1) Privacy check: compactContextForLlm strips notes and exact lat/lon
    const compacted = compactContextForLlm(ctx);
    expect(JSON.stringify(compacted)).not.toContain('PRIVATE_FAMILY_NOTE_DO_NOT_SEND_JOHN_DOE');
    expect((compacted.location as Record<string, unknown>).latitude).toBeUndefined();

    const calledUrls: string[] = [];
    const sentBodies: string[] = [];
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calledUrls.push(url);
      sentBodies.push(String(init?.body || ''));
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              status: 'RESOURCE_EXHAUSTED',
              message: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier limit: 20 exceeded',
            },
          }),
          { status: 429 }
        );
      }
      if (url.includes('api.groq.com')) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    answer: 'Use HEPA indoors.',
                    title: 'Groq Failover Guidance',
                    recommendation: 'Use HEPA indoors.',
                    reasoning: 'AQI 175 is unhealthy.',
                    confidenceOrUncertainty: 'Measured station baseline.',
                    relevantDataReferences: ['US AQI: 175'],
                    alternativeAction: 'Wear N95 outdoors.',
                    assumptions: ['Indoor filtration active'],
                  }),
                },
              },
            ],
          }),
          {
            status: 200,
            headers: {
              'x-ratelimit-remaining-requests': '25',
              'x-ratelimit-limit-requests': '30',
            },
          }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      const rec = await generateRecommendation(ctx);
      expect(rec.generatedBy).toBe('llm');
      expect(rec.providerName).toBe('groq');
      expect(rec.modelName).toBe('qwen/qwen3.8-27b');
      expect(calledUrls.filter((u) => u.includes('googleapis'))).toHaveLength(1);
      expect(calledUrls.filter((u) => u.includes('api.groq.com'))).toHaveLength(1);
      expect(calledUrls.some((u) => u.includes('api.openai.com'))).toBe(false);
      expect(sentBodies.join('\n')).not.toContain('PRIVATE_FAMILY_NOTE_DO_NOT_SEND_JOHN_DOE');

      // 2) Sensitive PII in chat skips unpaid Gemini and routes to Groq with email scrubbed
      const chat = await generateChatReply(ctx, 'My email is alice@example.com, is AQI safe?', []);
      expect(chat.structured?.generatedBy).toBe('llm');
      expect(chat.structured?.providerName).toBe('groq');
      expect(sentBodies[sentBodies.length - 1]).not.toContain('alice@example.com');
    } finally {
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
      if (prevGroqKey === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroqKey;
      if (prevGroqModel === undefined) delete process.env.GROQ_MODEL;
      else process.env.GROQ_MODEL = prevGroqModel;
      resetAiServiceState();
    }
  });

  it('handles disabled providers, invalid model IDs, malformed responses, and safe streaming failover', async () => {
    resetAiServiceState();
    const prevGemEnabled = process.env.GEMINI_ENABLED;
    const prevGroqEnabled = process.env.GROQ_ENABLED;
    const prevGemKey = process.env.GEMINI_API_KEY;
    const prevGroqKey = process.env.GROQ_API_KEY;
    const prevGroqModel = process.env.GROQ_MODEL;

    const sampleCtx = {
      location: PRESET_LOCATIONS[0],
      environmentalData: {
        usAqi: 120,
        category: 'Unhealthy for Sensitive Groups' as const,
        pm25: 55,
        pm10: 80,
        no2: 20,
        o3: 30,
        temperatureC: 20,
        humidityPct: 60,
        windSpeedKmh: 8,
        primaryProvenance: 'measured' as const,
        source: 'WAQI',
        next12hPeakAqi: 130,
        next12hLowestAqi: 95,
      },
      dataTimestamps: { observationTime: '2026-11-29T04:00:00+05:30', fetchedAt: '2026-11-29T04:05:00Z' },
      userSchedule: {
        morningCommuteWindow: '08:00-09:00',
        schoolOrCareWindow: '08:30-14:30',
        outdoorExerciseWindow: '06:30-07:30',
        eveningReturnWindow: '17:30-19:00',
      },
      userPreferences: {
        commuteMode: 'walking' as const,
        commuteDistanceKm: 2,
        activityPreferences: ['walking'],
        sensitivities: ['none' as const],
        notes: '',
      },
      availableResources: {
        budgetConstraint: 'low' as const,
        equipment: {
          hepaPurifiers: 0,
          hasMerv13Hvac: false,
          hasCorsiRosenthalBox: false,
          hasIndoorPmMonitor: false,
          hasWindowSeals: false,
          hasKitchenExhaust: false,
        },
      },
    };

    try {
      // 1) Both disabled -> 0 fetch calls, deterministic fallback
      process.env.GEMINI_API_KEY = 'g-key';
      process.env.GROQ_API_KEY = 'q-key';
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';
      process.env.GEMINI_ENABLED = 'false';
      process.env.GROQ_ENABLED = 'false';
      let calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        return new Response('{}', { status: 200 });
      }) as typeof fetch;

      const disabledOut = await generateRecommendation(sampleCtx);
      expect(calls).toBe(0);
      expect(disabledOut.generatedBy).toBe('deterministic_fallback');
      expect(getAiProviderStatus().providers.gemini.status).toBe('ineligible');

      // 1b) Retired August 2026 Groq model -> marked ineligible, 0 upstream Groq calls
      process.env.GROQ_ENABLED = 'true';
      process.env.GROQ_MODEL = 'llama-3.3-70b-versatile';
      const retiredStatus = getAiProviderStatus();
      expect(retiredStatus.providers.groq.eligible).toBe(false);
      expect(retiredStatus.providers.groq.status).toBe('ineligible');
      expect(retiredStatus.providers.groq.eligibilityReason).toContain('retired');
      await generateRecommendation({
        ...sampleCtx,
        environmentalData: { ...sampleCtx.environmentalData, usAqi: 122 },
      });
      expect(calls).toBe(0);
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';

      // 2) Invalid model on Gemini (404) + malformed JSON on Groq -> deterministic fallback without crashing
      process.env.GEMINI_ENABLED = 'true';
      process.env.GROQ_ENABLED = 'true';
      resetAiServiceState();
      globalThis.fetch = (async (input: string | URL) => {
        const url = String(input);
        if (url.includes('googleapis')) {
          return new Response(JSON.stringify({ error: { message: 'model_not_found' } }), { status: 404 });
        }
        return new Response('NOT_JSON{{{', { status: 200 });
      }) as typeof fetch;

      const malformedOut = await generateRecommendation({
        ...sampleCtx,
        environmentalData: { ...sampleCtx.environmentalData, usAqi: 121 },
      });
      expect(malformedOut.generatedBy).toBe('deterministic_fallback');
      expect(getAiProviderStatus().providers.gemini.lastErrorKind).toBe('invalid_model');

      // 3) Streaming pre-first-token failover: Gemini 503 -> Groq streams cleanly
      resetAiServiceState();
      globalThis.fetch = (async (input: string | URL) => {
        const url = String(input);
        if (url.includes('googleapis')) {
          return new Response('Service Unavailable', { status: 503 });
        }
        const sse =
          'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n' +
          'data: {"choices":[{"delta":{"content":"world"}}]}\n\n' +
          'data: [DONE]\n\n';
        return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }) as typeof fetch;

      const events: StreamChatEvent[] = [];
      await streamChatReply(sampleCtx, 'Air quality?', (e) => events.push(e));
      expect(events.some((e) => e.type === 'token' && e.provider === 'groq')).toBe(true);
      expect(events.some((e) => e.type === 'done' && e.provider === 'groq')).toBe(true);
      expect(events.some((e) => e.type === 'token' && e.provider === 'gemini')).toBe(false);
    } finally {
      if (prevGemEnabled === undefined) delete process.env.GEMINI_ENABLED;
      else process.env.GEMINI_ENABLED = prevGemEnabled;
      if (prevGroqEnabled === undefined) delete process.env.GROQ_ENABLED;
      else process.env.GROQ_ENABLED = prevGroqEnabled;
      if (prevGemKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemKey;
      if (prevGroqKey === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroqKey;
      if (prevGroqModel === undefined) delete process.env.GROQ_MODEL;
      else process.env.GROQ_MODEL = prevGroqModel;
      resetAiServiceState();
    }
  });
});
