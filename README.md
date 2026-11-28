# AERIS — AI Urban Air Intelligence Assistant

AERIS is a context-aware Urban Air Quality Assistant designed to help families and communities navigate urban air pollution and severe winter smog.

## Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts, Framer Motion
- **Backend API**: Express (`server/index.ts`) keeping all LLM & external API keys strictly server-side
- **Environmental Data**: Open-Meteo Air Quality (CAMS atmospheric model + forecast) & Open-Meteo Weather & Geocoding APIs, with automatic, clearly labeled `Sample Data` fallback if external APIs are unreachable
- **AI Grounding**: Structured context object (`StructuredAIContext`) passed to Gemini (`GEMINI_API_KEY`) or OpenAI (`OPENAI_API_KEY`), with a deterministic public-health fallback engine when no LLM key is configured

## Modules

1. **Air Intelligence Dashboard**: Live/modeled US & EU AQI, PM2.5, PM10, NO₂, O₃, SO₂, CO, weather dispersion, 36-hour modeled-to-forecast trajectory chart, and priority AI recommendation.
2. **AI Daily Planner**: Adaptable 4-block daily schedule with outdoor alternatives, commute adjustments, indoor air actions, and one-click logging to the Impact Ledger.
3. **Family Context**: Household sensitivities, schedule windows, commute mode/distance, budget constraints, and indoor equipment synced to the AI context.
4. **Indoor Air Coach**: Room-specific playbooks, ventilation timing, filtration guidance, source awareness, and low-cost DIY alternatives.
5. **Decision Simulator**: Side-by-side transport & activity trade-offs using published DEFRA/EPA passenger-km CO₂e factors and qualitative exposure tiers.
6. **Impact Ledger**: Tracks completed actions while strictly separating calculated transport CO₂e savings from behavioral exposure-reduction counts.
7. **AERIS AI Chat**: Context-grounded Q&A displaying data references, uncertainty statements, and alternative actions.

## Setup

```bash
npm install
cp .env.example .env
# Optional: add GEMINI_API_KEY or OPENAI_API_KEY in .env
npm run dev
```

- Frontend dev server: `http://localhost:5173`
- Backend API server: `http://localhost:3001`

## Verification

```bash
npm run typecheck
npm test
npm run build
```
