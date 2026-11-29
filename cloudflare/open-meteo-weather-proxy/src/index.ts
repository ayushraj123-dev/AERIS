const ALLOWED_CURRENT_VARS =
  'temperature_2m,relative_humidity_2m,precipitation,surface_pressure,wind_speed_10m,wind_direction_10m';
const ALLOWED_HOURLY_VARS = 'wind_speed_10m';
const UPSTREAM_TIMEOUT_MS = 8000;
const CACHE_MAX_AGE_SECONDS = 1800; // 30 minutes

export interface WeatherProxyEnv {
  AERIS_PROXY_SECRET?: string;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function jsonError(status: number, error: string, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-AERIS-Proxy': 'cloudflare-open-meteo-weather',
      ...extraHeaders,
    },
  });
}

export async function handleWeatherProxyRequest(
  request: Request,
  env: WeatherProxyEnv,
  ctx?: ExecutionContextLike,
  cacheStorage?: Cache
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonError(405, 'Method not allowed; use GET.');
  }

  const configuredSecret = (env.AERIS_PROXY_SECRET || '').trim();
  if (!configuredSecret) {
    return jsonError(500, 'Proxy shared secret is not configured.');
  }

  const headerSecret =
    request.headers.get('x-aeris-proxy-secret')?.trim() ||
    request.headers
      .get('authorization')
      ?.replace(/^Bearer\s+/i, '')
      .trim() ||
    '';

  if (!headerSecret || !timingSafeEqualStr(headerSecret, configuredSecret)) {
    return jsonError(401, 'Unauthorized proxy request.');
  }

  const reqUrl = new URL(request.url);
  const rawLat = reqUrl.searchParams.get('latitude') ?? reqUrl.searchParams.get('lat');
  const rawLon = reqUrl.searchParams.get('longitude') ?? reqUrl.searchParams.get('lon');

  if (rawLat === null || rawLon === null || rawLat.trim() === '' || rawLon.trim() === '') {
    return jsonError(400, 'Missing latitude or longitude query parameters.');
  }

  const latNum = Number(rawLat);
  const lonNum = Number(rawLon);
  if (
    !Number.isFinite(latNum) ||
    !Number.isFinite(lonNum) ||
    latNum < -90 ||
    latNum > 90 ||
    lonNum < -180 ||
    lonNum > 180
  ) {
    return jsonError(400, 'Invalid latitude or longitude range.');
  }

  // Normalize coordinates to 2 decimal places (~1.1 km) for effective edge caching
  const normLat = latNum.toFixed(2);
  const normLon = lonNum.toFixed(2);

  const upstreamUrl = new URL('https://api.open-meteo.com/v1/forecast');
  upstreamUrl.searchParams.set('latitude', normLat);
  upstreamUrl.searchParams.set('longitude', normLon);
  upstreamUrl.searchParams.set('current', ALLOWED_CURRENT_VARS);
  upstreamUrl.searchParams.set('hourly', ALLOWED_HOURLY_VARS);
  upstreamUrl.searchParams.set('past_hours', '12');
  upstreamUrl.searchParams.set('forecast_hours', '24');
  upstreamUrl.searchParams.set('timezone', 'auto');

  const cache =
    cacheStorage ??
    (typeof caches !== 'undefined' && 'default' in caches
      ? (caches as unknown as { default: Cache }).default
      : undefined);
  const cacheKey = new Request(upstreamUrl.toString(), { method: 'GET' });

  if (cache) {
    const cachedHit = await cache.match(cacheKey);
    if (cachedHit) {
      const hitHeaders = new Headers(cachedHit.headers);
      hitHeaders.set('X-AERIS-Cache', 'HIT');
      return new Response(cachedHit.body, {
        status: cachedHit.status,
        headers: hitHeaders,
      });
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(upstreamUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (upstreamRes.status === 429) {
      const retryAfter = upstreamRes.headers.get('Retry-After');
      return jsonError(
        429,
        'Open-Meteo Weather upstream returned HTTP 429.',
        retryAfter ? { 'Retry-After': retryAfter } : undefined
      );
    }

    if (!upstreamRes.ok) {
      return jsonError(
        upstreamRes.status >= 500 ? 502 : upstreamRes.status,
        `Open-Meteo Weather upstream returned HTTP ${upstreamRes.status}.`
      );
    }

    const bodyText = await upstreamRes.text();
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_MAX_AGE_SECONDS}`,
      'X-AERIS-Proxy': 'cloudflare-open-meteo-weather',
      'X-AERIS-Cache': 'MISS',
      'X-AERIS-Attribution': 'Open-Meteo Weather Forecast',
    });

    const responseToReturn = new Response(bodyText, { status: 200, headers });
    if (cache) {
      const putPromise = cache.put(cacheKey, responseToReturn.clone());
      if (ctx) ctx.waitUntil(putPromise);
      else await putPromise;
    }
    return responseToReturn;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return jsonError(504, 'Open-Meteo Weather upstream request timed out.');
    }
    return jsonError(502, 'Open-Meteo Weather upstream network failure.');
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(
    request: Request,
    env: WeatherProxyEnv,
    ctx: ExecutionContextLike
  ): Promise<Response> {
    return handleWeatherProxyRequest(request, env, ctx);
  },
};
