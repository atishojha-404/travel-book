# Remaining Issues Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the six remaining code issues and run the outstanding checks.

**Architecture:** Independent changes in core and platform modules, each with its own tests; one new packed place file.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright, idb-keyval, exifr.

**Spec:** `docs/superpowers/specs/2026-12-22-remaining-issues-design.md`

## Global Constraints

- Exact copy, thresholds and names come from the spec.
- Saved books load unchanged; names already in a book are never rewritten.
- No new dependency. Nothing is fetched by the app from other origins.
- Commits: short imperative subject plus why body; no co-author line; never commit `.claude/` or `.superpowers/`, nor `cities500.txt`.

## Review Focus

1. A photo a few metres from a small town next to a big city keeps the small town's name (Task 1).
2. A Delhi → Leh trip keeps Leh's altitude (Task 2).
3. A book with `keepHome` unticks, saves, reloads and rebuilds with the base on its maps (Task 2).
4. Versions kept before this change, with no index, are counted and never lost beyond the cap (Task 3).
5. Undo after using a filler page brings its mark back with the old page (Task 4).

---

### Task 1: Place names

**Files:** Modify `src/core/places.ts`, `scripts/make-places.ts` if needed; regenerate `public/places/places.bin.gz` (`npm run make-places -- <cities500.txt>`). Test: `tests/unit/places.test.ts`, `tests/unit/place-loader.test.ts`, new `tests/unit/famous-places.test.ts`.

**Interfaces:** Produces `placeWeight(population: number): number` (0–127, replaces `placeTier`), `PlaceRow { name; lat; lon; weight?: number; section?: boolean }`, `PlaceIndex.weight: Uint8Array` and `PlaceIndex.section(i): boolean`; `nearestPlace(index, lat, lon): string | null` keeps its name.

- [ ] Failing unit tests on small hand-made indexes: version 3 round trip with weight and section; version 2 refused; a near small town beats a far city; a city beats a nearer small suburb; a section loses to any town in reach and wins alone; each reach edge; a zero population takes its feature code's stand-in; search across the 180° meridian with the 25 km reach.
- [ ] Failing test against the shipped file: the spec's spots with coordinates and expected names (given in the dispatch), with the four known misses listed as such.
- [ ] Implement, regenerate the file, update `SOURCES.txt` if its text no longer fits; `npx tsc -b`, full vitest; commit `Name photos by a town's size and distance`.

### Task 2: Altitude in the air, and home on the maps

**Files:** Modify `src/core/media.ts` (`ExifInfo.speedKmh`, altitude cap), create `src/core/flight.ts`, modify `src/core/dayLine.ts`, `src/core/prompts.ts`, `src/core/layout/autoLayout.ts`, `src/core/layout/routeMap.ts`, `src/core/model.ts`, `src/core/serialize.ts`, `src/core/ops.ts`, `src/ui/PickScreen.tsx`. Test: `media`, new `flight`, `day-line`, `prompts`, `home-trim`, `serialize`, `pick` unit tests.

**Interfaces:** Produces `inTheAir(items: MediaItem[], offsets: Record<string, number>): Set<string>`; `highestAlt(items, airborne?: ReadonlySet<string>)`; `Book.keepHome?: true`; `setKeepHome(on: boolean): Op`; `homeTrimmed(book, items): { place: string | null } | null` (null when trimming would change nothing, regardless of `keepHome`).

- [ ] Failing flight tests: a photo at 300 km/h recorded; mph and knots; a lone window photo between two airports; a run of three window photos two minutes apart; Delhi → Leh not in the air; a mountain drive and a cable car not in the air; no GPS or one photo; an unpicked airport photo still counts as a neighbour. Day line and "The climb" leave the window photo out.
- [ ] Failing home tests: `keepHome` keeps every point; the box appears only when trimming applies, with the place name or `home`; toggling is one undo step; the value survives save and load, and any value but `true` is dropped; the layout differs after a rebuild.
- [ ] Implement; `npx tsc -b`, full vitest, `npx playwright test`; commit as two commits, `Leave plane-window heights out of the day line` and `Let a trip keep its base on the maps`.

### Task 3: Versions per trip and in total

**Files:** Modify `src/platform/versions.ts`, `src/core/serialize.ts` (`sharesPhotos` accepts any list with `relPath` and `size`), `src/ui/useBook.ts` (`newestStored` looks only at this trip). Test: `tests/unit/versions.test.ts`, `tests/unit/versions-store.test.ts`.

**Interfaces:** Produces `VERSION_LIMITS.total = 200`, `VERSION_LIMITS.floor = 5`, `planCap(index: { key: string; savedAt: string; folderKey: string; named: boolean }[], justAdded: string): string[]` (keys to drop, oldest first).

- [ ] Failing tests: two trips in same-named folders each keep 30 and 20; a trip with photos added keeps one set of limits; `planCap` drops oldest first, keeps named, the just-added one and 5 per folder key; versions without an index entry are indexed on the next add and then count; orphan index entries go; a broken index store still keeps the version; a full store drops this trip's oldest, then any trip's oldest; other trips' books are not read once indexed.
- [ ] Implement; `npx tsc -b`, full vitest; commit `Cap earlier versions across trips and count them per trip`.

### Task 4: Change folder choices and the filler mark

**Files:** Modify `src/ui/App.tsx`, `src/ui/theme.css` if needed, `src/core/ops.ts`, `src/core/layout/panorama.ts`, and any other op that writes one page directly. Test: `tests/unit/start-readonly.test.tsx` or a new one beside it, `tests/unit/panorama.test.ts`, `tests/e2e/open-folder.spec.ts`.

- [ ] Failing tests: with write access Change folder shows the dialog with both choices, each using its picker; cancelling the picker keeps the open book; Escape closes the dialog; without write access the picker opens directly. Filler: adding an element, changing that page's paper, or making it part of a panorama removes the mark; emptying it again leaves it unmarked and kept on the next insert; a book-wide paper change keeps the mark; undo restores it.
- [ ] Implement; `npx tsc -b`, full vitest, `npx playwright test`; commit as two commits, `Offer read-only from Change folder` and `Keep a filler page once it is used`.

### Task 5: Checks and the proof PDF

- [ ] Flipbook made and opened in Firefox 115 ESR and WebKit; preview speed at 6× CPU slowdown; findings reported, clear faults in our code fixed with a test.
- [ ] Proof PDF built from the app's own export and word lists, outside the repository.
