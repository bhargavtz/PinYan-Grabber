/*
 * Pinterest adapter: search, board and pin pages.
 * DOM reading is kept separate from pure record -> item mapping so the
 * mapping can be tested in Node.
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  const NS = root.PinYan;
  const cfg = NS.config.pinterest;
  const urls = NS.lib.urls;
  const filenames = NS.lib.filenames;

  const RESERVED_PATHS = new Set(['search', 'pin', 'ideas', 'settings', 'today', 'business', 'login', 'explore']);

  function matchesHost(hostname) {
    const h = String(hostname || '').toLowerCase();
    return cfg.hostSuffixes.some((s) => h === s || h.endsWith('.' + s));
  }

  /** Query: search keyword, board name, pin title, or a fallback. */
  function getQuery(location, title) {
    const path = location.pathname.split('/').filter(Boolean);
    if (path[0] === 'search') {
      const q = new URL(location.href).searchParams.get('q');
      if (q) return q;
    }
    if (path.length === 2 && !RESERVED_PATHS.has(path[0])) {
      return decodeURIComponent(path[1]).replace(/-/g, ' ');
    }
    if (path[0] === 'pin' && title) return title.replace(/\s*\|\s*Pinterest.*$/i, '').trim();
    return 'pinterest';
  }

  /** Page kind for the debug report: never includes usernames or queries. */
  function pageKind(location) {
    const first = location.pathname.split('/').filter(Boolean)[0] || '';
    if (first === 'search') return 'search';
    if (first === 'pin') return 'pin';
    return 'board-or-other';
  }

  /** Largest candidate from srcset, if any; otherwise the src. */
  function pickThumb(record) {
    const candidates = [];
    for (const part of String(record.srcset || '').split(',')) {
      const bits = part.trim().split(/\s+/);
      if (bits[0]) candidates.push({ url: bits[0], w: parseInt(bits[1], 10) || 0 });
    }
    candidates.sort((a, b) => b.w - a.w);
    if (candidates.length && urls.parseHttpUrl(candidates[0].url)) return candidates[0].url;
    return record.src || '';
  }

  /**
   * Maps raw card records to data-model items.
   * record: { href, src, srcset, alt, rw, rh, hasVideo, skip }
   * Returns { items, skipped: { video, avatar, small, offsite, invalid } }.
   */
  function buildItems(records, ctx) {
    const items = [];
    const skipped = { video: 0, avatar: 0, small: 0, offsite: 0, invalid: 0 };
    const seenStems = new Set();
    for (const r of records) {
      if (r.hasVideo) { skipped.video++; continue; }
      if (r.skip) { skipped.avatar++; continue; }
      const thumb = pickThumb(r);
      const parsed = urls.parseHttpUrl(thumb);
      if (!parsed) { skipped.invalid++; continue; }
      if (parsed.hostname !== cfg.cdnHost) { skipped.offsite++; continue; }
      const sizeMatch = parsed.pathname.match(/^\/(\d+)x/);
      if (sizeMatch && Number(sizeMatch[1]) < cfg.minPathPx) { skipped.small++; continue; }
      if ((r.rw && r.rw < cfg.minRenderedPx) || (r.rh && r.rh < cfg.minRenderedPx)) { skipped.small++; continue; }
      const chain = urls.pinimgCandidates(thumb);
      if (!chain.length) { skipped.invalid++; continue; }
      const stem = urls.pinimgStem(thumb);
      if (stem && seenStems.has(stem)) continue; // same picture on several cards
      if (stem) seenStems.add(stem);

      const pinMatch = String(r.href || '').match(/\/pin\/(\d+)/);
      const sourcePage = r.href ? urls.canonicalUrl(r.href, ctx.pageUrl) : null;
      items.push({
        id: pinMatch ? 'pin' + pinMatch[1] : urls.hashId(chain[0]),
        site: 'pinterest',
        originalUrl: chain[0],
        fallbackUrls: chain.slice(1),
        thumbUrl: thumb,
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

  /** Reads card records from the live DOM. Only this function touches the DOM. */
  function collectRecords(doc) {
    const out = [];
    for (const a of doc.querySelectorAll(cfg.cardLink)) {
      const img = a.querySelector(cfg.cardImage);
      if (!img) continue;
      const rect = img.getBoundingClientRect ? img.getBoundingClientRect() : null;
      out.push({
        href: a.getAttribute('href') || '',
        src: img.currentSrc || img.src || '',
        srcset: img.getAttribute('srcset') || '',
        alt: img.alt || a.getAttribute('aria-label') || '',
        rw: rect ? rect.width : 0,
        rh: rect ? rect.height : 0,
        // Only look inside the link itself: its parents hold other cards too.
        hasVideo: !!a.querySelector(cfg.videoMarkers),
        skip: !!a.closest(cfg.skipMarkers),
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
      cardLink: doc.querySelectorAll(cfg.cardLink).length,
      cardImage: doc.querySelectorAll(cfg.cardLink + ' ' + cfg.cardImage).length,
      allImages: doc.images ? doc.images.length : 0,
      cdnImages: Array.from(doc.images || []).filter((i) => /pinimg\.com/.test(i.src)).length,
    };
  }

  NS.adapters.pinterest = {
    site: 'pinterest',
    matchesHost,
    getQuery,
    pageKind,
    buildItems,
    collectRecords,
    detectBlocked,
    selectorHits,
    _pickThumb: pickThumb,
  };
  if (typeof module === 'object' && module.exports) module.exports = NS.adapters.pinterest;
})();
