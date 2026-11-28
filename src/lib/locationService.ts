import type { LocationInfo } from '../../shared/types';

export const PRESET_CITIES: LocationInfo[] = [
  {
    name: 'New Delhi',
    region: 'Delhi',
    country: 'India',
    latitude: 28.6139,
    longitude: 77.209,
    timezone: 'Asia/Kolkata',
    locationSource: 'preset',
  },
  {
    name: 'Lahore',
    region: 'Punjab',
    country: 'Pakistan',
    latitude: 31.5497,
    longitude: 74.3436,
    timezone: 'Asia/Karachi',
    locationSource: 'preset',
  },
  {
    name: 'Beijing',
    region: 'Beijing',
    country: 'China',
    latitude: 39.9042,
    longitude: 116.4074,
    timezone: 'Asia/Shanghai',
    locationSource: 'preset',
  },
  {
    name: 'London',
    region: 'Greater London',
    country: 'United Kingdom',
    latitude: 51.5072,
    longitude: -0.1276,
    timezone: 'Europe/London',
    locationSource: 'preset',
  },
  {
    name: 'Los Angeles',
    region: 'California',
    country: 'United States',
    latitude: 34.0522,
    longitude: -118.2437,
    timezone: 'America/Los_Angeles',
    locationSource: 'preset',
  },
];

export async function reverseGeocodeCoords(
  latitude: number,
  longitude: number
): Promise<{ location: LocationInfo; reverseGeocoded: boolean }> {
  const fallback: LocationInfo = {
    name: `Location (${latitude.toFixed(3)}, ${longitude.toFixed(3)})`,
    country: 'Unknown',
    latitude,
    longitude,
    timezone: 'auto',
    locationSource: 'map',
  };

  try {
    const res = await fetch(
      `/api/reverse-geocode?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`
    );
    if (!res.ok) {
      return { location: fallback, reverseGeocoded: false };
    }
    const data = (await res.json()) as {
      location: LocationInfo;
      reverseGeocoded: boolean;
    };
    return data;
  } catch {
    return { location: fallback, reverseGeocoded: false };
  }
}

export async function searchCities(query: string): Promise<{
  results: LocationInfo[];
  isFallback: boolean;
}> {
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(query.trim())}`);
  if (!res.ok) {
    throw new Error(`City search failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { results?: LocationInfo[]; isFallback?: boolean };
  return {
    results: (data.results ?? []).map((r) => ({ ...r, locationSource: 'search' as const })),
    isFallback: Boolean(data.isFallback),
  };
}

export function getGeolocationErrorMessage(err: GeolocationPositionError | Error): string {
  if ('code' in err) {
    switch (err.code) {
      case 1:
        return 'Location permission was denied. You can search for a city or pick a location on the map instead.';
      case 2:
        return 'Location services are currently unavailable on this device. Please search for your city manually.';
      case 3:
        return 'Location request timed out. Please try again or select your city manually.';
      default:
        return 'Unable to determine your current location. Please search manually.';
    }
  }
  return err.message || 'Geolocation failed. Please select your city manually.';
}

export async function requestBrowserLocation(): Promise<{
  location: LocationInfo;
  coords: { latitude: number; longitude: number };
  reverseGeocoded: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error(
      'Browser geolocation is not supported in this environment. Please search for your city manually.'
    );
  }

  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 10_000,
      maximumAge: 60_000,
    });
  }).catch((err: GeolocationPositionError) => {
    throw new Error(getGeolocationErrorMessage(err));
  });

  const latitude = Number(pos.coords.latitude.toFixed(4));
  const longitude = Number(pos.coords.longitude.toFixed(4));
  const { location, reverseGeocoded } = await reverseGeocodeCoords(latitude, longitude);

  return {
    location: { ...location, locationSource: 'geolocation' },
    coords: { latitude, longitude },
    reverseGeocoded,
  };
}
