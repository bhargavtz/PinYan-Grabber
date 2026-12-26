/*
 * Dedupe and archive chunk planning. Pure logic.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PinYan = root.PinYan || {};
    root.PinYan.lib = root.PinYan.lib || {};
    root.PinYan.lib.dedupe = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_PART_COUNT = 200;
  const MAX_PART_BYTES = 300 * 1024 * 1024;

  /** Keeps the first item for each key. Items whose key is null/undefined are dropped. */
  function dedupeBy(items, keyFn) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
      const key = keyFn(item);
      if (key === null || key === undefined || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }

  /**
   * Whether a file of `size` bytes can join a part that already holds
   * `count` files and `bytes` bytes. An empty part always accepts one file.
   */
  function canJoinPart(part, size, limits) {
    const maxCount = (limits && limits.maxCount) || MAX_PART_COUNT;
    const maxBytes = (limits && limits.maxBytes) || MAX_PART_BYTES;
    const count = part ? part.count : 0;
    const bytes = part ? part.bytes : 0;
    if (count === 0) return true;
    if (count + 1 > maxCount) return false;
    if (bytes + size > maxBytes) return false;
    return true;
  }

  /**
   * Splits a list of file sizes into parts. Returns an array of arrays of indexes.
   * A file larger than maxBytes gets a part of its own.
   */
  function planChunks(sizes, limits) {
    const parts = [];
    let current = null;
    sizes.forEach((size, index) => {
      if (!current || !canJoinPart(current, size, limits)) {
        current = { count: 0, bytes: 0, indexes: [] };
        parts.push(current.indexes);
      }
      current.count += 1;
      current.bytes += size;
      current.indexes.push(index);
    });
    return parts;
  }

  return { dedupeBy, canJoinPart, planChunks, MAX_PART_COUNT, MAX_PART_BYTES };
});
