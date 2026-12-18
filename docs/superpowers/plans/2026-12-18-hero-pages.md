# Hero Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auto-layout gives each day with 4+ picked photos one full page for its best printable photo, shown whole, straight after the day's first page.

**Architecture:** A pure `pickHero` chooses the photo from the existing `Features` map; a `heroPage` builds the page with a contain-fit photo; `autoLayout` gains an optional `features` argument and inserts the page. `Workspace` passes its features map to both auto-layout calls.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-hero-pages-design.md`

## Global Constraints

- Saved format stays `version: 1`; nothing new is saved. A hero page is an ordinary `content` page with `day` set.
- Hero threshold: **200 dpi** fitted whole in the page's safe box. Unknown pixel size (dpi `null`) → not a candidate.
- Candidates exclude: photos without `Features`, `isRejected(f)` photos, the cover's photo (`days[0].items[0]`, always).
- Best = highest `qualityScore(f)`; ties → earliest in the day (the day's item order).
- Qualifying day: 4 or more picked, dated photos. At most one hero per day.
- Hero photo element: `frame: 'none'`, `rotation: 0`, no `caption`, no tape, `crop: { x: 0, y: 0, w: 1, h: 1 }`, box = the largest box with the photo's upright aspect ratio inside the safe box, centred. Never cover-crop.
- `autoLayout(book, items)` with no features, or an empty map, gives exactly today's output.
- No `Co-Authored-By` line in any commit; never push.

## Review Focus

1. Portrait (orientation 6/8) photos: the aspect and dpi must use upright pixels, or a portrait hero is squashed or judged wrong.
2. A day where the best photo is the cover photo: the next best is used, and the cover photo still appears in the grid.
3. A day of exactly 4 photos whose only candidate is the hero: first page gets 3 photos, then the hero, no empty page.
4. Page sides: the hero's safe box is for the side its own page lands on (inside margin differs left/right).
5. The features map is a mutable ref in the UI: Build must read it when clicked, not when Workspace first rendered.

---

### Task 1: Hero choice and hero page in auto-layout

**Files:**
- Modify: `src/core/printCheck.ts` (export `uprightPx` and `dpiOf`, no behaviour change)
- Create: `src/core/layout/hero.ts`
- Modify: `src/core/layout/autoLayout.ts:56-117`
- Test: `tests/unit/hero.test.ts`

**Interfaces:**
- Produces:
  - `pickHero(day: MediaItem[], features: Map<string, Features>, exclude: string | undefined, safe: { w: number; h: number }): MediaItem | null` in `hero.ts`
  - `containBox(item: MediaItem, safe: Box): Box` in `hero.ts` (upright aspect, centred)
  - `heroPage(book: Book, item: MediaItem, safe: Box, day: number): Page` in `hero.ts` (uses `generatedPage(book, 'content', [photo], day)`)
  - `autoLayout(book: Book, items: MediaItem[], features?: Map<string, Features>): Book`

- [ ] **Step 1: Write failing tests in `tests/unit/hero.test.ts`**

  Build `MediaItem`s with known `width`/`height`/`orientation` and a features map with chosen `sharpness`/`meanLuma`/`clipped`.
  - `pickHero` returns the highest `qualityScore`; on a tie returns the earlier item.
  - skips an item with no features, an `isRejected` one (meanLuma 10), the `exclude` id, one under 200 dpi (e.g. 800×600 px on an A4 safe box), and one with `width: 0` → returns the next candidate, or `null` when none is left.
  - an orientation-6 item 4000×3000 is judged as 3000 wide × 4000 tall (dpi and aspect).
  - `containBox`: a 3:2 landscape in a 180×260 mm safe box → `w = 180`, `h = 120`, centred vertically; a 2:3 portrait → fills the height.
  - `autoLayout(book, items)` with no features and with `new Map()` deep-equals today's output apart from ids (compare page kinds, element types and photo ids per page).
  - `autoLayout` with features on a 6-photo day: page after the day's first page has exactly one element, a photo with the hero's `photoId`, `frame: 'none'`, `rotation: 0`, full crop, no caption; the hero's photoId appears nowhere else in the book's content pages; the day has one more page than without features.
  - a 3-photo day gets no hero; a 4-photo day gives first page (3 photos) + hero and nothing after.
  - day 1's cover photo is never the hero even when it scores highest, and stays in day 1's grid.

- [ ] **Step 2: Run** `npx vitest run tests/unit/hero.test.ts` — Expected: FAIL (module missing).

- [ ] **Step 3: Implement `hero.ts`, export `uprightPx`/`dpiOf` from printCheck.ts, wire autoLayout**

  In `autoLayout`, per qualifying day: remove the hero from the items given to `chunk`, keep the first chunk on the band page as today, push `heroPage` (with `safeBox(next, pageSide(pages.length))`) straight after it, then the remaining chunks. The candidate check uses `dpiOf(item, FULL, containBox(item, safe))` with the safe box of the side the hero will land on. `exclude` = `hero?.id` (the cover photo, already named `hero` in autoLayout; rename that local to `coverPhoto` for clarity).

- [ ] **Step 4: Run** `npx vitest run tests/unit/hero.test.ts`, then `npx tsc -b` and `npx vitest run` — Expected: all PASS (existing layout tests pass unchanged, since they pass no features).

- [ ] **Step 5: Commit** "Give each day's best photo a full page in auto-layout" (why-body).

### Task 2: Pass photo scores to auto-layout from the app

**Files:**
- Modify: `src/ui/Workspace.tsx:122,139`
- Test: the Workspace unit test file that covers Build (find with `grep -rln "Build" tests/unit`), and `tests/e2e/full.spec.ts` or the e2e spec that builds a book

**Interfaces:**
- Consumes: `autoLayout(book, items, features?)` from Task 1.

- [ ] **Step 1: Write failing test** — render Workspace with ≥4 photos on one day and a features map that is *filled after first render* (mutate the same Map object), click Build, assert a page holding exactly one `frame: 'none'` photo exists. Also a page-size change re-layout keeps a hero.
- [ ] **Step 2: Run it** — Expected: FAIL (no hero page).
- [ ] **Step 3: Pass `features` as the third argument in both `autoLayout` calls** (read at call time inside the `apply` callback).
- [ ] **Step 4: Run** `npx tsc -b`, `npx vitest run`, then `npx playwright test` alone. If an e2e spec counts pages or photos after Build with real fixtures, update its expectation to include the hero page and say so in the report.
- [ ] **Step 5: Commit** "Use photo scores when building the book" (why-body).
