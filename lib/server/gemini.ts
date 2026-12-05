import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AIModelInfo } from '@/types/workflow';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

const GEMINI_4_CAPS = {
  tool_calling: true,
  structured_output: true,
  streaming: true,
  temperature: false, // Gemini 4 series uses thinkingLevel instead of legacy sampling params
  reasoning_effort: true,
  forced_tool_choice: true,
  usage_reporting: true,
  context_window: 1_048_576,
  max_output_tokens: 65_536,
};

const GEMINI_3_CAPS = {
  tool_calling: true,
  structured_output: true,
  streaming: true,
  temperature: false,
  reasoning_effort: true,
  forced_tool_choice: true,
  usage_reporting: true,
  context_window: 1_048_576,
  max_output_tokens: 65_536,
};

const GEMINI_25_CAPS = {
  tool_calling: true,
  structured_output: true,
  streaming: true,
  temperature: true,
  reasoning_effort: false,
  forced_tool_choice: true,
  usage_reporting: true,
  context_window: 1_048_576,
  max_output_tokens: 65_536,
};

const GEMMA_CAPS = {
  tool_calling: true,
  structured_output: true,
  streaming: true,
  temperature: true,
  reasoning_effort: false,
  forced_tool_choice: false,
  usage_reporting: true,
  context_window: 131_072,
  max_output_tokens: 8_192,
};

/**
 * Free-Tier Gemini API models that work with a free Google AI Studio API key
 * (no billing account or paid API credits required).
 */
export const GEMINI_ACTIVE_MODELS: AIModelInfo[] = [
  {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tier: 'free',
    capabilities: GEMINI_4_CAPS,
    verified: 'Free-tier Gemini 4 Flash-class model with tool calling, structured JSON, and Thinking depth.',
    recommended: true,
  },
  {
    provider: 'gemini',
    model: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    tier: 'free',
    capabilities: GEMINI_3_CAPS,
    verified: 'Free-tier ultra-fast Flash-Lite model with high free request limits and tool calling.',
    recommended: false,
  },
  {
    provider: 'gemini',
    model: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash',
    tier: 'free',
    capabilities: GEMINI_3_CAPS,
    verified: 'Free-tier Gemini 3 Flash model for general text generation, extraction, and agent workflows.',
    recommended: false,
  },
  {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    tier: 'free',
    capabilities: GEMINI_25_CAPS,
    verified: 'Standard free-tier Gemini 2.5 Flash model supported on all free Google AI Studio API keys.',
    recommended: false,
  },
  {
    provider: 'gemini',
    model: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    tier: 'free',
    capabilities: GEMINI_25_CAPS,
    verified: 'High-throughput free-tier Gemini 2.5 Flash-Lite model with generous free RPM/RPD limits.',
    recommended: false,
  },
  {
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    tier: 'free',
    capabilities: GEMINI_3_CAPS,
    verified: 'Free-tier Gemini 3.8 Flash model (automatically fails over if rate-limited on your key).',
    recommended: false,
  },
  {
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    tier: 'free',
    capabilities: GEMINI_3_CAPS,
    verified: 'Free-tier lightweight Flash-Lite model (automatically fails over if rate-limited on your key).',
    recommended: false,
  },
  {
    provider: 'gemini',
    model: 'gemma-4-31b-it',
    label: 'Gemma 4 31B',
    tier: 'free',
    capabilities: GEMMA_CAPS,
    verified: 'Free-tier hosted Gemma 4 31B open model available on free Google AI Studio keys.',
    recommended: false,
  },
  {
    provider: 'gemini',
    model: 'gemma-4-26b-a4b-it',
    label: 'Gemma 4 26B',
    tier: 'free',
    capabilities: GEMMA_CAPS,
    verified: 'Free-tier hosted Gemma 4 26B MoE open model with fast latency on free API keys.',
    recommended: false,
  },
];

/**
 * Ordered chain of verified free-tier models tried automatically when a node's selected model
 * hits a per-model HTTP 429 quota limit or HTTP 404 on the user's free Google AI Studio key.
 */
export const FREE_TIER_FAILOVER_CHAIN: string[] = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemma-4-31b-it',
];

// Only remap retired / prohibited 1.5 and 2.0 legacy aliases to our verified default model.
const LEGACY_MODEL_MAP: Record<string, string> = {
  'gemini-1.5-flash': 'gemini-4-hydrogen',
  'gemini-1.5-pro': 'gemini-4-hydrogen',
  'gemini-2.0-flash': 'gemini-4-hydrogen',
  'gemini-2.0-pro': 'gemini-4-hydrogen',
  'gemini-2.0-flash-thinking': 'gemini-4-hydrogen',
  'gemini-pro': 'gemini-4-hydrogen',
};

/** Resolve any configured or legacy model string to an active working Gemini model ID. */
export function resolveActiveGeminiModel(model?: string | null): string {
  const m = (model || '').trim();
  if (!m) return DEFAULT_GEMINI_MODEL;
  return LEGACY_MODEL_MAP[m.toLowerCase()] || m;
}

export function isGemini4Series(modelId: string): boolean {
  return modelId.startsWith('gemini-4-');
}

export function isGemini3Series(modelId: string): boolean {
  return modelId.startsWith('gemini-3');
}

export function supportsThinkingLevel(modelId: string): boolean {
  return isGemini4Series(modelId) || isGemini3Series(modelId);
}

/** Shared server-side GoogleGenAI client with required aistudio-build User-Agent header. */
export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/**
 * Safely map a user-selected thinking/reasoning level string to a valid ThinkingLevel enum
 * compatible with the chosen model.
 * - Gemini 2.5 & Gemma models: omits `thinkingLevel` so API never rejects `thinkingConfig`.
 * - Gemini 4 series: LOW / MEDIUM / HIGH (+ XHIGH on hydrogen).
 * - Gemini 3.x series: MINIMAL / LOW / MEDIUM / HIGH.
 */
export function resolveThinkingConfig(
  modelId: string,
  level?: string | null,
): { thinkingLevel: ThinkingLevel } | undefined {
  if (!supportsThinkingLevel(modelId)) return undefined;

  const raw = (level || '').trim().toUpperCase();
  if (!raw || raw === 'AUTO' || raw === 'DEFAULT') return undefined;

  if (isGemini4Series(modelId)) {
    if (raw === 'XHIGH' && (modelId === 'gemini-4-hydrogen' || modelId === 'gemini-4-neon')) {
      return { thinkingLevel: ThinkingLevel.XHIGH };
    }
    if (raw === 'HIGH' || raw === 'XHIGH') return { thinkingLevel: ThinkingLevel.HIGH };
    if (raw === 'MEDIUM') return { thinkingLevel: ThinkingLevel.MEDIUM };
    if (raw === 'LOW' || raw === 'MINIMAL') return { thinkingLevel: ThinkingLevel.LOW };
    return undefined;
  }

  // Gemini 3.x series
  if (raw === 'MINIMAL') return { thinkingLevel: ThinkingLevel.MINIMAL };
  if (raw === 'LOW') return { thinkingLevel: ThinkingLevel.LOW };
  if (raw === 'MEDIUM') return { thinkingLevel: ThinkingLevel.MEDIUM };
  if (raw === 'HIGH' || raw === 'XHIGH') return { thinkingLevel: ThinkingLevel.HIGH };
  return undefined;
}

function isFailoverEligibleError(err: unknown): boolean {
  const raw = String((err as any)?.message || err || '').toLowerCase();
  const status = Number((err as any)?.status || (err as any)?.code || 0);
  // Do NOT fail over on an invalid API key (401/403 API_KEY_INVALID)
  if (raw.includes('api_key_invalid') || raw.includes('api key not valid')) {
    return false;
  }
  return (
    status === 429 ||
    status === 404 ||
    status === 400 ||
    status === 503 ||
    status === 500 ||
    raw.includes('429') ||
    raw.includes('resource_exhausted') ||
    raw.includes('exceeded your current quota') ||
    raw.includes('404') ||
    raw.includes('not_found') ||
    raw.includes('is not found') ||
    raw.includes('not supported') ||
    raw.includes('503') ||
    raw.includes('unavailable') ||
    raw.includes('overloaded') ||
    raw.includes('invalid_argument')
  );
}

/**
 * Execute `ai.models.generateContent` with automatic free-tier failover:
 * 1. Tries the requested model first.
 * 2. If `googleSearch` grounding is enabled and triggers a free-tier search quota 429 or schema conflict 400,
 *    retries the call without `googleSearch` grounding so the node still completes.
 * 3. If the model returns 429 (rate limit / 0 free-tier quota on that specific model ID), 404, or 503,
 *    automatically steps through `FREE_TIER_FAILOVER_CHAIN` using the same API key until a working free-tier
 *    model succeeds.
 */
export async function generateContentWithFailover(params: {
  apiKey: string;
  model?: string | null;
  contents: any;
  config?: Record<string, any>;
  thinkingLevel?: string | null;
  onFailover?: (fromModel: string, toModel: string, reason: string) => void;
}): Promise<{ response: any; modelUsed: string; searchStripped: boolean }> {
  const ai = createGeminiClient(params.apiKey);
  const primaryModel = resolveActiveGeminiModel(params.model);
  const candidates: string[] = [primaryModel];
  for (const fb of FREE_TIER_FAILOVER_CHAIN) {
    if (!candidates.includes(fb)) candidates.push(fb);
  }

  const baseConfig: Record<string, any> = params.config ? { ...params.config } : {};
  const hadGoogleSearch =
    Array.isArray(baseConfig.tools) && baseConfig.tools.some((t: any) => t && 'googleSearch' in t);

  let lastErr: any = null;
  let searchStripped = false;

  for (let idx = 0; idx < candidates.length; idx++) {
    const candidateModel = candidates[idx];
    const candidateConfig: Record<string, any> = { ...baseConfig };

    // Apply model-appropriate thinkingConfig (or omit for 2.5 / Gemma models)
    const tc = resolveThinkingConfig(candidateModel, params.thinkingLevel || 'LOW');
    if (tc) {
      candidateConfig.thinkingConfig = tc;
    } else {
      delete candidateConfig.thinkingConfig;
    }

    // If an earlier attempt already stripped googleSearch (or if we are on a fallback model with JSON responseSchema),
    // omit googleSearch so search-grounding rate limits / JSON schema conflicts don't block completion.
    if (searchStripped && Array.isArray(candidateConfig.tools)) {
      const remainingTools = candidateConfig.tools.filter((t: any) => !t || !('googleSearch' in t));
      if (remainingTools.length > 0) candidateConfig.tools = remainingTools;
      else delete candidateConfig.tools;
    }

    try {
      const response = await ai.models.generateContent({
        model: candidateModel,
        contents: params.contents,
        config: Object.keys(candidateConfig).length > 0 ? candidateConfig : undefined,
      });
      return { response, modelUsed: candidateModel, searchStripped };
    } catch (err: any) {
      lastErr = err;

      // If googleSearch was enabled on this attempt, immediately retry the SAME model without googleSearch
      if (hadGoogleSearch && !searchStripped && isFailoverEligibleError(err)) {
        searchStripped = true;
        const noSearchConfig: Record<string, any> = { ...candidateConfig };
        if (Array.isArray(noSearchConfig.tools)) {
          const remainingTools = noSearchConfig.tools.filter((t: any) => !t || !('googleSearch' in t));
          if (remainingTools.length > 0) noSearchConfig.tools = remainingTools;
          else delete noSearchConfig.tools;
        }
        try {
          const retryRes = await ai.models.generateContent({
            model: candidateModel,
            contents: params.contents,
            config: Object.keys(noSearchConfig).length > 0 ? noSearchConfig : undefined,
          });
          return { response: retryRes, modelUsed: candidateModel, searchStripped: true };
        } catch (retryErr: any) {
          lastErr = retryErr;
        }
      }

      if (!isFailoverEligibleError(lastErr)) {
        break;
      }

      const nextModel = candidates[idx + 1];
      if (nextModel && params.onFailover) {
        params.onFailover(candidateModel, nextModel, String(lastErr?.message || lastErr || '').slice(0, 160));
      }
    }
  }

  throw lastErr || new Error('Gemini request failed.');
}

/**
 * Convert raw Gemini SDK JSON errors (such as HTTP 429 RESOURCE_EXHAUSTED, 404 NOT_FOUND,
 * 401/403 auth errors, or 503 UNAVAILABLE) into concise, user-actionable messages.
 */
export function formatGeminiError(err: unknown, modelId?: string): string {
  const raw = String((err as any)?.message || err || 'Unknown Gemini API error').trim();
  let code: number | undefined;
  let status = '';
  let detail = raw;

  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      const inner = parsed?.error || parsed;
      if (typeof inner?.code === 'number') code = inner.code;
      if (typeof inner?.status === 'string') status = inner.status;
      if (typeof inner?.message === 'string' && inner.message) detail = inner.message;
    } catch {
      // keep raw message
    }
  }

  const lower = `${status} ${detail} ${raw}`.toLowerCase();
  const modelLabel = modelId ? `"${modelId}"` : 'this Gemini model';

  if (code === 429 || lower.includes('resource_exhausted') || lower.includes('exceeded your current quota')) {
    return `Free-tier rate limit or quota reached on ${modelLabel} (HTTP 429). Wait ~30 seconds for per-minute free rate limits to reset, or select Gemini 4 Hydrogen / Gemini 2.5 Flash-Lite in the Model dropdown.`;
  }
  if (code === 404 || lower.includes('not_found') || lower.includes('is not found')) {
    return `Model ${modelLabel} is not enabled for this API key (HTTP 404). Select Gemini 4 Hydrogen or Gemini 2.5 Flash in the Model dropdown.`;
  }
  if (code === 401 || code === 403 || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return `Gemini API key rejected for ${modelLabel} (HTTP ${code || 403}). Check or re-save your Gemini API key in Credentials.`;
  }
  if (code === 503 || lower.includes('unavailable') || lower.includes('overloaded')) {
    return `Gemini service is temporarily overloaded for ${modelLabel} (HTTP 503). Retry shortly or select another free-tier model.`;
  }

  return detail.length > 280 ? `${detail.slice(0, 277)}…` : detail;
}

const TYPE_MAP: Record<string, Type> = {
  string: Type.STRING,
  number: Type.NUMBER,
  integer: Type.INTEGER,
  boolean: Type.BOOLEAN,
  array: Type.ARRAY,
  object: Type.OBJECT,
  null: Type.NULL,
};

/**
 * Normalize standard JSON Schema objects (with lowercase "string"/"object" types and extra keywords)
 * into the @google/genai Schema format expected by responseSchema and FunctionDeclaration.parameters.
 */
export function toGenAiSchema(schema: any): any {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return undefined;
  const out: Record<string, any> = {};

  if (typeof schema.type === 'string') {
    out.type = TYPE_MAP[schema.type.toLowerCase()] || schema.type.toUpperCase();
  } else if (Array.isArray(schema.type)) {
    const primary = schema.type.find((t: string) => t !== 'null') || 'string';
    out.type = TYPE_MAP[String(primary).toLowerCase()] || Type.STRING;
    if (schema.type.includes('null')) out.nullable = true;
  }

  if (typeof schema.description === 'string' && schema.description) {
    out.description = schema.description;
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    out.enum = schema.enum.map((v: any) => String(v));
  }
  if (schema.nullable === true) {
    out.nullable = true;
  }
  if (schema.properties && typeof schema.properties === 'object') {
    const props: Record<string, any> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      const converted = toGenAiSchema(v);
      if (converted) props[k] = converted;
    }
    if (Object.keys(props).length > 0) {
      out.properties = props;
      if (!out.type) out.type = Type.OBJECT;
    }
  }
  if (Array.isArray(schema.required) && schema.required.length > 0) {
    out.required = schema.required.filter((r: any) => typeof r === 'string');
  }
  if (schema.items) {
    out.items = toGenAiSchema(schema.items) || { type: Type.STRING };
    if (!out.type) out.type = Type.ARRAY;
  }

  // Gemini rejects empty OBJECT schemas without properties — ensure at least a fallback if empty
  if (out.type === Type.OBJECT && (!out.properties || Object.keys(out.properties).length === 0)) {
    out.properties = {
      value: { type: Type.STRING, description: 'Parameter value' },
    };
  }

  return out;
}

/** Verify a Gemini model live with a fast ping call (with automatic free-tier failover) and return latency + usage + response. */
export async function testGeminiModelLive(
  apiKey: string,
  model?: string | null,
  thinkingLevel?: string | null,
): Promise<{
  ok: boolean;
  model: string;
  reply?: string;
  latency_ms: number;
  usage?: Record<string, any>;
  error?: string;
}> {
  const requestedModel = resolveActiveGeminiModel(model);
  const started = Date.now();
  try {
    const { response, modelUsed } = await generateContentWithFailover({
      apiKey,
      model: requestedModel,
      contents: 'Reply with exactly: OK',
      thinkingLevel: thinkingLevel || 'LOW',
    });
    return {
      ok: true,
      model: modelUsed,
      reply: (response.text || '').trim(),
      latency_ms: Date.now() - started,
      usage: (response.usageMetadata as Record<string, any>) || {},
    };
  } catch (err: any) {
    return {
      ok: false,
      model: requestedModel,
      latency_ms: Date.now() - started,
      error: formatGeminiError(err, requestedModel),
    };
  }
}
