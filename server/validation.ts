import type { StructuredAIContext } from '../shared/types.js';

export function validateStructuredContext(body: unknown): {
  valid: true;
  context: StructuredAIContext;
} | {
  valid: false;
  error: string;
} {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }
  const obj = body as Record<string, unknown>;
  const ctx = (obj.context ?? obj) as Partial<StructuredAIContext>;

  if (!ctx.location || typeof ctx.location.name !== 'string') {
    return { valid: false, error: 'StructuredAIContext.location.name is required.' };
  }
  if (!ctx.environmentalData || typeof ctx.environmentalData !== 'object') {
    return { valid: false, error: 'StructuredAIContext.environmentalData is required.' };
  }
  if (!ctx.dataTimestamps || typeof ctx.dataTimestamps.observationTime !== 'string') {
    return { valid: false, error: 'StructuredAIContext.dataTimestamps.observationTime is required.' };
  }
  if (!ctx.userSchedule || !ctx.userPreferences || !ctx.availableResources) {
    return { valid: false, error: 'StructuredAIContext must include userSchedule, userPreferences, and availableResources.' };
  }

  return { valid: true, context: ctx as StructuredAIContext };
}

export function validateCoordinates(latRaw: unknown, lonRaw: unknown): {
  valid: true;
  lat: number;
  lon: number;
} | {
  valid: false;
  error: string;
} {
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { valid: false, error: 'Invalid latitude (-90 to 90).' };
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    return { valid: false, error: 'Invalid longitude (-180 to 180).' };
  }
  return { valid: true, lat, lon };
}

export function validateBoundsQuery(query: Record<string, unknown>): {
  valid: true;
  north: number;
  south: number;
  east: number;
  west: number;
  zoom: number;
  spansAntimeridian: boolean;
} | {
  valid: false;
  error: string;
} {
  const north = Number(query.north);
  const south = Number(query.south);
  const east = Number(query.east);
  const west = Number(query.west);
  const zoom = query.zoom !== undefined ? Number(query.zoom) : 8;

  if (
    !Number.isFinite(north) ||
    !Number.isFinite(south) ||
    !Number.isFinite(east) ||
    !Number.isFinite(west)
  ) {
    return { valid: false, error: 'Viewport bounds (north, south, east, west) must be finite numbers.' };
  }
  if (south < -90 || north > 90 || south >= north) {
    return { valid: false, error: 'Invalid latitude bounds (-90 <= south < north <= 90).' };
  }
  if (west < -180 || west > 180 || east < -180 || east > 180) {
    return { valid: false, error: 'Invalid longitude bounds (-180 to 180).' };
  }
  return {
    valid: true,
    north,
    south,
    east,
    west,
    zoom: Number.isFinite(zoom) ? Math.max(1, Math.min(18, zoom)) : 8,
    spansAntimeridian: query.spansAntimeridian === 'true' || west > east,
  };
}
