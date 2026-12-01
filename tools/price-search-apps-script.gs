/**
 * solv — Free Live Multi-Source Egyptian Retail Price Search Relay (Google Apps Script v2.0.0)
 * ---------------------------------------------------------------------------------------------
 * Searches multiple independent Egyptian retail channels per item:
 *  - Official Hypermarkets (Carrefour, HyperOne, Spinneys, Kazyon, Bim, Seoudi, Fathalla, Metro, Panda)
 *  - Official Pharmacies & Pharma Databases (DwaPrices, Chefaa, El Ezaby, Seif, Vezeeta)
 *  - Authorized Brands, Electronics & Fragrances (B.TECH, 2B, Tradeline, Dream 2000, Mazaya, Faces)
 *  - Local Quick-Commerce, Marketplaces & Price Aggregators (Breadfast, Talabat, Amazon.eg, Noon, Jumia, Kanbkam, Pricena)
 *  - Direct Barcode Pricing Databases (OpenPrices / OpenFoodFacts)
 * Includes context-aware filtering to reject discount/cashback/shipping/installment numbers (e.g. "وفر 7 جنيه").
 *
 * Deployment steps:
 * 1. Open https://script.google.com -> open your existing project (or New project).
 * 2. Paste this entire file and save.
 * 3. First time: Deploy -> New deployment -> Web app (Execute as: Me | Who has access: Anyone).
 *    Updating existing URL: Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.
 * 4. Save the Web App URL in Firebase RTDB at: app_config/price_search_url
 */

var CACHE_TTL_SECONDS = 3600; // 1 hour cache per canonical query

function doGet(e) {
  var q = (e && e.parameter && e.parameter.q) ? String(e.parameter.q).trim() : '';
  var barcode = (e && e.parameter && e.parameter.barcode) ? String(e.parameter.barcode).trim() : '';
  var categoryHint = (e && e.parameter && e.parameter.categoryHint) ? String(e.parameter.categoryHint).trim() : '';
  var itemKind = (e && e.parameter && e.parameter.itemKind) ? String(e.parameter.itemKind).trim() : '';
  var sizeNum = (e && e.parameter && e.parameter.sizeNum) ? Number(e.parameter.sizeNum) : 0;
  if (!q && !barcode) {
    return jsonResponse({
      ok: true,
      service: 'solv-live-price-relay',
      version: '2.0.0',
      usage: 'POST JSON (Content-Type: text/plain) with { items: [{ query, barcode, categoryHint, itemKind, sizeNum }] } or GET ?q=...'
    });
  }
  var res = searchSingleItemPrices({
    query: q || barcode,
    barcode: barcode,
    categoryHint: categoryHint,
    itemKind: itemKind,
    sizeNum: sizeNum
  });
  return jsonResponse({ ok: true, version: '2.0.0', results: [res] });
}

function doPost(e) {
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    var payload = JSON.parse(rawBody);
    var items = Array.isArray(payload.items) ? payload.items.slice(0, 6) : [];
    if (items.length === 0) {
      return jsonResponse({ ok: true, version: '2.0.0', results: [] });
    }

    var results = items.map(function (item) {
      return searchSingleItemPrices({
        query: String(item.query || item.name || item.barcode || '').trim(),
        barcode: item.barcode ? String(item.barcode).trim() : '',
        categoryHint: item.categoryHint ? String(item.categoryHint).trim() : '',
        itemKind: item.itemKind ? String(item.itemKind).trim() : '',
        sizeNum: typeof item.sizeNum === 'number' ? item.sizeNum : 0
      });
    });

    return jsonResponse({ ok: true, version: '2.0.0', results: results });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err), results: [] });
  }
}

function makeBrowserHeaders() {
  return {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
    'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7'
  };
}

function buildDdgRequest(searchQuery) {
  return {
    url: 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(searchQuery),
    method: 'get',
    muteHttpExceptions: true,
    headers: makeBrowserHeaders()
  };
}

function searchSingleItemPrices(item) {
  var query = String(item.query || '').trim();
  var barcode = String(item.barcode || '').trim();
  var categoryHint = String(item.categoryHint || '').toLowerCase();
  var itemKind = String(item.itemKind || '').toLowerCase();
  var sizeNum = Number(item.sizeNum) || 0;

  var cacheKey = 'p2_' + Utilities.base64EncodeWebSafe((barcode || '') + '|' + categoryHint + '|' + query.toLowerCase()).slice(0, 175);
  var cache = CacheService.getScriptCache();
  try {
    var cached = cache.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (e) {}

  var isHealth = categoryHint.indexOf('health') !== -1 || categoryHint.indexOf('medical') !== -1;
  var isNonFoodOrBrand =
    !isHealth &&
    (itemKind === 'device' ||
      categoryHint.indexOf('electronics') !== -1 ||
      categoryHint.indexOf('shopping') !== -1 ||
      categoryHint.indexOf('education') !== -1 ||
      categoryHint.indexOf('entertainment') !== -1);

  // Query 1: Primary official retail tier query
  var qOfficial = isHealth
    ? 'سعر ' + query + ' في مصر صيدلية العزبي OR شفاء OR دواء برايس'
    : isNonFoodOrBrand
    ? 'سعر ' + query + ' في مصر الاصلي التوكيل OR امازون OR نون OR بي تك OR مزايا OR فيسز'
    : 'سعر ' + query + ' في مصر كارفور OR سبينيز OR هايبروان OR كازيون OR سعودي OR بيم';

  // Query 2: Targeted store domains & price comparison aggregators
  var qStores = isHealth
    ? query + ' سعر site:dwaprices.com OR site:chefaa.com OR site:elezabypharmacy.com OR site:vezeeta.com OR site:dawaya.com'
    : isNonFoodOrBrand
    ? query + ' سعر مصر site:amazon.eg OR site:noon.com OR site:btech.com OR site:2b.com.eg OR site:kanbkam.com OR site:eg.pricena.com OR site:mazaya.com.eg OR site:faces.com'
    : query + ' سعر مصر site:carrefouregypt.com OR site:spinneys-egypt.com OR site:hyperone.com.eg OR site:seoudi.com OR site:breadfast.com OR site:talabat.com OR site:amazon.eg OR site:jumia.com.eg OR site:kanbkam.com';

  // Query 3: Everyday consumer / kiosk / general Arabic Egypt pricing check
  var qGeneral = 'سعر ' + query + ' كام في مصر جنيه 2025 OR 2026';

  var requests = [
    buildDdgRequest(qOfficial),
    buildDdgRequest(qStores),
    buildDdgRequest(qGeneral),
    {
      url: 'https://www.bing.com/search?q=' + encodeURIComponent('سعر ' + query + ' مصر EGP') + '&cc=eg&setlang=ar',
      method: 'get',
      muteHttpExceptions: true,
      headers: makeBrowserHeaders()
    }
  ];

  var hasBarcode = /^\d{8,14}$/.test(barcode);
  var openPricesIdx = -1;
  var offProductIdx = -1;
  if (hasBarcode) {
    openPricesIdx = requests.length;
    requests.push({
      url: 'https://prices.openfoodfacts.org/api/v1/prices?product_code=' + encodeURIComponent(barcode) + '&currency=EGP&page_size=6',
      method: 'get',
      muteHttpExceptions: true
    });
    offProductIdx = requests.length;
    requests.push({
      url: 'https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(barcode) + '.json?fields=product_name,product_name_ar,brands,quantity',
      method: 'get',
      muteHttpExceptions: true
    });
  }

  var responses = [];
  try {
    responses = UrlFetchApp.fetchAll(requests);
  } catch (e) {
    responses = [];
  }

  var snippets = [];
  for (var d = 0; d < 3; d++) {
    if (responses[d] && responses[d].getResponseCode() === 200) {
      snippets = snippets.concat(parseDuckDuckGoHtml(responses[d].getContentText(), sizeNum));
    }
  }
  if (responses[3] && responses[3].getResponseCode() === 200) {
    snippets = snippets.concat(parseBingHtml(responses[3].getContentText(), query, sizeNum));
  }
  if (openPricesIdx >= 0 && responses[openPricesIdx] && responses[openPricesIdx].getResponseCode() === 200) {
    snippets = snippets.concat(parseOpenPricesJson(responses[openPricesIdx].getContentText(), barcode));
  }

  var barcodeProductInfo = null;
  if (offProductIdx >= 0 && responses[offProductIdx] && responses[offProductIdx].getResponseCode() === 200) {
    barcodeProductInfo = parseOffProductMeta(responses[offProductIdx].getContentText());
  }

  // Deduplicate keeping one strongest entry per (domain + title) and collect domain diversity
  var seen = {};
  var deduped = [];
  for (var i = 0; i < snippets.length; i++) {
    var s = snippets[i];
    if (!s || isNoiseSnippet(s, query)) continue;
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
    query: query,
    barcode: barcode || null,
    barcodeProductInfo: barcodeProductInfo,
    snippets: deduped.slice(0, 14)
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
  if (tier === 'general') return 5;
  return 6; // marketplace / delivery apps contribute to consensus after official retail
}

function classifyStoreDomain(urlOrText) {
  var u = String(urlOrText || '').toLowerCase();
  if (u.indexOf('openfoodfacts') !== -1) return 'open_prices';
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
    u.indexOf('rabbit') !== -1
  ) {
    return 'marketplace';
  }
  return 'general';
}

function isNoiseSnippet(snippetObj, query) {
  var combined = (snippetObj.title + ' ' + snippetObj.snippet + ' ' + snippetObj.domain).toLowerCase();
  var qLower = String(query || '').toLowerCase();
  // Filter Bing/search bot fallback pollution (e.g. live gold rate pages when not searching gold)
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
  return false;
}

function extractDomain(url) {
  var m = String(url || '').match(/^https?:\/\/([^\/?#]+)/i);
  return m ? m[1].replace(/^www\./i, '') : '';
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

function parseDuckDuckGoHtml(html, excludeSizeNum) {
  var out = [];
  var blocks = String(html || '').split(/class="result__body"/i);
  for (var i = 1; i < blocks.length && out.length < 7; i++) {
    var b = blocks[i];
    var linkMatch = b.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    var snipMatch = b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    var href = linkMatch ? linkMatch[1] : '';
    if (href.indexOf('uddg=') !== -1) {
      var ud = href.match(/uddg=([^&]+)/);
      if (ud) href = decodeURIComponent(ud[1]);
    }
    var title = stripHtmlTags(linkMatch ? linkMatch[2] : '');
    var snippet = stripHtmlTags(snipMatch ? snipMatch[1] : '');
    var combined = title + ' — ' + snippet;
    var prices = extractEgpNumbers(combined, excludeSizeNum);
    if (title || snippet) {
      out.push({
        domain: extractDomain(href) || 'duckduckgo',
        tier: classifyStoreDomain(href + ' ' + title),
        title: title.slice(0, 140),
        snippet: snippet.slice(0, 280),
        prices: prices
      });
    }
  }
  return out;
}

function parseBingHtml(html, query, excludeSizeNum) {
  var out = [];
  var blocks = String(html || '').split(/<li class="b_algo"[^>]*>/i);
  for (var i = 1; i < blocks.length && out.length < 5; i++) {
    var b = blocks[i];
    var linkMatch = b.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    var snipMatch = b.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
                    b.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    var href = linkMatch ? linkMatch[1] : '';
    var title = stripHtmlTags(linkMatch ? linkMatch[2] : '');
    var snippet = stripHtmlTags(snipMatch ? snipMatch[1] : '');
    var combined = title + ' — ' + snippet;
    var prices = extractEgpNumbers(combined, excludeSizeNum);
    var item = {
      domain: extractDomain(href) || 'bing',
      tier: classifyStoreDomain(href + ' ' + title),
      title: title.slice(0, 140),
      snippet: snippet.slice(0, 280),
      prices: prices
    };
    if ((title || snippet) && !isNoiseSnippet(item, query)) {
      out.push(item);
    }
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
    return {
      name: String(p.product_name_ar || p.product_name || '').trim() || null,
      brand: String(p.brands || '').split(',')[0].trim() || null,
      quantity: String(p.quantity || '').trim() || null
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
