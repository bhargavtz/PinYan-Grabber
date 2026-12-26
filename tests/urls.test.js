'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const urls = require('../lib/urls.js');

test('rejects non-http schemes and private hosts', () => {
  assert.equal(urls.isHttpUrl('data:image/png;base64,AAAA'), false);
  assert.equal(urls.isHttpUrl('file:///etc/passwd'), false);
  assert.equal(urls.isHttpUrl('javascript:alert(1)'), false);
  assert.equal(urls.isHttpUrl('http://localhost/a.jpg'), false);
  assert.equal(urls.isHttpUrl('http://127.0.0.1/a.jpg'), false);
  assert.equal(urls.isHttpUrl('http://192.168.1.5/a.jpg'), false);
  assert.equal(urls.isHttpUrl('http://10.0.0.1/a.jpg'), false);
  assert.equal(urls.isHttpUrl('http://172.20.0.1/a.jpg'), false);
  assert.equal(urls.isHttpUrl('http://169.254.169.254/latest'), false);
  assert.equal(urls.isHttpUrl('http://[::1]/a.jpg'), false);
  assert.equal(urls.isHttpUrl('http://printer.local/a.jpg'), false);
  assert.equal(urls.isHttpUrl('https://user:pw@example.com/a.jpg'), false);
});

test('accepts public http and https URLs, including public 172.x and fc-prefixed hosts', () => {
  assert.equal(urls.isHttpUrl('https://i.pinimg.com/originals/a/b/c.jpg'), true);
  assert.equal(urls.isHttpUrl('http://example.com/a.png'), true);
  assert.equal(urls.isHttpUrl('https://172.32.0.1/a.jpg'), true);
  assert.equal(urls.isHttpUrl('https://fcbarcelona.com/a.jpg'), true);
});

test('pinimg upgrade chain: originals first, then 736x, 564x, thumbnail', () => {
  const chain = urls.pinimgCandidates('https://i.pinimg.com/236x/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg');
  assert.equal(chain[0], 'https://i.pinimg.com/originals/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg');
  assert.ok(chain.indexOf('https://i.pinimg.com/originals/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.png') > 0);
  const i736 = chain.indexOf('https://i.pinimg.com/736x/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg');
  const i564 = chain.indexOf('https://i.pinimg.com/564x/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg');
  const iThumb = chain.indexOf('https://i.pinimg.com/236x/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg');
  const iOrig = chain.findIndex((u) => u.includes('/originals/'));
  assert.ok(iOrig < i736 && i736 < i564 && i564 < iThumb);
  assert.equal(chain[chain.length - 1], 'https://i.pinimg.com/236x/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg');
  assert.equal(new Set(chain).size, chain.length, 'no duplicates');
});

test('pinimg chain keeps the original extension variants (png, gif, webp) after the jpg', () => {
  const chain = urls.pinimgCandidates('https://i.pinimg.com/564x/ab/cd/ef/hash.png');
  assert.equal(chain[0], 'https://i.pinimg.com/originals/ab/cd/ef/hash.png');
  const exts = chain.filter((u) => u.includes('/originals/')).map((u) => u.split('.').pop());
  assert.deepEqual(exts.slice(0, 4), ['png', 'jpg', 'webp', 'gif']);
});

test('non-pinimg and malformed inputs', () => {
  assert.deepEqual(urls.pinimgCandidates('https://example.com/x.jpg'), ['https://example.com/x.jpg']);
  assert.deepEqual(urls.pinimgCandidates('not a url'), []);
  assert.deepEqual(urls.pinimgCandidates('https://i.pinimg.com/weird/path'), ['https://i.pinimg.com/weird/path']);
});

test('img_url: plain single-encoded value is decoded once', () => {
  const href = '/images/search?pos=0&img_url=https%3A%2F%2Fdoba.ua%2Farabatskaya-strelka%2Fbg.jpg&text=sunset';
  assert.equal(urls.parseImgUrlParam(href), 'https://doba.ua/arabatskaya-strelka/bg.jpg');
});

test('img_url: double-encoded value is recovered with one extra decode', () => {
  const href = '/images/search?img_url=https%253A%252F%252Fexample.org%252Fdouble.jpg&text=x';
  assert.equal(urls.parseImgUrlParam(href), 'https://example.org/double.jpg');
});

test('img_url: plus signs are kept (not turned into spaces)', () => {
  const href = '/images/search?img_url=https%3A%2F%2Fexample.org%2Fa+b.jpg';
  assert.equal(urls.parseImgUrlParam(href), 'https://example.org/a+b.jpg');
});

test('img_url: missing, empty, private or malformed values return null', () => {
  assert.equal(urls.parseImgUrlParam('/images/search?pos=4&text=no-original'), null);
  assert.equal(urls.parseImgUrlParam('/images/search?img_url=', undefined), null);
  assert.equal(urls.parseImgUrlParam('/images/search?img_url=http%3A%2F%2F192.168.0.2%2Fa.jpg'), null);
  assert.equal(urls.parseImgUrlParam('/images/search?img_url=%E0%A4%A'), null);
  assert.equal(urls.parseImgUrlParam(undefined), null);
});

test('canonicalUrl drops the fragment and lowercases the host', () => {
  assert.equal(urls.canonicalUrl('HTTPS://Example.COM/a.jpg#frag'), 'https://example.com/a.jpg');
});

test('hashId is stable and differs for different URLs', () => {
  assert.equal(urls.hashId('https://a/b.jpg'), urls.hashId('https://a/b.jpg'));
  assert.notEqual(urls.hashId('https://a/b.jpg'), urls.hashId('https://a/c.jpg'));
  assert.match(urls.hashId('x'), /^u[0-9a-f]{8}$/);
});
