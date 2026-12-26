'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT } = require('./helpers.js');

// Browser-side modules, loaded into Node with a stubbed fetch.
globalThis.PinYan = { lib: {
  filenames: require(path.join(ROOT, 'lib/filenames.js')),
  images: require(path.join(ROOT, 'lib/images.js')),
} };
const downloader = require(path.join(ROOT, 'sidepanel/downloader.js'));

const PNG_1x1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d0a0d20000000049454e44ae426082',
  'hex',
);

const realFetch = globalThis.fetch;
function stubFetch(table) {
  globalThis.fetch = async (url) => {
    const hit = table[url];
    if (!hit) return new Response('nope', { status: 404, headers: { 'content-type': 'text/html' } });
    return hit();
  };
}
test.after(() => { globalThis.fetch = realFetch; });

test('404 on the original moves to the next candidate without retrying', async () => {
  let originalCalls = 0;
  stubFetch({
    'https://i.pinimg.com/originals/a.jpg': () => { originalCalls++; return new Response('', { status: 404 }); },
    'https://i.pinimg.com/736x/a.jpg': () => new Response(PNG_1x1, { status: 200, headers: { 'content-type': 'image/png' } }),
  });
  const results = await downloader.fetchBatch(
    [{ id: 'pin1' }],
    {
      signal: new AbortController().signal,
      candidatesFor: () => ['https://i.pinimg.com/originals/a.jpg', 'https://i.pinimg.com/736x/a.jpg'],
    },
  );
  assert.equal(originalCalls, 1, 'no retry on 404');
  assert.equal(results[0].status, 'done');
  assert.equal(results[0].usedUrl, 'https://i.pinimg.com/736x/a.jpg');
  assert.equal(results[0].ext, 'png');
  assert.equal(results[0].width, 1);
  assert.equal(results[0].height, 1);
  assert.equal(results[0].sha256.length, 64);
});

test('an HTML page served as an image is refused (content-type and magic bytes)', async () => {
  stubFetch({
    'https://example.com/page.jpg': () => new Response('<!doctype html><html>error</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    'https://example.com/fake.jpg': () => new Response('<!doctype html><html>error</html>', { status: 200, headers: { 'content-type': 'image/jpeg' } }),
  });
  const results = await downloader.fetchBatch(
    [{ id: 'a' }, { id: 'b' }],
    { signal: new AbortController().signal, candidatesFor: (i) => [i.id === 'a' ? 'https://example.com/page.jpg' : 'https://example.com/fake.jpg'] },
  );
  assert.equal(results[0].status, 'failed');
  assert.equal(results[0].error, 'not-image');
  assert.equal(results[1].status, 'failed');
  assert.equal(results[1].error, 'bad-bytes');
});

test('results keep input order and identical bytes give identical SHA-256', async () => {
  stubFetch({
    'https://example.com/1.png': () => new Response(PNG_1x1, { status: 200, headers: { 'content-type': 'image/png' } }),
    'https://example.com/2.png': () => new Response(PNG_1x1, { status: 200, headers: { 'content-type': 'image/png' } }),
  });
  const results = await downloader.fetchBatch(
    [{ id: 'x', n: 1 }, { id: 'y', n: 2 }],
    { signal: new AbortController().signal, candidatesFor: (i) => [`https://example.com/${i.n}.png`] },
  );
  assert.deepEqual(results.map((r) => r.item.id), ['x', 'y']);
  assert.equal(results[0].sha256, results[1].sha256);
});

test('an already aborted signal rejects without fetching', async () => {
  let calls = 0;
  stubFetch({ 'https://example.com/z.png': () => { calls++; return new Response(PNG_1x1, { status: 200, headers: { 'content-type': 'image/png' } }); } });
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(
    downloader.fetchBatch([{ id: 'z' }], { signal: ctl.signal, candidatesFor: () => ['https://example.com/z.png'] }),
    (e) => e.name === 'AbortError',
  );
  assert.equal(calls, 0);
});
