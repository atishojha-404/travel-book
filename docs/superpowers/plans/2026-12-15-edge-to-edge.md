# Edge to Edge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-photo content page can take an "Edge to edge" layout that runs the photo into the bleed, the print check accepts deliberate bleed, and the editor cuts drawn content off at the trim.

**Architecture:** A new `LayoutId` `'edge'` in `src/core/layout/pageLayouts.ts` whose area is the bleed box below the heading; `applyLayout` gets three edge-only extras (frame none, tape gone, photo first). `src/core/printCheck.ts` learns which sides of an unrotated photo reach the bleed line. `PageView` wraps each element's drawn content in a CSS `clip-path` polygon that is the trim box in the element's own coordinates, so handles and the element's hit box stay unclipped.

**Tech Stack:** React 19, TypeScript, Vitest (happy-dom), Playwright, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-12-15-edge-to-edge-design.md`

## Global Constraints

- Layout id `'edge'`, label `'Edge to edge'`; `layoutsFor(1)` is `['full', 'centre', 'edge', 'scatter']`.
- Edge area: the bleed box (`x = -bleed, y = -bleed, w = trim.w + 2·bleed, h = trim.h + 2·bleed`); with a heading (the `layoutArea` rule) its top is `heading bottom + 2` mm, no floor.
- Applying Edge to edge: rotation 0, box = the edge area exactly (no inset), `frame: 'none'`, the photo's own tape removed, the photo moved to the start of `page.elements`. Crop, filter, caption data kept. Nothing else on the page moves.
- A side of a photo with `rotation === 0` "reaches the bleed line" when it is within 0.5 mm of the bleed line or beyond.
- Fold note text, exactly: `This photo runs into the centre fold; a little of it will be hidden in the binding`
- No-bleed note text (check `'edge'`, severity `'note'`), exactly: `This book has no bleed, so a photo to the page edge may show a thin white line when trimmed`
- Clipping is visual only: an element's hit box, selection outline and all handles are never clipped.
- Saved format stays `version: 1`. Type check with `npx tsc -b`. No new dependencies.
- Commits: short imperative subject, body says why. Never a `Co-Authored-By` line.

## Review Focus

1. Applying Edge to edge twice: the second apply must return the same book object (no-op, no extra undo step). `applyLayout`'s "same" check today compares only boxes; it must also notice frame and order. Test in Task 1.
2. A left page and a right page get the same edge area (the bleed box is symmetric), unlike every other layout. Test in Task 1.
3. A rotated element near the trim: its clip polygon must be the trim in the element's rotated frame, not an axis-aligned rectangle. Test in Task 3.
4. A photo that ends exactly 0.4 mm short of the bleed line still counts as reaching it; one 1 mm short does not and still warns. Test in Task 2.
5. Selecting an edge-to-edge photo in the editor: its corner and rotate handles sit outside the page and must still be visible and draggable. Test in Task 3 (e2e).

---

### Task 1: The Edge to edge layout

**Files:**
- Modify: `src/core/layout/pageLayouts.ts`
- Modify: `src/ui/Editor/PageLayout.tsx` (use `layoutAreaFor`)
- Test: `tests/unit/page-layouts.test.ts`, `tests/unit/page-layout-panel.test.tsx`

**Interfaces:**
- Produces: `LayoutId` gains `'edge'`; `LAYOUT_LABEL.edge = 'Edge to edge'`; `'edge'` in `STRAIGHT`;
  `export function edgeArea(book: Book, page: Page, pageIndex: number): Box`;
  `export function layoutAreaFor(id: LayoutId, book: Book, page: Page, pageIndex: number): Box` (edgeArea for `'edge'`, else `layoutArea`).
  `layoutCells('edge', area, 1, ids)` returns `[{ box: area }]`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/page-layouts.test.ts` (use the file's existing book/page builders):
  - `layoutsFor(1)` equals `['full', 'centre', 'edge', 'scatter']`; `LAYOUT_LABEL.edge === 'Edge to edge'`.
  - `edgeArea` on a page with no heading equals `bleedBox(book)`, for page index 0 (right) and 1 (left), and for presets A4 and '8in'.
  - With a `day-heading` text whose bottom is at y = 30: `edgeArea` is `{ x: -bleed, y: 32, w: trim.w + 2·bleed, h: trim.h + bleed - 32 }`.
  - `applyLayout(pageId, 'edge')` on a one-photo page whose photo is a polaroid with a caption, a filter, a crop and its own tape, after a text and a sticker in `elements`: the photo's box equals `edgeArea`, rotation 0, `frame === 'none'`, caption/filter/crop unchanged, the tape is gone, the photo is `elements[0]`, the text and sticker are unchanged and keep their relative order.
  - Applying `'edge'` to the result again returns the identical book object (`toBe`).
  - Applying `'full'` after `'edge'` works as today and leaves `frame === 'none'`.

- [ ] **Step 2: Run** `npx vitest run tests/unit/page-layouts.test.ts` — expect the new tests to FAIL.

- [ ] **Step 3: Implement** in `pageLayouts.ts`: the id, label, `STRAIGHT` entry, `layoutsFor(1)` order, `edgeArea`, `layoutAreaFor`, `layoutCells` case `'edge'` (`plain([area])`). In `applyLayout`: use `layoutAreaFor`; for `'edge'` place the photo on the cell with no inset and no polaroid fit, set `frame: 'none'`, drop its tape (the existing non-polaroid path), and move it to index 0. Extend the "same" check so a change of frame or element order counts as a change. Update the doc comment that says frames and order are always kept.

- [ ] **Step 4: Panel.** `PageLayout.tsx` uses `layoutAreaFor(id, …)` per button. Add to `page-layout-panel.test.tsx`: a one-photo page shows three layout buttons plus Scattered, the third labelled `Edge to edge`, and its preview rect starts at x = `-bleed`.

- [ ] **Step 5: Run** `npx vitest run tests/unit/page-layouts.test.ts tests/unit/page-layout-panel.test.tsx` and `npx tsc -b` — PASS.

- [ ] **Step 6: Commit** — `Add the edge-to-edge photo layout`.

---

### Task 2: Deliberate bleed in the print check

**Files:**
- Modify: `src/core/printCheck.ts` (`pageIssues`)
- Test: `tests/unit/print-check.test.ts`

**Interfaces:**
- Consumes: nothing from Task 1 (tests build photo boxes on the bleed line directly).
- Produces: no new exports required.

- [ ] **Step 1: Write the failing tests** (bleed 3 mm unless stated):
  - An unrotated photo with box = bleed box on an inside page: no `'edge'` issue; one `'fold'` issue with severity `'note'` and the exact fold note text.
  - The same photo on the cover: no `'edge'` and no `'fold'` issue.
  - A photo whose left side is at x = -2.6 (0.4 mm short of the bleed line) on a left page's outer side: no `'edge'` warning.
  - A photo whose outer side is at x = -2 (1 mm short): `'edge'` warning as today.
  - A photo past the safe line on the bottom but ending at y = trim.h (not reaching the bleed): `'edge'` warning as today.
  - A photo with rotation 2 whose bounds reach the bleed: `'edge'` warning as today.
  - With `bleed: 0`, a photo with box = trim box: one `'edge'` note with the exact no-bleed text, no `'edge'` warning.
  - A non-photo (text) reaching the bleed line: warnings as today.

- [ ] **Step 2: Run** `npx vitest run tests/unit/print-check.test.ts` — FAIL.

- [ ] **Step 3: Implement.** For a photo with `rotation === 0`, work out per side whether it reaches the bleed line (`b.x <= -bleed + 0.5`, `b.x + b.w >= trim.w + bleed - 0.5`, same for y). A side that reaches it does not count toward the edge test; a gutter side that reaches it gives the fold note instead of the fold warning; if `book.bleed === 0` and any side reaches it, add the no-bleed note once for that photo (issue key stable like the others). Everything else unchanged.

- [ ] **Step 4: Run** the print-check unit tests and `npx tsc -b` — PASS.

- [ ] **Step 5: Commit** — `Let the print check accept photos bled on purpose`.

---

### Task 3: Cut drawn content off at the trim

**Files:**
- Modify: `src/ui/render/PageView.tsx`
- Create or modify: a pure helper `trimClipPath` (in `src/ui/render/` next to `boxStyle`)
- Test: a unit test for `trimClipPath`, `tests/unit/elementbox.test.tsx` or a PageView test, `tests/unit/pdf.test.ts`, `tests/e2e/print-check.spec.ts` (or a new `tests/e2e/edge.spec.ts`)

**Interfaces:**
- Consumes: Task 1's `'edge'` layout (e2e only).
- Produces: `export function trimClipPath(box: Box, rotation: number, trim: { w: number; h: number }, scale: number): string | undefined` — a CSS `polygon(...)` in px in the element box's own (unrotated, top-left origin) frame, the trim rectangle mapped through the inverse of the element's rotation about its centre; `undefined` when the element's rotated bounds lie inside the trim (no clip needed).

- [ ] **Step 1: Write the failing tests:**
  - `trimClipPath` for an unrotated box inside the trim returns `undefined`.
  - For an unrotated box `{x:-3,y:-3,w:216,h:303}` on an A4 trim at scale 1: polygon corners `(3px 3px) (213px 3px) (213px 300px) (3px 300px)` (any start corner, same winding as the implementation documents).
  - For a box rotated 90° about its centre: the polygon corners are the trim corners rotated by -90° about the box centre and offset to the box's top-left (assert numerically within 0.01).
  - PageView renders each element's content inside a wrapper whose `clip-path` is set when the element passes the trim and unset when it doesn't; the element's own box (`data-testid="el"`) has no clip and no `overflow: hidden`.
  - In the editor with an edge photo selected, the four corner handles and the rotate handle are rendered (not inside the clipped wrapper).
  - PDF: a page whose photo (frame `'none'`) has box = bleed box draws its image starting at PDF x = 0, y = 0 with width and height equal to the page's.

- [ ] **Step 2: Run** those tests — FAIL.

- [ ] **Step 3: Implement** `trimClipPath` and wrap `content` in `PageView` (one wrapper used both for the default box and inside `renderElement`, `position: absolute; inset: 0`, `clipPath` from the helper). Fix any existing test that pinned unclipped drawing past the trim.

- [ ] **Step 4: E2E.** Set up a book the way `tests/e2e/print-check.spec.ts` does, select a one-photo content page, click `Edge to edge` in Layout: the photo's element box extends past the page on three or four sides, its content is clipped at the trim (check the wrapper's `clip-path`), the selected photo's handles are visible, and Export → "Check before printing" shows no edge warning for that page.

- [ ] **Step 5: Run** `npx tsc -b`, `npx vitest run`, `npx playwright test` — all PASS.

- [ ] **Step 6: Commit** — `Cut page content off at the trim in the editor`.
