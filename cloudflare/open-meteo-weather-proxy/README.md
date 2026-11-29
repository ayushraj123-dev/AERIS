# AERIS Open-Meteo Weather Cloudflare Worker Proxy

A minimal, ₹0-tier Cloudflare Worker that proxies **only** `https://api.open-meteo.com/v1/forecast` for AERIS, protecting Render Free from shared-IP HTTP 429 throttling.

## Security & Caching Design

- **Fixed Upstream**: Only requests `https://api.open-meteo.com/v1/forecast` (never arbitrary URLs).
- **Shared Secret Auth**: Requires `x-aeris-proxy-secret` matching `AERIS_PROXY_SECRET`.
- **Coordinate Normalization**: Validates `latitude` (`[-90, 90]`) and `longitude` (`[-180, 180]`), rounding to 2 decimal places (`~1.1 km`).
- **Edge Caching**: Caches HTTP `200` responses in Cloudflare's Cache API for 30 minutes (`max-age=1800`). Never caches `429` or `5xx` errors and forwards `Retry-After`.

## Beginner Deployment Steps (Cloudflare Free Plan — ₹0)

1. Create a free Cloudflare account at `https://dash.cloudflare.com` (no credit card required for Workers Free tier — 100,000 requests/day).
2. Open a terminal in this folder:
   ```bash
   cd cloudflare/open-meteo-weather-proxy
   npx wrangler login
   ```
3. Generate a strong random shared secret (e.g., `openssl rand -hex 32`) and save it as a Cloudflare Worker secret:
   ```bash
   npx wrangler secret put AERIS_PROXY_SECRET
   ```
4. Deploy the Worker:
   ```bash
   npx wrangler deploy
   ```
5. Copy the printed `https://aeris-open-meteo-weather-proxy.<your-subdomain>.workers.dev` URL.
6. In **Render Dashboard → Environment**, set:
   - `OPEN_METEO_WEATHER_PROXY_URL=https://aeris-open-meteo-weather-proxy.<your-subdomain>.workers.dev`
   - `OPEN_METEO_WEATHER_PROXY_SECRET=<same-secret-you-entered-in-step-3>`
