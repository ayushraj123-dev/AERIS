import type { ViewportBounds } from '../../shared/types';

function wrapLon(lon: number): number {
  if (!Number.isFinite(lon)) return 0;
  let wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  if (wrapped === -180 && lon > 0) wrapped = 180;
  return wrapped;
}

/**
 * Normalizes raw Leaflet map bounds into a bounded, quantized ViewportBounds object.
 * Handles antimeridian crossing (west > east) and ultra-wide global viewports.
 */
export function normalizeViewportBounds(
  rawNorth: number,
  rawSouth: number,
  rawEast: number,
  rawWest: number,
  zoom: number
): ViewportBounds {
  const north = Math.max(-85, Math.min(85, Number(rawNorth.toFixed(4))));
  const south = Math.max(-85, Math.min(north - 0.01, Number(rawSouth.toFixed(4))));

  const rawLonSpan = Math.abs(rawEast - rawWest);
  let west: number;
  let east: number;
  let spansAntimeridian = false;

  if (rawLonSpan >= 350) {
    west = -179.5;
    east = 179.5;
  } else {
    west = Number(wrapLon(rawWest).toFixed(4));
    east = Number(wrapLon(rawEast).toFixed(4));
    if (west > east) {
      spansAntimeridian = true;
    }
  }

  const centerLat = Number(((north + south) / 2).toFixed(4));
  const centerLon = spansAntimeridian
    ? Number(wrapLon((west + (east + 360)) / 2).toFixed(4))
    : Number(((west + east) / 2).toFixed(4));

  const precision = zoom >= 10 ? 2 : zoom >= 6 ? 1 : 0;
  const key = `${north.toFixed(precision)},${south.toFixed(precision)},${east.toFixed(
    precision
  )},${west.toFixed(precision)},z${Math.round(zoom)}`;

  return {
    north,
    south,
    east,
    west,
    zoom: Math.round(zoom),
    centerLat,
    centerLon,
    spansAntimeridian,
    key,
  };
}

/**
 * Determines whether a viewport change is material enough to warrant new network requests.
 */
export function hasViewportMateriallyChanged(
  prev: ViewportBounds | null,
  next: ViewportBounds
): boolean {
  if (!prev) return true;
  if (Math.abs(prev.zoom - next.zoom) >= 1) return true;
  if (prev.spansAntimeridian !== next.spansAntimeridian) return true;

  const latSpan = Math.max(0.02, prev.north - prev.south);
  const lonSpan = prev.spansAntimeridian
    ? Math.max(0.02, 360 - prev.west + prev.east)
    : Math.max(0.02, prev.east - prev.west);

  const dLat = Math.abs(prev.centerLat - next.centerLat);
  const dLon = Math.abs(prev.centerLon - next.centerLon);

  return dLat > latSpan * 0.14 || dLon > lonSpan * 0.14;
}

/**
 * Computes zoom-aware sampling density (capped at 6x6 = 36 points max).
 */
export function computeAdaptiveGridDimensions(zoom: number): { rows: number; cols: number } {
  if (zoom <= 4) return { rows: 4, cols: 4 };
  if (zoom <= 8) return { rows: 5, cols: 5 };
  return { rows: 6, cols: 6 };
}
