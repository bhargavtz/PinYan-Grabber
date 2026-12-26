/*
 * Auto-scroll and collection loop. Runs in the page's content script.
 *
 * Stop reasons: limit | end | user | blocked | error
 * Extraction runs on every step and also when the DOM mutates, because grids
 * remove off-screen nodes as you scroll.
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  const NS = root.PinYan;
  const timings = NS.config.timings;

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  /**
   * opts: {
   *   doc, win, adapter, pageUrl, query, limit, speed,
   *   knownIds (Set), emit(items), onState(count), onError(code, message),
   *   isStopRequested() -> bool, onNewItem? }
   * Resolves to { reason, count, skipped, extractErrors }.
   */
  function collect(opts) {
    const doc = opts.doc;
    const win = opts.win;
    const adapter = opts.adapter;
    const seen = opts.knownIds || new Set();
    const range = timings.speeds[opts.speed] || timings.speeds.normal;
    const skipTotals = { video: 0, avatar: 0, small: 0, offsite: 0, invalid: 0, noOriginal: 0, duplicate: 0 };

    let count = 0;
    let newSinceStep = 0;
    let extractErrors = 0;
    let pending = [];
    let batchTimer = null;
    let mutationTimer = null;
    let finished = false;
    let reason = null;

    function flush() {
      batchTimer = null;
      if (pending.length) {
        const batch = pending;
        pending = [];
        opts.emit(batch);
      }
    }

    function scheduleFlush() {
      if (!batchTimer) batchTimer = setTimeout(flush, timings.batchMs);
    }

    function extract() {
      let result;
      try {
        result = adapter.buildItems(adapter.collectRecords(doc), { pageUrl: opts.pageUrl, query: opts.query });
      } catch (e) {
        extractErrors++;
        return;
      }
      for (const key of Object.keys(result.skipped)) skipTotals[key] = (skipTotals[key] || 0) + result.skipped[key];
      for (const item of result.items) {
        if (count >= opts.limit) break;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        pending.push(item);
        count++;
        newSinceStep++;
      }
      if (pending.length) scheduleFlush();
      opts.onState(count);
    }

    const observer = new MutationObserver(() => {
      if (mutationTimer) return;
      mutationTimer = setTimeout(() => {
        mutationTimer = null;
        if (!finished) extract();
      }, timings.mutationDebounceMs);
    });
    observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });

    function finish(why) {
      if (finished) return;
      finished = true;
      reason = why;
      observer.disconnect();
      if (batchTimer) clearTimeout(batchTimer);
      if (mutationTimer) clearTimeout(mutationTimer);
      flush();
      opts.onState(count);
    }

    /** Waits for `ms`, but returns early (true) if a stop was requested. */
    function wait(ms) {
      return new Promise((resolve) => {
        const end = Date.now() + ms;
        const tick = () => {
          if (opts.isStopRequested() || Date.now() >= end) return resolve(opts.isStopRequested());
          setTimeout(tick, Math.min(timings.stopPollMs, Math.max(0, end - Date.now())));
        };
        tick();
      });
    }

    return (async () => {
      let idle = 0;
      let lastHeight = doc.documentElement.scrollHeight;
      try {
        extract();
        while (!finished) {
          if (opts.isStopRequested()) return finish('user'), done();
          if (count >= opts.limit) return finish('limit'), done();

          const blocked = adapter.detectBlocked(doc);
          if (blocked) return finish('blocked'), done();

          newSinceStep = 0;
          win.scrollBy(0, Math.round(win.innerHeight * timings.scrollFraction));
          if (await wait(randomBetween(range[0], range[1]))) return finish('user'), done();

          extract();
          if (count >= opts.limit) return finish('limit'), done();

          const height = doc.documentElement.scrollHeight;
          const grew = height > lastHeight;
          lastHeight = height;
          idle = newSinceStep === 0 && !grew ? idle + 1 : 0;
          if (idle >= timings.idleStepsToEnd) return finish('end'), done();
        }
      } catch (e) {
        opts.onError('collect-failed', 'Collection stopped unexpectedly. Results so far are kept.');
        return finish('error'), done();
      }
      return done();

      function done() {
        return { reason, count, skipped: skipTotals, extractErrors };
      }
    })();
  }

  NS.scroller = { collect };
  if (typeof module === 'object' && module.exports) module.exports = NS.scroller;
})();
