/*
 * Shared namespace for classic content scripts. All content files load in
 * order through the manifest and attach to this one object.
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  root.PinYan = root.PinYan || {};
  root.PinYan.adapters = root.PinYan.adapters || {};
})();
