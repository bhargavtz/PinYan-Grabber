/*
 * Content script entry: picks the adapter for this host and answers messages
 * from the side panel. Only messages from this extension's own pages are
 * accepted (no sender.tab, same extension id).
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  const NS = root.PinYan;
  const cfg = NS.config;

  const ADAPTERS = [NS.adapters.pinterest, NS.adapters.yandex];
  const adapter = ADAPTERS.find((a) => a.matchesHost(location.hostname)) || null;

  let current = null; // { runId, stopRequested, promise }

  function isFromExtensionPage(sender) {
    return !!sender && sender.id === chrome.runtime.id && !sender.tab;
  }

  function sendToPanel(message) {
    // Rejects when no extension page is listening (side panel closed).
    return chrome.runtime.sendMessage(message).catch(() => 'gone');
  }

  /** Pages a run can start on: the adapter must match and the page must be a results page. */
  function isRunnable() {
    if (!adapter) return false;
    if (adapter.site === 'yandex') return adapter.pageKind(location) === 'images-results';
    return true;
  }

  function startRun(msg) {
    if (!isRunnable()) {
      return { ok: false, code: 'unsupported', message: 'Open a Yandex Images results page or a Pinterest page.' };
    }
    if (current) return { ok: false, code: 'busy', message: 'A run is already in progress.' };
    const limit = Math.max(1, Math.min(cfg.maxItems, Number(msg.limit) || 500));
    const speed = cfg.timings.speeds[msg.speed] ? msg.speed : 'normal';
    const runId = msg.runId;
    const run = { runId, stopRequested: false };
    current = run;
    let panelGone = false;

    const emit = (items) => {
      if (panelGone || current !== run) return;
      sendToPanel({ type: 'ITEMS', runId, items }).then((r) => {
        if (r === 'gone') stopFromPanelGone();
      });
    };
    const onState = (count) => {
      if (panelGone || current !== run) return;
      sendToPanel({ type: 'STATE', runId, running: true, count });
    };
    const onError = (code, message) => {
      if (current !== run) return;
      sendToPanel({ type: 'ERROR', runId, code, message });
    };
    function stopFromPanelGone() {
      if (panelGone) return;
      panelGone = true;
      run.stopRequested = true;
    }
    const onPageHide = () => { run.stopRequested = true; };
    window.addEventListener('pagehide', onPageHide, { once: true });

    run.promise = NS.scroller
      .collect({
        doc: document,
        win: window,
        adapter,
        pageUrl: location.href,
        query: adapter.getQuery(location, document.title),
        limit,
        speed,
        knownIds: new Set(),
        emit,
        onState,
        onError,
        isStopRequested: () => run.stopRequested,
      })
      .then((result) => {
        window.removeEventListener('pagehide', onPageHide);
        if (current === run) current = null;
        if (!panelGone) {
          sendToPanel({ type: 'STATE', runId, running: false, count: result.count });
          sendToPanel({ type: 'DONE', runId, reason: result.reason });
        }
        return result;
      });
    return { ok: true, runId, limit, speed };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!isFromExtensionPage(sender) || !msg || typeof msg !== 'object') return false;

    switch (msg.type) {
      case 'PING':
        sendResponse({ ok: true, version: cfg.version, site: adapter ? adapter.site : null });
        return false;

      case 'GET_CONTEXT': {
        if (!isRunnable()) {
          sendResponse({ ok: false, code: 'unsupported', message: 'This page is not supported.' });
          return false;
        }
        sendResponse({
          ok: true,
          site: adapter.site,
          query: adapter.getQuery(location, document.title),
          pageKind: adapter.pageKind(location),
          origin: location.origin,
        });
        return false;
      }

      case 'START': {
        const result = startRun(msg);
        sendResponse(result);
        return false;
      }

      case 'STOP':
        if (current && msg.runId === current.runId) current.stopRequested = true;
        sendResponse({ ok: true });
        return false;

      case 'DEBUG': {
        if (!adapter) {
          sendResponse({ ok: false, code: 'unsupported' });
          return false;
        }
        sendResponse({
          ok: true,
          site: adapter.site,
          version: cfg.version,
          pageKind: adapter.pageKind(location),
          selectorHits: adapter.selectorHits(document),
          recordCount: adapter.collectRecords(document).length,
          blocked: adapter.detectBlocked(document) || null,
        });
        return false;
      }

      default:
        return false;
    }
  });

})();
