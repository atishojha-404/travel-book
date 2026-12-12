# Layouts and Special Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a per-page **Layout** picker, which rearranges a page's photos, and a **Special page** menu, which
inserts Trip stats, Packing list, Best moments and Crew awards pages.

**Architecture:**
- Both features are pure ops over the existing element types.
- `src/core/layout/pageLayouts.ts` describes the layouts (cells per layout) and `applyLayout`.
- `src/core/layout/specialPages.ts` builds pages from text, photo, tape, sticker and stamp elements.
- The renderers, the PDF and the saved format are untouched, except for one new text role, `'body'`.

**Tech Stack:** React 19, TypeScript, Vite 6, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-layouts-extra-pages-design.md`. It is binding. Its "Details settled
after the builder check" section overrides older lines.

**Branch:** `layouts-pages`, from `main`.

## Global Constraints

- Saved format:
  - It stays `version: 1`.
  - The only format change: `TextRole` gains `'body'`, which is accepted by `TEXT_ROLES` in `src/core/serialize.ts`.
  - There are no new page kinds and no new element types.
- No changes to `src/core/pdf/draw.ts` or the render components' drawing.
  - The legacy fixture, the Diary layout snapshot and the PDF legacy hash test in `tests/unit/pdf.test.ts` stay
    unchanged.
  - `tiltFor` stays unchanged.
- Layout photos and what a layout keeps:
  - A layout photo is a `photo` element with no `role`.
  - A layout never changes any element's `crop`, `frame`, `filter`, `caption` or `photoId`, never changes element
    order, and never moves or changes non-photo elements, except tape that belongs to a moved photo.
- Tape belongs to a photo when its centre is within 6 mm of that photo's rotated top-centre.
  - It is re-made for polaroid placements, and only if it existed.
  - It is removed otherwise.
  - A re-made tape takes the old tape's array slot.
- The layout area:
  - It is the page's safe box (`safeBox(book, side)`).
  - If there is a heading, the area starts 2 mm below it. The heading is the lowest-bottomed `text` with role
    `day-heading` or `title` whose top lies in the top quarter of the safe box.
- Layouts by number of layout photos (n), as id: label:

  | n | Layouts |
  |---|---|
  | 1 | `full`: Full page; `centre`: Framed centre |
  | 2 | `side`: Side by side; `stacked`: Stacked; `overlap`: Overlapping |
  | 3 | `big2`: One big, two small; `row3`: Three in a row |
  | 4 | `grid4`: Grid of four; `big3`: One big, three small |
  | 5–6 | `grid6`: Grid of six |
  | any n ≥ 1 | `scatter`: Scattered |

  - The straight layouts, which use rotation 0 for polaroids, are `full`, `grid4` and `grid6`.
  - Polaroids are placed like `polaroid()` in `src/core/layout/diary.ts`, with `tiltFor(id)`. Other frames fill
    their cell inset by 2 mm, at rotation 0.
  - `overlap`: two photos at 60% of the area width, one up-left at −4° and one down-right at +5°. The photo later in
    the array goes down-right.
  - `scatter`: tilt from `scatterTilt(id)`, ±3–8° and stable. Centres sit on a jittered grid with ceil(√n) columns
    and up to 12% jitter, stable per id. Size is the cell × 1.15.
- Special pages:
  - Each is a `content` page placed where **Add page** would place it, with the same paper and repad (reuse
    `insertPageAfter`'s rules).
  - Adding one is one undo step.
  - Titles use role `title`. Stat numbers use `title`. Labels, packing lines and awards use `body`. Awards-page names
    use `crew-name`. Awards-page faces use role `crew-face`.
- Exact copy:
  - Titles: "Our trip in numbers", "What we packed", "Best moments", "Crew awards".
  - Stat labels: Days, Photos, Places, Kilometres, Crew, and the date range from `formatRange`.
  - Stamp: "THE END?".
  - Disabled reasons: "Pick some photos first", "Add your crew first".
  - Packing lines, each prefixed "– ": Passport and tickets, Phone and charger, Camera, Comfortable shoes, Rain
    jacket, Sunscreen, Snacks for the road, Something to read.
  - Packing sticker: `tw:1f392`.
  - Awards, in order and wrapping: Chief navigator, Snack keeper, Early riser, Photographer in chief, Best travel
    playlist, Always lost, always happy, Bargain hunter, Last one to bed, Map reader, Keeper of the plan.
- Stats rules:
  - Days are the calendar days in `dateRange`.
  - Photos is `picks.length`.
  - Places are the distinct trimmed, case-insensitive `place` fields of Day details, Ticket and Postcard pieces,
    excluding the value `newPiece` would give that kind in this book.
  - Kilometres: sum numbers matching `/(\d+(?:[.,]\d+)?)\s*km\b/i` in Day details `distance`, rounded.
  - Crew is `crew.length`.
  - Cards with 0 or no data are omitted. The grid fills in order and is centred.
- Best moments:
  - Dated picks first: with D days ≥ 4, take the first photo of days round(i × (D − 1) / 3), i = 0..3. Otherwise
    take evenly spaced dated photos.
  - Undated photos fill in only if there are fewer than 4 dated, and get an empty caption.
  - Dated captions are `Day N · <shortDate>`.
- Crew awards: 9 members per page (3 × 3), more pages for more members, capped at `MAX_CREW`.
- UI accessibility:
  - The Layout panel is a `role="group"` labelled "Layout", made of plain buttons with a preview and a visible label.
    Previews are `aria-hidden`.
  - The Special page menu follows the Add piece menu pattern. Disabled items have `aria-disabled` and show their
    reason.
  - Accessible names contain the visible labels.
- Commits have no co-author line. Never push.

## Review Focus

1. **A page with a hand-added sticker and text over its photos.** After a layout change, the sticker and text are
   untouched and still drawn above or below exactly as before. (Task 3 test.)
2. **A photo the person cropped tightly onto a face.** After any layout, `crop` is identical. (Task 3 test.)
3. **A page whose polaroid tape was deleted.** No tape appears after a layout change. (Task 3 test.)
4. **A trip with undated photos only, or with 1 photo.** Best moments still makes a sensible page. (Task 4 test.)
5. **A crew of 10.** Crew awards makes 2 pages, and the 10th member gets "Keeper of the plan". (Task 4 test.)

---

### Task 1: The body text role

**Files:**
- Modify: `src/core/model.ts` (`TextRole`), `src/core/serialize.ts:73` (`TEXT_ROLES`), `src/core/styles.ts`
  (`roleDefault`, `sizeFactor`)
- Test: `tests/unit/serialize.test.ts`, `tests/unit/look.test.ts`

**Interfaces:**
- Produces: `TextRole` includes `'body'`. `roleDefault(style, cover, 'body', onCover)` returns
  `{ font: STYLES[style].bodyFont, color: STYLES[style].ink }`. `sizeFactor('body', font)` follows the rule the
  other body-font roles use (read `sizeFactor`).

- [ ] **Step 1: Write the failing tests.**
  - A text with `role: 'body'` round-trips through serialize.
  - `applyStyle('minimal')` on a diary book moves an untouched body text from `kalam` to `nunito` and the ink to
    `#222222`.
  - A body text whose font was changed by hand keeps it.
- [ ] **Step 2:** Run `npx vitest run tests/unit/serialize.test.ts tests/unit/look.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS, with the legacy and snapshot tests unchanged.
- [ ] **Step 5:** Commit: "Add a body text role that follows the book style".

### Task 2: Layout cells

**Files:**
- Create: `src/core/layout/pageLayouts.ts` (geometry part)
- Test: new `tests/unit/page-layouts.test.ts`

**Interfaces:**
- Produces:
  - `type LayoutId = 'full'|'centre'|'side'|'stacked'|'overlap'|'big2'|'row3'|'grid4'|'big3'|'grid6'|'scatter'`
  - `LAYOUT_LABEL: Record<LayoutId,string>`
  - `layoutsFor(n: number): LayoutId[]`, in the table's order with `scatter` last. It returns `[]` for n = 0.
  - `STRAIGHT: ReadonlySet<LayoutId>`
  - `layoutCells(id: LayoutId, area: Box, n: number, ids: string[]): Cell[]`, with
    `Cell = { box: Box; rotation?: number }`. Rotation is set only by `overlap` and `scatter`. `ids` are the photo
    ids in assignment order, for stable jitter.
  - `scatterTilt(id: string): number`, giving ±3–8°.
  - `full` is the whole area.
  - `centre` is 70% of the area, centred.
  - `big2` matches today's `cellsFor(3)`: the top half, then two halves below.
  - `big3`: the top 60%, then three equal cells below.
  - `grid6`: 2 columns × 3 rows on a portrait area, 3 × 2 on a landscape one. For n = 5 it uses the first 5 cells.

- [ ] **Step 1: Write the failing tests.**
  - `layoutsFor` for n = 0…7 matches the table.
  - For every id and every allowed n, there are exactly n cells and every cell lies inside the area. For `overlap`
    and `scatter`, check the unrotated boxes, within 15% overflow for scatter.
  - The `big2` cells equal `cellsFor(3, area)` from diary.ts.
  - `scatterTilt` is stable, with |t| in [3, 8], and both signs occur across 20 ids.
  - Scatter cells are stable for the same ids.
- [ ] **Step 2:** Run `npx vitest run tests/unit/page-layouts.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Export `cellsFor` from diary.ts if needed, without changing it.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit: "Describe the page layouts as cells".

### Task 3: applyLayout

**Files:**
- Modify: `src/core/layout/pageLayouts.ts`. Export from diary.ts whatever helper is needed (`polaroid` placement and
  tape placement may be split so that tape is optional; keep `autoLayout`'s output identical).
- Test: `tests/unit/page-layouts.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `layoutPhotos(page: Page): PhotoEl[]`: photos with no role, in reading order (by box centre, top to bottom, then
    left to right).
  - `layoutArea(book: Book, page: Page, pageIndex: number): Box`
  - `applyLayout(pageId: string, id: LayoutId): Op`. It returns the same book if the page is missing, is not
    `content`, or `id` is not in `layoutsFor(n)`.

- [ ] **Step 1: Write the failing tests.** Use a fixture page with a day heading, three polaroids each with its tape,
  a hand-placed sticker, a text note, a piece, and a fourth tape far from any photo.
  - `grid4` isn't offered for 3 photos, so it returns the same book. `row3` moves the photos.
  - Element ids, order and count are unchanged.
  - Every crop, frame, filter, caption and photoId is unchanged.
  - The sticker, the note, the piece, the heading and the far tape are deep-equal to before.
  - Each belonging tape keeps its array index and sits at its photo's new top-centre.
  - All photos sit inside `layoutArea`, which starts 2 mm below the heading.
  - A page with a `title` text in the top quarter: the area starts below it.
  - A polaroid with no tape gets none.
  - A `border`-frame photo fills its cell inset by 2 mm at rotation 0.
  - In `full`, `grid4` and `grid6`, polaroids are at rotation 0.
  - `overlap`: the later-in-array photo is lower-right.
  - Role photos (`crew-face`, `cover-hero`) are never moved.
  - It is one undo step through `useBook().apply`, or the ops-level equivalent used by other op tests.
  - Review Focus 1–3 are covered by these assertions.
- [ ] **Step 2:** Run the focused test. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS, with the Diary snapshot unchanged.
- [ ] **Step 5:** Commit: "Rearrange a page's photos into a chosen layout".

### Task 4: Special page builders

**Files:**
- Create: `src/core/layout/specialPages.ts`
- Modify: `src/core/ops.ts`: add `insertPagesAfter(afterIndex, pages: Page[])`, sharing `insertPageAfter`'s
  placement, paper and repad.
- Test: new `tests/unit/special-pages.test.ts`, `tests/unit/ops.test.ts`

**Interfaces:**
- Consumes:
  - from diary.ts: `text()` (export it if needed), `MAX_CREW`, the crew-cell geometry (factor a shared helper out of
    `layoutCrewPage` without changing its output);
  - `groupByDay` and `correctedTime` from `src/core/media.ts`;
  - `newPiece` from `src/core/pieces.ts`, for the example values;
  - Task 2 and 3 cells, for Best moments.
- Produces:
  - `type SpecialKind = 'stats'|'packing'|'moments'|'awards'`
  - `SPECIAL_LABEL`: Trip stats, Packing list, Best moments, Crew awards
  - `specialDisabled(kind, book): string | null`: the reason, or null
  - `buildSpecial(kind, book, items: MediaItem[], side: 'left'|'right'): Page[]`: one page, or several for awards
  - `tripStats(book): { label: string; value: string }[]`: the cards, exported for tests
  - `insertSpecial(kind, afterIndex, items): Op`

- [ ] **Step 1: Write the failing tests.**
  - **Stats:**
    - Days for 2024-11-02..2024-11-05 is 4.
    - Places counts "Pokhara" and "pokhara " once, ignores a Ticket "Kathmandu" example and a Postcard equal to the
      book title, and counts a Ticket "Bhaktapur".
    - Kilometres from "8.5 km", "12km" and "about 3 km" is 24; "far" is ignored.
    - Zero cards are omitted.
  - **Packing:**
    - exact title, lines and sticker `tw:1f392`;
    - body role on the lines.
  - **Best moments:**
    - 6 dated days pick days 1, 3, 4, 6, i.e. round(i × 5 / 3) → 0, 2, 3, 5;
    - captions "Day N · <shortDate>";
    - 2 dated + 3 undated photos give 4 photos, with the undated ones' captions empty;
    - 1 photo gives 1 photo;
    - no picks → disabled with "Pick some photos first".
  - **Awards:**
    - 10 crew give 2 pages;
    - the 10th member's award is "Keeper of the plan" and the 11th wraps to "Chief navigator";
    - faces have role `crew-face`;
    - no crew → "Add your crew first".
  - **All pages:**
    - every element lies inside `safeBox` for its side;
    - `applyStyle('vintage')` moves the title and body text fonts.
  - **Ops:**
    - `insertSpecial` adds the pages where `insertPageAfter` would, with the same paper;
    - the page count stays a multiple of 4;
    - it is one op.
- [ ] **Step 2:** Run `npx vitest run tests/unit/special-pages.test.ts tests/unit/ops.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Geometry within the spec is the implementer's call, tuned by eye in Task 6.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS, with the crew page and Diary snapshot
  unchanged.
- [ ] **Step 5:** Commit: "Build trip stats, packing list, best moments and crew awards pages".

### Task 5: The Layout panel

**Files:**
- Create: `src/ui/Editor/PageLayout.tsx`
- Modify: `src/ui/Editor/Inspector.tsx`: show the panel above the page paper controls when a content page is
  selected and no element is.
- Test: new `tests/unit/page-layout-panel.test.tsx`

**Interfaces:**
- Consumes: `layoutsFor`, `LAYOUT_LABEL`, `layoutCells`, `layoutArea`, `layoutPhotos`, `applyLayout`.
- Produces:
  - `<PageLayout book page pageIndex onApply(id) />`.
  - The previews are SVGs of the cells on a page of the trim's proportion, each with a small rectangle per cell,
    rotated as the cell is.

- [ ] **Step 1: Write the failing tests.** Use the real Editor with BookProvider.
  - A content page with 3 photos shows a group "Layout" with buttons "One big, two small", "Three in a row" and
    "Scattered".
  - Clicking "Three in a row" applies it as one undo step.
  - A page with no layout photos, or the cover, shows no Layout group.
  - The buttons are plain buttons, not radios, and arrow keys do nothing.
  - Previews are `aria-hidden`.
- [ ] **Step 2:** Run the focused test. Expected: FAIL.
- [ ] **Step 3:** Implement. Style it like the existing Inspector panels (theme.css tokens), in light and dark.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit: "Let a page's layout be chosen from the side panel".

### Task 6: The Special page menu, e2e test and screenshots

**Files:**
- Modify:
  - `src/ui/Editor/Editor.tsx`: the Special page menu next to Add page, with the lucide `Sparkles` icon.
  - `src/ui/Workspace.tsx`: pass `items` to Editor, as it does to other screens.
- Test: new `tests/unit/special-page-menu.test.tsx`; `tests/e2e/edit.spec.ts`

**Interfaces:**
- Consumes: `SPECIAL_LABEL`, `specialDisabled` and `insertSpecial`, plus the Add piece menu's keyboard handling.
  Reuse it by factoring a small shared `MenuButton` component if that keeps the code DRY.
- Produces: the menu, four items in `SpecialKind` order.
  - Choosing an item inserts the page or pages after the pages being viewed, in one undo step, and the view moves to
    the new page.
  - A disabled item shows its reason, has `aria-disabled`, and does nothing when chosen.

- [ ] **Step 1: Write the failing tests:**
  - the menu lists the four items;
  - Trip stats inserts a page whose text includes "Our trip in numbers";
  - with no crew, Crew awards is disabled with "Add your crew first";
  - keyboard: arrows, Escape returning focus, Enter;
  - one undo step.
- [ ] **Step 2:** Run the focused test. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Add the e2e test "a chosen layout and special pages print": choose Grid of four on a 4-photo page,
  or the layout available on the fixture's page; add Trip stats and Crew awards; export; expect the `__tbTrace`
  texts "Our trip in numbers" and "Chief navigator".
- [ ] **Step 5:** Run `npx tsc -b && npx vitest run && npx playwright test`. Expected: all PASS.
- [ ] **Step 6: Screenshots.** Save to `/tmp/claude-1000/s/012285209984/scratchpad/layout-shots/`, in light and
  dark:
  - every layout on a 4-photo page, and on 1-, 2- and 3-photo pages;
  - each special page in all four styles;
  - the Layout panel;
  - the Special page menu open;
  - a PDF page of Trip stats via `pdftoppm`.

  View them, and tune geometry in `specialPages.ts` and `pageLayouts.ts` only. Re-run the tests.
- [ ] **Step 7:** Commit: "Add special pages from the editor".
