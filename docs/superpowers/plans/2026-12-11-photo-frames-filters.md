# Photo Frames and Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each photo gets one of six frames and one of seven colour treatments, and polaroid captions follow the
book style. The editor and the PDF match.

**Architecture:** Frame geometry and filter colour matrices live once in `src/core`.
- The screen draws frames with CSS and applies filters through one shared SVG `feColorMatrix` per filter.
- The PDF draws frames with pdf-lib and applies the same matrix to the pixels in `encodeWindow`, before encoding
  the JPEG.
- Captions read `STYLES[book.theme].caption` at render time.

**Tech Stack:** React 19, TypeScript, Vite 6, Vitest (happy-dom), Playwright, pdf-lib, OffscreenCanvas in the
export worker.

**Spec:** `docs/superpowers/specs/2026-12-11-photo-frames-filters-design.md`. It is binding. Its "Details settled
after the builder check" section overrides anything older.

**Branch:** `photo-frames`, from `main`.

## Global Constraints

- Saved format stays `version: 1`, and every new field is optional.
- `frame` is one of `'none' | 'polaroid' | 'border' | 'rounded' | 'round' | 'film'`. An unknown frame is read as
  `'none'`.
- `filter?: 'bw' | 'sepia' | 'faded' | 'warm' | 'cool' | 'vivid'`. A missing field means Original, and an unknown
  value is dropped.
- Old books must render byte-identically in the PDF and identically on screen. The committed fixture
  `tests/fixtures/legacy-diary.travelbook.json` and the Diary layout snapshot must not change.
- No network access. The CSP stays self-only and nothing is fetched from another site.
- Each user action is one undo step. Ops are pure, and an Op that changes nothing returns the same book object.
- Crew faces (`role: 'crew-face'`) keep `frame: 'none'`, their white ring and no filter. No UI offers frames or
  filters for them, and the "use on all" Ops skip them.
- Every SVG filter sets `color-interpolation-filters="sRGB"`. Filter ids are `tb-filter-<FilterId>`.
- Frame constants, in mm:
  - `BORDER_MM = 2.5`
  - rounded corner radius = `min(0.08 × min(w,h), 6)`
  - Film strip: colour `#1c1c1c`, bands each `0.14 × h`, side inset 1 mm, holes `#efe9dd`
- Filter starting matrices are in the spec. Tuned values become fixed constants shared by screen and PDF.
- Caption styles:

  | Style | Font | Colour |
  |---|---|---|
  | diary | caveat | `#2b3a67` |
  | minimal | nunito | `#222222` |
  | vintage | special-elite | `#5a3e2b` |
  | scrapbook | patrick-hand | `#2b3a67` |

  Caption size is `POLAROID_CAPTION_MM × FONT_SCALE[font]`.
- Commits: a short imperative subject and a body that explains why. No `Co-Authored-By` or any co-author line.
  Never push.

## Review Focus

1. **Same photo twice with different filters in one PDF.** Both copies print in their own treatment. The PDF image
   cache key must include the filter. (Task 5 test.)
2. **Use on all photos in a book with crew faces and a cover photo.** Faces are untouched, the cover photo changes,
   and it is one undo step. (Task 3 test.)
3. **Polaroid → Round → Polaroid.** The caption text comes back. (Task 3 test.)
4. **A missing photo with a filter and a Round frame.** The placeholder is drawn unfiltered, clipped to the frame,
   on screen and in the PDF. (Tasks 4 and 5 tests.)
5. **A Round frame on a non-square, rotated box.** The PDF clips to the ellipse in the element's own rotated frame,
   and the crop applies to the whole box. (Task 5 test.)

---

### Task 1: Saved data for frames and filters

**Files:**
- Modify: `src/core/model.ts` (photo element type)
- Modify: `src/core/serialize.ts` (`readElement`, photo case)
- Modify: `src/core/style.ts:63` (`pictureWindow` accepts the wider frame type; behaviour for the new frames comes
  in Task 2)
- Test: `tests/unit/serialize.test.ts`, `tests/unit/legacy.test.ts`

**Interfaces:**
- Produces:
  - `export type FrameId = 'none' | 'polaroid' | 'border' | 'rounded' | 'round' | 'film'`
  - `export const FRAMES: readonly FrameId[]`
  - `export type FilterId = 'bw' | 'sepia' | 'faded' | 'warm' | 'cool' | 'vivid'`
  - `export const FILTER_IDS: readonly FilterId[]`
  - The photo element is `{ …; frame: FrameId; filter?: FilterId; … }`.
  - All of these are in `model.ts`.

- [ ] **Step 1: Write failing tests** in `serialize.test.ts`:
  - `reads every frame`: round-trips a photo with each of the 6 frames.
  - `reads an unknown frame as none`: `frame: 'hexagon'` gives `'none'`, and the photo is kept.
  - `keeps a known filter and drops an unknown one`: `filter: 'sepia'` stays, `filter: 'neon'` is removed, and the
    photo is kept.
  - `a photo without filter saves without the key`: `toJson` output has no `"filter"`.
  - `legacy.test.ts` must still pass unchanged.
- [ ] **Step 2:** Run `npx vitest run tests/unit/serialize.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the types and the `readElement` changes. A non-string or unknown `frame` becomes
  `'none'`, and so does a missing one. A photo without `photoId` or `crop` is still rejected as today.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: all PASS, with the legacy and layout snapshots
  unchanged.
- [ ] **Step 5:** Commit: "Save a photo's frame and filter".

### Task 2: Filter matrices and frame geometry in core

**Files:**
- Create: `src/core/filters.ts`
- Modify: `src/core/style.ts` (frame constants, `pictureWindow`, frame geometry helpers)
- Test: `tests/unit/filters.test.ts` (new), `tests/unit/model.test.ts` or a new `tests/unit/frames.test.ts`

**Interfaces:**
- Produces:
  - In `filters.ts`:
    - `type ColorMatrix = readonly number[]`: 20 numbers, rows R G B A, each with 4 weights and an offset in 0..1,
      in the `feColorMatrix` order.
    - `FILTERS: Record<FilterId, ColorMatrix>`
    - `FILTER_LABEL: Record<FilterId | 'original', string>`, with the labels Original, Black & white, Sepia,
      Faded, Warm, Cool and Vivid.
    - `applyMatrix(data: Uint8ClampedArray, m: ColorMatrix): void`: in place, on RGBA bytes, with offsets scaled by
      255 and the result rounded and clamped.
    - `matrixValues(m: ColorMatrix): string`: the space-separated `values` attribute.
  - In `style.ts`:
    - `BORDER_MM = 2.5`
    - `FILM = { color: '#1c1c1c', hole: '#efe9dd', band: 0.14, side: 1 }`
    - `roundedRadius(w: number, h: number): number`
    - `filmHoles(w: number, h: number): Box[]`: hole rectangles in mm, in the element's box coordinates, for both
      bands.
    - `pictureWindowBox(el: { box: Box; frame: FrameId }): Box`: the photo window as x, y, w and h in mm,
      relative to the box's top-left.
    - `pictureWindow(el)` keeps its signature and returns `{ w, h }` of `pictureWindowBox`.

- [ ] **Step 1: Write failing tests:**
  - `bw maps (200,100,50) to its Rec. 709 grey`: expect each channel to be `round(0.2126*200+0.7152*100+0.0722*50)`
    ±1.
  - `sepia matches the classic matrix on (100,150,200)`: expected values computed from the spec's three rows,
    clamped.
  - `every matrix keeps alpha`: alpha 77 stays 77 for every filter.
  - `applyMatrix clamps`: Vivid on (250,10,10) stays within 0..255.
  - `matrixValues has 20 numbers`.
  - Frame geometry:
    - `pictureWindowBox` for a 60×80 box:
      - none, rounded and round: `{0,0,60,80}`
      - border: `{2.5,2.5,55,75}`
      - polaroid: `{3,3,54,65}`
      - film: `{1, 11.2, 58, 57.6}`
    - `roundedRadius(60,80) = 4.8` and `roundedRadius(200,200) = 6`.
    - `filmHoles(60,80)` gives an equal number of holes in each band, every hole inside its band, and the holes do
      not overlap.
- [ ] **Step 2:** Run `npx vitest run tests/unit/filters.test.ts tests/unit/frames.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Build Faded and Vivid from small helpers, `saturate(s)`, `contrast(c)` (about 0.5) and `compose(a, b)`, at
    module load. The results are fixed constants from then on.
  - Hole size and spacing are derived from the band height: a hole of about 0.5 × band tall and 0.35 × band wide,
    with a gap equal to the hole width, centred along the width. The builder tunes these by eye in Task 6. They
    must stay in this one function.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: all PASS.
- [ ] **Step 5:** Commit: "Define the photo filters and frame shapes once for screen and print".

### Task 3: Ops for frames and filters, and the cover photo carry-over

**Files:**
- Modify: `src/core/ops.ts`, `src/core/look.ts:44-70` (the `setCoverDesign` hero rebuild)
- Test: `tests/unit/ops.test.ts`, `tests/unit/look.test.ts`

**Interfaces:**
- Consumes: `FrameId` and `FilterId` (Task 1).
- Produces:
  - `setPhotoFrame(pageId: string, elId: string, frame: FrameId): Op`
  - `setPhotoFilter(pageId: string, elId: string, filter: FilterId | null): Op`
  - `setAllPhotoFrames(frame: FrameId): Op`
  - `setAllPhotoFilters(filter: FilterId | null): Op`
  - `null` removes the `filter` key. Each Op returns the same `Book` object when nothing changes. Crew faces are
    never changed. Captions are never touched.

- [ ] **Step 1: Write failing tests:**
  - `setPhotoFrame keeps the caption`: polaroid "Day 1" → round → polaroid, and the caption is still "Day 1".
  - `setPhotoFilter(null) removes the key`.
  - `same value returns the same book`: reference equality, for all four Ops.
  - `setAllPhotoFrames skips crew faces and includes the cover hero`, on a book from `autoLayout` with a crew member
    who has a face.
  - `setAllPhotoFilters is one undo step`: use `History` (see the existing ops tests), apply once, undo once, and
    the book equals the original.
  - `look.test.ts`:
    - `kraft → cloth keeps the hero's frame and filter`: set round + sepia on the hero, change the design, and the
      new hero has round + sepia.
    - `going through the photo cover resets them`: kraft → photo → kraft gives polaroid with no filter.
- [ ] **Step 2:** Run `npx vitest run tests/unit/ops.test.ts tests/unit/look.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Use the existing `withPhotoEl` for the single-photo Ops.
  - In `look.ts`, when `placed` is built from an existing hero, copy that hero's `frame` and `filter` onto the new
    one. Keep the new box.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: all PASS.
- [ ] **Step 5:** Commit: "Add the frame and filter edits, and keep them when the cover design changes".

### Task 4: Draw frames, filters and styled captions on screen

**Files:**
- Create: `src/ui/render/FilterDefs.tsx`
- Modify:
  - `src/ui/render/PhotoEl.tsx`
  - `src/ui/render/PageView.tsx:61-63` (pass `theme={book.theme}` to `PhotoEl`)
  - `src/core/styles.ts` (`StyleDef.caption`)
  - `src/main.tsx` (mount `<FilterDefs />` once beside the app)
  - `src/ui/Editor/CropTool.tsx` (takes `filter?: FilterId` and applies it to its preview)
- Test: `tests/unit/render.test.tsx`, `tests/unit/styles.test.ts`

**Interfaces:**
- Consumes: `FILTERS`, `matrixValues`, `pictureWindowBox`, `roundedRadius`, `filmHoles`, `BORDER_MM` and `FILM`
  (Task 2).
- Produces:
  - `StyleDef.caption: { font: FontId; color: string }`, with the values in Global Constraints.
  - `<FilterDefs />`: a hidden zero-size `<svg aria-hidden>` holding `<filter id="tb-filter-<id>"
    color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values={matrixValues(FILTERS[id])}/></filter>`
    for each id.
  - `filterCss(f?: FilterId): string | undefined`, which returns `url(#tb-filter-<id>)`. It is exported from
    `FilterDefs.tsx` and used by PhotoEl, CropTool and the Inspector swatches.
  - `PhotoEl` props become `{ el, scale, theme: StyleId }`.

- [ ] **Step 1: Write failing tests** in `render.test.tsx`:
  - `FilterDefs matches FILTERS`: for each id, the `feColorMatrix` `values` attribute equals
    `matrixValues(FILTERS[id])`, and the filter has `color-interpolation-filters="sRGB"`.
  - `a filtered photo's img has filter url`: `style.filter` is `url(#tb-filter-sepia)`.
  - The six frames:
    - border: the card has a 2.5 mm inset window.
    - rounded: the window's `borderRadius` equals `roundedRadius × scale` px.
    - round: `borderRadius: '50%'`.
    - film: the strip background is `#1c1c1c`, and there are as many hole elements as `filmHoles` returns.
    - none and polaroid: the DOM is unchanged from today. Compare with the existing tests.
  - `missing photo keeps the frame and gets no filter`: round + sepia on an unknown id shows `photo-missing`
    clipped round, with no `filter` style.
  - `caption follows the style`: in a minimal book the caption's `fontFamily` is `FONT_STACK.nunito` and its colour
    is `#222222`. In a diary book it stays Caveat and `INK_BLUE`.
  - `styles.test.ts`: `STYLES[*].caption` equals the table.
- [ ] **Step 2:** Run `npx vitest run tests/unit/render.test.tsx tests/unit/styles.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The window position comes from `pictureWindowBox`.
  - Shadows:
    - Polaroid, border and film keep the card shadow.
    - Rounded and round put today's shadow on the clipped window itself, using its border-radius.
  - The filter goes on the `<img>` only, never on the placeholder.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: all PASS, with the Diary layout snapshot
  unchanged.
- [ ] **Step 5:** Commit: "Show photo frames, filters and styled captions in the editor".

### Task 5: Frames, filters and styled captions in the PDF

**Files:**
- Modify:
  - `src/core/pdf/draw.ts`: `drawPhoto`; `embedImage` (cache key and the new argument); the `ExportDeps.loadImage`
    doc
  - `src/platform/exportImage.ts`: `ExportImageJob.filter?`; `encodeWindow(file, kind, crop, target, quality,
    filter?)`
  - `src/platform/export.worker.ts`
  - `src/platform/exportDeps.ts` (pass the filter through)
- Test: `tests/unit/pdf.test.ts`, `tests/unit/export-worker.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 2 and 4 (`STYLES[theme].caption`).
- Produces: `ExportDeps.loadImage(photoId, crop, targetPx, quality, filter?: FilterId)`. The fifth parameter is
  optional, so existing fakes stay valid.

- [ ] **Step 1: Write failing tests:**
  - `pdf.test.ts`:
    - `loadImage receives the filter`: a sepia photo calls the fake with `'sepia'` as its fifth argument.
    - `same photo, two filters, two images`: the same `photoId` with `bw` on one element and none on the other
      gives two `loadImage` calls and two distinct image XObjects.
    - `round frame clips with an ellipse`: the page content stream has a clip (`W n`) before the image `Do`, for a
      rotated 40×60 round photo.
    - `rounded frame clips`: likewise.
    - `film draws the strip and holes`: the content has `1 + filmHoles().length + 1` filled rectangles before the
      image (strip, holes, then the image placement). Assert on the count of `re` operators.
    - `border draws the card`.
    - `minimal caption uses nunito`: the caption's glyph outlines come from Nunito. Check through the existing
      font trace hook (`trace`), as the text tests already do.
    - `missing round photo is clipped and unfiltered`.
  - `export-worker.test.ts`:
    - `the filter is passed to the worker job`.
    - `encodeWindow applies the matrix`: run `encodeWindow` in the test environment with a solid (200,100,50)
      image and `'bw'`. Expect every channel within ±3 of the grey after the JPEG round trip. If OffscreenCanvas is
      unavailable in the test environment, test the pixel step through `applyMatrix` with a stubbed canvas, as the
      existing tests stub decoding.
  - The old-book tests must stay unchanged:
    - `legacy.test.ts`
    - the PDF content-stream equality for a Diary book with no frames or filters set
- [ ] **Step 2:** Run `npx vitest run tests/unit/pdf.test.ts tests/unit/export-worker.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Cache key: `…|${filter ?? ''}`, added so the key for an unfiltered photo stays exactly as today.
  - Clipping uses the same `pushGraphicsState` / path / `clip()` / `endPath()` / `popGraphicsState` pattern as the
    crew face. Build the rounded rectangle path from 4 lines and 4 quarter Béziers (k = 0.5523).
  - In `encodeWindow`, call `applyMatrix(imageData.data, FILTERS[filter])` between `drawImage` and
    `convertToBlob`, only when `filter` is set.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: all PASS.
- [ ] **Step 5:** Commit: "Print photo frames, filters and styled captions in the PDF".

### Task 6: Inspector controls, end-to-end check and screenshots

**Files:**
- Modify:
  - `src/ui/Editor/Inspector.tsx:125-140`: replace the Frame `Select` with the Frame and Filter swatch groups and
    the two "Use on all photos" buttons; pass `filter` to `CropTool`.
  - `src/ui/Editor/Editor.tsx`: wire the Ops through `apply`.
  - `src/ui/theme.css`: swatch styles.
- Create: `src/ui/Editor/PhotoLook.tsx`, the two groups.
- Test: new `tests/unit/photo-look.test.tsx`; `tests/e2e/edit.spec.ts`

**Interfaces:**
- Consumes: the Ops from Task 3, `filterCss` from Task 4, `SwatchGroup` and `SwatchOption` from
  `src/ui/Editor/PagePaper.tsx`, `FILTER_LABEL` from Task 2.
- Produces: `PhotoLook({ el, onFrame(frame), onFilter(filter | null), onAllFrames(frame), onAllFilters(filter |
  null) })`.

- [ ] **Step 1: Write failing tests** in `photo-look.test.tsx`. Each one drives the real Editor and BookProvider,
  as `book-style.test.tsx` does.
  - `shows Frame (6) and Filter (7) radiogroups for a photo`, with the labels Polaroid, White border, Rounded,
    Round, Film strip and None, and Original, Black & white, Sepia, Faded, Warm, Cool and Vivid.
  - `not for a crew face`: the crew page's face shows neither group.
  - `choosing Sepia is one undo step`.
  - `filter swatches show the photo with each filter`: each swatch's img `style.filter` is `filterCss(id)`.
    Original has none.
  - `Use on all photos (frame) changes every non-face photo in one undo step`.
  - `Use on all photos (filter)`, likewise.
  - `caption field only for Polaroid`.
  - Keyboard: arrows move and choose within each group, as `SwatchGroup` does.
- [ ] **Step 2:** Run `npx vitest run tests/unit/photo-look.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Frame swatches are small CSS drawings of each frame, not the photo.
  - Filter swatches use the photo's thumbnail URL (`usePhotoUrl`) with `filterCss`.
  - The "Use on all photos" buttons sit under each group, labelled "Use on all photos".
- [ ] **Step 4:** Add the e2e test to `edit.spec.ts`: `sepia round photo exports and matches the screen`.
  1. Select the first content photo, choose Round and Sepia, and export at Print quality.
  2. Check that the PDF downloads.
  3. Read the photo's average colour on screen: take a Playwright screenshot of the photo window and average its
     centre 40% region.
  4. Read the same window's average from the PDF's embedded JPEG, using `pdf-lib` to find the image XObject
     bytes and `sharp` to average them in the Node test.
  5. Expect each channel to differ by at most 12.
- [ ] **Step 5:** Run `npx tsc -b && npx vitest run && npx playwright test`. Expected: all PASS.
- [ ] **Step 6: Screenshots.** Take light and dark screenshots of:
  - a content spread with the six frames
  - one photo in each of the seven filters
  - the Inspector with a photo selected
  - a polaroid caption in each of the four styles

  Save them to the scratchpad. Look at every one. Tune the filter matrices and the film hole sizes in their
  single constants if they look wrong, re-run the tests, and list the screenshots in the report.
- [ ] **Step 7:** Commit: "Add frame and filter choices for photos".
