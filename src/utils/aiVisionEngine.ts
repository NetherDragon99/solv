import { get, ref } from 'firebase/database';
import { app, auth, ensureFirebaseAuth, rtdb } from './firebase';

export interface AiRuntimeConfig {
  workerUrl?: string;
  geminiKeys: string[];
  groqKeys: string[];
  openrouterKeys: string[];
  model?: string;
  ocrProxyUrl?: string;
  priceSearchUrl?: string;
}

const DEFAULT_GEMINI_MODELS = [
  'gemini-3-flash-preview',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite-preview',
  'gemini-flash-latest',
];

const DEFAULT_GROQ_VISION_MODELS = ['qwen/qwen3.8-27b'];
const DEFAULT_GROQ_TEXT_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];

const DEFAULT_OPENROUTER_VISION_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'openrouter/free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
];

let cachedRuntimeConfig: { value: AiRuntimeConfig; fetchedAt: number } | null = null;
const groundingRejectedKeys = new Set<string>();

export function isGroundingRejected(): boolean {
  const cfg = cachedRuntimeConfig?.value;
  if (!cfg) return false;
  if (cfg.workerUrl) return false;
  if (cfg.geminiKeys.length === 0) return false;
  return cfg.geminiKeys.every((k) => groundingRejectedKeys.has(k.slice(-6)));
}

export function invalidateAiRuntimeConfigCache(): void {
  cachedRuntimeConfig = null;
}

function collectKeyList(...sources: any[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const pushClean = (raw: string) => {
    const k = raw.trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  };
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src)) {
      src.forEach((item) => {
        if (typeof item === 'string') pushClean(item);
      });
    } else if (typeof src === 'string') {
      src.split(/[,\n;]+/).forEach((part) => pushClean(part));
    }
  }
  return out;
}

function firstNonEmptyString(...candidates: any[]): string | undefined {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return c.trim();
    }
  }
  return undefined;
}

export function resolvePriceSearchEndpoint(
  cfg: Pick<AiRuntimeConfig, 'workerUrl' | 'priceSearchUrl'>
): string | undefined {
  const wUrl = cfg.workerUrl?.trim();
  if (wUrl) {
    return `${wUrl.replace(/\/+$/, '')}/prices`;
  }
  return cfg.priceSearchUrl?.trim() || undefined;
}

export async function loadAiRuntimeConfig(): Promise<AiRuntimeConfig> {
  if (cachedRuntimeConfig && Date.now() - cachedRuntimeConfig.fetchedAt < 60_000) {
    return cachedRuntimeConfig.value;
  }

  const envWorkerUrl = ((import.meta as any).env?.VITE_WORKER_URL as string | undefined)?.trim();
  const envGeminiKey = ((import.meta as any).env?.VITE_GEMINI_API_KEY as string | undefined)?.trim();
  const envGroqKey = ((import.meta as any).env?.VITE_GROQ_API_KEY as string | undefined)?.trim();
  const envOpenRouterKey = ((import.meta as any).env?.VITE_OPENROUTER_API_KEY as string | undefined)?.trim();
  const envPriceUrl = ((import.meta as any).env?.VITE_PRICE_SEARCH_URL as string | undefined)?.trim();

  let localWorkerUrl: string | undefined;
  let localOverrideUrl: string | undefined;
  try {
    localWorkerUrl = localStorage.getItem('mm_worker_url')?.trim() || undefined;
    localOverrideUrl = localStorage.getItem('mm_price_search_url')?.trim() || undefined;
  } catch {}

  let val: any = null;
  try {
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
    await ensureFirebaseAuth();
    const snap = await get(ref(rtdb, 'app_config'));
    if (snap.exists() && snap.val()) {
      val = snap.val();
    }
  } catch {}

  const workerUrl = firstNonEmptyString(
    localWorkerUrl,
    val?.worker_url,
    val?.cloudflare_worker_url,
    val?.ai_worker_url,
    val?.gemini?.workerUrl,
    envWorkerUrl
  );

  const geminiKeys = collectKeyList(
    val?.gemini?.apiKeys,
    val?.gemini_api_keys,
    val?.gemini?.apiKey,
    val?.gemini_api_key,
    envGeminiKey
  );

  const groqKeys = collectKeyList(
    val?.groq?.apiKeys,
    val?.groq?.apiKey,
    val?.groq_api_key,
    envGroqKey
  );

  const openrouterKeys = collectKeyList(
    val?.openrouter?.apiKeys,
    val?.openrouter?.apiKey,
    val?.openrouter_api_key,
    envOpenRouterKey
  );

  const model = firstNonEmptyString(val?.ocr_model, val?.gemini?.ocrModel);
  const ocrProxyUrl = firstNonEmptyString(
    val?.ocr_proxy_url,
    val?.gemini?.ocrProxyUrl,
    val?.gemini?.proxyUrl
  );
  const priceSearchUrl = firstNonEmptyString(
    localOverrideUrl,
    val?.price_search_url,
    val?.gemini?.priceSearchUrl,
    envPriceUrl
  );

  const resolved: AiRuntimeConfig = {
    workerUrl,
    geminiKeys,
    groqKeys,
    openrouterKeys,
    model,
    ocrProxyUrl,
    priceSearchUrl,
  };
  cachedRuntimeConfig = { value: resolved, fetchedAt: Date.now() };
  return resolved;
}

export function parseJsonFromAiText(rawText: string): any {
  let cleaned = String(rawText || '').trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    cleaned = fenced[1].trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned);
}

function createLinkedAbortController(timeoutMs: number, externalSignal?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function callOpenAiCompatibleVision(params: {
  endpoint: string;
  apiKey: string;
  models: string[];
  prompt: string;
  imageBase64?: string;
  mimeType: string;
  extraHeaders?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<any | null> {
  for (const model of params.models) {
    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const { controller, cleanup } = createLinkedAbortController(18000, params.signal);
    try {
      const content: any = params.imageBase64
        ? [
            { type: 'text', text: params.prompt },
            {
              type: 'image_url',
              image_url: { url: `data:${params.mimeType};base64,${params.imageBase64}` },
            },
          ]
        : params.prompt;

      const res = await fetch(params.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.apiKey}`,
          ...(params.extraHeaders || {}),
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [{ role: 'user', content }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) return null;
        continue;
      }
      const data = await res.json();
      const text = String(data?.choices?.[0]?.message?.content || '').trim();
      if (!text) continue;
      return parseJsonFromAiText(text);
    } catch {
      if (params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      continue;
    } finally {
      cleanup();
    }
  }
  return null;
}

export interface MultiProviderVisionResult {
  data: any;
  engineUsed: 'gemini_api' | 'groq_vision' | 'openrouter_vision' | 'cloudflare_ai' | 'firebase_ai';
}

const VALID_ENGINE_USED = new Set<MultiProviderVisionResult['engineUsed']>([
  'gemini_api',
  'groq_vision',
  'openrouter_vision',
  'cloudflare_ai',
  'firebase_ai',
]);

/**
 * Worker-first Vision/JSON cascade with silent legacy fallback:
 *   0. Unified Cloudflare Worker (/vision -> Secrets Gemini/Groq/OpenRouter -> env.AI)
 *   1. Direct RTDB Gemini Keys cascade (when Worker URL is unset or unreachable)
 *   2. Direct RTDB Groq Vision
 *   3. Direct RTDB OpenRouter Free Vision
 *   4. Firebase AI Logic SDK
 */
export async function callMultiProviderVisionJson(params: {
  prompt: string;
  imageBase64?: string;
  mimeType?: string;
  useGrounding?: boolean;
  responseSchema?: any;
  signal?: AbortSignal;
}): Promise<MultiProviderVisionResult> {
  const checkAborted = () => {
    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
  };
  checkAborted();
  const mimeType = params.mimeType || 'image/jpeg';
  const cfg = await loadAiRuntimeConfig();
  checkAborted();
  const models = Array.from(new Set([cfg.model, ...DEFAULT_GEMINI_MODELS].filter(Boolean) as string[]));

  let lastErr: any = null;

  // Priority 0: Unified Cloudflare Worker (/vision) — zero client keys, zero mobile CPU load
  if (cfg.workerUrl) {
    checkAborted();
    const { controller, cleanup } = createLinkedAbortController(28000, params.signal);
    try {
      const endpoint = `${cfg.workerUrl.replace(/\/+$/, '')}/vision`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: params.prompt,
          imageBase64: params.imageBase64,
          mimeType,
          responseSchema: params.responseSchema,
          useGrounding: params.useGrounding,
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.ok && json?.data !== undefined) {
          const engine: MultiProviderVisionResult['engineUsed'] = VALID_ENGINE_USED.has(json.engineUsed)
            ? json.engineUsed
            : 'cloudflare_ai';
          return { data: json.data, engineUsed: engine };
        }
        lastErr = new Error(json?.error || 'Worker vision failed');
      } else {
        lastErr = new Error(`Worker HTTP ${res.status}`);
      }
    } catch (wErr) {
      checkAborted();
      lastErr = wErr;
    } finally {
      cleanup();
    }
  }

  // Silent legacy fallback Tier 1: Gemini REST across RTDB / Env keys
  for (const apiKey of cfg.geminiKeys) {
    checkAborted();
    const keyFingerprint = apiKey.slice(-6);
    const wantGrounding = Boolean(params.useGrounding) && !groundingRejectedKeys.has(keyFingerprint);

    const tryGeminiKey = async (enableGrounding: boolean, modelName: string): Promise<any> => {
      const { controller, cleanup } = createLinkedAbortController(enableGrounding ? 20000 : 16000, params.signal);
      try {
        const parts: any[] = [{ text: params.prompt }];
        if (params.imageBase64) {
          parts.push({ inlineData: { mimeType, data: params.imageBase64 } });
        }
        const generationConfig: Record<string, any> = enableGrounding
          ? { temperature: 0 }
          : { temperature: 0, responseMimeType: 'application/json' };
        if (!enableGrounding && params.responseSchema) {
          generationConfig.responseSchema = params.responseSchema;
        }
        const bodyPayload: Record<string, any> = {
          contents: [{ role: 'user', parts }],
          generationConfig,
        };
        if (enableGrounding) {
          bodyPayload.tools = [{ googleSearch: {} }];
        }
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(bodyPayload),
            signal: controller.signal,
          }
        );
        if (!res.ok) {
          const err: any = new Error(`HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }
        const data = await res.json();
        const rawText = (data?.candidates?.[0]?.content?.parts || [])
          .filter((p: any) => !p?.thought && typeof p?.text === 'string')
          .map((p: any) => String(p.text))
          .join('')
          .trim();
        if (!rawText) throw new Error('Empty response');
        const parsed = parseJsonFromAiText(rawText);
        const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (enableGrounding && Array.isArray(chunks) && parsed && typeof parsed === 'object') {
          parsed._groundingSources = chunks
            .map((c: any) => ({
              title: typeof c?.web?.title === 'string' ? c.web.title : '',
              uri: typeof c?.web?.uri === 'string' ? c.web.uri : '',
            }))
            .filter((x: any) => x.title || x.uri);
        }
        return parsed;
      } finally {
        cleanup();
      }
    };

    let bailKeyToNextKey = false;
    for (const modelName of models) {
      checkAborted();
      if (wantGrounding) {
        try {
          const data = await tryGeminiKey(true, modelName);
          return { data, engineUsed: 'gemini_api' };
        } catch (err: any) {
          checkAborted();
          const st = err?.status;
          if (st === 400 || st === 403 || st === 429 || err?.message?.includes('JSON')) {
            groundingRejectedKeys.add(keyFingerprint);
          }
          lastErr = err;
          if (st === 401) {
            bailKeyToNextKey = true;
            break;
          }
        }
      }
      try {
        const data = await tryGeminiKey(false, modelName);
        return { data, engineUsed: 'gemini_api' };
      } catch (err: any) {
        checkAborted();
        lastErr = err;
        const st = err?.status;
        if (st === 401 || st === 403 || st === 429) {
          bailKeyToNextKey = true;
          break;
        }
      }
    }
    if (bailKeyToNextKey) continue;
  }

  // Silent legacy fallback Tier 2: Groq Vision
  for (const groqKey of cfg.groqKeys) {
    checkAborted();
    const parsed = await callOpenAiCompatibleVision({
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      models: params.imageBase64 ? DEFAULT_GROQ_VISION_MODELS : DEFAULT_GROQ_TEXT_MODELS,
      prompt: params.prompt,
      imageBase64: params.imageBase64,
      mimeType,
      signal: params.signal,
    });
    if (parsed) return { data: parsed, engineUsed: 'groq_vision' };
  }

  // Silent legacy fallback Tier 3: OpenRouter Free Vision Models
  for (const orKey of cfg.openrouterKeys) {
    checkAborted();
    const parsed = await callOpenAiCompatibleVision({
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: orKey,
      models: DEFAULT_OPENROUTER_VISION_MODELS,
      prompt: params.prompt,
      imageBase64: params.imageBase64,
      mimeType,
      extraHeaders: {
        'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : 'https://solv.app',
        'X-Title': 'solv',
      },
      signal: params.signal,
    });
    if (parsed) return { data: parsed, engineUsed: 'openrouter_vision' };
  }

  // Silent legacy fallback Tier 4: Firebase AI Logic SDK
  checkAborted();
  try {
    const { getAI, getGenerativeModel, GoogleAIBackend } = await import('firebase/ai');
    checkAborted();
    const ai = getAI(app, { backend: new GoogleAIBackend() });
    for (const modelName of models.slice(0, 3)) {
      checkAborted();
      try {
        const model = getGenerativeModel(ai, {
          model: modelName,
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        });
        const parts: any[] = [{ text: params.prompt }];
        if (params.imageBase64) {
          parts.push({ inlineData: { mimeType, data: params.imageBase64 } });
        }
        const res = await model.generateContent(parts);
        checkAborted();
        const text = res.response.text()?.trim();
        if (text) {
          return { data: parseJsonFromAiText(text), engineUsed: 'firebase_ai' };
        }
      } catch (fbErr) {
        checkAborted();
        lastErr = fbErr;
      }
    }
  } catch (sdkErr) {
    checkAborted();
    lastErr = lastErr || sdkErr;
  }

  throw lastErr || new Error('All AI vision providers unavailable');
}
