/*
 * Yandex Images adapter (results page).
 * Original URL order: img_url parameter of the result link, then the thumbnail.
 * Embedded page JSON and the preview "open original" link were not verified on
 * the live page, so they are not used (see README).
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  const NS = root.PinYan;
  const cfg = NS.config.yandex;
  const urls = NS.lib.urls;

  function matchesHost(hostname) {
    const h = String(hostname || '').toLowerCase();
    return cfg.hostSuffixes.some((s) => h === s || h.endsWith('.' + s));
  }

  function getQuery(location) {
    const q = new URL(location.href).searchParams.get(cfg.queryParam);
    return q && q.trim() ? q.trim() : 'yandex';
  }

  function pageKind(location) {
    return location.pathname.indexOf('/images') === 0 ? 'images-results' : 'other';
  }

  /**
   * record: { href, src, alt }. Returns { items, skipped }.
   * Items with no original keep the thumbnail as their only URL.
   */
  function buildItems(records, ctx) {
    const items = [];
    const skipped = { invalid: 0, noOriginal: 0, duplicate: 0 };
    const seen = new Set();
    for (const r of records) {
      const thumb = urls.parseHttpUrl(r.src, ctx.pageUrl) ? urls.canonicalUrl(r.src, ctx.pageUrl) : null;
      const original = urls.parseImgUrlParam(r.href, ctx.pageUrl);
      if (!thumb && !original) { skipped.invalid++; continue; }
      if (!original) skipped.noOriginal++;
      const chain = [original, thumb].filter((v, i, a) => v && a.indexOf(v) === i);
      const key = chain[0];
      if (seen.has(key)) { skipped.duplicate++; continue; }
      seen.add(key);
      let sourcePage = null;
      const srcUrl = urls.parseHttpUrl(chain[0]);
      if (srcUrl) sourcePage = srcUrl.origin + '/';
      items.push({
        id: urls.hashId(key),
        site: 'yandex',
        originalUrl: chain[0],
        fallbackUrls: chain.slice(1),
        thumbUrl: thumb || chain[0],
        width: null,
        height: null,
        title: String(r.alt || '').slice(0, 300),
        sourcePage: sourcePage,
        query: ctx.query,
        status: 'found',
        error: null,
      });
    }
    return { items, skipped };
  }

  function collectRecords(doc) {
    const out = [];
    for (const a of doc.querySelectorAll(cfg.resultLink)) {
      const img = a.querySelector(cfg.resultImage);
      out.push({
        href: a.getAttribute('href') || '',
        src: img ? img.currentSrc || img.src || '' : '',
        alt: (img && img.alt) || a.getAttribute('title') || '',
      });
    }
    return out;
  }

  function detectBlocked(doc) {
    for (const sel of cfg.blockedSelectors) {
      if (doc.querySelector(sel)) return 'captcha';
    }
    const text = (doc.body && doc.body.innerText ? doc.body.innerText : '').slice(0, 8000).toLowerCase();
    for (const t of cfg.blockedText) {
      if (text.includes(t)) return 'captcha';
    }
    return null;
  }

  function selectorHits(doc) {
    return {
      resultLink: doc.querySelectorAll(cfg.resultLink).length,
      resultImage: doc.querySelectorAll(cfg.resultLink + ' ' + cfg.resultImage).length,
      allImages: doc.images ? doc.images.length : 0,
    };
  }

  NS.adapters.yandex = {
    site: 'yandex',
    matchesHost,
    getQuery,
    pageKind,
    buildItems,
    collectRecords,
    detectBlocked,
    selectorHits,
  };
  if (typeof module === 'object' && module.exports) module.exports = NS.adapters.yandex;
})();
