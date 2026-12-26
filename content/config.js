/*
 * Every selector and timing value used by the content scripts lives here.
 * Selectors were checked against live pages on the dates noted in README.md.
 * If a site changes, fix the value here and nowhere else.
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  root.PinYan = root.PinYan || {};

  root.PinYan.config = Object.freeze({
    version: '0.1.0',
    maxItems: 5000,

    pinterest: {
      hostSuffixes: ['pinterest.com'],
      cdnHost: 'i.pinimg.com',
      // Pin cards: an anchor to /pin/<id>/ that wraps an <img> on the CDN.
      cardLink: 'a[href*="/pin/"]',
      cardImage: 'img',
      // Skipped when present inside the card: video posters, avatars, ads.
      videoMarkers: 'video, [data-test-id*="video" i]',
      skipMarkers: '[data-test-id*="avatar" i], [data-test-id*="promoted" i], [aria-label*="Promoted" i]',
      minRenderedPx: 60,
      minPathPx: 100,
      blockedSelectors: [
        'iframe[src*="captcha" i]',
        'form[action*="captcha" i]',
        '#captcha',
        '[data-test-id*="captcha" i]',
      ],
      blockedText: ['unusual traffic', 'verify you are human'],
    },

    yandex: {
      hostSuffixes: [
        'yandex.com',
        'yandex.ru',
        'yandex.by',
        'yandex.kz',
        'yandex.uz',
        'yandex.com.tr',
        'ya.ru',
      ],
      // Result tiles: a link whose href carries the original image in img_url.
      resultLink: 'a[href*="img_url="]',
      resultImage: 'img',
      queryParam: 'text',
      blockedSelectors: [
        'form[action*="checkcaptcha"]',
        '.CheckboxCaptcha',
        '.AdvancedCaptcha',
        'iframe[src*="captcha" i]',
      ],
      blockedText: ['are you not a robot', 'подтвердите, что вы не робот'],
    },

    timings: {
      // Share of the viewport to scroll per step.
      scrollFraction: 0.8,
      // Steps with no new item and no height growth before stopping with "end".
      idleStepsToEnd: 5,
      // Batching interval for ITEMS messages to the side panel.
      batchMs: 500,
      // Debounce for extraction triggered by DOM mutations.
      mutationDebounceMs: 200,
      // How often a wait checks for a Stop request.
      stopPollMs: 100,
      // [min, max] random delay between scroll steps, per speed.
      speeds: {
        slow: [1200, 2500],
        normal: [600, 1500],
        fast: [300, 800],
      },
    },
  });
})();
