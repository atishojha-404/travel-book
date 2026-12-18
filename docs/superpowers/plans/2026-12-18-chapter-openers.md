# Chapter Openers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auto-layout puts an opener page (place, real dates, chapter map) before each run of 2+ consecutive calendar days in the same place.

**Architecture:** A new `src/core/layout/chapters.ts` finds chapters and builds the opener page; `dayRoute.ts` gains a multi-day map; three roles join the model, the saving lists and restyling; `autoLayout` pushes openers; `panoramaFacing` skips openers.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-chapter-openers-design.md`

## Global Constraints

- Saved format stays `version: 1`. New roles: text `chapter-title`, `chapter-dates`; doodle `chapter-map`.
- Chapter: maximal run of book days on consecutive calendar dates with equal non-null place (`mostCommonPlace` of the day's picked photos); 2+ days; no openers when one chapter covers every book day.
- Dates text, exactly: same month `3–5 Nov · 3 days` (en dash, no spaces); across months `30 Oct – 2 Nov · 4 days` (spaced en dash); across years `30 Dec 2026 – 2 Jan 2027 · 4 days`. Built from the first and last days' own `g.date` strings; count = number of days in the chapter. Month names from `MONTHS` in `src/core/dates.ts`.
- Opener page: `generatedPage(book, 'content', els, firstDay)` with the style's usual paper; title up to 36 pt via `fitWidth`, centred, heading font, text through `placeFor`; dates 12 pt centred; map square of side `min(safe.w, safe.h) - 20` mm below the dates; group vertically centred in the safe box; no map when `routeUsable` is false or no chapter day has points.
- Map: frame and whole route faint, each chapter day's leg in `ROUTE_COLOURS[(day - 1) % len]`, a dot at the chapter's first point (same stroke widths as `dayMap`).
- The opener is pushed before the day's hero is chosen.
- `panoramaFacing` never returns a page holding a `chapter-title` element.
- No `Co-Authored-By` line in any commit; never push.

## Review Focus

1. Month and year edges in the dates text (31 Oct → 1 Nov, 31 Dec → 1 Jan), and calendar adjacency across them.
2. A chapter whose first day has a hero page: the hero's safe box is for the side it actually lands on.
3. A day with no place between two same-place days: no chapter across it.
4. A long place name: the title stays on one line inside the safe box.
5. Restyling a book with openers (change style): title takes the heading font, dates the body font.

---

### Task 1: Chapters, the opener page and its roles

**Files:**
- Create: `src/core/layout/chapters.ts`
- Modify: `src/core/layout/dayRoute.ts` (multi-day map), `src/core/model.ts:14-23`, `src/core/serialize.ts:75-76`, `src/core/styles.ts:109`
- Test: `tests/unit/chapters.test.ts`

**Interfaces:**
- Produces:
  - `interface Chapter { place: string; days: number[]; first: string; last: string }` (`first`/`last` are ISO dates)
  - `findChapters(days: { day: number; date: string; place: string | null }[]): Chapter[]`
  - `chapterDates(first: string, last: string, count: number): string`
  - `chapterMap(points: RoutePoint[], days: number[], box: Box, usable?: boolean): DoodleEl | null` in `dayRoute.ts` (role `chapter-map`)
  - `chapterOpener(book: Book, chapter: Chapter, safe: Box, route: RoutePoint[], usable: boolean): Page`

- [ ] **Step 1: Write failing tests**
  - `findChapters`: Paris 3,4,5 Nov → one chapter days [1,2,3]; Paris 3 Nov, Paris 6 Nov (book days 1,2) → none; Paris, null, Paris → none; Paris×2, Lyon×1, Rome×3 → Paris and Rome; Oct 31 + Nov 1 same place → one chapter; Dec 31 + Jan 1 → one; all days one place → `[]`; one place on all days but one null day → one chapter.
  - `chapterDates`: the three spec formats exactly; `count` printed as given.
  - `chapterMap`: null when unusable or no points on those days; otherwise role `chapter-map`, one leg stroke per chapter day with that day's colour.
  - `chapterOpener`: page `kind 'content'`, `day` = first chapter day; elements `chapter-title` (text via `placeFor`, size ≤ 36, centred), `chapter-dates`, and `chapter-map` when usable; every element box inside the safe box; a 60-character place still fits (size shrinks); without a usable route only the two texts, vertically centred.
  - Serialize round-trip keeps the three roles; `roleDefault` gives the heading font for `chapter-title` and the body font for `chapter-dates`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/chapters.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** `chapterMap` shares `dayMap`'s drawing (generalise to a day list, keeping `dayMap(points, day, …)` as a wrapper with unchanged output).
- [ ] **Step 4: Run** `npx tsc -b` and `npx vitest run` — Expected: all PASS, existing day-map tests unchanged.
- [ ] **Step 5: Commit** "Add chapter openers for stays of two or more days" (why-body).

### Task 2: Openers in auto-layout, and panoramas keep off them

**Files:**
- Modify: `src/core/layout/autoLayout.ts:86-118`, `src/core/layout/panorama.ts:22-29`
- Test: `tests/unit/chapters.test.ts` (auto-layout cases), `tests/unit/panorama.test.ts` (or the existing panorama test file)

**Interfaces:**
- Consumes: `findChapters`, `chapterOpener` from Task 1.

- [ ] **Step 1: Write failing tests**
  - `autoLayout` on a trip Paris ×3 days, Lyon ×1, Rome ×2: an opener page directly before day 1's first page and one before day 5's; none before Lyon; titles and dates right.
  - all-one-place trip: no opener; output unchanged from today apart from ids.
  - with features making a hero on the chapter's first day: hero page's photo box lies inside `safeBox(book, pageSide(heroIndex))`.
  - `panoramaFacing` returns null when the free facing page is an opener, and still returns the facing page for an empty content page.
- [ ] **Step 2: Run them** — Expected: FAIL.
- [ ] **Step 3: Implement.** Before the day loop, work out each day's place once and call `findChapters`; in the loop, when a day starts a chapter push `chapterOpener(next, ch, safeBox(next, pageSide(pages.length)), route, usable)` before choosing the hero. In `panoramaFacing`, treat a page with a `chapter-title` text as not free.
- [ ] **Step 4: Run** `npx tsc -b`, `npx vitest run`, then `npx playwright test` alone. Update any test that counts pages after auto-layout on a multi-day same-place fixture, and say which in the report.
- [ ] **Step 5: Commit** "Put chapter openers into new layouts" (why-body).
