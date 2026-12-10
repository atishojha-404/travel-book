# Travel Book

Turn a folder of trip photos into an editable, diary-style photo book, and export print-ready
PDFs: one copy per person, each with their own dedication page.

It is a static website that runs entirely in your browser.

## Privacy

Your photos never leave your computer. The app is just files served by a web page, and it only
ever fetches its own files (fonts, stickers, the HEIC and text-shaping WebAssembly), never anything
from another site, and nothing is uploaded anywhere. As a second line of defence, the built site's page
carries a Content-Security-Policy that has the browser block requests to other sites. It is set in the
page itself (GitHub Pages cannot send it as a header), so it covers the page but not the background
workers that decode photos and build PDFs; those only ever load the app's own files. The dev server
(`npm run dev`) leaves it out. The book is
saved as `travelbook.json` in your trip folder (and, as a backup, in your browser's own storage).

## Browser support

- **Chrome, Edge and other Chromium browsers:** everything works. The app can write into your
  trip folder (File System Access API): `travelbook.json` is saved there, and PDFs go to
  `<trip>/exports/`.
- **Firefox and Safari:** the folder is opened read-only. Save downloads `travelbook.json`, and
  the PDFs download (several at once come as one `.zip`).

## How to use

1. **Open trip folder** and choose the folder with your photos (JPG, PNG, HEIC and DNG previews).
2. **Pick**: the app suggests the best photos (sharp, well exposed, no near-duplicates). Toggle
   photos, move the target slider, and fix camera clock offsets if a camera was off.
3. **Crew**: add everyone on the trip, with an optional nickname, face photo and a personal
   dedication note. Each person gets their own dedication page in their copy.
4. **Build book**, then edit: drag, resize and rotate photos; edit captions and text; add stickers,
   stamps and tape; undo/redo. Save with the Save button or Ctrl+S (autosave also runs).
5. **Export**: choose the quality and whether to make one PDF per person and/or a plain copy.

## Printing tips

- Page sizes: A4, A5 (portrait or landscape), 8 in, 10 in and 12 in square, or a custom size.
  Ask your print shop which they offer for photo books before you choose.
- **Bleed** is 3 mm by default: each PDF page is the trim size plus bleed on every side, with the
  TrimBox and BleedBox set, so the shop can cut cleanly. Keep important content inside the
  **safe zone** (5 mm from the edge, 15 mm from the binding edge); the editor shows both.
- The page count is padded to a **multiple of 4**, as printers fold sheets of four pages.
  Page 1 is a right-hand page.
- **Print** quality resamples photos to 300 dpi at the printed size (never upscaled past the
  original pixels) at high JPEG quality. **Screen** quality uses 150 dpi: much smaller files for
  sharing on a phone, not for printing. PDFs are sRGB.
- Send the print shop the PDF as is. Text is drawn as vector outlines, so no fonts need to be
  embedded and Devanagari and other scripts print correctly.

### Screen and PDF

The editor and the PDF use the same fonts, sizes and positions, but a few things differ:

- Drop shadows under photos and the gloss on tape are drawn on screen only; the PDF is flat.
- Line breaks: the screen may also break a long caption after a hyphen, while the PDF breaks only
  at spaces (or inside a word too long for the line), so a hyphenated caption can wrap differently.
- Vertical text position can differ by a fraction of a millimetre in Chrome on Windows, which uses
  different font metrics from the PDF.

Check the exported PDF before you send it to the printer.

## Editing later

Everything lives in `travelbook.json` in the trip folder. Open the same folder again and choose
"Continue where you left off". If you moved or renamed photos, the app relinks them by name,
size and date, and tells you about any it could not find (they show as placeholders). To share a
book, send a friend `travelbook.json` and they open it together with their copy of the photos.

## Development

```
npm install
npm run dev      # start the dev server
npm test         # unit tests (vitest)
npm run build    # type-check and production build
npm run e2e      # browser tests (Playwright); first run: npx playwright install chromium
npm run check    # type-check + unit tests + e2e: run this before committing
```

`tests/fixtures/make-trip.ts` regenerates the synthetic fixture trip. The e2e suite also builds
the site with `VITE_BASE=/travel-book/` and runs the whole journey from that sub-path, as GitHub
Pages serves it.

## Deploying to GitHub Pages

The workflow `.github/workflows/pages.yml` builds and publishes the site. To use it:

1. Create a repository on GitHub and push this code to its `main` branch.
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push to `main` (or run the workflow by hand); the site appears at
   `https://<you>.github.io/<repository>/`.

The build sets `VITE_BASE` from the repository name; a local `npm run build` works at `/`.

## Credits and licences

Travel Book is licensed under the [MIT License](LICENSE). It builds on:

| Component | Licence | Notes |
| --- | --- | --- |
| [libheif-js](https://github.com/catdad-experiments/libheif-js), with [libheif](https://github.com/strukturag/libheif) and libde265 | LGPL-3.0 | Decodes HEIC photos. Loaded only when a HEIC photo is opened, from separate files rather than the main app script: the WebAssembly (`assets/libheif-*.wasm`) and its JavaScript glue (`assets/heic-*.js`). Rebuild with another `libheif-js` version to replace them. Licence text and source links: [`public/licenses/LGPL-3.0.txt`](public/licenses/LGPL-3.0.txt), [`public/licenses/SOURCES.txt`](public/licenses/SOURCES.txt). |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT | Writes the PDFs. |
| [harfbuzzjs](https://github.com/harfbuzz/harfbuzzjs) (HarfBuzz) | MIT (HarfBuzz: "Old MIT") | Shapes text, including Devanagari. |
| [exifr](https://github.com/MikeKovarik/exifr) | MIT | Reads photo dates and orientation. |
| [fflate](https://github.com/101arrowz/fflate) | MIT | Builds the `.zip` download. |
| [idb-keyval](https://github.com/jakearchibald/idb-keyval) | Apache-2.0 | Browser-side autosave. |
| [React](https://react.dev) | MIT | User interface. |
| [Twemoji](https://github.com/jdecked/twemoji) graphics | CC-BY 4.0 | Stickers. |
| [Caveat](https://fonts.google.com/specimen/Caveat) and [Kalam](https://fonts.google.com/specimen/Kalam) | SIL OFL 1.1 | Handwriting fonts. |
| [Special Elite](https://fonts.google.com/specimen/Special+Elite) | Apache-2.0 | Stamp font. |
| [pillow-heif](https://github.com/bigcat88/pillow_heif) test image | BSD-3-Clause | One HEIC test fixture. |

Sticker attribution: emoji graphics © 2019-present Twitter, Inc. and other contributors, and
© 2024-present jdecked and other contributors, licensed under
[CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/); unmodified.
The app links to the same credits (`public/licenses/THIRD-PARTY.md`) from "Credits & licences" (start screen and editor navigation).
Details: `public/stickers/CREDITS.md`, `public/fonts/CREDITS.md`, `tests/fixtures/CREDITS.md`.
