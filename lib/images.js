/*
 * Reads pixel dimensions from image headers (PNG, GIF, JPEG, WebP).
 * Used to re-check size after download. Returns { width, height } or null.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PinYan = root.PinYan || {};
    root.PinYan.lib = root.PinYan.lib || {};
    root.PinYan.lib.images = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SOF_MARKERS = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);

  function u16be(b, i) {
    return (b[i] << 8) | b[i + 1];
  }

  function u16le(b, i) {
    return b[i] | (b[i + 1] << 8);
  }

  function u24le(b, i) {
    return b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  }

  function u32be(b, i) {
    return ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
  }

  function readPng(b) {
    if (b.length < 24) return null;
    return { width: u32be(b, 16), height: u32be(b, 20) };
  }

  function readGif(b) {
    if (b.length < 10) return null;
    return { width: u16le(b, 6), height: u16le(b, 8) };
  }

  function readJpeg(b) {
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i += 1; // fill byte
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = u16be(b, i + 2);
      if (SOF_MARKERS.has(marker)) {
        if (i + 9 > b.length) return null;
        return { width: u16be(b, i + 7), height: u16be(b, i + 5) };
      }
      if (len < 2) return null;
      i += 2 + len;
    }
    return null;
  }

  function readWebp(b) {
    if (b.length < 30) return null;
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8 ') {
      return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    }
    if (chunk === 'VP8L') {
      const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') {
      return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
    }
    return null;
  }

  /** bytes: Uint8Array of the whole image. */
  function readImageDims(bytes) {
    if (!bytes || bytes.length < 10) return null;
    const b = bytes;
    let dims = null;
    if (b[0] === 0x89 && b[1] === 0x50) dims = readPng(b);
    else if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) dims = readGif(b);
    else if (b[0] === 0xff && b[1] === 0xd8) dims = readJpeg(b);
    else if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) dims = readWebp(b);
    if (!dims || !(dims.width > 0) || !(dims.height > 0)) return null;
    return dims;
  }

  return { readImageDims };
});
