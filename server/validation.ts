import type { ActionLedgerEntry, LocationInfo, StructuredAIContext } from '../shared/types.js';
import {
  CONTACT_CATEGORIES,
  CONTACT_LIMITS,
  type ContactCategory,
} from '../shared/contact.js';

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

export function validateLocationPayload(raw: unknown) {
  if (!raw || typeof raw !== 'object') return { valid: false as const, error: 'Location must be an object.' };
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const country = typeof obj.country === 'string' ? obj.country.trim() : '';
  const lat = Number(obj.latitude);
  const lon = Number(obj.longitude);
  if (!name || name.length > 120) return { valid: false as const, error: 'Location name is required.' };
  if (!country || country.length > 80) return { valid: false as const, error: 'Location country is required.' };
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    return { valid: false as const, error: 'Invalid location coordinates.' };
  }
  const locationSource: LocationInfo['locationSource'] =
    obj.locationSource === 'geolocation' ||
    obj.locationSource === 'map' ||
    obj.locationSource === 'search' ||
    obj.locationSource === 'preset'
      ? obj.locationSource
      : undefined;

  return {
    valid: true as const,
    location: {
      name,
      region: typeof obj.region === 'string' && obj.region.trim() ? obj.region.trim().slice(0, 80) : undefined,
      country,
      latitude: lat,
      longitude: lon,
      timezone: typeof obj.timezone === 'string' && obj.timezone.trim() ? obj.timezone.trim().slice(0, 60) : 'auto',
      locationSource,
    } satisfies LocationInfo,
  };
}

export function validateFamilyProfilePayload(raw: unknown) {
  if (!raw || typeof raw !== 'object') {
    return { valid: false as const, error: 'Family context must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const householdName = typeof obj.householdName === 'string' ? obj.householdName.trim() : '';
  const householdSize = Number(obj.householdSize);
  if (!householdName || householdName.length > 80) {
    return { valid: false as const, error: 'Household name is required (max 80 chars).' };
  }
  if (!Number.isFinite(householdSize) || householdSize < 1 || householdSize > 20) {
    return { valid: false as const, error: 'Household size must be between 1 and 20.' };
  }
  if (!Array.isArray(obj.sensitivities) || !obj.schedule || !obj.equipment) {
    return { valid: false as const, error: 'Incomplete family context payload.' };
  }
  return { valid: true as const, profile: raw };
}

export function validateLedgerEntryPayload(raw: unknown) {
  if (!raw || typeof raw !== 'object') {
    return { valid: false as const, error: 'Ledger entry must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const notes = typeof obj.notes === 'string' ? obj.notes.trim() : '';
  const exposureNote = typeof obj.exposureNote === 'string' ? obj.exposureNote.trim() : '';
  const category = obj.category;
  if (!title || title.length > 160) {
    return { valid: false as const, error: 'Entry title is required (max 160 chars).' };
  }
  if (
    category !== 'transport' &&
    category !== 'indoor_air' &&
    category !== 'activity_shift' &&
    category !== 'source_reduction'
  ) {
    return { valid: false as const, error: 'Invalid ledger entry category.' };
  }
  const typedCategory: ActionLedgerEntry['category'] = category;
  return {
    valid: true as const,
    entry: {
      title,
      category: typedCategory,
      notes: notes.slice(0, 600),
      exposureNote: (exposureNote || 'Logged action.').slice(0, 400),
      transportComparison: obj.transportComparison as ActionLedgerEntry['transportComparison'],
    } satisfies Omit<ActionLedgerEntry, 'id' | 'timestamp'>,
  };
}

function stripControlChars(value: string, preserveNewlines = false): string {
  if (preserveNewlines) {
    return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  }
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function validateContactPayload(raw: unknown) {
  if (!raw || typeof raw !== 'object') {
    return { valid: false as const, error: 'Contact request body must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  // Reject honeypot spam trap if filled by bots
  const honeypot = typeof obj.website === 'string' ? obj.website.trim() : '';
  if (honeypot.length > 0) {
    return { valid: false as const, error: 'Submission rejected by spam protection.' };
  }

  const category = obj.category as ContactCategory;
  if (!CONTACT_CATEGORIES.includes(category)) {
    return { valid: false as const, error: 'Please choose a valid inquiry category.' };
  }

  const subject = typeof obj.subject === 'string' ? stripControlChars(obj.subject) : '';
  if (subject.length < CONTACT_LIMITS.subjectMin || subject.length > CONTACT_LIMITS.subjectMax) {
    return {
      valid: false as const,
      error: `Subject must be between ${CONTACT_LIMITS.subjectMin} and ${CONTACT_LIMITS.subjectMax} characters.`,
    };
  }

  const message =
    typeof obj.message === 'string' ? stripControlChars(obj.message, true) : '';
  if (message.length < CONTACT_LIMITS.messageMin || message.length > CONTACT_LIMITS.messageMax) {
    return {
      valid: false as const,
      error: `Message must be between ${CONTACT_LIMITS.messageMin} and ${CONTACT_LIMITS.messageMax} characters.`,
    };
  }

  return {
    valid: true as const,
    contact: {
      category,
      subject,
      message,
      claimedEmail: typeof obj.email === 'string' ? stripControlChars(obj.email).toLowerCase() : undefined,
    },
  };
}
