import type {
  AirQualityMetrics,
  AirQualitySnapshot,
  AqiCategory,
  DataProvenance,
  HourlyTrendPoint,
  LocationInfo,
  MapGridPoint,
  MapGridResponse,
  MeasuredStationSummary,
} from '../../shared/types.js';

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

export async function searchLocations(query: string): Promise<{
  results: LocationInfo[];
  isFallback: boolean;
}> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: PRESET_LOCATIONS, isFallback: false };
  }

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

    if (mapped.length === 0) {
      const localMatches = PRESET_LOCATIONS.filter(
        (loc) =>
          loc.name.toLowerCase().includes(trimmed.toLowerCase()) ||
          loc.country.toLowerCase().includes(trimmed.toLowerCase())
      );
      return { results: localMatches, isFallback: false };
    }

    return { results: mapped, isFallback: false };
  } catch {
    const localMatches = PRESET_LOCATIONS.filter(
      (loc) =>
        loc.name.toLowerCase().includes(trimmed.toLowerCase()) ||
        loc.country.toLowerCase().includes(trimmed.toLowerCase())
    );
    return {
      results: localMatches.length > 0 ? localMatches : PRESET_LOCATIONS,
      isFallback: true,
    };
  }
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
      boundaryLayerNote: buildBoundaryLayerNote(5.2, 74),
      provenance: 'sample',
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

export async function fetchAirQualitySnapshot(location: LocationInfo): Promise<AirQualitySnapshot> {
  const fetchedAt = new Date().toISOString();
  const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${location.latitude}&longitude=${location.longitude}&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&hourly=pm10,pm2_5,us_aqi&past_hours=12&forecast_hours=24&timezone=auto`;
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}&current=temperature_2m,relative_humidity_2m,precipitation,surface_pressure,wind_speed_10m,wind_direction_10m&hourly=wind_speed_10m&past_hours=12&forecast_hours=24&timezone=auto`;

  const waqiToken = (process.env.WAQI_API_TOKEN || process.env.WAQI_API_KEY || '').trim();
  const openaqKey = (process.env.OPENAQ_API_KEY || '').trim();

  try {
    const [aqRes, wxRes, waqiRes, openaqRes] = await Promise.all([
      fetchWithTimeout(aqUrl, 6500),
      fetchWithTimeout(weatherUrl, 6500),
      waqiToken
        ? fetchWithTimeout(
            `https://api.waqi.info/feed/geo:${location.latitude};${location.longitude}/?token=${encodeURIComponent(
              waqiToken
            )}`,
            6000
          ).catch(() => null)
        : Promise.resolve(null),
      openaqKey
        ? fetchWithTimeout(
            `https://api.openaq.org/v3/locations?coordinates=${location.latitude},${location.longitude}&radius=25000&limit=5`,
            6000,
            { 'X-API-Key': openaqKey }
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!aqRes.ok) {
      throw new Error(`Open-Meteo Air Quality returned HTTP ${aqRes.status}`);
    }

    const aqData = (await aqRes.json()) as {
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
    };

    let wxCurrent: {
      time?: string;
      temperature_2m?: number | null;
      relative_humidity_2m?: number | null;
      precipitation?: number | null;
      surface_pressure?: number | null;
      wind_speed_10m?: number | null;
      wind_direction_10m?: number | null;
    } = {};
    let wxHourlyWind: Array<number | null> = [];
    let wxUtcOffset: number | undefined;

    if (wxRes.ok) {
      const wxData = (await wxRes.json()) as {
        utc_offset_seconds?: number;
        current?: typeof wxCurrent;
        hourly?: { wind_speed_10m?: Array<number | null> };
      };
      wxCurrent = wxData.current ?? {};
      wxHourlyWind = wxData.hourly?.wind_speed_10m ?? [];
      wxUtcOffset = wxData.utc_offset_seconds;
    }

    const current = aqData.current;
    let usAqi = current?.us_aqi ?? null;
    const utcOffset = aqData.utc_offset_seconds;
    const currentTimeStr = current?.time
      ? formatOffsetIso(current.time, utcOffset)
      : fetchedAt;
    const currentEpoch = Date.parse(currentTimeStr);

    const hourlyTimes = aqData.hourly?.time ?? [];
    const hourlyTrend: HourlyTrendPoint[] = hourlyTimes.map((rawTimeStr, idx) => {
      const timeStr = formatOffsetIso(rawTimeStr, utcOffset);
      const pointEpoch = Date.parse(timeStr);
      const isForecast =
        !Number.isNaN(currentEpoch) && !Number.isNaN(pointEpoch) && pointEpoch > currentEpoch;
      return {
        time: timeStr,
        label: rawTimeStr.slice(11, 16),
        usAqi: aqData.hourly?.us_aqi?.[idx] ?? null,
        pm25: aqData.hourly?.pm2_5?.[idx] ?? null,
        pm10: aqData.hourly?.pm10?.[idx] ?? null,
        windSpeedKmh: wxHourlyWind[idx] ?? null,
        provenance: isForecast ? 'forecast' : 'modeled',
      };
    });

    const windKmh = wxCurrent.wind_speed_10m ?? null;
    const humidityPct = wxCurrent.relative_humidity_2m ?? null;

    let timestamp = currentTimeStr;
    let source = 'Open-Meteo CAMS Atmospheric Model & Weather API';
    let sourceUrl = 'https://open-meteo.com/en/docs/air-quality-api';
    let primaryProvenance: DataProvenance = 'modeled';
    let measuredStation: MeasuredStationSummary | undefined;
    let stationSearchNote: string | undefined;

    if (waqiRes && waqiRes.ok) {
      try {
        const waqiJson = (await waqiRes.json()) as unknown;
        const waqiFusion = parseWaqiStationFusion(waqiJson, location);
        if (waqiFusion.measuredStation && waqiFusion.usAqi !== undefined) {
          usAqi = waqiFusion.usAqi;
          primaryProvenance = 'measured';
          timestamp = waqiFusion.timestamp || currentTimeStr;
          source = waqiFusion.source ?? source;
          if (waqiFusion.sourceUrl) sourceUrl = waqiFusion.sourceUrl;
          measuredStation = waqiFusion.measuredStation;
        } else if (waqiFusion.stationSearchNote) {
          stationSearchNote = waqiFusion.stationSearchNote;
        }
      } catch {
        // Non-fatal: continue with Open-Meteo model
      }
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

    if (openaqRes && openaqRes.ok) {
      try {
        const openaqJson = (await openaqRes.json()) as unknown;
        const openaqFusion = fuseOpenAqMeasurements(openaqJson, location, airQuality);
        if (openaqFusion.fusedCount > 0 && !measuredStation && openaqFusion.nearestStationName) {
          source = `Open-Meteo CAMS Atmospheric Model + OpenAQ (${openaqFusion.nearestStationName}, ${(
            openaqFusion.nearestDistanceKm ?? 0
          ).toFixed(1)} km)`;
        }
      } catch {
        // Non-fatal: continue with Open-Meteo / WAQI values
      }
    }

    return {
      location: {
        ...location,
        timezone: aqData.timezone ?? location.timezone,
      },
      timestamp,
      fetchedAt,
      source,
      sourceUrl,
      primaryProvenance,
      isFallbackSample: false,
      ...(measuredStation ? { measuredStation } : {}),
      ...(stationSearchNote ? { stationSearchNote } : {}),
      airQuality,
      weather: {
        temperatureC: wxCurrent.temperature_2m ?? null,
        humidityPct,
        windSpeedKmh: windKmh,
        windDirectionDeg: wxCurrent.wind_direction_10m ?? null,
        precipitationMm: wxCurrent.precipitation ?? null,
        surfacePressureHpa: wxCurrent.surface_pressure ?? null,
        weatherTimestamp: wxCurrent.time
          ? formatOffsetIso(wxCurrent.time, wxUtcOffset ?? utcOffset)
          : undefined,
        boundaryLayerNote: buildBoundaryLayerNote(windKmh, humidityPct),
        provenance: wxRes.ok ? 'modeled' : 'sample',
      },
      hourlyTrend,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'External air-quality API unavailable';
    return buildSampleSnapshot(location, message);
  }
}

export async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number
): Promise<{ location: LocationInfo; reverseGeocoded: boolean }> {
  const fallbackName = `Location (${latitude.toFixed(3)}, ${longitude.toFixed(3)})`;
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      latitude
    )}&lon=${encodeURIComponent(longitude)}&zoom=10&addressdetails=1`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'AERIS-Urban-Air-Assistant/1.0',
        Accept: 'application/json',
      },
    }).finally(() => clearTimeout(timer));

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
    if (!city && !addr.country) {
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
    }

    return {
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
  }
}

const mapGridCache = new Map<
  string,
  { expiresAt: number; data: MapGridResponse }
>();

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
  const rows = zoom <= 4 ? 4 : zoom <= 8 ? 5 : 6;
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
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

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
      fetchWithTimeout(aqUrl, 8000),
      fetchWithTimeout(wxUrl, 8000),
    ]);

    if (!aqRes.ok) throw new Error(`Grid AQ HTTP ${aqRes.status}`);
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

    let wxArr: Array<{
      current?: {
        wind_speed_10m?: number | null;
        wind_direction_10m?: number | null;
        precipitation?: number | null;
      };
    }> = [];
    if (wxRes.ok) {
      const wxJson = (await wxRes.json()) as typeof wxArr | (typeof wxArr)[number];
      wxArr = Array.isArray(wxJson) ? wxJson : [wxJson];
    }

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
    mapGridCache.set(cacheKey, {
      expiresAt: Date.now() + 5 * 60_000,
      data: response,
    });

    return response;
  } catch {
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
  }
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
