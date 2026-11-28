import type {
  AIRecommendationOutput,
  ChatMessage,
  DailyPlanBlock,
  PlannerResponse,
  StructuredAIContext,
} from '../../shared/types.js';

const SYSTEM_PROMPT = `You are AERIS, a grounded Urban Air Quality & Environmental Intelligence Assistant.
STRICT SAFETY & ACCURACY RULES:
1. NEVER invent, estimate, or hallucinate live AQI measurements, forecast values, pollutant concentrations, percentage exposure reductions, or emissions numbers not present in the provided StructuredAIContext.
2. Base all environmental statements strictly on the numbers and timestamps in StructuredAIContext. Distinguish modeled, forecast, measured, and sample data when referencing them.
3. Use reliable public-health guidance (WHO Air Quality Guidelines, US EPA AQI activity guidance).
4. NEVER provide medical diagnosis, prescribe treatment, or claim guaranteed safety.
5. State confidence or uncertainty clearly (e.g., modeled regional grids may differ from street-level traffic corridors; indoor PM2.5 depends on building airtightness and filtration).
6. Respect the user's budgetConstraint (low, moderate, flexible), indoor equipment, sensitivities, and schedule.`;

const LLM_TIMEOUT_MS = 12_000;

export function parseLlmJson<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const cleaned = fenceMatch ? fenceMatch[1].trim() : trimmed;
  return JSON.parse(cleaned) as T;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = LLM_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiJson(prompt: string): Promise<{ text: string; model: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini API');
  return { text, model };
}

async function callOpenAiJson(prompt: string): Promise<{ text: string; model: string } | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';

  const res = await fetchWithTimeout('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI API HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty response from OpenAI API');
  return { text, model };
}

async function invokeLlmJson(prompt: string): Promise<{ text: string; model: string } | null> {
  try {
    const gemini = await callGeminiJson(prompt);
    if (gemini) return gemini;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.warn(`[AERIS AI] Gemini unavailable (${msg}); checking fallback.`);
  }
  try {
    const openai = await callOpenAiJson(prompt);
    if (openai) return openai;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.warn(`[AERIS AI] OpenAI unavailable (${msg}); using deterministic guidance.`);
  }
  return null;
}

export function buildDeterministicRecommendation(ctx: StructuredAIContext): AIRecommendationOutput {
  const aqi = ctx.environmentalData.usAqi;
  const pm25 = ctx.environmentalData.pm25;
  const wind = ctx.environmentalData.windSpeedKmh;
  const hasSensitive = ctx.userPreferences.sensitivities.some((s) => s !== 'none');
  const hasHepa = ctx.availableResources.equipment.hepaPurifiers > 0 || ctx.availableResources.equipment.hasCorsiRosenthalBox;
  const prov = ctx.environmentalData.primaryProvenance;
  const nowIso = new Date().toISOString();

  const refs = [
    `Location: ${ctx.location.name}, ${ctx.location.country}`,
    `US AQI: ${aqi ?? 'N/A'} (${ctx.environmentalData.category}, ${prov})`,
    `PM2.5: ${pm25 !== null ? `${pm25} µg/m³` : 'Unavailable'}`,
    `Wind: ${wind !== null ? `${wind} km/h` : 'Unavailable'}`,
    `Observation timestamp: ${ctx.dataTimestamps.observationTime}`,
  ];

  let title = 'Maintain Balanced Routine with Air Awareness';
  let recommendation =
    'Current particulate levels are within the Good-to-Moderate range. Normal outdoor routines are generally appropriate, while keeping kitchen exhaust active during cooking.';
  let alternativeAction =
    'If anyone in the household notices irritation near busy roads, shift walking or exercise to parks set back from traffic.';

  if (aqi !== null && aqi > 150) {
    title = 'Activate Clean-Air Indoor Protocol & Shift Exertion Indoors';
    recommendation = `With US AQI at ${aqi} (${ctx.environmentalData.category}), keep windows closed during peak hours, run ${
      hasHepa ? 'your existing HEPA/DIY filtration continuously in occupied rooms' : 'a fan-filter setup or designate one sealed low-source room'
    }, and move vigorous outdoor activity indoors.`;
    alternativeAction =
      ctx.environmentalData.next12hLowestAqi !== null
        ? `If outdoor errands are unavoidable, target the lowest forecast window (projected ~${ctx.environmentalData.next12hLowestAqi} AQI) and wear a well-fitted N95/KF94 respirator.`
        : 'If outdoor travel is unavoidable during your commute window, wear a well-fitted N95/KF94 respirator and avoid high-traffic corridors.';
  } else if (aqi !== null && (aqi > 100 || (hasSensitive && aqi > 75))) {
    title = 'Reduce Prolonged Outdoor Exertion & Time Ventilation Carefully';
    recommendation = `At US AQI ${aqi} (${ctx.environmentalData.category}), sensitive household members should shorten prolonged outdoor exertion. Schedule ${ctx.userSchedule.outdoorExerciseWindow} for lighter activity or move it indoors.`;
    alternativeAction =
      'Use recirculation mode in vehicles during your commute and run indoor filtration in bedrooms 1–2 hours before sleep.';
  }

  return {
    id: `rec-${Date.now()}`,
    title,
    recommendation,
    reasoning: `Derived from US EPA AQI activity guidance for ${ctx.environmentalData.category} conditions${
      pm25 !== null ? ` (PM2.5 at ${pm25} µg/m³)` : ''
    }, combined with your household sensitivity profile (${
      hasSensitive ? ctx.userPreferences.sensitivities.join(', ') : 'standard'
    }) and ${ctx.availableResources.budgetConstraint} budget tier.`,
    confidenceOrUncertainty: `Moderate confidence: ${prov} data from ${ctx.environmentalData.source} reflects regional grid conditions and may differ from street-level traffic hotspots or indoor concentrations.`,
    relevantDataReferences: refs,
    alternativeAction,
    assumptions: [
      'Regional outdoor AQI is used as a proxy because real-time indoor sensor telemetry is not connected.',
      'Individual health responses vary; consult a clinician for personal respiratory care.',
    ],
    generatedBy: 'deterministic_fallback',
    generatedAt: nowIso,
  };
}

export async function generateRecommendation(ctx: StructuredAIContext): Promise<AIRecommendationOutput> {
  const prompt = `Analyze this StructuredAIContext and return a JSON object with exact keys:
{
  "title": "short actionable headline (max 10 words)",
  "recommendation": "clear, practical priority recommendation tailored to the family's schedule, equipment, and budget",
  "reasoning": "transparent explanation linking the environmental metrics and household context",
  "confidenceOrUncertainty": "explicit statement of data provenance, spatial uncertainty, and limitations",
  "relevantDataReferences": ["array of exact metrics/timestamps referenced from context"],
  "alternativeAction": "practical backup option if primary recommendation isn't feasible",
  "assumptions": ["array of explicit assumptions"]
}

StructuredAIContext:
${JSON.stringify(ctx, null, 2)}`;

  const llmResult = await invokeLlmJson(prompt);
  if (!llmResult) {
    return buildDeterministicRecommendation(ctx);
  }

  try {
    const parsed = parseLlmJson<Partial<AIRecommendationOutput>>(llmResult.text);
    return {
      id: `rec-${Date.now()}`,
      title: parsed.title || 'Contextual Air Quality Guidance',
      recommendation: parsed.recommendation || buildDeterministicRecommendation(ctx).recommendation,
      reasoning: parsed.reasoning || 'Generated from current environmental context and family profile.',
      confidenceOrUncertainty:
        parsed.confidenceOrUncertainty ||
        `Based on ${ctx.environmentalData.primaryProvenance} data; street-level and indoor levels may vary.`,
      relevantDataReferences: Array.isArray(parsed.relevantDataReferences)
        ? parsed.relevantDataReferences
        : [`US AQI: ${ctx.environmentalData.usAqi ?? 'N/A'}`],
      alternativeAction:
        parsed.alternativeAction || 'Move strenuous activity indoors and use well-fitted particulate masks outdoors.',
      assumptions: Array.isArray(parsed.assumptions)
        ? parsed.assumptions
        : ['Outdoor regional data used as baseline guidance.'],
      generatedBy: 'llm',
      modelName: llmResult.model,
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return buildDeterministicRecommendation(ctx);
  }
}

export function buildDeterministicPlanner(ctx: StructuredAIContext): PlannerResponse {
  const summary = buildDeterministicRecommendation(ctx);
  const aqi = ctx.environmentalData.usAqi ?? 100;
  const highSmog = aqi > 150;
  const moderateSmog = aqi > 100 && aqi <= 150;
  const hasHepa = ctx.availableResources.equipment.hepaPurifiers > 0 || ctx.availableResources.equipment.hasCorsiRosenthalBox;

  const blocks: DailyPlanBlock[] = [
    {
      id: 'plan-morning',
      timeWindow: ctx.userSchedule.morningCommuteWindow,
      period: 'Morning',
      title: highSmog
        ? 'Protected Morning Commute & School Drop-off'
        : 'Morning Commute & Exposure Check',
      category: 'commute',
      guidance: highSmog
        ? `US AQI is ${aqi}. Keep vehicle windows closed on recirculation mode or wear a well-fitted N95/KF94 mask if using ${ctx.userPreferences.commuteMode.replace('_', ' ')}.`
        : `Monitor morning traffic corridors during ${ctx.userSchedule.morningCommuteWindow}. Prefer side streets away from idling diesel traffic when walking or cycling.`,
      alternative:
        ctx.userPreferences.commuteMode === 'car'
          ? 'If feasible, consolidate errands or shift to off-peak transit to reduce local tailpipe emissions.'
          : 'If irritation occurs, switch to enclosed transit or delay non-essential trips until midday.',
      reasoning: 'Morning temperature inversions in winter often trap vehicle emissions near breathing height.',
      completed: false,
    },
    {
      id: 'plan-midday',
      timeWindow: '12:00 – 15:00',
      period: 'Midday',
      title: highSmog ? 'Keep Sealed & Avoid Midday Cooking Smoke' : 'Assess Brief Midday Ventilation Window',
      category: 'indoor_air',
      guidance: highSmog
        ? 'Keep exterior doors/windows sealed. Run kitchen exhaust fan during lunch prep and avoid frying or burning incense/candles.'
        : 'Check hourly forecast: if outdoor AQI dips below indoor levels during afternoon warming, briefly cross-ventilate for 10–15 minutes.',
      alternative:
        ctx.availableResources.budgetConstraint === 'low'
          ? 'Use wet mopping/damp dusting instead of dry sweeping to keep settled dust out of the air.'
          : 'Run portable air purifier on medium-high in the main living area.',
      reasoning: 'Indoor combustion and resuspended dust can rival outdoor smog in closed winter homes.',
      completed: false,
    },
    {
      id: 'plan-afternoon',
      timeWindow: ctx.userSchedule.outdoorExerciseWindow,
      period: 'Afternoon',
      title: highSmog || moderateSmog ? 'Indoor Movement Alternative' : 'Timed Outdoor Activity',
      category: 'outdoor_alt',
      guidance:
        highSmog || moderateSmog
          ? `With AQI at ${aqi}, swap vigorous outdoor ${ctx.userPreferences.activityPreferences[0] || 'exercise'} for indoor bodyweight mobility, yoga, or stationary cycling.`
          : `Outdoor ${ctx.userPreferences.activityPreferences[0] || 'activity'} is reasonable; keep intensity moderate if anyone experiences throat or eye irritation.`,
      alternative: 'Short 15-minute low-intensity walk in a green space away from arterial roads.',
      reasoning: 'Higher breathing rates during vigorous exercise increase total inhaled particulate dose.',
      completed: false,
    },
    {
      id: 'plan-evening',
      timeWindow: ctx.userSchedule.eveningReturnWindow,
      period: 'Evening',
      title: 'Sleep-Zone Clean Air Prep & Sustainable Reset',
      category: 'sustainable_routine',
      guidance: hasHepa
        ? 'Close bedroom doors and run your HEPA purifier / Corsi-Rosenthal box on medium 1 hour before bedtime.'
        : 'Seal bedroom window gaps with draft stoppers or rolled towels and avoid indoor smoke sources before sleep.',
      alternative: 'Prepare tomorrow’s transit pass or mask kit tonight to avoid last-minute solo car trips.',
      reasoning: 'Clean bedroom air supports overnight recovery, especially when evening cooling traps winter smog.',
      completed: false,
    },
  ];

  return { summary, blocks };
}

export async function generateDailyPlanner(ctx: StructuredAIContext): Promise<PlannerResponse> {
  const prompt = `Create a personalized 4-block Daily Air Quality Plan for this family. Return JSON with exact keys:
{
  "summary": {
    "title": "short headline",
    "recommendation": "overall daily strategy",
    "reasoning": "why this fits the data and family context",
    "confidenceOrUncertainty": "clear uncertainty note",
    "relevantDataReferences": ["exact numbers/timestamps from context"],
    "alternativeAction": "backup strategy",
    "assumptions": ["explicit assumptions"]
  },
  "blocks": [
    {
      "id": "plan-1",
      "timeWindow": "from userSchedule or logical time",
      "period": "Morning" | "Midday" | "Afternoon" | "Evening",
      "title": "concise action title",
      "category": "commute" | "outdoor_alt" | "indoor_air" | "sustainable_routine",
      "guidance": "specific practical guidance using their equipment and budget",
      "alternative": "practical alternative",
      "reasoning": "brief scientific/public-health rationale"
    }
  ]
}

StructuredAIContext:
${JSON.stringify(ctx, null, 2)}`;

  const llmResult = await invokeLlmJson(prompt);
  if (!llmResult) {
    return buildDeterministicPlanner(ctx);
  }

  try {
    const parsed = parseLlmJson<{
      summary?: Partial<AIRecommendationOutput>;
      blocks?: Array<Partial<DailyPlanBlock>>;
    }>(llmResult.text);
    const fallback = buildDeterministicPlanner(ctx);
    const blocks: DailyPlanBlock[] =
      Array.isArray(parsed.blocks) && parsed.blocks.length > 0
        ? parsed.blocks.slice(0, 6).map((b, i) => ({
            id: b.id || `plan-${i + 1}`,
            timeWindow: b.timeWindow || fallback.blocks[i % fallback.blocks.length].timeWindow,
            period: (['Morning', 'Midday', 'Afternoon', 'Evening'].includes(String(b.period))
              ? b.period
              : fallback.blocks[i % fallback.blocks.length].period) as DailyPlanBlock['period'],
            title: b.title || fallback.blocks[i % fallback.blocks.length].title,
            category: (['commute', 'outdoor_alt', 'indoor_air', 'sustainable_routine'].includes(String(b.category))
              ? b.category
              : 'indoor_air') as DailyPlanBlock['category'],
            guidance: b.guidance || fallback.blocks[i % fallback.blocks.length].guidance,
            alternative: b.alternative || fallback.blocks[i % fallback.blocks.length].alternative,
            reasoning: b.reasoning || fallback.blocks[i % fallback.blocks.length].reasoning,
            completed: false,
          }))
        : fallback.blocks;

    return {
      summary: {
        ...fallback.summary,
        ...parsed.summary,
        id: `plan-sum-${Date.now()}`,
        generatedBy: 'llm',
        modelName: llmResult.model,
        generatedAt: new Date().toISOString(),
      },
      blocks,
    };
  } catch {
    return buildDeterministicPlanner(ctx);
  }
}

export async function generateChatReply(
  ctx: StructuredAIContext,
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<ChatMessage> {
  const prompt = `Answer the user's question using ONLY the provided StructuredAIContext and reliable public-health guidance.
Return a JSON object with exact keys:
{
  "answer": "clear, helpful, non-diagnostic conversational response",
  "recommendation": "concise takeaway action",
  "reasoning": "brief reasoning grounded in context",
  "confidenceOrUncertainty": "explicit uncertainty / data-limitation statement",
  "relevantDataReferences": ["exact figures/timestamps from context used"],
  "alternativeAction": "practical alternative if applicable",
  "assumptions": ["any assumptions made"]
}

Recent conversation:
${history
  .slice(-6)
  .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
  .join('\n')}

User question: ${userMessage}

StructuredAIContext:
${JSON.stringify(ctx, null, 2)}`;

  const llmResult = await invokeLlmJson(prompt);
  if (llmResult) {
    try {
      const parsed = parseLlmJson<{
        answer?: string;
        recommendation?: string;
        reasoning?: string;
        confidenceOrUncertainty?: string;
        relevantDataReferences?: string[];
        alternativeAction?: string;
        assumptions?: string[];
      }>(llmResult.text);
      return {
        id: `msg-${Date.now()}`,
        role: 'assistant',
        content: parsed.answer || 'Here is my assessment based on your current air quality and household context.',
        timestamp: new Date().toISOString(),
        structured: {
          recommendation: parsed.recommendation,
          reasoning: parsed.reasoning,
          confidenceOrUncertainty: parsed.confidenceOrUncertainty,
          relevantDataReferences: parsed.relevantDataReferences,
          alternativeAction: parsed.alternativeAction,
          assumptions: parsed.assumptions,
          generatedBy: 'llm',
        },
      };
    } catch {
      // fall through to deterministic grounded reply
    }
  }

  // Deterministic grounded chat fallback (never invents metrics)
  const aqi = ctx.environmentalData.usAqi;
  const pm25 = ctx.environmentalData.pm25;
  const q = userMessage.toLowerCase();
  const baseRec = buildDeterministicRecommendation(ctx);

  let answer = `For **${ctx.location.name}**, the latest ${ctx.environmentalData.primaryProvenance} reading (${ctx.dataTimestamps.observationTime}) shows US AQI **${
    aqi ?? 'unavailable'
  }** (${ctx.environmentalData.category})${pm25 !== null ? ` and PM2.5 at **${pm25} µg/m³**` : ''}. `;

  if (q.includes('window') || q.includes('ventilat')) {
    answer +=
      aqi !== null && aqi > 100
        ? `Because outdoor AQI is ${aqi}, keeping windows closed and running indoor filtration is generally preferable right now. If you need fresh air, wait for a lower-AQI window (next 12h forecast low: ${
            ctx.environmentalData.next12hLowestAqi ?? 'not available'
          }) and ventilate briefly.`
        : `Outdoor AQI is ${aqi ?? 'moderate'}, so brief cross-ventilation away from busy roads is reasonable, especially if indoor cooking smoke is present.`;
  } else if (q.includes('mask') || q.includes('commut') || q.includes('school')) {
    answer += `For your **${ctx.userPreferences.commuteMode.replace('_', ' ')}** commute (${ctx.userSchedule.morningCommuteWindow}), ${
      aqi !== null && aqi > 150
        ? 'a well-fitted N95/KF94 respirator is recommended outdoors, and vehicle recirculation mode helps limit cabin intake.'
        : 'reducing time near idling traffic and monitoring sensitive household members is prudent.'
    }`;
  } else if (q.includes('run') || q.includes('exercis') || q.includes('outdoor')) {
    answer +=
      aqi !== null && aqi > 120
        ? `During your ${ctx.userSchedule.outdoorExerciseWindow} window, moving vigorous exercise indoors will reduce inhaled particulate dose compared with exercising outdoors at AQI ${aqi}.`
        : `Moderate outdoor activity is reasonable at AQI ${aqi ?? 'current levels'}, though sensitive individuals should pace exertion.`;
  } else {
    answer += baseRec.recommendation;
  }

  return {
    id: `msg-${Date.now()}`,
    role: 'assistant',
    content: answer,
    timestamp: new Date().toISOString(),
    structured: {
      recommendation: baseRec.recommendation,
      reasoning: baseRec.reasoning,
      confidenceOrUncertainty: `${baseRec.confidenceOrUncertainty} (Running in deterministic public-health mode; configure GEMINI_API_KEY or OPENAI_API_KEY on the server for live LLM dialogue.)`,
      relevantDataReferences: baseRec.relevantDataReferences,
      alternativeAction: baseRec.alternativeAction,
      assumptions: baseRec.assumptions,
      generatedBy: 'deterministic_fallback',
    },
  };
}
