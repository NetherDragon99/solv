/**
 * solv — Free Live Egyptian Retail Price Search Relay (Google Apps Script)
 * -----------------------------------------------------------------------
 * Deployment steps:
 * 1. Open https://script.google.com -> New project -> paste this entire file.
 * 2. Click "Deploy" -> "New deployment" -> Type: "Web app".
 * 3. Execute as: "Me" | Who has access: "Anyone".
 * 4. Copy the Web App URL (https://script.google.com/macros/s/.../exec).
 * 5. Save it in Firebase Realtime Database at: app_config/price_search_url
 */

var CACHE_TTL_SECONDS = 1800; // 30 minutes per item query

function doGet(e) {
  var q = (e && e.parameter && e.parameter.q) ? String(e.parameter.q).trim() : '';
  var barcode = (e && e.parameter && e.parameter.barcode) ? String(e.parameter.barcode).trim() : '';
  var categoryHint = (e && e.parameter && e.parameter.categoryHint) ? String(e.parameter.categoryHint).trim() : '';
  if (!q && !barcode) {
    return jsonResponse({
      ok: true,
      service: 'solv-live-price-relay',
      version: '1.0.0',
      usage: 'POST JSON (Content-Type: text/plain) with { items: [{ query, barcode, categoryHint }] } or GET ?q=...'
    });
  }
  var res = searchSingleItemPrices({ query: q || barcode, barcode: barcode, categoryHint: categoryHint });
  return jsonResponse({ ok: true, results: [res] });
}

function doPost(e) {
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    var payload = JSON.parse(rawBody);
    var items = Array.isArray(payload.items) ? payload.items.slice(0, 6) : [];
    if (items.length === 0) {
      return jsonResponse({ ok: true, results: [] });
    }

    var results = items.map(function (item) {
      return searchSingleItemPrices({
        query: String(item.query || item.name || item.barcode || '').trim(),
        barcode: item.barcode ? String(item.barcode).trim() : '',
        categoryHint: item.categoryHint ? String(item.categoryHint).trim() : '',
        itemKind: item.itemKind ? String(item.itemKind).trim() : ''
      });
    });

    return jsonResponse({ ok: true, results: results });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err), results: [] });
  }
}

function searchSingleItemPrices(item) {
  var query = item.query || '';
  var barcode = item.barcode || '';
  var categoryHint = (item.categoryHint || '').toLowerCase();
  var cacheKey = 'p_' + Utilities.base64EncodeWebSafe((barcode || '') + '|' + query.toLowerCase()).slice(0, 180);
  var cache = CacheService.getScriptCache();
  try {
    var cached = cache.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (e) {}

  var isHealth = categoryHint.indexOf('health') !== -1 || categoryHint.indexOf('medical') !== -1;
  var searchTerms = isHealth
    ? 'سعر ' + query + ' في مصر صيدلية دوا'
    : 'سعر ' + query + ' في مصر كارفور OR كازيون OR بيم OR هايبروان';

  var ddgUrl = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(searchTerms);
  var bingUrl = 'https://www.bing.com/search?q=' + encodeURIComponent('سعر ' + query + ' مصر EGP') + '&cc=eg&setlang=ar';

  var requests = [
    {
      url: ddgUrl,
      method: 'get',
      muteHttpExceptions: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'ar-EG,ar;q=0.9,en;q=0.8'
      }
    },
    {
      url: bingUrl,
      method: 'get',
      muteHttpExceptions: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'ar-EG,ar;q=0.9,en;q=0.8'
      }
    }
  ];

  var hasBarcode = /^\d{8,14}$/.test(barcode);
  if (hasBarcode) {
    requests.push({
      url: 'https://prices.openfoodfacts.org/api/v1/prices?product_code=' + encodeURIComponent(barcode) + '&currency=EGP&page_size=5',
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

  if (responses[0] && responses[0].getResponseCode() === 200) {
    snippets = snippets.concat(parseDuckDuckGoHtml(responses[0].getContentText()));
  }
  if (responses[1] && responses[1].getResponseCode() === 200) {
    snippets = snippets.concat(parseBingHtml(responses[1].getContentText()));
  }
  if (hasBarcode && responses[2] && responses[2].getResponseCode() === 200) {
    snippets = snippets.concat(parseOpenPricesJson(responses[2].getContentText(), barcode));
  }

  // Deduplicate by title+domain and keep highest-signal retail tiers first
  var seen = {};
  var deduped = [];
  for (var i = 0; i < snippets.length; i++) {
    var s = snippets[i];
    var k = (s.domain + '|' + s.title).toLowerCase().slice(0, 120);
    if (seen[k]) continue;
    seen[k] = true;
    deduped.push(s);
  }

  deduped.sort(function (a, b) {
    return tierWeight(a.tier) - tierWeight(b.tier);
  });

  var out = {
    query: query,
    barcode: barcode || null,
    snippets: deduped.slice(0, 10)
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
  if (tier === 'general') return 4;
  return 5; // marketplace / delivery apps sorted last so official prices lead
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
    u.indexOf('freshfood') !== -1
  ) {
    return 'official_hypermarket';
  }
  if (
    u.indexOf('btech') !== -1 ||
    u.indexOf('2b.com.eg') !== -1 ||
    u.indexOf('mazaya') !== -1 ||
    u.indexOf('faces') !== -1 ||
    u.indexOf('tradeline') !== -1 ||
    u.indexOf('dubizzle') === -1 && u.indexOf('samsung.com/eg') !== -1
  ) {
    return 'authorized_retail';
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

function extractEgpNumbers(text) {
  var found = [];
  var s = String(text || '');
  // Match patterns like: 15.50 EGP, EGP 1,250, 45 ج.م, 45 جنيه, LE 120
  var patterns = [
    /(?:egp|le|l\.e\.?)\s*[:\-]?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/gi,
    /(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:egp|le|l\.e\.?|ج\.?م\.?|جنيه(?:\s+مصري)?)/gi
  ];
  for (var p = 0; p < patterns.length; p++) {
    var re = patterns[p];
    var m;
    while ((m = re.exec(s)) !== null) {
      var val = parseFloat(String(m[1]).replace(/,/g, ''));
      if (isFinite(val) && val >= 0.5 && val <= 500000) {
        // Ignore obvious year digits if immediately formatted like 2024..2027 without decimals unless explicit
        found.push(Math.round(val * 100) / 100);
      }
      if (found.length >= 6) break;
    }
  }
  return found;
}

function parseDuckDuckGoHtml(html) {
  var out = [];
  var blocks = String(html || '').split(/class="result__body"/i);
  for (var i = 1; i < blocks.length && out.length < 6; i++) {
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
    var prices = extractEgpNumbers(combined);
    if (title || snippet) {
      out.push({
        domain: extractDomain(href) || 'duckduckgo',
        tier: classifyStoreDomain(href + ' ' + title),
        title: title.slice(0, 140),
        snippet: snippet.slice(0, 260),
        prices: prices
      });
    }
  }
  return out;
}

function parseBingHtml(html) {
  var out = [];
  var blocks = String(html || '').split(/<li class="b_algo"[^>]*>/i);
  for (var i = 1; i < blocks.length && out.length < 6; i++) {
    var b = blocks[i];
    var linkMatch = b.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    var snipMatch = b.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
                    b.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    var href = linkMatch ? linkMatch[1] : '';
    var title = stripHtmlTags(linkMatch ? linkMatch[2] : '');
    var snippet = stripHtmlTags(snipMatch ? snipMatch[1] : '');
    var combined = title + ' — ' + snippet;
    var prices = extractEgpNumbers(combined);
    if (title || snippet) {
      out.push({
        domain: extractDomain(href) || 'bing',
        tier: classifyStoreDomain(href + ' ' + title),
        title: title.slice(0, 140),
        snippet: snippet.slice(0, 260),
        prices: prices
      });
    }
  }
  return out;
}

function parseOpenPricesJson(text, barcode) {
  try {
    var data = JSON.parse(text);
    var items = Array.isArray(data.items) ? data.items : [];
    var out = [];
    for (var i = 0; i < items.length && i < 3; i++) {
      var it = items[i];
      if (typeof it.price === 'number' && it.price > 0) {
        out.push({
          domain: 'prices.openfoodfacts.org',
          tier: 'open_prices',
          title: 'OpenPrices (' + barcode + ') — ' + (it.location_osm_name || (it.location && it.location.osm_name) || 'Egypt Store'),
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

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
