'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadContentModules, recordsFromFixture, ROOT } = require('./helpers.js');

const { pinterest, yandex, config } = loadContentModules();
const fixture = (name) => fs.readFileSync(path.join(ROOT, 'tests/fixtures', name), 'utf8');

test('host matching for both sites', () => {
  assert.equal(pinterest.matchesHost('www.pinterest.com'), true);
  assert.equal(pinterest.matchesHost('evilpinterest.com'), false);
  assert.equal(yandex.matchesHost('yandex.com.tr'), true);
  assert.equal(yandex.matchesHost('ya.ru'), true);
  assert.equal(yandex.matchesHost('mail.yandex.ru'), true);
  assert.equal(yandex.matchesHost('yandex.evil.com'), false);
});

test('Pinterest query: search keyword, board name, pin title fallback', () => {
  const l = (u) => new URL(u);
  assert.equal(pinterest.getQuery(l('https://www.pinterest.com/search/pins/?q=sunset%20beach'), ''), 'sunset beach');
  assert.equal(pinterest.getQuery(l('https://www.pinterest.com/someone/travel-ideas/'), ''), 'travel ideas');
  assert.equal(pinterest.getQuery(l('https://www.pinterest.com/pin/1/'), 'Cats | Pinterest'), 'Cats');
  assert.equal(pinterest.getQuery(l('https://www.pinterest.com/'), ''), 'pinterest');
});

test('Pinterest fixture: avatars, video posters and off-site images are skipped; cards become items', () => {
  const records = recordsFromFixture(fixture('pinterest-search.html'));
  assert.equal(records.length, 6);
  const { items, skipped } = pinterest.buildItems(records, {
    pageUrl: 'https://www.pinterest.com/search/pins/?q=sunset%20beach',
    query: 'sunset beach',
  });
  assert.equal(skipped.small, 1, '60x60 avatar skipped by path size');
  assert.equal(skipped.video, 1, 'card marked as video skipped');
  assert.equal(skipped.offsite, 1, 'non-pinimg host skipped');
  assert.equal(items.length, 3);

  const first = items[0];
  assert.equal(first.id, 'pin536891047215882350');
  assert.equal(first.site, 'pinterest');
  assert.equal(first.originalUrl, 'https://i.pinimg.com/originals/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg');
  assert.equal(first.thumbUrl, 'https://i.pinimg.com/474x/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg', 'largest srcset candidate');
  assert.equal(first.sourcePage, 'https://www.pinterest.com/pin/536891047215882350/');
  assert.equal(first.width, null, 'unknown until downloaded');
  assert.equal(first.status, 'found');
  assert.equal(first.error, null);
  assert.ok(first.fallbackUrls.includes('https://i.pinimg.com/736x/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg'));
  assert.equal(items[1].id, 'pin111222333444555666');
  assert.equal(items[2].id, 'pin777888999000111222', 'plain card with the same pin id as the skipped video card');
});

test('Pinterest: the same picture on two cards is kept once', () => {
  const records = recordsFromFixture(fixture('pinterest-search.html'));
  const { items } = pinterest.buildItems(records, { pageUrl: 'https://www.pinterest.com/search/pins/', query: 'q' });
  const stems = items.map((i) => i.originalUrl);
  assert.equal(new Set(stems).size, stems.length);
});

test('Yandex fixture: img_url gives the original; thumbnail is the fallback', () => {
  const records = recordsFromFixture(fixture('yandex-results.html'));
  const { items, skipped } = yandex.buildItems(records, {
    pageUrl: 'https://yandex.com/images/search?text=sunset%20beach',
    query: 'sunset beach',
  });
  assert.equal(items.length, 5);
  assert.equal(skipped.noOriginal, 1);
  const first = items[0];
  assert.equal(first.originalUrl, 'https://doba.ua/arabatskaya-strelka/bg.jpg');
  assert.deepEqual(first.fallbackUrls, [
    'https://avatars.mds.yandex.net/i?id=9edb63953e005607f06b979f00508d3c7ce000ae-12422218-images-thumbs&n=13',
  ]);
  assert.equal(first.sourcePage, 'https://doba.ua/');
  assert.equal(first.site, 'yandex');
});

test('Yandex: double-encoded img_url recovered; missing img_url keeps the thumbnail as the only URL', () => {
  const records = recordsFromFixture(fixture('yandex-results.html'));
  const { items } = yandex.buildItems(records, { pageUrl: 'https://yandex.com/images/search?text=x', query: 'x' });
  const double = items.find((i) => i.title === 'Double encoded');
  assert.equal(double.originalUrl, 'https://example.org/double.jpg');
  const none = items.find((i) => i.title === 'No img_url');
  assert.equal(none.originalUrl, 'https://avatars.mds.yandex.net/i?id=2-images-thumbs&n=13');
  assert.deepEqual(none.fallbackUrls, []);
});

test('Yandex: duplicate original URLs are collapsed', () => {
  const dup = [
    { href: '/images/search?img_url=https%3A%2F%2Fa.example%2Fx.jpg', src: 'https://avatars.mds.yandex.net/i?id=1', alt: 'a' },
    { href: '/images/search?img_url=https%3A%2F%2Fa.example%2Fx.jpg', src: 'https://avatars.mds.yandex.net/i?id=2', alt: 'b' },
  ];
  const { items, skipped } = yandex.buildItems(dup, { pageUrl: 'https://yandex.com/images/search', query: 'q' });
  assert.equal(items.length, 1);
  assert.equal(skipped.duplicate, 1);
});

test('config holds the selectors used by both adapters', () => {
  assert.ok(config.pinterest.cardLink && config.yandex.resultLink);
  assert.equal(config.timings.speeds.normal[0], 600);
  assert.equal(config.timings.speeds.normal[1], 1500);
  assert.equal(config.maxItems, 5000);
});
