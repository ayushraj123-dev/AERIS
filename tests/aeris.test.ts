import { describe, expect, it, vi } from 'vitest';
import {
  buildSampleSnapshot,
  categorizeUsAqi,
  fetchAirQualitySnapshot,
  fetchMapGridByViewport,
  formatOffsetIso,
  haversineKm,
  PRESET_LOCATIONS,
  resetAirQualityCachesForTests,
} from '../server/services/airQualityService';
import {
  buildDeterministicPlanner,
  buildDeterministicRecommendation,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_BASE_URL,
  generateChatReply,
  generateRecommendation,
  getAiProviderStatus,
  getConfiguredAiModels,
  parseLlmJson,
  redactSecrets,
  resetAiServiceState,
  setAiResilienceHooksForTests,
} from '../server/services/aiService';
import { createRateLimiter } from '../server/rateLimit';
import {
  classifyFreshness,
  deduplicateStations,
  fetchGroundStations,
  normalizeOpenAqLocation,
  normalizeWaqiBoundsItem,
  normalizeWaqiFeed,
} from '../server/services/groundStationService';
import {
  validateBoundsQuery,
  validateCoordinates,
  validateStructuredContext,
} from '../server/validation';
import {
  computeAdaptiveGridDimensions,
  hasViewportMateriallyChanged,
  normalizeViewportBounds,
} from '../src/lib/viewport';
import { buildStructuredAIContext, DEFAULT_FAMILY_CONTEXT } from '../src/lib/contextBuilder';
import { calculateTransportEmissionsDiff } from '../src/lib/emissions';
import { getGeolocationErrorMessage, PRESET_CITIES } from '../src/lib/locationService';
import {
  aqiToRgb,
  interpolateAqiIdw,
  interpolateWindIdw,
  windToCartesian,
} from '../src/lib/mapInterpolation';
import { formatTimestamp } from '../src/lib/utils';

describe('AERIS Core Intelligence & Validation', () => {
  it('categorizes US AQI breakpoints accurately', () => {
    expect(categorizeUsAqi(32)).toBe('Good');
    expect(categorizeUsAqi(85)).toBe('Moderate');
    expect(categorizeUsAqi(125)).toBe('Unhealthy for Sensitive Groups');
    expect(categorizeUsAqi(175)).toBe('Unhealthy');
    expect(categorizeUsAqi(245)).toBe('Very Unhealthy');
    expect(categorizeUsAqi(340)).toBe('Hazardous');
  });

  it('builds clearly labeled sample fallback snapshots', () => {
    const sample = buildSampleSnapshot(PRESET_LOCATIONS[0], 'Simulated network outage');
    expect(sample.isFallbackSample).toBe(true);
    expect(sample.primaryProvenance).toBe('sample');
    expect(sample.hourlyTrend.length).toBeGreaterThan(10);
    expect(sample.hourlyTrend.every((p) => p.provenance === 'sample')).toBe(true);
  });

  it('constructs StructuredAIContext with all required fields', () => {
    const sample = buildSampleSnapshot(PRESET_LOCATIONS[0], 'Test');
    const ctx = buildStructuredAIContext(sample, DEFAULT_FAMILY_CONTEXT);

    expect(ctx.location.name).toBe('New Delhi');
    expect(ctx.dataTimestamps.observationTime).toBeTruthy();
    expect(ctx.userSchedule.morningCommuteWindow).toBe(DEFAULT_FAMILY_CONTEXT.schedule.morningCommuteWindow);
    expect(ctx.availableResources.budgetConstraint).toBe(DEFAULT_FAMILY_CONTEXT.budgetConstraint);
  });

  it('computes transparent transport emissions differences without negative savings', () => {
    const diff = calculateTransportEmissionsDiff('car', 'public_transit', 10);
    expect(diff.fromKg).toBeCloseTo(1.71, 2);
    expect(diff.toKg).toBeCloseTo(0.41, 2);
    expect(diff.savedKg).toBeCloseTo(1.3, 2);
    expect(diff.assumptions.length).toBeGreaterThan(2);

    const reverse = calculateTransportEmissionsDiff('cycling', 'car', 10);
    expect(reverse.savedKg).toBe(0);
  });

  it('validates coordinates and structured context payloads', () => {
    expect(validateCoordinates(28.6, 77.2).valid).toBe(true);
    expect(validateCoordinates(99, 77.2).valid).toBe(false);
    expect(validateCoordinates(28.6, 'bad').valid).toBe(false);

    const sample = buildSampleSnapshot(PRESET_LOCATIONS[0], 'Test');
    const ctx = buildStructuredAIContext(sample, DEFAULT_FAMILY_CONTEXT);
    expect(validateStructuredContext({ context: ctx }).valid).toBe(true);
    expect(validateStructuredContext({}).valid).toBe(false);
  });

  it('produces complete grounded AI recommendations and daily plans in fallback mode', () => {
    const sample = buildSampleSnapshot(PRESET_LOCATIONS[0], 'Test');
    const ctx = buildStructuredAIContext(sample, DEFAULT_FAMILY_CONTEXT);

    const rec = buildDeterministicRecommendation(ctx);
    expect(rec.recommendation).toBeTruthy();
    expect(rec.reasoning).toBeTruthy();
    expect(rec.confidenceOrUncertainty).toBeTruthy();
    expect(rec.relevantDataReferences.length).toBeGreaterThan(0);
    expect(rec.alternativeAction).toBeTruthy();
    expect(rec.assumptions.length).toBeGreaterThan(0);

    const plan = buildDeterministicPlanner(ctx);
    expect(plan.blocks).toHaveLength(4);
    expect(plan.summary.title).toBeTruthy();
  });

  it('normalizes Open-Meteo naive timestamps with UTC offsets and formats in location timezone', () => {
    expect(formatOffsetIso('2026-11-27T23:30', 19800)).toBe('2026-11-27T23:30:00+05:30');
    expect(formatOffsetIso('2026-11-27T10:00', -28800)).toBe('2026-11-27T10:00:00-08:00');
    expect(formatOffsetIso('2026-11-27T18:00', 0)).toBe('2026-11-27T18:00:00Z');
    expect(formatOffsetIso('2026-11-27T18:00:00Z', 19800)).toBe('2026-11-27T18:00:00Z');

    const istFormatted = formatTimestamp('2026-11-27T18:00:00Z', 'Asia/Kolkata');
    const laFormatted = formatTimestamp('2026-11-27T18:00:00Z', 'America/Los_Angeles');
    expect(istFormatted).not.toBe(laFormatted);
    expect(formatTimestamp('2026-11-27T18:00:00Z', 'auto')).toBeTruthy();
  });

  it('parses LLM JSON responses even when wrapped in markdown code fences', () => {
    const plain = parseLlmJson<{ ok: boolean }>('{"ok": true}');
    expect(plain.ok).toBe(true);

    const fenced = parseLlmJson<{ title: string }>('```json\n{"title": "Clean Air"}\n```');
    expect(fenced.title).toBe('Clean Air');
  });

  it('enforces AI endpoint rate limits and returns 429 when exceeded', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });
    let nextCount = 0;
    let statusCode = 200;
    const headers: Record<string, string> = {};

    const makeRes = () =>
      ({
        setHeader: (k: string, v: string) => {
          headers[k] = v;
        },
        status: (code: number) => {
          statusCode = code;
          return { json: () => undefined };
        },
      }) as never;

    const req = { ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } } as never;

    limiter(req, makeRes(), () => {
      nextCount += 1;
    });
    limiter(req, makeRes(), () => {
      nextCount += 1;
    });
    limiter(req, makeRes(), () => {
      nextCount += 1;
    });

    expect(nextCount).toBe(2);
    expect(statusCode).toBe(429);
    expect(headers['Retry-After']).toBeTruthy();
  });

  it('maps browser geolocation errors to clear, non-silent user guidance', () => {
    const denied = getGeolocationErrorMessage({ code: 1, message: 'User denied' } as GeolocationPositionError);
    const unavailable = getGeolocationErrorMessage({ code: 2, message: 'Unavailable' } as GeolocationPositionError);
    const timeout = getGeolocationErrorMessage({ code: 3, message: 'Timeout' } as GeolocationPositionError);

    expect(denied.toLowerCase()).toContain('denied');
    expect(unavailable.toLowerCase()).toContain('unavailable');
    expect(timeout.toLowerCase()).toContain('timed out');
    expect(PRESET_CITIES.length).toBeGreaterThanOrEqual(5);
  });

  it('interpolates modeled AQI continuously via IDW and maps color stops', () => {
    const pts = [
      { latitude: 28.0, longitude: 77.0, usAqi: 100 },
      { latitude: 29.0, longitude: 77.0, usAqi: 200 },
      { latitude: 28.0, longitude: 78.0, usAqi: 100 },
      { latitude: 29.0, longitude: 78.0, usAqi: 200 },
    ];
    // Exact point hit returns exact value
    expect(interpolateAqiIdw(28.0, 77.0, pts)).toBe(100);
    // Midpoint between 100 and 200 should be 150
    const mid = interpolateAqiIdw(28.5, 77.5, pts);
    expect(mid).not.toBeNull();
    expect(mid!).toBeCloseTo(150, 1);

    expect(interpolateAqiIdw(28.5, 77.5, [])).toBeNull();
    expect(aqiToRgb(0)).toEqual([52, 211, 153]);
    expect(aqiToRgb(350)).toEqual([239, 68, 68]);
  });

  it('converts meteorological wind direction to flow vectors and interpolates wind fields', () => {
    // Wind FROM North (0 deg) blows South (vx ~ 0, vy < 0)
    const fromNorth = windToCartesian(10, 0);
    expect(Math.abs(fromNorth.vx)).toBeLessThan(0.01);
    expect(fromNorth.vy).toBeCloseTo(-10, 2);

    // Wind FROM West (270 deg) blows East (vx > 0, vy ~ 0)
    const fromWest = windToCartesian(12, 270);
    expect(fromWest.vx).toBeCloseTo(12, 2);
    expect(Math.abs(fromWest.vy)).toBeLessThan(0.01);

    const interp = interpolateWindIdw(28.5, 77.5, [
      { latitude: 28.0, longitude: 77.0, windSpeedKmh: 10, windDirectionDeg: 270 },
      { latitude: 29.0, longitude: 78.0, windSpeedKmh: 20, windDirectionDeg: 270 },
    ]);
    expect(interp).not.toBeNull();
    expect(interp!.vx).toBeGreaterThan(10);
    expect(interp!.speedKmh).toBeCloseTo(15, 0);
    expect(interpolateWindIdw(28.5, 77.5, [])).toBeNull();
  });

  it('normalizes WAQI and OpenAQ station responses, handles missing AQI/pollutants, and classifies freshness', () => {
    const now = Date.UTC(2026, 10, 28, 12, 0, 0);
    expect(classifyFreshness('2026-11-28T11:30:00Z', now)).toBe('live');
    expect(classifyFreshness('2026-11-28T08:00:00Z', now)).toBe('recent');
    expect(classifyFreshness('2026-11-28T02:00:00Z', now)).toBe('stale');
    expect(classifyFreshness(null, now)).toBe('unknown');

    // WAQI bounds item with "-" AQI must yield null, never 0
    const waqiDash = normalizeWaqiBoundsItem({
      lat: 28.61,
      lon: 77.21,
      uid: 101,
      aqi: '-',
      station: { name: 'ITO Delhi', time: '2026-11-28T11:00:00Z' },
    });
    expect(waqiDash).not.toBeNull();
    expect(waqiDash!.aqi).toBeNull();
    expect(waqiDash!.id).toBe('waqi:101');

    // Invalid coordinates must be rejected
    expect(normalizeWaqiBoundsItem({ lat: 999, lon: 77.2, uid: 102, aqi: '150' })).toBeNull();

    // WAQI feed detail preserves sub-index units and omits missing pollutants
    const waqiDetail = normalizeWaqiFeed(
      {
        idx: 101,
        aqi: 215,
        city: { name: 'ITO Delhi', geo: [28.61, 77.21], url: 'https://aqicn.org/city/delhi/ito/' },
        time: { iso: '2026-11-28T11:00:00+05:30' },
        iaqi: { pm25: { v: 215 }, no2: { v: 42 } },
      },
      '101'
    );
    expect(waqiDetail).not.toBeNull();
    expect(waqiDetail!.aqi).toBe(215);
    expect(waqiDetail!.pollutants).toHaveLength(2);
    expect(waqiDetail!.pollutants[0].unit).toBe('US AQI sub-index');

    // OpenAQ v3 keeps aqi = null and preserves raw units
    const openaq = normalizeOpenAqLocation({
      id: 888,
      name: 'Marylebone Road',
      coordinates: { latitude: 51.5225, longitude: -0.1546 },
      datetimeLast: { utc: '2026-11-28T11:00:00Z' },
      provider: { name: 'DEFRA' },
      sensors: [
        { parameter: { name: 'pm25', units: 'µg/m³' }, latest: { value: 18.4 } },
        { parameter: { name: 'no2', units: 'µg/m³' }, latest: { value: null } },
      ],
    });
    expect(openaq).not.toBeNull();
    expect(openaq!.aqi).toBeNull();
    expect(openaq!.pollutants).toHaveLength(1);
    expect(openaq!.pollutants[0].value).toBe(18.4);
    expect(openaq!.pollutants[0].unit).toBe('µg/m³');

    // Deduplication preserves distinct providers
    const deduped = deduplicateStations([waqiDetail!, waqiDetail!, openaq!]);
    expect(deduped).toHaveLength(2);
  });

  it('returns unconfigured status without fabricating stations when API credentials are absent', async () => {
    const prevWaqi = process.env.WAQI_API_TOKEN;
    const prevWaqiLegacy = process.env.WAQI_API_KEY;
    const prevOpenAq = process.env.OPENAQ_API_KEY;
    delete process.env.WAQI_API_TOKEN;
    delete process.env.WAQI_API_KEY;
    delete process.env.OPENAQ_API_KEY;

    try {
      const res = await fetchGroundStations(28.6139, 77.209, 35);
      expect(res.stations).toHaveLength(0);
      expect(res.providers.waqi.configured).toBe(false);
      expect(res.providers.waqi.status).toBe('unconfigured');
      expect(res.providers.openaq.configured).toBe(false);
      expect(res.providers.openaq.status).toBe('unconfigured');
    } finally {
      if (prevWaqi !== undefined) process.env.WAQI_API_TOKEN = prevWaqi;
      if (prevWaqiLegacy !== undefined) process.env.WAQI_API_KEY = prevWaqiLegacy;
      if (prevOpenAq !== undefined) process.env.OPENAQ_API_KEY = prevOpenAq;
    }
  });

  it('normalizes viewport bounds, handles antimeridian crossing, and detects material changes', () => {
    const standard = normalizeViewportBounds(29.0, 28.0, 77.8, 76.6, 10);
    expect(standard.spansAntimeridian).toBe(false);
    expect(standard.centerLat).toBeCloseTo(28.5, 2);
    expect(standard.centerLon).toBeCloseTo(77.2, 2);

    // Antimeridian crossing: west 170 to east -170 (represented as 190 in unwrapped Leaflet)
    const anti = normalizeViewportBounds(20, 10, 190, 170, 5);
    expect(anti.spansAntimeridian).toBe(true);
    expect(anti.west).toBe(170);
    expect(anti.east).toBe(-170);

    // Tiny nudge should not trigger refetch
    const nudged = normalizeViewportBounds(29.01, 28.01, 77.81, 76.61, 10);
    expect(hasViewportMateriallyChanged(standard, nudged)).toBe(false);

    // Zoom change or large pan triggers refetch
    const zoomedOut = normalizeViewportBounds(32.0, 25.0, 81.0, 73.0, 7);
    expect(hasViewportMateriallyChanged(standard, zoomedOut)).toBe(true);

    expect(computeAdaptiveGridDimensions(3)).toEqual({ rows: 4, cols: 4 });
    expect(computeAdaptiveGridDimensions(7)).toEqual({ rows: 5, cols: 5 });
    expect(computeAdaptiveGridDimensions(11)).toEqual({ rows: 6, cols: 6 });

    expect(validateBoundsQuery({ north: 29, south: 28, east: 78, west: 77, zoom: 10 }).valid).toBe(
      true
    );
    expect(validateBoundsQuery({ north: 28, south: 29, east: 78, west: 77 }).valid).toBe(false);
  });

  it('computes accurate great-circle distances with haversineKm', () => {
    expect(haversineKm(28.6139, 77.209, 28.6139, 77.209)).toBeCloseTo(0, 4);
    // ~1 degree latitude is ~111.2 km
    expect(haversineKm(28.0, 77.0, 29.0, 77.0)).toBeGreaterThan(110);
    expect(haversineKm(28.0, 77.0, 29.0, 77.0)).toBeLessThan(112);
    // Sanganer Tehsil to New Delhi is > 200 km
    const sanganerToDelhi = haversineKm(26.819, 75.788, 28.6139, 77.209);
    expect(sanganerToDelhi).toBeGreaterThan(200);
    expect(sanganerToDelhi).toBeLessThan(260);
  });

  it('fuses WAQI measured station only within 50 km and fuses OpenAQ µg/m³ measurements', async () => {
    const prevFetch = globalThis.fetch;
    const prevWaqi = process.env.WAQI_API_TOKEN;
    const prevWaqiLegacy = process.env.WAQI_API_KEY;
    const prevOpenAq = process.env.OPENAQ_API_KEY;
    process.env.WAQI_API_TOKEN = 'test-waqi-token';
    process.env.OPENAQ_API_KEY = 'test-openaq-key';

    const openMeteoAqPayload = {
      timezone: 'Asia/Kolkata',
      utc_offset_seconds: 19800,
      current: {
        time: '2026-11-28T14:00',
        us_aqi: 92,
        european_aqi: 45,
        pm10: 78.0,
        pm2_5: 34.0,
        carbon_monoxide: 520,
        nitrogen_dioxide: 22.0,
        sulphur_dioxide: 9.0,
        ozone: 48.0,
      },
      hourly: {
        time: ['2026-11-28T13:00', '2026-11-28T14:00', '2026-11-28T15:00'],
        us_aqi: [95, 92, 88],
        pm_2_5: [36, 34, 31],
        pm2_5: [36, 34, 31],
        pm10: [80, 78, 74],
      },
    };
    const openMeteoWxPayload = {
      utc_offset_seconds: 19800,
      current: {
        time: '2026-11-28T14:00',
        temperature_2m: 22.5,
        relative_humidity_2m: 48,
        precipitation: 0,
        surface_pressure: 1014,
        wind_speed_10m: 9.5,
        wind_direction_10m: 290,
      },
      hourly: { wind_speed_10m: [8, 9.5, 11] },
    };

    try {
      // 1) Station within 50 km -> measured fusion + OpenAQ pollutant fusion
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('air-quality-api.open-meteo.com')) {
          return new Response(JSON.stringify(openMeteoAqPayload), { status: 200 });
        }
        if (url.includes('workers.dev') || url.includes('api.open-meteo.com')) {
          return new Response(JSON.stringify(openMeteoWxPayload), { status: 200 });
        }
        if (url.includes('api.waqi.info')) {
          return new Response(
            JSON.stringify({
              status: 'ok',
              data: {
                idx: 2553,
                aqi: 184,
                city: {
                  name: 'Mandir Marg, Delhi',
                  geo: [28.6364, 77.201], // ~2.6 km from New Delhi preset
                  url: 'https://aqicn.org/city/delhi/mandir-marg/',
                },
                time: { iso: '2026-11-28T14:00:00+05:30' },
                iaqi: { pm25: { v: 184 }, no2: { v: 36 } },
              },
            }),
            { status: 200 }
          );
        }
        if (url.includes('api.openaq.org')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: 777,
                  name: 'Connaught Place CPCB',
                  coordinates: { latitude: 28.628, longitude: 77.218 }, // ~1.8 km
                  sensors: [
                    { parameter: { name: 'pm25', units: 'µg/m³' }, latest: { value: 94.5 } },
                    { parameter: { name: 'no2', units: 'µg/m³' }, latest: { value: 41.2 } },
                  ],
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as typeof fetch;

      const nearSnap = await fetchAirQualitySnapshot(PRESET_LOCATIONS[0]);
      expect(nearSnap.primaryProvenance).toBe('measured');
      expect(nearSnap.airQuality.usAqi).toBe(184);
      expect(nearSnap.airQuality.category).toBe('Unhealthy');
      expect(nearSnap.source).toContain('WAQI Ground Station (Mandir Marg, Delhi');
      expect(nearSnap.source).toContain('+ Open-Meteo CAMS Forecast');
      expect(nearSnap.measuredStation).toBeDefined();
      expect(nearSnap.measuredStation!.distanceKm).toBeLessThanOrEqual(50);
      expect(nearSnap.measuredStation!.pollutants[0].unit).toBe('US AQI sub-index');
      expect(nearSnap.stationSearchNote).toBeUndefined();
      expect(nearSnap.airQuality.pm25).toEqual({
        value: 94.5,
        unit: 'µg/m³',
        provenance: 'measured',
      });
      expect(nearSnap.airQuality.no2).toEqual({
        value: 41.2,
        unit: 'µg/m³',
        provenance: 'measured',
      });
      expect(nearSnap.airQuality.o3.provenance).toBe('modeled');

      // 2) Station > 50 km away (e.g. Sanganer Tehsil getting a Delhi station ~242 km away)
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('air-quality-api.open-meteo.com')) {
          return new Response(JSON.stringify(openMeteoAqPayload), { status: 200 });
        }
        if (url.includes('workers.dev') || url.includes('api.open-meteo.com')) {
          return new Response(JSON.stringify(openMeteoWxPayload), { status: 200 });
        }
        if (url.includes('api.waqi.info')) {
          return new Response(
            JSON.stringify({
              status: 'ok',
              data: {
                idx: 2553,
                aqi: 260,
                city: { name: 'Delhi Far Station', geo: [28.6139, 77.209] },
                time: { iso: '2026-11-28T14:00:00+05:30' },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }) as typeof fetch;

      const farSnap = await fetchAirQualitySnapshot({
        name: 'Sanganer Tehsil',
        region: 'Rajasthan',
        country: 'India',
        latitude: 26.819,
        longitude: 75.788,
        timezone: 'Asia/Kolkata',
      });
      expect(farSnap.primaryProvenance).toBe('modeled');
      expect(farSnap.airQuality.usAqi).toBe(92);
      expect(farSnap.measuredStation).toBeUndefined();
      expect(farSnap.stationSearchNote).toContain('>50 km');
      expect(farSnap.stationSearchNote).toContain('Open-Meteo CAMS regional model');
    } finally {
      globalThis.fetch = prevFetch;
      if (prevWaqi !== undefined) process.env.WAQI_API_TOKEN = prevWaqi;
      else delete process.env.WAQI_API_TOKEN;
      if (prevWaqiLegacy !== undefined) process.env.WAQI_API_KEY = prevWaqiLegacy;
      else delete process.env.WAQI_API_KEY;
      if (prevOpenAq !== undefined) process.env.OPENAQ_API_KEY = prevOpenAq;
      else delete process.env.OPENAQ_API_KEY;
    }
  });

  it('answers asthma/respiratory and pollutant/budget queries cleanly in deterministic chat fallback', async () => {
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevGroq = process.env.GROQ_API_KEY;
    const prevOpenAi = process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_API_KEY;

    try {
      const sample = buildSampleSnapshot(PRESET_LOCATIONS[0], 'Test');
      const ctx = buildStructuredAIContext(sample, DEFAULT_FAMILY_CONTEXT);

      const asthmaReply = await generateChatReply(
        ctx,
        'I have asthma, how should I protect my lungs today?',
        []
      );
      expect(asthmaReply.structured?.generatedBy).toBe('deterministic_fallback');
      expect(asthmaReply.content).not.toContain('**');
      expect(asthmaReply.content.toLowerCase()).toContain('not medical advice');
      expect(asthmaReply.content.toLowerCase()).toContain('inhaler');
      expect(asthmaReply.content.toLowerCase()).toContain('n95');
      expect(asthmaReply.content.toLowerCase()).toContain('hepa');

      const no2Reply = await generateChatReply(ctx, 'What does NO2 mean for my commute?', []);
      expect(no2Reply.content).not.toContain('**');
      expect(no2Reply.content).toContain('54.2 µg/m³');

      const lowBudgetCtx = buildStructuredAIContext(sample, {
        ...DEFAULT_FAMILY_CONTEXT,
        budgetConstraint: 'low',
      });
      const budgetReply = await generateChatReply(
        lowBudgetCtx,
        'What air purifier option fits a low budget?',
        []
      );
      expect(budgetReply.content).not.toContain('**');
      expect(budgetReply.content.toLowerCase()).toContain('corsi-rosenthal');
    } finally {
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
      if (prevOpenAi !== undefined) process.env.OPENAI_API_KEY = prevOpenAi;
    }
  });
});

describe('AERIS AI Provider Modernization & Resilience', () => {
  function withCleanAiEnv(fn: () => Promise<void> | void) {
    return async () => {
      const savedEnv = {
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        GROQ_API_KEY: process.env.GROQ_API_KEY,
        GEMINI_MODEL: process.env.GEMINI_MODEL,
        GROQ_MODEL: process.env.GROQ_MODEL,
        GROQ_BASE_URL: process.env.GROQ_BASE_URL,
        OPENAI_API_KEY: process.env.OPENAI_API_KEY,
        AI_PRIMARY_PROVIDER: process.env.AI_PRIMARY_PROVIDER,
      };
      const prevFetch = globalThis.fetch;
      resetAiServiceState();
      delete process.env.GEMINI_MODEL;
      delete process.env.GROQ_MODEL;
      delete process.env.GROQ_BASE_URL;
      delete process.env.AI_PRIMARY_PROVIDER;
      try {
        await fn();
      } finally {
        globalThis.fetch = prevFetch;
        resetAiServiceState();
        for (const [k, v] of Object.entries(savedEnv)) {
          if (v !== undefined) process.env[k] = v;
          else delete process.env[k];
        }
      }
    };
  }

  function makeSampleContext(aqiOverride = 135) {
    const sample = buildSampleSnapshot(PRESET_LOCATIONS[0], 'Test');
    sample.airQuality.usAqi = aqiOverride;
    return buildStructuredAIContext(sample, DEFAULT_FAMILY_CONTEXT);
  }

  const validRecJson = JSON.stringify({
    title: 'Limit Peak Outdoor Exposure',
    recommendation: 'Run HEPA filtration indoors and use N95 masks outdoors.',
    reasoning: 'US AQI is elevated for sensitive groups.',
    confidenceOrUncertainty: 'Modeled regional values may vary near traffic.',
    relevantDataReferences: ['US AQI: 135'],
    alternativeAction: 'Move exercise indoors.',
    assumptions: ['Indoor sensor absent'],
  });

  it(
    'defaults to Gemini primary and Groq secondary models and redacts secrets',
    withCleanAiEnv(() => {
      expect(DEFAULT_GEMINI_MODEL).toBe('gemini-4-hydrogen');
      expect(DEFAULT_GROQ_BASE_URL).toBe('https://api.groq.com/openai/v1');
      expect(getConfiguredAiModels()).toEqual({
        gemini: 'gemini-4-hydrogen',
        groq: null,
      });

      process.env.GEMINI_API_KEY = 'secret-gemini-test-key-12345';
      process.env.GROQ_API_KEY = 'gsk_secret_groq_test_key_67890';
      const sanitized = redactSecrets(
        'Failed https://example.com?key=secret-gemini-test-key-12345 with Bearer gsk_secret_groq_test_key_67890'
      );
      expect(sanitized).not.toContain('secret-gemini-test-key-12345');
      expect(sanitized).not.toContain('gsk_secret_groq_test_key_67890');
    })
  );

  it(
    'completes successful Gemini requests using header auth and modern model',
    withCleanAiEnv(async () => {
      process.env.GEMINI_API_KEY = 'gem-test-key-abc123';
      delete process.env.OPENAI_API_KEY;

      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedHeaders = (init?.headers as Record<string, string>) || {};
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: validRecJson }] } }],
          }),
          { status: 200 }
        );
      }) as typeof fetch;

      const out = await generateRecommendation(makeSampleContext());
      expect(out.generatedBy).toBe('llm');
      expect(out.modelName).toBe('gemini-4-hydrogen');
      expect(capturedUrl).toContain('/models/gemini-4-hydrogen:generateContent');
      expect(capturedUrl).not.toContain('gem-test-key-abc123');
      expect(capturedHeaders['x-goog-api-key']).toBe('gem-test-key-abc123');
    })
  );

  it(
    'completes successful Groq requests using configured model and excludes OpenAI',
    withCleanAiEnv(async () => {
      delete process.env.GEMINI_API_KEY;
      process.env.OPENAI_API_KEY = 'unused-openai-key';
      process.env.GROQ_API_KEY = 'groq-test-key-xyz789';
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';

      let capturedUrl = '';
      let capturedBody: Record<string, unknown> = {};
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        capturedBody = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: validRecJson } }],
          }),
          { status: 200 }
        );
      }) as typeof fetch;

      const out = await generateRecommendation(makeSampleContext());
      expect(out.generatedBy).toBe('llm');
      expect(out.providerName).toBe('groq');
      expect(out.modelName).toBe('qwen/qwen3.8-27b');
      expect(capturedUrl).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(capturedUrl).not.toContain('api.openai.com');
      expect(capturedBody.model).toBe('qwen/qwen3.8-27b');
    })
  );

  it(
    'handles Gemini HTTP 429 rate limits by respecting Retry-After and recovering',
    withCleanAiEnv(async () => {
      process.env.GEMINI_API_KEY = 'gem-test-key-rate';
      delete process.env.OPENAI_API_KEY;

      const sleepCalls: number[] = [];
      setAiResilienceHooksForTests({
        sleep: async (ms) => {
          sleepCalls.push(ms);
        },
        random: () => 0.5,
      });

      let calls = 0;
      globalThis.fetch = vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response('Rate limited', {
            status: 429,
            headers: { 'Retry-After': '2' },
          });
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: validRecJson }] } }] }),
          { status: 200 }
        );
      }) as typeof fetch;

      const out = await generateRecommendation(makeSampleContext());
      expect(calls).toBe(2);
      expect(sleepCalls).toHaveLength(1);
      expect(sleepCalls[0]).toBeGreaterThanOrEqual(2000);
      expect(sleepCalls[0]).toBeLessThanOrEqual(2150);
      expect(out.generatedBy).toBe('llm');
      expect(out.modelName).toBe('gemini-4-hydrogen');
    })
  );

  it(
    'handles Groq HTTP 429 rate limits with backoff and jitter then succeeds',
    withCleanAiEnv(async () => {
      delete process.env.GEMINI_API_KEY;
      process.env.GROQ_API_KEY = 'groq-test-key-rate';
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';

      const sleepCalls: number[] = [];
      setAiResilienceHooksForTests({
        sleep: async (ms) => {
          sleepCalls.push(ms);
        },
        random: () => 0.4,
      });

      let calls = 0;
      globalThis.fetch = vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ error: { code: 'rate_limit_exceeded' } }), {
            status: 429,
          });
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: validRecJson } }] }),
          { status: 200 }
        );
      }) as typeof fetch;

      const out = await generateRecommendation(makeSampleContext());
      expect(calls).toBe(2);
      expect(sleepCalls).toHaveLength(1);
      expect(sleepCalls[0]).toBeGreaterThan(0);
      expect(out.generatedBy).toBe('llm');
      expect(out.providerName).toBe('groq');
      expect(out.modelName).toBe('qwen/qwen3.8-27b');
    })
  );

  it(
    'falls back from primary Gemini to Groq once when Gemini exhausts retries or quota',
    withCleanAiEnv(async () => {
      process.env.GEMINI_API_KEY = 'gem-test-key-fallback';
      process.env.GROQ_API_KEY = 'groq-test-key-fallback';
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';

      setAiResilienceHooksForTests({
        sleep: async () => undefined,
        random: () => 0.5,
      });

      const urls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('generativelanguage.googleapis.com')) {
          return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), { status: 503 });
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: validRecJson } }] }),
          { status: 200 }
        );
      }) as typeof fetch;

      const out = await generateRecommendation(makeSampleContext());
      expect(out.generatedBy).toBe('llm');
      expect(out.providerName).toBe('groq');
      expect(out.modelName).toBe('qwen/qwen3.8-27b');
      // 3 Gemini attempts (initial + 2 retries), 1 Groq fallback attempt, 0 OpenAI attempts
      expect(urls.filter((u) => u.includes('googleapis'))).toHaveLength(3);
      expect(urls.filter((u) => u.includes('api.groq.com'))).toHaveLength(1);
      expect(urls.filter((u) => u.includes('api.openai.com'))).toHaveLength(0);
    })
  );

  it(
    'handles retry exhaustion and both providers unavailable cleanly with deterministic fallback',
    withCleanAiEnv(async () => {
      process.env.GEMINI_API_KEY = 'gem-test-key-both-down';
      process.env.GROQ_API_KEY = 'groq-test-key-both-down';
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';

      setAiResilienceHooksForTests({
        sleep: async () => undefined,
        random: () => 0.5,
      });

      const urls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input));
        return new Response('Rate limit exceeded', { status: 429 });
      }) as typeof fetch;

      const out = await generateRecommendation(makeSampleContext(165));
      expect(out.generatedBy).toBe('deterministic_fallback');
      expect(out.recommendation).toBeTruthy();
      expect(urls.filter((u) => u.includes('googleapis'))).toHaveLength(3);
      expect(urls.filter((u) => u.includes('api.groq.com'))).toHaveLength(3);
    })
  );

  it(
    'does not retry permanent 401 auth errors or quota exhaustion and opens cooldown circuit with recovery',
    withCleanAiEnv(async () => {
      process.env.GEMINI_API_KEY = 'gem-secret-auth-err';
      process.env.GROQ_API_KEY = 'groq-secret-quota-err';
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';

      let fakeNow = 1_000_000;
      setAiResilienceHooksForTests({
        now: () => fakeNow,
        sleep: async () => undefined,
      });

      const calls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('googleapis')) {
          if (fakeNow < 1_300_000) {
            return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
              status: 401,
            });
          }
          return new Response(
            JSON.stringify({ candidates: [{ content: { parts: [{ text: validRecJson }] } }] }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            error: {
              type: 'insufficient_quota',
              code: 'credit_balance_exhausted',
            },
          }),
          { status: 429 }
        );
      }) as typeof fetch;

      // Call 1: 401 on Gemini (1 attempt, no retries) -> immediate fallback to Groq 429 quota_exhausted (1 attempt, no retries)
      const first = await generateRecommendation(makeSampleContext(140));
      expect(first.generatedBy).toBe('deterministic_fallback');
      expect(calls).toHaveLength(2);

      // Circuit should now be in cooldown for both providers -> Call 2 skips upstream completely
      const second = await generateRecommendation(makeSampleContext(141));
      expect(second.generatedBy).toBe('deterministic_fallback');
      expect(calls).toHaveLength(2);
      const degradedStatus = getAiProviderStatus();
      expect(degradedStatus.providers.gemini.status).toBe('degraded_cooldown');
      expect(degradedStatus.providers.groq.status).toBe('degraded_cooldown');

      // Advance clock past cooldown -> half-open automatic recovery on Gemini succeeds
      fakeNow += 300_000;
      const recovered = await generateRecommendation(makeSampleContext(142));
      expect(recovered.generatedBy).toBe('llm');
      expect(recovered.modelName).toBe('gemini-4-hydrogen');
      expect(getAiProviderStatus().providers.gemini.status).toBe('healthy');
    })
  );

  it(
    'deduplicates concurrent duplicate requests and invalidates cache when context changes materially',
    withCleanAiEnv(async () => {
      process.env.GEMINI_API_KEY = 'gem-test-dedupe';
      delete process.env.OPENAI_API_KEY;

      let upstreamCalls = 0;
      globalThis.fetch = vi.fn(async () => {
        upstreamCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        answer: 'Keep HEPA active indoors.',
                        title: 'Indoor Clean Air',
                        recommendation: 'Keep HEPA active indoors.',
                        reasoning: 'AQI is elevated.',
                        confidenceOrUncertainty: 'Modeled baseline.',
                        relevantDataReferences: ['US AQI: 135'],
                        alternativeAction: 'Wear N95 outdoors.',
                        assumptions: ['Closed windows'],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }) as typeof fetch;

      const ctx1 = makeSampleContext(135);
      // Concurrent identical recommendation calls -> 1 upstream call
      const [r1, r2] = await Promise.all([
        generateRecommendation(ctx1),
        generateRecommendation(ctx1),
      ]);
      expect(r1.generatedBy).toBe('llm');
      expect(r2.generatedBy).toBe('llm');
      expect(upstreamCalls).toBe(1);

      // Repeated identical recommendation -> cache hit (still 1 upstream call)
      const r3 = await generateRecommendation(ctx1);
      expect(r3.generatedBy).toBe('llm');
      expect(upstreamCalls).toBe(1);

      // Material change in AQI (135 -> 185) -> bypasses cache (2 upstream calls)
      const r4 = await generateRecommendation(makeSampleContext(185));
      expect(r4.generatedBy).toBe('llm');
      expect(upstreamCalls).toBe(2);

      // Concurrent identical chat calls deduplicate, but sequential identical chats are not persistently cached
      const [c1, c2] = await Promise.all([
        generateChatReply(ctx1, 'Should I open windows?', []),
        generateChatReply(ctx1, 'Should I open windows?', []),
      ]);
      expect(c1.structured?.generatedBy).toBe('llm');
      expect(c2.structured?.generatedBy).toBe('llm');
      expect(upstreamCalls).toBe(3);

      const c3 = await generateChatReply(ctx1, 'Should I open windows?', []);
      expect(c3.structured?.generatedBy).toBe('llm');
      expect(upstreamCalls).toBe(4);
    })
  );

  it(
    'preserves AI_PRIMARY_PROVIDER=groq preference and falls back cleanly on timeout',
    withCleanAiEnv(async () => {
      process.env.AI_PRIMARY_PROVIDER = 'groq';
      process.env.GROQ_API_KEY = 'groq-pref-key';
      process.env.GROQ_MODEL = 'qwen/qwen3.8-27b';
      process.env.GEMINI_API_KEY = 'gemini-fallback-key';

      setAiResilienceHooksForTests({
        sleep: async () => undefined,
        random: () => 0.5,
      });

      const urls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('api.groq.com')) {
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: validRecJson }] } }] }),
          { status: 200 }
        );
      }) as typeof fetch;

      const out = await generateRecommendation(makeSampleContext(150));
      expect(out.generatedBy).toBe('llm');
      expect(out.providerName).toBe('gemini');
      expect(out.modelName).toBe('gemini-4-hydrogen');
      expect(urls[0]).toContain('api.groq.com');
      expect(urls.filter((u) => u.includes('api.groq.com'))).toHaveLength(3);
      expect(urls.filter((u) => u.includes('googleapis'))).toHaveLength(1);
    })
  );
});

describe('AERIS Environmental Pipeline Caching, Deduplication & 429 Resilience', () => {
  it('deduplicates concurrent snapshot requests, serves fresh cache, and preserves live WAQI on Open-Meteo 429', async () => {
    resetAirQualityCachesForTests();
    const prevFetch = globalThis.fetch;
    const prevWaqi = process.env.WAQI_API_TOKEN;
    const prevProxyUrl = process.env.OPEN_METEO_WEATHER_PROXY_URL;
    const prevProxySecret = process.env.OPEN_METEO_WEATHER_PROXY_SECRET;
    process.env.WAQI_API_TOKEN = 'test-waqi-token';
    process.env.OPEN_METEO_WEATHER_PROXY_URL =
      'https://aeris-weather-proxy.ayushraj20062007.workers.dev/weather';
    process.env.OPEN_METEO_WEATHER_PROXY_SECRET = 'test-proxy-secret';

    let aqCalls = 0;
    let simulateAq429 = false;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('air-quality-api.open-meteo.com')) {
        aqCalls += 1;
        if (simulateAq429) {
          return new Response('Rate limited', { status: 429, headers: { 'Retry-After': '60' } });
        }
        return new Response(
          JSON.stringify({
            timezone: 'Asia/Kolkata',
            utc_offset_seconds: 19800,
            current: { time: '2026-11-29T04:00', us_aqi: 155, european_aqi: 74, pm2_5: 68.1, pm10: 112 },
            hourly: { time: ['2026-11-29T04:00'], us_aqi: [155], pm2_5: [68.1], pm10: [112] },
          }),
          { status: 200 }
        );
      }
      if (url.includes('workers.dev') || url.includes('api.open-meteo.com')) {
        return new Response(
          JSON.stringify({
            utc_offset_seconds: 19800,
            current: { time: '2026-11-29T04:00', temperature_2m: 15.2, relative_humidity_2m: 64, wind_speed_10m: 7.5 },
            hourly: { wind_speed_10m: [7.5] },
          }),
          { status: 200 }
        );
      }
      if (url.includes('api.waqi.info')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              idx: 2554,
              aqi: 172,
              city: { name: 'Mandir Marg, Delhi', geo: [28.636, 77.201] },
              time: { iso: '2026-11-29T04:00:00+05:30' },
            },
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      // 1) Concurrent identical calls deduplicate into 1 upstream AQ fetch
      const [s1, s2] = await Promise.all([
        fetchAirQualitySnapshot(PRESET_LOCATIONS[0]),
        fetchAirQualitySnapshot(PRESET_LOCATIONS[0]),
      ]);
      expect(aqCalls).toBe(1);
      expect(s1.primaryProvenance).toBe('measured');
      expect(s2.airQuality.usAqi).toBe(172);

      // 2) Sequential call within 10-min fresh TTL hits cache (still 1 upstream call)
      const s3 = await fetchAirQualitySnapshot(PRESET_LOCATIONS[0]);
      expect(aqCalls).toBe(1);
      expect(s3.airQuality.usAqi).toBe(172);

      // 3) Uncached location when Open-Meteo AQ returns 429 -> preserves live WAQI ground station & Weather!
      simulateAq429 = true;
      const nearbyDelhi = {
        ...PRESET_LOCATIONS[0],
        latitude: 28.64,
        longitude: 77.21,
      };
      const partial = await fetchAirQualitySnapshot(nearbyDelhi);
      expect(partial.isFallbackSample).toBe(false);
      expect(partial.primaryProvenance).toBe('measured');
      expect(partial.airQuality.usAqi).toBe(172);
      expect(partial.fallbackReason).toContain('HTTP 429');
      expect(partial.weather.temperatureC).toBe(15.2);

      // 4) Map grid under Open-Meteo AQ 429 preserves live Weather wind vectors without falling back to sample
      const grid = await fetchMapGridByViewport({
        north: 28.8,
        south: 28.4,
        east: 77.4,
        west: 77.0,
        zoom: 10,
      });
      expect(grid.isFallback).toBe(false);
      expect(grid.provenance).toBe('modeled');
      expect(grid.points[0].windSpeedKmh).toBe(7.5);
      expect(grid.points[0].usAqi).toBeNull();
    } finally {
      globalThis.fetch = prevFetch;
      resetAirQualityCachesForTests();
      if (prevWaqi !== undefined) process.env.WAQI_API_TOKEN = prevWaqi;
      else delete process.env.WAQI_API_TOKEN;
      if (prevProxyUrl !== undefined) process.env.OPEN_METEO_WEATHER_PROXY_URL = prevProxyUrl;
      else delete process.env.OPEN_METEO_WEATHER_PROXY_URL;
      if (prevProxySecret !== undefined)
        process.env.OPEN_METEO_WEATHER_PROXY_SECRET = prevProxySecret;
      else delete process.env.OPEN_METEO_WEATHER_PROXY_SECRET;
    }
  });
});
