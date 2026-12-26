'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT } = require('./helpers.js');

globalThis.PinYan = { lib: {
  filenames: require(path.join(ROOT, 'lib/filenames.js')),
  images: require(path.join(ROOT, 'lib/images.js')),
  csv: require(path.join(ROOT, 'lib/csv.js')),
  dedupe: require(path.join(ROOT, 'lib/dedupe.js')),
} };
globalThis.JSZip = require(path.join(ROOT, 'vendor/jszip.min.js'));
require(path.join(ROOT, 'sidepanel/downloader.js'));
const zipper = require(path.join(ROOT, 'sidepanel/zipper.js'));

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d0a0d20000000049454e44ae426082',
  'hex',
);

const realFetch = globalThis.fetch;
const realChrome = globalThis.chrome;
const realCreate = URL.createObjectURL;
const realRevoke = URL.revokeObjectURL;

function setup() {
  const saved = [];
  const revoked = [];
  const blobs = new Map();
  let n = 0;
  globalThis.fetch = async (url) => {
    // Same PNG plus a unique trailing byte per URL, so each file has its own SHA-256.
    const extra = Buffer.from([Number(url.match(/(\d+)\.png$/)[1]) & 255]);
    return new Response(Buffer.concat([PNG, extra]), { status: 200, headers: { 'content-type': 'image/png' } });
  };
  globalThis.chrome = {
    downloads: {
      download: async ({ url, filename }) => {
        saved.push(filename);
        return ++n;
      },
      onChanged: { addListener() {}, removeListener() {} },
      search: async () => [{ state: 'complete' }],
    },
  };
  URL.createObjectURL = (blob) => {
    const u = 'blob:test/' + Math.random().toString(36).slice(2);
    blobs.set(u, blob);
    return u;
  };
  URL.revokeObjectURL = (u) => revoked.push(u);
  return { saved, revoked, blobs };
}

function restore() {
  globalThis.fetch = realFetch;
  globalThis.chrome = realChrome;
  URL.createObjectURL = realCreate;
  URL.revokeObjectURL = realRevoke;
}

function makeItems(count, site = 'pinterest') {
  return Array.from({ length: count }, (_, i) => ({
    id: 'id' + (i + 1),
    site,
    originalUrl: `https://example.com/${i + 1}.png`,
    fallbackUrls: [],
    thumbUrl: `https://example.com/${i + 1}.png`,
    width: null,
    height: null,
    title: 'title ' + (i + 1),
    sourcePage: 'https://example.com/page',
    query: 'sunset',
    status: 'found',
    error: null,
  }));
}

test('ZIP job: saves one part with images, manifest.csv, and the stable file names', async () => {
  const env = setup();
  try {
    const items = makeItems(3);
    const statuses = {};
    const result = await zipper.runZipJob({
      items,
      site: 'pinterest',
      query: 'sunset',
      signal: new AbortController().signal,
      indexOf: (item) => Number(item.id.slice(2)),
      candidatesFor: (item) => [item.originalUrl],
      onStatus: (item, patch) => { statuses[item.id] = patch.status; },
      onProgress: () => {},
      now: () => new Date(2026, 11, 26, 9, 5),
      makeZip: () => new JSZip(),
    });
    assert.equal(result.saved, 1);
    assert.deepEqual(env.saved, ['pinyan_pinterest_sunset_20261226-0905_part1.zip']);
    assert.equal(result.stats.done, 3);
    assert.deepEqual(Object.values(statuses), ['done', 'done', 'done']);

    const blob = [...env.blobs.values()].find((v) => v instanceof Blob);
    const bytes = Buffer.from(await blob.arrayBuffer());
    // Every central-directory entry must use method 0 (STORE).
    let methods = [];
    for (let i = 0; i < bytes.length - 12; i++) {
      if (bytes.readUInt32LE(i) === 0x02014b50) methods.push(bytes.readUInt16LE(i + 10));
    }
    assert.equal(methods.length, 4);
    assert.ok(methods.every((m) => m === 0), 'STORE for all entries');
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files).sort();
    assert.deepEqual(names, [
      'manifest.csv',
      'pinterest_sunset_0001.png',
      'pinterest_sunset_0002.png',
      'pinterest_sunset_0003.png',
    ]);
    const manifest = await zip.file('manifest.csv').async('string');
    assert.equal(manifest.charCodeAt(0), 0xfeff, 'manifest starts with a UTF-8 BOM');
    assert.match(manifest, /^\uFEFF?file,original url,used url/);
    assert.equal(env.revoked.length, 1, 'object URL revoked after the save completed');
  } finally {
    restore();
  }
});

test('ZIP job: identical bytes are skipped as duplicates by SHA-256', async () => {
  const env = setup();
  try {
    const items = makeItems(2);
    // Both URLs serve the same bytes -> the second is a duplicate.
    globalThis.fetch = async () => new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    const result = await zipper.runZipJob({
      items,
      site: 'yandex',
      query: 'q',
      signal: new AbortController().signal,
      indexOf: (item) => Number(item.id.slice(2)),
      candidatesFor: (item) => [item.originalUrl],
      onStatus: () => {},
      onProgress: () => {},
      makeZip: () => new JSZip(),
    });
    assert.equal(result.stats.done, 1);
    assert.equal(result.stats.skipped, 1);
    assert.equal(env.saved.length, 1);
  } finally {
    restore();
  }
});

test('ZIP job: cancel before any part is saved returns items to "found" and saves nothing', async () => {
  const env = setup();
  try {
    const items = makeItems(3);
    const ctl = new AbortController();
    const seen = {};
    const result = await zipper.runZipJob({
      items,
      site: 'pinterest',
      query: 'q',
      signal: ctl.signal,
      indexOf: (item) => Number(item.id.slice(2)),
      candidatesFor: (item) => [item.originalUrl],
      onStatus: (item, patch) => {
        seen[item.id] = patch.status;
        if (patch.status === 'done') ctl.abort();
      },
      onProgress: () => {},
      makeZip: () => new JSZip(),
    });
    assert.equal(result.cancelled, true);
    assert.equal(result.saved, 0);
    assert.equal(env.saved.length, 0);
    assert.equal(seen.id1, 'found', 'the discarded item goes back to found');
  } finally {
    restore();
  }
});
