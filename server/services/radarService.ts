import type { RadarMetadata } from '../../shared/types.js';

let radarCache: { expiresAt: number; data: RadarMetadata } | null = null;

export async function fetchRainViewerMetadata(): Promise<RadarMetadata> {
  if (radarCache && radarCache.expiresAt > Date.now()) {
    return radarCache.data;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      throw new Error(`RainViewer HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      host?: string;
      radar?: {
        past?: Array<{ time: number; path: string }>;
      };
    };

    const past = json.radar?.past ?? [];
    const latest = past[past.length - 1];
    if (!json.host || !latest?.path) {
      throw new Error('No radar frames available');
    }

    const data: RadarMetadata = {
      available: true,
      tileUrlTemplate: `${json.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`,
      radarTime: new Date(latest.time * 1000).toISOString(),
      maxNativeZoom: 7,
      source: 'RainViewer Global Weather Radar',
      provenance: 'measured',
    };

    radarCache = { expiresAt: Date.now() + 5 * 60_000, data };
    return data;
  } catch {
    return {
      available: false,
      tileUrlTemplate: null,
      radarTime: null,
      maxNativeZoom: 7,
      source: 'RainViewer Radar Unavailable',
      provenance: 'sample',
    };
  }
}
