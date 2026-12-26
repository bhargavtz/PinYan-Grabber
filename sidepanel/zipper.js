/*
 * Builds ZIP parts (STORE, JSZip) and saves them with chrome.downloads.
 * One part is open at a time: it is generated, saved and released before the
 * next part starts. Cancel discards the open part.
 */
(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  const NS = root.PinYan || (root.PinYan = {});

  const MANIFEST_HEADERS = [
    'file', 'original url', 'used url', 'source page', 'title', 'width', 'height',
    'bytes', 'sha256', 'status', 'error',
  ];
  const SAVE_TIMEOUT_MS = 10 * 60 * 1000;

  /** Saves a Blob through chrome.downloads and resolves when Chrome reports completion. */
  async function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    try {
      const id = await chrome.downloads.download({ url, filename, saveAs: false, conflictAction: 'uniquify' });
      await waitForDownload(id);
    } finally {
      // Revoked only after the download finished (or failed): Chrome reads the URL until then.
      URL.revokeObjectURL(url);
    }
  }

  function waitForDownload(id) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (state) => {
        if (settled) return;
        settled = true;
        chrome.downloads.onChanged.removeListener(listener);
        clearTimeout(timer);
        if (state === 'complete') resolve();
        else reject(new Error('Download ' + (state || 'did not finish')));
      };
      const timer = setTimeout(() => finish('timed out'), SAVE_TIMEOUT_MS);
      function listener(delta) {
        if (delta.id !== id || !delta.state) return;
        if (delta.state.current === 'complete') finish('complete');
        if (delta.state.current === 'interrupted') finish('interrupted');
      }
      chrome.downloads.onChanged.addListener(listener);
      // The download may have finished before the listener was attached.
      chrome.downloads.search({ id }).then((found) => {
        const state = found && found[0] && found[0].state;
        if (state === 'complete') finish('complete');
        else if (state === 'interrupted') finish('interrupted');
      }).catch(() => {});
    });
  }

  /** Text export (CSV or TXT) through the same save path. */
  async function saveText(text, filename, mime) {
    const blob = new Blob([text], { type: mime });
    await saveBlob(blob, filename);
  }

  /**
   * Runs a download job.
   * job: {
   *   items, site, query, signal,
   *   indexOf(item) -> number (stable file number),
   *   candidatesFor(item) -> string[],
   *   onStatus(item, patch), onProgress({ done, failed, total }),
   *   onPart(info), onRateLimit(), now (optional Date factory),
   *   makeZip (optional, for tests) }
   * Returns { saved, failed, parts, cancelled }.
   */
  async function runZipJob(job) {
    const downloader = NS.downloader;
    const csv = NS.lib.csv;
    const dedupe = NS.lib.dedupe;
    const filenames = NS.lib.filenames;
    const makeZip = job.makeZip || (() => new JSZip());
    const now = job.now || (() => new Date());
    const batchSize = downloader.CONFIG.concurrency * 4;
    const total = job.items.length;
    const seenHashes = new Set();
    const settled = new Set();
    const stats = { done: 0, failed: 0, skipped: 0 };
    const parts = [];
    const failed = [];
    let part = null;
    let partNumber = 0;

    const progress = () => job.onProgress({ done: stats.done, failed: stats.failed, total });

    /** Cancel: the open part is never written, so its items go back to "found". */
    function discardPart() {
      if (!part) return;
      for (const entry of part.entries) {
        stats.done -= 1;
        job.onStatus(entry.item, { status: 'found', error: null });
      }
      part = null;
      progress();
    }

    function newPart() {
      partNumber += 1;
      return { n: partNumber, zip: makeZip(), count: 0, bytes: 0, rows: [], entries: [] };
    }

    async function flush() {
      if (!part || part.count === 0) return;
      const current = part;
      part = null;
      const manifest = csv.withBom(csv.toCsv(MANIFEST_HEADERS, current.rows));
      current.zip.file('manifest.csv', manifest);
      const filename = filenames.buildZipName(job.site, job.query, now(), current.n);
      try {
        const blob = await current.zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' });
        await saveBlob(blob, filename);
        parts.push({ filename, count: current.count, bytes: current.bytes });
        if (job.onPart) job.onPart({ filename, count: current.count, bytes: current.bytes });
      } catch (e) {
        for (const entry of current.entries) {
          stats.done -= 1;
          stats.failed += 1;
          failed.push(entry.item);
          job.onStatus(entry.item, { status: 'failed', error: 'save failed: ' + e.message });
          settled.add(entry.item.id);
        }
        progress();
      }
    }

    const queue = dedupe.dedupeBy(job.items, (i) => i.id);
    let cancelled = false;
    try {
      for (let start = 0; start < queue.length; start += batchSize) {
        if (job.signal.aborted) break;
        const batch = queue.slice(start, start + batchSize);
        const results = await downloader.fetchBatch(batch, {
          signal: job.signal,
          candidatesFor: job.candidatesFor,
          onStart: (item) => job.onStatus(item, { status: 'downloading', error: null }),
          onRateLimit: job.onRateLimit,
        });
        for (const r of results) {
          if (job.signal.aborted) break;
          settled.add(r.item.id);
          if (r.status === 'failed') {
            stats.failed += 1;
            failed.push(r.item);
            job.onStatus(r.item, { status: 'failed', error: r.error });
            progress();
            continue;
          }
          if (seenHashes.has(r.sha256)) {
            stats.skipped += 1;
            job.onStatus(r.item, { status: 'skipped', error: 'duplicate image (same SHA-256 as an earlier file)', sha256: r.sha256 });
            progress();
            continue;
          }
          seenHashes.add(r.sha256);
          const size = r.bytes.byteLength;
          if (part && !dedupe.canJoinPart(part, size)) await flush();
          if (!part) part = newPart();

          const index = job.indexOf(r.item);
          const name = filenames.buildImageName(job.site, job.query, index, r.ext);
          part.zip.file(name, r.bytes, { binary: true });
          part.count += 1;
          part.bytes += size;
          part.entries.push({ item: r.item });
          part.rows.push([
            name, r.item.originalUrl, r.usedUrl, r.item.sourcePage || '', r.item.title || '',
            r.width || '', r.height || '', size, r.sha256, 'done', '',
          ]);
          stats.done += 1;
          job.onStatus(r.item, { status: 'done', error: null, width: r.width, height: r.height, sha256: r.sha256, bytes: size });
          progress();
        }
      }
      if (job.signal.aborted) {
        cancelled = true;
        discardPart();
      } else if (part) {
        await flush();
      }
    } catch (e) {
      if (e && e.name === 'AbortError') {
        cancelled = true;
        discardPart();
      } else {
        throw e;
      }
    } finally {
      // Items that were never settled go back to "found" so they can be retried.
      for (const item of queue) {
        if (!settled.has(item.id)) job.onStatus(item, { status: 'found', error: null });
      }
    }
    return { saved: parts.length, parts, failed, stats, cancelled };
  }

  NS.zipper = { runZipJob, saveBlob, saveText, MANIFEST_HEADERS };
  if (typeof module === 'object' && module.exports) module.exports = NS.zipper;
})();
