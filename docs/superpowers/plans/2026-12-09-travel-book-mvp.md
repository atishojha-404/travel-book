# Travel Book MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser-only app that turns a trip folder into an editable diary-style photo book and exports print-ready PDFs, one per crew member.

**Architecture:** A pure-TypeScript core (`src/core`) holds the book model (all geometry in millimetres), photo scoring, auto-layout and PDF export, and is unit-tested without a browser. A React UI (`src/ui`) renders the same model to the screen and edits it. Browser-only concerns (folder access, image decoding, workers, storage) live in `src/platform` behind small interfaces so the core can be tested with fakes.

**Tech Stack:** TypeScript 5, Vite 6, React 19, Vitest, Playwright, `exifr`, `libheif-js` (WASM HEIC), `pdf-lib`, `harfbuzzjs` (text shaping → glyph outlines), `idb-keyval`, `fflate` (zip). Twemoji SVG subset for stickers (CC-BY 4.0, attributed).

**Spec:** `docs/superpowers/specs/2026-12-09-travel-book-design.md`

**Out of this plan (Plan 2):** Classic and Magazine themes, separate wraparound cover PDF with spine, optional AI captions. The model must not block them: `Book.theme` and `ExportSettings.coverMode` exist now with one supported value each.

## Global Constraints

- Photos never leave the machine. No network calls except loading the app itself.
- All model geometry in millimetres relative to the page **trim box**; origin top-left, y down. Rotation in degrees clockwise about the element centre.
- Page size presets (trim, mm): A4 210×297, A4 landscape 297×210, A5 148×210, A5 landscape 210×148, 8in 203.2×203.2, 10in 254×254, 12in 304.8×304.8, plus custom.
- Bleed default 3 mm. Safe zone default 5 mm; binding-edge (gutter) safe zone default 15 mm. All configurable.
- Spreads: page 1 is a right-hand page. Page count padded to a multiple of 4.
- Export images resampled to 300 dpi at printed size, never upscaled beyond source pixels; JPEG quality 0.92 ("print"), 150 dpi / 0.8 ("screen").
- PDFs are sRGB. Text in the PDF is drawn as vector glyph outlines shaped by HarfBuzz (works for Devanagari; no font embedding needed).
- Diary theme fonts: Caveat (Latin handwriting), Kalam (Devanagari + Latin fallback), Special Elite (stamps). All OFL, bundled under `public/fonts/`.
- Full feature set in Chrome/Edge (File System Access API). Other browsers: read-only folder via `<input webkitdirectory>`, project and PDFs downloaded.
- Project file name `travelbook.json`, `"version": 1`. Exports go to `<trip>/exports/`.
- Commit messages: short imperative subject, body explains why. **No `Co-Authored-By` trailer.**
- **Never `git push`, add a remote, or change anything on GitHub (repos, PRs, Pages, Actions settings) without Atish's explicit permission for that specific action.** Local commits are fine.

## Review Focus

1. **Huge trip (1,000+ photos, many HEIC):** must not run out of memory; thumbnails stream in, UI stays responsive → Task 4 test `thumbnailQueue never holds more than 4 decoded full images`.
2. **Files moved/renamed after saving a project:** reopening relinks by size+capture time, and shows missing photos as placeholders instead of crashing → Task 10 test `relinks renamed file` and `missing photo becomes placeholder`.
3. **Tiny trip (≤20 photos) or a day with 1 photo:** auto-layout still makes a valid book padded to a multiple of 4 → Task 6 test `20-photo trip pads to multiple of 4`.
4. **Nepali text in names/captions:** renders in PDF with correct conjuncts → Task 9 test `shapes Devanagari conjunct`.
5. **Photo with EXIF orientation 6/8 or no EXIF date:** displayed upright; undated photos grouped into an "Undated" bucket that is never auto-picked → Task 3 tests `undated goes to Undated day` and Task 4 test `applies orientation 6`.

---

## File Structure

```
src/core/units.ts           mm/pt/px conversions, page-size presets, boxes (trim/bleed/safe)
src/core/model.ts           Book, Page, Element, Crew, Settings types + constructors
src/core/ops.ts             pure edit operations on Book (immutable) + undo history
src/core/serialize.ts       travelbook.json read/write, validation, relink
src/core/media.ts           MediaItem type, day grouping, camera time offsets
src/core/score.ts           sharpness, exposure, dHash, burst dedupe, pickPhotos
src/core/layout/diary.ts    diary theme: templates + autoLayout(book, picks)
src/core/layout/spreads.ts  spread pairing, gutter side, padding to ×4
src/core/pdf/export.ts      buildPdf(book, opts, deps) → Uint8Array
src/core/pdf/draw.ts        element drawing incl. rotation transforms
src/core/pdf/text.ts        HarfBuzz shaping → SVG path strings
src/platform/folder.ts      TripFolder interface + FS Access and <input> impls
src/platform/decode.ts      decodeImage(file) → ImageBitmap (jpg/png/heic/dng preview)
src/platform/thumbs.worker.ts thumbnail + score features in a worker
src/platform/store.ts       IndexedDB: autosave + thumbnail cache
src/ui/App.tsx              screens: Open → Pick → Edit → Crew → Export
src/ui/PickScreen.tsx       photos by day, toggle picks, target slider, camera offsets
src/ui/Editor/*.tsx         SpreadView, PageCanvas, ElementBox (drag/resize/rotate), StickerTray, Inspector
src/ui/CrewScreen.tsx       crew list, face crop, dedication notes
src/ui/ExportScreen.tsx     settings + run export
src/ui/render/*.tsx         model → DOM renderers per element type (shared by editor)
public/fonts/, public/stickers/   bundled assets + CREDITS.md
tests/unit/**, tests/e2e/**, tests/fixtures/ (small JPG/HEIC/DNG samples, generated)
```

## Shared types (defined in Task 1, used everywhere)

```ts
// src/core/model.ts
export type Mm = number;
export interface Box { x: Mm; y: Mm; w: Mm; h: Mm }
export type PageKind = 'cover' | 'crew' | 'dedication' | 'content' | 'notes' | 'back';
export interface PhotoRef { id: string; relPath: string; size: number; takenAt: string | null } // ISO local time
export type Element =
  | { id: string; type: 'photo'; box: Box; rotation: number; photoId: string; crop: Box /* 0..1 fractions */; frame: 'none' | 'polaroid'; caption?: string }
  | { id: string; type: 'text'; box: Box; rotation: number; text: string; font: FontId; sizePt: number; color: string; align: 'left'|'center'|'right' }
  | { id: string; type: 'sticker'; box: Box; rotation: number; stickerId: string /* 'tw:1f3d4' or 'user:<id>' */ }
  | { id: string; type: 'tape'; box: Box; rotation: number; color: string }
  | { id: string; type: 'stamp'; box: Box; rotation: number; lines: string[]; color: string };
export type FontId = 'caveat' | 'kalam' | 'special-elite';
export interface Page { id: string; kind: PageKind; background: 'lined' | 'kraft' | 'plain'; elements: Element[]; day?: number }
export interface CrewMember { id: string; name: string; nickname?: string; facePhotoId?: string; faceCrop?: Box; note?: string }
export interface Book {
  version: 1; title: string; author: string; dateRange: [string, string] | null;
  theme: 'diary'; trim: { w: Mm; h: Mm; preset: string }; bleed: Mm; safe: Mm; gutterSafe: Mm;
  photos: PhotoRef[]; picks: string[]; crew: CrewMember[]; pages: Page[];
  cameraOffsetsMin: Record<string, number>; userStickers: { id: string; relPath: string }[];
}
export interface ExportSettings { quality: 'print' | 'screen'; coverMode: 'same-pdf'; perPerson: boolean; includePlainCopy: boolean }
```

---

### Task 1: Scaffold, units and model

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/core/units.ts`, `src/core/model.ts`, `LICENSE` (MIT), `README.md`
- Test: `tests/unit/units.test.ts`, `tests/unit/model.test.ts`

**Interfaces:**
- Produces: all types above; `PAGE_PRESETS: Record<string,{w:Mm;h:Mm;label:string}>`; `mmToPt(mm): number` (×72/25.4); `pxForMm(mm, dpi): number`; `bleedBox(book): Box`; `safeBox(book, side: 'left'|'right'): Box` (gutter on binding side: left page → right edge, right page → left edge); `newBook(title: string, author: string): Book` (preset `8in`, bleed 3, safe 5, gutterSafe 15, theme 'diary'); `uid(): string`.

- [ ] **Step 1: Scaffold** with `npm create vite@latest . -- --template react-ts`, add `vitest`, `@playwright/test`, scripts `test` (vitest run), `e2e`, `build`, `dev`. Set Vite `base: './'` so it works on GitHub Pages under a sub-path.
- [ ] **Step 2: Write failing tests**

```ts
test('mmToPt', () => expect(mmToPt(25.4)).toBeCloseTo(72));
test('pxForMm at 300dpi', () => expect(pxForMm(25.4, 300)).toBe(300));
test('presets', () => { expect(PAGE_PRESETS['A4']).toMatchObject({ w: 210, h: 297 }); expect(PAGE_PRESETS['12in'].w).toBeCloseTo(304.8); });
test('bleedBox extends trim by bleed', () => { const b = newBook('T','A'); expect(bleedBox(b)).toEqual({ x: -3, y: -3, w: b.trim.w + 6, h: b.trim.h + 6 }); });
test('gutter on right page is left edge', () => { const b = newBook('T','A'); expect(safeBox(b,'right')).toEqual({ x: 15, y: 5, w: b.trim.w - 20, h: b.trim.h - 10 }); });
test('newBook defaults', () => expect(newBook('T','A')).toMatchObject({ version: 1, theme: 'diary', bleed: 3, safe: 5, gutterSafe: 15, trim: { preset: '8in' } }));
```

- [ ] **Step 3: Run** `npx vitest run tests/unit` → FAIL (modules missing).
- [ ] **Step 4: Implement** `units.ts` and `model.ts`.
- [ ] **Step 5: Run** `npx vitest run tests/unit` → PASS; `npm run build` → succeeds.
- [ ] **Step 6: Commit** `Scaffold app with page units and book model`.

### Task 2: Edit operations and undo

**Files:** Create `src/core/ops.ts`; Test `tests/unit/ops.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `type Op = (b: Book) => Book`; `updateElement(pageId, elId, patch: Partial<Element>): Op`; `addElement(pageId, el): Op`; `removeElement(pageId, elId): Op`; `moveElement(pageId, elId, dx, dy): Op`; `addPage(afterIndex, kind): Op`; `removePage(pageId): Op`; `setPicks(ids: string[]): Op`; `setCrew(crew: CrewMember[]): Op`; `class History { constructor(b: Book); get current(): Book; apply(op: Op): void; undo(): boolean; redo(): boolean; canUndo; canRedo }` capped at 200 entries.

- [ ] **Step 1: Failing tests:** `ops are immutable` (original book unchanged by `apply`); `undo restores previous`; `redo after undo`; `new op clears redo stack`; `history caps at 200`; `removePage removes only that page`. (Ops never re-pad; padding belongs to layout, Task 6.)
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with structural sharing (spread copies). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Add immutable book edit operations with undo history`.

### Task 3: Media items, EXIF, days and camera offsets

**Files:** Create `src/core/media.ts`; Test `tests/unit/media.test.ts`

**Interfaces:**
- Produces: `interface MediaItem { id: string; relPath: string; size: number; kind: 'jpg'|'png'|'heic'|'dng'; takenAt: string | null; camera: string | null; orientation: number; width: number; height: number; gps?: [number, number] }`; `isMediaPath(path): boolean` (jpg/jpeg/png/heic/heif/dng, case-insensitive; excludes `._*`, `.aae`, `.json`, videos); `readExif(blob: Blob): Promise<Pick<MediaItem,'takenAt'|'camera'|'orientation'|'width'|'height'|'gps'>>` via `exifr` (DateTimeOriginal as local time, no timezone conversion); `correctedTime(item, offsets: Record<string,number>): Date | null`; `groupByDay(items, offsets): { day: number; date: string | 'undated'; items: MediaItem[] }[]` (day 1 = earliest date; undated last).

- [ ] **Step 1: Failing tests** (fixtures generated in `tests/fixtures/make.ts` with `piexifjs`, committed as small files):

```ts
test('isMediaPath', () => { expect(isMediaPath('a/IMG_1.HEIC')).toBe(true); expect(isMediaPath('IMG_1.AAE')).toBe(false); expect(isMediaPath('._IMG_1.jpg')).toBe(false); expect(isMediaPath('v.MOV')).toBe(false); });
test('reads DateTimeOriginal as local', async () => expect((await readExif(fixture('dated.jpg'))).takenAt).toBe('2024-11-05T09:12:00'));
test('camera offset moves photo to next day', () => { const g = groupByDay([item('2024-11-05T23:30:00','Pixel 7')], { 'Pixel 7': 60 }); expect(g[0].date).toBe('2024-11-06'); });
test('undated goes to Undated day', () => { const g = groupByDay([item(null,'x'), item('2024-11-05T10:00:00','x')], {}); expect(g.at(-1)!.date).toBe('undated'); expect(g[0].day).toBe(1); });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Read photo metadata and group by day with camera offsets`.

### Task 4: Folder access, decoding, thumbnails (platform)

**Files:** Create `src/platform/folder.ts`, `src/platform/decode.ts`, `src/platform/thumbs.worker.ts`, `src/platform/store.ts`; Test `tests/unit/decode.test.ts` (happy-dom + fake bitmap), `tests/e2e/open-folder.spec.ts`

**Interfaces:**
- Consumes: Task 3 `isMediaPath`, `readExif`.
- Produces:
  - `interface TripFolder { name: string; canWrite: boolean; list(): AsyncIterable<{ relPath: string; size: number; file(): Promise<File> }>; readText(rel): Promise<string | null>; writeFile(rel, data: Blob | string): Promise<void> /* throws if !canWrite */ }`
  - `pickFolder(): Promise<TripFolder>` (FS Access `showDirectoryPicker({mode:'readwrite'})`, fallback `<input webkitdirectory>` with `canWrite=false`).
  - `decodeImage(file: File, kind, maxEdgePx?: number): Promise<ImageBitmap>` — JPG/PNG via `createImageBitmap(file, { imageOrientation: 'from-image' })`; HEIC via `libheif-js` (WASM loaded lazily); DNG: extract the largest embedded JPEG (scan for `FFD8…FFD9` in the TIFF's preview IFD via `exifr` thumbnail/preview extraction); none → throw `UnsupportedImage`.
  - `class ThumbnailQueue { constructor(concurrency = 4); enqueue(item: MediaItem, file: () => Promise<File>): Promise<Thumb> }` where `Thumb = { id: string; dataUrl: string /* 512px JPEG */; features: Features }`, `Features` from Task 5. Work runs in `thumbs.worker.ts`; at most `concurrency` full-size decodes alive at once.
  - `store.ts`: `cacheThumb(folderKey, id, thumb)`, `getThumb(folderKey, id)`, `autosave(folderKey, book)`, `loadAutosave(folderKey)` using `idb-keyval`. `folderKey = name + total file count + total bytes`.

- [ ] **Step 1: Failing tests:** `thumbnailQueue never holds more than 4 decoded full images` (fake decoder counting concurrent calls over 50 items); `applies orientation 6` (fixture rotated → thumb width < height); `dng without preview throws UnsupportedImage`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: e2e** `open-folder.spec.ts`: Playwright with `tests/fixtures/trip/` (6 JPG, 1 HEIC, 1 DNG, 1 MOV, 1 AAE) injected through the `<input webkitdirectory>` fallback; expect 8 thumbnails visible within 20 s. Run `npx playwright test open-folder` → PASS.
- [ ] **Step 6: Manual check** on the real `2024-11 Langtang` folder (1,160 files) in Chrome: all thumbnails appear, tab memory stays under ~1.5 GB (Chrome task manager). Note result in the commit body.
- [ ] **Step 7: Commit** `Open trip folders and stream thumbnails in a worker`.

### Task 5: Photo scoring and auto-pick

**Files:** Create `src/core/score.ts`; Test `tests/unit/score.test.ts`

**Interfaces:**
- Consumes: `MediaItem`, `groupByDay`.
- Produces: `interface Features { sharpness: number /* variance of Laplacian on 256px grey */; meanLuma: number /* 0..255 */; clipped: number /* fraction of px <5 or >250 */; dhash: string /* 64-bit hex */; isScreenshot: boolean }`; `computeFeatures(grey: Uint8ClampedArray, w: number, h: number, item: MediaItem): Features`; `hamming(a: string, b: string): number`; `qualityScore(f: Features): number` (0..1); `pickPhotos(items: MediaItem[], feats: Map<string, Features>, offsets, targetPerDay = 8): string[]`.
- Rules (values the tests pin): reject if `sharpness < 60`, `meanLuma < 35 || > 225`, `clipped > 0.35`, or `isScreenshot` (no `camera` and aspect equals a phone screen ratio within 1%, or path contains "screenshot", case-insensitive). Near-duplicate = `hamming ≤ 8` **and** taken within 10 s, or `hamming ≤ 4` regardless of time; keep the highest `qualityScore`. Per day pick `min(targetPerDay, max(2, round(goodCount × 0.25)))`, chosen to maximise score while spreading across the day: split the day's time range into N equal slots, take the best in each slot, fill empties with next best overall. Undated photos are never picked.

- [ ] **Step 1: Failing tests:** `blurry image rejected` (Gaussian-blurred synthetic checkerboard); `dark image rejected`; `burst keeps best of near-duplicates`; `similar photos far apart in time both kept when hamming 6`; `spreads picks across the day` (10 good photos at 08:00 and 1 at 17:00, target 3 → includes the 17:00 one); `undated never picked`; `screenshot rejected`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Tune** thresholds by running `scripts/pick-report.ts` (Node, uses `sharp` dev-dependency) on `2024-11 Langtang` and `2023-12 Besisahar (Lamjung)`, writing a contact sheet of picks/rejects; adjust only the constants, keep tests green.
- [ ] **Step 6: Commit** `Score photos and auto-pick the best per day`.

### Task 6: Diary auto-layout and spreads

**Files:** Create `src/core/layout/diary.ts`, `src/core/layout/spreads.ts`; Test `tests/unit/layout.test.ts`

**Interfaces:**
- Consumes: `Book`, `MediaItem`, `groupByDay`, `safeBox`, `uid`.
- Produces: `pageSide(index: number): 'left'|'right'` (index 0 → right); `padToMultipleOf4(pages: Page[]): Page[]` (inserts `notes` pages before the `back` page); `autoLayout(book: Book, items: MediaItem[]): Book` — rebuilds `pages`: cover, crew, dedication (placeholder text "This copy belongs to …"), content pages per day (heading text `Day N · 5 Nov 2024`, 1–3 polaroid photos per page using templates `one`, `two`, `three` chosen by count; captions default to empty), `back`; then pads. Templates place every photo/text box inside `safeBox` for that page side; polaroids rotated in ±2–6° (deterministic from photo id hash), tape element at each polaroid's top edge.

- [ ] **Step 1: Failing tests:**

```ts
test('page 1 is right', () => expect(pageSide(0)).toBe('right'));
test('20-photo trip pads to multiple of 4', () => expect(autoLayout(bookWith(20), items(20)).pages.length % 4).toBe(0));
test('starts cover, crew, dedication; ends back', () => { const k = autoLayout(bookWith(30), items(30)).pages.map(p => p.kind); expect(k.slice(0,3)).toEqual(['cover','crew','dedication']); expect(k.at(-1)).toBe('back'); });
test('all elements inside safe box (rotated bounds)', () => { /* for every content page, rotated AABB of each element ⊆ safeBox(book, pageSide(i)) */ });
test('day heading text', () => expect(firstDayHeading(autoLayout(...)).text).toBe('Day 1 · 5 Nov 2024'));
test('every picked photo appears exactly once', () => { /* ids in photo elements == book.picks */ });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Lay out diary-style pages in spreads`.

### Task 7: Rendering and the editor

**Files:** Create `src/ui/render/{PageView,PhotoEl,TextEl,StickerEl,TapeEl,StampEl}.tsx`, `src/ui/Editor/{SpreadView,ElementBox,StickerTray,Inspector}.tsx`, `src/ui/useBook.ts`, `public/stickers/` (≈60 Twemoji SVGs: travel, outdoors, food, emotions, flags incl. 🇳🇵) + `public/stickers/CREDITS.md`, `public/fonts/` (Caveat, Kalam, Special Elite TTFs + OFL texts); Test `tests/unit/elementbox.test.tsx` (Testing Library), `tests/e2e/edit.spec.ts`

**Interfaces:**
- Consumes: `Book`, `History`, all ops, `pageSide`, `safeBox`, thumbnails via `getThumb`.
- Produces: `useBook(): { book: Book; apply(op: Op): void; undo(); redo(); canUndo; canRedo }` (React context around `History`, autosaves via `store.autosave` debounced 1 s); `<PageView page book scale={pxPerMm} showGuides />` renders absolutely positioned elements (mm × scale), backgrounds (`lined` = repeating lines every 8 mm on #f3ead8; `kraft` = #6b4a2b), and guide overlays for trim, bleed and safe zone; `<ElementBox>` handles select, drag (move), corner-drag (resize, Shift keeps aspect), rotate handle, Delete key, double-click text to edit inline. `<StickerTray>` lists bundled stickers plus an "Upload sticker" button (PNG/SVG): the file is written to `<trip>/stickers/` when `canWrite`, else kept in IndexedDB, and recorded in `book.userStickers`. `<Inspector>` edits the selected element's text, font, size, colour, stamp lines and photo frame.
- Keyboard: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, arrows nudge 1 mm (Shift 5 mm).

- [ ] **Step 1: Failing tests:** `drag moves element by mm` (drag 50 px at scale 5 → `moveElement` dx 10); `rotate handle sets rotation`; `delete key removes selected`; `undo after delete restores`; `sticker drop adds sticker at drop point`; `uploaded sticker is added to userStickers`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: e2e** `edit.spec.ts`: open fixture trip → auto-pick → editor shows spread with page 1 on right; change a caption; add 🏔️ sticker; reload page → changes restored from autosave. Run → PASS.
- [ ] **Step 6: Commit** `Render pages and edit elements with stickers and undo`.

### Task 8: Screens — pick, crew and dedications

**Files:** Create `src/ui/App.tsx`, `src/ui/PickScreen.tsx`, `src/ui/CrewScreen.tsx`, `src/ui/FaceCrop.tsx`; Test `tests/e2e/crew.spec.ts`

**Interfaces:**
- Consumes: `pickFolder`, `ThumbnailQueue`, `pickPhotos`, `autoLayout`, `setPicks`, `setCrew`, `useBook`.
- Produces: screen flow Open → Pick → Edit ⇄ Crew → Export (tabs once a book exists). PickScreen: days as rows of thumbnails, picked ones outlined, click toggles, "per day" slider (2–15, default 8) re-runs `pickPhotos`, camera list with offset inputs (±hours:minutes), "Build book" runs `autoLayout`. Re-running auto-layout after edits asks for confirmation ("This replaces your page layout").
- CrewScreen: add/remove/reorder people; name (required), nickname, face photo chosen from the trip's photos + circular crop (`FaceCrop` drag/zoom → `faceCrop` fractions), dedication note (multi-line). Crew page in the book updates live: up to 3 per row, sizes shrink to fit up to 16 people; a 17th shows a warning "Crew page fits 16 people".

- [ ] **Step 1: e2e failing test** `crew.spec.ts`: add three people incl. a Nepali name `सुमन`; crew page shows three circles and names; dedication preview for person 2 shows "This copy belongs to" + their name.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Add pick, crew and dedication screens`.

### Task 9: PDF export

**Files:** Create `src/core/pdf/export.ts`, `src/core/pdf/draw.ts`, `src/core/pdf/text.ts`, `src/ui/ExportScreen.tsx`; Test `tests/unit/pdf.test.ts`, `tests/unit/text.test.ts`

**Interfaces:**
- Consumes: `Book`, `ExportSettings`, `bleedBox`, `mmToPt`, `pxForMm`, fonts, stickers.
- Produces:
  - `interface ExportDeps { loadImage(photoId: string, crop: Box, targetPx: { w: number; h: number }): Promise<Uint8Array /* JPEG */>; loadSticker(id: string /* 'tw:…' bundled SVG or 'user:…' */, targetPx: { w: number; h: number }): Promise<Uint8Array /* PNG, SVG rasterised via canvas */>; fonts: Record<FontId, ArrayBuffer> }`
  - `shapeToPath(text: string, font: ArrayBuffer, sizePt: number): { d: string; width: number }` (harfbuzzjs; Kalam fallback per run when Caveat lacks a glyph).
  - `buildPdf(book: Book, s: ExportSettings, deps: ExportDeps, dedicateTo: CrewMember | null): Promise<Uint8Array>` — page size = trim + 2×bleed (pt); content offset by bleed; backgrounds fill the bleed box; each element drawn with `pushGraphicsState → concatTransformationMatrix(translate to centre, rotate, translate back) → draw → pop`; TrimBox and BleedBox set on every page; polaroid = white rect + image inset 3 mm sides/top, 12 mm bottom + caption; tape = rect `opacity 0.75`; stamp = dashed rounded rect + lines in Special Elite; images requested at `pxForMm(size, 300|150)` capped to source pixels; dedication page text replaced with `dedicateTo` name/note, or for the plain copy "This book belongs to the crew".
  - `exportAll(book, s, deps, folder: TripFolder | null, onProgress): Promise<void>` — one PDF per crew member (`<Title> - <Name>.pdf`) if `perPerson`, plus `<Title>.pdf` if `includePlainCopy`; written to `exports/` when `folder.canWrite`, else downloaded as one zip (`fflate`). Images decoded one at a time (memory).
- ExportScreen: page-size preset select + custom w/h, bleed, safe, gutter safe, quality, per-person and plain-copy checkboxes, progress bar, and a summary ("5 PDFs, 36 pages each, 8×8 in + 3 mm bleed").

- [ ] **Step 1: Failing tests:**

```ts
test('page size includes bleed', async () => { const pdf = await PDFDocument.load(await buildPdf(book8in(), print, fakeDeps, null)); const { width, height } = pdf.getPage(0).getSize(); expect(width).toBeCloseTo(mmToPt(203.2 + 6)); expect(height).toBeCloseTo(mmToPt(203.2 + 6)); });
test('page count multiple of 4', ...);
test('image requested at 300dpi of printed size', ...); // 50mm wide photo → fakeDeps.loadImage called with w ≈ 591
test('never upscales beyond source', ...);
test('per-person export makes one file each plus plain copy', ...); // 3 crew → 4 files with expected names
test('dedication page shows recipient name', ...); // spy on shapeToPath: called with 'Sita' for her copy, with 'This book belongs to the crew' for the plain copy
test('shapes Devanagari conjunct', () => { const a = shapeToPath('क्ष', kalam, 20); const b = shapeToPath('क', kalam, 20); expect(a.d).not.toEqual(b.d); expect(a.width).toBeGreaterThan(0); /* and HarfBuzz returns 1 glyph cluster for क्ष */ });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Manual print check:** export `2024-11 Langtang` at 8×8 in; open in a PDF viewer showing TrimBox/BleedBox (set both boxes in the PDF); confirm photos are sharp at 200 % zoom and nothing important crosses the safe-zone guides. Note result in the commit body.
- [ ] **Step 6: Commit** `Export print-ready PDFs with bleed and per-person dedications`.

### Task 10: Save, reopen and relink

**Files:** Create `src/core/serialize.ts`; Modify `src/ui/App.tsx` (open flow); Test `tests/unit/serialize.test.ts`

**Interfaces:**
- Consumes: `Book`, `MediaItem`, `TripFolder`, `loadAutosave`.
- Produces: `toJson(book): string` (pretty, stable key order); `fromJson(text): Book` (throws `InvalidProject` with a readable message on bad JSON / wrong version / missing fields); `relink(book, items: MediaItem[]): { book: Book; missing: string[] }` — match by `relPath`, else by `size` + `takenAt`, else missing. Open flow: if folder has `travelbook.json` → load it (and if a newer autosave exists, ask "Restore unsaved changes from <time>?"); Save button writes `travelbook.json` (or downloads it); missing photos render as a grey "Photo missing" placeholder and are skipped in export with a warning listing them.

- [ ] **Step 1: Failing tests:** `round-trips a book`; `rejects version 2 with message`; `relinks renamed file`; `missing photo becomes placeholder` (relink returns it in `missing`, renderer test shows placeholder text).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `Save books to the trip folder and reopen them later`.

### Task 11: Publish to GitHub Pages

**Files:** Create `.github/workflows/pages.yml`, update `README.md` (what it is, privacy note, Chrome/Edge note, how to print: bleed/size advice, credits for fonts and Twemoji); Test `tests/e2e/full.spec.ts`

- [ ] **Step 1: e2e** `full.spec.ts`: fixture trip → pick → build → add crew of 2 → export (zip fallback) → zip contains 3 PDFs, each valid (`PDFDocument.load`) with page count % 4 === 0. Run `npx playwright test` → PASS.
- [ ] **Step 2: Workflow:** on push to `main`: `npm ci`, `npm test`, `npm run build`, deploy `dist/` with `actions/deploy-pages`. Verify `npm run build && npx vite preview` serves the app from a sub-path (`/travel-book/`).
- [ ] **Step 3: Commit** `Deploy to GitHub Pages`. (Pushing to GitHub is a separate step Atish does or asks for; the repo has no remote yet.)

---

## Self-review notes

- Spec coverage: auto-pick (T5), diary theme + stickers/tape/stamps + user stickers (T6–T7), cover/crew/dedication (T6, T8), spreads/gutter/×4 (T1, T6), editable later (T7 autosave, T10), PDF bleed/sizes/300 dpi/per-person/screen preset/sRGB (T9), Devanagari (T9 + fonts T7), camera offsets (T3, T8), HEIC/DNG (T4), memory (T4, T9), privacy (Global Constraints), GitHub Pages (T11). Deferred to Plan 2 by design: Classic/Magazine themes, wraparound cover, AI captions.
- Types: `Features` (T5) is consumed by `ThumbnailQueue` (T4); T4 imports the type only, so T5's implementation may land after T4.
