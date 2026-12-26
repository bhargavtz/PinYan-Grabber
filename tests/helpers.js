/*
 * Loads the browser-side content modules into Node so adapter logic can be
 * tested. Only Node built-ins are used.
 */
'use strict';
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function loadContentModules() {
  globalThis.PinYan = globalThis.PinYan || {};
  require(path.join(ROOT, 'content/namespace.js'));
  require(path.join(ROOT, 'content/config.js'));
  globalThis.PinYan.lib = {
    urls: require(path.join(ROOT, 'lib/urls.js')),
    filenames: require(path.join(ROOT, 'lib/filenames.js')),
  };
  return {
    config: globalThis.PinYan.config,
    pinterest: require(path.join(ROOT, 'content/adapters/pinterest.js')),
    yandex: require(path.join(ROOT, 'content/adapters/yandex.js')),
  };
}

/**
 * Minimal extractor for the fixture markup: each <a ...> that contains an <img>
 * becomes one record. Test-only; the real adapters read the live DOM.
 */
function recordsFromFixture(html) {
  const records = [];
  const linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = linkRe.exec(html))) {
    const attrs = m[1];
    const inner = m[2];
    const imgMatch = inner.match(/<img\b([^>]*)>/);
    if (!imgMatch) continue;
    const href = attr(attrs, 'href') || '';
    const img = imgMatch[1];
    records.push({
      href: decodeEntities(href),
      src: decodeEntities(attr(img, 'src') || ''),
      srcset: decodeEntities(attr(img, 'srcset') || ''),
      alt: decodeEntities(attr(img, 'alt') || ''),
      rw: 0,
      rh: 0,
      hasVideo: /<video\b|data-test-id="video-pin"/.test(m[0]),
      skip: false,
    });
  }
  return records;
}

function attr(text, name) {
  const re = new RegExp('\\b' + name + '="([^"]*)"');
  const m = text.match(re);
  return m ? m[1] : null;
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

module.exports = { loadContentModules, recordsFromFixture, ROOT };
