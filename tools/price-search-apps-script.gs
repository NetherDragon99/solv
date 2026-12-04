/**
 * solv — Free Live Multi-Source Egyptian Retail Price Search Relay (Google Apps Script v4.0.0)
 * ---------------------------------------------------------------------------------------------
 * Searches multiple independent Egyptian retail channels per item:
 *  - Direct Product Cards on Amazon.eg & Jumia.com.eg (server-side HTML product cards)
 *  - Official Hypermarkets, Pharmacies & Perfumeries via Bing Egypt (with ck/a target URL decode
 *    + 2nd-hop parallel store page JSON-LD / OpenGraph / price meta extraction)
 *  - Universal Barcode Resolution: UPCitemdb + OpenBeautyFacts + OpenFoodFacts + OpenPrices + Bing
 *  - Strict Unit vs Pack vs Promo Offer separation (excludes multi-pack cartons/bundles & temporary offers
 *    when looking up a single standalone product)
 *  - Strict Decant / Sample / Tester / Clone / Body-Mist filtering for full-size perfumes & branded goods
 *  - Context-aware filtering to reject discount/cashback/shipping/installment numbers (e.g. "وفر 7 جنيه").
 *
 * Deployment steps:
 * 1. Open https://script.google.com -> open your existing project (or New project).
 * 2. Paste this entire file and save.
 * 3. First time: Deploy -> New deployment -> Web app (Execute as: Me | Who has access: Anyone).
 *    Updating existing URL: Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.
 * 4. Save the Web App URL in Firebase RTDB at: app_config/price_search_url
 */

var CACHE_TTL_SECONDS = 3600; // 1 hour cache per canonical query
var RELAY_VERSION = '4.0.0';

function doGet(e) {
  var q = (e && e.parameter && e.parameter.q) ? String(e.parameter.q).trim() : '';
  var barcode = (e && e.parameter && e.parameter.barcode) ? String(e.parameter.barcode).trim() : '';
  var categoryHint = (e && e.parameter && e.parameter.categoryHint) ? String(e.parameter.categoryHint).trim() : '';
  var itemKind = (e && e.parameter && e.parameter.itemKind) ? String(e.parameter.itemKind).trim() : '';
  var packagingType = (e && e.parameter && e.parameter.packagingType) ? String(e.parameter.packagingType).trim() : 'unit';
  var sizeNum = (e && e.parameter && e.parameter.sizeNum) ? Number(e.parameter.sizeNum) : 0;
  var forceRefresh = (e && e.parameter && e.parameter.forceRefresh === '1');
  if (!q && !barcode) {
    return jsonResponse({
      ok: true,
      service: 'solv-live-price-relay',
      version: RELAY_VERSION,
      usage: 'POST JSON (Content-Type: text/plain) with { items: [{ query, altQuery, barcode, categoryHint, itemKind, packagingType, sizeNum, forceRefresh }] } or GET ?q=...&barcode=...'
    });
  }
  var res = searchSingleItemPrices({
    query: q || barcode,
    barcode: barcode,
    categoryHint: categoryHint,
    itemKind: itemKind,
    packagingType: packagingType || 'unit',
    sizeNum: sizeNum,
    forceRefresh: forceRefresh
  });
  return jsonResponse({ ok: true, version: RELAY_VERSION, results: [res] });
}

function doPost(e) {
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    var payload = JSON.parse(rawBody);
    var items = Array.isArray(payload.items) ? payload.items.slice(0, 6) : [];
    if (items.length === 0) {
      return jsonResponse({ ok: true, version: RELAY_VERSION, results: [] });
    }

    var results = items.map(function (item) {
      return searchSingleItemPrices({
        query: String(item.query || item.name || item.barcode || '').trim(),
        altQuery: item.altQuery ? String(item.altQuery).trim() : '',
        barcode: item.barcode ? String(item.barcode).trim() : '',
        categoryHint: item.categoryHint ? String(item.categoryHint).trim() : '',
        itemKind: item.itemKind ? String(item.itemKind).trim() : '',
        packagingType: item.packagingType ? String(item.packagingType).trim() : 'unit',
        sizeNum: typeof item.sizeNum === 'number' ? item.sizeNum : 0,
        forceRefresh: Boolean(item.forceRefresh)
      });
    });

    return jsonResponse({ ok: true, version: RELAY_VERSION, results: results });
  } catch (err) {
    return jsonResponse({ ok: false, version: RELAY_VERSION, error: String(err && err.message ? err.message : err), results: [] });
  }
}

function makeBrowserHeaders() {
  return {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7'
  };
}

function makeJsonHeaders() {
  return {
    'User-Agent': 'solv-finance-app/3.0',
    'Accept': 'application/json'
  };
}

function buildAmazonEgRequest(searchQuery) {
  return {
    url: 'https://www.amazon.eg/s?k=' + encodeURIComponent(searchQuery),
    method: 'get',
    muteHttpExceptions: true,
    headers: makeBrowserHeaders()
  };
}

function buildJumiaEgRequest(searchQuery) {
  return {
    url: 'https://www.jumia.com.eg/catalog/?q=' + encodeURIComponent(searchQuery),
    method: 'get',
    muteHttpExceptions: true,
    headers: makeBrowserHeaders()
  };
}

function buildBingRequest(searchQuery) {
  return {
    url: 'https://www.bing.com/search?q=' + encodeURIComponent(searchQuery) + '&cc=eg&setlang=ar',
    method: 'get',
    muteHttpExceptions: true,
    headers: makeBrowserHeaders()
  };
}

function searchSingleItemPrices(item) {
  var query = String(item.query || '').trim();
  var altQuery = String(item.altQuery || '').trim();
  var barcode = String(item.barcode || '').trim();
  var categoryHint = String(item.categoryHint || '').toLowerCase();
  var itemKind = String(item.itemKind || '').toLowerCase();
  var packagingType = String(item.packagingType || 'unit').toLowerCase();
  if (packagingType !== 'pack' && packagingType !== 'offer') packagingType = 'unit';
  var sizeNum = Number(item.sizeNum) || 0;
  var forceRefresh = Boolean(item.forceRefresh);

  var cacheKey = 'p4_' + Utilities.base64EncodeWebSafe((barcode || '') + '|' + packagingType + '|' + categoryHint + '|' + sizeNum + '|' + query.toLowerCase()).slice(0, 175);
  var cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    try {
      var cached = cache.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (e) {}
  }

  var isHealth =
    categoryHint.indexOf('health') !== -1 ||
    categoryHint.indexOf('medical') !== -1 ||
    categoryHint.indexOf('صحة') !== -1 ||
    categoryHint.indexOf('دواء') !== -1 ||
    categoryHint.indexOf('صيدل') !== -1;

  var isQueryBarcodeOnly = !query || (barcode && query === barcode) || /^\d{8,14}$/.test(query);

  // Stage A: Parallel Barcode Metadata + Direct Store Cards + Bing Egypt Search
  var requests = [];
  var amazonIdx = -1;
  var jumiaIdx = -1;
  var bingGeneralIdx = -1;
  var bingStoresIdx = -1;
  var bingAltIdx = -1;
  var bingBarcodeIdx = -1;
  var openPricesIdx = -1;
  var offFoodIdx = -1;
  var offBeautyIdx = -1;
  var upcIdx = -1;

  if (!isQueryBarcodeOnly) {
    amazonIdx = requests.length;
    requests.push(buildAmazonEgRequest(query));

    jumiaIdx = requests.length;
    requests.push(buildJumiaEgRequest(query));

    bingGeneralIdx = requests.length;
    requests.push(buildBingRequest('سعر ' + query + ' في مصر جنيه'));

    var storeHintQuery = isHealth
      ? query + ' سعر مصر site:chefaa.com OR site:dwaprices.com OR site:elezabypharmacy.com OR site:seif-online.com OR site:vezeeta.com'
      : query + ' سعر مصر site:carrefouregypt.com OR site:seoudi.com OR site:spinneys-egypt.com OR site:hyperone.com.eg OR site:btech.com OR site:mazaya.com.eg OR site:faces.com OR site:noon.com OR site:kanbkam.com OR site:breadfast.com';
    bingStoresIdx = requests.length;
    requests.push(buildBingRequest(storeHintQuery));

    if (altQuery && altQuery.toLowerCase() !== query.toLowerCase()) {
      bingAltIdx = requests.length;
      requests.push(buildBingRequest(altQuery + ' Egypt price EGP'));
    }
  }

  if (barcode && /^\d{8,14}$/.test(barcode)) {
    openPricesIdx = requests.length;
    requests.push({
      url: 'https://prices.openfoodfacts.org/api/v1/prices?product_code=' + encodeURIComponent(barcode) + '&currency=EGP&page=1&size=6',
      method: 'get',
      muteHttpExceptions: true,
      headers: makeJsonHeaders()
    });

    offFoodIdx = requests.length;
    requests.push({
      url: 'https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(barcode) + '.json?fields=product_name,product_name_ar,brands,quantity',
      method: 'get',
      muteHttpExceptions: true,
      headers: makeJsonHeaders()
    });

    offBeautyIdx = requests.length;
    requests.push({
      url: 'https://world.openbeautyfacts.org/api/v2/product/' + encodeURIComponent(barcode) + '.json?fields=product_name,product_name_ar,brands,quantity',
      method: 'get',
      muteHttpExceptions: true,
      headers: makeJsonHeaders()
    });

    upcIdx = requests.length;
    requests.push({
      url: 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(barcode),
      method: 'get',
      muteHttpExceptions: true,
      headers: makeJsonHeaders()
    });

    bingBarcodeIdx = requests.length;
    requests.push(buildBingRequest('"' + barcode + '" سعر مصر EGP OR جنيه'));
  }

  var responses = [];
  if (requests.length > 0) {
    try {
      responses = UrlFetchApp.fetchAll(requests);
    } catch (e) {
      responses = [];
    }
  }

  var snippets = [];
  var candidateStoreUrls = [];

  var barcodeProductInfo = null;
  if (offFoodIdx >= 0 && responses[offFoodIdx] && responses[offFoodIdx].getResponseCode() === 200) {
    barcodeProductInfo = parseOffProductMeta(responses[offFoodIdx].getContentText());
  }
  if ((!barcodeProductInfo || !barcodeProductInfo.name) && offBeautyIdx >= 0 && responses[offBeautyIdx] && responses[offBeautyIdx].getResponseCode() === 200) {
    barcodeProductInfo = parseOffProductMeta(responses[offBeautyIdx].getContentText());
  }
  if (upcIdx >= 0 && responses[upcIdx] && responses[upcIdx].getResponseCode() === 200) {
    var upcParsed = parseUpcItemDbMeta(responses[upcIdx].getContentText());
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

  if (openPricesIdx >= 0 && responses[openPricesIdx] && responses[openPricesIdx].getResponseCode() === 200) {
    snippets = snippets.concat(parseOpenPricesJson(responses[openPricesIdx].getContentText(), barcode));
  }

  var effectiveQuery = query;
  // If called ONLY with a barcode and metadata resolved a real name, run targeted store queries for that name
  if (isQueryBarcodeOnly && barcodeProductInfo && barcodeProductInfo.name) {
    effectiveQuery = [barcodeProductInfo.brand, barcodeProductInfo.name, barcodeProductInfo.quantity]
      .filter(function (v) { return Boolean(v); })
      .join(' ')
      .trim();

    if (!sizeNum && effectiveQuery) {
      var parsedSize = extractSizeFromText(effectiveQuery);
      if (parsedSize > 0) sizeNum = parsedSize;
    }

    try {
      var followUpReqs = [
        buildAmazonEgRequest(effectiveQuery),
        buildJumiaEgRequest(effectiveQuery),
        buildBingRequest('سعر ' + effectiveQuery + ' في مصر جنيه')
      ];
      var followRes = UrlFetchApp.fetchAll(followUpReqs);
      if (followRes[0] && followRes[0].getResponseCode() === 200) {
        snippets = snippets.concat(parseAmazonEgHtml(followRes[0].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType));
      }
      if (followRes[1] && followRes[1].getResponseCode() === 200) {
        snippets = snippets.concat(parseJumiaEgHtml(followRes[1].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType));
      }
      if (followRes[2] && followRes[2].getResponseCode() === 200) {
        var bFollow = parseBingHtml(followRes[2].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType);
        snippets = snippets.concat(bFollow.snippets);
        candidateStoreUrls = candidateStoreUrls.concat(bFollow.targetUrls);
      }
    } catch (e) {}
  }

  if (amazonIdx >= 0 && responses[amazonIdx] && responses[amazonIdx].getResponseCode() === 200) {
    snippets = snippets.concat(parseAmazonEgHtml(responses[amazonIdx].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType));
  }
  if (jumiaIdx >= 0 && responses[jumiaIdx] && responses[jumiaIdx].getResponseCode() === 200) {
    snippets = snippets.concat(parseJumiaEgHtml(responses[jumiaIdx].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType));
  }
  if (bingGeneralIdx >= 0 && responses[bingGeneralIdx] && responses[bingGeneralIdx].getResponseCode() === 200) {
    var bGen = parseBingHtml(responses[bingGeneralIdx].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType);
    snippets = snippets.concat(bGen.snippets);
    candidateStoreUrls = candidateStoreUrls.concat(bGen.targetUrls);
  }
  if (bingStoresIdx >= 0 && responses[bingStoresIdx] && responses[bingStoresIdx].getResponseCode() === 200) {
    var bStores = parseBingHtml(responses[bingStoresIdx].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType);
    snippets = snippets.concat(bStores.snippets);
    candidateStoreUrls = candidateStoreUrls.concat(bStores.targetUrls);
  }
  if (bingAltIdx >= 0 && responses[bingAltIdx] && responses[bingAltIdx].getResponseCode() === 200) {
    var bAlt = parseBingHtml(responses[bingAltIdx].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType);
    snippets = snippets.concat(bAlt.snippets);
    candidateStoreUrls = candidateStoreUrls.concat(bAlt.targetUrls);
  }
  if (bingBarcodeIdx >= 0 && responses[bingBarcodeIdx] && responses[bingBarcodeIdx].getResponseCode() === 200) {
    var bCode = parseBingHtml(responses[bingBarcodeIdx].getContentText(), effectiveQuery || barcode, sizeNum, itemKind, packagingType);
    snippets = snippets.concat(bCode.snippets);
    candidateStoreUrls = candidateStoreUrls.concat(bCode.targetUrls);
  }

  // Stage B: 2nd-hop parallel fetch on top 3 Egyptian store pages discovered via decoded Bing URLs
  // to read clean structured JSON-LD / product:price:amount when search snippets hid prices
  var existingPricedDomains = {};
  for (var pIdx = 0; pIdx < snippets.length; pIdx++) {
    if (snippets[pIdx].prices && snippets[pIdx].prices.length > 0) {
      existingPricedDomains[snippets[pIdx].domain] = true;
    }
  }

  var hopUrls = [];
  var hopSeenUrl = {};
  for (var uIdx = 0; uIdx < candidateStoreUrls.length && hopUrls.length < 3; uIdx++) {
    var candUrl = candidateStoreUrls[uIdx];
    if (!candUrl || hopSeenUrl[candUrl]) continue;
    var candDomain = extractDomain(candUrl);
    if (!candDomain) continue;
    var candTier = classifyStoreDomain(candUrl);
    // Prioritize official hypermarkets, pharmacies, authorized dealers, or aggregators
    if (candTier === 'general') continue;
    if (existingPricedDomains[candDomain]) continue;
    hopSeenUrl[candUrl] = true;
    hopUrls.push(candUrl);
  }

  if (hopUrls.length > 0) {
    try {
      var hopRequests = hopUrls.map(function (targetUrl) {
        return {
          url: targetUrl,
          method: 'get',
          muteHttpExceptions: true,
          headers: makeBrowserHeaders()
        };
      });
      var hopResponses = UrlFetchApp.fetchAll(hopRequests);
      for (var hIdx = 0; hIdx < hopResponses.length; hIdx++) {
        if (hopResponses[hIdx] && hopResponses[hIdx].getResponseCode() === 200) {
          var pageSnippet = extractStorePagePrice(hopUrls[hIdx], hopResponses[hIdx].getContentText(), effectiveQuery, sizeNum, itemKind, packagingType);
          if (pageSnippet && !isNoiseSnippet(pageSnippet, effectiveQuery, sizeNum, itemKind, packagingType)) {
            snippets.push(pageSnippet);
          }
        }
      }
    } catch (e) {}
  }

  // Deduplicate keeping one strongest entry per (domain + title)
  var seen = {};
  var deduped = [];
  for (var i = 0; i < snippets.length; i++) {
    var s = snippets[i];
    if (!s || isNoiseSnippet(s, effectiveQuery, sizeNum, itemKind, packagingType)) continue;
    var k = (s.domain + '|' + s.title).toLowerCase().slice(0, 120);
    if (seen[k]) continue;
    seen[k] = true;
    deduped.push(s);
  }

  // Prioritize official stores & entries that actually extracted EGP prices
  deduped.sort(function (a, b) {
    var hasPriceA = a.prices && a.prices.length > 0 ? 0 : 1;
    var hasPriceB = b.prices && b.prices.length > 0 ? 0 : 1;
    if (hasPriceA !== hasPriceB) return hasPriceA - hasPriceB;
    return tierWeight(a.tier) - tierWeight(b.tier);
  });

  var out = {
    query: effectiveQuery || query,
    barcode: barcode || null,
    barcodeProductInfo: barcodeProductInfo,
    snippets: deduped.slice(0, 16)
  };

  try {
    cache.put(cacheKey, JSON.stringify(out), CACHE_TTL_SECONDS);
  } catch (e) {}

  return out;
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
  var u = String(urlOrText || '').toLowerCase();
  if (u.indexOf('openfoodfacts') !== -1 || u.indexOf('openbeautyfacts') !== -1) return 'open_prices';
  if (
    u.indexOf('dwaprices') !== -1 ||
    u.indexOf('chefaa') !== -1 ||
    u.indexOf('elezaby') !== -1 ||
    u.indexOf('seif-online') !== -1 ||
    u.indexOf('dawaya') !== -1 ||
    u.indexOf('vezeeta') !== -1
  ) {
    return 'official_pharmacy';
  }
  if (
    u.indexOf('carrefouregypt') !== -1 ||
    u.indexOf('hyperone') !== -1 ||
    u.indexOf('spinneys') !== -1 ||
    u.indexOf('kazyon') !== -1 ||
    u.indexOf('bim') !== -1 ||
    u.indexOf('seoudi') !== -1 ||
    u.indexOf('fathalla') !== -1 ||
    u.indexOf('metro-markets') !== -1 ||
    u.indexOf('gourmet') !== -1 ||
    u.indexOf('freshfood') !== -1 ||
    u.indexOf('pandaclick') !== -1 ||
    u.indexOf('ragab') !== -1
  ) {
    return 'official_hypermarket';
  }
  if (
    u.indexOf('btech') !== -1 ||
    u.indexOf('2b.com.eg') !== -1 ||
    u.indexOf('mazaya') !== -1 ||
    u.indexOf('faces') !== -1 ||
    u.indexOf('sephora') !== -1 ||
    u.indexOf('tradeline') !== -1 ||
    u.indexOf('dream2000') !== -1 ||
    u.indexOf('dubaiphone') !== -1 ||
    (u.indexOf('dubizzle') === -1 && u.indexOf('samsung.com/eg') !== -1)
  ) {
    return 'authorized_retail';
  }
  if (u.indexOf('kanbkam') !== -1 || u.indexOf('pricena') !== -1) {
    return 'price_aggregator';
  }
  if (
    u.indexOf('amazon') !== -1 ||
    u.indexOf('noon') !== -1 ||
    u.indexOf('jumia') !== -1 ||
    u.indexOf('talabat') !== -1 ||
    u.indexOf('breadfast') !== -1 ||
    u.indexOf('instashop') !== -1 ||
    u.indexOf('rabbit') !== -1 ||
    u.indexOf('upcitemdb') !== -1
  ) {
    return 'marketplace';
  }
  return 'general';
}

function isDecantOrCloneNoise(combinedLower, queryLower, sizeNum, itemKind) {
  if (itemKind && itemKind !== 'product') return false;
  var queryAllowsSample = /(decant|sample|tester|mini|clone|inspired|splash|mist|تقسيم|عينة|تستر|محاكاة|مستوحى|تركيب|كوبي|تقليد|سبلاش|ميست|5\s*مل|10\s*مل|\b5ml\b|\b10ml\b)/i.test(queryLower);
  if (queryAllowsSample) return false;

  if (/(تقسيم|عينات|عينة|تستر\s*عطر|تستر\b|محاكاة|مستوحى\s*من|تركيب\s*عطر|كوبي|فرست\s*كوبي|هاي\s*كوبي|سوبر\s*كوبي|اوريجينال\s*كوبي|تقليد|بديل\s*ارخص|نفس\s*الريحة|معطر\s*جسم|بودي\s*سبلاش|بودي\s*ميست|بادي\s*سبلاش|بادي\s*ميست|زيت\s*عطري|decant|vial|sample\s*size|inspired\s*by|high\s*copy|first\s*copy|mirror\s*copy|perfume\s*oil|body\s*mist|body\s*splash|\bclone\b|\bdupe\b)/i.test(combinedLower)) {
    return true;
  }

  // If the product we're pricing is >= 25ml/g, reject tiny 2ml-25ml decant/travel listings
  if (sizeNum >= 25 && /\b(2|3|5|8|10|12|15|20|25)\s*(ml|مل)\b/i.test(combinedLower)) {
    return true;
  }
  return false;
}

function isMultipackOrOfferNoise(combinedLower, queryLower, packagingType) {
  if (packagingType && packagingType !== 'unit') return false;
  var qNorm = normalizeArabicDigits(queryLower);
  var cNorm = normalizeArabicDigits(combinedLower);
  var queryAllowsPackOrOffer = /(كرتونة|كرتون|باكتة|باكت|عبوة\s*من|مجموعة|عرض|جملة|شدة|قطعتين|عبوتين|علبتين|باكيتين|pack\s*of|box\s*of|carton|bundle|combo|multipack|offer|\b\d+\s*(?:pcs|pieces|قطع|قطعة)\b|[x×]\s*\d+)/i.test(qNorm);
  if (queryAllowsPackOrOffer) return false;

  if (/(كرتونة|كرتونه|باكتة|باكته|دستة|دسته|بالجملة|جملة|شدة|شريط|عبوة\s*متعددة|عبوه\s*متعدده|عبوات\s*متعددة|عبوات\s*متعدده|متعددة\s*العبوات|عبوة\s*من\s*(?:قطعتين|عبوتين|علبتين|باكيتين|باكتين|\d+)|عبوه\s*من\s*(?:قطعتين|عبوتين|علبتين|باكيتين|باكتين|\d+)|مجموعة\s*من\s*(?:قطعتين|عبوتين|علبتين|\d+)|(?:^|[\s\-–—()،,/])(?:كرتون|باكت|قطعتين|عبوتين|علبتين|باكيتين|باكتين)(?=$|[\s\-–—()،,/])|عرض\s*(?:خاص|التوفير|مجمع|قطعتين|\d+\s*\+\s*\d+|\d+\s*قطع)|اشتري\s*\d+|(?:^|[\s\-–—()،,/])\d+\s*(?:قطعة|قطعه|قطع|حبة|حبه|حبات|أكياس|اكياس|علب|عبوات|أكواب|اكواب|باكيت|باكت)(?=$|[\s\-–—()،,/])|\bpack\s*of\s*\d+\b|\bbox\s*of\s*\d+\b|\bcase\s*of\s*\d+\b|\bdisplay\s*box\b|\bcarton\b|\bmultipack\b|\bbundle\b|\bcombo\b|\bwholesale\b|\bflash\s*deal\b|\bbuy\s*\d+\s*get\b|\b\d+\s*(?:pcs|pieces|packs|packets|count|sachets)\b|[x×]\s*(?:[2-9]|\d{2,})\b)/i.test(cNorm)) {
    return true;
  }
  return false;
}

function isNoiseSnippet(snippetObj, query, sizeNum, itemKind, packagingType) {
  var combined = (snippetObj.title + ' ' + snippetObj.snippet + ' ' + snippetObj.domain).toLowerCase();
  var qLower = String(query || '').toLowerCase();

  // Filter Bing/search bot fallback pollution
  if (
    qLower.indexOf('ذهب') === -1 &&
    qLower.indexOf('gold') === -1 &&
    qLower.indexOf('دولار') === -1 &&
    (combined.indexOf('سعر الذهب اليوم') !== -1 ||
      combined.indexOf('عيار 21') !== -1 ||
      combined.indexOf('سعر الدولار اليوم') !== -1 ||
      combined.indexOf('are you a robot') !== -1 ||
      combined.indexOf('captcha') !== -1)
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

function extractSizeFromText(text) {
  var m = normalizeArabicDigits(text).match(/(\d+(?:\.\d+)?)\s*(?:مل|ml|ملي|لتر|l|جم|g|كجم|kg)/i);
  if (!m) return 0;
  var n = parseFloat(m[1]);
  return isFinite(n) ? n : 0;
}

function extractDomain(url) {
  var m = String(url || '').match(/^https?:\/\/([^\/?#]+)/i);
  return m ? m[1].replace(/^www\./i, '') : '';
}

function decodeBase64UrlSafe(input) {
  var s = String(input || '').replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4 !== 0) {
    s += '=';
  }
  try {
    var bytes = Utilities.base64Decode(s);
    return Utilities.newBlob(bytes).getDataAsString('UTF-8');
  } catch (e) {
    return '';
  }
}

function decodeBingTrackingUrl(href) {
  var cleanHref = String(href || '').replace(/&amp;/gi, '&');
  if (cleanHref.indexOf('bing.com/ck/a') === -1) {
    return cleanHref;
  }
  var m = cleanHref.match(/[?&]u=([^&]+)/i);
  if (!m || !m[1]) return cleanHref;
  var uVal = decodeURIComponent(m[1]);
  if (uVal.indexOf('a1') === 0) {
    var decoded = decodeBase64UrlSafe(uVal.slice(2));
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

function normalizeArabicDigits(s) {
  return String(s || '').replace(/[\u0660-\u0669]/g, function (d) {
    return String(d.charCodeAt(0) - 0x0660);
  });
}

function isDiscountOrNoiseContext(text, matchIndex, matchLen, val, excludeSizeNum) {
  var start = Math.max(0, matchIndex - 38);
  var end = Math.min(text.length, matchIndex + matchLen + 26);
  var prefix = text.slice(start, matchIndex).toLowerCase();
  var suffix = text.slice(matchIndex + matchLen, end).toLowerCase();

  var noisePrefixRe = /(وفر|خصم|توفير|كاش\s*باك|تخفيض|توصيل|شحن|مصاريف\s*شحن|قسط|شهريا|شهرياً|مقدم|يبدأ\s*من|بداية\s*من|ابتداء\s*من|أقل\s*سعر|save|off|discount|cashback|delivery|shipping|installment|monthly|starting\s*from)/i;
  var noiseSuffixRe = /(خصم|توفير|كاش\s*باك|شهريا|شهرياً|توصيل|شحن|off|discount|cashback|\/\s*شهر|monthly)/i;

  if (noisePrefixRe.test(prefix) || noiseSuffixRe.test(suffix)) {
    return true;
  }

  // Ignore product volume/weight numbers mistakenly parsed alongside currency
  if (excludeSizeNum && excludeSizeNum >= 10 && Math.abs(val - excludeSizeNum) < 0.01) {
    return true;
  }

  return false;
}

function extractEgpNumbers(text, excludeSizeNum) {
  var found = [];
  var s = normalizeArabicDigits(text);
  var patterns = [
    /(?:egp|le|l\.e\.?)\s*[:\-]?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/gi,
    /(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:egp|le|l\.e\.?|ج\.?\s?م\.?|جنيه(?:\s+مصري)?|جنيهاً|جنيها)/gi
  ];
  for (var p = 0; p < patterns.length; p++) {
    var re = patterns[p];
    var m;
    while ((m = re.exec(s)) !== null) {
      var val = parseFloat(String(m[1]).replace(/,/g, ''));
      if (isFinite(val) && val >= 2 && val <= 500000) {
        if (!isDiscountOrNoiseContext(s, m.index, m[0].length, val, excludeSizeNum)) {
          var rounded = Math.round(val * 100) / 100;
          if (found.indexOf(rounded) === -1) {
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
  var out = [];
  var blocks = String(html || '').split('data-component-type="s-search-result"');
  for (var i = 1; i < blocks.length && out.length < 6; i++) {
    var b = blocks[i];
    var titleMatch =
      b.match(/<h2[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i) ||
      b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    var priceWholeMatch = b.match(/class="a-price-whole"[^>]*>([\d,]+)/i);
    var priceFracMatch = b.match(/class="a-price-fraction"[^>]*>(\d+)/i);
    var title = stripHtmlTags(titleMatch ? titleMatch[1] : '');
    var prices = [];
    if (priceWholeMatch && priceWholeMatch[1]) {
      var wholeNum = parseFloat(String(priceWholeMatch[1]).replace(/,/g, ''));
      var fracNum = priceFracMatch && priceFracMatch[1] ? parseFloat('0.' + priceFracMatch[1]) : 0;
      var combinedPrice = Math.round((wholeNum + (isFinite(fracNum) ? fracNum : 0)) * 100) / 100;
      if (isFinite(combinedPrice) && combinedPrice >= 2 && combinedPrice <= 500000) {
        if (!excludeSizeNum || Math.abs(combinedPrice - excludeSizeNum) >= 0.01) {
          prices.push(combinedPrice);
        }
      }
    }
    if (title && prices.length > 0) {
      var item = {
        domain: 'amazon.eg',
        tier: 'marketplace',
        title: title.slice(0, 140),
        snippet: 'Amazon Egypt direct listing — ' + prices[0] + ' EGP',
        prices: prices
      };
      if (!isNoiseSnippet(item, query, excludeSizeNum, itemKind, packagingType)) {
        out.push(item);
      }
    }
  }
  return out;
}

function parseJumiaEgHtml(html, query, excludeSizeNum, itemKind, packagingType) {
  var out = [];
  var blocks = String(html || '').split(/<article class="prd[^>]*>/i);
  for (var i = 1; i < blocks.length && out.length < 6; i++) {
    var b = blocks[i];
    var titleMatch = b.match(/class="name"[^>]*>([\s\S]*?)<\/h3>/i);
    var priceMatch = b.match(/class="prc"[^>]*>([\s\S]*?)<\/div>/i);
    var title = stripHtmlTags(titleMatch ? titleMatch[1] : '');
    var priceText = stripHtmlTags(priceMatch ? priceMatch[1] : '');
    var prices = extractEgpNumbers(priceText, excludeSizeNum);
    // Fallback if prc element contains numeric string without explicit currency suffix
    if (prices.length === 0 && priceText) {
      var plainNumMatch = normalizeArabicDigits(priceText).match(/(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/);
      if (plainNumMatch && plainNumMatch[1]) {
        var pVal = parseFloat(plainNumMatch[1].replace(/,/g, ''));
        if (isFinite(pVal) && pVal >= 2 && pVal <= 500000) {
          prices.push(Math.round(pVal * 100) / 100);
        }
      }
    }
    if (title && prices.length > 0) {
      var item = {
        domain: 'jumia.com.eg',
        tier: 'marketplace',
        title: title.slice(0, 140),
        snippet: 'Jumia Egypt direct listing — ' + priceText,
        prices: prices
      };
      if (!isNoiseSnippet(item, query, excludeSizeNum, itemKind, packagingType)) {
        out.push(item);
      }
    }
  }
  return out;
}

function parseBingHtml(html, query, excludeSizeNum, itemKind, packagingType) {
  var snippets = [];
  var targetUrls = [];
  var blocks = String(html || '').split(/<li class="b_algo"[^>]*>/i);
  for (var i = 1; i < blocks.length && snippets.length < 6; i++) {
    var b = blocks[i];
    var linkMatch = b.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    var snipMatch = b.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
                    b.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    var rawHref = linkMatch ? linkMatch[1] : '';
    var href = decodeBingTrackingUrl(rawHref);
    var title = stripHtmlTags(linkMatch ? linkMatch[2] : '');
    var snippet = stripHtmlTags(snipMatch ? snipMatch[1] : '');
    var combined = title + ' — ' + snippet;
    var prices = extractEgpNumbers(combined, excludeSizeNum);
    var domain = extractDomain(href) || 'bing';
    var tier = classifyStoreDomain(href + ' ' + title);
    var item = {
      domain: domain,
      tier: tier,
      title: title.slice(0, 140),
      snippet: snippet.slice(0, 280),
      prices: prices
    };
    if ((title || snippet) && !isNoiseSnippet(item, query, excludeSizeNum, itemKind, packagingType)) {
      snippets.push(item);
      if (href && /^https?:\/\//i.test(href) && href.indexOf('bing.com/') === -1) {
        targetUrls.push(href);
      }
    }
  }
  return { snippets: snippets, targetUrls: targetUrls };
}

function extractStorePagePrice(url, html, query, excludeSizeNum, itemKind, packagingType) {
  var sHtml = String(html || '');
  if (!sHtml || sHtml.length < 100) return null;

  var domain = extractDomain(url) || 'store';
  var tier = classifyStoreDomain(url);
  var titleMatch =
    sHtml.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
    sHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  var title = stripHtmlTags(titleMatch ? titleMatch[1] : domain).slice(0, 140);

  var prices = [];
  // 1. OpenGraph / schema product price meta tags
  var metaRe = /<meta[^>]+(?:property|itemprop|name)=["'](?:product:price:amount|og:price:amount|price)["'][^>]+content=["']([\d,]+(?:\.\d{1,2})?)["']/gi;
  var mm;
  while ((mm = metaRe.exec(sHtml)) !== null) {
    var mv = parseFloat(String(mm[1]).replace(/,/g, ''));
    if (isFinite(mv) && mv >= 2 && mv <= 500000) {
      var rmv = Math.round(mv * 100) / 100;
      if (prices.indexOf(rmv) === -1) prices.push(rmv);
    }
  }

  // 2. JSON-LD Offer price (with EGP check when currency exists)
  var ldRe = /"@type"\s*:\s*"Offer"[\s\S]{0,400}?"price"\s*:\s*"?(\d{1,6}(?:\.\d{1,2})?)"?/gi;
  var lm;
  while ((lm = ldRe.exec(sHtml)) !== null && prices.length < 4) {
    var blockCtx = sHtml.slice(Math.max(0, lm.index - 120), Math.min(sHtml.length, lm.index + 500));
    if (/"priceCurrency"\s*:\s*"([A-Z]{3})"/i.test(blockCtx)) {
      var curMatch = blockCtx.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/i);
      if (curMatch && curMatch[1].toUpperCase() !== 'EGP') continue;
    }
    var lv = parseFloat(lm[1]);
    if (isFinite(lv) && lv >= 2 && lv <= 500000) {
      var rlv = Math.round(lv * 100) / 100;
      if (prices.indexOf(rlv) === -1) prices.push(rlv);
    }
  }

  // 3. Generic stripped visible text currency fallback (first 2500 chars)
  if (prices.length === 0) {
    var cleanBody = stripHtmlTags(sHtml).slice(0, 2500);
    prices = extractEgpNumbers(cleanBody, excludeSizeNum);
  }

  if (prices.length === 0) return null;

  var out = {
    domain: domain,
    tier: tier,
    title: title || domain,
    snippet: 'Direct store page verified price — ' + prices[0] + ' EGP',
    prices: prices.slice(0, 3)
  };

  if (isNoiseSnippet(out, query, excludeSizeNum, itemKind, packagingType)) {
    return null;
  }
  return out;
}

function parseOpenPricesJson(text, barcode) {
  try {
    var data = JSON.parse(text);
    var items = Array.isArray(data.items) ? data.items : [];
    var out = [];
    for (var i = 0; i < items.length && i < 4; i++) {
      var it = items[i];
      if (typeof it.price === 'number' && it.price > 0) {
        var storeLabel = it.location_osm_name || (it.location && it.location.osm_name) || 'Egypt Store';
        out.push({
          domain: 'prices.openfoodfacts.org',
          tier: 'open_prices',
          title: 'OpenPrices (' + barcode + ') — ' + storeLabel,
          snippet: it.price + ' ' + (it.currency || 'EGP') + ' recorded ' + (it.date || ''),
          prices: [it.price]
        });
      }
    }
    return out;
  } catch (e) {
    return [];
  }
}

function parseOffProductMeta(text) {
  try {
    var data = JSON.parse(text);
    var p = data && data.product;
    if (!p) return null;
    var name = String(p.product_name_ar || p.product_name || '').trim() || null;
    if (!name) return null;
    return {
      name: name,
      brand: String(p.brands || '').split(',')[0].trim() || null,
      quantity: String(p.quantity || '').trim() || null
    };
  } catch (e) {
    return null;
  }
}

function parseUpcItemDbMeta(text) {
  try {
    var data = JSON.parse(text);
    var items = data && Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) return null;
    var it = items[0];
    var title = String(it.title || '').trim();
    if (!title) return null;
    var brand = String(it.brand || '').trim() || null;
    var size = String(it.size || '').trim() || null;
    var snippets = [];
    if (Array.isArray(it.offers)) {
      for (var i = 0; i < it.offers.length && i < 3; i++) {
        var offer = it.offers[i];
        var cur = String(offer.currency || '').toUpperCase();
        var price = Number(offer.price);
        if (cur === 'EGP' && isFinite(price) && price > 0) {
          snippets.push({
            domain: extractDomain(offer.link || '') || String(offer.merchant || 'upcitemdb').toLowerCase(),
            tier: classifyStoreDomain((offer.link || '') + ' ' + (offer.merchant || '')),
            title: String(offer.title || title).slice(0, 140),
            snippet: 'UPCitemdb offer (' + (offer.merchant || 'Store') + ') — ' + price + ' EGP',
            prices: [Math.round(price * 100) / 100]
          });
        }
      }
    }
    return {
      meta: {
        name: title,
        brand: brand,
        quantity: size
      },
      snippets: snippets
    };
  } catch (e) {
    return null;
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
