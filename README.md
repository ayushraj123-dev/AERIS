# AERIS — Urban Air Quality Assistant

**Challenge Vertical:** Urban Air Quality Assistant  
**Live Demo:** https://aeris-inm2.onrender.com  
**Repository:** https://github.com/ayushraj123-dev/AERIS  

AERIS is an environmental intelligence and household decision-support platform that translates live, modeled, and historical air-quality telemetry into practical, budget-aware daily guidance.

---

## Target Persona

Urban households, families (including households with children, older adults, or respiratory sensitivities), and daily commuters who need to understand local air pollution and make practical decisions about travel, outdoor exercise, ventilation, and indoor filtration.

---

## Problem Statement

Displaying a single raw AQI number is not enough for real-world decisions:
- A single number hides **which pollutant** is elevated (PM2.5 vs. PM10 vs. NO₂ vs. O₃), **whether it is measured or modeled**, and **how weather** (low wind speed, high humidity, thermal trapping) affects dispersion.
- Different households have different constraints: a commuter choosing between cycling, transit, and driving needs different guidance than a family with a low equipment budget trying to protect a bedroom overnight.

---

## Approach

AERIS combines multi-source environmental telemetry with structured household context:
1. **Measured ground-station data** (WAQI live stations and OpenAQ v3 raw pollutant concentrations).
2. **Modeled CAMS air-quality data** (Open-Meteo Air Quality API for continuous pollutant fields and 36-hour trajectories).
3. **Weather & wind dispersion context** (Open-Meteo Weather API and RainViewer precipitation radar).
4. **Historical Indian monitoring context** (xKDR India Air Quality CPCB CAAQM & US Embassy archive, strictly labeled historical).
5. **Household context** (sensitivities, daily schedule windows, commute mode/distance, budget tier, and indoor filtration equipment).
6. **AI-assisted explanations with deterministic fallback** (Google Gemini primary -> Groq Cloud secondary -> deterministic EPA/WHO public-health guidance engine).

---

## Feature Documentation

1. **Observatory Dashboard**: Displays US & EU AQI, PM2.5, PM10, NO₂, O₃, SO₂, CO, wind/humidity dispersion notes, nearest ground-station attribution, 36-hour modeled-to-forecast trajectory chart, and priority recommendation.
2. **Spatial Environmental Map**: Interactive Leaflet map with modeled AQI IDW field, wind streamlines, RainViewer precipitation radar, and live/historical ground-station markers with provenance inspectors.
3. **Daily Briefing**: Generates a 4-block daily schedule (`Morning`, `Midday`, `Afternoon`, `Evening`) tailored to household windows and equipment, with one-click logging to the Impact Ledger.
4. **Family Profile**: Persists household size, sensitivities, schedule windows, commute mode/distance, equipment inventory, and budget tier (`low`, `moderate`, `flexible`).
5. **Indoor Air Coach**: Room-specific playbooks, ventilation timing based on outdoor AQI trajectories, filtration guidance, and low-cost DIY Corsi-Rosenthal alternatives.
6. **Decision Lab**: Side-by-side transport and activity trade-off comparisons using published DEFRA/EPA passenger-km CO₂e emission factors and qualitative exposure notes.
7. **Impact Ledger**: Tracks completed actions while separating calculated transport CO₂e savings from behavioral exposure-reduction entries.
8. **AERIS Intelligence**: Context-grounded Q&A assistant displaying data references, uncertainty statements, assumptions, and alternative actions.
9. **Contact Us & About the Developer**: Authenticated support/feedback form backed by Resend email delivery, followed by the **About the Developer** section introducing Ayush Raj.
10. **Global Light/Dark Mode & Account System**: Persistent `aeris-theme` (`light` / `dark`) toggle across all authenticated and standalone routes, plus cookie-based session auth, optional Google OAuth, and user-isolated profile/saved-location persistence.

---

## Current Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts, Leaflet / React-Leaflet, Framer Motion.
- **Backend**: Express 5 (`server/index.ts`), keeping all API keys and database credentials strictly server-side.
- **Database**:
  - **Hosted Production**: Neon PostgreSQL (`DATABASE_URL` with `?sslmode=require`, advisory-locked migrations `001` & `002`).
  - **Local Development & Tests**: Built-in `node:sqlite` fallback (`AERIS_DB_PATH`, defaulting to `data/aeris.db`).
- **Environmental Providers**:
  - **WAQI**: Ephemeral live-only ground stations (US EPA AQI + sub-indices) with mandatory dual attribution (`World Air Quality Index Project + originating EPA`). Never persisted to DB cache per WAQI Terms of Service.
  - **OpenAQ v3**: Raw `µg/m³` ground measurements with `X-RateLimit-*` header awareness and short-TTL caching.
  - **xKDR India Air Quality API**: Historical CPCB CAAQM & US Embassy archive (`CC BY 4.0` to XKDR Forum), explicitly labeled `historical` and `raw_concentration`.
  - **Open-Meteo CAMS Air Quality & Weather**: Modeled pollutant grids, forecasts, and meteorological context with Neon/SQLite persistent caching and stale-while-revalidate.
  - **RainViewer**: Global past precipitation radar frames (`maxNativeZoom: 7`).
- **AI Failover Engine**:
  - **Primary**: Google Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL`), subject to audience eligibility (`GEMINI_ELIGIBLE_FOR_AUDIENCE`) and unpaid-tier privacy sanitization.
  - **Secondary**: Groq Cloud (`GROQ_API_KEY`, `GROQ_MODEL`, `https://api.groq.com/openai/v1`), verified on the ₹0 Free Plan (`qwen/qwen3.8-27b`, 1,000 RPD / 8,000 TPM).
  - **Final Fallback**: Deterministic EPA/WHO public-health guidance engine (`generatedBy: 'deterministic_fallback'`).
  - *OpenAI is excluded from the active provider chain.*

---

## Decision-Making Logic & Data Provenance

AERIS preserves strict provenance and never averages incompatible AQI scales:
- **Measured (`measured`)**: Nearest WAQI station within 50 km or OpenAQ v3 sensor reading.
- **Modeled / Forecast (`modeled` / `forecast`)**: Open-Meteo CAMS atmospheric model when ground stations are unavailable or for 36-hour trajectories.
- **Historical (`historical`)**: xKDR archive data, explicitly timestamped and never presented as live.
- **Cached (`cached` / partial-live)**: Terms-compliant Open-Meteo/OpenAQ/xKDR/RainViewer responses served from `provider_response_cache` during upstream rate-limit cooldowns.
- **Sample (`sample`)**: Clearly labeled illustrative fallback used only when all live and permitted cached sources are unreachable.

**Practical Example**: If outdoor US AQI is `175` (`Unhealthy`) with light wind (`3.5 km/h`) and high humidity (`82%`), and a household has `budgetConstraint: "low"` and no commercial purifier, AERIS recommends sealing window gaps, shifting outdoor exercise indoors, wearing a fitted N95/KF94 mask for transit commutes, and building a DIY MERV-13 Corsi-Rosenthal box rather than recommending expensive commercial hardware.

---

## Reliability & Security

- **Provider Orchestration** (`server/services/providerOrchestrator.ts`): Per-provider timeouts, concurrency caps, `Retry-After` and `X-RateLimit-*` header parsing, jittered exponential backoff, independent circuit breakers, in-flight request deduplication, and rounded coordinate cache keys. Upstream HTTP `429` errors are never propagated to end users.
- **Health & Observability**: `GET /api/health` and `GET /api/providers/status` separate environmental-data health from AI health, distinguish `untested`, `healthy`, `degraded`, `rate_limited`, `circuit_open`, and `unconfigured` states, and expose zero secrets.
- **Security & Privacy**:
  - HTTP-only session cookies, scrypt password hashing, strict server-side user isolation across profiles, locations, Family Context, and Impact Ledger.
  - Unpaid-tier AI privacy sanitization strips `userPreferences.notes`, exact coordinates, emails, and phone numbers before sending prompts to Gemini, and skips unpaid Gemini entirely if sensitive personal data is detected.

---

## Assumptions & Limitations

- **Ground-Station Coverage**: Many regions lack nearby public WAQI or OpenAQ monitors; AERIS falls back transparently to modeled CAMS grids (`modeled`) in those areas.
- **AQI Standards**: US EPA AQI, EU CAQI, and raw `µg/m³` concentrations are kept distinct and never blindly averaged.
- **Historical Archive Latency**: xKDR provides periodic archive exports rather than real-time telemetry and is always labeled `historical`.
- **Rate Limits & Quotas**: Free-tier upstreams (Open-Meteo on shared Render IPs, Gemini `20` RPD on `gemini-4-hydrogen`, Groq `1,000` RPD / `8,000` TPM on `qwen/qwen3.8-27b`) can hit `429`/quota limits; AERIS degrades gracefully to cached environmental data and deterministic AI guidance.
- **Free Hosting Cold Starts**: Render Free Web Services spin down after inactivity, causing an initial cold-start delay on the first request.
- **Non-Medical Guidance**: Public-health guidance follows EPA/WHO frameworks and is not medical diagnosis or treatment.

---

## Setup Instructions

### Prerequisites
- **Node.js**: `>=24.0.0`
- **npm**

### Local Development (Built-in SQLite Fallback)

```bash
git clone https://github.com/ayushraj123-dev/AERIS.git
cd AERIS
npm install
cp .env.example .env
npm run db:migrate
npm run dev
```

- Frontend dev server: `http://localhost:5173`
- Backend API server: `http://localhost:3001`

### Hosted Production (Neon PostgreSQL + Render)

Set the following backend-only environment variables (never prefix secrets with `VITE_`):
- `DATABASE_URL` — Neon PostgreSQL connection string (`?sslmode=require`)
- `APP_BASE_URL` / `CORS_ORIGIN` — Deployed origin (`https://aeris-inm2.onrender.com`)
- `WAQI_API_TOKEN` / `OPENAQ_API_KEY` — Optional ground-station keys
- `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_ELIGIBLE_FOR_AUDIENCE`
- `GROQ_API_KEY`, `GROQ_MODEL=qwen/qwen3.8-27b`, `GROQ_BASE_URL=https://api.groq.com/openai/v1`
- `RESEND_API_KEY`, `EMAIL_FROM` — Optional transactional email delivery

### Verification & Production Commands

```bash
npm run typecheck
npm test
npm run build
npm start
```

---

## Developer

Built by **Ayush Raj** — [GitHub](https://github.com/ayushraj123-dev) · [LinkedIn](https://www.linkedin.com/in/ayush-raj-abc123/)
