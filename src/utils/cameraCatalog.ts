import { get, ref, set } from 'firebase/database';
import { getItemFromIndexedDB, saveItemToIndexedDB } from './indexedDB';
import { ensureFirebaseAuth, rtdb } from './firebase';
import {
  callMultiProviderVisionJson,
  isGroundingRejected,
  loadAiRuntimeConfig,
  resolvePriceSearchEndpoint,
} from './aiVisionEngine';
import type { CatalogPriceSource } from '../types';

export interface ProductPriceVote {
  price: number;
  count: number;
  lastRequestedAt: number;
}

export interface CatalogProductEntry {
  id: string;
  code: string; // Real barcode / QR string or sequential TMP-XXXXXX
  isTemporaryCode: boolean;
  name: string;
  brand?: string;
  sizeLabel?: string;
  canonicalKey?: string;
  packagingType?: 'unit' | 'pack' | 'offer';
  itemKind?: 'product' | 'ticket' | 'device' | 'bill' | 'other';
  categoryHint?: string;
  categoryId?: string;
  /** User's effective local price (updated immediately when user saves or picks "Update Data") */
  localPrice: number;
  /** True only when confirmed by the user saving the tx, editing price, or verified printed price tag */
  priceConfirmed?: boolean;
  priceSource?: CatalogPriceSource;
  priceSourceLabel?: string;
  priceRangeMin?: number;
  priceRangeMax?: number;
  priceSourceCount?: number;
  /** Timestamp of latest live store verification */
  liveVerifiedAt?: number;
  /** Latest globally verified / AI-guarded official server price */
  serverPrice?: number;
  currency?: string;
  visualHash?: string; // 16-hex 64-bit dHash for fast repeat photo recognition
  thumbnailDataUrl?: string; // Tiny compressed ~96x96 JPEG data URL
  usageCount: number;
  createdAt: number;
  updatedAt: number;
  pendingServerSync?: boolean;
  replacedTempCodes?: string[];
}

export const LIVE_PRICE_LOCK_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours consistent price lock per canonical SKU
export const CONFIRMED_PRICE_REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days silent comparison for user-confirmed items

export interface OfflinePendingCameraScan {
  id: string;
  createdAt: number;
  mode: 'photo' | 'barcode';
  detectedCode?: string;
  imageBase64?: string;
  mimeType?: string;
  thumbnailDataUrl?: string;
  visualHash?: string;
  status: 'queued_offline' | 'processing' | 'failed';
}

export interface ProductCatalogBundle {
  itemsByCode: Record<string, CatalogProductEntry>;
  tempRedirects: Record<string, string>; // TMP-XXXXXX -> realCode
  nextTempSeq: number;
  offlineQueue: OfflinePendingCameraScan[];
}

const LOCAL_CATALOG_KEY = 'mm_product_catalog_v1';
const IDB_CATALOG_KEY = 'product_catalog_v1';
const CATALOG_SANITIZE_STAMP_KEY = 'mm_catalog_price_sanitize_v';
const CURRENT_CATALOG_SANITIZE_VER = '2.3.12';

let memoryBundle: ProductCatalogBundle | null = null;
let idbHydrated = false;
let catalogSanitizedChecked = false;

function emptyBundle(): ProductCatalogBundle {
  return {
    itemsByCode: {},
    tempRedirects: {},
    nextTempSeq: 1,
    offlineQueue: [],
  };
}

export function sanitizeCatalogKey(rawCode: string): string {
  return String(rawCode || '')
    .trim()
    .replace(/[.#$/[\]\s]+/g, '_')
    .slice(0, 120);
}

function normalizeNameForMatch(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}.\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CANONICAL_SYNONYMS: Record<string, string> = {
  حليب: 'milk',
  لبن: 'milk',
  جهينه: 'juhayna',
  جوهينه: 'juhayna',
  المراعي: 'almarai',
  مراعي: 'almarai',
  لمار: 'lamar',
  دومتي: 'domty',
  'عبور لاند': 'obourland',
  عبورلاند: 'obourland',
  بيبسي: 'pepsi',
  كوكاكولا: 'cocacola',
  كولا: 'cocacola',
  شيبسي: 'chipsy',
  شاي: 'tea',
  ليبتون: 'lipton',
  العروسه: 'elarosa',
  نسكافيه: 'nescafe',
  جبنه: 'cheese',
  جبن: 'cheese',
  زبادي: 'yogurt',
  عصير: 'juice',
  مياه: 'water',
  ميه: 'water',
  زيت: 'oil',
  سمن: 'ghee',
  سمنه: 'ghee',
  ارز: 'rice',
  رز: 'rice',
  سكر: 'sugar',
  دقيق: 'flour',
  مكرونه: 'pasta',
  اريال: 'ariel',
  برسيل: 'persil',
  تايد: 'tide',
  بنادول: 'panadol',
  عطر: 'perfume',
  برفيوم: 'perfume',
  برفان: 'perfume',
};

const STOP_WORDS_SKU = new Set([
  'زجاجه', 'ازازه', 'عبوه', 'علبه', 'كيس', 'باكت', 'باكو', 'كانز', 'كان', 'صغير', 'كبير', 'حجم',
  'كامل', 'الدسم', 'خالي', 'نصف', 'نص', 'طازج', 'طبيعي', 'اوريجينال', 'اصلي',
  'bottle', 'pack', 'carton', 'box', 'can', 'whole', 'full', 'cream', 'fresh', 'original', 'the',
]);

export function extractNormalizedSizeToken(sizeLabel?: string, name?: string): string | undefined {
  const src = normalizeNameForMatch(`${sizeLabel || ''} ${name || ''}`);
  if (!src) return undefined;
  const m = src.match(
    /(\d+(?:\.\d+)?)\s*(l|liter|litre|لتر|ليتر|ml|مل|ملي|مللي|kg|كجم|كيلو|g|gm|gram|جم|جرام|غرام)\b/i
  );
  if (!m) return undefined;
  let num = parseFloat(m[1]);
  let unit = m[2].toLowerCase();
  if (!Number.isFinite(num) || num <= 0) return undefined;
  if (unit === 'لتر' || unit === 'ليتر' || unit === 'liter' || unit === 'litre' || unit === 'l') {
    return `${num}l`;
  }
  if (unit === 'مل' || unit === 'ملي' || unit === 'مللي' || unit === 'ml') {
    if (num >= 1000 && num % 250 === 0) {
      return `${num / 1000}l`;
    }
    return `${num}ml`;
  }
  if (unit === 'كجم' || unit === 'كيلو' || unit === 'kg') {
    return `${num}kg`;
  }
  if (unit === 'جم' || unit === 'جرام' || unit === 'غرام' || unit === 'gm' || unit === 'gram' || unit === 'g') {
    if (num >= 1000 && num % 250 === 0) {
      return `${num / 1000}kg`;
    }
    return `${num}g`;
  }
  return undefined;
}

export function extractSizeNumeric(sizeLabel?: string): number | undefined {
  if (!sizeLabel) return undefined;
  const norm = normalizeNameForMatch(sizeLabel);
  const m = norm.match(/(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function buildCanonicalSkuKey(brand?: string, name?: string, sizeLabel?: string): string {
  const combined = normalizeNameForMatch(`${brand || ''} ${name || ''}`);
  const sizeToken = extractNormalizedSizeToken(sizeLabel, name);
  const rawTokens = combined.split(/\s+/).filter(Boolean);
  const cleanTokens = new Set<string>();

  for (const tok of rawTokens) {
    if (STOP_WORDS_SKU.has(tok)) continue;
    // Skip raw number/unit fragments if already captured by sizeToken
    if (/^\d+(?:\.\d+)?$/.test(tok)) continue;
    if (/^(l|liter|litre|لتر|ليتر|ml|مل|ملي|مللي|kg|كجم|كيلو|g|gm|gram|جم|جرام|غرام)$/.test(tok)) continue;
    const mapped = CANONICAL_SYNONYMS[tok] || tok;
    if (mapped.length >= 2) {
      cleanTokens.add(mapped);
    }
  }

  const sorted = Array.from(cleanTokens).sort();
  if (sizeToken) sorted.push(`@${sizeToken}`);
  return sorted.join(' ').trim();
}

function sanitizeLegacyUnconfirmedEntriesInPlace(bundle: ProductCatalogBundle): boolean {
  let changed = false;
  for (const [code, entry] of Object.entries(bundle.itemsByCode)) {
    if (!entry) continue;
    if (!entry.priceConfirmed && (entry.localPrice > 0 || entry.serverPrice || entry.priceSource)) {
      bundle.itemsByCode[code] = {
        ...entry,
        localPrice: 0,
        serverPrice: undefined,
        priceSource: undefined,
        priceSourceLabel: undefined,
        priceRangeMin: undefined,
        priceRangeMax: undefined,
        priceSourceCount: undefined,
        liveVerifiedAt: undefined,
      };
      changed = true;
    }
  }
  return changed;
}

export function loadProductCatalogSync(): ProductCatalogBundle {
  if (memoryBundle) return memoryBundle;
  try {
    const raw = localStorage.getItem(LOCAL_CATALOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        memoryBundle = {
          itemsByCode: parsed.itemsByCode || {},
          tempRedirects: parsed.tempRedirects || {},
          nextTempSeq: typeof parsed.nextTempSeq === 'number' && parsed.nextTempSeq >= 1 ? parsed.nextTempSeq : 1,
          offlineQueue: Array.isArray(parsed.offlineQueue) ? parsed.offlineQueue : [],
        };
        if (!catalogSanitizedChecked) {
          catalogSanitizedChecked = true;
          try {
            if (localStorage.getItem(CATALOG_SANITIZE_STAMP_KEY) !== CURRENT_CATALOG_SANITIZE_VER) {
              const changed = sanitizeLegacyUnconfirmedEntriesInPlace(memoryBundle);
              localStorage.setItem(CATALOG_SANITIZE_STAMP_KEY, CURRENT_CATALOG_SANITIZE_VER);
              if (changed) {
                localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(memoryBundle));
              }
            }
          } catch {}
        }
        return memoryBundle;
      }
    }
  } catch {}
  memoryBundle = emptyBundle();
  return memoryBundle;
}

export function saveProductCatalog(bundle: ProductCatalogBundle): void {
  memoryBundle = bundle;
  try {
    localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(bundle));
  } catch {
    // If localStorage quota is tight, strip thumbnails in localStorage while keeping full bundle in IndexedDB
    try {
      const slimItems: Record<string, CatalogProductEntry> = {};
      for (const [k, v] of Object.entries(bundle.itemsByCode)) {
        slimItems[k] = { ...v, thumbnailDataUrl: undefined };
      }
      localStorage.setItem(
        LOCAL_CATALOG_KEY,
        JSON.stringify({
          ...bundle,
          itemsByCode: slimItems,
          offlineQueue: bundle.offlineQueue.map((q) => ({ ...q, imageBase64: undefined })),
        })
      );
    } catch {}
  }
  saveItemToIndexedDB(IDB_CATALOG_KEY, bundle).catch(() => {});
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('product_catalog_updated'));
  }
}

export async function hydrateProductCatalogFromIndexedDB(): Promise<ProductCatalogBundle> {
  const local = loadProductCatalogSync();
  if (idbHydrated) return local;
  idbHydrated = true;
  try {
    const idb = await getItemFromIndexedDB<ProductCatalogBundle>(IDB_CATALOG_KEY);
    if (idb && idb.itemsByCode) {
      const mergedItems: Record<string, CatalogProductEntry> = { ...idb.itemsByCode };
      for (const [k, v] of Object.entries(local.itemsByCode)) {
        const prev = mergedItems[k];
        if (!prev || (v.updatedAt || 0) >= (prev.updatedAt || 0)) {
          mergedItems[k] = {
            ...prev,
            ...v,
            thumbnailDataUrl: v.thumbnailDataUrl || prev?.thumbnailDataUrl,
          };
        }
      }
      const merged: ProductCatalogBundle = {
        itemsByCode: mergedItems,
        tempRedirects: { ...(idb.tempRedirects || {}), ...(local.tempRedirects || {}) },
        nextTempSeq: Math.max(idb.nextTempSeq || 1, local.nextTempSeq || 1),
        offlineQueue:
          (idb.offlineQueue?.length || 0) >= (local.offlineQueue?.length || 0)
            ? idb.offlineQueue || []
            : local.offlineQueue || [],
      };
      try {
        if (localStorage.getItem('mm_catalog_idb_sanitize_v') !== CURRENT_CATALOG_SANITIZE_VER) {
          sanitizeLegacyUnconfirmedEntriesInPlace(merged);
          localStorage.setItem('mm_catalog_idb_sanitize_v', CURRENT_CATALOG_SANITIZE_VER);
          saveItemToIndexedDB(IDB_CATALOG_KEY, merged).catch(() => {});
        }
      } catch {}
      memoryBundle = merged;
      return merged;
    }
  } catch {}
  return local;
}

export function allocateNextTemporaryCode(): string {
  const bundle = loadProductCatalogSync();
  let seq = bundle.nextTempSeq || 1;
  let candidate = `TMP-${String(seq).padStart(6, '0')}`;
  while (bundle.itemsByCode[candidate] || bundle.tempRedirects[candidate]) {
    seq += 1;
    candidate = `TMP-${String(seq).padStart(6, '0')}`;
  }
  bundle.nextTempSeq = seq + 1;
  saveProductCatalog(bundle);
  return candidate;
}

/**
 * Computes a 64-bit difference perceptual hash (16 hex chars) + tiny 96x96 thumbnail
 * and a 1280px compressed image for AI recognition.
 */
export async function processCapturedCanvasOrFile(
  source: HTMLCanvasElement | HTMLVideoElement | File
): Promise<{
  base64: string;
  mimeType: string;
  thumbnailDataUrl: string;
  visualHash: string;
}> {
  let drawSource: CanvasImageSource;
  let srcW = 640;
  let srcH = 480;

  if (typeof File !== 'undefined' && source instanceof File) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('Failed to read image'));
      r.readAsDataURL(source);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Invalid image'));
      im.src = dataUrl;
    });
    drawSource = img;
    srcW = img.naturalWidth || img.width || 640;
    srcH = img.naturalHeight || img.height || 480;
  } else if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    drawSource = source;
    srcW = source.videoWidth || 640;
    srcH = source.videoHeight || 480;
  } else {
    const c = source as HTMLCanvasElement;
    drawSource = c;
    srcW = c.width || 640;
    srcH = c.height || 480;
  }

  // 1. Main AI image (max 1280px)
  const maxDim = 1280;
  let w = srcW;
  let h = srcH;
  if (w > maxDim || h > maxDim) {
    if (w >= h) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }
  }
  const mainCanvas = document.createElement('canvas');
  mainCanvas.width = Math.max(1, w);
  mainCanvas.height = Math.max(1, h);
  const mCtx = mainCanvas.getContext('2d');
  mCtx?.drawImage(drawSource, 0, 0, mainCanvas.width, mainCanvas.height);
  const fullDataUrl = mainCanvas.toDataURL('image/jpeg', 0.82);
  const base64 = fullDataUrl.split(',')[1] || '';

  // 2. Tiny 96x96 thumbnail (center-cropped square)
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 96;
  thumbCanvas.height = 96;
  const tCtx = thumbCanvas.getContext('2d');
  const minSide = Math.min(srcW, srcH);
  const sx = Math.max(0, Math.floor((srcW - minSide) / 2));
  const sy = Math.max(0, Math.floor((srcH - minSide) / 2));
  tCtx?.drawImage(drawSource, sx, sy, minSide, minSide, 0, 0, 96, 96);
  const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.65);

  // 3. 9x8 grayscale dHash -> 64 bits -> 16 hex chars
  const hashCanvas = document.createElement('canvas');
  hashCanvas.width = 9;
  hashCanvas.height = 8;
  const hCtx = hashCanvas.getContext('2d');
  let visualHash = '';
  if (hCtx) {
    hCtx.drawImage(drawSource, sx, sy, minSide, minSide, 0, 0, 9, 8);
    const pixels = hCtx.getImageData(0, 0, 9, 8).data;
    let bits = '';
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const i1 = (row * 9 + col) * 4;
        const i2 = (row * 9 + col + 1) * 4;
        const lum1 = pixels[i1] * 0.299 + pixels[i1 + 1] * 0.587 + pixels[i1 + 2] * 0.114;
        const lum2 = pixels[i2] * 0.299 + pixels[i2 + 1] * 0.587 + pixels[i2 + 2] * 0.114;
        bits += lum1 < lum2 ? '1' : '0';
      }
    }
    for (let i = 0; i < 64; i += 4) {
      visualHash += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
  }

  return {
    base64,
    mimeType: 'image/jpeg',
    thumbnailDataUrl,
    visualHash,
  };
}

export function computeVisualHashDistance(h1?: string, h2?: string): number {
  if (!h1 || !h2 || h1.length !== 16 || h2.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    let xor = (parseInt(h1[i], 16) ^ parseInt(h2[i], 16)) & 0xf;
    while (xor > 0) {
      dist += xor & 1;
      xor >>= 1;
    }
  }
  return dist;
}

export function findLocalProductByCode(rawCode: string): CatalogProductEntry | null {
  const bundle = loadProductCatalogSync();
  const clean = String(rawCode || '').trim();
  if (!clean) return null;
  const redirected = bundle.tempRedirects[clean] || clean;
  return bundle.itemsByCode[redirected] || bundle.itemsByCode[clean] || null;
}

export function findLocalProductByVisualOrName(
  visualHash?: string,
  candidateName?: string,
  brand?: string,
  sizeLabel?: string
): CatalogProductEntry | null {
  const bundle = loadProductCatalogSync();
  const entries = Object.values(bundle.itemsByCode);
  if (entries.length === 0) return null;

  const candidateSize = extractNormalizedSizeToken(sizeLabel, candidateName);
  const candidateCanonical = candidateName
    ? buildCanonicalSkuKey(brand, candidateName, sizeLabel)
    : '';

  // 1. Canonical SKU match (handles Arabic synonyms & unit differences like "1 لتر" vs "1000ml")
  if (candidateCanonical && candidateCanonical.length >= 4) {
    const canonHit = entries.find((e) => {
      const entryCanonical =
        e.canonicalKey || buildCanonicalSkuKey(e.brand, e.name, e.sizeLabel);
      return entryCanonical === candidateCanonical;
    });
    if (canonHit) return canonHit;
  }

  // 2. Exact normalized name match (guarding incompatible explicit sizes)
  if (candidateName) {
    const norm = normalizeNameForMatch(candidateName);
    if (norm.length >= 3) {
      const exact = entries.find((e) => {
        if (normalizeNameForMatch(e.name) !== norm) return false;
        const eSize = extractNormalizedSizeToken(e.sizeLabel, e.name);
        return !candidateSize || !eSize || candidateSize === eSize;
      });
      if (exact) return exact;
    }

    // 3. Fuzzy token-overlap match when brand + core product + size match strongly
    const candTokens = new Set(
      candidateCanonical
        .split(/\s+/)
        .filter((t) => t && !t.startsWith('@'))
    );
    if (candTokens.size >= 2) {
      let bestFuzzy: CatalogProductEntry | null = null;
      let bestScore = 0.68;
      for (const e of entries) {
        const eSize = extractNormalizedSizeToken(e.sizeLabel, e.name);
        if (candidateSize && eSize && candidateSize !== eSize) continue;
        const entryCanonical =
          e.canonicalKey || buildCanonicalSkuKey(e.brand, e.name, e.sizeLabel);
        const entryTokens = new Set(
          entryCanonical
            .split(/\s+/)
            .filter((t) => t && !t.startsWith('@'))
        );
        if (entryTokens.size === 0) continue;
        let overlap = 0;
        for (const t of candTokens) {
          if (entryTokens.has(t)) overlap++;
        }
        const jaccard = overlap / (candTokens.size + entryTokens.size - overlap);
        if (jaccard >= bestScore) {
          bestScore = jaccard;
          bestFuzzy = e;
        }
      }
      if (bestFuzzy) return bestFuzzy;
    }
  }

  // 4. Visual perceptual hash fallback
  if (visualHash && visualHash.length === 16) {
    let best: CatalogProductEntry | null = null;
    let bestDist = 7; // Strict <= 6 Hamming threshold out of 64 bits
    for (const entry of entries) {
      const d = computeVisualHashDistance(visualHash, entry.visualHash);
      if (d < bestDist) {
        const eSize = extractNormalizedSizeToken(entry.sizeLabel, entry.name);
        if (candidateSize && eSize && candidateSize !== eSize) continue;
        bestDist = d;
        best = entry;
      }
    }
    if (best) return best;

    // Relaxed <= 10 Hamming only when size also matches or a meaningful token overlaps
    if (candidateSize || candidateCanonical) {
      let relaxedBest: CatalogProductEntry | null = null;
      let relaxedDist = 11;
      for (const entry of entries) {
        const d = computeVisualHashDistance(visualHash, entry.visualHash);
        if (d < relaxedDist) {
          const eSize = extractNormalizedSizeToken(entry.sizeLabel, entry.name);
          if (candidateSize && eSize && candidateSize === eSize) {
            relaxedDist = d;
            relaxedBest = entry;
          }
        }
      }
      if (relaxedBest) return relaxedBest;
    }
  }

  return null;
}

/**
 * Replaces a temporary code (`TMP-XXXXXX`) with a real barcode/QR globally & locally.
 */
export async function upgradeTemporaryCodeToRealCode(
  tempCode: string,
  realCode: string,
  overrides?: Partial<CatalogProductEntry>
): Promise<CatalogProductEntry | null> {
  const cleanTemp = String(tempCode || '').trim();
  const cleanReal = String(realCode || '').trim();
  if (!cleanTemp || !cleanReal || cleanTemp === cleanReal) return null;

  const bundle = loadProductCatalogSync();
  const oldEntry = bundle.itemsByCode[cleanTemp];
  const existingReal = bundle.itemsByCode[cleanReal];
  const now = Date.now();

  const merged: CatalogProductEntry = {
    id: existingReal?.id || oldEntry?.id || `prod_${now}`,
    code: cleanReal,
    isTemporaryCode: false,
    name: overrides?.name || existingReal?.name || oldEntry?.name || cleanReal,
    brand: overrides?.brand || existingReal?.brand || oldEntry?.brand,
    sizeLabel: overrides?.sizeLabel || existingReal?.sizeLabel || oldEntry?.sizeLabel,
    canonicalKey: overrides?.canonicalKey || existingReal?.canonicalKey || oldEntry?.canonicalKey,
    itemKind: overrides?.itemKind || existingReal?.itemKind || oldEntry?.itemKind || 'product',
    categoryHint: overrides?.categoryHint || existingReal?.categoryHint || oldEntry?.categoryHint,
    categoryId: overrides?.categoryId || existingReal?.categoryId || oldEntry?.categoryId,
    localPrice:
      overrides?.localPrice ?? existingReal?.localPrice ?? oldEntry?.localPrice ?? 0,
    priceConfirmed:
      overrides?.priceConfirmed ?? existingReal?.priceConfirmed ?? oldEntry?.priceConfirmed,
    priceSource: overrides?.priceSource || existingReal?.priceSource || oldEntry?.priceSource,
    priceSourceLabel:
      overrides?.priceSourceLabel || existingReal?.priceSourceLabel || oldEntry?.priceSourceLabel,
    priceRangeMin:
      overrides?.priceRangeMin ?? existingReal?.priceRangeMin ?? oldEntry?.priceRangeMin,
    priceRangeMax:
      overrides?.priceRangeMax ?? existingReal?.priceRangeMax ?? oldEntry?.priceRangeMax,
    priceSourceCount:
      overrides?.priceSourceCount ?? existingReal?.priceSourceCount ?? oldEntry?.priceSourceCount,
    liveVerifiedAt:
      overrides?.liveVerifiedAt ?? existingReal?.liveVerifiedAt ?? oldEntry?.liveVerifiedAt,
    serverPrice:
      overrides?.serverPrice ?? existingReal?.serverPrice ?? oldEntry?.serverPrice,
    visualHash: overrides?.visualHash || existingReal?.visualHash || oldEntry?.visualHash,
    thumbnailDataUrl:
      overrides?.thumbnailDataUrl || existingReal?.thumbnailDataUrl || oldEntry?.thumbnailDataUrl,
    usageCount: (existingReal?.usageCount || 0) + (oldEntry?.usageCount || 0) + 1,
    createdAt: existingReal?.createdAt || oldEntry?.createdAt || now,
    updatedAt: now,
    replacedTempCodes: Array.from(
      new Set([...(existingReal?.replacedTempCodes || []), ...(oldEntry?.replacedTempCodes || []), cleanTemp])
    ),
  };

  delete bundle.itemsByCode[cleanTemp];
  bundle.itemsByCode[cleanReal] = merged;
  bundle.tempRedirects[cleanTemp] = cleanReal;
  saveProductCatalog(bundle);

  // Sync redirect & upgraded entry to Firebase RTDB when online
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      await ensureFirebaseAuth();
      const realKey = sanitizeCatalogKey(cleanReal);
      const tempKey = sanitizeCatalogKey(cleanTemp);
      await Promise.all([
        set(ref(rtdb, `temp_code_redirects/${tempKey}`), cleanReal),
        set(ref(rtdb, `product_catalog/${realKey}`), {
          code: merged.code,
          isTemporaryCode: false,
          name: merged.name,
          brand: merged.brand || null,
          itemKind: merged.itemKind || 'product',
          categoryHint: merged.categoryHint || null,
          price: merged.serverPrice ?? merged.localPrice,
          visualHash: merged.visualHash || null,
          thumbnailDataUrl: merged.thumbnailDataUrl || null,
          replacedTempCodes: merged.replacedTempCodes || [cleanTemp],
          updatedAt: now,
        }),
        set(ref(rtdb, `product_catalog/${tempKey}`), null),
      ]);
    } catch {}
  }

  return merged;
}

/**
 * Fetches latest product entry from Firebase RTDB (following temp_code_redirects if upgraded!)
 * and falls back to OpenFoodFacts for global retail EAN/UPC barcodes.
 */
export async function lookupProductFromServerAndGlobal(
  rawCode: string
): Promise<CatalogProductEntry | null> {
  const clean = String(rawCode || '').trim();
  if (!clean) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return findLocalProductByCode(clean);
  }

  const localExisting = findLocalProductByCode(clean);

  try {
    await ensureFirebaseAuth();
    let effectiveCode = clean;
    const tempKey = sanitizeCatalogKey(clean);
    if (clean.startsWith('TMP-')) {
      const redirSnap = await get(ref(rtdb, `temp_code_redirects/${tempKey}`));
      if (redirSnap.exists() && typeof redirSnap.val() === 'string') {
        effectiveCode = redirSnap.val();
      }
    }

    const codeKey = sanitizeCatalogKey(effectiveCode);
    const snap = await get(ref(rtdb, `product_catalog/${codeKey}`));
    if (snap.exists() && snap.val()) {
      const sv = snap.val();
      const rawServerPrice = typeof sv.price === 'number' && sv.price > 0 ? sv.price : undefined;
      const isVerifiedServer =
        Boolean(sv.verifiedVersion && Number(sv.verifiedVersion) >= 2) ||
        Boolean(sv.priceSourceLabel);
      const serverPrice = isVerifiedServer ? rawServerPrice : undefined;
      const now = Date.now();
      const bundle = loadProductCatalogSync();
      if (effectiveCode !== clean) {
        bundle.tempRedirects[clean] = effectiveCode;
        delete bundle.itemsByCode[clean];
      }
      const prev = bundle.itemsByCode[effectiveCode] || localExisting;
      const merged: CatalogProductEntry = {
        id: prev?.id || `prod_${now}`,
        code: effectiveCode,
        isTemporaryCode: Boolean(sv.isTemporaryCode),
        name: sv.name || prev?.name || effectiveCode,
        brand: sv.brand || prev?.brand,
        sizeLabel: sv.sizeLabel || prev?.sizeLabel,
        packagingType: sv.packagingType || prev?.packagingType,
        itemKind: sv.itemKind || prev?.itemKind || 'product',
        categoryHint: sv.categoryHint || prev?.categoryHint,
        categoryId: prev?.categoryId,
        localPrice: prev?.localPrice && prev.localPrice > 0 ? prev.localPrice : serverPrice || 0,
        priceConfirmed: prev?.priceConfirmed,
        priceSource: prev?.priceConfirmed
          ? prev.priceSource || 'user_confirmed'
          : serverPrice
          ? 'server_verified'
          : prev?.priceSource,
        priceSourceLabel: prev?.priceConfirmed ? prev.priceSourceLabel : sv.priceSourceLabel || prev?.priceSourceLabel,
        liveVerifiedAt: prev?.liveVerifiedAt,
        serverPrice: serverPrice ?? prev?.serverPrice,
        visualHash: sv.visualHash || prev?.visualHash,
        thumbnailDataUrl: sv.thumbnailDataUrl || prev?.thumbnailDataUrl,
        usageCount: (prev?.usageCount || 0) + 1,
        createdAt: prev?.createdAt || now,
        updatedAt: Math.max(sv.updatedAt || 0, prev?.updatedAt || 0, now),
      };
      bundle.itemsByCode[effectiveCode] = merged;
      saveProductCatalog(bundle);
      return merged;
    }
  } catch {}

  // Global barcode lookup: OpenFoodFacts + OpenBeautyFacts + Relay (UPCitemdb + Amazon.eg + Jumia + Bing)
  if (/^\d{8,14}$/.test(clean)) {
    try {
      const resolved = await resolveBarcodeGlobalAndRelay(clean);
      if (resolved && resolved.name) {
        const now = Date.now();
        // Check if we had a temporary code with the same product name so we auto-upgrade it!
        const tempMatch = findLocalProductByVisualOrName(undefined, resolved.name, resolved.brand, resolved.sizeLabel);
        if (tempMatch && tempMatch.isTemporaryCode) {
          const upgraded = await upgradeTemporaryCodeToRealCode(tempMatch.code, clean, {
            name: resolved.name,
            brand: resolved.brand || undefined,
            sizeLabel: resolved.sizeLabel || undefined,
            categoryHint: resolved.categoryHint || 'Shopping',
            ...(resolved.consensusPrice && resolved.consensusPrice > 0
              ? {
                  localPrice: resolved.consensusPrice,
                  priceSource: 'live_search',
                  priceSourceLabel: resolved.priceSourceLabel,
                  priceRangeMin: resolved.priceRangeMin,
                  priceRangeMax: resolved.priceRangeMax,
                  priceSourceCount: resolved.priceSourceCount,
                  liveVerifiedAt: now,
                }
              : {}),
          });
          if (upgraded) return upgraded;
        }

        const hasLivePrice = Boolean(resolved.consensusPrice && resolved.consensusPrice > 0);
        const entry: CatalogProductEntry = {
          id: localExisting?.id || `prod_${now}`,
          code: clean,
          isTemporaryCode: false,
          name: resolved.name,
          brand: resolved.brand || localExisting?.brand,
          sizeLabel: resolved.sizeLabel || localExisting?.sizeLabel,
          canonicalKey: buildCanonicalSkuKey(resolved.name, resolved.brand, resolved.sizeLabel),
          itemKind: 'product',
          categoryHint: resolved.categoryHint || localExisting?.categoryHint || 'Shopping',
          categoryId: localExisting?.categoryId,
          localPrice:
            localExisting?.priceConfirmed && localExisting.localPrice > 0
              ? localExisting.localPrice
              : hasLivePrice
              ? resolved.consensusPrice!
              : localExisting?.localPrice || 0,
          priceConfirmed: localExisting?.priceConfirmed,
          priceSource: localExisting?.priceConfirmed
            ? localExisting.priceSource
            : hasLivePrice
            ? 'live_search'
            : localExisting?.priceSource,
          priceSourceLabel: localExisting?.priceConfirmed
            ? localExisting.priceSourceLabel
            : hasLivePrice
            ? resolved.priceSourceLabel
            : localExisting?.priceSourceLabel,
          priceRangeMin: hasLivePrice ? resolved.priceRangeMin : localExisting?.priceRangeMin,
          priceRangeMax: hasLivePrice ? resolved.priceRangeMax : localExisting?.priceRangeMax,
          priceSourceCount: hasLivePrice ? resolved.priceSourceCount : localExisting?.priceSourceCount,
          liveVerifiedAt: hasLivePrice ? now : localExisting?.liveVerifiedAt,
          serverPrice: localExisting?.serverPrice,
          usageCount: (localExisting?.usageCount || 0) + 1,
          createdAt: localExisting?.createdAt || now,
          updatedAt: now,
        };
        const bundle = loadProductCatalogSync();
        bundle.itemsByCode[clean] = entry;
        saveProductCatalog(bundle);
        return entry;
      }
    } catch {}
  }

  return localExisting;
}

/**
 * Clears unconfirmed legacy AI/estimate prices from the local catalog so
 * old inflated or outdated guesses refresh cleanly from live market search,
 * while preserving user-confirmed purchases and printed prices intact.
 */
export function clearUnconfirmedCameraPrices(): number {
  const bundle = loadProductCatalogSync();
  let cleared = 0;
  for (const [code, entry] of Object.entries(bundle.itemsByCode)) {
    if (!entry) continue;
    if (!entry.priceConfirmed && (entry.localPrice > 0 || entry.priceSource)) {
      bundle.itemsByCode[code] = {
        ...entry,
        localPrice: 0,
        priceSource: undefined,
        priceSourceLabel: undefined,
        liveVerifiedAt: undefined,
      };
      cleared++;
    }
  }
  if (cleared > 0) {
    saveProductCatalog(bundle);
  }
  return cleared;
}

/**
 * Pure policy check guarding the shared global server catalog against outliers.
 * If a user buys an item much higher/lower than the verified official Egyptian
 * retail price (e.g. airport cafe / parallel seller), their personal localPrice
 * updates cleanly, while global serverPrice remains protected at official retail.
 */
export function evaluateServerPricePromotion(params: {
  candidatePrice: number;
  existingServerPrice: number;
  liveReferencePrice?: number;
  aiWithinOfficialRange?: boolean;
  aiVerifiedPrintedPrice?: boolean;
  priceSource?: CatalogPriceSource;
  voteCount: number;
}): { promote: boolean; nextServerPrice: number; reason: string } {
  const cand = Math.round((Number(params.candidatePrice) || 0) * 100) / 100;
  const existing = Math.round((Number(params.existingServerPrice) || 0) * 100) / 100;
  const liveRef =
    typeof params.liveReferencePrice === 'number' && params.liveReferencePrice > 0
      ? Math.round(params.liveReferencePrice * 100) / 100
      : undefined;

  if (cand <= 0) {
    return { promote: false, nextServerPrice: existing, reason: 'invalid_price' };
  }

  // Live official retail check takes precedence over unverified user edits
  if (liveRef) {
    const absDiff = Math.abs(cand - liveRef);
    const ratio = cand / liveRef;
    const withinLiveBand =
      (liveRef <= 20 && absDiff <= 5) || (ratio >= 0.72 && ratio <= 1.32);

    if (!withinLiveBand) {
      // Outlier compared to live official price -> keep local only!
      // If server had no official price yet, initialize server with liveRef itself.
      if (existing <= 0) {
        return { promote: true, nextServerPrice: liveRef, reason: 'seeded_from_live_ref' };
      }
      return { promote: false, nextServerPrice: existing, reason: 'outlier_kept_local_only' };
    }
  }

  // AI official-market guard rejected outlier
  if (params.aiWithinOfficialRange === false) {
    return { promote: false, nextServerPrice: existing, reason: 'ai_rejected_outlier_local_only' };
  }

  // Bare unconfirmed AI estimates should only initialize an empty server record when live-verified or printed
  if (params.priceSource === 'ai_estimate' && !params.aiVerifiedPrintedPrice && existing > 0) {
    return { promote: false, nextServerPrice: existing, reason: 'skip_bare_ai_overwrite' };
  }

  const shouldPromote =
    existing <= 0 ||
    Math.abs(existing - cand) < 0.01 ||
    params.priceSource === 'live_search' ||
    Boolean(params.aiVerifiedPrintedPrice) ||
    params.voteCount >= 3;

  return {
    promote: shouldPromote,
    nextServerPrice: shouldPromote ? cand : existing,
    reason: shouldPromote ? 'promoted' : 'queued_vote',
  };
}

/**
 * Saves or updates a product locally AND safely reconciles with the shared Firebase RTDB catalog.
 * - `localPrice` updates for this user whenever `updateSavedPrice` is true (so personal inflated/discounted purchases save privately).
 * - Global `serverPrice` only promotes verified official retail prices (checked against live retail search / AI range / votes).
 */
export async function persistCatalogProductDecision(params: {
  code: string;
  isTemporaryCode: boolean;
  name: string;
  brand?: string;
  price: number;
  sizeLabel?: string;
  packagingType?: 'unit' | 'pack' | 'offer';
  categoryId?: string;
  categoryHint?: string;
  visualHash?: string;
  thumbnailDataUrl?: string;
  updateSavedPrice: boolean;
  userConfirmed?: boolean;
  aiVerifiedPrintedPrice?: boolean;
  priceSource?: CatalogPriceSource;
  priceSourceLabel?: string;
  priceRangeMin?: number;
  priceRangeMax?: number;
  priceSourceCount?: number;
  liveReferencePrice?: number;
}): Promise<CatalogProductEntry> {
  const bundle = loadProductCatalogSync();
  const cleanCode = String(params.code || '').trim() || allocateNextTemporaryCode();
  const now = Date.now();
  const resolvedBrand = params.brand?.trim() || undefined;
  const resolvedCanonical = buildCanonicalSkuKey(
    resolvedBrand,
    params.name,
    params.sizeLabel
  );

  // If this is a real barcode/QR, check if an existing TMP-* item has the same name/canonical key/visual hash to upgrade it!
  if (!params.isTemporaryCode && !cleanCode.startsWith('TMP-')) {
    const tempCandidate = findLocalProductByVisualOrName(
      params.visualHash,
      params.name,
      resolvedBrand,
      params.sizeLabel
    );
    if (tempCandidate && tempCandidate.isTemporaryCode && tempCandidate.code !== cleanCode) {
      const upgraded = await upgradeTemporaryCodeToRealCode(tempCandidate.code, cleanCode, {
        name: params.name,
        brand: resolvedBrand || tempCandidate.brand,
        sizeLabel: params.sizeLabel || tempCandidate.sizeLabel,
        canonicalKey: resolvedCanonical || tempCandidate.canonicalKey,
        categoryId: params.categoryId,
        categoryHint: params.categoryHint,
        localPrice: params.updateSavedPrice ? params.price : tempCandidate.localPrice || params.price,
        priceConfirmed:
          Boolean(params.userConfirmed || params.aiVerifiedPrintedPrice) || tempCandidate.priceConfirmed,
        priceSource: params.priceSource || tempCandidate.priceSource,
        priceSourceLabel: params.priceSourceLabel || tempCandidate.priceSourceLabel,
        priceRangeMin: params.priceRangeMin ?? tempCandidate.priceRangeMin,
        priceRangeMax: params.priceRangeMax ?? tempCandidate.priceRangeMax,
        priceSourceCount: params.priceSourceCount ?? tempCandidate.priceSourceCount,
        liveVerifiedAt:
          params.priceSource === 'live_search' ? now : tempCandidate.liveVerifiedAt,
        visualHash: params.visualHash || tempCandidate.visualHash,
        thumbnailDataUrl: params.thumbnailDataUrl || tempCandidate.thumbnailDataUrl,
      });
      if (upgraded) return upgraded;
    }
  }

  const existing = bundle.itemsByCode[cleanCode];
  const nextLocalPrice =
    params.updateSavedPrice || !existing || existing.localPrice <= 0
      ? params.price
      : existing.localPrice;

  const isConfirmedNow = Boolean(
    params.userConfirmed ||
      params.aiVerifiedPrintedPrice ||
      (params.updateSavedPrice && existing?.priceConfirmed)
  );

  const entry: CatalogProductEntry = {
    id: existing?.id || `prod_${now}`,
    code: cleanCode,
    isTemporaryCode: params.isTemporaryCode,
    name: params.name.trim() || existing?.name || cleanCode,
    brand: resolvedBrand || existing?.brand,
    sizeLabel: params.sizeLabel || existing?.sizeLabel,
    canonicalKey: resolvedCanonical || existing?.canonicalKey,
    packagingType: params.packagingType || existing?.packagingType,
    itemKind: existing?.itemKind || 'product',
    categoryId: params.categoryId || existing?.categoryId,
    categoryHint: params.categoryHint || existing?.categoryHint,
    localPrice: Math.round(nextLocalPrice * 100) / 100,
    priceConfirmed: isConfirmedNow || existing?.priceConfirmed,
    priceSource: params.priceSource || (isConfirmedNow ? 'user_confirmed' : existing?.priceSource),
    priceSourceLabel: params.priceSourceLabel || existing?.priceSourceLabel,
    priceRangeMin: params.priceRangeMin ?? existing?.priceRangeMin,
    priceRangeMax: params.priceRangeMax ?? existing?.priceRangeMax,
    priceSourceCount: params.priceSourceCount ?? existing?.priceSourceCount,
    liveVerifiedAt:
      params.priceSource === 'live_search' ? now : existing?.liveVerifiedAt,
    serverPrice: existing?.serverPrice,
    visualHash: params.visualHash || existing?.visualHash,
    thumbnailDataUrl: params.thumbnailDataUrl || existing?.thumbnailDataUrl,
    usageCount: (existing?.usageCount || 0) + 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    pendingServerSync: typeof navigator !== 'undefined' && !navigator.onLine,
  };

  bundle.itemsByCode[cleanCode] = entry;
  saveProductCatalog(bundle);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return entry;
  }

  // Only propose syncing candidate price to global server catalog if price is meaningful
  // AND strictly verified (userConfirmed, printed_label, or live_search consensus — NEVER bare ai_estimate).
  const canProposeToServer =
    params.price > 0 &&
    (Boolean(params.userConfirmed) ||
      Boolean(params.aiVerifiedPrintedPrice) ||
      params.priceSource === 'live_search');

  if (canProposeToServer) {
    try {
      await ensureFirebaseAuth();
      const codeKey = sanitizeCatalogKey(cleanCode);
      const nodeRef = ref(rtdb, `product_catalog/${codeKey}`);
      const snap = await get(nodeRef);
      const sv = snap.exists() ? snap.val() : null;
      const roundedPrice = Math.round(params.price * 100) / 100;
      const existingServerPrice =
        sv && typeof sv.price === 'number' && (Number(sv.verifiedVersion) >= 2 || Boolean(sv.priceSourceLabel))
          ? sv.price
          : 0;

      // Run AI/live sanity guard whenever a user submits/edits a price differing >15% from existing serverPrice
      // or when initializing a user-confirmed custom price without liveReferencePrice
      let liveRef = params.liveReferencePrice;
      let aiWithinOfficialRange: boolean | undefined = undefined;
      const differsFromServer =
        existingServerPrice > 0 &&
        Math.abs(roundedPrice - existingServerPrice) / existingServerPrice > 0.15;

      if (
        !liveRef &&
        params.priceSource !== 'live_search' &&
        !params.aiVerifiedPrintedPrice &&
        (differsFromServer || (params.userConfirmed && existingServerPrice <= 0))
      ) {
        const guard = await verifyOfficialRangeBeforeServerSync({
          name: entry.name,
          barcode: params.isTemporaryCode ? undefined : cleanCode,
          sizeLabel: entry.sizeLabel,
          categoryHint: entry.categoryHint,
          candidatePrice: roundedPrice,
          existingServerPrice,
        });
        liveRef = guard.liveOfficialPrice ?? liveRef;
        aiWithinOfficialRange = guard.isOfficialRetail;
      }

      if (!sv && roundedPrice > 0) {
        const decision = evaluateServerPricePromotion({
          candidatePrice: roundedPrice,
          existingServerPrice: 0,
          liveReferencePrice: liveRef,
          aiWithinOfficialRange,
          aiVerifiedPrintedPrice: params.aiVerifiedPrintedPrice,
          priceSource: params.priceSource,
          voteCount: 1,
        });
        if (decision.nextServerPrice > 0) {
          const officialKey = `p_${Math.round(decision.nextServerPrice * 100)}`;
          await set(nodeRef, {
            code: cleanCode,
            isTemporaryCode: params.isTemporaryCode,
            name: entry.name,
            sizeLabel: entry.sizeLabel || null,
            packagingType: entry.packagingType || 'unit',
            categoryHint: entry.categoryHint || null,
            price: decision.nextServerPrice,
            verifiedVersion: 2,
            priceSourceLabel:
              decision.reason === 'seeded_from_live_ref'
                ? params.priceSourceLabel || 'Live Retail'
                : params.priceSourceLabel || null,
            visualHash: entry.visualHash || null,
            thumbnailDataUrl: entry.thumbnailDataUrl || null,
            priceRequests: {
              [officialKey]: { price: decision.nextServerPrice, count: 1, lastRequestedAt: now },
            },
            updatedAt: now,
          });
          entry.serverPrice = decision.nextServerPrice;
        }
        entry.pendingServerSync = false;
        bundle.itemsByCode[cleanCode] = entry;
        saveProductCatalog(bundle);
      } else if (sv && roundedPrice > 0) {
        const priceKey = `p_${Math.round(roundedPrice * 100)}`;
        const priceRequests: Record<string, ProductPriceVote> = { ...(sv.priceRequests || {}) };
        const prevVote = priceRequests[priceKey] || { price: roundedPrice, count: 0, lastRequestedAt: 0 };
        const nextCount = (prevVote.count || 0) + 1;
        priceRequests[priceKey] = {
          price: roundedPrice,
          count: nextCount,
          lastRequestedAt: now,
        };

        const decision = evaluateServerPricePromotion({
          candidatePrice: roundedPrice,
          existingServerPrice,
          liveReferencePrice: liveRef,
          aiWithinOfficialRange,
          aiVerifiedPrintedPrice: params.aiVerifiedPrintedPrice,
          priceSource: params.priceSource,
          voteCount: nextCount,
        });

        await set(nodeRef, {
          ...sv,
          code: cleanCode,
          isTemporaryCode: params.isTemporaryCode,
          name: entry.name || sv.name,
          sizeLabel: entry.sizeLabel || sv.sizeLabel || null,
          packagingType: entry.packagingType || sv.packagingType || 'unit',
          categoryHint: entry.categoryHint || sv.categoryHint || null,
          visualHash: entry.visualHash || sv.visualHash || null,
          thumbnailDataUrl: entry.thumbnailDataUrl || sv.thumbnailDataUrl || null,
          price: decision.nextServerPrice,
          verifiedVersion: 2,
          priceSourceLabel: decision.promote
            ? params.priceSourceLabel || sv.priceSourceLabel || null
            : sv.priceSourceLabel || null,
          priceRequests: decision.promote
            ? { [priceKey]: { price: decision.nextServerPrice, count: nextCount, lastRequestedAt: now } }
            : priceRequests,
          updatedAt: now,
        });

        entry.serverPrice = decision.nextServerPrice;
        entry.pendingServerSync = false;
        bundle.itemsByCode[cleanCode] = entry;
        saveProductCatalog(bundle);
      }
    } catch {}
  }

  return entry;
}

async function fetchCameraAiConfigInMemory(): Promise<{
  apiKey?: string;
  model?: string;
  priceSearchUrl?: string;
}> {
  const cfg = await loadAiRuntimeConfig();
  return {
    apiKey: cfg.geminiKeys[0],
    model: cfg.model,
    priceSearchUrl: resolvePriceSearchEndpoint(cfg),
  };
}

export async function callGeminiJsonPrompt(
  prompt: string,
  imageBase64?: string,
  mimeType: string = 'image/jpeg',
  options?: { useGrounding?: boolean; signal?: AbortSignal }
): Promise<any> {
  const res = await callMultiProviderVisionJson({
    prompt,
    imageBase64,
    mimeType,
    useGrounding: options?.useGrounding,
    signal: options?.signal,
  });
  return res.data;
}

export interface LivePriceSnippet {
  domain: string;
  tier: string;
  title: string;
  snippet: string;
  prices: number[];
}

export interface LiveSearchQueryItem {
  query: string;
  altQuery?: string;
  barcode?: string;
  categoryHint?: string;
  itemKind?: string;
  packagingType?: 'unit' | 'pack' | 'offer';
  sizeNum?: number;
  forceRefresh?: boolean;
}

export interface PriceConsensusCandidate {
  price: number;
  domain?: string;
  tier?: string;
  storeName?: string;
}

export interface PriceConsensusResult {
  consensusPrice: number;
  minPrice: number;
  maxPrice: number;
  sourceCount: number;
  sourceLabel?: string;
}

const KNOWN_ARABIC_STORE_NAMES: Record<string, { ar: string; en: string }> = {
  'carrefouregypt.com': { ar: 'كارفور', en: 'Carrefour' },
  'spinneys-egypt.com': { ar: 'سبينيز', en: 'Spinneys' },
  'hyperone.com.eg': { ar: 'هايبروان', en: 'HyperOne' },
  'seoudi.com': { ar: 'سعودي', en: 'Seoudi' },
  'kazyon.com': { ar: 'كازيون', en: 'Kazyon' },
  'bim.eg': { ar: 'بيم', en: 'Bim' },
  'gourmetegypt.com': { ar: 'جورميه', en: 'Gourmet' },
  'amazon.eg': { ar: 'أمازون', en: 'Amazon.eg' },
  'noon.com': { ar: 'نون', en: 'Noon' },
  'jumia.com.eg': { ar: 'جوميا', en: 'Jumia' },
  'breadfast.com': { ar: 'بريدفاست', en: 'Breadfast' },
  'talabat.com': { ar: 'طلبات', en: 'Talabat' },
  'instashop.com': { ar: 'إنستاشوب', en: 'Instashop' },
  'dwaprices.com': { ar: 'دواء برايس', en: 'DwaPrices' },
  'chefaa.com': { ar: 'شفاء', en: 'Chefaa' },
  'elezabypharmacy.com': { ar: 'العزبي', en: 'El Ezaby' },
  'btech.com': { ar: 'بي تك', en: 'B.TECH' },
  '2b.com.eg': { ar: 'تو بي', en: '2B' },
  'tradeline.com': { ar: 'تريدلاين', en: 'Tradeline' },
  'kanbkam.com': { ar: 'كان بكام', en: 'Kanbkam' },
  'eg.pricena.com': { ar: 'برايسنا', en: 'Pricena' },
  'mazaya.com.eg': { ar: 'مزايا', en: 'Mazaya' },
  'faces.com': { ar: 'فيسز', en: 'Faces' },
  'prices.openfoodfacts.org': { ar: 'OpenPrices', en: 'OpenPrices' },
};

function formatHumanStoreName(domain: string, fallbackName: string | undefined, language: 'ar' | 'en'): string {
  const cleanDomain = String(domain || '').toLowerCase().replace(/^www\./, '');
  for (const [key, labels] of Object.entries(KNOWN_ARABIC_STORE_NAMES)) {
    if (cleanDomain.includes(key)) {
      return language === 'ar' ? labels.ar : labels.en;
    }
  }
  if (fallbackName && fallbackName.trim()) return fallbackName.trim();
  return cleanDomain.split('.')[0] || (language === 'ar' ? 'متجر' : 'Store');
}

function getCandidateTierWeight(tier?: string): number {
  switch (tier) {
    case 'open_prices':
    case 'official_pharmacy':
    case 'official_hypermarket':
    case 'authorized_retail':
      return 2.0;
    case 'price_aggregator':
      return 1.75;
    case 'general':
      return 1.4;
    default:
      return 1.1;
  }
}

/**
 * Finds the most repeated official consumer retail price cluster ("أكتر سعر اتكرر بينهم")
 * across independent stores, returning weighted consensus median, min–max range, and source count.
 */
export function computeRetailPriceConsensus(
  candidates: PriceConsensusCandidate[],
  language: 'ar' | 'en' = 'ar'
): PriceConsensusResult | null {
  const clean = candidates
    .filter((c) => Number.isFinite(c.price) && c.price >= 1 && c.price <= 500000)
    .map((c, idx) => ({
      price: Math.round(c.price * 100) / 100,
      domain: String(c.domain || `src_${idx}`).toLowerCase().replace(/^www\./, ''),
      tier: c.tier || 'general',
      storeName: c.storeName,
    }));

  if (clean.length === 0) return null;

  // One strongest observation per unique store domain+price pair
  const uniqueMap = new Map<string, (typeof clean)[number]>();
  for (const c of clean) {
    const key = `${c.domain}|${Math.round(c.price * 10)}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, c);
    }
  }
  const deduped = Array.from(uniqueMap.values());

  if (deduped.length === 1) {
    const only = deduped[0];
    return {
      consensusPrice: only.price,
      minPrice: only.price,
      maxPrice: only.price,
      sourceCount: 1,
      sourceLabel: formatHumanStoreName(only.domain, only.storeName, language),
    };
  }

  let bestCluster: typeof deduped = [];
  let bestScore = -1;

  for (const anchor of deduped) {
    const tol = anchor.price <= 35 ? 4.5 : anchor.price * 0.14;
    const members = deduped.filter((c) => Math.abs(c.price - anchor.price) <= tol);

    // One vote per domain inside cluster (use closest price to anchor if same domain repeated)
    const byDomain = new Map<string, (typeof deduped)[number]>();
    for (const m of members) {
      const existing = byDomain.get(m.domain);
      if (!existing || Math.abs(m.price - anchor.price) < Math.abs(existing.price - anchor.price)) {
        byDomain.set(m.domain, m);
      }
    }
    const distinctMembers = Array.from(byDomain.values());
    const weightSum = distinctMembers.reduce((acc, m) => acc + getCandidateTierWeight(m.tier), 0);
    // Favor cluster repeated across maximum distinct sources first, then tier weight
    const score = distinctMembers.length * 3 + weightSum;
    if (
      score > bestScore ||
      (Math.abs(score - bestScore) < 0.01 && distinctMembers.length > bestCluster.length)
    ) {
      bestScore = score;
      bestCluster = distinctMembers;
    }
  }

  if (bestCluster.length === 0) return null;

  const sorted = [...bestCluster].sort((a, b) => a.price - b.price);
  const totalWeight = sorted.reduce((acc, m) => acc + getCandidateTierWeight(m.tier), 0);
  let accW = 0;
  let medianPrice = sorted[Math.floor(sorted.length / 2)].price;
  for (const m of sorted) {
    accW += getCandidateTierWeight(m.tier);
    if (accW >= totalWeight / 2) {
      medianPrice = m.price;
      break;
    }
  }

  // Round cleanly: integer for >= 20 EGP unless stores cluster at explicit .5/.95
  const roundedConsensus =
    medianPrice >= 20 && Math.abs(medianPrice - Math.round(medianPrice)) < 0.2
      ? Math.round(medianPrice)
      : Math.round(medianPrice * 100) / 100;

  const minPrice = Math.round(sorted[0].price * 100) / 100;
  const maxPrice = Math.round(sorted[sorted.length - 1].price * 100) / 100;
  const topStores = Array.from(
    new Set(
      [...bestCluster]
        .sort((a, b) => getCandidateTierWeight(b.tier) - getCandidateTierWeight(a.tier))
        .map((m) => formatHumanStoreName(m.domain, m.storeName, language))
    )
  ).slice(0, 3);

  return {
    consensusPrice: roundedConsensus,
    minPrice,
    maxPrice,
    sourceCount: bestCluster.length,
    sourceLabel: topStores.join(' • '),
  };
}

export interface AiRecognizedObjectResult {
  name: string;
  brand?: string;
  sizeLabel?: string;
  itemKind: 'product' | 'ticket' | 'device' | 'bill' | 'other';
  estimatedPrice: number;
  printedPriceVisible: boolean;
  priceSource: CatalogPriceSource;
  priceSourceLabel?: string;
  priceRangeMin?: number;
  priceRangeMax?: number;
  priceSourceCount?: number;
  packagingType?: 'unit' | 'pack' | 'offer';
  packCount?: number;
  authenticityStatus?: 'original' | 'suspected_fake' | 'has_counterfeits' | null;
  authenticityNote?: string;
  categoryHint: string;
  detectedCode?: string;
  transactionType: 'expense' | 'income';
}

export type CameraScanProgressStage = 'preparing' | 'identifying' | 'pricing' | 'done';

export interface CameraScanProgressUpdate {
  stage: CameraScanProgressStage;
  percent: number;
  label: string;
  detail?: string;
  detectedItems?: Array<{ name: string; quantity: number; sizeLabel?: string; unitPrice?: number }>;
  priceSummary?: string;
}

export interface AiRecognizedMultiItem {
  name: string;
  brand?: string;
  sizeLabel?: string;
  searchQuery?: string;
  searchQueryEn?: string;
  retailChannelHint?: 'kiosk_everyday' | 'supermarket' | 'brand_retail';
  quantity: number;
  unitPrice: number;
  printedPriceVisible: boolean;
  priceSource: CatalogPriceSource;
  priceSourceLabel?: string;
  priceRangeMin?: number;
  priceRangeMax?: number;
  priceSourceCount?: number;
  packagingType?: 'unit' | 'pack' | 'offer';
  packCount?: number;
  authenticityStatus?: 'original' | 'suspected_fake' | 'has_counterfeits' | null;
  authenticityNote?: string;
  itemKind: 'product' | 'ticket' | 'device' | 'bill' | 'other';
  categoryHint: string;
  detectedCode?: string;
}

export interface AiRecognizedMultiResult {
  items: AiRecognizedMultiItem[];
  transactionType: 'expense' | 'income';
  primaryCategoryHint: string;
}

const VALID_ITEM_KINDS = new Set(['product', 'ticket', 'device', 'bill', 'other']);
const VALID_AUTH_STATUSES = new Set(['original', 'suspected_fake', 'has_counterfeits']);

function sanitizePositivePrice(raw: unknown): number {
  const num = Number(String(raw ?? 0).replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
}

export function resolvePromptCurrencyLabel(currencySymbol: string): string {
  const clean = String(currencySymbol || '').trim();
  if (!clean || clean === '£' || clean === 'ج.م' || clean.toUpperCase() === 'EGP') {
    return 'EGP (Egyptian Pound / جنيه مصري — Egypt official retail shelf prices ONLY, NOT GBP or USD)';
  }
  return clean;
}

async function fetchDirectOpenPrices(barcode: string, externalSignal?: AbortSignal): Promise<LivePriceSnippet[]> {
  if (!/^\d{8,14}$/.test(barcode)) return [];
  if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  try {
    const res = await fetch(
      `https://prices.openfoodfacts.org/api/v1/prices?product_code=${encodeURIComponent(barcode)}&currency=EGP&page_size=4`,
      { signal: controller.signal }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    return items
      .filter((it: any) => typeof it?.price === 'number' && it.price > 0)
      .map((it: any) => ({
        domain: 'prices.openfoodfacts.org',
        tier: 'open_prices',
        title: `OpenPrices (${barcode})`,
        snippet: `${it.price} ${it.currency || 'EGP'} (${it.date || ''})`,
        prices: [Number(it.price)],
      }));
  } catch {
    if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return [];
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function fetchLiveRetailSnippetsBatch(
  queries: LiveSearchQueryItem[],
  externalSignal?: AbortSignal
): Promise<LivePriceSnippet[][]> {
  if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (queries.length === 0) return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return queries.map(() => []);

  const cfg = await fetchCameraAiConfigInMemory();
  if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const relayUrl = cfg.priceSearchUrl;

  const openPricesPromise = Promise.all(
    queries.map((q) => (q.barcode ? fetchDirectOpenPrices(q.barcode, externalSignal) : Promise.resolve([])))
  );

  const relayPromise: Promise<LivePriceSnippet[][]> = relayUrl
    ? (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 11500);
        const onExternalAbort = () => controller.abort();
        externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
        try {
          // text/plain avoids CORS OPTIONS preflight failures on Google Apps Script Web Apps
          const res = await fetch(relayUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ items: queries.slice(0, 6) }),
            signal: controller.signal,
          });
          if (!res.ok) return queries.map(() => []);
          const data = await res.json();
          const rows = Array.isArray(data?.results) ? data.results : [];
          return queries.map((_, i) =>
            Array.isArray(rows[i]?.snippets) ? (rows[i].snippets as LivePriceSnippet[]) : []
          );
        } catch {
          if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
          return queries.map(() => []);
        } finally {
          clearTimeout(timer);
          externalSignal?.removeEventListener('abort', onExternalAbort);
        }
      })()
    : Promise.resolve(queries.map(() => []));

  const [openLists, relayLists] = await Promise.all([openPricesPromise, relayPromise]);
  return queries.map((_, idx) =>
    filterValidPriceSnippets(
      [...(openLists[idx] || []), ...(relayLists[idx] || [])],
      queries[idx]?.query,
      queries[idx]?.sizeNum,
      queries[idx]?.itemKind,
      queries[idx]?.packagingType || 'unit'
    )
  );
}

/**
 * Returns true if a retail listing title/snippet describes a perfume decant, sample, tester,
 * or inspired clone/body mist rather than an authentic full-size retail bottle.
 */
export function isDecantOrCloneText(
  text: string,
  targetQuery?: string,
  sizeNum?: number,
  itemKind?: string
): boolean {
  if (itemKind && itemKind !== 'product') return false;
  const qLower = String(targetQuery || '').toLowerCase();
  if (/(decant|sample|tester|mini|clone|inspired|splash|mist|تقسيم|عينة|تستر|محاكاة|مستوحى|تركيب|كوبي|تقليد|سبلاش|ميست|\b5\s*ml\b|\b10\s*ml\b|5\s*مل|10\s*مل)/i.test(qLower)) {
    return false;
  }
  const combined = String(text || '').toLowerCase();
  if (/(تقسيم|عينات|عينة|تستر\s*عطر|تستر\b|محاكاة|مستوحى\s*من|تركيب\s*عطر|كوبي|فرست\s*كوبي|هاي\s*كوبي|سوبر\s*كوبي|اوريجينال\s*كوبي|تقليد|بديل\s*ارخص|نفس\s*الريحة|معطر\s*جسم|بودي\s*سبلاش|بودي\s*ميست|بادي\s*سبلاش|بادي\s*ميست|زيت\s*عطري|decant|vial|sample\s*size|inspired\s*by|high\s*copy|first\s*copy|mirror\s*copy|perfume\s*oil|body\s*mist|body\s*splash|\bclone\b|\bdupe\b)/i.test(combined)) {
    return true;
  }
  if ((sizeNum || 0) >= 25 && /\b(2|3|5|8|10|12|15|20|25)\s*(ml|مل)\b/i.test(combined)) {
    return true;
  }
  return false;
}

function normalizeDigitsToAscii(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function isSmallKioskProduct(
  name: string,
  sizeLabel?: string,
  _categoryHint?: string
): boolean {
  const combined = normalizeDigitsToAscii(`${name || ''} ${sizeLabel || ''}`).toLowerCase();
  if (
    /(مناديل\s*(?:جيب|سحب\s*صغير|ميني)|باكو\s*مناديل|كيس\s*مناديل|pocket\s*tissue|mini\s*tissue|travel\s*tissue|لبان|علكة|تشكلتس|كلورتس|مصاصة|بونبون|ولاعة)/i.test(
      combined
    )
  ) {
    return true;
  }
  const sheetMatch = combined.match(/(\d{1,4})\s*(?:منديل|ورقة|ورقه|sheets?|pulls?)/i);
  if (sheetMatch && /(مناديل|tissue)/i.test(combined)) {
    const count = parseInt(sheetMatch[1], 10);
    if (count > 0 && count <= 150) return true;
  }
  return false;
}

export function isMismatchedLargeSheetOrBoxListing(
  listingText: string,
  targetName?: string,
  targetSizeLabel?: string
): boolean {
  const targetCombined = normalizeDigitsToAscii(`${targetName || ''} ${targetSizeLabel || ''}`).toLowerCase();
  const isTargetSmallTissue =
    /(مناديل\s*(?:جيب|سحب\s*صغير|ميني)|باكو\s*مناديل|pocket\s*tissue|mini\s*tissue|صغير)/i.test(targetCombined) &&
    /(مناديل|tissue)/i.test(targetCombined);
  const targetSheetMatch = targetCombined.match(/(\d{1,4})\s*(?:منديل|ورقة|ورقه|sheets?|pulls?)/i);
  const targetSheets = targetSheetMatch ? parseInt(targetSheetMatch[1], 10) : 0;

  if (!isTargetSmallTissue && !(targetSheets > 0 && targetSheets <= 120 && /(مناديل|tissue)/i.test(targetCombined))) {
    return false;
  }

  const listing = normalizeDigitsToAscii(listingText).toLowerCase();
  const listSheetMatch = listing.match(/(?:^|[^\d])(\d{3,4})\s*(?:منديل|ورقة|ورقه|sheets?|pulls?)/i);
  if (listSheetMatch && parseInt(listSheetMatch[1], 10) >= 250) {
    return true;
  }
  if (/(فليكسي\s*(?:500|550)|عبوة\s*عائلية|علبة\s*كبيرة|family\s*pack|mega\s*box|3\s*طبقات\s*550|550\s*منديل|500\s*منديل)/i.test(listing)) {
    return true;
  }
  return false;
}

export function shouldRejectInflatedOnlinePriceForKioskItem(params: {
  name: string;
  sizeLabel?: string;
  packagingType?: 'unit' | 'pack' | 'offer';
  stage1Price: number;
  retailChannelHint?: string;
  onlinePrice: number;
  onlineSourceCount?: number;
  matchedSmallSizeExplicitly?: boolean;
}): boolean {
  if ((params.packagingType || 'unit') !== 'unit') return false;
  if (params.matchedSmallSizeExplicitly) return false;
  const basePrice = Number(params.stage1Price) || 0;
  const webPrice = Number(params.onlinePrice) || 0;
  if (basePrice <= 0 || basePrice > 15 || webPrice <= 0) return false;

  const isKiosk =
    params.retailChannelHint === 'kiosk_everyday' ||
    isSmallKioskProduct(params.name, params.sizeLabel);
  if (!isKiosk) return false;

  return webPrice > basePrice * 3;
}

/**
 * Returns true if a listing title/snippet describes a multi-unit carton, box, bundle, or limited-time
 * promotional offer rather than a single standalone item in normal retail conditions.
 */
export function isMultipackOrOfferText(
  text: string,
  targetQuery?: string,
  packagingType: 'unit' | 'pack' | 'offer' = 'unit'
): boolean {
  if (packagingType !== 'unit') return false;
  const qLower = normalizeDigitsToAscii(String(targetQuery || '')).toLowerCase();
  if (
    /(كرتونة|كرتونه|كرتون|باكتة|باكته|باكت|عبوة\s*من|مجموعة|عرض|جملة|شدة|قطعتين|عبوتين|علبتين|باكيتين|pack\s*of|box\s*of|carton|bundle|combo|multipack|offer|\b\d+\s*(?:pcs|pieces|قطع|قطعة)\b|[x×]\s*\d+)/i.test(
      qLower
    )
  ) {
    return false;
  }
  const combined = normalizeDigitsToAscii(String(text || '')).toLowerCase();
  return /(كرتونة|كرتونه|باكتة|باكته|دستة|دسته|بالجملة|جملة|شدة|شريط|عبوة\s*متعددة|عبوه\s*متعدده|عبوات\s*متعددة|عبوات\s*متعدده|متعددة\s*العبوات|عبوة\s*من\s*(?:قطعتين|عبوتين|علبتين|باكيتين|باكتين|\d+)|عبوه\s*من\s*(?:قطعتين|عبوتين|علبتين|باكيتين|باكتين|\d+)|مجموعة\s*من\s*(?:قطعتين|عبوتين|علبتين|\d+)|(?:^|[\s\-–—()،,/])(?:كرتون|باكت|قطعتين|عبوتين|علبتين|باكيتين|باكتين)(?=$|[\s\-–—()،,/])|عرض\s*(?:خاص|التوفير|مجمع|قطعتين|\d+\s*\+\s*\d+|\d+\s*قطع)|اشتري\s*\d+|(?:^|[\s\-–—()،,/])\d+\s*(?:قطعة|قطعه|قطع|حبة|حبه|حبات|أكياس|اكياس|علب|عبوات|أكواب|اكواب|باكيت|باكت)(?=$|[\s\-–—()،,/])|\bpack\s*of\s*\d+\b|\bbox\s*of\s*\d+\b|\bcase\s*of\s*\d+\b|\bdisplay\s*box\b|\bcarton\b|\bmultipack\b|\bbundle\b|\bcombo\b|\bwholesale\b|\bflash\s*deal\b|\bbuy\s*\d+\s*get\b|\b\d+\s*(?:pcs|pieces|packs|packets|count|sachets)\b|[x×]\s*(?:[2-9]|\d{2,})\b)/i.test(
    combined
  );
}

export function filterValidPriceSnippets(
  snippets: LivePriceSnippet[],
  targetQuery?: string,
  sizeNum?: number,
  itemKind?: string,
  packagingType: 'unit' | 'pack' | 'offer' = 'unit'
): LivePriceSnippet[] {
  return snippets.filter((s) => {
    const combined = `${s.title} ${s.snippet} ${s.domain}`;
    if (isDecantOrCloneText(combined, targetQuery, sizeNum, itemKind)) return false;
    if (isMultipackOrOfferText(combined, targetQuery, packagingType)) return false;
    if (isMismatchedLargeSheetOrBoxListing(combined, targetQuery)) return false;
    return true;
  });
}

async function fetchOffFamilyMeta(
  baseHost: 'world.openfoodfacts.org' | 'world.openbeautyfacts.org',
  barcode: string
): Promise<{ name: string; brand?: string; sizeLabel?: string } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://${baseHost}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_ar,brands,quantity`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const p = data?.product;
    const foundName = String(p?.product_name_ar || p?.product_name || '').trim();
    if (!foundName) return null;
    const brand = String(p?.brands || '').split(',')[0]?.trim() || undefined;
    const qtyStr = String(p?.quantity || '').trim() || undefined;
    let fullName =
      brand && !foundName.toLowerCase().includes(brand.toLowerCase())
        ? `${foundName} (${brand})`
        : foundName;
    if (qtyStr && !fullName.toLowerCase().includes(qtyStr.toLowerCase())) {
      fullName = `${fullName} ${qtyStr}`.trim();
    }
    return { name: fullName, brand, sizeLabel: qtyStr };
  } catch {
    return null;
  }
}

export async function resolveBarcodeGlobalAndRelay(barcode: string): Promise<{
  name: string;
  brand?: string;
  sizeLabel?: string;
  categoryHint?: string;
  consensusPrice?: number;
  priceSourceLabel?: string;
  priceRangeMin?: number;
  priceRangeMax?: number;
  priceSourceCount?: number;
} | null> {
  const clean = String(barcode || '').trim();
  if (!/^\d{8,14}$/.test(clean)) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const cfg = await fetchCameraAiConfigInMemory();
  const relayUrl = cfg.priceSearchUrl;

  const [foodMeta, beautyMeta, directOpenPrices, relayRow] = await Promise.all([
    fetchOffFamilyMeta('world.openfoodfacts.org', clean),
    fetchOffFamilyMeta('world.openbeautyfacts.org', clean),
    fetchDirectOpenPrices(clean),
    relayUrl
      ? (async (): Promise<any | null> => {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 11500);
            const res = await fetch(relayUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({ items: [{ query: '', barcode: clean }] }),
              signal: controller.signal,
            });
            clearTimeout(timer);
            if (!res.ok) return null;
            const data = await res.json();
            return Array.isArray(data?.results) ? data.results[0] || null : null;
          } catch {
            return null;
          }
        })()
      : Promise.resolve(null),
  ]);

  const relayInfo = relayRow?.barcodeProductInfo;
  let name = '';
  let brand: string | undefined;
  let sizeLabel: string | undefined;
  let categoryHint = 'Shopping';

  if (foodMeta?.name) {
    name = foodMeta.name;
    brand = foodMeta.brand;
    sizeLabel = foodMeta.sizeLabel;
    categoryHint = 'Food & Dining';
  } else if (beautyMeta?.name) {
    name = beautyMeta.name;
    brand = beautyMeta.brand;
    sizeLabel = beautyMeta.sizeLabel;
    categoryHint = 'Shopping';
  } else if (relayInfo && typeof relayInfo.name === 'string' && relayInfo.name.trim()) {
    const rName = relayInfo.name.trim();
    const rBrand = typeof relayInfo.brand === 'string' ? relayInfo.brand.trim() : undefined;
    const rQty = typeof relayInfo.quantity === 'string' ? relayInfo.quantity.trim() : undefined;
    brand = rBrand || undefined;
    sizeLabel = rQty || undefined;
    name = rBrand && !rName.toLowerCase().includes(rBrand.toLowerCase()) ? `${rBrand} ${rName}` : rName;
    if (rQty && !name.toLowerCase().includes(rQty.toLowerCase())) {
      name = `${name} ${rQty}`.trim();
    }
  }

  if (!name) return null;

  const sizeNum = extractSizeNumeric(sizeLabel || name);
  const allSnippets = filterValidPriceSnippets(
    [
      ...directOpenPrices,
      ...(Array.isArray(relayRow?.snippets) ? (relayRow.snippets as LivePriceSnippet[]) : []),
    ],
    name,
    sizeNum,
    'product'
  );

  // Extract consensus price directly from verified OpenPrices or token-matched store cards
  const matchTokens = [brand, ...name.split(/[\s\-(),/]+/)]
    .map((t) => String(t || '').trim().toLowerCase())
    .filter((t) => t.length >= 3);

  const candidates: PriceConsensusCandidate[] = [];
  for (const s of allSnippets) {
    if (!Array.isArray(s.prices) || s.prices.length === 0) continue;
    const hay = `${s.title} ${s.snippet}`.toLowerCase();
    const isOpenPrice = s.tier === 'open_prices';
    const hasTokenOverlap = matchTokens.some((tok) => hay.includes(tok));
    if (!isOpenPrice && matchTokens.length > 0 && !hasTokenOverlap) continue;
    candidates.push({
      price: s.prices[0],
      domain: s.domain,
      tier: s.tier,
      storeName: s.domain,
    });
  }

  const consensus = computeRetailPriceConsensus(candidates, 'ar');
  return {
    name,
    brand,
    sizeLabel,
    categoryHint,
    consensusPrice: consensus?.consensusPrice,
    priceSourceLabel: consensus?.sourceLabel,
    priceRangeMin: consensus?.minPrice,
    priceRangeMax: consensus?.maxPrice,
    priceSourceCount: consensus?.sourceCount,
  };
}

async function verifyOfficialRangeBeforeServerSync(params: {
  name: string;
  barcode?: string;
  sizeLabel?: string;
  categoryHint?: string;
  candidatePrice: number;
  existingServerPrice?: number;
}): Promise<{ isOfficialRetail: boolean; liveOfficialPrice?: number }> {
  try {
    const queryStr = [params.name, params.sizeLabel].filter(Boolean).join(' ').trim();
    const snippetLists = await fetchLiveRetailSnippetsBatch([
      {
        query: queryStr,
        barcode: params.barcode,
        categoryHint: params.categoryHint,
      },
    ]);
    const snippets = snippetLists[0] || [];
    const snippetText = snippets
      .slice(0, 6)
      .map((s) => `[${s.tier}] ${s.domain}: ${s.title} | ${s.snippet} (prices: ${s.prices.join(', ')})`)
      .join('\n');

    const prompt = `You validate whether a user's submitted purchase price matches the OFFICIAL public consumer retail price in Egypt (Carrefour/Kazyon/Bim/HyperOne/official pharmacy/authorized dealer — NOT inflated airport/cafe/hotel/reseller markups and NOT wholesale).
Product: "${params.name}"${params.sizeLabel ? ` (${params.sizeLabel})` : ''}${params.barcode ? ` [Barcode: ${params.barcode}]` : ''}
Submitted candidate price: ${params.candidatePrice} EGP
Previous global server price: ${params.existingServerPrice || 'none'} EGP
${snippetText ? `Live store snippets:\n${snippetText}` : 'No live snippets available; use standard Egyptian market knowledge.'}
Return ONLY valid JSON:
{
  "liveOfficialPrice": 0,
  "isCandidateOfficialRetail": true
}
Rules:
- Set "liveOfficialPrice" to the true official retail price in EGP (if known or clearly visible in snippets, else 0).
- Set "isCandidateOfficialRetail": false if ${params.candidatePrice} is noticeably above/below normal official retail (e.g. >32% higher like a tourist/cafe markup, or <70% like a dump/wrong size), else true.`;

    const res = await callGeminiJsonPrompt(prompt);
    const liveOfficial = sanitizePositivePrice(res?.liveOfficialPrice);
    const isOk = res?.isCandidateOfficialRetail !== false;
    return {
      isOfficialRetail: isOk,
      liveOfficialPrice: liveOfficial > 0 ? liveOfficial : undefined,
    };
  } catch {
    return { isOfficialRetail: true };
  }
}

function extractAndFilterObservations(
  rawObs: any[],
  opts: {
    targetName?: string;
    sizeNum?: number;
    itemKind?: string;
    packagingType?: 'unit' | 'pack' | 'offer';
  }
): PriceConsensusCandidate[] {
  const pkg = opts.packagingType || 'unit';
  return rawObs
    .map((o) => ({
      price: sanitizePositivePrice(o?.price),
      domain: typeof o?.domain === 'string' ? o.domain : undefined,
      tier: typeof o?.tier === 'string' ? o.tier : undefined,
      storeName: typeof o?.storeName === 'string' ? o.storeName : undefined,
      title: typeof o?.title === 'string' ? o.title : '',
    }))
    .filter((c) => {
      if (c.price <= 0) return false;
      const text = `${c.title} ${c.storeName || ''} ${c.domain || ''}`;
      if (isDecantOrCloneText(text, opts.targetName, opts.sizeNum, opts.itemKind)) {
        return false;
      }
      if (isMultipackOrOfferText(text, opts.targetName, pkg)) {
        return false;
      }
      if (isMismatchedLargeSheetOrBoxListing(text, opts.targetName)) {
        return false;
      }
      return true;
    })
    .map(({ price, domain, tier, storeName }) => ({ price, domain, tier, storeName }));
}

async function verifyPricesWithGeminiGrounding(params: {
  name: string;
  brand?: string;
  sizeLabel?: string;
  searchQuery?: string;
  searchQueryEn?: string;
  packagingType?: 'unit' | 'pack' | 'offer';
  packCount?: number;
  categoryHint?: string;
  itemKind?: string;
  language: 'ar' | 'en';
  currencySymbol: string;
  signal?: AbortSignal;
}): Promise<PriceConsensusCandidate[]> {
  if (params.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (isGroundingRejected()) return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const pkg = params.packagingType || 'unit';
  const currencyLabel = resolvePromptCurrencyLabel(params.currencySymbol);
  const pkgRule =
    pkg === 'unit'
      ? 'STRICT SINGLE-UNIT NORMAL PRICE: Find the NORMAL, EVERYDAY regular retail price for ONE single piece ONLY (السعر الطبيعي العادي لقطعة واحدة). EXCLUDE multi-packs, cartons, display boxes (like Box of 10/12 at 400 EGP for a 40 EGP snack!), bundles, and temporary flash promo offers.'
      : pkg === 'pack'
      ? `FULL PACK / CARTON PRICE: User scanned a sealed multi-item pack/carton (${params.packCount || 'multi'} pieces). Find the retail price for that EXACT full pack/carton.`
      : 'PROMO OFFER / BUNDLE PRICE: User scanned an explicit promotional offer bundle. Find that exact offer price.';

  const queryNames = [params.searchQuery, params.searchQueryEn, params.name, params.sizeLabel]
    .filter(Boolean)
    .join(' | ');

  const prompt = `Date: ${todayIso}. Use Google Search to check live current consumer retail prices in Egypt (${currencyLabel}) across MULTIPLE Egyptian retail websites right now.
Product: "${params.name}"${params.brand ? ` | Brand: "${params.brand}"` : ''}${params.sizeLabel ? ` | Exact Size: "${params.sizeLabel}"` : ''}
Search terms: ${queryNames}
${pkgRule}
AUTHENTICITY & VARIANT RULES:
- Match the EXACT brand, product variant, and exact volume/weight (${params.sizeLabel || 'exact size shown'}).
- For branded perfumes/cosmetics/electronics (>= 35ml): check official/authorized retailers (Mazaya, Faces, Sephora, B.TECH, 2B, Tradeline, Amazon.eg official, Noon, Carrefour, Spinneys, HyperOne, Seoudi, Chefaa, DwaPrices, El Ezaby, Kanbkam). STRICTLY EXCLUDE decants (تقسيم/5ml/10ml), clones/copies (كوبي/محاكاة/تركيب/inspired), testers, and body splashes/mists!
Return ONLY valid JSON:
{
  "observations": [
    { "domain": "carrefouregypt.com", "tier": "official_hypermarket", "storeName": "كارفور", "title": "Exact matched product listing title", "price": 40 }
  ]
}`;

  try {
    const res = await callGeminiJsonPrompt(prompt, undefined, 'image/jpeg', {
      useGrounding: true,
      signal: params.signal,
    });
    const rawObs: any[] = Array.isArray(res?.observations) ? res.observations : [];
    const targetSizeNum = extractSizeNumeric(params.sizeLabel || params.name);
    return extractAndFilterObservations(rawObs, {
      targetName: `${params.name} ${params.searchQuery || ''}`,
      sizeNum: targetSizeNum,
      itemKind: params.itemKind || 'product',
      packagingType: pkg,
    });
  } catch {
    if (params.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return [];
  }
}

export async function lookupLiveRetailPriceForKnownItem(params: {
  name: string;
  brand?: string;
  altQuery?: string;
  barcode?: string;
  sizeLabel?: string;
  packagingType?: 'unit' | 'pack' | 'offer';
  packCount?: number;
  categoryHint?: string;
  forceRefresh?: boolean;
  language: 'ar' | 'en';
  currencySymbol: string;
}): Promise<{
  price: number;
  priceSource: CatalogPriceSource;
  priceSourceLabel?: string;
  priceRangeMin?: number;
  priceRangeMax?: number;
  priceSourceCount?: number;
} | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  const cleanName = String(params.name || '').trim();
  if (!cleanName && !params.barcode) return null;

  const pkg = params.packagingType || 'unit';
  const targetSizeNum = extractSizeNumeric(params.sizeLabel || cleanName);
  const queryStr = [cleanName, params.sizeLabel].filter(Boolean).join(' ');
  const snippetLists = await fetchLiveRetailSnippetsBatch([
    {
      query: queryStr,
      altQuery: params.altQuery,
      barcode: params.barcode,
      categoryHint: params.categoryHint,
      itemKind: 'product',
      packagingType: pkg,
      sizeNum: targetSizeNum,
      forceRefresh: params.forceRefresh,
    },
  ]);
  const snippets = snippetLists[0] || [];
  const currencyLabel = resolvePromptCurrencyLabel(params.currencySymbol);
  let candidates: PriceConsensusCandidate[] = [];
  let fallbackPrice = 0;
  let fallbackLabel: string | undefined;

  if (snippets.length > 0) {
    const snippetText = snippets
      .slice(0, 12)
      .map((s) => `[${s.tier}] ${s.domain}: ${s.title} | ${s.snippet} | nums: [${s.prices.join(', ')}]`)
      .join('\n');

    try {
      const pkgRule =
        pkg === 'unit'
          ? 'ONLY single-unit normal non-promo retail price (reject cartons, box-of-N, packs, bundles, or temporary combo deals).'
          : pkg === 'pack'
          ? 'ONLY full pack/carton listing prices matching this pack.'
          : 'Match this exact promotional offer/bundle.';
      const prompt = `Extract all matching OFFICIAL & DIRECT consumer retail prices in ${currencyLabel} for this exact item from the live Egyptian store search results below.
Product: "${cleanName}"${params.sizeLabel ? ` | Exact Size: "${params.sizeLabel}"` : ''}${params.barcode ? ` | Barcode: ${params.barcode}` : ''} | Packaging: ${pkg}
Live search results:
${snippetText}
Rules:
- ${pkgRule}
- ONLY include a price observation if the snippet actually matches the EXACT product brand, model, AND exact size/weight (for example, NEVER pick a 200ml mini carton price, a 10-pack 400 EGP carton for one 40 EGP item, or "save 7 EGP" discount number!).
- Ignore discount savings ("وفر X ج"), cashback, delivery fees, monthly installments, and obvious clone/tester/body-mist perfume prices.
Return ONLY valid JSON:
{
  "observations": [
    { "domain": "carrefouregypt.com", "tier": "official_hypermarket", "storeName": "كارفور", "title": "Exact listing title", "price": 40 }
  ],
  "fallbackPrice": 0,
  "sourceLabel": "${params.language === 'ar' ? 'كارفور مصر' : 'Carrefour Egypt'}"
}`;
      const res = await callGeminiJsonPrompt(prompt);
      const rawObs: any[] = Array.isArray(res?.observations) ? res.observations : [];
      candidates = extractAndFilterObservations(rawObs, {
        targetName: cleanName,
        sizeNum: targetSizeNum,
        itemKind: 'product',
        packagingType: pkg,
      });
      fallbackPrice = sanitizePositivePrice(res?.fallbackPrice ?? res?.verifiedPrice);
      fallbackLabel =
        typeof res?.sourceLabel === 'string' && res.sourceLabel.trim()
          ? res.sourceLabel.trim()
          : undefined;
    } catch {}
  }

  // If Relay had fewer than 2 valid store sources, run Google Search Grounding directly as backup/verification
  if (candidates.length < 2 && !isGroundingRejected()) {
    const groundedCandidates = await verifyPricesWithGeminiGrounding({
      name: cleanName,
      brand: params.brand,
      sizeLabel: params.sizeLabel,
      searchQuery: queryStr,
      searchQueryEn: params.altQuery,
      packagingType: pkg,
      packCount: params.packCount,
      categoryHint: params.categoryHint,
      itemKind: 'product',
      language: params.language,
      currencySymbol: params.currencySymbol,
    });
    if (groundedCandidates.length > 0) {
      candidates = [...candidates, ...groundedCandidates];
    }
  }

  const consensus = computeRetailPriceConsensus(candidates, params.language);
  if (consensus && consensus.consensusPrice > 0) {
    return {
      price: consensus.consensusPrice,
      priceSource: 'live_search',
      priceSourceLabel: consensus.sourceLabel,
      priceRangeMin: consensus.minPrice,
      priceRangeMax: consensus.maxPrice,
      priceSourceCount: consensus.sourceCount,
    };
  }

  if (fallbackPrice > 0) {
    return {
      price: fallbackPrice,
      priceSource: 'live_search',
      priceSourceLabel: fallbackLabel,
      priceRangeMin: fallbackPrice,
      priceRangeMax: fallbackPrice,
      priceSourceCount: 1,
    };
  }
  return null;
}

export function formatMultiItemsDescription(
  items: Array<{ name: string; quantity?: number; unitPrice: number }>,
  currencySymbol: string
): string {
  const clean = items
    .map((it) => {
      const name = String(it.name || '').trim();
      const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
      const lineTotal = Math.round((Number(it.unitPrice) || 0) * qty * 100) / 100;
      if (!name) return '';
      const qtyPart = qty > 1 ? ` ×${qty}` : '';
      return lineTotal > 0 ? `${name}${qtyPart} (${lineTotal} ${currencySymbol})` : `${name}${qtyPart}`;
    })
    .filter(Boolean);
  return clean.join(' + ');
}

export function sumRecognizedItems(
  items: Array<{ quantity?: number; unitPrice: number }>
): number {
  const sum = items.reduce(
    (acc, it) => acc + (Number(it.unitPrice) || 0) * Math.max(1, Math.round(Number(it.quantity) || 1)),
    0
  );
  return Math.round(sum * 100) / 100;
}

export async function analyzePhotoItemsWithAi(params: {
  base64: string;
  mimeType: string;
  knownBarcode?: string;
  language: 'ar' | 'en';
  currencySymbol: string;
  onProgress?: (update: CameraScanProgressUpdate) => void;
  signal?: AbortSignal;
}): Promise<AiRecognizedMultiResult> {
  const throwIfAborted = () => {
    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
  };
  throwIfAborted();
  const isAr = params.language === 'ar';
  const emitProgress = (u: CameraScanProgressUpdate) => {
    if (params.signal?.aborted) return;
    try {
      params.onProgress?.(u);
    } catch {}
  };

  emitProgress({
    stage: 'preparing',
    percent: 15,
    label: isAr ? 'جاري تجهيز الصورة وفحص الباركود...' : 'Preparing image & checking barcode...',
  });

  const fallbackName = isAr ? 'عنصر ممسوح بالكاميرا' : 'Scanned Item';
  const currencyLabel = resolvePromptCurrencyLabel(params.currencySymbol);
  const authLangNote =
    params.language === 'ar'
      ? 'Short natural Arabic (e.g. "أصلي — قد توجد نسخ مقلدة ~X ج" or "أصلي")'
      : 'Short English (e.g. "Original — counterfeits exist ~X")';

  // Pre-resolve barcode identity (UPCitemdb / OpenBeautyFacts / OpenFoodFacts) BEFORE Stage 1 photo prompt
  // so barcode close-ups never fall back to guessing wrong prices or clone/decant sizes.
  let preResolvedBarcodeHint = '';
  if (params.knownBarcode && /^\d{8,14}$/.test(params.knownBarcode.trim())) {
    const cleanBarcode = params.knownBarcode.trim();
    const localHit = findLocalProductByCode(cleanBarcode);
    if (localHit?.name && localHit.name !== cleanBarcode) {
      preResolvedBarcodeHint = `VERIFIED BARCODE PRODUCT (${cleanBarcode}): Name="${localHit.name}"${localHit.brand ? `, Brand="${localHit.brand}"` : ''}${localHit.sizeLabel ? `, Size="${localHit.sizeLabel}"` : ''}. Match this EXACT product & full size!`;
    } else if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const meta = await resolveBarcodeGlobalAndRelay(cleanBarcode);
        if (meta?.name) {
          preResolvedBarcodeHint = `VERIFIED BARCODE PRODUCT (${cleanBarcode}): Name="${meta.name}"${meta.brand ? `, Brand="${meta.brand}"` : ''}${meta.sizeLabel ? `, Size="${meta.sizeLabel}"` : ''}${meta.consensusPrice ? `, VerifiedMarketPrice~=${meta.consensusPrice} ${currencyLabel}` : ''}. Match this EXACT product & full size!`;
          emitProgress({
            stage: 'identifying',
            percent: 32,
            label: isAr ? 'تم قراءة الباركود، جاري مطابقة التفاصيل بالذكاء الاصطناعي...' : 'Barcode matched — verifying item with AI...',
            detail: meta.name,
          });
        }
      } catch {}
    }
  }

  emitProgress({
    stage: 'identifying',
    percent: 45,
    label: isAr ? 'جاري التعرف على المنتج والكمية بالذكاء الاصطناعي...' : 'Recognizing items & quantities with AI...',
  });

  const todayIso = new Date().toISOString().slice(0, 10);
  const stage1Prompt = `You are a visual product identifier & Egyptian retail pricer for a personal finance app. Today's date is ${todayIso}.
Target Currency: ${currencyLabel}.
Identify ALL distinct items shown in this photo — whether ONE item or MULTIPLE groceries, snacks, drinks, dishes, boxes, perfumes, medicines, electronics, or tickets!
${params.knownBarcode ? `Barcode/QR scanned: "${params.knownBarcode}".` : ''}
${preResolvedBarcodeHint ? `${preResolvedBarcodeHint}\n` : ''}Language for "name": ${params.language === 'ar' ? 'Clear concise Arabic including exact weight/volume if visible (e.g. "لبن جهينة 1 لتر" or "شيبسي طماطم 70 جم")' : 'Clear concise English with size if visible'}.
STRICT IDENTIFICATION & PRICING RULES:
1. COMBINE IDENTICAL REPEATED ITEMS: If 2+ identical units appear together (e.g. 2 loose cups), emit ONE entry with "quantity": <count> and "unitPrice" for ONE single unit.
2. EXACT SIZE & BILINGUAL SEARCH QUERIES: Put visible weight/volume/ml or sheet count in "sizeLabel" (e.g. "1L", "100ml", "70g", "100 منديل"). Put clean product search strings (Brand + Product + Exact Size, NO filler words): Arabic/local in "searchQuery" and English/Latin in "searchQueryEn" (so both local & English Egyptian stores match).
3. PACKAGING TYPE ("unit" vs "pack" vs "offer") — FOLLOW STRICTLY:
   - "unit": User photographed a SINGLE normal consumer product (e.g. 1 biscuit cup, 1 bottle, 1 perfume box, 1 toothpaste box, 1 medicine box, 1 single pocket/mini tissue packet). Price strictly ONE SINGLE PIECE in NORMAL EVERYDAY retail conditions! NEVER return wholesale carton / box-of-10 / bundle prices (for example: 1 single biscuit cup / snack tub costs ~15–65 EGP, NEVER 400 EGP; 1L milk ~42–60 EGP, NEVER 7–15 EGP mini pack!).
   - "pack": User literally photographed a sealed multi-item display carton / shrink-wrapped multipack / outer box containing N pieces sold together (e.g. كرتونة 12 علبة، باكتة 6 زجاجات، باكيت 10 مناديل جيب). Set "packCount": <N> and return the full pack price.
   - "offer": User literally photographed an explicit promotional offer bundle / multi-unit combo deal (e.g. "عرض 2+1 مجاناً", "عرض التوفير"). Return that offer price.
4. KIOSK / SMALL EVERYDAY ITEMS vs LARGE BOXES OR MULTIPACKS ("retailChannelHint"):
   - For small pocket / mini pull tissue packs sold individually in Egyptian kiosks/groceries (e.g. باكو مناديل جيب / سحب صغير ~10–100 منديل: Fine/White/Zina mini pack = ~3–10 EGP), price ONE single mini packet accurately (~3–10 EGP), NOT a 500–550 sheet family box (35–48 EGP) or a 10-packet bundle (35–45 EGP)!
   - Same for single gums/candies/lighters/small single-serve snacks (~2–15 EGP). Set "retailChannelHint": "kiosk_everyday" for these kiosk everyday items, "supermarket" for groceries, "brand_retail" for perfumes/electronics/apparel.
5. AUTHENTIC FULL-SIZE PRICING (NO PERFUME CLONES OR DECANTS): For branded perfumes/cosmetics/electronics (>= 35ml): price ONLY the genuine authentic full bottle in official/authorized Egyptian retail (e.g. authentic 50–100ml Lattafa/designer perfume = ~900–6500+ EGP, NEVER 100–250 EGP decant 5ml/10ml تقسيم or counterfeit كوبي/محاكاة/body mist!).
6. PRINTED PRICE TAG ONLY: Set "printedPriceVisible": true ONLY when an actual retail currency price (e.g. "15 ج.م", "EGP 45") or ticket fare is clearly printed in the image; NEVER treat weights, barcodes, dates, or ml volumes as printedPriceVisible.
7. AUTHENTICITY NOTE (CONDITIONAL): ONLY for commonly counterfeited categories (designer perfumes, branded electronics/earbuds/chargers, luxury watches/shoes, luxury cosmetics), set "authenticityStatus" ("original" | "has_counterfeits" | "suspected_fake") and "authenticityNote" in ${authLangNote}. For food, snacks, drinks, medicines, groceries, tissues, tickets, ALWAYS set null.
8. "categoryHint" from: "Food & Dining", "Transportation", "Shopping", "Bills & Utilities", "Health & Medical", "Entertainment", "Education", "Electronics".
Return ONLY valid JSON:
{
  "items": [
    {
      "name": "Item name",
      "brand": "Optional brand",
      "sizeLabel": "e.g. 1L",
      "searchQuery": "Brand Product Size Arabic",
      "searchQueryEn": "Brand Product Size English",
      "retailChannelHint": "supermarket",
      "quantity": 1,
      "unitPrice": 48,
      "printedPriceVisible": false,
      "packagingType": "unit",
      "packCount": null,
      "authenticityStatus": null,
      "authenticityNote": null,
      "itemKind": "product",
      "categoryHint": "Food & Dining",
      "detectedCode": ""
    }
  ],
  "transactionType": "expense",
  "primaryCategoryHint": "Food & Dining"
}`;

  let raw: any = null;
  try {
    throwIfAborted();
    raw = await callGeminiJsonPrompt(stage1Prompt, params.base64, params.mimeType, {
      useGrounding: false,
      signal: params.signal,
    });
  } catch (err) {
    throwIfAborted();
    // Fast zero-CPU fallback when barcode identity is already known locally or on Worker/relay
    if (params.knownBarcode) {
      const cleanBarcode = params.knownBarcode.trim();
      const localHit = findLocalProductByCode(cleanBarcode);
      if (localHit?.name && localHit.name !== cleanBarcode) {
        raw = {
          items: [
            {
              name: localHit.name,
              brand: localHit.brand,
              sizeLabel: localHit.sizeLabel,
              quantity: 1,
              unitPrice: localHit.localPrice || localHit.serverPrice || 0,
              printedPriceVisible: false,
              packagingType: 'unit',
              itemKind: localHit.itemKind || 'product',
              categoryHint: localHit.categoryHint || 'Shopping',
              detectedCode: cleanBarcode,
            },
          ],
          transactionType: 'expense',
          primaryCategoryHint: localHit.categoryHint || 'Shopping',
        };
      } else {
        try {
          const meta = await resolveBarcodeGlobalAndRelay(cleanBarcode);
          if (meta?.name) {
            raw = {
              items: [
                {
                  name: meta.name,
                  brand: meta.brand,
                  sizeLabel: meta.sizeLabel,
                  searchQuery: meta.name,
                  quantity: 1,
                  unitPrice: meta.consensusPrice || 0,
                  printedPriceVisible: false,
                  packagingType: 'unit',
                  itemKind: 'product',
                  categoryHint: meta.categoryHint || 'Shopping',
                  detectedCode: cleanBarcode,
                },
              ],
              transactionType: 'expense',
              primaryCategoryHint: meta.categoryHint || 'Shopping',
            };
          }
        } catch {}
      }
    }
    if (!raw) throw err;
  }
  const rawItems: any[] = Array.isArray(raw?.items)
    ? raw.items
    : raw && typeof raw === 'object' && raw.name
    ? [
        {
          ...raw,
          unitPrice: raw.unitPrice ?? raw.estimatedPrice ?? 0,
          quantity: raw.quantity ?? 1,
        },
      ]
    : [];

  const normalizedRaw: AiRecognizedMultiItem[] = rawItems.map((entry, idx) => {
    const qtyRaw = Number(entry?.quantity ?? 1);
    const quantity = Number.isFinite(qtyRaw) && qtyRaw >= 1 ? Math.min(99, Math.round(qtyRaw)) : 1;
    const unitPrice = sanitizePositivePrice(entry?.unitPrice ?? entry?.estimatedPrice ?? 0);
    const printedPriceVisible = Boolean(entry?.printedPriceVisible);
    const kind = VALID_ITEM_KINDS.has(entry?.itemKind) ? entry.itemKind : 'product';
    const rawCode = typeof entry?.detectedCode === 'string' && entry.detectedCode.trim() ? entry.detectedCode.trim() : undefined;
    const rawPackCount = Number(entry?.packCount);
    const packagingType: 'unit' | 'pack' | 'offer' =
      entry?.packagingType === 'pack'
        ? 'pack'
        : entry?.packagingType === 'offer'
        ? 'offer'
        : 'unit';
    const packCount =
      packagingType === 'pack' && Number.isFinite(rawPackCount) && rawPackCount > 1
        ? Math.min(999, Math.round(rawPackCount))
        : undefined;
    const rawAuthStatus = VALID_AUTH_STATUSES.has(entry?.authenticityStatus)
      ? (entry.authenticityStatus as 'original' | 'suspected_fake' | 'has_counterfeits')
      : null;
    const authNote =
      typeof entry?.authenticityNote === 'string' && entry.authenticityNote.trim()
        ? entry.authenticityNote.trim()
        : undefined;
    const sizeLabel =
      typeof entry?.sizeLabel === 'string' && entry.sizeLabel.trim()
        ? entry.sizeLabel.trim()
        : undefined;
    const searchQuery =
      typeof entry?.searchQuery === 'string' && entry.searchQuery.trim()
        ? entry.searchQuery.trim()
        : undefined;
    const searchQueryEn =
      typeof entry?.searchQueryEn === 'string' && entry.searchQueryEn.trim()
        ? entry.searchQueryEn.trim()
        : undefined;
    const retailChannelHint =
      entry?.retailChannelHint === 'kiosk_everyday' ||
      entry?.retailChannelHint === 'brand_retail' ||
      entry?.retailChannelHint === 'supermarket'
        ? entry.retailChannelHint
        : undefined;
    return {
      name: String(entry?.name || fallbackName).trim(),
      brand: typeof entry?.brand === 'string' && entry.brand.trim() ? entry.brand.trim() : undefined,
      sizeLabel,
      searchQuery,
      searchQueryEn,
      retailChannelHint,
      quantity,
      unitPrice,
      printedPriceVisible,
      priceSource: printedPriceVisible && unitPrice > 0 ? 'printed_label' : 'ai_estimate',
      priceSourceLabel:
        printedPriceVisible && unitPrice > 0
          ? params.language === 'ar'
            ? 'مطبوع على المنتج'
            : 'Printed Label'
          : undefined,
      packagingType,
      packCount,
      authenticityStatus: rawAuthStatus,
      authenticityNote: authNote,
      itemKind: kind,
      categoryHint: String(entry?.categoryHint || raw?.primaryCategoryHint || 'Shopping').trim(),
      detectedCode: idx === 0 && params.knownBarcode ? params.knownBarcode : rawCode,
    };
  });

  // Deterministic deduplication guard: merge identical items into quantity counts
  const normalizedItems: AiRecognizedMultiItem[] = [];
  for (const item of normalizedRaw) {
    const itemNormName = normalizeNameForMatch(item.name);
    const existing = normalizedItems.find((prev) => {
      if (item.detectedCode && prev.detectedCode && item.detectedCode === prev.detectedCode) {
        return true;
      }
      return (
        itemNormName.length >= 2 &&
        normalizeNameForMatch(prev.name) === itemNormName &&
        prev.packagingType === item.packagingType &&
        (prev.brand || '').toLowerCase() === (item.brand || '').toLowerCase()
      );
    });
    if (existing) {
      existing.quantity = Math.min(99, existing.quantity + item.quantity);
      if (existing.unitPrice <= 0 && item.unitPrice > 0) {
        existing.unitPrice = item.unitPrice;
        existing.priceSource = item.priceSource;
        existing.priceSourceLabel = item.priceSourceLabel;
      }
      if (!existing.authenticityNote && item.authenticityNote) {
        existing.authenticityNote = item.authenticityNote;
        existing.authenticityStatus = item.authenticityStatus;
      }
    } else {
      normalizedItems.push(item);
    }
  }

  // Emit immediate live feedback once Stage 1 AI identifies item(s), BEFORE slow live price lookup
  const kioskEstimateLabel = isAr ? 'سعر كشك / سوبرماركت تقديري' : 'Kiosk / Everyday Estimate';
  for (const it of normalizedItems) {
    if (
      !it.printedPriceVisible &&
      !it.priceSourceLabel &&
      it.unitPrice > 0 &&
      (it.retailChannelHint === 'kiosk_everyday' || isSmallKioskProduct(it.name, it.sizeLabel))
    ) {
      it.priceSourceLabel = kioskEstimateLabel;
    }
  }
  if (normalizedItems.length > 0) {
    const detectedSummary = normalizedItems.map((it) => ({
      name: it.name,
      quantity: it.quantity,
      sizeLabel: it.sizeLabel,
      unitPrice: it.unitPrice > 0 ? it.unitPrice : undefined,
    }));
    emitProgress({
      stage: 'pricing',
      percent: 58,
      label: isAr
        ? `تم التعرف على ${normalizedItems.length > 1 ? `${normalizedItems.length} منتجات` : normalizedItems[0].name}`
        : `Identified ${normalizedItems.length > 1 ? `${normalizedItems.length} items` : normalizedItems[0].name}`,
      detail: isAr ? 'جاري مقارنة الأسعار الحية في المتاجر...' : 'Comparing live Egyptian store prices...',
      detectedItems: detectedSummary,
    });
  }

  // Stage 2: Check 24-hour canonical cache lock first (respecting packagingType match); otherwise run Multi-Source Search + Consensus Engine
  const now = Date.now();
  const needsLiveIndices: number[] = [];

  for (let idx = 0; idx < normalizedItems.length; idx++) {
    const it = normalizedItems[idx];
    if (it.printedPriceVisible && it.unitPrice > 0) continue;

    // If this exact SKU (canonical name+brand+size or barcode) already has a fresh live consensus (<24h) or user-confirmed price, lock it!
    const matchedCatalog =
      (it.detectedCode ? findLocalProductByCode(it.detectedCode) : null) ||
      findLocalProductByVisualOrName(undefined, it.name, it.brand, it.sizeLabel);

    const samePackaging =
      !matchedCatalog?.packagingType || matchedCatalog.packagingType === (it.packagingType || 'unit');

    if (matchedCatalog && matchedCatalog.localPrice > 0 && samePackaging) {
      const hasFreshLiveLock =
        matchedCatalog.priceSource === 'live_search' &&
        matchedCatalog.liveVerifiedAt &&
        now - matchedCatalog.liveVerifiedAt < LIVE_PRICE_LOCK_TTL_MS;

      if (matchedCatalog.priceConfirmed || hasFreshLiveLock) {
        it.unitPrice = matchedCatalog.localPrice;
        it.priceSource = matchedCatalog.priceConfirmed
          ? matchedCatalog.priceSource || 'user_confirmed'
          : 'live_search';
        it.priceSourceLabel = matchedCatalog.priceSourceLabel;
        it.priceRangeMin = matchedCatalog.priceRangeMin;
        it.priceRangeMax = matchedCatalog.priceRangeMax;
        it.priceSourceCount = matchedCatalog.priceSourceCount;
        continue;
      }
    }

    needsLiveIndices.push(idx);
  }

  if (needsLiveIndices.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
    emitProgress({
      stage: 'pricing',
      percent: 74,
      label: isAr ? 'جاري فحص أسعار المتاجر الرسمية والهايبر ماركت...' : 'Checking live stores & hypermarkets...',
      detectedItems: normalizedItems.map((it) => ({
        name: it.name,
        quantity: it.quantity,
        sizeLabel: it.sizeLabel,
        unitPrice: it.unitPrice > 0 ? it.unitPrice : undefined,
      })),
    });
    const candidatesByIdx = new Map<number, PriceConsensusCandidate[]>();
    try {
      const queries: LiveSearchQueryItem[] = needsLiveIndices.map((idx) => {
        const it = normalizedItems[idx];
        const queryText =
          it.searchQuery || [it.brand, it.name, it.sizeLabel].filter(Boolean).join(' ');
        return {
          query: queryText,
          altQuery: it.searchQueryEn,
          barcode: it.detectedCode,
          categoryHint: it.categoryHint,
          itemKind: it.itemKind,
          packagingType: it.packagingType || 'unit',
          sizeNum: extractSizeNumeric(it.sizeLabel || it.name),
        };
      });
      throwIfAborted();
      const snippetLists = await fetchLiveRetailSnippetsBatch(queries, params.signal);
      throwIfAborted();
      const itemsWithSnippets = needsLiveIndices
        .map((origIdx, qIdx) => ({
          origIdx,
          item: normalizedItems[origIdx],
          snippets: snippetLists[qIdx] || [],
        }))
        .filter((x) => x.snippets.length > 0);

      if (itemsWithSnippets.length > 0) {
        const dossier = itemsWithSnippets
          .map(({ origIdx, item, snippets }) => {
            const lines = snippets
              .slice(0, 12)
              .map(
                (s) =>
                  `  - [${s.tier}] ${s.domain}: ${s.title} | ${s.snippet} | nums: [${s.prices.join(', ')}]`
              )
              .join('\n');
            return `ITEM #${origIdx}: name="${item.name}" | brand="${item.brand || ''}" | size="${item.sizeLabel || ''}" | packaging=${item.packagingType}${item.packCount ? ` (x${item.packCount})` : ''} | initialEstimate=${item.unitPrice}\n${lines}`;
          })
          .join('\n\n');

        const stage2Prompt = `Date: ${todayIso}. Extract ALL valid consumer retail price observations in ${currencyLabel} matching the EXACT product, size, and packaging type from the live Egyptian store snippets below.
CRITICAL RULES:
- STRICT UNIT VS PACK VS OFFER:
  * If packaging=unit: ONLY accept NORMAL EVERYDAY prices of ONE single piece! Reject multi-item cartons/boxes/packs (e.g. a 400 EGP Box-of-10 carton when scanning a single 40 EGP biscuit cup!) AND reject limited-time bundle/combo flash offers!
  * If packaging=pack: Match the full pack/carton price (NOT a single loose piece).
  * If packaging=offer: Match the promotional bundle/offer price.
- Match EXACT product brand, model, AND exact volume/weight (${/* unit vs pack */ ''}never pick 200ml mini pack price for 1L bottle, never pick discount/cashback "وفر X ج" or delivery fees).
- Compare across hypermarkets (Carrefour, HyperOne, Spinneys, Kazyon, Bim, Seoudi), local/everyday pricing, pharmacies (DwaPrices, Chefaa, El Ezaby), authorized brand stores (B.TECH, 2B, Tradeline, Mazaya, Faces), and marketplaces (Amazon, Noon, Jumia, Breadfast, Talabat, Kanbkam).
- Strictly exclude obvious fake/clone/decant/tester/body-mist prices for designer perfumes or electronics.

${dossier}

Return ONLY valid JSON:
{
  "refined": [
    {
      "index": 0,
      "observations": [
        { "domain": "carrefouregypt.com", "tier": "official_hypermarket", "storeName": "كارفور", "title": "Exact matched product listing title", "price": 48 }
      ],
      "fallbackPrice": 0,
      "sourceLabel": "${params.language === 'ar' ? 'كارفور مصر' : 'Carrefour Egypt'}",
      "sizeLabel": "1L"
    }
  ]
}`;
        throwIfAborted();
        const stage2Raw = await callGeminiJsonPrompt(stage2Prompt, undefined, 'image/jpeg', {
          signal: params.signal,
        });
        throwIfAborted();
        const refinedList = Array.isArray(stage2Raw?.refined) ? stage2Raw.refined : [];
        for (const r of refinedList) {
          const idx = Number(r?.index);
          if (!Number.isInteger(idx) || idx < 0 || idx >= normalizedItems.length) continue;

          const rawObs: any[] = Array.isArray(r?.observations) ? r.observations : [];
          const targetItem = normalizedItems[idx];
          const targetSizeNum = extractSizeNumeric(targetItem?.sizeLabel || targetItem?.name);
          const candidates = extractAndFilterObservations(rawObs, {
            targetName: `${targetItem?.name || ''} ${targetItem?.searchQuery || ''}`,
            sizeNum: targetSizeNum,
            itemKind: targetItem?.itemKind,
            packagingType: targetItem?.packagingType || 'unit',
          });
          if (candidates.length > 0) {
            candidatesByIdx.set(idx, candidates);
          }

          const consensus = computeRetailPriceConsensus(candidates, params.language);
          const stage1Unit = normalizedItems[idx].unitPrice;
          if (consensus && consensus.consensusPrice > 0) {
            const rejectKioskInflated = shouldRejectInflatedOnlinePriceForKioskItem({
              name: normalizedItems[idx].name,
              sizeLabel: normalizedItems[idx].sizeLabel,
              packagingType: normalizedItems[idx].packagingType || 'unit',
              stage1Price: stage1Unit,
              retailChannelHint: normalizedItems[idx].retailChannelHint,
              onlinePrice: consensus.consensusPrice,
              onlineSourceCount: consensus.sourceCount,
            });
            if (rejectKioskInflated) {
              normalizedItems[idx].priceSource = 'ai_estimate';
              normalizedItems[idx].priceSourceLabel = kioskEstimateLabel;
              normalizedItems[idx].priceRangeMin = undefined;
              normalizedItems[idx].priceRangeMax = undefined;
              normalizedItems[idx].priceSourceCount = undefined;
            } else {
              normalizedItems[idx].unitPrice = consensus.consensusPrice;
              normalizedItems[idx].priceSource = 'live_search';
              normalizedItems[idx].priceSourceLabel =
                consensus.sourceLabel ||
                (typeof r?.sourceLabel === 'string' && r.sourceLabel.trim()
                  ? r.sourceLabel.trim()
                  : params.language === 'ar'
                  ? 'بحث السوق الحي'
                  : 'Live Market');
              normalizedItems[idx].priceRangeMin = consensus.minPrice;
              normalizedItems[idx].priceRangeMax = consensus.maxPrice;
              normalizedItems[idx].priceSourceCount = consensus.sourceCount;
            }
          } else {
            const vPrice = sanitizePositivePrice(r?.fallbackPrice ?? r?.verifiedPrice);
            const rejectFallback =
              vPrice > 0 &&
              shouldRejectInflatedOnlinePriceForKioskItem({
                name: normalizedItems[idx].name,
                sizeLabel: normalizedItems[idx].sizeLabel,
                packagingType: normalizedItems[idx].packagingType || 'unit',
                stage1Price: stage1Unit,
                retailChannelHint: normalizedItems[idx].retailChannelHint,
                onlinePrice: vPrice,
                onlineSourceCount: 1,
              });
            if (vPrice > 0 && !rejectFallback) {
              normalizedItems[idx].unitPrice = vPrice;
              normalizedItems[idx].priceSource = 'live_search';
              normalizedItems[idx].priceSourceLabel =
                typeof r?.sourceLabel === 'string' && r.sourceLabel.trim()
                  ? r.sourceLabel.trim()
                  : params.language === 'ar'
                  ? 'بحث السوق الحي'
                  : 'Live Market';
              normalizedItems[idx].priceRangeMin = vPrice;
              normalizedItems[idx].priceRangeMax = vPrice;
              normalizedItems[idx].priceSourceCount = 1;
            }
          }

          if (typeof r?.sizeLabel === 'string' && r.sizeLabel.trim() && !normalizedItems[idx].sizeLabel) {
            normalizedItems[idx].sizeLabel = r.sizeLabel.trim();
          }
        }
      }

      // Direct Google Search Grounding fallback for any item that still lacks >= 2 verified sources
      if (!isGroundingRejected()) {
        const needGroundingIndices = needsLiveIndices
          .filter((idx) => {
            const it = normalizedItems[idx];
            return it.priceSource !== 'live_search' || (it.priceSourceCount || 0) < 2;
          })
          .slice(0, 3);

        if (needGroundingIndices.length > 0) {
          const groundedResults = await Promise.all(
            needGroundingIndices.map((idx) => {
              const it = normalizedItems[idx];
              return verifyPricesWithGeminiGrounding({
                name: it.name,
                brand: it.brand,
                sizeLabel: it.sizeLabel,
                searchQuery: it.searchQuery,
                searchQueryEn: it.searchQueryEn,
                packagingType: it.packagingType || 'unit',
                packCount: it.packCount,
                categoryHint: it.categoryHint,
                itemKind: it.itemKind,
                language: params.language,
                currencySymbol: params.currencySymbol,
                signal: params.signal,
              });
            })
          );
          throwIfAborted();

          needGroundingIndices.forEach((origIdx, gIdx) => {
            const grounded = groundedResults[gIdx] || [];
            if (grounded.length === 0) return;
            const merged = [...(candidatesByIdx.get(origIdx) || []), ...grounded];
            const consensus = computeRetailPriceConsensus(merged, params.language);
            if (consensus && consensus.consensusPrice > 0) {
              const rejectKiosk = shouldRejectInflatedOnlinePriceForKioskItem({
                name: normalizedItems[origIdx].name,
                sizeLabel: normalizedItems[origIdx].sizeLabel,
                packagingType: normalizedItems[origIdx].packagingType || 'unit',
                stage1Price: normalizedItems[origIdx].unitPrice,
                retailChannelHint: normalizedItems[origIdx].retailChannelHint,
                onlinePrice: consensus.consensusPrice,
                onlineSourceCount: consensus.sourceCount,
              });
              if (rejectKiosk) {
                normalizedItems[origIdx].priceSource = 'ai_estimate';
                normalizedItems[origIdx].priceSourceLabel = kioskEstimateLabel;
                normalizedItems[origIdx].priceRangeMin = undefined;
                normalizedItems[origIdx].priceRangeMax = undefined;
                normalizedItems[origIdx].priceSourceCount = undefined;
              } else {
                normalizedItems[origIdx].unitPrice = consensus.consensusPrice;
                normalizedItems[origIdx].priceSource = 'live_search';
                normalizedItems[origIdx].priceSourceLabel =
                  consensus.sourceLabel ||
                  (params.language === 'ar' ? 'بحث السوق الحي' : 'Live Market');
                normalizedItems[origIdx].priceRangeMin = consensus.minPrice;
                normalizedItems[origIdx].priceRangeMax = consensus.maxPrice;
                normalizedItems[origIdx].priceSourceCount = consensus.sourceCount;
              }
            }
          });
        }
      }
    } catch {
      throwIfAborted();
      // Non-fatal: gracefully keep Stage 1 estimates
    }
  }
  throwIfAborted();

  if (normalizedItems.length === 0) {
    normalizedItems.push({
      name: fallbackName,
      quantity: 1,
      unitPrice: 0,
      printedPriceVisible: false,
      priceSource: 'ai_estimate',
      packagingType: 'unit',
      itemKind: 'product',
      categoryHint: String(raw?.primaryCategoryHint || 'Shopping').trim(),
      detectedCode: params.knownBarcode,
    });
  }

  const finalSummaryParts = normalizedItems.slice(0, 3).map((it) => {
    const qtyTag = it.quantity > 1 ? ` ×${it.quantity}` : '';
    const priceTag = it.unitPrice > 0 ? ` — ${it.unitPrice} ${params.currencySymbol}` : '';
    return `${it.name}${qtyTag}${priceTag}`;
  });
  emitProgress({
    stage: 'done',
    percent: 100,
    label: isAr ? 'تم التحليل بنجاح!' : 'Analysis complete!',
    detail: normalizedItems[0]?.priceSourceLabel || undefined,
    detectedItems: normalizedItems.map((it) => ({
      name: it.name,
      quantity: it.quantity,
      sizeLabel: it.sizeLabel,
      unitPrice: it.unitPrice > 0 ? it.unitPrice : undefined,
    })),
    priceSummary: finalSummaryParts.join(' • '),
  });

  return {
    items: normalizedItems,
    transactionType: raw?.transactionType === 'income' ? 'income' : 'expense',
    primaryCategoryHint: String(
      raw?.primaryCategoryHint || normalizedItems[0]?.categoryHint || 'Shopping'
    ).trim(),
  };
}

export async function analyzeItemPhotoWithAi(params: {
  base64: string;
  mimeType: string;
  knownBarcode?: string;
  language: 'ar' | 'en';
  currencySymbol: string;
  onProgress?: (update: CameraScanProgressUpdate) => void;
  signal?: AbortSignal;
}): Promise<AiRecognizedObjectResult> {
  const multi = await analyzePhotoItemsWithAi(params);
  const first = multi.items[0];
  return {
    name: first.name,
    brand: first.brand,
    sizeLabel: first.sizeLabel,
    itemKind: first.itemKind,
    estimatedPrice: first.unitPrice,
    printedPriceVisible: first.printedPriceVisible,
    priceSource: first.priceSource,
    priceSourceLabel: first.priceSourceLabel,
    priceRangeMin: first.priceRangeMin,
    priceRangeMax: first.priceRangeMax,
    priceSourceCount: first.priceSourceCount,
    packagingType: first.packagingType,
    packCount: first.packCount,
    authenticityStatus: first.authenticityStatus,
    authenticityNote: first.authenticityNote,
    categoryHint: first.categoryHint,
    detectedCode: first.detectedCode,
    transactionType: multi.transactionType,
  };
}

export function importProductCatalogBundle(
  incoming: Partial<ProductCatalogBundle> | null | undefined,
  mode: 'merge' | 'replace' = 'merge'
): number {
  if (!incoming || typeof incoming !== 'object') return 0;
  const incomingItems = incoming.itemsByCode && typeof incoming.itemsByCode === 'object' ? incoming.itemsByCode : {};
  const incomingRedirects =
    incoming.tempRedirects && typeof incoming.tempRedirects === 'object' ? incoming.tempRedirects : {};

  if (mode === 'replace') {
    const next: ProductCatalogBundle = {
      itemsByCode: { ...incomingItems },
      tempRedirects: { ...incomingRedirects },
      nextTempSeq: typeof incoming.nextTempSeq === 'number' && incoming.nextTempSeq >= 1 ? incoming.nextTempSeq : 1,
      offlineQueue: Array.isArray(incoming.offlineQueue) ? incoming.offlineQueue : [],
    };
    saveProductCatalog(next);
    return Object.keys(next.itemsByCode).length;
  }

  const current = loadProductCatalogSync();
  let count = 0;
  for (const [code, entry] of Object.entries(incomingItems)) {
    if (!code || !entry) continue;
    const prev = current.itemsByCode[code];
    if (!prev || (entry.updatedAt || 0) > (prev.updatedAt || 0)) {
      current.itemsByCode[code] = { ...prev, ...entry };
      count++;
    }
  }
  current.tempRedirects = { ...current.tempRedirects, ...incomingRedirects };
  current.nextTempSeq = Math.max(current.nextTempSeq || 1, Number(incoming.nextTempSeq) || 1);
  saveProductCatalog(current);
  return count;
}

export function enqueueOfflineCameraScan(scan: Omit<OfflinePendingCameraScan, 'id' | 'createdAt' | 'status'>): OfflinePendingCameraScan {
  const bundle = loadProductCatalogSync();
  const item: OfflinePendingCameraScan = {
    ...scan,
    id: `camq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    status: 'queued_offline',
  };
  bundle.offlineQueue = [item, ...bundle.offlineQueue].slice(0, 30);
  saveProductCatalog(bundle);
  return item;
}

export function removeOfflineCameraScan(scanId: string): void {
  const bundle = loadProductCatalogSync();
  bundle.offlineQueue = bundle.offlineQueue.filter((q) => q.id !== scanId);
  saveProductCatalog(bundle);
}

export function clearProductCatalogCache(): void {
  memoryBundle = null;
}
