# Shareable flipbook and spread images — design

Roadmap 2, project 13 (idea #3 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-21, including
installing `pdfjs-dist` (Mozilla's pdf.js) as a runtime dependency loaded only for this export.

## Why

Most of the crew never hold the printed book. They should still be able to flip through it on a phone or send a
favourite spread in a group chat. The app is offline and privacy-first, so the shared version must be a file the
owner sends themselves, not a hosted page.

## Goals

- **Flipbook:** one self-contained `.html` file that opens in any modern browser, on a phone or computer, with no
  internet, and shows the book as a page-turning book: the cover alone, then two-page spreads, then the back cover.
- **Spread images:** one JPEG per spread (cover and back cover alone), zipped, sized for chat apps.
- Both look exactly like the printed book, because they are drawn from the same PDF the app exports.
- QR codes in the book are tappable links in the flipbook.

## Non-goals

- Personal copies (dedications per crew member) and volumes: both outputs are made from the plain copy of the whole
  book. The export screen's copy and volume settings do not apply to them.
- Hosting, uploading, share links, video, sound, page-curl animation.
- Editing anything in the flipbook.

## Anti-goals

- A flipbook that loads anything from the internet or runs anything but its own page-turning script.
- Pictures that differ from the print (missing photos, different fonts, filters not applied).
- pdf.js loaded on startup or for ordinary PDF export: it loads only when one of these two outputs is made.

## Approaches

1. **Render the exported PDF with pdf.js (chosen).** Build the plain copy's PDF with the existing `buildPdf`
   (screen quality), then rasterise each page with `pdfjs-dist` in the page. Pixel-faithful to the print with no second
   drawing path. Cost: a ~1 MB dependency, lazy-loaded and bundled with the app (never fetched from a CDN).
2. **Turn the editor's page view into pictures** (SVG `foreignObject`). No dependency, but fonts, photos and filters must
   be inlined and often come out wrong; the result can differ from the print.
3. **A second, canvas-based drawing path** beside the PDF one. No dependency, but every future change to how the book
   looks would have to be made twice.

## Design

### Where

A new card on the Export screen, **Share without printing**, under the PDF export card, with two buttons:
**Make flipbook** and **Make spread images**, and the line:
`For friends who won't print: a book to flip through in any browser, or pictures of each spread to send in a chat.`
While one runs it shows the same progress bar and Cancel as the PDF export; the PDF buttons are disabled meanwhile,
and vice versa. When done it says what was made and its size, e.g. `Flipbook made: Ladakh 2026 - flipbook.html
(8.4 MB)`.

Files go where PDFs go: into `exports/` when the trip folder is writable, otherwise downloaded.

### Pipeline (both outputs)

1. `buildPdf(book, { quality: 'screen', … }, deps, null, { pages: pagesForCopy(book, null) })` — the plain copy,
   whole book, padded to a multiple of 4 as for print. Missing photos are reported as the PDF export reports them.
2. Load `pdfjs-dist` (dynamic `import`), with its worker served from the app's own origin (`worker-src 'self' blob:`
   already allows it). Open the PDF bytes.
3. Render each page to a canvas at a scale where the **trim** width is `PAGE_PX` pixels, then crop away the bleed so
   only the trim area remains.
4. Group pages into spreads by `pageSide`: index 0 (cover) alone; then `[1, 2]`, `[3, 4]`, …; the last page (the back
   cover) alone. A spread image is the two pages side by side with no gap.
5. Encode each spread as JPEG at quality 0.82.

`PAGE_PX = 1000` (a spread is 2000 px wide; enough for a phone screen and chat apps, which downscale anyway).

### The flipbook file

- Name: `fileNameFor(book.title, null, 'html', ' - flipbook')`.
- A single HTML document with a meta CSP:
  `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'`.
- Each spread is an `<img>` with a `data:image/jpeg;base64,…` source and `alt` text (`Cover`, `Pages 2–3`,
  `Back cover`). The book title (HTML-escaped) is the `<title>` and a small heading.
- Controls: Previous / Next buttons, Left/Right arrow keys, swipe on touch screens, and a counter
  (`Cover`, `Pages 2–3 of 48`, `Back cover`). The cover and back cover show at single-page width, centred.
- Layout fits the viewport (the spread scales to the window, keeps its aspect ratio; no scrolling on a phone in
  landscape or portrait).
- **QR links:** for every `qr` element on a page, an invisible `<a href="<url>" target="_blank" rel="noopener
  noreferrer">` is laid over its card (position and size as percentages of the spread, from the element's rotated
  bounds within the trim). Only links that pass `cleanQrLink` are written; `href` and attributes are escaped.
- No other script, no external resources, no storage, no analytics.

### Spread images

- A zip named `fileNameFor(book.title, null, 'zip', ' - spreads')` holding `01 Cover.jpg`, `02 Pages 2-3.jpg`, …,
  `NN Back cover.jpg` (two-digit numbers, three when there are 100 or more files).
- Built with the existing `fflate` zip helper (stored, not deflated: JPEGs don't shrink).

### Progress and cancel

Progress counts PDF pages drawn, then pages rendered (total = 2 × page count). Cancel stops at the next page; nothing
is written.

## Testing

- Unit: spread grouping; the flipbook HTML builder (CSP present, title escaped, one image per spread with alt text, QR
  link boxes and escaping, a bad link left out, no `http` resource URLs other than QR hrefs); zip file names.
- Unit: cropping maths (bleed removed, `PAGE_PX` wide pages).
- Playwright: make a flipbook from the sample book, open the downloaded file via `file://`, check the counter, turn
  pages with the button and arrow key, check the image count; make spread images and check the zip holds the right
  number of JPEGs, each 2000 px wide (1000 for cover and back), read with `sharp`.

## Left to the builder

- How pdf.js is imported and its worker wired in Vite.
- The flipbook's exact CSS and transition (a simple slide or fade is fine).
- Whether rendering happens on the main thread or a worker (main thread with pdf.js's own worker is expected).

## Calls after the builder check

- **Works without scripts too.** The flipbook's plain HTML shows every spread stacked top to bottom, each scaled to the
  window width, so it still reads in a mail or chat preview that blocks scripts. When the script runs it switches to the
  one-spread-at-a-time flipbook view. The card adds: `Send the flipbook as a file; your friends open it in a browser.`
  The Playwright test also opens it with JavaScript disabled and finds every spread image.
- **Size target 20 MB.** The HTML is built from Blob parts, not one big string. If the finished flipbook is over
  20 MB, the spreads are re-encoded once at JPEG quality 0.7, then (if still over) once more with `PAGE_PX = 800`.
  If it is still over 20 MB, the done line adds: `It's over 20 MB, so some chat apps won't send it; the spread images
  are smaller to share.` Spread images always use the full settings (1000 px pages, quality 0.82).
- **pdf.js version.** The builder pins the newest `pdfjs-dist` release whose standard (non-legacy) build works in the
  app's Playwright Chromium; the app already needs a modern desktop browser for folder access. The flipbook's own
  script is plain ES2017 with pointer and touch events, so it runs on any phone browser of the last several years.
- **Spread grouping is by page side only.** Index 0 shows alone; after that, each left page (odd index) pairs with the
  next right page (even index); a left page with nothing after it shows alone. Page kinds don't matter, so a book
  without a back cover or with one page still works (labels: `Cover` for index 0 when it is a cover, `Back cover` for a
  lone last page that is a back page, otherwise `Page N` / `Pages N–M`).
- **No seam gap, no animation across the seam.** A spread is one image, so panorama halves stay joined; the flipbook
  swaps whole spreads with a short fade.
- **Always screen quality, whatever the PDF card says;** both buttons work without folder access (the file is
  downloaded).
- **QR link box** is the axis-aligned bounds of the whole rotated card (code and caption), within the trim.
- Small calls left to the builder: exporting the zip helper from `export.ts` for reuse, freeing pdf.js pages and
  canvases after each page, and the worker wiring.

## Calls after the final review (2026-12-21)

- **One drawing pass, honest progress.** Each spread is drawn by pdf.js once. For the flipbook it is encoded at all
  three settings in that pass (1000 px pages at 0.82, 1000 px at 0.7, 800 px at 0.7 from a downscaled copy); after the
  pass the first set whose flipbook is at most 20 MB is used and the others are dropped. The progress bar counts the
  single pass; there are no later passes.
- **Older browsers.** The app uses pdf.js's legacy build (`pdfjs-dist/legacy/…`) and its legacy worker, so making a
  flipbook works in older Firefox and Safari, not only the newest Chrome. That build still calls
  `Promise.withResolvers`, which Firefox before 121 and Safari before 17.4 lack, so the app adds a stand-in where it is
  missing (`src/platform/oldBrowsers.ts`), in the page and, through the app's own worker file
  (`src/platform/pdfjsWorker.ts`), in pdf.js's worker. The app starts that worker itself and ends it when the renderer
  is destroyed or the PDF does not open. Checked in Firefox 115 ESR (2026-12-22); older Safari has not been tried.
- **Messages in the card.** A share's errors and its cancel notice show inside the Share card: `Making the flipbook
  failed: <reason>` / `Making the spread images failed: <reason>`, and `Cancelled. Nothing was made.`
- **Over-size note** becomes: `It's over 20 MB, so some chat apps won't send it; send the spread images a few at a
  time instead.`
- **Flipbook CSP hardened:** `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src
  'sha256-<hash of the inline script>'; base-uri 'none'; form-action 'none'` (the hash is computed from the fixed
  script text and checked by a test).
- pdf.js's loading task is destroyed when opening the PDF fails.
