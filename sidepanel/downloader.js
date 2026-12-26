/*
 * Download queue for the side panel: concurrency, timeouts, retries, 429
 * pause, image sniffing, SHA-256. Runs in the side panel page, not the service
 * worker, because it needs URL.createObjectURL and crypto.subtle.
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  const NS = root.PinYan || (root.PinYan = {});

  const CONFIG = Object.freeze({
    concurrency: 5,
    timeoutMs: 20000,
    retries: 2,
    backoffMs: [800, 2000],
    maxBytes: 50 * 1024 * 1024,
    rateLimitPauseMs: 30000,
  });

  // Shared across the whole panel: when any host answers 429, every worker waits.
  const gate = { pauseUntil: 0 };

  function abortError() {
    const e = new Error('Aborted');
    e.name = 'AbortError';
    return e;
  }

  function throwIfAborted(signal) {
    if (signal && signal.aborted) throw abortError();
  }

  function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) return reject(abortError());
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(timer);
        reject(abortError());
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function waitForGate(signal) {
    while (Date.now() < gate.pauseUntil) {
      await sleep(Math.min(500, gate.pauseUntil - Date.now()), signal);
    }
  }

  /**
   * One GET. Returns { ok: true, bytes, ext, mime, width, height } or
   * { ok: false, status, error } with error one of: timeout, network,
   * not-image, too-large, bad-bytes, http.
   */
  async function fetchOnce(url, signal) {
    throwIfAborted(signal);
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctl.abort(), CONFIG.timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        redirect: 'follow',
      });
      if (!res.ok) return { ok: false, status: res.status, error: 'http' };
      const header = res.headers.get('content-type');
      if (!NS.lib.filenames.isAcceptedImageContentType(header)) {
        return { ok: false, status: res.status, error: 'not-image' };
      }
      const declared = Number(res.headers.get('content-length'));
      if (declared > CONFIG.maxBytes) return { ok: false, status: res.status, error: 'too-large' };
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength > CONFIG.maxBytes) return { ok: false, status: res.status, error: 'too-large' };
      const type = NS.lib.filenames.detectImageType(bytes);
      if (!type) return { ok: false, status: res.status, error: 'bad-bytes' };
      const dims = NS.lib.images.readImageDims(bytes);
      return { ok: true, bytes, ext: type.ext, mime: type.mime, width: dims ? dims.width : null, height: dims ? dims.height : null };
    } catch (e) {
      throwIfAborted(signal);
      return { ok: false, status: 0, error: ctl.signal.aborted ? 'timeout' : 'network' };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  /**
   * Tries each candidate URL in order. Retries transient failures (timeout,
   * network, 429, 5xx) with backoff. 403, 404, 410, non-image and oversized
   * responses move straight to the next candidate.
   */
  async function fetchFirstAvailable(urls, signal, hooks) {
    let lastError = 'no-candidates';
    for (const url of urls) {
      for (let attempt = 0; attempt <= CONFIG.retries; attempt++) {
        await waitForGate(signal);
        const r = await fetchOnce(url, signal);
        if (r.ok) return { ok: true, usedUrl: url, ...r };
        lastError = r.error === 'http' ? 'http-' + r.status : r.error;
        if (r.status === 429) {
          gate.pauseUntil = Date.now() + CONFIG.rateLimitPauseMs;
          if (hooks && hooks.onRateLimit) hooks.onRateLimit();
        } else if (r.error !== 'timeout' && r.error !== 'network' && !(r.status >= 500)) {
          break; // permanent for this URL
        }
        if (attempt < CONFIG.retries) {
          await sleep(CONFIG.backoffMs[attempt] || CONFIG.backoffMs[CONFIG.backoffMs.length - 1], signal);
        }
      }
    }
    return { ok: false, error: lastError };
  }

  async function sha256Hex(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Downloads a batch with a fixed-size worker pool. Results keep input order.
   * opts: { signal, candidatesFor(item) -> string[], onStart(item), onRateLimit() }
   * Each result: { item, status: 'done' | 'failed', bytes, ext, mime, sha256,
   *                width, height, usedUrl, error }
   */
  async function fetchBatch(items, opts) {
    const results = new Array(items.length);
    let next = 0;
    async function worker() {
      while (true) {
        throwIfAborted(opts.signal);
        const i = next++;
        if (i >= items.length) return;
        const item = items[i];
        if (opts.onStart) opts.onStart(item);
        const urls = Array.from(new Set(opts.candidatesFor(item).filter(Boolean)));
        const r = await fetchFirstAvailable(urls, opts.signal, { onRateLimit: opts.onRateLimit });
        if (!r.ok) {
          results[i] = { item, status: 'failed', error: r.error };
          continue;
        }
        results[i] = {
          item,
          status: 'done',
          bytes: r.bytes,
          ext: r.ext,
          mime: r.mime,
          usedUrl: r.usedUrl,
          width: r.width,
          height: r.height,
          sha256: await sha256Hex(r.bytes),
          error: null,
        };
      }
    }
    const pool = Math.max(1, Math.min(CONFIG.concurrency, items.length));
    await Promise.all(Array.from({ length: pool }, worker));
    return results;
  }

  NS.downloader = { CONFIG, fetchBatch, fetchOnce, fetchFirstAvailable, sha256Hex, _gate: gate };
  if (typeof module === 'object' && module.exports) module.exports = NS.downloader;
})();
