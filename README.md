<div align="center">

# AERIS — Atmospheric Intelligence Observatory

**PromptWars Virtual Challenge 06: Urban Air Quality Assistant**

Context-aware urban air quality intelligence, spatial dispersion mapping, household planning, and resilient multi-provider environmental telemetry on a ₹0 infrastructure architecture.

[![Live Demo](https://img.shields.io/badge/Live_Demo-aeris--inm2.onrender.com-0284C7?style=flat-square)](https://aeris-inm2.onrender.com/)
[![GitHub Repository](https://img.shields.io/badge/GitHub-ayushraj123--dev%2FAERIS-0E1726?style=flat-square&logo=github)](https://github.com/ayushraj123-dev/AERIS)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24.0.0-059669?style=flat-square&logo=nodedotjs)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-1D4ED8?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)

[Live Application](https://aeris-inm2.onrender.com/) · [Repository](https://github.com/ayushraj123-dev/AERIS) · [Cloudflare Proxy](cloudflare/open-meteo-weather-proxy/README.md)

</div>

---

## Problem Statement

Most consumer air-quality applications reduce complex atmospheric conditions to a single AQI number. In practice, a single number is insufficient for everyday household decisions:

- **Pollutant specificity matters**: Elevated **PM2.5** penetrates indoors and deep airways, **NO₂** spikes along congested traffic corridors, **PM10** tracks road and construction dust, and **O₃** peaks on sunny afternoons.
- **Weather drives dispersion**: Identical emissions behave very differently under brisk surface winds versus stagnant, humid winter boundary layers that trap particulates near ground level.
- **Household constraints differ**: A solo cyclist, a family with young children or respiratory sensitivities, and a low-budget household without commercial purifiers require fundamentally different guidance.
- **Actionable guidance over raw numbers**: Users need clear provenance (measured vs. modeled vs. historical vs. cached) and practical, non-diagnostic next steps tailored to their schedule and equipment.

---

## Solution Overview

**AERIS** is an environmental intelligence and household decision-support platform that unifies:

1. **Multi-provider environmental telemetry** (live WAQI stations, OpenAQ v3 raw concentrations, xKDR historical CPCB/US Embassy archives, Open-Meteo CAMS modeled air quality, Cloudflare-proxied Open-Meteo Weather, MET Norway Locationforecast backup, and RainViewer precipitation radar).
2. **Structured household context** (household sensitivities, daily commute/exercise/school windows, commute mode and distance, budget tier, and indoor filtration equipment).
3. **Resilient dual-provider AI + deterministic guidance** (Google Gemini primary -> Groq Cloud secondary -> deterministic EPA/WHO public-health engine), where environmental measurements and carbon math remain strictly deterministic and never fabricated by an LLM.

---

## Core Features

| Module | What It Does | Inputs | Practical Benefit |
| :--- | :--- | :--- | :--- |
| **Observatory Dashboard** | Displays US & EU AQI, PM2.5, PM10, NO₂, O₃, SO₂, CO, nearest measured station attribution, Boundary Dispersion weather, 36-hour trajectory chart, and priority recommendation. | Selected location, multi-provider snapshot, `FamilyContextProfile` | Immediate situational awareness with clear provenance (`Measured`, `Modeled`, `Cached`, `Partial Data`, `Unavailable`, `Sample Data`). |
| **Spatial Environmental Map** | Interactive Leaflet map with modeled AQI IDW field, animated wind streamlines, RainViewer precipitation radar, and WAQI/OpenAQ/xKDR station markers with detail inspector. | Viewport bounds, zoom level, active layer | Lets users inspect street-to-regional pollution gradients and nearby stations without extra logins. |
| **AI Daily Planner (Daily Briefing)** | Produces a 4-block daily routine (`Morning`, `Midday`, `Afternoon`, `Evening`) with primary guidance, backup alternatives, and one-click logging to the Impact Ledger. | `StructuredAIContext` (AQI forecast + schedule + equipment) | Translates 24-hour forecast curves into timed commute, outdoor, and indoor actions. |
| **Family Profile (Family Context)** | Configures household size, sensitivities (`children`, `older_adults`, `respiratory_sensitivity`), schedule windows, commute mode/distance, budget tier, and equipment inventory. | User preferences & indoor gear | Grounds every AI and deterministic recommendation in actual household constraints. |
| **Indoor Air Coach** | Room-specific playbooks, outdoor-to-indoor ventilation timing, filtration advice, indoor source awareness, and low-cost DIY Corsi-Rosenthal box guidance. | Current AQI, next-12h low/peak, budget & equipment | Actionable indoor protection matched to budget (`low`, `moderate`, `flexible`). |
| **Decision Simulator (Decision Lab)** | Compares transport modes (`car`, `public_transit`, `cycling`, `walking`, `remote`) side-by-side with Recharts visualization. | Baseline mode, alternative mode, trip distance (km), AQI | Quantifies deterministic DEFRA/EPA passenger-km CO₂e differences alongside qualitative exposure trade-offs. |
| **Impact Ledger** | Logs completed behavioral and transport actions in PostgreSQL/SQLite (or local state for guests). | Logged planner blocks, simulator trips, custom entries | Separates calculated transport CO₂e savings from qualitative exposure-reduction counts. |
| **AERIS Intelligence (AI Assistant)** | Context-grounded Q&A assistant returning structured answers with data references, uncertainty statements, assumptions, and alternatives. | User question, bounded chat history, `StructuredAIContext` | Answers pollutant, mask, ventilation, and purifier questions without hallucinating metrics. |
| **Authentication & Profile** | Cookie-based session auth (`scrypt` passwords), email verification/reset tokens, optional Google OAuth, avatar validation, saved locations, and account deletion. | Credentials / OAuth / profile settings | Strict server-side user isolation across saved locations, Family Context, and Impact Ledger. |
| **Contact Us & About the Developer** | Authenticated feedback/support form delivered via Resend (`reply_to` derived from verified session), followed by the **About the Developer** profile section. | Category, subject, message, honeypot trap | Prevents email spoofing/spam while introducing the developer behind AERIS. |
| **Global Light / Dark Mode** | Persistent `aeris-theme` (`light` / `dark`) toggle in `LayoutShell` and standalone routes, initialized before React mounts to prevent theme flash. | `localStorage` + `prefers-color-scheme` | Full dark-navy atmospheric theme across cards, forms, Recharts, and Leaflet maps. |

---

## Environmental Data Architecture

AERIS routes upstream calls through `server/services/providerOrchestrator.ts` and never averages incompatible AQI scales (`US EPA AQI`, `EU CAQI`, and raw `µg/m³` concentrations remain distinct):

| Provider | Role | Provenance & Freshness | Persistence & Attribution Rules |
| :--- | :--- | :--- | :--- |
| **WAQI** | Nearest live ground station within 50 km (`us_aqi` + sub-indices) & map bounds stations | `measured` (`live` / `recent` / `stale`) | **Never persisted** to Neon/SQLite (`cacheEligible: false`) per WAQI ToS. Mandatory dual attribution: `World Air Quality Index Project + originating EPA`. |
| **OpenAQ v3** | Raw `µg/m³` ground pollutant concentrations (PM2.5, PM10, NO₂, O₃, SO₂, CO) | `measured` (`raw_concentration`) | Respects `X-RateLimit-*` headers; short-TTL persistent cache permitted. |
| **xKDR India Air Quality** | CPCB CAAQM & US Embassy periodic archive (`647` Indian stations) | `measured`, `freshness: 'historical'`, `raw_concentration` | Partition-bounded queries (`start`/`end`); always labeled `historical` with `XKDR Forum (CC BY 4.0)` attribution. |
| **Open-Meteo CAMS** | Modeled regional air quality, hourly trajectory, and spatial map grids | `modeled` / `forecast` | Persistent Neon/SQLite cache + stale-while-revalidate. |
| **Open-Meteo Weather (via Cloudflare Worker)** | Boundary-layer temperature, humidity, wind speed/direction, pressure, precipitation | `modeled` (`fresh` / `cached` / `partial`) | Routed through authenticated Cloudflare Worker proxy (`30m` fresh / `6h` stale DB cache). |
| **MET Norway Locationforecast 2.0** | Independent global weather forecast backup | `modeled` (`fresh` / `cached`) | Called only when primary weather is unconfigured/unavailable; enforces `>=3h` refresh interval, `Expires`, `Last-Modified` / `If-Modified-Since`, and `MET Norway Locationforecast 2.0` attribution. |
| **RainViewer** | Global past precipitation radar tiles (`maxNativeZoom: 7`) | `measured` (past radar frames) | `5m` fresh / `30m` stale metadata cache. |

### Data State Semantics

- **`Measured`**: Live WAQI ground station (<= 50 km) or OpenAQ v3 sensor reading.
- **`Modeled`**: Open-Meteo CAMS atmospheric model or MET Norway Locationforecast.
- **`Historical`**: xKDR periodic archive data (explicitly timestamped, never presented as live).
- **`Cached` / `Partial Data`**: Terms-compliant cached telemetry served during upstream rate-limit cooldowns, or incomplete sensor subsets with dashes (`—`) for missing fields.
- **`Unavailable`**: Explicit neutral state when weather telemetry cannot be retrieved — never mislabeled as `Sample Data`.
- **`Sample Data`**: Illustrative fallback dataset used only when all live and permitted cached air-quality sources are unreachable.

---

## Weather Proxy Architecture

Render Free shares outbound IPs across tenants, which can trigger early HTTP `429` throttling on `api.open-meteo.com/v1/forecast`. To isolate weather traffic on a ₹0 budget, AERIS uses a dedicated Cloudflare Worker (`cloudflare/open-meteo-weather-proxy/src/index.ts`):

- **Fixed Upstream**: Only proxies `GET https://api.open-meteo.com/v1/forecast` (never accepts arbitrary URLs or hostnames).
- **Server-to-Server Auth**: Requires `x-aeris-proxy-secret` matching Cloudflare secret `AERIS_PROXY_SECRET`; browser clients never see or send this secret.
- **Coordinate Normalization & Edge Cache**: Validates `latitude` (`[-90, 90]`) and `longitude` (`[-180, 180]`), normalizes to 2 decimal places (`~1.1 km`), and caches `200` responses in Cloudflare's Cache API (`max-age=1800`).
- **No Silent Bypass**: If `OPEN_METEO_WEATHER_PROXY_URL` or `OPEN_METEO_WEATHER_PROXY_SECRET` is missing locally, `airQualityService.ts` does **not** bypass directly to `api.open-meteo.com`; it marks `cloudflare_weather_proxy` unconfigured and falls back to **MET Norway** or stale permitted cache.
- **Scope**: The proxy handles **Open-Meteo Weather** only; Open-Meteo CAMS Air Quality remains independent so a CAMS `429` never blocks weather or WAQI stations.

```mermaid
flowchart LR
  Backend["Express Backend<br/>(airQualityService.ts)"] -->|"1. Check Neon/SQLite Cache (30m fresh / 6h stale)"| Cache[(provider_response_cache)]
  Backend -->|"2. GET + x-aeris-proxy-secret"| CF["Cloudflare Worker<br/>(/weather, 30m Edge Cache)"]
  CF -->|"Fixed Host"| OM["api.open-meteo.com/v1/forecast"]
  Backend -->|"3. On 429 / 5xx / Timeout / Unconfigured"| MetNo["MET Norway Locationforecast 2.0<br/>(3h min interval + If-Modified-Since)"]
  Backend -->|"4. On All Unavailable"| Unavail["Weather: UNAVAILABLE<br/>(No fabricated values)"]
```

---

## AI Architecture

AERIS uses a **₹0 multi-provider AI failover engine** (`server/services/aiService.ts`) with OpenAI completely excluded from the active provider chain (`openaiExcluded: true`):

1. **Primary — Google Gemini** (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_ELIGIBLE_FOR_AUDIENCE`): Used when configured, audience-eligible, and not in cooldown.
2. **Secondary — Groq Cloud** (`GROQ_API_KEY`, `GROQ_MODEL=qwen/qwen3.8-27b`, `https://api.groq.com/openai/v1`): Verified on Groq's ₹0 Free Plan (`1,000 RPD` / `8,000 TPM`), capped at `1,800` output tokens, honoring `Retry-After` and `x-ratelimit-*` headers. Retired August 2026 Llama models (`llama-3.1-8b-instant`, `llama-3.3-70b-versatile`) are rejected as `ineligible`.
3. **Final Fallback — Deterministic Public-Health Engine**: Generates grounded EPA/WHO recommendations, 4-block daily plans, and pollutant/respiratory chat replies (`generatedBy: 'deterministic_fallback'`) with an explicit `aiAvailabilityNote`.

### Where AI Is Used (vs. Deterministic Logic)
- **AI-assisted (with deterministic fallback)**: AERIS Intelligence chat (`generateChatReply`), Daily Briefing (`generateDailyPlanner`), Priority Recommendation & Indoor Air Coach (`generateRecommendation`).
- **Strictly deterministic (never LLM-computed)**: AQI categorization (`categorizeUsAqi`), Haversine station distances, transport CO₂e savings (`src/lib/emissions.ts` using DEFRA/EPA factors), IDW spatial field interpolation (`src/lib/mapInterpolation.ts`), and provider health aggregation.

### Reliability & Privacy Controls
- **Error Classification**: Distinguishes temporary `rate_limit`, `daily_quota_exhausted`, `monthly_quota_exhausted`, `auth` (`401`/`403`), `invalid_model` (`404`), `invalid_request` (`400`/`422`), `server_unavailable` (`5xx`), `timeout`, `network`, and `malformed_response`. Never retries permanent auth, invalid model, or quota-exhausted errors (`15m` quota cooldown).
- **Streaming Safety**: `streamChatReply` performs pre-first-token failover across Gemini -> Groq SSE and emits explicit `interrupted` events if a mid-stream failure occurs—never concatenating partial outputs from two models.
- **Unpaid-Tier Privacy Sanitization**: `compactContextForLlm` strips `userPreferences.notes` and exact `latitude`/`longitude`; `sanitizeTextForUnpaidProvider` scrubs emails, phones, and IDs; `containsSensitivePersonalData` skips unpaid Gemini and routes to Groq or deterministic fallback.

---

## System Architecture

```mermaid
flowchart TB
  User["User Browser<br/>(React 19 + Vite + Tailwind CSS v4)"] -->|HTTPS JSON| API["Express 5 Backend<br/>(server/index.ts)"]

  subgraph Auth & Persistence
    API --> AuthMW["Auth & Rate Limiters<br/>(scrypt + HTTP-only Cookie)"]
    API --> DB[("Neon PostgreSQL (Prod)<br/>or node:sqlite (Local)")]
  end

  subgraph Environmental Orchestrator
    API --> Orch["providerOrchestrator.ts<br/>(Dedupe, Circuit Breakers, Persistent Cooldowns)"]
    Orch -->|"Live-Only (No DB Cache)"| WAQI["WAQI Ground Stations"]
    Orch --> OpenAQ["OpenAQ v3"]
    Orch --> xKDR["xKDR Archive (Historical)"]
    Orch --> CAMS["Open-Meteo CAMS AQ"]
    Orch --> CFProxy["Cloudflare Weather Worker<br/>-> Open-Meteo Forecast"]
    Orch --> MetNo["MET Norway Backup"]
    Orch --> Radar["RainViewer Radar"]
  end

  subgraph AI Failover Engine
    API --> AI["aiService.ts<br/>(PII Sanitizer + Schema Validation)"]
    AI -->|"1. Primary"| Gemini["Google Gemini API"]
    AI -->|"2. Failover"| Groq["Groq Cloud (qwen/qwen3.8-27b)"]
    AI -->|"3. Final Fallback"| Det["Deterministic EPA/WHO Engine"]
  end
```

---

## Technology Stack

| Layer | Verified Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Framer Motion, Lucide React, Recharts, Leaflet / React-Leaflet |
| **Backend** | Node.js `>=24.0.0`, Express 5, `tsx`, custom `pg` / `node:sqlite` dual-dialect abstraction |
| **Database** | Neon PostgreSQL (`DATABASE_URL`, advisory-locked migrations `001`–`003`) + `node:sqlite` local fallback |
| **Edge Proxy** | Cloudflare Workers (`wrangler`, Cache API) |
| **Environmental APIs** | WAQI, OpenAQ v3, xKDR India Air Quality, Open-Meteo CAMS, Open-Meteo Weather, MET Norway Locationforecast 2.0, RainViewer |
| **AI Providers** | Google Gemini API, Groq Cloud (`qwen/qwen3.8-27b`), Deterministic EPA/WHO engine |
| **Email & Auth** | Resend API (`RESEND_API_KEY`), Google OAuth 2.0 (optional), `crypto.scrypt` password hashing |
| **Testing** | Vitest 5 (`vitest run`), TypeScript (`tsc --noEmit`) |

---

## Decision-Making Logic

AERIS constructs a `StructuredAIContext` (`src/lib/contextBuilder.ts`) combining:
1. **Environmental Observations**: US AQI, category, PM2.5, PM10, NO₂, O₃, primary provenance (`measured` / `modeled` / `sample`), and next-12h peak/low AQI.
2. **Weather & Dispersion Context**: Temperature, humidity, wind speed/direction, and boundary-layer dispersion note (`fresh` / `cached` / `partial` / `unavailable`).
3. **Household & Schedule Constraints**: Commute mode & distance, morning/school/exercise/evening windows, sensitivities, budget tier, and filtration equipment.

**Example**: When US AQI is `175` (`Unhealthy`), surface wind is `3.5 km/h` with `82%` humidity, and a household has `budgetConstraint: "low"` with no commercial purifier, AERIS advises sealing window gaps, moving outdoor exercise indoors, wearing a fitted N95/KF94 mask for transit commutes, and using a DIY MERV-13 Corsi-Rosenthal box rather than recommending expensive hardware. Measured facts are always separated from behavioral recommendations and uncertainty disclosures.

---

## Reliability Engineering

Implemented across `server/services/providerOrchestrator.ts`, `server/db.ts`, and `server/services/aiService.ts`:
- **Per-provider timeouts & concurrency semaphores** preventing slow upstreams from exhausting sockets.
- **In-flight request deduplication** coalescing simultaneous identical requests into one upstream call.
- **Terms-compliant Neon/SQLite caching (`provider_response_cache`)** with **stale-while-revalidate** for Open-Meteo, OpenAQ, xKDR, MET Norway, and RainViewer (strictly excluding WAQI at both application and SQL `CHECK` constraint levels).
- **Persistent circuit breakers & cooldowns (`provider_circuit_state`)** surviving Render restarts, paired with `Retry-After` and `X-RateLimit-*` header parsing and jittered exponential backoff.
- **Partial-live degradation**: Upstream `429` errors are never propagated as HTTP `429` to end users; WAQI and Weather continue serving even if Open-Meteo CAMS is throttled.
- **Observability**: `GET /api/health` and `GET /api/providers/status` separate environmental health from AI health, distinguish `untested`, `healthy`, `degraded`, `rate_limited`, `circuit_open`, `unconfigured`, and `ineligible` states, and report `lastSuccessAt`, `lastObservationTime`, `recent429Count`, and `cacheHits`.

---

## Privacy, Security & Responsible Design

- **Server-Side Secrets**: All API keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `WAQI_API_TOKEN`, `OPENAQ_API_KEY`, `OPEN_METEO_WEATHER_PROXY_SECRET`, `RESEND_API_KEY`, `DATABASE_URL`) remain strictly on the backend; zero `VITE_` secret variables exist.
- **Authentication & Isolation**: Passwords hashed with `crypto.scrypt` + per-user salt; HTTP-only session cookies; strict `user_id` scoping on all profile, location, Family Context, and Impact Ledger queries; atomic account deletion (`DELETE /api/account`).
- **Validation & Rate Limiting**: Strict coordinate, bounds, payload, and email validation (`server/validation.ts`), contact honeypot + authenticated sender identity, and route-level rate limiters (`server/rateLimit.ts`) for auth, AI, ground stations, and contact endpoints.
- **Responsible Guidance**: Explicit non-medical disclaimers, provenance badges, and clear uncertainty notes; never presents modeled, historical, or sample data as live station measurements.

---

## Deployment Architecture

- **Web Service**: Render Free (`npm run build` -> `npm start`), serving both the Express API and built Vite static bundle (`dist/`).
- **Database**: Neon PostgreSQL Free Tier (`DATABASE_URL` with `?sslmode=require`), applying idempotent migrations `001`–`003` under `pg_advisory_lock`.
- **Edge Proxy**: Cloudflare Workers Free Plan (`cloudflare/open-meteo-weather-proxy/`) isolating Open-Meteo Weather requests from Render's shared IP.
- **Source Control**: Single `main` branch on GitHub (`https://github.com/ayushraj123-dev/AERIS`).

---

## Installation & Local Development

### Prerequisites
- **Node.js** `>=24.0.0` (uses built-in `node:sqlite` for local fallback)
- **npm**

### Setup Steps

```bash
# 1. Clone the repository
git clone https://github.com/ayushraj123-dev/AERIS.git
cd AERIS

# 2. Install dependencies
npm install

# 3. Configure environment variables (SQLite works out of the box if DATABASE_URL is blank)
cp .env.example .env

# 4. Run database migrations (creates local SQLite DB or migrates Neon PostgreSQL)
npm run db:migrate

# 5. Start full-stack development mode (Vite client :5173 + Express API :3001)
npm run dev
```

- **Local SQLite**: Leave `DATABASE_URL` blank to use `AERIS_DB_PATH` (default `data/aeris.db`).
- **Gemini & Groq**: Add `GEMINI_API_KEY` and/or `GROQ_API_KEY` (`GROQ_MODEL=qwen/qwen3.8-27b`) in `.env`. Without keys, AERIS runs in deterministic guidance mode.
- **Cloudflare Weather Proxy**: Deploy `cloudflare/open-meteo-weather-proxy/` via `npx wrangler deploy`, set secret `AERIS_PROXY_SECRET`, and configure `OPEN_METEO_WEATHER_PROXY_URL` + `OPEN_METEO_WEATHER_PROXY_SECRET` in `.env` / Render.

---

## Environment Variables

All variables from `.env.example` (keep **all** secrets backend-only; never prefix with `VITE_`):

| Variable | Required | Scope | Purpose / Placeholder |
| :--- | :--- | :--- | :--- |
| `PORT` | Optional | Backend | Express port (`3001`) |
| `NODE_ENV` | Optional | Backend | `development` or `production` |
| `AI_PRIMARY_PROVIDER` | Optional | Backend | `gemini` (default) or `groq` |
| `GEMINI_API_KEY` | Optional | Backend | Google Gemini API key (free tier) |
| `GEMINI_MODEL` | Optional | Backend | `gemini-4-hydrogen` (or verified free catalogue model) |
| `GEMINI_ELIGIBLE_FOR_AUDIENCE` | Optional | Backend | `true` (set `false` to disable Gemini for under-18 audiences) |
| `GROQ_API_KEY` | Optional | Backend | Groq Cloud API key |
| `GROQ_MODEL` | Optional | Backend | `qwen/qwen3.8-27b` (active ₹0 Free Plan model) |
| `GROQ_BASE_URL` | Optional | Backend | `https://api.groq.com/openai/v1` |
| `WAQI_API_TOKEN` | Optional | Backend | WAQI ground-station API token |
| `OPENAQ_API_KEY` | Optional | Backend | OpenAQ v3 API key |
| `OPEN_METEO_WEATHER_PROXY_URL` | Optional | Backend | Deployed Cloudflare Worker `/weather` URL |
| `OPEN_METEO_WEATHER_PROXY_SECRET` | Optional | Backend | Shared secret matching Worker `AERIS_PROXY_SECRET` |
| `METNO_USER_AGENT` | Optional | Backend | Identifying User-Agent for MET Norway (`AERIS/1.0 (...)`) |
| `DATABASE_URL` | Optional | Backend | Neon PostgreSQL URI (`?sslmode=require`); blank uses SQLite |
| `AERIS_DB_PATH` | Optional | Backend | Local SQLite file path (`data/aeris.db`) |
| `APP_BASE_URL` | Optional | Backend | Public app origin (`http://localhost:5173` locally, Render URL in prod) |
| `CORS_ORIGIN` | Optional | Backend | Comma-separated allowed origins if frontend/backend differ |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | Optional | Backend | Optional Google OAuth 2.0 sign-in credentials |
| `RESEND_API_KEY` / `EMAIL_FROM` | Optional | Backend | Optional Resend transactional email delivery |

---

## Testing & Quality Assurance

AERIS uses **Vitest** (`tests/`) and strict **TypeScript** (`tsc --noEmit`):

```bash
npm run typecheck   # TypeScript static verification across client, server, and shared types
npm test            # Runs Vitest suite (tests/*.test.ts)
npm run build       # Builds production Vite bundle into dist/
```

Test suites cover core environmental intelligence, AI failover & privacy sanitization, multi-provider resilience & WAQI cache prohibition, Cloudflare Weather proxy & MET Norway backup, PostgreSQL migrations & transaction rollback, authentication/isolation, Contact Us Resend integration, and Light/Dark theme & About section checks.

---

## Limitations & Assumptions

- **External Rate Limits & Quotas**: Free-tier upstreams enforce strict caps (Open-Meteo on shared Render IPs, Gemini `20` RPD on `gemini-4-hydrogen`, Groq `1,000` RPD / `8,000` TPM on `qwen/qwen3.8-27b`). AERIS degrades gracefully to cached telemetry and deterministic guidance when limits are reached.
- **Ground-Station Coverage**: Regions without nearby WAQI or OpenAQ monitors rely on Open-Meteo CAMS modeled estimates (`modeled`).
- **Historical Archive Latency**: xKDR provides periodic archive exports rather than real-time data and is always labeled `historical`.
- **Cold Starts & Proxy Availability**: Render Free Web Services sleep after inactivity, causing an initial cold start; if the Cloudflare Weather Proxy is unconfigured or throttled, weather falls back to MET Norway or cached/unavailable state.
- **Not Medical Advice**: Guidance is based on general EPA/WHO public-health frameworks and is not a substitute for clinical medical advice.

---

## Future Roadmap

- Interactive in-app Provider Diagnostics drawer consuming `GET /api/providers/status`.
- Optional user-configurable AQI alert digests when `RESEND_API_KEY` is configured.
- Multi-city side-by-side air quality comparison view on the Observatory Dashboard.

---

## About the Developer

**Ayush Raj**  
Computer Science student and software developer interested in artificial intelligence, full-stack development, data-driven applications, and building practical software that makes complex information more accessible and actionable.

- **GitHub**: [https://github.com/ayushraj123-dev](https://github.com/ayushraj123-dev)
- **LinkedIn**: [https://www.linkedin.com/in/ayush-raj-abc123/](https://www.linkedin.com/in/ayush-raj-abc123/)

---

## License

No license file (`LICENSE`) is currently present in this repository. All rights remain with the repository author unless a license is added.
