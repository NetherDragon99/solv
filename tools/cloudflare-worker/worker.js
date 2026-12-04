/**
 * solv — Unified Cloudflare Worker Backend (Vision AI Cascade + Egyptian Price Search & Barcode Relay)
 * Version: 1.0.0
 *
 * Routes:
 *   GET  / or /health -> Service & configured provider status
 *   POST /vision      -> Multi-provider Vision/JSON cascade:
 *                        1. GEMINI_API_KEYS / GEMINI_API_KEY (Secrets)
 *                        2. GROQ_API_KEYS / GROQ_API_KEY (Secrets)
 *                        3. OPENROUTER_API_KEYS / OPENROUTER_API_KEY (Secrets)
 *                        4. env.AI (Built-in Cloudflare Workers AI — 10,000 neurons/day free)
 *   POST /prices      -> Multi-source Egyptian retail price & barcode resolver
 *   GET  /prices      -> Query single item via ?q=...&barcode=...
 */

const WORKER_VERSION = '1.3.0';
const CACHE_TTL_SECONDS = 3600;

const DEFAULT_ALLOWED_ORIGINS = [
  'https://netherdragon99.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

const DEFAULT_GEMINI_MODELS = [
  'gemini-3-flash-preview',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite-preview',
  'gemini-flash-latest',
];
const DEFAULT_GROQ_VISION_MODELS = ['qwen/qwen3.8-27b'];
const DEFAULT_GROQ_TEXT_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
const DEFAULT_OPENROUTER_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'openrouter/free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
];

function collectKeys(...sources) {
  const out = [];
  const seen = new Set();
  for (const src of sources) {
    if (!src) continue;
    const parts = Array.isArray(src) ? src : String(src).split(/[,\n;]+/);
    for (const part of parts) {
      const k = String(part || '').trim();
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
  }
  return out;
}

function getAllowedOriginSet(env) {
  const list = [...DEFAULT_ALLOWED_ORIGINS];
  if (env && env.ALLOWED_ORIGINS) {
    for (const o of String(env.ALLOWED_ORIGINS).split(/[,\s]+/)) {
      const trimmed = o.trim().replace(/\/+$/, '');
      if (trimmed) list.push(trimmed);
    }
  }
  return new Set(list);
}

function resolveOriginCheck(request, env) {
  const rawOrigin = request.headers.get('Origin');
  if (!rawOrigin) {
    return { allowed: true, allowOriginHeader: '*' };
  }
  if (env && String(env.ALLOW_ALL_ORIGINS).toLowerCase() === 'true') {
    return { allowed: true, allowOriginHeader: rawOrigin };
  }
  const normalized = rawOrigin.trim().replace(/\/+$/, '');
  const allowedSet = getAllowedOriginSet(env);
  if (allowedSet.has(normalized)) {
    return { allowed: true, allowOriginHeader: normalized };
  }
  return { allowed: false, allowOriginHeader: '' };
}

function buildCorsHeaders(allowOriginHeader) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
  if (allowOriginHeader) {
    headers['Access-Control-Allow-Origin'] = allowOriginHeader;
  }
  return headers;
}

function jsonResponse(obj, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

function parseJsonFromAiText(rawText) {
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

function base64ToBytes(base64) {
  const bin = atob(String(base64 || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// Vision AI Cascade (/vision)
// ============================================================================

async function tryGeminiCascade(keys, { prompt, imageBase64, mimeType, responseSchema, useGrounding, modelOverride }) {
  const modelList = modelOverride ? [modelOverride] : DEFAULT_GEMINI_MODELS;
  let lastErr = null;
  for (const apiKey of keys) {
    let groundingRejected = false;
    for (const modelName of modelList) {
      const attemptModes = useGrounding && !groundingRejected ? [true, false] : [false];
      let moveToNextKey = false;

      for (const enableGrounding of attemptModes) {
        try {
          const parts = [{ text: prompt }];
          if (imageBase64) {
            parts.push({ inlineData: { mimeType, data: imageBase64 } });
          }
          const generationConfig = enableGrounding
            ? { temperature: 0 }
            : { temperature: 0, responseMimeType: 'application/json' };
          if (!enableGrounding && responseSchema) {
            generationConfig.responseSchema = responseSchema;
          }
          const bodyPayload = {
            contents: [{ role: 'user', parts }],
            generationConfig,
          };
          if (enableGrounding) {
            bodyPayload.tools = [{ googleSearch: {} }];
          }

          const res = await fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
              },
              body: JSON.stringify(bodyPayload),
            },
            enableGrounding ? 20000 : 16000
          );

          if (!res.ok) {
            const err = new Error(`Gemini HTTP ${res.status}`);
            err.status = res.status;
            throw err;
          }

          const json = await res.json();
          const rawText = (json?.candidates?.[0]?.content?.parts || [])
            .filter((p) => !p?.thought && typeof p?.text === 'string')
            .map((p) => String(p.text))
            .join('')
            .trim();
          if (!rawText) throw new Error('Gemini returned empty text');
          const parsedData = parseJsonFromAiText(rawText);
          if (enableGrounding && parsedData && typeof parsedData === 'object') {
            const chunks = json?.candidates?.[0]?.groundingMetadata?.groundingChunks;
            if (Array.isArray(chunks)) {
              parsedData._groundingSources = chunks
                .map((c) => c?.web?.uri || c?.web?.title || '')
                .filter(Boolean)
                .slice(0, 6);
            }
          }
          return { data: parsedData, engineUsed: 'gemini_api', modelUsed: modelName };
        } catch (err) {
          lastErr = err;
          const st = err?.status;
          if (enableGrounding && (st === 400 || st === 403 || st === 429 || String(err?.message).includes('JSON'))) {
            groundingRejected = true;
            continue;
          }
          if (st === 401 || st === 403 || st === 429) {
            moveToNextKey = true;
            break;
          }
        }
      }
      if (moveToNextKey) break;
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

async function discoverOpenRouterFreeVisionModels() {
  const cacheReq = new Request('https://solv-cache.internal/openrouter-free-vision-v1');
  try {
    const cached = await caches.default.match(cacheReq);
    if (cached) {
      const parsed = await cached.json();
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  try {
    const res = await fetchWithTimeout('https://openrouter.ai/api/v1/models', {}, 8000);
    if (!res.ok) return [];
    const json = await res.json();
    const list = (json?.data || [])
      .filter(
        (m) =>
          String(m?.id || '').endsWith(':free') &&
          Array.isArray(m?.architecture?.input_modalities) &&
          m.architecture.input_modalities.includes('image')
      )
      .map((m) => String(m.id))
      .slice(0, 6);
    if (list.length > 0) {
      try {
        await caches.default.put(
          cacheReq,
          new Response(JSON.stringify(list), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=21600' },
          })
        );
      } catch {}
    }
    return list;
  } catch {
    return [];
  }
}

async function tryOpenAiCompatibleVision({ endpoint, apiKey, models, prompt, imageBase64, mimeType, extraHeaders }) {
  let lastErr = null;
  for (const model of models) {
    try {
      const content = imageBase64
        ? [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
          ]
        : prompt;

      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            ...(extraHeaders || {}),
          },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [{ role: 'user', content }],
          }),
        },
        18000
      );

      if (!res.ok) {
        let errDetail = '';
        try {
          const errTxt = await res.text();
          errDetail = errTxt.slice(0, 140);
        } catch {}
        lastErr = new Error(`Provider HTTP ${res.status} (${model})${errDetail ? ': ' + errDetail : ''}`);
        if (res.status === 401 || res.status === 403) break;
        continue;
      }

      const data = await res.json();
      const text = String(data?.choices?.[0]?.message?.content || '').trim();
      if (!text) continue;
      return { data: parseJsonFromAiText(text), modelUsed: model };
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

function extractWorkersAiText(res) {
  if (!res) return '';
  if (typeof res === 'string') return res.trim();
  if (typeof res.response === 'string') return res.response.trim();
  const choiceContent = res?.choices?.[0]?.message?.content;
  if (typeof choiceContent === 'string') return choiceContent.trim();
  return '';
}

async function tryWorkersAiCascade(env, { prompt, imageBase64, mimeType, modelOverride }) {
  if (!env || !env.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding (AI) is not configured');
  }

  const strictJsonPrompt = `${prompt}\n\nIMPORTANT: Output valid JSON object ONLY, no markdown commentary.`;
  let lastErr = null;

  if (imageBase64) {
    const messagesPayload = [
      {
        role: 'user',
        content: [
          { type: 'text', text: strictJsonPrompt },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
        ],
      },
    ];

    const primaryVisionModel = modelOverride || '@cf/meta/llama-4-scout-17b-16e-instruct';
    // 1. Primary built-in Vision model: Llama 4 Scout (or requested modelOverride)
    if (!modelOverride || modelOverride !== '@cf/meta/llama-3.2-11b-vision-instruct') {
      try {
        const res = await env.AI.run(primaryVisionModel, {
          messages: messagesPayload,
          temperature: 0,
          max_tokens: 1400,
        });
        const text = extractWorkersAiText(res);
        if (text) {
          return { data: parseJsonFromAiText(text), engineUsed: 'cloudflare_ai', modelUsed: primaryVisionModel };
        }
      } catch (err) {
        lastErr = err;
        if (modelOverride) throw lastErr;
      }
    }

    // 2. Fallback built-in Vision model: Llama 3.2 11B Vision Instruct (handles license agree or array image format)
    const fallbackModel = '@cf/meta/llama-3.2-11b-vision-instruct';
    try {
      const res = await env.AI.run(fallbackModel, {
        messages: messagesPayload,
        temperature: 0,
        max_tokens: 1400,
      });
      const text = extractWorkersAiText(res);
      if (text) return { data: parseJsonFromAiText(text), engineUsed: 'cloudflare_ai', modelUsed: fallbackModel };
    } catch (err) {
      lastErr = err;
      const errMsg = String(err?.message || err || '').toLowerCase();
      if (errMsg.includes('agree') || errMsg.includes('license')) {
        try {
          await env.AI.run(fallbackModel, { prompt: 'agree' }).catch(() => {});
          const retryRes = await env.AI.run(fallbackModel, {
            messages: messagesPayload,
            temperature: 0,
            max_tokens: 1400,
          });
          const retryText = extractWorkersAiText(retryRes);
          if (retryText) {
            return { data: parseJsonFromAiText(retryText), engineUsed: 'cloudflare_ai', modelUsed: fallbackModel };
          }
        } catch (retryErr) {
          lastErr = retryErr;
        }
      }

      try {
        const resBytes = await env.AI.run(fallbackModel, {
          prompt: strictJsonPrompt,
          image: Array.from(base64ToBytes(imageBase64)),
          max_tokens: 1400,
        });
        const textBytes = extractWorkersAiText(resBytes);
        if (textBytes) {
          return { data: parseJsonFromAiText(textBytes), engineUsed: 'cloudflare_ai', modelUsed: fallbackModel };
        }
      } catch (bytesErr) {
        lastErr = bytesErr;
      }
    }
  } else {
    const textModels = modelOverride
      ? [modelOverride]
      : ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct-fast'];
    for (const modelName of textModels) {
      try {
        const res = await env.AI.run(modelName, {
          messages: [{ role: 'user', content: strictJsonPrompt }],
          temperature: 0,
          max_tokens: 1400,
        });
        const text = extractWorkersAiText(res);
        if (text) return { data: parseJsonFromAiText(text), engineUsed: 'cloudflare_ai', modelUsed: modelName };
      } catch (err) {
        lastErr = err;
      }
    }
  }

  throw lastErr || new Error('Workers AI failed');
}

async function handleVisionRoute(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body' }, 400, corsHeaders);
  }

  const prompt = String(body?.prompt || '').trim();
  const imageBase64 =
    typeof body?.imageBase64 === 'string' && body.imageBase64.trim()
      ? body.imageBase64.trim()
      : undefined;
  const mimeType = String(body?.mimeType || 'image/jpeg').trim();
  const responseSchema = body?.responseSchema;
  const useGrounding = Boolean(body?.useGrounding);
  const requestedProvider = String(body?.provider || '').trim().toLowerCase();
  const requestedModel = typeof body?.model === 'string' && body.model.trim() ? body.model.trim() : undefined;

  if (!prompt) {
    return jsonResponse({ ok: false, error: 'Missing prompt' }, 400, corsHeaders);
  }

  const geminiKeys = collectKeys(env.GEMINI_API_KEYS, env.GEMINI_API_KEY);
  const groqKeys = collectKeys(env.GROQ_API_KEYS, env.GROQ_API_KEY);
  const openrouterKeys = collectKeys(env.OPENROUTER_API_KEYS, env.OPENROUTER_API_KEY);

  const allowProvider = (name) => !requestedProvider || requestedProvider === name;
  let lastErrorMsg = 'No AI vision providers succeeded';

  // Priority 1: Gemini Secrets
  if (allowProvider('gemini') && geminiKeys.length > 0) {
    try {
      const hit = await tryGeminiCascade(geminiKeys, {
        prompt,
        imageBase64,
        mimeType,
        responseSchema,
        useGrounding,
        modelOverride: requestedModel,
      });
      if (hit) return jsonResponse({ ok: true, ...hit }, 200, corsHeaders);
    } catch (err) {
      lastErrorMsg = String(err?.message || err);
    }
  }

  // Priority 2: Groq Secrets (vision-capable qwen3.8-27b for images, ultra-fast gpt-oss for text)
  if (allowProvider('groq')) {
    const groqModels = requestedModel
      ? [requestedModel]
      : imageBase64
      ? DEFAULT_GROQ_VISION_MODELS
      : DEFAULT_GROQ_TEXT_MODELS;
    for (const groqKey of groqKeys) {
      try {
        const hit = await tryOpenAiCompatibleVision({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: groqKey,
          models: groqModels,
          prompt,
          imageBase64,
          mimeType,
        });
        if (hit) {
          return jsonResponse({ ok: true, engineUsed: 'groq_vision', ...hit }, 200, corsHeaders);
        }
      } catch (err) {
        lastErrorMsg = String(err?.message || err);
      }
    }
  }

  // Priority 3: OpenRouter Secrets (with automatic live :free vision model discovery fallback)
  if (allowProvider('openrouter') && openrouterKeys.length > 0) {
    const baseOrModels = requestedModel ? [requestedModel] : DEFAULT_OPENROUTER_MODELS;
    const orExtraHeaders = {
      'HTTP-Referer': request.headers.get('Origin') || 'https://netherdragon99.github.io',
      'X-Title': 'solv',
    };
    for (const orKey of openrouterKeys) {
      try {
        const hit = await tryOpenAiCompatibleVision({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: orKey,
          models: baseOrModels,
          prompt,
          imageBase64,
          mimeType,
          extraHeaders: orExtraHeaders,
        });
        if (hit) {
          return jsonResponse({ ok: true, engineUsed: 'openrouter_vision', ...hit }, 200, corsHeaders);
        }
      } catch (err) {
        lastErrorMsg = String(err?.message || err);
        if (!requestedModel && !String(lastErrorMsg).includes('HTTP 401')) {
          const discovered = (await discoverOpenRouterFreeVisionModels()).filter(
            (m) => !baseOrModels.includes(m)
          );
          if (discovered.length > 0) {
            try {
              const hit2 = await tryOpenAiCompatibleVision({
                endpoint: 'https://openrouter.ai/api/v1/chat/completions',
                apiKey: orKey,
                models: discovered,
                prompt,
                imageBase64,
                mimeType,
                extraHeaders: orExtraHeaders,
              });
              if (hit2) {
                return jsonResponse({ ok: true, engineUsed: 'openrouter_vision', ...hit2 }, 200, corsHeaders);
              }
            } catch (err2) {
              lastErrorMsg = String(err2?.message || err2);
            }
          }
        }
      }
    }
  }

  // Priority 4: Built-in Cloudflare Workers AI binding (env.AI — no external keys required!)
  if (allowProvider('workers_ai') && env && env.AI) {
    try {
      const hit = await tryWorkersAiCascade(env, {
        prompt,
        imageBase64,
        mimeType,
        modelOverride: requestedModel,
      });
      if (hit) return jsonResponse({ ok: true, ...hit }, 200, corsHeaders);
    } catch (err) {
      lastErrorMsg = String(err?.message || err);
    }
  }

  return jsonResponse({ ok: false, error: lastErrorMsg }, 502, corsHeaders);
}

// ============================================================================
// Egyptian Price Search & Barcode Resolver (/prices) — Ported from v3.0.0 Relay
// ============================================================================

function makeBrowserHeaders() {
  return {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
  };
}

function makeJsonHeaders() {
  return {
    'User-Agent': 'solv-finance-app/1.0',
    Accept: 'application/json',
  };
}

function normalizeArabicDigits(s) {
  return String(s || '').replace(/[\u0660-\u0669]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660)
  );
}

function extractSizeFromText(text) {
  const m = normalizeArabicDigits(text).match(
    /(\d+(?:\.\d+)?)\s*(?:مل|ml|ملي|لتر|l|جم|g|كجم|kg)/i
  );
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? n : 0;
}

function extractDomain(url) {
  const m = String(url || '').match(/^https?:\/\/([^/?#]+)/i);
  return m ? m[1].replace(/^www\./i, '') : '';
}

function decodeBase64UrlUtf8(input) {
  let s = String(input || '').replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4 !== 0) {
    s += '=';
  }
  try {
    const bytes = base64ToBytes(s);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function decodeBingTrackingUrl(href) {
  const cleanHref = String(href || '').replace(/&amp;/gi, '&');
  if (!cleanHref.includes('bing.com/ck/a')) {
    return cleanHref;
  }
  const m = cleanHref.match(/[?&]u=([^&]+)/i);
  if (!m || !m[1]) return cleanHref;
  let uVal;
  try {
    uVal = decodeURIComponent(m[1]);
  } catch {
    uVal = m[1];
  }
  if (uVal.startsWith('a1')) {
    const decoded = decodeBase64UrlUtf8(uVal.slice(2));
    if (decoded && /^https?:\/\//i.test(decoded)) {
      return decoded;
    }
  } else if (/^https?:\/\//i.test(uVal)) {
    return uVal;
  }
  return cleanHref;
}

function stripHtmlTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function tierWeight(tier) {
  if (tier === 'open_prices') return 0;
  if (tier === 'official_pharmacy') return 1;
  if (tier === 'official_hypermarket') return 2;
  if (tier === 'authorized_retail') return 3;
  if (tier === 'price_aggregator') return 4;
  if (tier === 'marketplace') return 5;
  return 6;
}

function classifyStoreDomain(urlOrText) {
  const u = String(urlOrText || '').toLowerCase();
  if (u.includes('openfoodfacts') || u.includes('openbeautyfacts')) return 'open_prices';
  if (
    u.includes('dwaprices') ||
    u.includes('chefaa') ||
    u.includes('elezaby') ||
    u.includes('seif-online') ||
    u.includes('dawaya') ||
    u.includes('vezeeta')
  ) {
    return 'official_pharmacy';
  }
  if (
    u.includes('carrefouregypt') ||
    u.includes('hyperone') ||
    u.includes('spinneys') ||
    u.includes('kazyon') ||
    u.includes('bim') ||
    u.includes('seoudi') ||
    u.includes('fathalla') ||
    u.includes('metro-markets') ||
    u.includes('gourmet') ||
    u.includes('freshfood') ||
    u.includes('pandaclick') ||
    u.includes('ragab')
  ) {
    return 'official_hypermarket';
  }
  if (
    u.includes('btech') ||
    u.includes('2b.com.eg') ||
    u.includes('mazaya') ||
    u.includes('faces') ||
    u.includes('sephora') ||
    u.includes('tradeline') ||
    u.includes('dream2000') ||
    u.includes('dubaiphone') ||
    (!u.includes('dubizzle') && u.includes('samsung.com/eg'))
  ) {
    return 'authorized_retail';
  }
  if (u.includes('kanbkam') || u.includes('pricena')) {
    return 'price_aggregator';
  }
  if (
    u.includes('amazon') ||
    u.includes('noon') ||
    u.includes('jumia') ||
    u.includes('talabat') ||
    u.includes('breadfast') ||
    u.includes('instashop') ||
    u.includes('rabbit') ||
    u.includes('upcitemdb')
  ) {
    return 'marketplace';
  }
  return 'general';
}

function isDecantOrCloneNoise(combinedLower, queryLower, sizeNum, itemKind) {
  if (itemKind && itemKind !== 'product') return false;
  const queryAllowsSample =
    /(decant|sample|tester|mini|clone|inspired|تقسيم|عينة|تستر|محاكاة|مستوحى|تركيب|كوبي|تقليد|5\s*مل|10\s*مل|\b5ml\b|\b10ml\b)/i.test(
      queryLower
    );
  if (queryAllowsSample) return false;

  if (
    /(تقسيم|عينات|عينة|تستر\s*عطر|محاكاة|مستوحى\s*من|تركيب\s*عطر|كوبي|فرست\s*كوبي|هاي\s*كوبي|تقليد|بديل\s*ارخص|decant|vial|sample\s*size|inspired\s*by|high\s*copy)/i.test(
      combinedLower
    )
  ) {
    return true;
  }

  if (sizeNum >= 25 && /\b(2|3|5|8|10|12|15)\s*(ml|مل)\b/i.test(combinedLower)) {
    return true;
  }
  return false;
}

function isMultipackOrOfferNoise(combinedLower, queryLower, packagingType) {
  if (packagingType && packagingType !== 'unit') return false;
  const qNorm = normalizeArabicDigits(queryLower);
  const cNorm = normalizeArabicDigits(combinedLower);
  const queryAllowsPackOrOffer =
    /(كرتونة|كرتون|باكتة|باكت|عبوة\s*من|مجموعة|عرض|جملة|شدة|قطعتين|عبوتين|علبتين|باكيتين|pack\s*of|box\s*of|carton|bundle|combo|multipack|offer|\b\d+\s*(?:pcs|pieces|قطع|قطعة)\b|[x×]\s*\d+)/i.test(
      qNorm
    );
  if (queryAllowsPackOrOffer) return false;

  if (
    /(كرتونة|كرتونه|باكتة|باكته|دستة|دسته|بالجملة|جملة|شدة|شريط|عبوة\s*متعددة|عبوه\s*متعدده|عبوات\s*متعددة|عبوات\s*متعدده|متعددة\s*العبوات|عبوة\s*من\s*(?:قطعتين|عبوتين|علبتين|باكيتين|باكتين|\d+)|عبوه\s*من\s*(?:قطعتين|عبوتين|علبتين|باكيتين|باكتين|\d+)|مجموعة\s*من\s*(?:قطعتين|عبوتين|علبتين|\d+)|(?:^|[\s\-–—()،,/])(?:كرتون|باكت|قطعتين|عبوتين|علبتين|باكيتين|باكتين)(?=$|[\s\-–—()،,/])|عرض\s*(?:خاص|التوفير|مجمع|قطعتين|\d+\s*\+\s*\d+|\d+\s*قطع)|اشتري\s*\d+|(?:^|[\s\-–—()،,/])\d+\s*(?:قطعة|قطعه|قطع|حبة|حبه|حبات|أكياس|اكياس|علب|عبوات|أكواب|اكواب|باكيت|باكت)(?=$|[\s\-–—()،,/])|\bpack\s*of\s*\d+\b|\bbox\s*of\s*\d+\b|\bcase\s*of\s*\d+\b|\bdisplay\s*box\b|\bcarton\b|\bmultipack\b|\bbundle\b|\bcombo\b|\bwholesale\b|\bflash\s*deal\b|\bbuy\s*\d+\s*get\b|\b\d+\s*(?:pcs|pieces|packs|packets|count|sachets)\b|[x×]\s*(?:[2-9]|\d{2,})\b)/i.test(
      cNorm
    )
  ) {
    return true;
  }
  return false;
}

function isNoiseSnippet(snippetObj, query, sizeNum, itemKind, packagingType) {
  const combined = `${snippetObj.title} ${snippetObj.snippet} ${snippetObj.domain}`.toLowerCase();
  const qLower = String(query || '').toLowerCase();

  if (
    !qLower.includes('ذهب') &&
    !qLower.includes('gold') &&
    !qLower.includes('دولار') &&
    (combined.includes('سعر الذهب اليوم') ||
      combined.includes('عيار 21') ||
      combined.includes('سعر الدولار اليوم') ||
      combined.includes('are you a robot') ||
      combined.includes('captcha'))
  ) {
    return true;
  }

  if (isDecantOrCloneNoise(combined, qLower, Number(sizeNum) || 0, String(itemKind || '').toLowerCase())) {
    return true;
  }
  if (isMultipackOrOfferNoise(combined, qLower, String(packagingType || 'unit').toLowerCase())) {
    return true;
  }
  return false;
}

function isDiscountOrNoiseContext(text, matchIndex, matchLen, val, excludeSizeNum) {
  const start = Math.max(0, matchIndex - 38);
  const end = Math.min(text.length, matchIndex + matchLen + 26);
  const prefix = text.slice(start, matchIndex).toLowerCase();
  const suffix = text.slice(matchIndex + matchLen, end).toLowerCase();

  const noisePrefixRe =
    /(وفر|خصم|توفير|كاش\s*باك|تخفيض|توصيل|شحن|مصاريف\s*شحن|قسط|شهريا|شهرياً|مقدم|يبدأ\s*من|بداية\s*من|ابتداء\s*من|أقل\s*سعر|save|off|discount|cashback|delivery|shipping|installment|monthly|starting\s*from)/i;
  const noiseSuffixRe = /(خصم|توفير|كاش\s*باك|شهريا|شهرياً|توصيل|شحن|off|discount|cashback|\/\s*شهر|monthly)/i;

  if (noisePrefixRe.test(prefix) || noiseSuffixRe.test(suffix)) {
    return true;
  }

  if (excludeSizeNum && excludeSizeNum >= 10 && Math.abs(val - excludeSizeNum) < 0.01) {
    return true;
  }
  return false;
}

function extractEgpNumbers(text, excludeSizeNum) {
  const found = [];
  const s = normalizeArabicDigits(text);
  const patterns = [
    /(?:egp|le|l\.e\.?)\s*[:-]?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/gi,
    /(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:egp|le|l\.e\.?|ج\.?\s?م\.?|جنيه(?:\s+مصري)?|جنيهاً|جنيها)/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(s)) !== null) {
      const val = parseFloat(String(m[1]).replace(/,/g, ''));
      if (Number.isFinite(val) && val >= 2 && val <= 500000) {
        if (!isDiscountOrNoiseContext(s, m.index, m[0].length, val, excludeSizeNum)) {
          const rounded = Math.round(val * 100) / 100;
          if (!found.includes(rounded)) {
            found.push(rounded);
          }
        }
      }
      if (found.length >= 6) break;
    }
  }
  return found;
}

function parseAmazonEgHtml(html, query, excludeSizeNum, itemKind, packagingType) {
  const out = [];
  const blocks = String(html || '').split('data-component-type="s-search-result"');
  for (let i = 1; i < blocks.length && out.length < 6; i++) {
    const b = blocks[i];
    const titleMatch =
      b.match(/<h2[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i) ||
      b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const priceWholeMatch = b.match(/class="a-price-whole"[^>]*>([\d,]+)/i);
    const priceFracMatch = b.match(/class="a-price-fraction"[^>]*>(\d+)/i);
    const title = stripHtmlTags(titleMatch ? titleMatch[1] : '');
    const prices = [];
    if (priceWholeMatch && priceWholeMatch[1]) {
      const wholeNum = parseFloat(String(priceWholeMatch[1]).replace(/,/g, ''));
      const fracNum = priceFracMatch && priceFracMatch[1] ? parseFloat('0.' + priceFracMatch[1]) : 0;
      const combinedPrice = Math.round((wholeNum + (Number.isFinite(fracNum) ? fracNum : 0)) * 100) / 100;
      if (Number.isFinite(combinedPrice) && combinedPrice >= 2 && combinedPrice <= 500000) {
        if (!excludeSizeNum || Math.abs(combinedPrice - excludeSizeNum) >= 0.01) {
          prices.push(combinedPrice);
        }
      }
    }
    if (title && prices.length > 0) {
      const item = {
        domain: 'amazon.eg',
        tier: 'marketplace',
        title: title.slice(0, 140),
        snippet: `Amazon Egypt direct listing — ${prices[0]} EGP`,
        prices,
      };
      if (!isNoiseSnippet(item, query, excludeSizeNum, itemKind, packagingType)) {
        out.push(item);
      }
    }
  }
  return out;
}

function parseJumiaEgHtml(html, query, excludeSizeNum, itemKind, packagingType) {
  const out = [];
  const blocks = String(html || '').split(/<article class="prd[^>]*>/i);
  for (let i = 1; i < blocks.length && out.length < 6; i++) {
    const b = blocks[i];
    const titleMatch = b.match(/class="name"[^>]*>([\s\S]*?)<\/h3>/i);
    const priceMatch = b.match(/class="prc"[^>]*>([\s\S]*?)<\/div>/i);
    const title = stripHtmlTags(titleMatch ? titleMatch[1] : '');
    const priceText = stripHtmlTags(priceMatch ? priceMatch[1] : '');
    const prices = extractEgpNumbers(priceText, excludeSizeNum);
    if (prices.length === 0 && priceText) {
      const plainNumMatch = normalizeArabicDigits(priceText).match(/(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/);
      if (plainNumMatch && plainNumMatch[1]) {
        const pVal = parseFloat(plainNumMatch[1].replace(/,/g, ''));
        if (Number.isFinite(pVal) && pVal >= 2 && pVal <= 500000) {
          prices.push(Math.round(pVal * 100) / 100);
        }
      }
    }
    if (title && prices.length > 0) {
      const item = {
        domain: 'jumia.com.eg',
        tier: 'marketplace',
        title: title.slice(0, 140),
        snippet: `Jumia Egypt direct listing — ${priceText}`,
        prices,
      };
      if (!isNoiseSnippet(item, query, excludeSizeNum, itemKind, packagingType)) {
        out.push(item);
      }
    }
  }
  return out;
}

function parseBingHtml(html, query, excludeSizeNum, itemKind, packagingType) {
  const snippets = [];
  const targetUrls = [];
  const blocks = String(html || '').split(/<li class="b_algo"[^>]*>/i);
  for (let i = 1; i < blocks.length && snippets.length < 6; i++) {
    const b = blocks[i];
    const linkMatch = b.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const snipMatch =
      b.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
      b.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const rawHref = linkMatch ? linkMatch[1] : '';
    const href = decodeBingTrackingUrl(rawHref);
    const title = stripHtmlTags(linkMatch ? linkMatch[2] : '');
    const snippet = stripHtmlTags(snipMatch ? snipMatch[1] : '');
    const combined = `${title} — ${snippet}`;
    const prices = extractEgpNumbers(combined, excludeSizeNum);
    const domain = extractDomain(href) || 'bing';
    const tier = classifyStoreDomain(`${href} ${title}`);
    const item = {
      domain,
      tier,
      title: title.slice(0, 140),
      snippet: snippet.slice(0, 280),
      prices,
    };
    if ((title || snippet) && !isNoiseSnippet(item, query, excludeSizeNum, itemKind, packagingType)) {
      snippets.push(item);
      if (href && /^https?:\/\//i.test(href) && !href.includes('bing.com/')) {
        targetUrls.push(href);
      }
    }
  }
  return { snippets, targetUrls };
}

function extractStorePagePrice(url, html, query, excludeSizeNum, itemKind, packagingType) {
  const sHtml = String(html || '');
  if (!sHtml || sHtml.length < 100) return null;

  const domain = extractDomain(url) || 'store';
  const tier = classifyStoreDomain(url);
  const titleMatch =
    sHtml.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
    sHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripHtmlTags(titleMatch ? titleMatch[1] : domain).slice(0, 140);

  let prices = [];
  const metaRe =
    /<meta[^>]+(?:property|itemprop|name)=["'](?:product:price:amount|og:price:amount|price)["'][^>]+content=["']([\d,]+(?:\.\d{1,2})?)["']/gi;
  let mm;
  while ((mm = metaRe.exec(sHtml)) !== null) {
    const mv = parseFloat(String(mm[1]).replace(/,/g, ''));
    if (Number.isFinite(mv) && mv >= 2 && mv <= 500000) {
      const rmv = Math.round(mv * 100) / 100;
      if (!prices.includes(rmv)) prices.push(rmv);
    }
  }

  const ldRe = /"@type"\s*:\s*"Offer"[\s\S]{0,400}?"price"\s*:\s*"?(\d{1,6}(?:\.\d{1,2})?)"?/gi;
  let lm;
  while ((lm = ldRe.exec(sHtml)) !== null && prices.length < 4) {
    const blockCtx = sHtml.slice(Math.max(0, lm.index - 120), Math.min(sHtml.length, lm.index + 500));
    const curMatch = blockCtx.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/i);
    if (curMatch && curMatch[1].toUpperCase() !== 'EGP') continue;
    const lv = parseFloat(lm[1]);
    if (Number.isFinite(lv) && lv >= 2 && lv <= 500000) {
      const rlv = Math.round(lv * 100) / 100;
      if (!prices.includes(rlv)) prices.push(rlv);
    }
  }

  if (prices.length === 0) {
    const cleanBody = stripHtmlTags(sHtml).slice(0, 2500);
    prices = extractEgpNumbers(cleanBody, excludeSizeNum);
  }

  if (prices.length === 0) return null;

  const out = {
    domain,
    tier,
    title: title || domain,
    snippet: `Direct store page verified price — ${prices[0]} EGP`,
    prices: prices.slice(0, 3),
  };

  if (isNoiseSnippet(out, query, excludeSizeNum, itemKind, packagingType)) {
    return null;
  }
  return out;
}

function parseOpenPricesJson(text, barcode) {
  try {
    const data = JSON.parse(text);
    const items = Array.isArray(data.items) ? data.items : [];
    const out = [];
    for (let i = 0; i < items.length && i < 4; i++) {
      const it = items[i];
      if (typeof it.price === 'number' && it.price > 0) {
        const storeLabel = it.location_osm_name || (it.location && it.location.osm_name) || 'Egypt Store';
        out.push({
          domain: 'prices.openfoodfacts.org',
          tier: 'open_prices',
          title: `OpenPrices (${barcode}) — ${storeLabel}`,
          snippet: `${it.price} ${it.currency || 'EGP'} recorded ${it.date || ''}`,
          prices: [it.price],
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function parseOffProductMeta(text) {
  try {
    const data = JSON.parse(text);
    const p = data && data.product;
    if (!p) return null;
    const name = String(p.product_name_ar || p.product_name || '').trim() || null;
    if (!name) return null;
    return {
      name,
      brand: String(p.brands || '').split(',')[0].trim() || null,
      quantity: String(p.quantity || '').trim() || null,
    };
  } catch {
    return null;
  }
}

function parseUpcItemDbMeta(text) {
  try {
    const data = JSON.parse(text);
    const items = data && Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) return null;
    const it = items[0];
    const title = String(it.title || '').trim();
    if (!title) return null;
    const brand = String(it.brand || '').trim() || null;
    const size = String(it.size || '').trim() || null;
    const snippets = [];
    if (Array.isArray(it.offers)) {
      for (let i = 0; i < it.offers.length && i < 3; i++) {
        const offer = it.offers[i];
        const cur = String(offer.currency || '').toUpperCase();
        const price = Number(offer.price);
        if (cur === 'EGP' && Number.isFinite(price) && price > 0) {
          snippets.push({
            domain: extractDomain(offer.link || '') || String(offer.merchant || 'upcitemdb').toLowerCase(),
            tier: classifyStoreDomain(`${offer.link || ''} ${offer.merchant || ''}`),
            title: String(offer.title || title).slice(0, 140),
            snippet: `UPCitemdb offer (${offer.merchant || 'Store'}) — ${price} EGP`,
            prices: [Math.round(price * 100) / 100],
          });
        }
      }
    }
    return {
      meta: { name: title, brand, quantity: size },
      snippets,
    };
  } catch {
    return null;
  }
}

async function fetchSafeText(url, headers, timeoutMs = 10000) {
  try {
    const res = await fetchWithTimeout(url, { headers }, timeoutMs);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function searchSingleItemPrices(item) {
  const query = String(item.query || '').trim();
  const altQuery = String(item.altQuery || '').trim();
  const barcode = String(item.barcode || '').trim();
  const categoryHint = String(item.categoryHint || '').toLowerCase();
  const itemKind = String(item.itemKind || '').toLowerCase();
  const packagingTypeRaw = String(item.packagingType || 'unit').toLowerCase();
  const packagingType =
    packagingTypeRaw === 'pack' || packagingTypeRaw === 'offer' ? packagingTypeRaw : 'unit';
  const forceRefresh = Boolean(item.forceRefresh);
  let sizeNum = Number(item.sizeNum) || 0;

  const rawKey = `${barcode}|${categoryHint}|${sizeNum}|${packagingType}|${query.toLowerCase()}`;
  const cacheUrl = `https://solv-cache.internal/p4/${encodeURIComponent(rawKey).slice(0, 180)}`;
  const cacheReq = new Request(cacheUrl);

  if (!forceRefresh) {
    try {
      const cached = await caches.default.match(cacheReq);
      if (cached) {
        return await cached.json();
      }
    } catch {}
  }

  const isHealth =
    categoryHint.includes('health') ||
    categoryHint.includes('medical') ||
    categoryHint.includes('صحة') ||
    categoryHint.includes('دواء') ||
    categoryHint.includes('صيدل');

  const isQueryBarcodeOnly = !query || (barcode && query === barcode) || /^\d{8,14}$/.test(query);

  const browserHeaders = makeBrowserHeaders();
  const jsonHeaders = makeJsonHeaders();

  const tasks = {};
  if (!isQueryBarcodeOnly) {
    tasks.amazon = fetchSafeText(
      `https://www.amazon.eg/s?k=${encodeURIComponent(query)}`,
      browserHeaders
    );
    tasks.jumia = fetchSafeText(
      `https://www.jumia.com.eg/catalog/?q=${encodeURIComponent(query)}`,
      browserHeaders
    );
    tasks.bingGeneral = fetchSafeText(
      `https://www.bing.com/search?q=${encodeURIComponent(`سعر ${query} في مصر جنيه`)}&cc=eg&setlang=ar`,
      browserHeaders
    );
    const storeHintQuery = isHealth
      ? `${query} سعر مصر site:chefaa.com OR site:dwaprices.com OR site:elezabypharmacy.com OR site:seif-online.com OR site:vezeeta.com`
      : `${query} سعر مصر site:carrefouregypt.com OR site:seoudi.com OR site:spinneys-egypt.com OR site:hyperone.com.eg OR site:btech.com OR site:mazaya.com.eg OR site:faces.com OR site:kanbkam.com`;
    tasks.bingStores = fetchSafeText(
      `https://www.bing.com/search?q=${encodeURIComponent(storeHintQuery)}&cc=eg&setlang=ar`,
      browserHeaders
    );
  }

  if (barcode && /^\d{8,14}$/.test(barcode)) {
    tasks.openPrices = fetchSafeText(
      `https://prices.openfoodfacts.org/api/v1/prices?product_code=${encodeURIComponent(barcode)}&currency=EGP&page=1&size=6`,
      jsonHeaders
    );
    tasks.offFood = fetchSafeText(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_ar,brands,quantity`,
      jsonHeaders
    );
    tasks.offBeauty = fetchSafeText(
      `https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_ar,brands,quantity`,
      jsonHeaders
    );
    tasks.upc = fetchSafeText(
      `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`,
      jsonHeaders
    );
    tasks.bingBarcode = fetchSafeText(
      `https://www.bing.com/search?q=${encodeURIComponent(`"${barcode}" سعر مصر EGP OR جنيه`)}&cc=eg&setlang=ar`,
      browserHeaders
    );
  }

  const keys = Object.keys(tasks);
  const settled = await Promise.all(keys.map((k) => tasks[k]));
  const resMap = {};
  keys.forEach((k, idx) => {
    resMap[k] = settled[idx];
  });

  let snippets = [];
  let candidateStoreUrls = [];

  let barcodeProductInfo = resMap.offFood ? parseOffProductMeta(resMap.offFood) : null;
  if ((!barcodeProductInfo || !barcodeProductInfo.name) && resMap.offBeauty) {
    barcodeProductInfo = parseOffProductMeta(resMap.offBeauty);
  }
  if (resMap.upc) {
    const upcParsed = parseUpcItemDbMeta(resMap.upc);
    if (upcParsed) {
      if (!barcodeProductInfo || !barcodeProductInfo.name) {
        barcodeProductInfo = upcParsed.meta;
      } else if (!barcodeProductInfo.brand && upcParsed.meta.brand) {
        barcodeProductInfo.brand = upcParsed.meta.brand;
      }
      if (upcParsed.snippets && upcParsed.snippets.length > 0) {
        snippets = snippets.concat(upcParsed.snippets);
      }
    }
  }
  if (resMap.openPrices) {
    snippets = snippets.concat(parseOpenPricesJson(resMap.openPrices, barcode));
  }

  let effectiveQuery = query;
  if (isQueryBarcodeOnly && barcodeProductInfo && barcodeProductInfo.name) {
    effectiveQuery = [barcodeProductInfo.brand, barcodeProductInfo.name, barcodeProductInfo.quantity]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (!sizeNum && effectiveQuery) {
      const parsedSize = extractSizeFromText(effectiveQuery);
      if (parsedSize > 0) sizeNum = parsedSize;
    }

    const [fAmazon, fJumia, fBing] = await Promise.all([
      fetchSafeText(`https://www.amazon.eg/s?k=${encodeURIComponent(effectiveQuery)}`, browserHeaders),
      fetchSafeText(`https://www.jumia.com.eg/catalog/?q=${encodeURIComponent(effectiveQuery)}`, browserHeaders),
      fetchSafeText(
        `https://www.bing.com/search?q=${encodeURIComponent(`سعر ${effectiveQuery} في مصر جنيه`)}&cc=eg&setlang=ar`,
        browserHeaders
      ),
    ]);
    if (fAmazon) {
      snippets = snippets.concat(parseAmazonEgHtml(fAmazon, effectiveQuery, sizeNum, itemKind, packagingType));
    }
    if (fJumia) {
      snippets = snippets.concat(parseJumiaEgHtml(fJumia, effectiveQuery, sizeNum, itemKind, packagingType));
    }
    if (fBing) {
      const bFollow = parseBingHtml(fBing, effectiveQuery, sizeNum, itemKind, packagingType);
      snippets = snippets.concat(bFollow.snippets);
      candidateStoreUrls = candidateStoreUrls.concat(bFollow.targetUrls);
    }
  }

  if (resMap.amazon) {
    snippets = snippets.concat(parseAmazonEgHtml(resMap.amazon, effectiveQuery, sizeNum, itemKind, packagingType));
  }
  if (resMap.jumia) {
    snippets = snippets.concat(parseJumiaEgHtml(resMap.jumia, effectiveQuery, sizeNum, itemKind, packagingType));
  }
  if (resMap.bingGeneral) {
    const bGen = parseBingHtml(resMap.bingGeneral, effectiveQuery, sizeNum, itemKind, packagingType);
    snippets = snippets.concat(bGen.snippets);
    candidateStoreUrls = candidateStoreUrls.concat(bGen.targetUrls);
  }
  if (resMap.bingStores) {
    const bStores = parseBingHtml(resMap.bingStores, effectiveQuery, sizeNum, itemKind, packagingType);
    snippets = snippets.concat(bStores.snippets);
    candidateStoreUrls = candidateStoreUrls.concat(bStores.targetUrls);
  }
  if (resMap.bingBarcode) {
    const bCode = parseBingHtml(resMap.bingBarcode, effectiveQuery || barcode, sizeNum, itemKind, packagingType);
    snippets = snippets.concat(bCode.snippets);
    candidateStoreUrls = candidateStoreUrls.concat(bCode.targetUrls);
  }

  // Follow-up altQuery search when primary sources return fewer than 3 priced snippets
  const pricedSoFarCount = snippets.filter((s) => Array.isArray(s.prices) && s.prices.length > 0).length;
  if (altQuery && altQuery.toLowerCase() !== String(effectiveQuery || '').toLowerCase() && pricedSoFarCount < 3) {
    const [altAmazon, altJumia] = await Promise.all([
      fetchSafeText(`https://www.amazon.eg/s?k=${encodeURIComponent(altQuery)}`, browserHeaders),
      fetchSafeText(`https://www.jumia.com.eg/catalog/?q=${encodeURIComponent(altQuery)}`, browserHeaders),
    ]);
    if (altAmazon) {
      snippets = snippets.concat(parseAmazonEgHtml(altAmazon, altQuery, sizeNum, itemKind, packagingType));
    }
    if (altJumia) {
      snippets = snippets.concat(parseJumiaEgHtml(altJumia, altQuery, sizeNum, itemKind, packagingType));
    }
  }

  // Stage B: 2nd-hop parallel fetch on top 3 decoded Egyptian store URLs
  const existingPricedDomains = new Set(
    snippets.filter((s) => Array.isArray(s.prices) && s.prices.length > 0).map((s) => s.domain)
  );
  const hopUrls = [];
  const hopSeen = new Set();
  for (let uIdx = 0; uIdx < candidateStoreUrls.length && hopUrls.length < 3; uIdx++) {
    const candUrl = candidateStoreUrls[uIdx];
    if (!candUrl || hopSeen.has(candUrl)) continue;
    const candDomain = extractDomain(candUrl);
    if (!candDomain) continue;
    if (classifyStoreDomain(candUrl) === 'general') continue;
    if (existingPricedDomains.has(candDomain)) continue;
    hopSeen.add(candUrl);
    hopUrls.push(candUrl);
  }

  if (hopUrls.length > 0) {
    const hopHtmls = await Promise.all(hopUrls.map((u) => fetchSafeText(u, browserHeaders, 8000)));
    hopHtmls.forEach((html, idx) => {
      if (!html) return;
      const pageSnippet = extractStorePagePrice(hopUrls[idx], html, effectiveQuery, sizeNum, itemKind, packagingType);
      if (pageSnippet && !isNoiseSnippet(pageSnippet, effectiveQuery, sizeNum, itemKind, packagingType)) {
        snippets.push(pageSnippet);
      }
    });
  }

  const seen = new Set();
  const deduped = [];
  for (const s of snippets) {
    if (!s || isNoiseSnippet(s, effectiveQuery, sizeNum, itemKind, packagingType)) continue;
    const k = `${s.domain}|${s.title}`.toLowerCase().slice(0, 120);
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(s);
  }

  deduped.sort((a, b) => {
    const hasA = a.prices && a.prices.length > 0 ? 0 : 1;
    const hasB = b.prices && b.prices.length > 0 ? 0 : 1;
    if (hasA !== hasB) return hasA - hasB;
    return tierWeight(a.tier) - tierWeight(b.tier);
  });

  const out = {
    query: effectiveQuery || query,
    barcode: barcode || null,
    barcodeProductInfo,
    snippets: deduped.slice(0, 16),
  };

  try {
    await caches.default.put(
      cacheReq,
      new Response(JSON.stringify(out), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
        },
      })
    );
  } catch {}

  return out;
}

async function handlePricesRoute(request, urlObj, corsHeaders) {
  if (request.method === 'GET') {
    const q = String(urlObj.searchParams.get('q') || '').trim();
    const altQuery = String(urlObj.searchParams.get('altQuery') || '').trim();
    const barcode = String(urlObj.searchParams.get('barcode') || '').trim();
    const categoryHint = String(urlObj.searchParams.get('categoryHint') || '').trim();
    const itemKind = String(urlObj.searchParams.get('itemKind') || '').trim();
    const packagingType = String(urlObj.searchParams.get('packagingType') || 'unit').trim();
    const forceRefresh = urlObj.searchParams.get('forceRefresh') === '1' || urlObj.searchParams.get('forceRefresh') === 'true';
    const sizeNum = Number(urlObj.searchParams.get('sizeNum') || 0) || 0;
    if (!q && !barcode) {
      return jsonResponse(
        {
          ok: true,
          service: 'solv-live-price-relay',
          version: WORKER_VERSION,
          usage: 'POST { items: [{ query, altQuery, barcode, categoryHint, itemKind, packagingType, sizeNum, forceRefresh }] } or GET ?q=...',
        },
        200,
        corsHeaders
      );
    }
    const res = await searchSingleItemPrices({
      query: q || barcode,
      altQuery,
      barcode,
      categoryHint,
      itemKind,
      packagingType,
      forceRefresh,
      sizeNum,
    });
    return jsonResponse({ ok: true, version: WORKER_VERSION, results: [res] }, 200, corsHeaders);
  }

  if (request.method === 'POST') {
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body', results: [] }, 400, corsHeaders);
    }
    const items = Array.isArray(payload?.items) ? payload.items.slice(0, 6) : [];
    if (items.length === 0) {
      return jsonResponse({ ok: true, version: WORKER_VERSION, results: [] }, 200, corsHeaders);
    }
    const results = await Promise.all(
      items.map((it) =>
        searchSingleItemPrices({
          query: String(it.query || it.name || it.barcode || '').trim(),
          altQuery: it.altQuery ? String(it.altQuery).trim() : '',
          barcode: it.barcode ? String(it.barcode).trim() : '',
          categoryHint: it.categoryHint ? String(it.categoryHint).trim() : '',
          itemKind: it.itemKind ? String(it.itemKind).trim() : '',
          packagingType: it.packagingType ? String(it.packagingType).trim() : 'unit',
          forceRefresh: Boolean(it.forceRefresh),
          sizeNum: typeof it.sizeNum === 'number' ? it.sizeNum : 0,
        })
      )
    );
    return jsonResponse({ ok: true, version: WORKER_VERSION, results }, 200, corsHeaders);
  }

  return jsonResponse({ ok: false, error: 'Method not allowed' }, 405, corsHeaders);
}

// ============================================================================
// Worker Entrypoint
// ============================================================================

export default {
  async fetch(request, env) {
    const originCheck = resolveOriginCheck(request, env);
    const corsHeaders = buildCorsHeaders(originCheck.allowOriginHeader);

    if (request.method === 'OPTIONS') {
      if (!originCheck.allowed) {
        return jsonResponse({ ok: false, error: 'Origin not allowed' }, 403, corsHeaders);
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (!originCheck.allowed) {
      return jsonResponse({ ok: false, error: 'Origin not allowed' }, 403, corsHeaders);
    }

    const urlObj = new URL(request.url);
    const path = urlObj.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'GET' && (path === '/' || path === '/health')) {
      const geminiKeys = collectKeys(env.GEMINI_API_KEYS, env.GEMINI_API_KEY);
      const groqKeys = collectKeys(env.GROQ_API_KEYS, env.GROQ_API_KEY);
      const openrouterKeys = collectKeys(env.OPENROUTER_API_KEYS, env.OPENROUTER_API_KEY);
      return jsonResponse(
        {
          ok: true,
          service: 'solv-ai-price-worker',
          version: WORKER_VERSION,
          hasWorkersAi: Boolean(env && env.AI),
          providers: {
            gemini: geminiKeys.length,
            groq: groqKeys.length,
            openrouter: openrouterKeys.length,
            workersAi: Boolean(env && env.AI),
          },
        },
        200,
        corsHeaders
      );
    }

    if (path === '/vision' && request.method === 'POST') {
      return handleVisionRoute(request, env, corsHeaders);
    }

    if (path === '/prices') {
      return handlePricesRoute(request, urlObj, corsHeaders);
    }

    return jsonResponse({ ok: false, error: 'Route not found' }, 404, corsHeaders);
  },
};
