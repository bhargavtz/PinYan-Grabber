'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../lib/filenames.js');
const images = require('../lib/images.js');

test('sanitize keeps Gujarati letters and vowel signs', () => {
  assert.equal(f.sanitizeName('ગુજરાતી ફાઇલ'), 'ગુજરાતી_ફાઇલ');
});

test('sanitize keeps Cyrillic and replaces spaces', () => {
  assert.equal(f.sanitizeName('Привет мир'), 'Привет_мир');
});

test('sanitize replaces emoji and symbols; all-emoji falls back', () => {
  assert.equal(f.sanitizeName('sun 🌅 beach!'), 'sun_beach');
  assert.equal(f.sanitizeName('🌅🌅🌅'), 'untitled');
  assert.equal(f.sanitizeName('🌅🌅🌅', { fallback: 'site' }), 'site');
});

test('sanitize handles empty, null and path characters', () => {
  assert.equal(f.sanitizeName(''), 'untitled');
  assert.equal(f.sanitizeName(null), 'untitled');
  assert.equal(f.sanitizeName('../../etc/passwd'), 'etc_passwd');
});

test('sanitize prefixes Windows reserved names', () => {
  assert.equal(f.sanitizeName('CON'), '_CON');
  assert.equal(f.sanitizeName('nul'), '_nul');
  assert.equal(f.sanitizeName('COM1'), '_COM1');
  assert.equal(f.sanitizeName('lpt9'), '_lpt9');
  assert.equal(f.sanitizeName('console'), 'console');
});

test('sanitize trims to 80 code points without splitting characters', () => {
  const long = 'ગ'.repeat(100);
  const out = f.sanitizeName(long);
  assert.equal(Array.from(out).length, 80);
  assert.equal(out, 'ગ'.repeat(80));
});

test('image name follows {site}_{query}_{0001}.{ext}', () => {
  assert.equal(f.buildImageName('pinterest', 'sunset beach', 1, 'jpg'), 'pinterest_sunset_beach_0001.jpg');
  assert.equal(f.buildImageName('yandex', '', 12, 'png'), 'yandex_untitled_0012.png');
});

test('zip name follows pinyan_{site}_{query}_{YYYYMMDD-HHmm}_part{n}.zip', () => {
  const d = new Date(2026, 11, 26, 9, 5);
  assert.equal(f.buildZipName('pinterest', 'sunset beach', d, 1), 'pinyan_pinterest_sunset_beach_20261226-0905_part1.zip');
  assert.equal(f.buildZipName('yandex', 'ક', d, 3), 'pinyan_yandex_ક_20261226-0905_part3.zip');
});

test('content type check accepts images and refuses html and svg', () => {
  assert.equal(f.isAcceptedImageContentType('image/jpeg; charset=binary'), true);
  assert.equal(f.isAcceptedImageContentType('IMAGE/PNG'), true);
  assert.equal(f.isAcceptedImageContentType('text/html'), false);
  assert.equal(f.isAcceptedImageContentType('image/svg+xml'), false);
  assert.equal(f.isAcceptedImageContentType(null), false);
});

test('magic bytes: JPEG, PNG, GIF, WebP detected; HTML refused', () => {
  assert.deepEqual(f.detectImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])), { ext: 'jpg', mime: 'image/jpeg' });
  assert.deepEqual(f.detectImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])), { ext: 'png', mime: 'image/png' });
  assert.deepEqual(f.detectImageType(Uint8Array.from(Buffer.from('GIF89a' + '\0'.repeat(6)))), { ext: 'gif', mime: 'image/gif' });
  assert.deepEqual(f.detectImageType(Uint8Array.from(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))), { ext: 'webp', mime: 'image/webp' });
  assert.equal(f.detectImageType(Uint8Array.from(Buffer.from('<!DOCTYPE html><html>'))), null);
  assert.equal(f.detectImageType(Uint8Array.from([1, 2])), null);
});

test('readImageDims: PNG, GIF, JPEG (SOF0 after APP0), WebP VP8X and VP8L', () => {
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(640, 16);
  png.writeUInt32BE(480, 20);
  assert.deepEqual(images.readImageDims(png), { width: 640, height: 480 });

  const gif = Buffer.from('GIF89a' + '\x20\x03' + '\x58\x02' + '\0\0\0', 'binary');
  assert.deepEqual(images.readImageDims(gif), { width: 800, height: 600 });

  const jpeg = Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // APP0, length 4 (includes its own 2 bytes)
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xf4, 0x02, 0x80, 0x03, 0x01, 0x11, 0x00, 0x01, 0x11, 0x00, 0x01, 0x11, 0x00,
  ]);
  assert.deepEqual(images.readImageDims(jpeg), { width: 640, height: 500 });

  const vp8x = Buffer.alloc(30);
  Buffer.from('RIFF\0\0\0\0WEBPVP8X', 'binary').copy(vp8x, 0);
  vp8x.writeUIntLE(1919, 24, 3);
  vp8x.writeUIntLE(1079, 27, 3);
  assert.deepEqual(images.readImageDims(vp8x), { width: 1920, height: 1080 });

  assert.equal(images.readImageDims(Buffer.from('<html>not an image</html>')), null);
});
