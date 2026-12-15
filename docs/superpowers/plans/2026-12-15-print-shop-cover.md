# Print-shop Cover and Volumes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Export can produce an inside-pages PDF plus a wide back–spine–front cover PDF for print shops, show page-count help, and split a long book into volumes.

**Architecture:**
- Pure, font-free planning lives in two new core modules:
  - `printShop.ts` (settings, spine width, spine text fit, sheet geometry);
  - `volumes.ts` (split points, volume pages, cover line).
- `plan.ts` turns settings into a list of planned files.
- `export.ts` builds each file:
  - book and inside files with the existing `buildPdf` page loop;
  - cover files in a new `coverSheet.ts`, which draws each panel with the existing page code in a scratch document and places it on the wide sheet with pdf-lib `embedPage`.
- The Export screen gets a "Print shop" group.

**Tech Stack:** TypeScript, React 19, pdf-lib, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-print-shop-cover-design.md` (binding, including every "Call").

## Global Constraints

- Saved format stays `version: 1`. `Book.printShop?` is optional. An invalid `printShop` is dropped on load, and the rest of the file still loads.
- Ranges: spine 1–80 mm, wrap 0–30 mm, max pages 24–1000. Default wrap: book bleed (softcover), 20 mm (hardcover). Default max pages: 200.
- `ExportSettings.coverMode: 'same-pdf' | 'separate'`; `ExportSettings.volumes?: number` (absent or 1 = no split).
- "Inside the book" (`'same-pdf'`, no volumes) output must be unchanged: same files, names, page count and boxes.
- Softcover spine mm = `pages / 17.48 + 1.524`, rounded to 0.1 mm.
- Hardcover table:
  - 24–84 → 6
  - 85–140 → 13
  - 141–168 → 16
  - 169–194 → 17
  - 195–222 → 19
  - 223–250 → 21
  - 251–278 → 22
  - 279–306 → 24
  - 307–334 → 25
  - above 334: linear to 54 mm at 800 pages, flagged `estimate: true`
  - under 24: 6 mm
- Spine text:
  - one line, up to 14 pt, smallest 6 pt, cut with "…";
  - 2 mm clear each side and 10 mm at top and bottom;
  - none at ≤ 80 inside pages or a spine < 6 mm;
  - colour `#1f1f1f` or `#f6efe0`, whichever contrasts more;
  - with volumes the text is "Title · 2".
- Spine fill:
  - the back page's paper base colour;
  - if the back page has `bgPhotoId`: the cover page's `paperColor` if set, else `#2b2b2b`.
- Inside file: same pages with index 0 and the last index replaced by blank white pages (`paperColor` `#ffffff`, no elements). Count and sides unchanged.
- File names:
  - `<title>[ - <name>][ (k)][ - Volume v][ - inside| - cover].pdf`;
  - several files are zipped as today.
- Volume line:
  - text: "Volume 2 · Days 7–12", "Volume 2 · Day 7", or "Volume 2";
  - placed under the title spot, or under the dates when present;
  - size: 40% of the title size, clamped to 9–16 pt, shrinking towards 7 pt if needed so it overlaps nothing.
- Copy (exact strings):
  - "Inside the book"
  - "Separate cover for a print shop"
  - "Softcover"
  - "Hardcover"
  - "No title on the spine: 80 pages or fewer"
  - "Estimate — check your print shop's calculator"
  - "The spine is too narrow for its full title"
  - "Hardcover shops differ: check the spine and wrap against your shop's template."
  - "Most pages your shop takes"
  - "This book has N pages; your shop takes up to M"
  - "Volume v has N pages; your shop takes up to M"
  - "Use the worked-out width"
- Commits: short imperative subject, a body that says why, and **never** a `Co-Authored-By` line. Never push.

## Review Focus

1. **A book with no day numbers** (all `page.day` undefined) split into volumes: the split must still work on spread boundaries, and the line must read "Volume 2". This is pinned in Task 2.
2. **A volume count larger than the possible split points** (a short book): the count must clamp to what can be split. No empty volume and no crash. This is pinned in Task 2.
3. **A panorama next to an ideal cut point:** the cut must never fall between its halves. This is pinned in Task 2.
4. **Hardcover with a wrap smaller than the bleed** (wrap 0–2 mm): the sheet must use `r = wrap`, and the panels' extra bleed must be cropped off at the sheet edge, not spill past it. This is pinned in Task 3.
5. **A friend's copy together with volumes and separate cover:** every file gets a unique name, and each friend's cover panel shows their name and the volume line. This is pinned in Task 3.

---

### Task 1: Print-shop settings, spine width and spine text plan

**Files:**
- Create: `src/core/pdf/printShop.ts`
- Modify:
  - `src/core/model.ts` (`Book.printShop?`, `ExportSettings`)
  - `src/core/serialize.ts` (key whitelist, sanitising printShop)
  - `src/core/ops.ts` (`setPrintShop`)
- Test: `tests/unit/print-shop.test.ts`, `tests/unit/serialize.test.ts`

**Interfaces:**
- Produces:
  - `type PrintShop = { binding: 'softcover' | 'hardcover'; spineMm?: number; wrapMm?: number; maxPages?: number }` in model.ts. `Book.printShop?: PrintShop`.
  - `ExportSettings = { quality; coverMode: 'same-pdf' | 'separate'; perPerson; includePlainCopy; volumes?: number }`.
  - In `printShop.ts`:
    - `printShopOf(book): Required<Pick<PrintShop,'binding'>> & { spineMm?: number; wrapMm: number; maxPages: number }`. Defaults: softcover, wrap = bleed (softcover) or 20 (hardcover), maxPages 200.
    - `spineWidthMm(insidePages: number, ps: PrintShop | undefined): { mm: number; estimate: boolean; typed: boolean }`.
    - `spineColor(back: Page, cover: Page, book: Book): string` and `spineInk(fill: string): '#1f1f1f' | '#f6efe0'`.
    - `spineText(title: string, volume: number | null, spineMm: number, trimH: number, insidePages: number): SpineText`, with `type SpineText = { text: string | null; sizePt: number; reason: 'ok' | 'cut' | 'thin-book' | 'narrow' }`.
  - `setPrintShop(patch: Partial<PrintShop> | null): Op` in ops.ts. `null` clears the field, and `spineMm: undefined` in a patch removes the typed width.

- [ ] **Step 1: Write the failing tests** in `tests/unit/print-shop.test.ts`:
  - `spineWidthMm`:
    - softcover 100 → `{mm: 7.2, estimate:false}`. 100/17.48+1.524 = 7.245 → 7.2.
    - hardcover 24 → 6, 84 → 6, 85 → 13, 334 → 25.
    - hardcover 335 → `estimate: true` with 25 < mm < 26. 800 → 54. 10 → 6.
    - a typed `spineMm: 9.5` → `{mm: 9.5, typed: true}` for both bindings.
  - `printShopOf`:
    - defaults `{binding:'softcover', wrapMm: book.bleed, maxPages: 200}`;
    - hardcover with no wrap → `wrapMm 20`.
  - `spineText`:
    - 80 pages → `{text:null, reason:'thin-book'}`;
    - 84 pages with a 5.9 mm spine → `reason:'narrow'`;
    - 120 pages, 8 mm spine, short title → `reason:'ok'` and `sizePt ≤ 14`;
    - a 200-character title on a 210 mm trim height → `reason:'cut'`, text ending "…", `sizePt ≥ 6`;
    - with volume 2 → text starts with the title and ends "· 2", or the "…" cut keeps " · 2". *(Ruling: the cut shortens the title, never the volume number.)*
  - `spineInk('#2b2b2b')` → `'#f6efe0'`; `spineInk('#f3ead8')` → `'#1f1f1f'`.
  - `spineColor`:
    - a back page with `bgPhotoId` and a cover `paperColor` '#334455' → '#334455';
    - without `paperColor` → '#2b2b2b';
    - otherwise `paperSpec(back).base`.
  - `setPrintShop`:
    - `setPrintShop({binding:'hardcover'})` on a book without the field gives `{binding:'hardcover'}`;
    - `setPrintShop({spineMm: undefined})` removes `spineMm`;
    - `setPrintShop(null)` deletes the field.

  In `tests/unit/serialize.test.ts`:
  - a saved book with `printShop: {binding:'hardcover', spineMm: 12, wrapMm: 18, maxPages: 300}` round-trips;
  - `printShop: {binding:'paper'}` loads with `printShop` undefined and the rest intact;
  - `spineMm: 200` is dropped, and the valid keys are kept.

- [ ] **Step 2: Run them to make sure they fail**

  Run: `npx vitest run tests/unit/print-shop.test.ts tests/unit/serialize.test.ts`

  Expected: FAIL (module not found, or printShop is not kept).

- [ ] **Step 3: Implement.**
  - **Spine text fit:** one line. The estimated length is `codepoints × 0.6 × em`, where `em = sizePt × PT_TO_MM`. The line height is `sizePt × PT_TO_MM × (LINE_HEIGHT + 0.15)`.
    - The available length is `trimH − 20`, and the available thickness is `spineMm − 4`.
    - Try sizes from 14 down to 6 in 0.5 pt steps, and take the first where both fit.
    - If none fits with the full text at 6 pt, but a 6 pt line fits the thickness, cut the title to fit at 6 pt and use `reason 'cut'`.
    - If not even a 6 pt line fits the thickness, use `'narrow'`.
    - The 80-page check comes first, then `spineMm < 6`.
  - **Contrast:** the WCAG relative-luminance contrast ratio.
  - **serialize:** add `'printShop'` to the key whitelist. Then sanitise: keep the object only if `binding` is valid, and keep each number only if it is finite and in range.

- [ ] **Step 4: Run the tests** — the Step 2 command, expecting PASS. Then run `npx tsc -b`. Fix every `coverMode: 'same-pdf'` literal so it still type-checks; no behaviour change.

- [ ] **Step 5: Commit** — subject "Add print-shop settings and spine width".

---

### Task 2: Volumes

**Files:**
- Create: `src/core/pdf/volumes.ts`
- Test: `tests/unit/volumes.test.ts`

**Interfaces:**
- Consumes: `padToMultipleOf4` (spreads.ts), `coverSpots`, `text` (diary.ts), `stylePaper`, `currentCover`.
- Produces:
  - `maxVolumes(pages: Page[]): number`: 1 plus the number of usable split points.
  - `splitPoints(pages: Page[], count: number): number[]`: the sorted indices `i` (odd, so a volume starts at a left page) where volumes 2…n begin. The count is clamped to `maxVolumes`.
  - `volumeLabel(v: number, pages: Page[]): string`.
  - `volumePages(book: Book, copyPages: Page[], count: number): Page[][]`. It takes the copy's pages from `pagesForCopy` and returns each volume's full page list: cover with the volume line, front matter (volume 1 only), its body pages, then the back page, padded to a multiple of 4 with the style's notes paper. With `count ≤ 1` it returns `[copyPages]` unchanged.
- **Split points:**
  - **Body:** the pages after the last `crew` or `dedication` page and before the `back` page.
  - **A usable split point** is an odd index `i` inside the body, with at least one body page before it and one after it.
  - **Ideal points:** cut `n` volumes at `total × k / n`, where `total` is the page count from cover to back. After each cut, recompute on the remaining pages.
  - **Choosing:** prefer the usable point nearest the ideal one where `pages[i].day !== pages[i-1].day` and both are defined, if it is within ±4 pages. Otherwise take the nearest usable point.
  - Ties go to the earlier point. Points must be strictly increasing.

- [ ] **Step 1: Write the failing tests:**
  - **Every split point is odd:** a 40-page book of `content` pages with `day` 1…10 (four pages each) split into 3 gives every point odd.
  - **Day starts win:** each point lands on a day start when one is within ±4. Assert `pages[i].day !== pages[i-1].day`.
  - **No day numbers:** splits into 2 at an odd index near the middle. `volumeLabel` gives "Volume 2".
  - **Count clamps:** asking for 50 volumes on a 12-page book returns at most `maxVolumes` volumes, none with an empty body.
  - **Panoramas stay whole:** with a panorama pair at indices 19 and 20 and the ideal point at 20, no point equals 20. Assert that for every point `i`, `pages[i]` holds no right-half panorama element.
  - **Labels:** "Volume 2 · Days 7–12" (days 7 to 12), "Volume 3 · Day 7" (one day).
  - **Volume pages:**
    - each volume is a multiple of 4, `[0].kind === 'cover'`, and its last page is `kind === 'back'`;
    - volume 1 keeps the crew and dedication pages, and later volumes have none;
    - every body page keeps its side: for each body page, `pageSide(index in volume) === pageSide(index in book)`.
  - **Volume line on the cover:**
    - a text element whose text is the label, with box `y ≥` the bottom of the title spot (or of the dates spot when there are dates);
    - for each of the four cover designs at the smallest trim preset, the volume line's box overlaps no other cover element's box;
    - font size between 7 and 16.
  - **No split:** `volumePages(book, pages, 1)` returns `[pages]` (the same array contents).

- [ ] **Step 2: Run them to make sure they fail:** `npx vitest run tests/unit/volumes.test.ts`, expecting FAIL.

- [ ] **Step 3: Implement** `volumes.ts`.
  - The volume line uses `text(book, box, label, null, sizePt, { align: 'center' }, design)`.
  - It is centred like the title.
  - Its height is one line at `sizePt`.
  - Shrink in 0.5 pt steps to 7 pt while it overlaps any element.

- [ ] **Step 4: Run the tests,** expecting PASS. Then run `npx tsc -b`.

- [ ] **Step 5: Commit** — subject "Split a long book into volumes at export".

---

### Task 3: Inside files, cover sheet and the export run

**Files:**
- Create: `src/core/pdf/coverSheet.ts`
- Modify: `src/core/pdf/plan.ts`, `src/core/pdf/export.ts`
- Test: `tests/unit/cover-sheet.test.ts`, `tests/unit/pdf.test.ts` (existing), `tests/unit/export-worker.test.ts` if its fakes need the new settings

**Interfaces:**
- Consumes: Task 1's `printShopOf`, `spineWidthMm`, `spineText`, `spineColor`, `spineInk`. Task 2's `volumePages`.
- Produces:
  - In plan.ts:
    - `insidePages(pages: Page[]): Page[]`.
    - `interface PlannedFile { member: CrewMember | null; volume: number | null; part: 'book' | 'inside' | 'cover'; fileName: string; pages: Page[] }`. For `part 'cover'`, `pages` is `[front, back]` and `pageCount` is 1.
    - `plannedFiles(book, s): PlannedFile[]`. It replaces `plannedCopies` in `exportAll`. Keep `plannedCopies` exported and unchanged for its existing callers and tests.
  - In coverSheet.ts:
    - `sheetGeometry(book: Book, spineMm: number): { r: number; W: number; H: number; S: number; sheetW: number; sheetH: number; trim: Box; back: Box; spine: Box; front: Box }`, all in mm from the sheet's top-left. `r` is `printShopOf(book).wrapMm` for hardcover and `book.bleed` for softcover.
    - `buildCoverPdf(book, s, deps, front: Page, back: Page, insidePageCount: number, volume: number | null, run): Promise<Uint8Array>`.
  - In export.ts:
    - `buildPdf` gains an optional `pages?: Page[]` parameter in `run`, defaulting to `pagesForCopy(book, dedicateTo)`.
    - `ExportProgress` keeps its fields. `copy` and `copies` now count planned files.
- **Cover drawing order:**
  1. Fill the back side (x < r + W + S/2) and the front side of the sheet outside the trim with each panel's `paperSpec(...).base`.
  2. Embed each panel. Draw it in a scratch `PDFDocument` with the existing `drawBackground` and `drawElement` at bleed `b`, then `sheet.embedPage(scratchPage, boundingBox)`.
     - The bounding box keeps the bleed on the outer, top and bottom edges, but only `min(b, r)` of it.
     - It crops at the trim on the spine edge.
     - Place the panel so its trim corner lands on the panel box.
  3. Fill the spine rectangle, full sheet height, with `spineColor`.
  4. If `spineText(...).text` is set, draw it as a text element rotated 90°, so it reads top to bottom.
     - Use the book style's title font and `spineInk`.
     - Use a `DrawContext` whose `page` is the sheet and whose `book` has `bleed: r`, so trim coordinates map to the sheet.
     - The element box is centred on the spine centre: `w = H − 20`, `h` = one line.
  5. Set MediaBox and BleedBox to the whole sheet, and TrimBox to `geometry.trim`, converted to pt with y flipped.
- **File planning:**
  - For each copy (same member list and duplicate-name rule as `plannedCopies`), then for each volume (`volumePages`, or one when no split):
    - `same-pdf`: one `book` file.
    - `separate`: an `inside` file with `insidePages(volume pages)`, then a `cover` file with the volume's cover page and back page.
  - The cover file's spine uses the inside file's page count.
  - `volume` is null when there's no split.
  - Name suffix order: duplicate ` (k)`, then ` - Volume v`, then ` - inside` or ` - cover`.

- [ ] **Step 1: Write the failing tests:**
  - **Inside pages:** for a 24-page book, `insidePages` has 24 pages; pages 0 and 23 have no elements and `paperColor '#ffffff'`; pages 1–22 are the same objects.
  - **Sheet geometry, softcover:** `sheetGeometry` for an 8 in book (203.2 × 203.2), bleed 3, spine 7.2: `sheetW = 3+203.2+7.2+203.2+3`, `front.x = 3+203.2+7.2`, and `trim = {x:3, y:3, w:413.6, h:203.2}`.
  - **Sheet geometry, hardcover:** hardcover wrap 20 gives `r = 20`; hardcover wrap 1 gives `r = 1`.
  - **File planning:**
    - `same-pdf` with no volumes is identical to `plannedCopies` (names and order), with every part `'book'`.
    - `separate` with 2 crew and volumes 2 gives 8 files, all names unique. Example: "Trip - Asha - Volume 2 - cover.pdf".
    - Each cover file's `pages[0]` holds Asha's copy-name text and the volume line.
  - **Cover PDF:** `buildCoverPdf` with fake deps (as in `pdf.test.ts`) gives a PDF that:
    - has 1 page whose MediaBox width is `mmToPt(sheetW)`;
    - has a TrimBox equal to `geometry.trim` in pt;
    - for a 120-page inside count, has spine text drawn (through the `trace` hook: a text event with the title);
    - for 80 pages, has no spine text event.
  - **Narrow wrap:** hardcover wrap 1 with bleed 3 gives MediaBox width `mmToPt(1+W+S+W+1)`.
  - **exportAll:** in `pdf.test.ts`, `exportAll` with `coverMode 'separate'` and no crew returns 2 files.
    - The inside file has the book's page count.
    - The cover file has `pages: 1`.
    - With the default settings, `exportAll`'s files and page counts match today's.

- [ ] **Step 2: Run them to make sure they fail:** `npx vitest run tests/unit/cover-sheet.test.ts tests/unit/pdf.test.ts`, expecting FAIL.

- [ ] **Step 3: Implement** `coverSheet.ts` and the plan.ts and export.ts changes.
  - Progress `total` is the sum of each file's page count, with a cover file counting 2 (two panels).
  - The download is zipped when there is more than one file. That is already the rule for more than one copy; apply it to files.

- [ ] **Step 4: Run the tests,** expecting PASS. Then run `npx tsc -b` and `npx vitest run`, expecting all to pass.

- [ ] **Step 5: Commit** — subject "Export an inside file and a wide cover with spine".

---

### Task 4: Export screen "Print shop" group

**Files:**
- Modify: `src/ui/ExportScreen.tsx` and its CSS (if the group needs styles; follow the existing `tb-export__*` classes)
- Test: `tests/unit/export-screen.test.tsx`, `tests/e2e/export.spec.ts`

**Interfaces:**
- Consumes:
  - Task 1: `printShopOf`, `spineWidthMm`, `spineText`, `setPrintShop`.
  - Task 2: `maxVolumes`, `volumePages`, `volumeLabel`.
  - Task 3: `plannedFiles`, `insidePages`.
- Produces: the UI only.

**Behaviour:**
- **The group:**
  - A `<fieldset>` with legend "Print shop", after "Copies and quality".
  - Cover radios: "Inside the book" (the default) and "Separate cover for a print shop". This is local state, sent as `coverMode`.
- **When separate:**
  - Binding radios, "Softcover" and "Hardcover", saved with `apply(setPrintShop({binding}))`.
  - A "Spine width (mm)" number input, showing `spineWidthMm(...).mm` for the book's inside page count (or the first volume's, when split).
    - Typing saves `spineMm`, using a `mergeKey` as the margin inputs do.
    - When a width is typed, it shows "your value" and a "Use the worked-out width" button, which sends `setPrintShop({spineMm: undefined})`.
    - With volumes, it adds "Used for every volume".
  - Hardcover only: a "Wrap edge (mm)" input.
  - Notes, each shown only when it applies:
    - "No title on the spine: 80 pages or fewer"
    - "Estimate — check your print shop's calculator"
    - "The spine is too narrow for its full title" (reason `cut` or `narrow`)
    - "Hardcover shops differ: check the spine and wrap against your shop's template." (hardcover)
- **Always shown:**
  - "N pages".
  - "Most pages your shop takes" as a number input (`maxPages`).
  - When pages > maxPages:
    - "This book has N pages; your shop takes up to M";
    - a "Split into [k] volumes" checkbox, with the count input defaulting to `ceil(N / M)` and clamped to 2…`maxVolumes`;
    - when checked, one line per volume: its label and page count, plus "Volume v has N pages; your shop takes up to M" for any volume still over the limit.
  - The split is sent as `volumes`.
- **Before exporting:** the file count line uses `plannedFiles(book, settings).length`. For example, "6 files", replacing the copies count wording where it states a number.
- **Disabled while running:** every new control, as the existing controls are.

- [ ] **Step 1: Write the failing tests** in `export-screen.test.tsx`:
  - The default `coverMode` sent to `run` is `'same-pdf'`, with `volumes` absent.
  - Choosing "Separate cover for a print shop" shows the binding radios and the spine input. Exporting sends `coverMode 'separate'`.
  - "Hardcover" calls `apply` and the book's `printShop.binding` becomes `'hardcover'`. The wrap input appears, along with the hardcover note.
  - Typing 9.5 in the spine input saves `spineMm 9.5`. "Use the worked-out width" removes it.
  - A 24-page book shows "No title on the spine: 80 pages or fewer".
  - A book with more pages than the max shows the over-limit warning and the split checkbox. Checking it sends `volumes: ceil(N/M)` and lists the volume labels.

  In `tests/e2e/export.spec.ts`, add a test:
  - choose "Separate cover for a print shop" and export with downloads;
  - assert a zip downloads containing a "- inside.pdf" and a "- cover.pdf". Read the zip's names with the helper the existing export e2e uses; if there is none, use the `ExportResult` text the screen shows.

- [ ] **Step 2: Run them to make sure they fail:** `npx vitest run tests/unit/export-screen.test.tsx`, expecting FAIL.

- [ ] **Step 3: Implement the group.**

- [ ] **Step 4: Run the checks:**
  - `npx vitest run tests/unit/export-screen.test.tsx`, then `npx tsc -b`, then `npx vitest run`.
  - Then `npx playwright test` alone, in the foreground.
  - Expected: all pass.

- [ ] **Step 5: Commit** — subject "Add the print-shop group to the Export screen".
