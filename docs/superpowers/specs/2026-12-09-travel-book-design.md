# Travel Book — design

Date: 2026-12-09
Status: approved 2026-12-09

## Why

The owner has photos from ~20 trips, each now in its own folder on an external drive
(e.g. `example/2024-11 Goa`, `example/Mountain trek`). They want a printed travel book for
each trip as a keepsake: the best photos, captions, a page naming everyone who
came, and a personal copy for each of those people. They want to be able to edit
a book later (add/remove photos, change text), to give the tool to friends for
their own trips, and later to publish it publicly on their GitHub.

Success: the owner opens a trip folder, gets a good first draft of a book in minutes,
tweaks it, and hands a print shop PDFs that print correctly — one copy per
person with their own dedication page.

## Goals

- Free, browser-only web app, hosted on GitHub Pages. Friends use it via a link.
- Works on a trip folder on the user's own disk. Photos never leave the computer
  (except optional AI captions, off by default, see below).
- Suggests the best photos automatically; the user has the final say.
- Diary/scrapbook look by default, with stickers, tape, stamps and handwritten
  captions that the user can add, move, rotate, resize and delete.
- Cover, crew page, per-person dedication page.
- Print-ready PDF export with configurable page size and bleed.
- Editable later: the book is saved as a project file and can be reopened.

## Non-goals (v1)

- Videos (ignored; maybe a single frame later).
- Accounts, servers, cloud storage, sharing/collaboration inside the app.
- Automatic place names from GPS (would send locations to an outside service).
  The user types the trip title and any place names.
- Ordering prints from inside the app.
- Mobile phones as the editing device (desktop Chrome/Edge is the target).

## Anti-goals (failure even if it "works")

- Uploading anyone's photos anywhere without them explicitly switching it on.
- A PDF a print shop rejects: low-resolution images, text or faces cut off at
  the trim, missing bleed, fonts not embedded.
- Losing the user's edits (crash, closed tab, browser memory blow-up).
- Choking on a large trip (over 1,000 media files, ~19 GB, many HEIC).

## Constraints

- Browser-only (decided). Folder access uses the File System Access API
  (`showDirectoryPicker`, read/write), so full features need Chrome or Edge.
  Other browsers: read-only folder via `<input webkitdirectory>`, project file
  saved by download instead of into the folder.
- Photo formats in the real data: JPG, HEIC (~25%), DNG, PNG. HEIC must decode
  in the browser (WASM decoder). DNG: use its embedded preview JPEG; if none,
  skip the file.
- Memory: never hold more than thumbnails plus a handful of full-size images at
  once. Full-resolution images are decoded one at a time during export.
- Captions should read well; the author knows stories the app cannot.

## Approaches considered

1. **Browser-only static app on GitHub Pages** — *chosen.* No install, no
   hosting cost, photos stay local. Trade-off: folder access best in
   Chrome/Edge; large trips need careful memory handling.
2. **Local app (small server on the user's machine + web UI).** Most robust for
   huge folders and HEIC, but every friend must install it. Rejected: loses the
   "just send a link" ease.
3. **Hosted service with uploads.** Rejected: hosting cost, stores private photos
   on a server, no benefit over 1.

Style: **Travel diary** is the default theme (chosen by the owner from mockups,
"select as you think"). **Classic** and **Magazine** are alternative themes,
switchable per book. Themes only change styling and default layouts; the book
content is the same.

## The decided parts

### Workflow

1. **Open trip folder.** App lists media files, reads EXIF (date, GPS,
   orientation), makes thumbnails in a worker. If the folder already has a
   project file, it opens that instead (see Saving).
2. **Auto-pick.** App scores photos and proposes a selection (below). User sees
   all photos grouped by day, picked ones highlighted; toggles any in/out.
3. **Auto-layout.** App builds a draft book: cover → crew page → dedication
   page (placeholder) → one or more pages per day → back page.
4. **Edit.** Page-by-page editor: move/resize/rotate photos, swap a photo,
   change layout, edit captions, add/remove pages, add stickers.
5. **Crew & dedications.** Enter each person: name, optional nickname, photo
   (pick a photo + crop to face), optional personal note for their dedication.
6. **Export.** Settings: page size, bleed, quality. Exports one PDF per crew
   member plus one plain copy (dedication page reads "This book belongs to the
   crew" or similar, editable).

### Photo auto-pick

Runs locally on downscaled copies (~256 px) in a Web Worker:
- Sharpness (variance of Laplacian) — drop blurry shots.
- Exposure (mean brightness, clipped highlights/shadows) — drop very dark/blown.
- Near-duplicates (perceptual hash, plus capture time within a few seconds) —
  keep the best of each burst.
- Skip screenshots and tiny images (by dimensions/aspect/missing EXIF camera).
- Spread: target ~6–10 photos per day, scaled to how many good photos that day
  has; prefer variety of capture times across the day.
The target count is a slider. Picks are suggestions only.

### Book content model

A book is data, not pixels:
- Book: title, date range, theme, page size, bleed, crew list, pages.
- Page: type (cover / crew / dedication / content / back), background, list of
  elements.
- Element: photo (file reference, crop, frame style e.g. polaroid), text
  (string, font, size, colour), sticker (sticker id or user image), tape,
  stamp. Each has position, size and rotation in **millimetres** relative to
  the trim box, so the same model renders on screen and in the PDF.

### Pages

- **Cover:** a hero photo in a polaroid frame, title label, date range, a couple
  of stickers. Brown "notebook" background in the diary theme.
- **Crew page:** "Who was on this trip", circular face photos with name and
  optional nickname; grows to fit the number of people.
- **Dedication page:** "This copy belongs to <name>", personal note, signature
  line (defaults to the book's author name), optional photo. One version per
  person, generated at export.
- **Day pages:** heading "Day N · <date>", photos as polaroids with tape, short
  captions. Draft captions default to the day and date; user rewrites them.

### Stickers

Built-in set (travel/outdoors/emotions/flags, from an openly licensed emoji or
icon set, bundled as SVG so they print sharply) plus user-uploaded PNG/SVG.
Drag from a sticker tray onto any page; move/rotate/resize/delete. Tape and
stamps (editable stamp text) are sticker-like elements.

### Saving and editing later

- Project file `travelbook.json` saved inside the trip folder (or downloaded if
  the browser can't write). Contains the book model and photo references by
  relative path plus file size and capture time, so moved/renamed files can be
  re-matched.
- Autosave to browser storage while editing, so a closed tab loses nothing; the
  folder copy is written on Save and on export.
- Thumbnails cached in browser storage per folder to make reopening fast.

### PDF export

- Page size presets: A4 / A5 portrait and landscape, 8×8 in, 10×10 in,
  12×12 in, plus custom (mm). Bleed default 3 mm, configurable. Safe-zone guide
  in the editor (default 5 mm inside trim) so nothing important is cut.
- PDF page size = trim + bleed on all sides; backgrounds and edge-touching
  photos extend into the bleed.
- Images resampled to 300 dpi at their printed size (never upscaled beyond
  source), JPEG, high quality. Fonts embedded.
- Per-person export: one PDF per crew member (dedication swapped) + one plain
  copy, saved into an `exports/` subfolder of the trip folder (or downloaded as
  a zip).
- Optional "screen" quality preset for small shareable PDFs (e.g. WhatsApp).

### Binding and spreads (the owner: "go with your pick"; binding not known yet)

Binding-agnostic, so the shop can be chosen later:
- The editor and auto-layout work in **two-page spreads** (left/right pages,
  page 1 on the right). Photos may span the gutter only when the user places
  them there; auto-layout never does.
- **Gutter margin:** the safe zone is wider on the binding edge (default 15 mm,
  configurable) so nothing is lost in the fold.
- **Page count** padded to a multiple of 4 with blank or "notes" diary pages.
- **Cover export modes** (setting):
  1. *Cover in the same PDF* (stapled booklets, simple shops) — cover is page 1,
     back cover last, inside covers blank.
  2. *Separate wraparound cover PDF* (glued softcover/hardcover) — back + spine
     + front on one sheet with bleed; spine width entered in mm (the shop
     provides it) with a helper that estimates it from page count and paper
     thickness. Spine shows title and dates when wide enough. The inner PDF
     then starts at the first inside page.

### Colour

PDFs are sRGB, which most digital print shops accept. CMYK / PDF/X is out of
scope for v1 (would need in-browser colour management); revisit only if a shop
demands it.

### Builder-check answers (Claude's calls, flagged for the owner)

- **Faces:** no automatic face detection in v1. Auto-layout crops centre-weighted
  and conservatively; the safe-zone guide shows trim risk; the user adjusts
  crops by hand. Crew faces are cropped by hand.
- **Mixed cameras / clocks:** photos are grouped by camera model (EXIF). A
  per-camera time offset (hours/minutes) can be set; days, duplicates and
  ordering use corrected times. Default offset 0.
- **Non-Latin text:** Devanagari must work in names and captions. Bundle a
  handwriting font with Devanagari + Latin coverage (e.g. Kalam) as fallback
  for the diary theme, and Noto Sans/Serif Devanagari for the other themes.
  Fonts embedded and subset in the PDF; on-screen and PDF shaping must match
  (test with real Nepali strings).

### Optional AI captions

Off by default. When the user enables it and pastes their own Anthropic API key
(stored only in their browser), the app sends a small (~1024 px) copy of each
picked photo plus date/day context and asks for a short caption draft. Clearly
marked as sending photos to Anthropic. Built last; everything else works
without it.

### Tech (builder's call, stated)

- TypeScript, Vite, React. Static build deployed to GitHub Pages by GitHub
  Actions.
- EXIF: `exifr`. HEIC: a WASM libheif decoder. PDF: `pdf-lib` with embedded
  fonts (Caveat, Special Elite, plus a clean serif/sans for other themes — all
  open-licensed).
- Heavy work (thumbnails, scoring, export resampling) in Web Workers.
- Tests: unit tests (Vitest) for the book model, auto-pick scoring, layout and
  PDF geometry (page size, bleed, element placement); a browser smoke test
  (Playwright) for open-folder → export.
- License: MIT (can change before going public).

## Left to the builder

- Exact scoring thresholds and layout templates per page (tune on the real trip
  folders, especially the largest and the smallest).
- Editor UI details (panels, shortcuts, undo/redo depth — undo/redo is
  expected).
- How the editor renders (DOM vs canvas), as long as on-screen and PDF output
  come from the same model and match.
- Sticker set choice, subject to licence allowing redistribution.
