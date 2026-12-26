/*
 * File and archive names, image type sniffing. Pure logic.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PinYan = root.PinYan || {};
    root.PinYan.lib = root.PinYan.lib || {};
    root.PinYan.lib.filenames = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

  /**
   * Keeps letters of any language (\p{L}), combining marks (\p{M}, needed for
   * Gujarati and other scripts with vowel signs), digits, '-' and '_'.
   * Everything else (emoji, punctuation, spaces, path characters) becomes '_'.
   */
  function sanitizeName(input, options) {
    const opts = options || {};
    const maxLen = opts.maxLen || 80;
    const fallback = opts.fallback || 'untitled';
    let s = String(input === null || input === undefined ? '' : input).normalize('NFC');
    s = s.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_');
    s = s.replace(/_+/g, '_').replace(/^[_-]+|[_-]+$/g, '');
    const chars = Array.from(s);
    if (chars.length > maxLen) {
      s = chars.slice(0, maxLen).join('').replace(/[_-]+$/g, '');
    }
    if (!s) s = fallback;
    if (WINDOWS_RESERVED.test(s)) s = '_' + s;
    return s;
  }

  function pad(n, width) {
    return String(n).padStart(width, '0');
  }

  /** {site}_{query}_{0001}.{ext} */
  function buildImageName(site, query, index, ext) {
    const safeSite = sanitizeName(site, { fallback: 'site' });
    const safeQuery = sanitizeName(query, { fallback: 'untitled' });
    return safeSite + '_' + safeQuery + '_' + pad(index, 4) + '.' + ext;
  }

  /** pinyan_{site}_{query}_{YYYYMMDD-HHmm}_part{n}.zip (local time). */
  function buildZipName(site, query, date, part) {
    const d = date instanceof Date ? date : new Date(date);
    const stamp =
      d.getFullYear() +
      pad(d.getMonth() + 1, 2) +
      pad(d.getDate(), 2) +
      '-' +
      pad(d.getHours(), 2) +
      pad(d.getMinutes(), 2);
    return (
      'pinyan_' +
      sanitizeName(site, { fallback: 'site' }) +
      '_' +
      sanitizeName(query, { fallback: 'untitled' }) +
      '_' +
      stamp +
      '_part' +
      (part || 1) +
      '.zip'
    );
  }

  /** Maps a Content-Type header value to an image type we accept. SVG is refused. */
  function isAcceptedImageContentType(header) {
    const type = String(header || '').split(';')[0].trim().toLowerCase();
    return type.startsWith('image/') && type !== 'image/svg+xml';
  }

  /**
   * Detects JPEG, PNG, GIF or WebP from magic bytes.
   * Returns { ext, mime } or null (HTML pages, SVG, anything else).
   */
  function detectImageType(bytes) {
    if (!bytes || bytes.length < 12) return null;
    const b = bytes;
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
        b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
      return { ext: 'png', mime: 'image/png' };
    }
    const head = String.fromCharCode(b[0], b[1], b[2], b[3], b[4], b[5]);
    if (head === 'GIF87a' || head === 'GIF89a') return { ext: 'gif', mime: 'image/gif' };
    const riff = String.fromCharCode(b[0], b[1], b[2], b[3]);
    const webp = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (riff === 'RIFF' && webp === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
    return null;
  }

  return {
    sanitizeName,
    buildImageName,
    buildZipName,
    isAcceptedImageContentType,
    detectImageType,
  };
});
