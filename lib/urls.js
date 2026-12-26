/*
 * URL helpers: validation, Pinterest upgrade chains, Yandex img_url parsing,
 * stable ids. Pure logic: no DOM, no chrome.* calls. Works in the browser
 * (exposes PinYan.lib.urls) and in Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PinYan = root.PinYan || {};
    root.PinYan.lib = root.PinYan.lib || {};
    root.PinYan.lib.urls = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PRIVATE_NAME = /(^localhost$)|(\.localhost$)|(\.local$)|(\.internal$)|(\.lan$)/i;
  const IMAGE_EXT = /\.(jpe?g|png|gif|webp)$/i;
  const EXT_VARIANTS = ['jpg', 'png', 'webp', 'gif'];

  /** True when the host is loopback, link-local, private or otherwise internal. */
  function isPrivateHost(hostname) {
    const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!h) return true;
    if (PRIVATE_NAME.test(h)) return true;
    if (h.includes(':')) {
      // IPv6 literal
      return h === '::1' || h === '::' || /^f[cd]/.test(h) || h.startsWith('fe80');
    }
    const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      );
    }
    return false;
  }

  /** Parses an http(s) URL that is not private/local. Returns a URL or null. */
  function parseHttpUrl(value, base) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 4096) return null;
    let u;
    try {
      u = base ? new URL(value, base) : new URL(value);
    } catch (e) {
      return null;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (isPrivateHost(u.hostname)) return null;
    return u;
  }

  function isHttpUrl(value, base) {
    return parseHttpUrl(value, base) !== null;
  }

  /** Canonical form used for dedupe: no fragment, lowercase host (URL does this). */
  function canonicalUrl(value, base) {
    const u = parseHttpUrl(value, base);
    if (!u) return null;
    u.hash = '';
    return u.href;
  }

  /** FNV-1a 32-bit hash, hex. Stable across runs; used for ids without a pin id. */
  function hashId(text) {
    let h = 0x811c9dc5;
    const s = String(text);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return 'u' + (h >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * Pinterest CDN upgrade chain for a thumbnail URL on i.pinimg.com.
   * Order: /originals/ (with other extensions), /736x/, /564x/, then the thumbnail.
   * Non-pinimg URLs return just the input (if valid).
   */
  function pinimgCandidates(thumbUrl) {
    const u = parseHttpUrl(thumbUrl);
    if (!u) return [];
    if (u.hostname !== 'i.pinimg.com') return [u.href];
    const m = u.pathname.match(/^\/(?:(\d+)x(?:\d+)?|originals)\/(.+)$/);
    if (!m) return [u.href];
    const rest = m[2];
    const extMatch = rest.match(IMAGE_EXT);
    if (!extMatch) return [u.href];
    const ext = extMatch[1].toLowerCase();
    const stem = rest.slice(0, rest.length - extMatch[0].length);
    const base = 'https://i.pinimg.com/';
    const exts = [ext].concat(EXT_VARIANTS.filter((e) => e !== ext && e !== (ext === 'jpeg' ? 'jpg' : ext)));
    const out = [];
    for (const e of exts) out.push(base + 'originals/' + stem + '.' + e);
    out.push(base + '736x/' + stem + '.' + ext);
    out.push(base + '564x/' + stem + '.' + ext);
    out.push(u.href);
    return Array.from(new Set(out));
  }

  /** Stable key for a pinimg image regardless of size segment (for dedupe). */
  function pinimgStem(url) {
    const u = parseHttpUrl(url);
    if (!u || u.hostname !== 'i.pinimg.com') return null;
    const m = u.pathname.match(/^\/(?:\d+x(?:\d+)?|originals)\/(.+)$/);
    if (!m) return null;
    return m[1].replace(IMAGE_EXT, '').toLowerCase();
  }

  /**
   * Yandex result link -> original image URL from its img_url parameter.
   * Decodes the raw value exactly once (no '+' to space conversion).
   * If the single decode is not an http(s) URL, one more decode is tried
   * (handles double-encoded links). Returns a canonical URL string or null.
   */
  function parseImgUrlParam(href, base) {
    if (typeof href !== 'string') return null;
    const m = href.match(/[?&]img_url=([^&#]*)/);
    if (!m) return null;
    let value;
    try {
      value = decodeURIComponent(m[1]);
    } catch (e) {
      return null;
    }
    if (!isHttpUrl(value)) {
      try {
        const again = decodeURIComponent(value);
        if (isHttpUrl(again)) value = again;
      } catch (e) {
        return null;
      }
    }
    return canonicalUrl(value, base);
  }

  return {
    isPrivateHost,
    parseHttpUrl,
    isHttpUrl,
    canonicalUrl,
    hashId,
    pinimgCandidates,
    pinimgStem,
    parseImgUrlParam,
  };
});
