# Offline Place Names Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Photo GPS becomes place names, offline: saved per photo and used in day headings, new pieces and the Places count.

**Architecture:**
- A build script packs GeoNames `cities500` into `public/places/places.bin.gz`.
- `src/core/places.ts` parses the file and answers nearest-place lookups.
- `src/platform/places.ts` fetches the file from the app's own origin.
- The app names photos after a scan or reopen through a quiet, no-undo book update.
- A shared `dayPlace(book, day)` feeds auto-layout headings, a heading action in the Book style panel, piece prefill and `tripCounts`.

**Tech Stack:** TypeScript, React 19, fflate (gunzip), Vitest, Playwright, tsx for scripts.

**Spec:** `docs/superpowers/specs/2026-12-16-place-names-design.md` (binding, including every "Call").

## Global Constraints

- Saved format stays `version: 1`. `PhotoRef.place?: string`, at most 200 characters. An invalid value is dropped on load, and the file still loads.
- No new runtime dependencies. No network request outside the app's own origin. The place file is never fetched on start, only when photos with GPS need names.
- Nearest place within **15 km**, using `haversineKm` from `src/core/layout/routeMap.ts`. An invalid fix (0,0, or out of range) gives no name.
- Data: feature class P rows from `cities500.txt`.
  - Name: `name` if every character is in U+0020–U+017F, else `asciiname`.
  - Coordinates rounded to 1e-4°.
  - Same-name places under 1 km apart are kept once, keeping the larger population.
- File format:
  - magic `TBPL`, u32 version 1, u32 count;
  - count × (i32 lat×1e4, i32 lon×1e4), sorted by 1° cell (`floor(lat)+90`, then `floor(lon)+180`), then lat;
  - count × u32 name byte offsets;
  - a UTF-8 names blob joined by `\n`;
  - all little-endian, then gzipped.
- Loader:
  - URL is `${import.meta.env.BASE_URL}places/places.bin.gz`;
  - gunzip only if the bytes start with `1f 8b`;
  - any failure gives `null`, and the app carries on.
- Naming photos never overwrites an existing `PhotoRef.place`. It adds no undo step and does not by itself turn the save state to "unsaved".
- Build waits for an unfinished places load for at most **5 s**, showing "Finding place names…".
- Heading text:
  - with a place: `Day N · <place>`;
  - without: today's `Day N · <shortDate>`, where `shortDate` gives "14 Mar 2025".
  - The action rewrites only text matching `^Day N · \d{1,2} [A-Z][a-z]{2} \d{4}$`, with N equal to the page's `day`.
- Copy (exact strings):
  - "Put place names in day headings"
  - "No day headings to change"
  - "Changed N headings" ("Changed 1 heading" for one)
  - "Finding place names…"
- Places count: the union of piece places (skipping the fixed samples from `sampleFields`) and picked photos' `place`, compared case-insensitively.
- Credit: "Place names: GeoNames (geonames.org), CC BY 4.0", with the link https://creativecommons.org/licenses/by/4.0/, in `public/licenses/THIRD-PARTY.md` and `SOURCES.txt`.
- Commits: short imperative subject, a body that says why, **never** a `Co-Authored-By` line. Never push.

## Review Focus

1. **Longitude ±180°** (Fiji, Chukotka): a photo at 179.95° must find a place at −179.98°. This is pinned in Task 1.
2. **Opening a saved, unchanged book with GPS photos:** the save indicator must still read "saved" after names are added. This is pinned in Task 3.
3. **The places file missing or broken** (a 404, garbage bytes, or already decoded by the server): no crash, no names, Build still works. This is pinned in Task 3.
4. **A day split over several pages, with photos from two places:** one place wins, and ties go to page order. Every page of that day uses the same name. This is pinned in Task 4.
5. **A heading the user edited to "Day 2 · 14 Mar 2025 — rest day":** it is not rewritten by the action. This is pinned in Task 4.

---

### Task 1: Place data format, lookup and build script

**Files:**
- Create:
  - `src/core/places.ts`
  - `scripts/make-places.ts`
  - `tests/fixtures/places-sample.txt`, a few hand-written GeoNames-format rows
- Modify:
  - `package.json` (`"make-places": "tsx scripts/make-places.ts"`)
  - `public/licenses/THIRD-PARTY.md` and `SOURCES.txt`
- Test: `tests/unit/places.test.ts`

**Interfaces:**
- Produces, in `src/core/places.ts`:
  - `encodePlaces(rows: { name: string; lat: number; lon: number }[]): Uint8Array`, which writes the un-gzipped format. It sorts and rounds itself.
  - `interface PlaceIndex { count: number; lat: Int32Array; lon: Int32Array; nameAt(i: number): string; cells: Map<number, [number, number]> }`.
  - `parsePlaces(bytes: Uint8Array): PlaceIndex`, which throws on a bad magic or version.
  - `nearestPlace(index: PlaceIndex, lat: number, lon: number, maxKm = 15): string | null`.
  - `rowsFromGeonames(tsv: string): { name: string; lat: number; lon: number }[]`, which applies the class-P filter, the name rule and the duplicate rule.
- The script reads a path argument, then writes `public/places/places.bin.gz` (gzip level 9, via fflate), and prints the count and size.

- [ ] **Step 1: Write the failing tests:**
  - **Round trip:** `parsePlaces(encodePlaces(rows))` gives back each name and coordinate to 1e-4.
  - **Bad file:** `parsePlaces` of bytes starting "XXXX" throws.
  - **Nearest place:**
    - Rows Kathmandu (27.7172, 85.3240) and Bhaktapur (27.6710, 85.4298): a fix at (27.70, 85.33) → "Kathmandu".
    - (27.672, 85.42) → "Bhaktapur".
    - A fix 20 km from both → null.
  - **Edges:**
    - **Cell edge:** a place at (27.999, 85.0) is found from (28.001, 85.0).
    - **±180°:** a place at lon −179.98 is found from lon 179.95, at the same lat.
    - **Invalid fixes:** (0,0) → null, and lat 91 → null.
  - **`rowsFromGeonames` on the fixture:**
    - a feature class A row is dropped;
    - "Zürich" is kept as `name`;
    - a row whose `name` is Devanagari, "काठमाडौं", uses its asciiname "Kathmandu";
    - two "Lukla" rows 300 m apart become one, the higher-population one.

- [ ] **Step 2: Run them to make sure they fail:** `npx vitest run tests/unit/places.test.ts`, expecting FAIL (module not found).

- [ ] **Step 3: Implement** `places.ts` and the script.
  - The cell key is `(floor(lat)+90) * 360 + (floor(lon)+180)`.
  - The search covers neighbour cells in a 3×3 block, wrapping the longitude index modulo 360.
  - Above |lat| 80, it widens to ±3 longitude cells.
  - Add the credit lines to the licence files.

- [ ] **Step 4: Run the tests,** expecting PASS, then `npx tsc -b`.

- [ ] **Step 5: Commit** — subject "Add the offline place list format and lookup".

---

### Task 2: Generate and commit the place data

*(The controller fetches `cities500.zip` from https://download.geonames.org/export/dump/cities500.zip only after the user's OK, and unzips it into the scratchpad. The raw file is never committed.)*

**Files:**
- Create: `public/places/places.bin.gz`

- [ ] **Step 1:** Run `npm run make-places -- <path to cities500.txt>`. Expected: it prints a count over 150,000 and a size under 4 MB.
- [ ] **Step 2: Sanity check.** Run a tsx one-off (not committed) that loads the file with `parsePlaces` and checks:
  - (27.7172, 85.3240) → a Kathmandu-area name;
  - (48.8566, 2.3522) → "Paris";
  - (−33.8688, 151.2093) → a Sydney-area name.
  Record the outputs in the report.
- [ ] **Step 3: Check the fonts.** For each font in `public/fonts`, check coverage of U+00C0–U+017F (with fontkit-free parsing, or by reading the font's cmap with the HarfBuzz already used for export), and report any font that lacks it. This is a report only, with no code change.
- [ ] **Step 4: Commit** — subject "Add the bundled place list from GeoNames".

---

### Task 3: Saved photo places, loading and naming

**Files:**
- Create: `src/platform/places.ts`
- Modify:
  - `src/core/model.ts` (`PhotoRef.place?`)
  - `src/core/serialize.ts` (validate `place`)
  - `src/ui/useBook.ts` (a quiet update)
  - `src/ui/App.tsx` and/or `src/ui/Workspace.tsx` (naming after a scan or reopen, and Build waiting)
- Test: `tests/unit/serialize.test.ts`, `tests/unit/place-loader.test.ts`, `tests/unit/use-book.test.tsx` (or wherever useBook is tested), `tests/unit/workspace*.test.tsx`

**Interfaces:**
- Consumes: Task 1's `parsePlaces` and `nearestPlace`.
- Produces:
  - `loadPlaces(fetchFn = fetch): Promise<PlaceIndex | null>`, cached after the first success.
  - `namePhotos(book: Book, items: MediaItem[], index: PlaceIndex): Book`. It is pure. It returns the same book object when nothing changes, and otherwise sets `place` only on photos without one.
  - In useBook: `rewriteQuiet(fn: Op): void`. It calls `History.rewrite`. If the book was "saved" before (`book === projectBook`), the saved marker moves to the new book, so the state stays "saved".

- [ ] **Step 1: Write the failing tests:**
  - **Load:** a book JSON whose photo has `place: "Lukla"` round-trips. `place: 42` loads with `place` absent, and the rest loads fine.
  - **`namePhotos`:**
    - it fills a photo with GPS near a fixture place;
    - it leaves a photo that already has `place: "Home"`;
    - it leaves a photo with no GPS, or with GPS 20 km from anything;
    - when nothing changes it returns the same object.
  - **`loadPlaces`, with a fake fetch:**
    - returns an index for gzipped bytes;
    - returns an index for already-decoded bytes;
    - returns null for a 404, a thrown error, or garbage bytes;
    - fetches only once.
  - **`rewriteQuiet`:**
    - after a save (state "saved"), it leaves the state "saved" and adds no undo step;
    - when the state was "unsaved", it stays "unsaved".
  - **Workspace Build:**
    - with places pending, Build shows "Finding place names…";
    - it lays out once places resolve;
    - with a never-resolving load, it lays out after 5 s (fake timers).

- [ ] **Step 2: Run them to make sure they fail.**

- [ ] **Step 3: Implement.**
  - **When to load:** after the photo items are read (scan or reopen), if any item has `gps` and its photo has no `place`, call `loadPlaces()`, then `rewriteQuiet(b => namePhotos(b, items, index))`.
  - **Build:** it awaits the same pending promise, with the 5 s cap.

- [ ] **Step 4: Run all checks:** `npx tsc -b`, `npx vitest run`, then `npx playwright test` alone in the foreground. All must pass.

- [ ] **Step 5: Commit** — subject "Name photos from their GPS when a trip is read".

---

### Task 4: Day places in headings, pieces and the Places count

**Files:**
- Create: `src/core/dayPlace.ts`, or put the function next to the day grouping if that avoids an import cycle
- Modify:
  - `src/core/layout/autoLayout.ts` (headings)
  - `src/core/pieces.ts` (`sampleFields`, and prefill in `exampleFields`)
  - `src/core/layout/specialPages.ts` (`tripCounts`)
  - `src/core/ops.ts` or the new module (`putPlacesInHeadings`)
  - `src/ui/Editor/BookStylePanel.tsx` (the button)
- Test: `tests/unit/day-place.test.ts` and the existing autoLayout, pieces, specialPages and BookStylePanel tests
- E2E: extend `tests/e2e/full.spec.ts` or add `tests/e2e/places.spec.ts` if a fixture trip with GPS photos exists. Otherwise skip the E2E and say so.

**Interfaces:**
- Consumes: `PhotoRef.place` (Task 3).
- Produces:
  - `dayPlace(book: Book, day: number): string | null`. It counts the photo elements on pages with `page.day === day`, using `photoId` → `PhotoRef.place`, and returns the most common place. Ties go to the first in page order.
  - `sampleFields(kind, book): Record<string,string>`: today's examples (ticket "Kathmandu", postcard the book title; day cards have no sample place).
  - `exampleFields` adds `place: dayPlace(book, page.day)` for ticket, postcard and day pieces when there is one.
  - `putPlacesInHeadings: Op` and `headingsToChange(book): number`.

- [ ] **Step 1: Write the failing tests:**
  - **`dayPlace`:**
    - day 2 over two pages with photos placed Lukla, Lukla, Namche → "Lukla";
    - a 1–1 tie → the place on the earlier page;
    - no named photos → null.
  - **autoLayout:** with photos already named, the first page of a day has the heading "Day 1 · Lukla"; a day with no names keeps "Day 1 · 3 Mar 2025".
  - **The heading action:**
    - "Day 2 · 14 Mar 2025" → "Day 2 · Lukla";
    - "Day 2 · 14 Mar 2025 — rest day" stays;
    - "Day 3 · 14 Mar 2025" on a page with `day` 2 stays;
    - it is one `apply` (one undo step);
    - `headingsToChange` counts exactly the changeable ones;
    - the button is disabled with "No day headings to change" when the count is 0;
    - after a click the panel shows "Changed 1 heading".
  - **Pieces:** a ticket added on a day-2 page has `place` "Lukla". On a page with no day, it has "Kathmandu".
  - **tripCounts:**
    - picks with places Lukla, lukla, Namche → 2;
    - add a ticket prefilled "Lukla" → still 2;
    - add a ticket with the sample "Kathmandu" → still 2;
    - add a postcard typed "Pokhara" → 3.

- [ ] **Step 2: Run them to make sure they fail.**

- [ ] **Step 3: Implement.** Auto-layout works out each day's place from that day group's photos' `PhotoRef.place`, with the same most-common rule, before it builds the heading.

- [ ] **Step 4: Run all checks:** `npx tsc -b`, `npx vitest run`, then `npx playwright test` alone. All must pass.

- [ ] **Step 5: Commit** — subject "Use place names in headings, pieces and the Places count".
