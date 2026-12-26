# PinYan Grabber

A personal Chrome extension (Manifest V3) that collects images from the Pinterest or Yandex Images page you are viewing, shows them in a grid, and downloads the ones you pick as ZIP files.

- No backend, no account, no analytics, no telemetry, no remote code, no AI API.
- The only network requests are the ones the site makes itself and the image downloads.
- Plain HTML, CSS and JavaScript. No framework, no bundler. JSZip 3.10.2 is vendored in `vendor/` (MIT, see `vendor/JSZIP-LICENSE.md`).

## Status

| Area | Status |
| --- | --- |
| Pure logic in `lib/` (URLs, filenames, image sniffing, CSV, dedupe, chunking) | Tested with `node --test` |
| Adapters (Pinterest, Yandex) on saved fixtures | Tested with `node --test` (fixtures are trimmed live markup, see below) |
| Download queue and ZIP pipeline | Tested in Node with stubbed `fetch` and `chrome.downloads` |
| Pinterest CDN upgrade chain | Checked on the live site: `i.pinimg.com/originals/…` returned 200 for a thumbnail hash |
| Extension loaded in Chrome, content script, side panel, real downloads, Stop/Cancel timing | **Not tested.** No browser run of the unpacked extension was done. |
| 20+ real images collected from Pinterest | **Not achieved**: a logged-in session showed 12 pin cards and their original URLs resolve, but no full run through the extension was done (see "Live check results") |

## Install (unpacked)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this project folder (the one containing `manifest.json`).
3. Pin the extension. Clicking its icon opens the side panel.

Requires Chrome 116 or later (`minimum_chrome_version`).

## Use

1. Open a Pinterest search, board or pin page, or a Yandex Images results page in the current tab.
2. Click the extension icon. The side panel shows the site, the keyword or board name, and a live count.
3. Set a limit (default 500, max 5,000) and a scroll speed. Press **Start**. The page scrolls and the count rises.
4. Press **Stop**, or the run stops at the limit, at the end of the results, or when the page shows a CAPTCHA or login wall. Collected items are kept.
5. Filter (min width, min height, orientation, title text) and select images. Use **All**, **None**, **Invert**, or shift-click a range.
6. Press **Download ZIP**. Progress and a Cancel button appear. Files are saved as one or more ZIP parts.
7. Failed items are listed with a reason. **Retry failed** tries them again.

Other actions:

- **Export CSV** writes all collected items (UTF-8 with BOM).
- **Export TXT** writes original URLs: the selected items, or all items if nothing is selected.
- **Clear** removes the list after a confirmation.
- Closing the side panel stops a download in progress.
- Starting a run on a different keyword or board asks before replacing the current list.

### Output

- ZIP: `pinyan_{site}_{query}_{YYYYMMDD-HHmm}_part{n}.zip`, STORE (no compression), at most 200 files or 300 MB per part.
- Each ZIP contains `manifest.csv` (file, original URL, used URL, source page, title, width, height, bytes, sha256, status, error).
- Image files: `{site}_{query}_{0001}.{ext}`. The number is the item's position in the list.
- Names keep letters of any script (including combining marks, so Gujarati works), digits, `-` and `_`. Everything else becomes `_`. Names are capped at 80 characters, and Windows reserved names get a `_` prefix.

## Permissions and why

| Permission | Why |
| --- | --- |
| `sidePanel` | The UI runs in Chrome's side panel. |
| `downloads` | Saves the ZIP and CSV/TXT files. |
| `storage` | Keeps settings and item metadata (never image bytes) so the last session comes back. |
| Host permissions: `*.pinterest.com`, `*.pinimg.com` | Read pin pages and fetch Pinterest images. |
| Host permissions: `*.yandex.com`, `*.yandex.ru`, `*.yandex.by`, `*.yandex.kz`, `*.yandex.uz`, `*.yandex.com.tr`, `*.ya.ru`, `avatars.mds.yandex.net` | Read Yandex result pages and fetch Yandex thumbnails. `avatars.mds.yandex.net` was added after it was confirmed as the thumbnail host on the live page. |
| Optional host permission: `<all_urls>` | Yandex originals are hosted on arbitrary third-party sites, so they need this. It is requested only when you press **Download ZIP** or **Retry failed** for a Yandex page, and the request is made directly in the click handler. If you deny it, the download continues with thumbnails only and the panel says so. |

Image requests are made with `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`, so no cookies or page URLs are sent.

## Limits and known behaviour

- **Pinterest without login.** Pinterest shows a login dialog to anonymous visitors, and it rate-limits anonymous search (HTTP 429). Results may be empty or stop early. This tool does not log in for you, does not bypass limits, and does not solve CAPTCHAs. Handle the tab yourself, then start again.
- **Unknown sizes.** Pinterest pages do not expose the original size, so items show "size ?" until downloaded. The size is re-checked from the image header after download. Yandex result pages did not expose sizes in the places checked, so they also show "size ?".
- **Cap.** 5,000 items per list. The panel says so when the cap is reached.
- **File size.** Files over 50 MB are skipped.
- **Downloads.** Concurrency 5, 20 s timeout per request, 2 retries with backoff (800 ms, 2 s) for timeouts, network errors, 429 and 5xx. On 429 all downloads pause for 30 s.
- **SVG** and any response whose bytes are not JPEG, PNG, GIF or WebP are refused.
- **Duplicates.** Items are deduped by URL during collection and by SHA-256 after download.

## Decisions made without asking

- A 403, 404, 410, non-image or oversized response moves to the next candidate URL straight away. Only transient failures are retried.
- The Pinterest login dialog does not stop a run by itself. A run stops when the no-progress rule fires (5 steps with no new item and no height growth) or when a CAPTCHA selector or CAPTCHA text is found.
- Yandex `sourcePage` is the origin of the image host (for example `https://doba.ua/`), because the host page of the image was not available on the result page.
- Export CSV covers the whole list. Export TXT covers the selection and falls back to the whole list.
- "Show more" is not implemented. No such button was seen on the pages checked.
- A small extra file, `lib/images.js`, reads image dimensions from headers. It is not in the original file list.

## Spec differences found on the live sites

1. **Pinterest CDN path.** `i.pinimg.com` serves `/originals/`, `/736x/`, `/564x/` and `/236x/` for the same hash. For the hash checked, `originals` returned `image/jpeg` with status 200.
2. **Pinterest markup.** Anonymous pages render a login dialog. Card markup was partly visible (two `a[href*="/pin/"]` links) but the grid was empty while rate-limited, so card-level selectors are only partly verified.
3. **Yandex result links.** Result links carry `img_url` (single-encoded) and the thumbnail is on `avatars.mds.yandex.net`. No width or height was found in the result markup, so Yandex items have unknown sizes until download.
4. **Yandex embedded JSON and preview "open original" link.** Not verified on the live page, so they are not used. The spec says to use only sources that exist.
5. **`<all_urls>` and Chrome.** Consistent with the spec, but not tested in Chrome, so the permission prompt flow is unverified.

## Fixing broken selectors

All selectors and timings are in `content/config.js`. Nothing else needs to change for a markup change.

| Key | Used for |
| --- | --- |
| `pinterest.cardLink` | Pin card links (`a[href*="/pin/"]`) |
| `pinterest.cardImage` | Image inside a card |
| `pinterest.videoMarkers`, `pinterest.skipMarkers` | Video cards, avatars, promoted cards |
| `pinterest.blockedSelectors`, `pinterest.blockedText` | CAPTCHA detection |
| `yandex.resultLink` | Result links with `img_url` |
| `yandex.resultImage` | Thumbnail inside a result link |
| `yandex.blockedSelectors`, `yandex.blockedText` | CAPTCHA detection |
| `timings.*` | Scroll fraction, idle steps, batch and debounce intervals, delays per speed |

To repair: open the page in Chrome, use DevTools to find the new card or image element, update the matching key, then reload the extension at `chrome://extensions`. If a page has images but none can be read, the panel shows **Site layout may have changed** with a **Copy debug info** button. The debug info has selector hit counts and page kind, with no image URLs, usernames or search terms.

## Security and privacy

- Page data is written with `textContent` or as DOM values only. No `innerHTML` with page data, no `eval`, no inline scripts.
- Only `http` and `https` URLs are accepted. `data:`, `file:`, `javascript:`, URLs with credentials, and local or private network hosts (localhost, `.local`, RFC 1918, loopback, link-local) are rejected.
- Messages are accepted only from this extension's own pages (for the side panel) or from the content script's extension context (for the panel). Each run carries a `runId`, and stale messages are ignored.
- The extension stops a run when the tab navigates, reloads or closes, and keeps the items collected so far.

## Tests

```bash
npm test
```

`node --test` runs 49 tests in `tests/`:

- `urls.test.js`: scheme and private-host rejection, Pinterest upgrade chain (order, extension variants, duplicates), `img_url` parsing (single-encoded, double-encoded, plus signs, missing, malformed), canonical URL, stable ids.
- `filenames.test.js`: sanitizing (Gujarati, Cyrillic, emoji, reserved names, path characters, 80-character limit), image and ZIP names, Content-Type check, magic bytes, dimension reading for PNG, GIF, JPEG, WebP.
- `csv.test.js`: escaping, formula-prefix protection, BOM, TXT output.
- `dedupe.test.js`: dedupe by key, chunk boundaries at 200 files and 300 MB, oversized single file.
- `adapters.test.js`: host matching, query extraction, both adapters on `tests/fixtures/`.
- `downloader.test.js`: fallback on 404 without retry, HTML refused by content type and by bytes, input order, SHA-256, abort.
- `zipper.test.js`: one-part ZIP with `manifest.csv` (BOM), STORE method in the central directory, file names, duplicate skipping, cancel returning items to "found".

The adapter fixtures use the live URLs observed on 2026-12-26, but the card markup around them was simplified by hand, so they are not verbatim page saves. The test helper that reads fixture markup is a small regex, used only in tests.

## Manual checklist (not yet run)

Run each item in Chrome with the unpacked extension and record the result.

- [ ] Pinterest search, 20 images: collected, grid shows thumbnails, downloads open and are full size.
- [ ] Pinterest search, 500 images: the count rises smoothly and the grid stays responsive.
- [ ] Pinterest board and pin pages: items collected or a clear message shown.
- [ ] Yandex Images, 20 images, permission **allowed**: originals downloaded where the host allows them.
- [ ] Yandex Images, 20 images, permission **denied**: thumbnails only, with the notice shown.
- [ ] Stop midway: stops within 2 s, items kept.
- [ ] Cancel a download: stops within 2 s, unfinished part discarded, finished parts kept.
- [ ] Offline: a clear error, no crash.
- [ ] Close the tab midway: run stops, items kept.
- [ ] Reload a tab opened before install: "Reload this tab" appears and works.
- [ ] Close the side panel during a download: the download stops.
- [ ] Reopen the panel: the last session is restored.
- [ ] Light and dark themes follow the system setting.

## Live check results (2026-12-26)

- Pinterest, anonymous search for "sunset beach": the page showed a login dialog and "We couldn't find any Pins", with HTTP 429 responses. No 20-item collection was possible.
- Pinterest, logged-in session (user signed in manually in the in-app browser), search for "sunset beach", 2026-12-26: 12 distinct pin cards with `474x` thumbnails, no login dialog. For 5 of them, `originals/<stem>.jpg` returned 200 `image/jpeg` for 4 and `originals/<stem>.png` returned 200 for 1; a missing variant returns 403, so the extension-variant fallback is needed. The full 20-item run through the extension itself was not done.
- Pinterest CDN: `https://i.pinimg.com/originals/54/22/a4/5422a400a2347ad862a2d76fb1c41e6b.jpg` returned HTTP 200 with `image/jpeg`, and so did the `736x`, `564x` and `236x` variants of the same hash.
- Yandex Images, "sunset beach": result links with `img_url` were present and thumbnails were on `avatars.mds.yandex.net`. Downloading originals from the page was not tested.

## Project layout

```
manifest.json
background/service-worker.js     opens the side panel, install defaults
content/config.js                every selector and timing value
content/namespace.js             shared namespace (PinYan)
content/adapters/pinterest.js    Pinterest cards -> items
content/adapters/yandex.js       Yandex results -> items
content/scroller.js              auto-scroll, MutationObserver, stop reasons
content/main.js                  message handling and adapter choice
sidepanel/panel.html|css|js      UI state and events
sidepanel/grid.js                chunked thumbnail grid
sidepanel/downloader.js          fetch queue, timeouts, retries, sniffing, SHA-256
sidepanel/zipper.js              ZIP parts (STORE), manifest, chrome.downloads
lib/urls.js, filenames.js, images.js, csv.js, dedupe.js   pure logic (Node-testable)
vendor/jszip.min.js              JSZip 3.10.2
icons/                           generated placeholder icons
tests/                           node --test suites and fixtures
```

Lib files work in the browser (`PinYan.lib.*`) and in Node (`module.exports`).
