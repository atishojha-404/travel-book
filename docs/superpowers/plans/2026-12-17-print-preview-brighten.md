# Print Preview and Brightness Lift Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-photo "Brighten for print" that the editor shows and the PDF prints, buttons in the print check to apply it to dark photos, and a "How it will print" view in the editor.

**Architecture:** A saved `brighten?: true` on photo elements. The curve lives beside the filter maths in `src/core/filters.ts`: a 256-entry table on pixels for the PDF and the dark check, an SVG `feComponentTransfer` gamma for the screen. The preview is a CSS filter on the page layer, held in editor state.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-12-17-print-preview-brighten-design.md`

## Global Constraints

- Offline; self-only CSP; no new dependency; saved format stays `version: 1`; old books load unchanged.
- Curve per sRGB channel: `out = round(255 · (in / 255) ^ 0.8)`; 0 and 255 unchanged. Brighten first, then the filter.
- Screen and PDF match: SVG filters use `colorInterpolationFilters="sRGB"`.
- Crew faces never take brighten (as filters); personal-copy pages get no button and are not changed.
- Copy (verbatim): checkbox "Brighten for print", hint "Lifts shadows so the photo doesn't print murky"; button "Brighten"; button "Brighten all dark photos (N)"; toggle "How it will print"; label "Roughly how it will look on paper".
- Preview filter: `brightness(0.88) saturate(0.9)` on whole pages (paper included), not on app chrome, selection outlines or handles; not saved.
- No "Use on all photos" for brighten.
- Commits: short imperative subject, a body saying why, never a `Co-Authored-By` line.

## Review Focus

1. A brightened photo with a filter (e.g. sepia) prints with brighten applied before the filter, matching the screen. (Task 1, Task 2)
2. A panorama: brightening one half brightens both; "Brighten all" counts it once. (Task 1, Task 3)
3. An old book, and a saved `brighten: "yes"` or `false`, load without the field. (Task 1)
4. After "Brighten", the row leaves the check because the photo is judged by its brightened value; a photo still under 0.22 after brightening stays listed with no button. (Task 3)
5. The preview toggle on: selecting, dragging and the inspector still work, and turning it off restores the exact look. (Task 4)

---

### Task 1: Brighten in the book and the PDF

**Files:**
- Modify: `src/core/model.ts` (photo element `brighten?: true`), `src/core/serialize.ts`, `src/core/filters.ts`, `src/core/ops.ts`, `src/core/pdf/draw.ts` (`loadImage` dep, `embedImage` key), `src/platform/exportImage.ts` (`ExportImageJob`, `encodeWindow`), `src/platform/exportDeps.ts`, `src/platform/export.worker.ts`
- Test: `tests/unit/filters.test.ts`, `tests/unit/serialize.test.ts`, `tests/unit/ops.test.ts`, the existing PDF draw test file that covers filters (grep `filter` in `tests/unit/*pdf*`/`draw*`)

**Interfaces:**
- Produces:
  - `BRIGHTEN_EXPONENT = 0.8`, `BRIGHTEN_TABLE: Uint8Array` (256 entries), `applyBrighten(data: Uint8ClampedArray): void` (RGB only, alpha untouched) in `filters.ts`
  - `setPhotoBrighten(pageId: string, elId: string, on: boolean): Op` — both panorama halves; crew faces unchanged
  - `brightenPhotos(refs: { pageId: string; elId: string }[]): Op` — one undo step; skips crew faces and refs not on `book.pages`
  - `loadImage(photoId, crop, targetPx, quality, filter?, brighten?)`; `encodeWindow(..., filter?, brighten?)`

- [ ] **Step 1: Write the failing tests:**
  - `BRIGHTEN_TABLE[0] === 0`, `[255] === 255`, `[56] === Math.round(255 * (56 / 255) ** 0.8)` (= 76), strictly increasing.
  - `applyBrighten` on `[56, 56, 56, 128]` gives `[76, 76, 76, 128]`.
  - serialize: `brighten: true` round-trips; `brighten: false` and `brighten: 'yes'` load without the key; an old book is unchanged.
  - ops: `setPhotoBrighten` sets/removes the key (same book object when nothing changes); on a panorama half sets both halves; on a crew face returns the same book. `brightenPhotos([a, b, panoramaHalf])` brightens a, b and both halves in one op; a ref to a missing element is ignored.
  - draw: with `brighten` the `loadImage` mock is called with `brighten: true` as its 6th argument and the cache key differs from the unbrightened one; without it the call is unchanged (5 or 6 arguments exactly as before).

- [ ] **Step 2: Run** those files with `npx vitest run <files>` — FAIL.

- [ ] **Step 3: Implement.** `encodeWindow` applies `applyBrighten` to the window pixels before the filter matrix. The worker message carries `brighten` only when true (like `filter`).

- [ ] **Step 4: Run** the files — PASS; `npx tsc -b`; full `npx vitest run`.

- [ ] **Step 5: Commit** `Brighten photos for print in the book and the PDF`.

### Task 2: Show brighten in the editor

**Files:**
- Modify: `src/ui/render/FilterDefs.tsx`, `src/ui/render/PhotoEl.tsx`, `src/ui/Editor/CropTool.tsx`, `src/ui/Editor/PhotoLook.tsx`, `src/ui/Editor/Inspector.tsx` (or wherever `PhotoLook` gets its handlers)
- Test: `tests/unit/photo-look.test.tsx`, a FilterDefs/PhotoEl test (new `tests/unit/brighten-render.test.tsx` if none fits)

**Interfaces:**
- Consumes: `setPhotoBrighten`, `BRIGHTEN_EXPONENT` (Task 1).
- Produces: `filterCss(filter?: FilterId, brighten?: boolean): string | undefined`.

- [ ] **Step 1: Write the failing tests:**
  - `filterCss()` → `undefined`; `filterCss('sepia')` unchanged from today; `filterCss(undefined, true)` and `filterCss('sepia', true)` give two different `url(#…)` ids, each present in the rendered `FilterDefs` as a `<filter>` whose first child is `feComponentTransfer` with three `feFunc*` of `type="gamma"`, `exponent="0.8"`, and (for sepia) a following `feColorMatrix`.
  - A photo element with `brighten` renders its `<img>` with the brighten filter; the crop tool and the Photo look thumbnails do too.
  - Photo look: the checkbox "Brighten for print" with the hint text; clicking it calls the brighten handler with `true`, then `false`; it is absent for a crew face; there is no "Use on all photos" for it.
  - Clicking it in the real editor is one undo step.

- [ ] **Step 2: Run** — FAIL.

- [ ] **Step 3: Implement** per the spec's "Editor" bullet.

- [ ] **Step 4: Run** the files, full vitest, `npx tsc -b`.

- [ ] **Step 5: Commit** `Show the print brighten in the editor`.

### Task 3: Brighten from the print check

**Files:**
- Modify: `src/ui/printCheckAsync.ts` (cache holds `{ plain: number; bright: number } | null`), `src/ui/PrintCheck.tsx`, `src/ui/ExportScreen.tsx` if it must pass `apply`
- Test: `tests/unit/print-check-async.test.ts`, `tests/unit/print-check-ui.test.tsx`

**Interfaces:**
- Consumes: `BRIGHTEN_TABLE` / `applyBrighten`, `brightenPhotos` (Task 1).
- Produces: `meanLumas(rgba: Uint8ClampedArray): { plain: number; bright: number }` (the bright mean is the mean of the curve per pixel).

- [ ] **Step 1: Write the failing tests:**
  - `meanLumas` of uniform grey 56 gives `plain ≈ 56/255`, `bright ≈ 76/255`.
  - A photo with plain 0.20 and bright 0.27: an unbrightened use gives a `warn` dark row; a brightened use of the same photo gives a `note` row ("may print darker than on screen"); with bright 0.31 the brightened use gives no row.
  - UI: a dark row for a book-page photo shows "Brighten"; clicking it applies `brightenPhotos([{pageId, elId}])` once. Rows for a crew face, a personal-copy page (`pageId: null`) or an already brightened photo have no button. With three dark rows, two of them halves of one panorama, the top button reads "Brighten all dark photos (2)" and one click brightens all three elements in one undo step. With one row, no "all" button.

- [ ] **Step 2: Run** — FAIL.

- [ ] **Step 3: Implement.** The dark rule reads `bright` for elements with `brighten`, `plain` otherwise; thresholds unchanged (0.22 warn, 0.30 note). Buttons sit inside existing rows; the check re-runs after the edit as it does today.

- [ ] **Step 4: Run** the files, full vitest, `npx tsc -b`.

- [ ] **Step 5: Commit** `Brighten dark photos from the print check`.

### Task 4: "How it will print" view

**Files:**
- Modify: `src/ui/Editor/Editor.tsx`, `src/ui/Editor/SpreadView.tsx` (the page layer), `src/ui/theme.css` if a class is cleaner
- Test: `tests/unit/` editor test file that covers zoom or the spread (grep `zoom` in tests), plus one Playwright step in the editor e2e spec

**Interfaces:**
- Consumes: nothing from earlier tasks.

- [ ] **Step 1: Write the failing tests:**
  - A toggle button named "How it will print" with `aria-pressed="false"`; clicking sets `aria-pressed="true"`, the page layer's computed `filter` is `brightness(0.88) saturate(0.9)`, and the label "Roughly how it will look on paper" shows; clicking again removes both.
  - With it on, the selection outline / handles element has no filter, and clicking a photo still selects it.
  - The book is the same object before and after toggling (no op applied, project state unchanged).
  - Playwright: toggle on, screenshot-free check that the page layer's computed style has the filter, toggle off.

- [ ] **Step 2: Run** — FAIL.

- [ ] **Step 3: Implement** with React state in `Editor` (not saved), passed to `SpreadView`, which puts the filter on the pages' content wrapper but renders selection chrome outside it (or excludes it).

- [ ] **Step 4: Run** full vitest, `npx tsc -b`, then `npx playwright test` alone.

- [ ] **Step 5: Commit** `Add a "How it will print" view to the editor`.
