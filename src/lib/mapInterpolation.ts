import type { MapGridPoint } from '../../shared/types';

interface ColorStop {
  aqi: number;
  rgb: [number, number, number];
}

const AQI_COLOR_STOPS: ColorStop[] = [
  { aqi: 0, rgb: [52, 211, 153] },     // Emerald (Good)
  { aqi: 50, rgb: [45, 212, 191] },    // Teal (Good/Moderate boundary)
  { aqi: 100, rgb: [251, 191, 36] },   // Amber (Moderate/USG)
  { aqi: 150, rgb: [251, 146, 60] },   // Orange (Unhealthy)
  { aqi: 200, rgb: [251, 113, 133] },  // Rose (Very Unhealthy)
  { aqi: 300, rgb: [239, 68, 68] },    // Red (Hazardous)
];

export function aqiToRgb(aqi: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(350, aqi));
  for (let i = 0; i < AQI_COLOR_STOPS.length - 1; i++) {
    const low = AQI_COLOR_STOPS[i];
    const high = AQI_COLOR_STOPS[i + 1];
    if (clamped >= low.aqi && clamped <= high.aqi) {
      const t = (clamped - low.aqi) / (high.aqi - low.aqi);
      return [
        Math.round(low.rgb[0] + (high.rgb[0] - low.rgb[0]) * t),
        Math.round(low.rgb[1] + (high.rgb[1] - low.rgb[1]) * t),
        Math.round(low.rgb[2] + (high.rgb[2] - low.rgb[2]) * t),
      ];
    }
  }
  return AQI_COLOR_STOPS[AQI_COLOR_STOPS.length - 1].rgb;
}

/**
 * Inverse Distance Weighting (IDW, p = 2) interpolation over genuine modeled grid points.
 * Accounts for cos(latitude) longitudinal scaling.
 */
export function interpolateAqiIdw(
  lat: number,
  lon: number,
  validPoints: Array<{ latitude: number; longitude: number; usAqi: number }>,
  power = 2
): number | null {
  if (validPoints.length === 0) return null;

  const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  let weightedSum = 0;
  let weightTotal = 0;

  for (const pt of validPoints) {
    const dLat = lat - pt.latitude;
    let dLonRaw = lon - pt.longitude;
    if (dLonRaw > 180) dLonRaw -= 360;
    if (dLonRaw < -180) dLonRaw += 360;
    const dLon = dLonRaw * cosLat;
    const distSq = dLat * dLat + dLon * dLon;
    if (distSq < 1e-10) {
      return pt.usAqi;
    }
    const w = power === 2 ? 1 / distSq : 1 / Math.pow(Math.sqrt(distSq), power);
    weightedSum += w * pt.usAqi;
    weightTotal += w;
  }

  return weightTotal > 0 ? weightedSum / weightTotal : null;
}

/**
 * Renders a smooth, bounded IDW atmospheric model field onto an offscreen canvas
 * and returns a PNG data URL for Leaflet ImageOverlay.
 */
export function renderModelFieldDataUrl(
  points: MapGridPoint[],
  bounds: [[number, number], [number, number]],
  width = 160,
  height = 160
): string | null {
  if (typeof document === 'undefined') return null;

  const validPoints = points.filter(
    (p): p is MapGridPoint & { usAqi: number } =>
      p.usAqi !== null && Number.isFinite(p.usAqi)
  );
  if (validPoints.length < 3) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(width, height);
  const data = img.data;

  const [[minLat, minLon], [maxLat, maxLon]] = bounds;
  const latSpan = maxLat - minLat;
  const lonSpan = maxLon - minLon;
  if (latSpan <= 0 || lonSpan <= 0) return null;

  for (let y = 0; y < height; y++) {
    // Top of canvas = maxLat, bottom = minLat
    const v = 1 - y / (height - 1);
    const lat = minLat + v * latSpan;
    const edgeY = Math.min(y / (height * 0.05), (height - 1 - y) / (height * 0.05), 1);

    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      let lon = minLon + u * lonSpan;
      if (lon > 180) lon -= 360;
      const edgeX = Math.min(x / (width * 0.05), (width - 1 - x) / (width * 0.05), 1);

      const aqi = interpolateAqiIdw(lat, lon, validPoints, 2);
      const idx = (y * width + x) * 4;
      if (aqi === null) {
        data[idx + 3] = 0;
        continue;
      }

      const [rCol, gCol, bCol] = aqiToRgb(aqi);
      const feather = Math.max(0, Math.min(1, edgeX * edgeY));
      data[idx] = rCol;
      data[idx + 1] = gCol;
      data[idx + 2] = bCol;
      data[idx + 3] = Math.round(98 * feather);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export interface WindVector {
  vx: number; // Eastward component (km/h)
  vy: number; // Northward component (km/h)
  speedKmh: number;
}

/**
 * Converts meteorological wind direction (degrees FROM which wind blows)
 * and speed (km/h) into Cartesian flow components (vx East+, vy North+).
 */
export function windToCartesian(speedKmh: number, directionFromDeg: number): WindVector {
  const flowRad = (((directionFromDeg + 180) % 360) * Math.PI) / 180;
  return {
    vx: Math.sin(flowRad) * speedKmh,
    vy: Math.cos(flowRad) * speedKmh,
    speedKmh,
  };
}

/**
 * Interpolates a 2D wind field (vx, vy) via IDW (p=2) over genuine modeled wind points.
 */
export function interpolateWindIdw(
  lat: number,
  lon: number,
  validPoints: Array<{
    latitude: number;
    longitude: number;
    windSpeedKmh: number;
    windDirectionDeg: number;
  }>
): WindVector | null {
  if (validPoints.length === 0) return null;
  const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));

  let sumVx = 0;
  let sumVy = 0;
  let weightTotal = 0;

  for (const pt of validPoints) {
    const vec = windToCartesian(pt.windSpeedKmh, pt.windDirectionDeg);
    const dLat = lat - pt.latitude;
    const dLon = (lon - pt.longitude) * cosLat;
    const distSq = dLat * dLat + dLon * dLon;
    if (distSq < 1e-10) return vec;
    const w = 1 / distSq;
    sumVx += w * vec.vx;
    sumVy += w * vec.vy;
    weightTotal += w;
  }

  if (weightTotal <= 0) return null;
  const vx = sumVx / weightTotal;
  const vy = sumVy / weightTotal;
  return { vx, vy, speedKmh: Math.hypot(vx, vy) };
}
