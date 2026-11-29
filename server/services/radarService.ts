import type { RadarMetadata } from '../../shared/types.js';
import {
  executeProviderFetch,
  readCompliantCache,
  writeCompliantCache,
} from './providerOrchestrator.js';

export async function fetchRainViewerMetadata(): Promise<RadarMetadata> {
  const cacheKey = 'weather_maps_v1';
  const cached = await readCompliantCache<RadarMetadata>('radar', cacheKey, true);
  if (cached && !cached.isStale) {
    return cached.data;
  }

  try {
    const data = await executeProviderFetch<RadarMetadata>({
      provider: 'rainviewer',
      dedupeKey: cacheKey,
      url: 'https://api.rainviewer.com/public/weather-maps.json',
      parse: async (res) => {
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

        const radarTime = new Date(latest.time * 1000).toISOString();
        const metadata: RadarMetadata = {
          available: true,
          tileUrlTemplate: `${json.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`,
          radarTime,
          maxNativeZoom: 7,
          source: 'RainViewer Global Weather Radar',
          provenance: 'measured',
        };
        return { data: metadata, observationTime: radarTime };
      },
    });

    await writeCompliantCache({
      provider: 'radar',
      cacheKey,
      dataType: 'radar_metadata',
      coordKey: 'global',
      payload: data,
      observedAt: data.radarTime,
      freshTtlMs: 5 * 60_000,
      staleTtlMs: 30 * 60_000,
    });
    return data;
  } catch {
    if (cached) return cached.data;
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
