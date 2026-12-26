'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../lib/dedupe.js');

test('dedupeBy keeps the first item per key and drops null keys', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'a' }, { id: null }, { id: 'c' }];
  assert.deepEqual(d.dedupeBy(items, (i) => i.id).map((i) => i.id), ['a', 'b', 'c']);
});

test('planChunks: 200 files per part, boundary at 200 and 201', () => {
  const sizes200 = Array(200).fill(1);
  assert.deepEqual(d.planChunks(sizes200, {}).map((p) => p.length), [200]);
  const sizes201 = Array(201).fill(1);
  assert.deepEqual(d.planChunks(sizes201, {}).map((p) => p.length), [200, 1]);
});

test('planChunks: 300 MB limit splits before the byte limit is exceeded', () => {
  const MB = 1024 * 1024;
  const sizes = [100 * MB, 100 * MB, 100 * MB, 100 * MB];
  assert.deepEqual(d.planChunks(sizes, {}).map((p) => p.length), [3, 1]);
  // exactly 300 MB still fits
  assert.deepEqual(d.planChunks([150 * MB, 150 * MB, 1], {}).map((p) => p.length), [2, 1]);
});

test('planChunks: a file larger than the byte limit gets its own part', () => {
  const MB = 1024 * 1024;
  assert.deepEqual(d.planChunks([10 * MB, 400 * MB, 10 * MB], {}).map((p) => p), [[0], [1], [2]]);
});

test('planChunks returns indexes in input order', () => {
  assert.deepEqual(d.planChunks([1, 2, 3, 4], { maxCount: 3 }), [[0, 1, 2], [3]]);
});

test('canJoinPart: an empty part always accepts a file', () => {
  assert.equal(d.canJoinPart(null, 999 * 1024 * 1024), true);
  assert.equal(d.canJoinPart({ count: 200, bytes: 0 }, 1), false);
});
