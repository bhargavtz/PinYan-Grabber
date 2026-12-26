'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const csv = require('../lib/csv.js');

test('plain cells are unchanged and rows end with CRLF', () => {
  assert.equal(csv.toCsv(['a', 'b'], [['x', 'y']]), 'a,b\r\nx,y\r\n');
});

test('cells with commas, quotes and line breaks are quoted and escaped', () => {
  assert.equal(csv.escapeCell('a,b'), '"a,b"');
  assert.equal(csv.escapeCell('say "hi"'), '"say ""hi"""');
  assert.equal(csv.escapeCell('line1\nline2'), '"line1\nline2"');
});

test('cells starting with = + - @ are prefixed with a single quote', () => {
  assert.equal(csv.escapeCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csv.escapeCell('+1'), "'+1");
  assert.equal(csv.escapeCell('-5'), "'-5");
  assert.equal(csv.escapeCell('@SUM'), "'@SUM");
  assert.equal(csv.escapeCell('plain=text'), 'plain=text');
});

test('null and undefined become empty cells; numbers pass through', () => {
  assert.equal(csv.escapeCell(null), '');
  assert.equal(csv.escapeCell(undefined), '');
  assert.equal(csv.escapeCell(1200), '1200');
});

test('withBom prefixes a UTF-8 byte order mark', () => {
  const out = csv.withBom('ગ,b');
  assert.equal(out.charCodeAt(0), 0xfeff);
  assert.equal(Buffer.from(out, 'utf8').subarray(0, 3).toString('hex'), 'efbbbf');
});

test('TXT output: one URL per line, line breaks flattened', () => {
  assert.equal(csv.toTxt(['https://a/1.jpg', 'https://b/2.jpg\nx']), 'https://a/1.jpg\nhttps://b/2.jpg x\n');
});
