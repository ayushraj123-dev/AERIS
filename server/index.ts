import './env.js';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchAirQualitySnapshot,
  fetchMapGrid,
  fetchMapGridByViewport,
  PRESET_LOCATIONS,
  reverseGeocodeCoordinates,
  searchLocations,
} from './services/airQualityService.js';
import {
  generateChatReply,
  generateDailyPlanner,
  generateRecommendation,
} from './services/aiService.js';
import {
  validateBoundsQuery,
  validateCoordinates,
  validateStructuredContext,
} from './validation.js';
import { createRateLimiter } from './rateLimit.js';
import { fetchRainViewerMetadata } from './services/radarService.js';
import {
  fetchGroundStations,
  fetchGroundStationsByBounds,
  fetchStationDetail,
} from './services/groundStationService.js';
import { getEnvDiagnostics } from './env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const aiRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });
  const stationRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 45 });

  app.get('/api/health', (_req, res) => {
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());
    res.json({
      status: 'ok',
      service: 'aeris-api',
      aiMode: hasGemini ? 'gemini' : hasOpenAi ? 'openai' : 'deterministic_fallback',
      airQualityProvider: 'open-meteo',
      env: getEnvDiagnostics(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/geocode', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const data = await searchLocations(q);
    res.json(data);
  });

  app.get('/api/reverse-geocode', async (req, res) => {
    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }
    const result = await reverseGeocodeCoordinates(coordCheck.lat, coordCheck.lon);
    res.json(result);
  });

  app.get('/api/map-grid', async (req, res) => {
    const hasBounds =
      req.query.north !== undefined &&
      req.query.south !== undefined &&
      req.query.east !== undefined &&
      req.query.west !== undefined;

    if (hasBounds) {
      const check = validateBoundsQuery(req.query as Record<string, unknown>);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const result = await fetchMapGridByViewport(check);
      res.json(result);
      return;
    }

    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }
    const span = req.query.span !== undefined ? Number(req.query.span) : 0.6;
    const result = await fetchMapGrid(
      coordCheck.lat,
      coordCheck.lon,
      Number.isFinite(span) ? span : 0.6
    );
    res.json(result);
  });

  app.get('/api/radar-meta', async (_req, res) => {
    const meta = await fetchRainViewerMetadata();
    res.json(meta);
  });

  app.get('/api/ground-stations', stationRateLimiter, async (req, res) => {
    const hasBounds =
      req.query.north !== undefined &&
      req.query.south !== undefined &&
      req.query.east !== undefined &&
      req.query.west !== undefined;

    if (hasBounds) {
      const check = validateBoundsQuery(req.query as Record<string, unknown>);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const data = await fetchGroundStationsByBounds(check);
      res.json(data);
      return;
    }

    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }
    const radiusRaw = req.query.radius !== undefined ? Number(req.query.radius) : 35;
    const radiusKm = Number.isFinite(radiusRaw) ? radiusRaw : 35;
    const data = await fetchGroundStations(coordCheck.lat, coordCheck.lon, radiusKm);
    res.json(data);
  });

  app.get('/api/ground-stations/detail', stationRateLimiter, async (req, res) => {
    const provider = req.query.provider;
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (provider !== 'waqi' && provider !== 'openaq') {
      res.status(400).json({ error: 'Invalid provider (expected waqi or openaq).' });
      return;
    }
    if (!id) {
      res.status(400).json({ error: 'Station id is required.' });
      return;
    }
    const result = await fetchStationDetail(provider, id);
    if (!result.station) {
      res.status(404).json({ error: result.error || 'Station detail unavailable.' });
      return;
    }
    res.json(result.station);
  });

  app.get('/api/air-quality', async (req, res) => {
    const defaultLoc = PRESET_LOCATIONS[0];
    const hasCoords = req.query.lat !== undefined && req.query.lon !== undefined;

    if (!hasCoords) {
      const snapshot = await fetchAirQualitySnapshot(defaultLoc);
      res.json(snapshot);
      return;
    }

    const coordCheck = validateCoordinates(req.query.lat, req.query.lon);
    if (!coordCheck.valid) {
      res.status(400).json({ error: coordCheck.error });
      return;
    }

    const location = {
      name: typeof req.query.name === 'string' && req.query.name.trim() ? req.query.name.trim() : 'Selected Location',
      region: typeof req.query.region === 'string' ? req.query.region : undefined,
      country: typeof req.query.country === 'string' && req.query.country.trim() ? req.query.country.trim() : 'Unknown',
      latitude: coordCheck.lat,
      longitude: coordCheck.lon,
      timezone: typeof req.query.timezone === 'string' && req.query.timezone.trim() ? req.query.timezone.trim() : 'auto',
    };

    const snapshot = await fetchAirQualitySnapshot(location);
    res.json(snapshot);
  });

  app.post('/api/ai/recommend', aiRateLimiter, async (req, res) => {
    const check = validateStructuredContext(req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    try {
      const result = await generateRecommendation(check.context);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate recommendation';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ai/planner', aiRateLimiter, async (req, res) => {
    const check = validateStructuredContext(req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    try {
      const result = await generateDailyPlanner(check.context);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate daily plan';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ai/chat', aiRateLimiter, async (req, res) => {
    const check = validateStructuredContext(req.body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Chat message cannot be empty.' });
      return;
    }
    if (message.length > 1500) {
      res.status(400).json({ error: 'Chat message exceeds 1500 characters.' });
      return;
    }

    const history = Array.isArray(req.body?.history)
      ? req.body.history.filter(
          (m: unknown): m is { role: 'user' | 'assistant'; content: string } =>
            Boolean(m) &&
            typeof m === 'object' &&
            ((m as { role?: string }).role === 'user' || (m as { role?: string }).role === 'assistant') &&
            typeof (m as { content?: unknown }).content === 'string'
        )
      : [];

    try {
      const reply = await generateChatReply(check.context, message, history);
      res.json(reply);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate chat response';
      res.status(500).json({ error: msg });
    }
  });

  // Serve built frontend in production
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, '../dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const port = Number(process.env.PORT) || 3001;
  const app = createApp();
  app.listen(port, () => {
    console.log(`[AERIS API] Server listening on http://localhost:${port}`);
  });
}
