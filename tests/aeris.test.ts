import { describe, expect, it } from 'vitest';
import {
  buildSampleSnapshot,
  categorizeUsAqi,
  formatOffsetIso,
  PRESET_LOCATIONS,
} from '../server/services/airQualityService';
import {
  buildDeterministicPlanner,
  buildDeterministicRecommendation,
  parseLlmJson,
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
});
