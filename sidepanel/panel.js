/*
 * Side panel controller: context, collection messages, filters, selection,
 * download actions, exports and storage. Page data is always written with
 * textContent or as DOM values.
 */
(function () {
  'use strict';

  const MAX_ITEMS = 5000;
  const SITE_SUFFIXES = {
    pinterest: ['pinterest.com'],
    yandex: ['yandex.com', 'yandex.ru', 'yandex.by', 'yandex.kz', 'yandex.uz', 'yandex.com.tr', 'ya.ru'],
  };
  const SITE_LABELS = { pinterest: 'Pinterest', yandex: 'Yandex Images' };
  const SESSION_KEY = 'pinyan.session';
  const SETTINGS_KEY = 'pinyan.settings';
  const VERSION = '0.1.0';

  const $ = (id) => document.getElementById(id);
  const lib = PinYan.lib;
  const urls = lib.urls;

  const state = {
    tabId: null,
    tabUrl: null,
    site: null,
    query: '',
    items: new Map(),   // id -> item (mutated in place)
    order: [],          // ids in collection order
    selected: new Set(),
    lastIndex: null,
    visible: [],
    run: null,          // { runId, tabId, pageUrl, count, limit }
    busy: false,
    abort: null,
    capReached: false,
  };

  let grid = null;
  let renderTimer = null;
  let saveTimer = null;
  let filterTimer = null;

  // ---------- small helpers ----------

  function siteFromUrl(value) {
    if (!value) return null;
    let host;
    try {
      host = new URL(value).hostname.toLowerCase();
    } catch (e) {
      return null;
    }
    for (const site of Object.keys(SITE_SUFFIXES)) {
      if (SITE_SUFFIXES[site].some((s) => host === s || host.endsWith('.' + s))) return site;
    }
    return null;
  }

  function setNotice(text, kind) {
    const el = $('notice');
    el.textContent = text || '';
    el.hidden = !text;
    el.dataset.kind = kind || 'info';
  }

  function sendToTab(tabId, message) {
    return chrome.tabs.sendMessage(tabId, message);
  }

  function showOnly(section) {
    for (const id of ['unsupportedBox', 'reloadBox']) $(id).hidden = id !== section;
    const hidden = section !== null;
    for (const id of ['controls', 'filters', 'selection', 'actions']) $(id).hidden = hidden;
  }

  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      render();
    }, 200);
  }

  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveSession, 400);
  }

  function itemsInOrder() {
    return state.order.map((id) => state.items.get(id)).filter(Boolean);
  }

  // ---------- filters ----------

  function passesFilters(item) {
    const minW = parseInt($('minW').value, 10) || 0;
    const minH = parseInt($('minH').value, 10) || 0;
    const orient = $('orient').value;
    const text = $('textFilter').value.trim().toLowerCase();
    const known = item.width && item.height;
    if (minW && known && item.width < minW) return false;
    if (minH && known && item.height < minH) return false;
    if (known && orient !== 'any') {
      if (orient === 'landscape' && !(item.width > item.height)) return false;
      if (orient === 'portrait' && !(item.height > item.width)) return false;
      if (orient === 'square' && item.width !== item.height) return false;
    }
    if (text) {
      const hay = [item.title, item.sourcePage, item.query, item.id].join(' ').toLowerCase();
      if (!hay.includes(text)) return false;
    }
    return true;
  }

  function computeVisible() {
    return itemsInOrder().filter(passesFilters);
  }

  // ---------- render ----------

  function render() {
    state.visible = computeVisible();
    const total = state.items.size;
    $('count').textContent = String(total);
    $('count').title = state.capReached ? 'Cap of 5,000 items reached' : 'Collected items';
    grid.setItems(state.visible);
    $('emptyState').hidden = total > 0;
    if (!total) {
      $('emptyText').textContent = state.run
        ? 'Scrolling… no images yet.'
        : 'Nothing collected yet. Press Start to scroll the page and collect images.';
    } else if (!state.visible.length) {
      $('emptyText').textContent = 'No images match the current filters.';
      $('emptyState').hidden = false;
    }
    updateSelectionCount();
    updateButtons();
    updateFailures();
  }

  function updateSelectionCount() {
    const n = state.selected.size;
    $('selCount').textContent = n + ' selected';
  }

  function updateButtons() {
    const running = !!state.run;
    $('startBtn').disabled = running || state.busy || !state.site;
    $('stopBtn').disabled = !running;
    const hasItems = state.items.size > 0;
    $('downloadBtn').disabled = state.busy;
    $('retryBtn').disabled = state.busy || !itemsInOrder().some((i) => i.status === 'failed');
    $('csvBtn').disabled = !hasItems;
    $('txtBtn').disabled = !hasItems;
    $('clearBtn').disabled = running || state.busy || !hasItems;
  }

  function updateFailures() {
    const failed = itemsInOrder().filter((i) => i.status === 'failed');
    const box = $('failuresBox');
    box.hidden = failed.length === 0;
    const list = $('failureList');
    list.textContent = '';
    for (const item of failed.slice(0, 200)) {
      const li = document.createElement('li');
      li.textContent = (item.title || item.id) + ' — ' + (item.error || 'failed');
      list.appendChild(li);
    }
    if (failed.length > 200) {
      const li = document.createElement('li');
      li.textContent = '…and ' + (failed.length - 200) + ' more';
      list.appendChild(li);
    }
  }

  // ---------- collection ----------

  function addItems(incoming) {
    let added = 0;
    const originals = new Set();
    for (const item of state.items.values()) originals.add(item.originalUrl);
    for (const item of incoming) {
      if (!item || !item.id || state.items.has(item.id)) continue;
      if (originals.has(item.originalUrl)) continue;
      if (state.items.size >= MAX_ITEMS) {
        state.capReached = true;
        break;
      }
      state.items.set(item.id, item);
      state.order.push(item.id);
      originals.add(item.originalUrl);
      added++;
    }
    if (added) {
      scheduleRender();
      scheduleSave();
    }
    return added;
  }

  function reasonText(reason, count) {
    switch (reason) {
      case 'limit': return 'Stopped at the limit (' + count + ' new images).';
      case 'end': return 'Reached the end of the results (' + count + ' new images).';
      case 'user': return 'Stopped. Collected ' + count + ' new images.';
      case 'blocked': return 'Stopped: the page shows a CAPTCHA or login wall. Handle it in the tab, then start again. Results are kept.';
      case 'navigated': return 'The tab navigated or reloaded, so the run stopped. Results are kept.';
      case 'error': return 'Stopped after an error. Results are kept.';
      default: return 'Stopped.';
    }
  }

  async function startCollection() {
    if (state.run || state.busy) return;
    const ctx = await currentContext();
    if (!ctx) return;

    if (state.items.size && (ctx.site !== state.site || ctx.query !== state.query)) {
      const ok = window.confirm('Start a new list for "' + ctx.query + '"? The ' + state.items.size + ' items in the current list will be cleared.');
      if (!ok) return;
      clearItems();
    }
    if (state.items.size >= MAX_ITEMS) {
      setNotice('Reached the 5,000-item cap. Clear the list or export it to keep collecting.', 'warn');
      return;
    }

    let limit = parseInt($('limitInput').value, 10);
    if (!Number.isFinite(limit) || limit < 1) limit = 500;
    limit = Math.min(limit, MAX_ITEMS - state.items.size, MAX_ITEMS);
    const speed = $('speedSelect').value;
    const runId = crypto.randomUUID();
    state.run = { runId, tabId: ctx.tabId, pageUrl: ctx.url, count: 0, limit };
    $('runStatus').textContent = 'Starting…';
    updateButtons();

    try {
      const reply = await sendToTab(ctx.tabId, { type: 'START', runId, limit, speed });
      if (!reply || !reply.ok) throw new Error((reply && reply.message) || 'The page did not accept the run.');
      $('runStatus').textContent = 'Scrolling… (limit ' + limit + ')';
      saveSettings({ limit: parseInt($('limitInput').value, 10) || 500, speed });
    } catch (e) {
      state.run = null;
      $('runStatus').textContent = '';
      setNotice('Could not start on this tab. ' + (e.message || '') + ' Try "Reload this tab".', 'error');
      await showReloadIfMissing(ctx.tabId);
    }
    updateButtons();
  }

  async function stopCollection() {
    if (!state.run) return;
    const run = state.run;
    try {
      await sendToTab(run.tabId, { type: 'STOP', runId: run.runId });
    } catch (e) {
      // The tab may be gone; the run is over either way.
    }
    $('runStatus').textContent = 'Stopping…';
  }

  function finishRun(reason, count) {
    state.run = null;
    $('runStatus').textContent = reasonText(reason, count);
    if (state.capReached) setNotice('Reached the 5,000-item cap.', 'warn');
    updateButtons();
    scheduleRender();
    saveSession();
  }

  async function maybeLayoutWarning(tabId) {
    try {
      const debug = await sendToTab(tabId, { type: 'DEBUG' });
      const hits = debug && debug.selectorHits;
      const hasImages = hits && (hits.allImages > 0 || hits.cdnImages > 0);
      $('layoutBox').hidden = !(hasImages && debug.recordCount === 0);
      lastDebug = debug;
    } catch (e) {
      // Ignore: the page cannot answer, so there is nothing to report.
    }
  }

  let lastDebug = null;

  async function copyDebugInfo() {
    const payload = {
      version: VERSION,
      site: state.site,
      pageKind: lastDebug && lastDebug.pageKind,
      selectorHits: lastDebug && lastDebug.selectorHits,
      recordCount: lastDebug && lastDebug.recordCount,
      blocked: lastDebug && lastDebug.blocked,
      collected: state.items.size,
      checkedAt: new Date().toISOString(),
    };
    const text = JSON.stringify(payload, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Debug info copied. It has no image URLs, usernames or search terms.', 'info');
    } catch (e) {
      setNotice('Could not copy. Debug info: ' + text, 'warn');
    }
  }

  // ---------- selection ----------

  function onToggle(item, index, event) {
    const box = event.target;
    const checked = !!box.checked;
    if (event.shiftKey && state.lastIndex !== null && state.lastIndex !== index) {
      const from = Math.min(state.lastIndex, index);
      const to = Math.max(state.lastIndex, index);
      for (let i = from; i <= to; i++) {
        const it = state.visible[i];
        if (!it) continue;
        if (checked) state.selected.add(it.id);
        else state.selected.delete(it.id);
      }
    } else if (checked) {
      state.selected.add(item.id);
    } else {
      state.selected.delete(item.id);
    }
    state.lastIndex = index;
    grid.refresh();
    updateSelectionCount();
  }

  function selectAllVisible() {
    for (const item of state.visible) state.selected.add(item.id);
    grid.refresh();
    updateSelectionCount();
  }

  function selectNone() {
    state.selected.clear();
    grid.refresh();
    updateSelectionCount();
  }

  function invertVisible() {
    for (const item of state.visible) {
      if (state.selected.has(item.id)) state.selected.delete(item.id);
      else state.selected.add(item.id);
    }
    grid.refresh();
    updateSelectionCount();
  }

  // ---------- downloads ----------

  /**
   * Yandex originals live on arbitrary hosts, so they need the optional
   * <all_urls> permission. chrome.permissions.request must run inside the click
   * handler, before any await: call it first.
   */
  function onDownloadClick() {
    const items = itemsInOrder().filter((i) => state.selected.has(i.id));
    if (!items.length) {
      setNotice('Select at least one image first.', 'warn');
      return;
    }
    const permission = state.site === 'yandex'
      ? chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false)
      : null;
    runDownload(items, permission);
  }

  function onRetryClick() {
    const failed = itemsInOrder().filter((i) => i.status === 'failed');
    if (!failed.length) return;
    const permission = state.site === 'yandex'
      ? chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false)
      : null;
    runDownload(failed, permission);
  }

  async function runDownload(items, permissionPromise) {
    if (state.busy) return;
    state.busy = true;
    const controller = new AbortController();
    state.abort = controller;
    $('progressBox').hidden = false;
    $('progressBar').max = Math.max(1, items.length);
    $('progressBar').value = 0;
    $('progressText').textContent = 'Starting…';
    updateButtons();

    let allowOriginals = true;
    if (permissionPromise) allowOriginals = (await permissionPromise) === true;
    if (state.site === 'yandex' && !allowOriginals) {
      setNotice('Original-size downloads were not allowed. Downloading thumbnails only.', 'warn');
    }

    const indexMap = new Map(state.order.map((id, i) => [id, i + 1]));
    const candidatesFor = (item) => {
      if (item.site === 'yandex' && !allowOriginals) return [item.thumbUrl];
      return [item.originalUrl].concat(item.fallbackUrls || []);
    };

    try {
      const result = await PinYan.zipper.runZipJob({
        items,
        site: state.site,
        query: state.query,
        signal: controller.signal,
        indexOf: (item) => indexMap.get(item.id) || 0,
        candidatesFor,
        onStatus: (item, patch) => {
          Object.assign(item, patch);
          scheduleRender();
        },
        onProgress: ({ done, failed, total }) => {
          $('progressBar').max = Math.max(1, total);
          $('progressBar').value = done + failed;
          $('progressText').textContent = 'Done ' + done + ' · Failed ' + failed + ' · Total ' + total;
        },
        onPart: (info) => {
          $('progressText').textContent = 'Saved ' + info.filename + ' (' + info.count + ' files)';
        },
        onRateLimit: () => {
          setNotice('The image host is rate limiting. Pausing downloads for 30 seconds.', 'warn');
        },
      });
      if (result.cancelled) {
        setNotice('Cancelled. ' + result.saved + ' finished ZIP part(s) were saved.', 'warn');
      } else {
        setNotice('Saved ' + result.stats.done + ' images in ' + result.saved + ' ZIP part(s). ' +
          result.stats.failed + ' failed, ' + result.stats.skipped + ' duplicates skipped.', 'info');
      }
    } catch (e) {
      setNotice('Download stopped: ' + (e && e.message ? e.message : 'unknown error') + '. Finished parts were saved.', 'error');
    } finally {
      state.busy = false;
      state.abort = null;
      $('progressBox').hidden = true;
      updateButtons();
      scheduleRender();
      saveSession();
    }
  }

  function cancelDownload() {
    if (state.abort) state.abort.abort();
  }

  // ---------- exports ----------

  function exportName(ext) {
    return lib.filenames.buildZipName(state.site || 'site', state.query || 'untitled', new Date(), 1)
      .replace(/_part1\.zip$/, '.' + ext);
  }

  async function exportCsv() {
    const headers = ['id', 'site', 'query', 'original url', 'fallback urls', 'thumb url', 'source page',
      'title', 'width', 'height', 'status', 'error'];
    const rows = itemsInOrder().map((i) => [
      i.id, i.site, i.query, i.originalUrl, (i.fallbackUrls || []).join(' | '), i.thumbUrl, i.sourcePage || '',
      i.title || '', i.width || '', i.height || '', i.status, i.error || '',
    ]);
    const text = lib.csv.withBom(lib.csv.toCsv(headers, rows));
    await PinYan.zipper.saveText(text, exportName('csv'), 'text/csv;charset=utf-8');
  }

  async function exportTxt() {
    const selected = itemsInOrder().filter((i) => state.selected.has(i.id));
    const source = selected.length ? selected : itemsInOrder();
    const text = lib.csv.toTxt(source.map((i) => i.originalUrl));
    await PinYan.zipper.saveText(text, exportName('txt'), 'text/plain;charset=utf-8');
    setNotice('Exported ' + source.length + ' URL(s)' + (selected.length ? ' (selected only)' : '') + '.', 'info');
  }

  // ---------- clear and storage ----------

  function clearItems() {
    state.items.clear();
    state.order = [];
    state.selected.clear();
    state.lastIndex = null;
    state.capReached = false;
    grid.refresh();
  }

  async function onClearClick() {
    const n = state.items.size;
    if (!n) return;
    if (!window.confirm('Clear ' + n + ' collected items? This cannot be undone.')) return;
    clearItems();
    await chrome.storage.local.remove(SESSION_KEY);
    setNotice('List cleared.', 'info');
    render();
  }

  function saveSession() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const payload = {
      site: state.site,
      query: state.query,
      savedAt: new Date().toISOString(),
      items: itemsInOrder(),
    };
    return chrome.storage.local.set({ [SESSION_KEY]: payload }).catch(() => {});
  }

  function saveSettings(settings) {
    return chrome.storage.local.set({ [SETTINGS_KEY]: settings }).catch(() => {});
  }

  async function restoreSession() {
    const stored = await chrome.storage.local.get([SESSION_KEY, SETTINGS_KEY]);
    const settings = stored[SETTINGS_KEY];
    if (settings) {
      if (settings.limit) $('limitInput').value = String(settings.limit);
      if (settings.speed) $('speedSelect').value = settings.speed;
    }
    const session = stored[SESSION_KEY];
    if (session && Array.isArray(session.items) && session.items.length) {
      for (const item of session.items.slice(0, MAX_ITEMS)) {
        if (!item || !item.id || state.items.has(item.id)) continue;
        state.items.set(item.id, item);
        state.order.push(item.id);
      }
      if (!state.site) {
        state.site = session.site;
        state.query = session.query || '';
      }
      $('restoreNote').hidden = false;
      $('restoreNote').textContent = 'Restored ' + state.items.size + ' items from your last session (' +
        new Date(session.savedAt).toLocaleString() + ').';
    }
  }

  // ---------- context and page messages ----------

  async function currentContext() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id === undefined) return null;
    const site = siteFromUrl(tab.url);
    if (!site) return null;
    return { tabId: tab.id, url: tab.url, site };
  }

  async function showReloadIfMissing(tabId) {
    try {
      await sendToTab(tabId, { type: 'PING' });
      return false;
    } catch (e) {
      showOnly('reloadBox');
      return true;
    }
  }

  async function loadContext() {
    if (state.run) return; // the run stays bound to its own tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    state.tabId = tab ? tab.id : null;
    state.tabUrl = tab ? tab.url : null;
    const site = siteFromUrl(tab && tab.url);
    if (!tab || !site) {
      $('siteBadge').hidden = true;
      $('queryName').textContent = state.items.size ? (SITE_LABELS[state.site] || '') + ': ' + state.query : 'No supported page';
      showOnly('unsupportedBox');
      updateButtons();
      return;
    }
    if (await showReloadIfMissing(tab.id)) return;
    let ctx;
    try {
      ctx = await sendToTab(tab.id, { type: 'GET_CONTEXT' });
    } catch (e) {
      showOnly('reloadBox');
      return;
    }
    if (!ctx || !ctx.ok) {
      showOnly('unsupportedBox');
      return;
    }
    if (state.items.size && (ctx.site !== state.site || ctx.query !== state.query)) {
      // Keep the stored list visible; Start asks before replacing it.
      setNotice('The current page differs from your list. Starting a new run asks before replacing it.', 'info');
    }
    state.site = ctx.site;
    state.query = ctx.query;
    $('siteBadge').hidden = false;
    $('siteBadge').textContent = SITE_LABELS[ctx.site] || ctx.site;
    $('queryName').textContent = ctx.query;
    $('queryName').title = ctx.query;
    showOnly(null);
    render();
  }

  function onRuntimeMessage(msg, sender) {
    if (!sender || sender.id !== chrome.runtime.id || !sender.tab) return false;
    if (!state.run || !msg || msg.runId !== state.run.runId || sender.tab.id !== state.run.tabId) return false;
    switch (msg.type) {
      case 'ITEMS': {
        const added = addItems(Array.isArray(msg.items) ? msg.items : []);
        state.run.count += added;
        $('runStatus').textContent = 'Scrolling… ' + state.items.size + ' collected';
        break;
      }
      case 'STATE':
        $('runStatus').textContent = 'Scrolling… ' + state.items.size + ' collected';
        break;
      case 'ERROR':
        setNotice(msg.message || 'The page reported an error.', 'error');
        break;
      case 'DONE': {
        const run = state.run;
        const reason = msg.reason;
        finishRun(reason, run ? run.count : 0);
        if (run && state.items.size === 0 && reason !== 'user') {
          maybeLayoutWarning(run.tabId);
        }
        break;
      }
      default:
        break;
    }
    return false;
  }

  // ---------- init ----------

  function wire() {
    $('startBtn').addEventListener('click', () => { startCollection(); });
    $('stopBtn').addEventListener('click', () => { stopCollection(); });
    $('limitInput').addEventListener('change', () => {
      const v = Math.max(1, Math.min(MAX_ITEMS, parseInt($('limitInput').value, 10) || 500));
      $('limitInput').value = String(v);
    });
    for (const id of ['minW', 'minH', 'orient']) {
      $(id).addEventListener('change', () => scheduleRender());
    }
    $('textFilter').addEventListener('input', () => {
      if (filterTimer) clearTimeout(filterTimer);
      filterTimer = setTimeout(() => render(), 150);
    });
    $('selAll').addEventListener('click', selectAllVisible);
    $('selNone').addEventListener('click', selectNone);
    $('selInvert').addEventListener('click', invertVisible);
    $('downloadBtn').addEventListener('click', onDownloadClick);
    $('retryBtn').addEventListener('click', onRetryClick);
    $('cancelBtn').addEventListener('click', cancelDownload);
    $('csvBtn').addEventListener('click', () => { exportCsv().catch((e) => setNotice('CSV export failed: ' + e.message, 'error')); });
    $('txtBtn').addEventListener('click', () => { exportTxt().catch((e) => setNotice('TXT export failed: ' + e.message, 'error')); });
    $('clearBtn').addEventListener('click', () => { onClearClick(); });
    $('copyDebugBtn').addEventListener('click', () => { copyDebugInfo(); });
    $('reloadBtn').addEventListener('click', async () => {
      if (state.tabId !== null) await chrome.tabs.reload(state.tabId);
      setNotice('Reloading the tab. Reopen this panel when the page has loaded.', 'info');
    });

    grid = PinYan.grid.createGrid($('grid'), $('sentinel'), {
      onToggle: onToggle,
      isSelected: (id) => state.selected.has(id),
    });

    chrome.runtime.onMessage.addListener(onRuntimeMessage);
    chrome.tabs.onActivated.addListener(() => { loadContext(); });
    chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
      if (!state.run || tabId !== state.run.tabId) return;
      const navigated = changeInfo.status === 'loading' || (changeInfo.url && changeInfo.url !== state.run.pageUrl);
      if (navigated) {
        const run = state.run;
        stopRunAfterNavigation(run);
      }
    });
    chrome.tabs.onRemoved.addListener((tabId) => {
      if (state.run && tabId === state.run.tabId) stopRunAfterNavigation(state.run);
    });
    window.addEventListener('pagehide', () => { saveSession(); });
  }

  function stopRunAfterNavigation(run) {
    if (state.run !== run) return;
    state.run = null;
    $('runStatus').textContent = reasonText('navigated', run.count);
    updateButtons();
    saveSession();
  }

  async function init() {
    wire();
    await restoreSession();
    await loadContext();
    render();
  }

  init().catch((e) => setNotice('Could not start the panel: ' + (e && e.message), 'error'));
})();
