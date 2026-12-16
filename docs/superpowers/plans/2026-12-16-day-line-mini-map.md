# Day Line and Mini Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each day's first page gets a day line (date, altitude) and a small map of the day; captions say sunrise or sunset; new Day details pieces start with the day's distance.

**Architecture:** Photo altitude and world time are read from EXIF into `MediaItem` (never saved). Pure modules make the sun label (`src/core/sun.ts`), the day line (`src/core/dayLine.ts`) and the day's route part, distance and mini map (`src/core/layout/dayRoute.ts`, built on `routeMap.ts`). Auto-layout places them in a band at the top of each day's first page; page layouts treat that band as the heading.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), exifr, piexifjs (test fixtures).

**Spec:** `docs/superpowers/specs/2026-12-16-day-line-mini-map-design.md`

## Global Constraints

- Offline; self-only CSP; no new dependency; saved format stays `version: 1`.
- No latitude or longitude in the book: only page mm reach elements.
- A wrong label is worse than none: `alt` and `utc` are dropped when out of range; no sun label without both `gps` and `utc`.
- Existing pages are never rewritten; only a fresh auto-layout gets the line and map. Opening a book never counts as an edit.
- Day line text: `<Wkd> <d> <Mon> <yyyy>`, plus ` · up to <n> m` when the day's highest `alt` ≥ 1000 (n rounded to 10, comma-grouped). English abbreviations.
- Mini map: 20 × 20 mm at the safe box's top-right; frame `#b5b5b5` 0.3 mm; whole route `#b5b5b5` 0.4 mm; day part in `ROUTE_COLOURS[(day − 1) % 5]` 0.9 mm; dot 1.6 mm; projection margin 1.5 mm; role `'day-map'`.
- Band: heading 12 mm, day line 6 mm, 2 mm gap → photos start 20 mm below the safe top, 22 mm when there is a map; heading and line are 22 mm narrower with a map.
- Sun label: elevation in −4°…+6°; before local solar noon `sunrise`, after `sunset`.
- Distance label: `12 km`, `3.4 km` under 10 km, none under 0.1 km.
- Commits: short imperative subject, a body saying why, never a `Co-Authored-By` line.

## Review Focus

1. A trip with no GPS at all: every day's first page still gets a date line, no map, photos 20 mm down; nothing throws. (Task 4)
2. A GPS time stamp hours off the camera clock (stale fix) or a wrong camera clock: `utc` dropped, no sun label. (Task 1)
3. A day the route cleaner drops (a flight day) whose photos have altitude: line with altitude, no map, no distance. (Tasks 3, 4)
4. A book with `'day-line'` and `'day-map'` saved and reopened keeps both roles; an old book loads unchanged. (Task 3)
5. Re-applying a layout or "Edge to edge" on a day's first page keeps photos below the map. (Task 5)

---

### Task 1: Read altitude and world time from photos

**Files:**
- Modify: `src/core/media.ts` (`MediaItem`, `ExifInfo`, `parseTags`, `readExif`)
- Modify: `tests/fixtures/make.ts` (`FixtureExif`, `fixtureBlob`)
- Test: `tests/unit/media.test.ts`

**Interfaces:**
- Produces: `MediaItem.alt?: number` (metres), `MediaItem.utc?: number` (ms since 1970 UTC); `ExifInfo` picks both.

- [ ] **Step 1: Extend the fixture.** `FixtureExif` gains `alt?: number` (negative → `GPSAltitudeRef` 1), `gpsStamp?: { date: string /* 'YYYY:MM:DD' */; time: [number, number, number] }`, `offset?: string /* '+05:45' */` written as `OffsetTimeOriginal`.

- [ ] **Step 2: Write the failing tests** in `describe('readExif')`:

```ts
test('altitude with gps', async () => {
  expect((await readExif(fixtureBlob({ gps: [27.9, 86.8], alt: 4380.4 }))).alt).toBeCloseTo(4380.4, 1)
  expect((await readExif(fixtureBlob({ gps: [31.5, 35.5], alt: -420 }))).alt).toBeCloseTo(-420, 0)
})
test('altitude dropped without gps or out of range', async () => {
  expect((await readExif(fixtureBlob({ alt: 500 }))).alt).toBeUndefined()
  expect((await readExif(fixtureBlob({ gps: [1, 1], alt: 12000 }))).alt).toBeUndefined()
  expect((await readExif(fixtureBlob({ gps: [1, 1], alt: -500 }))).alt).toBeUndefined()
})
test('world time from the gps stamp', async () => {
  const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', gps: [27.7, 85.3], gpsStamp: { date: '2026:10:14', time: [0, 15, 0] } }))
  expect(r.utc).toBe(Date.UTC(2026, 9, 14, 0, 15, 0))
})
test('world time from the offset when there is no gps stamp', async () => {
  const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', offset: '+05:45' }))
  expect(r.utc).toBe(Date.UTC(2026, 9, 14, 0, 15, 0))
})
test('world time dropped when more than 14 h from the camera clock', async () => {
  const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', gps: [1, 1], gpsStamp: { date: '2026:10:12', time: [0, 0, 0] } }))
  expect(r.utc).toBeUndefined()
  expect((await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00' }))).utc).toBeUndefined()
})
```

- [ ] **Step 3: Run** `npx vitest run tests/unit/media.test.ts` — the new tests FAIL.

- [ ] **Step 4: Implement.** In `parseTags` ask exifr for the `exif` and `gps` tags it needs (`GPSAltitude`, `GPSAltitudeRef`, `GPSDateStamp`, `GPSTimeStamp`, `OffsetTimeOriginal`; check what `reviveValues: false` returns for each with a quick test). `alt`: kept only with `gps`, finite, −450…9000. `utc`: the GPS stamp first, else `takenAt` minus the offset; kept only when `|utc − Date.UTC(takenAt fields)| ≤ 14 h` and `takenAt` is set.

- [ ] **Step 5: Run** `npx vitest run tests/unit/media.test.ts` — PASS; then `npx tsc -b`.

- [ ] **Step 6: Commit** `Read altitude and world time from photos`.

### Task 2: Sunrise and sunset from the sun's position

**Files:**
- Create: `src/core/sun.ts`
- Test: `tests/unit/sun.test.ts`

**Interfaces:**
- Produces: `sunElevation(utcMs: number, lat: number, lon: number): { deg: number; morning: boolean }` and `sunLabel(utcMs: number, lat: number, lon: number): 'sunrise' | 'sunset' | null`.

- [ ] **Step 1: Write the failing tests:**

```ts
test('midsummer noon in London', () => {
  expect(sunElevation(Date.UTC(2026, 5, 21, 12, 0), 51.5074, -0.1278).deg).toBeCloseTo(62, 0)
})
test('Kathmandu dawn is sunrise, its noon is not', () => {
  expect(sunLabel(Date.UTC(2026, 9, 14, 0, 15), 27.7172, 85.324)).toBe('sunrise')
  expect(sunLabel(Date.UTC(2026, 9, 14, 6, 0), 27.7172, 85.324)).toBeNull()
})
test('equator dusk at the equinox is sunset', () => {
  expect(sunLabel(Date.UTC(2026, 2, 20, 18, 0), 0, 0)).toBe('sunset')
})
test('deep night is no label', () => {
  expect(sunLabel(Date.UTC(2026, 9, 14, 18, 0), 27.7172, 85.324)).toBeNull()
})
test('band edges', () => {
  // find a time just inside −4° and just outside by scanning a morning in 1-minute steps
  const at = (deg: number) => { for (let m = 0; m < 600; m++) { const t = Date.UTC(2026, 9, 13, 22, 0) + m * 60_000; if (sunElevation(t, 27.7172, 85.324).deg >= deg) return t } throw new Error() }
  expect(sunLabel(at(-4) + 60_000, 27.7172, 85.324)).toBe('sunrise')
  expect(sunLabel(at(-4) - 120_000, 27.7172, 85.324)).toBeNull()
  expect(sunLabel(at(6) + 120_000, 27.7172, 85.324)).toBeNull()
})
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/sun.test.ts` — FAIL (module missing).

- [ ] **Step 3: Implement** with NOAA's general solar position formulas: fractional year γ from day of year and UTC hour; equation of time (minutes) and declination from the standard Fourier series; true solar time = UTC minutes + eqtime + 4·lon; hour angle = tst/4 − 180°; elevation = 90° − zenith from cos z = sin φ sin δ + cos φ cos δ cos ha. `morning` is hour angle < 0. `sunLabel` returns the label when −4 ≤ deg ≤ 6.

- [ ] **Step 4: Run** the test file — PASS; `npx tsc -b`.

- [ ] **Step 5: Commit** `Work out sunrise and sunset from the sun's position`.

### Task 3: Day line, day route, mini map and the new roles

**Files:**
- Create: `src/core/dayLine.ts`, `src/core/layout/dayRoute.ts`
- Modify: `src/core/model.ts` (`TextRole` + `'day-line'`; doodle `role?: 'back-barcode' | 'day-map'`), `src/core/serialize.ts` (accept both), `src/core/styles.ts` (`usesBodyFont` includes `'day-line'`)
- Test: `tests/unit/day-line.test.ts`, `tests/unit/day-route.test.ts`, `tests/unit/serialize.test.ts`

**Interfaces:**
- Consumes: `MediaItem.alt` (Task 1); `routePoints`, `routeUsable`, `projectRoute`, `haversineKm`, `ROUTE_COLOURS`, `RoutePoint` from `routeMap.ts`; `doodleFromStrokes` from `doodle.ts`.
- Produces:
  - `highestAlt(items: MediaItem[]): number | null`
  - `dayLine(isoDate: string, highestM: number | null): string`
  - `dayLeg(points: RoutePoint[], day: number): RoutePoint[]` — the day's points, preceded by the last point of the nearest earlier day that has points; `[]` when the day has none.
  - `dayLegKm(points: RoutePoint[], day: number): number | null` — null when the day has no points.
  - `distanceLabel(km: number | null): string | null`
  - `dayMap(points: RoutePoint[], day: number, box: Box): DoodleEl | null`

- [ ] **Step 1: Write the failing tests** (`day-line.test.ts`):

```ts
expect(dayLine('2026-10-14', null)).toBe('Wed 14 Oct 2026')
expect(dayLine('2026-10-14', 999)).toBe('Wed 14 Oct 2026')
expect(dayLine('2026-10-14', 4384)).toBe('Wed 14 Oct 2026 · up to 4,380 m')
expect(dayLine('2026-10-14', 1000)).toBe('Wed 14 Oct 2026 · up to 1,000 m')
expect(highestAlt([{ alt: 10 }, {}, { alt: 3440 }] as MediaItem[])).toBe(3440)
expect(highestAlt([{}] as MediaItem[])).toBeNull()
```

`day-route.test.ts` with hand-made `RoutePoint`s (days 1, 2, 4; day 3 absent):
- `dayLeg(pts, 1)` is day 1's points only; `dayLeg(pts, 4)` starts with day 2's last point; `dayLeg(pts, 3)` is `[]`.
- `distanceLabel(12.4)` → `'12 km'`, `distanceLabel(3.44)` → `'3.4 km'`, `distanceLabel(0.05)` → `null`, `distanceLabel(null)` → `null`.
- `dayMap(pts, 2, { x: 100, y: 10, w: 20, h: 20 })` has `role: 'day-map'`, its box inside that square, stroke colours in order `['#b5b5b5', '#b5b5b5', ROUTE_COLOURS[1], ROUTE_COLOURS[1]]` (after any splitting, the first and last colours are these), and no stroke point outside the square.
- `dayMap(pts, 3, box)` → `null`; `dayMap` of an unusable route (all points within 100 m) → `null`.

`serialize.test.ts`: a book with a `'day-line'` text and a `'day-map'` doodle survives `toJson` → load with both roles; a doodle with `role: 'other'` loads without a role.

- [ ] **Step 2: Run** the three files — the new tests FAIL.

- [ ] **Step 3: Implement.** `dayLine` uses UTC date fields and the existing `MONTHS`; weekday names `Sun`…`Sat`; grouping via `toLocaleString('en-US')`. `dayMap` projects all points with `projectRoute(points, box, 1.5)`, builds the four strokes per Global Constraints (frame as a closed square inset 0.15 mm), `doodleFromStrokes(uid(), strokes, { simplify: false })`, then sets `role: 'day-map'`. Keep `dayRoute.ts` free of `pieces.ts` imports so Task 5 can import it from `pieces.ts` without a cycle.

- [ ] **Step 4: Run** the three files — PASS; `npx tsc -b`.

- [ ] **Step 5: Commit** `Make the day line, the day's route and its small map`.

### Task 4: Put the band on each day's first page

**Files:**
- Modify: `src/core/layout/autoLayout.ts`, `src/core/dayPlace.ts` (`dayHeading` no-place branch → `Day N`)
- Test: `tests/unit/layout.test.ts` (or a new `tests/unit/day-band.test.ts`)

**Interfaces:**
- Consumes: Tasks 1–3 (`sunLabel`, `dayLine`, `highestAlt`, `dayMap`, `routePoints`).

- [ ] **Step 1: Write the failing tests** (`autoLayout(book, items)` on made-up items):
- GPS trip over two days with `alt` up to 4384 on day 2 and a usable route: each day's first page has one `'day-line'` text (day 2's ends ` · up to 4,380 m`), one `'day-map'` doodle with box `{ x: s.x + s.w − 20, y: s.y, w: 20, h: 20 }` (s = that page's safe box), a heading of width `s.w − 22`, and every photo box top ≥ `s.y + 22`. Later pages of a day have none of these.
- No GPS at all: each day's first page has a `'day-line'` with just the date, no `'day-map'`, heading `Day 1` (no date), heading width `s.w`, photo tops ≥ `s.y + 20`.
- A day whose photos have `alt` but no route points (e.g. one GPS photo far away removed by the cleaner, or only `alt` without a usable route): line with altitude, no map.
- A photo with `gps` and `utc` at Kathmandu dawn gets caption `Day 1 · 14 Oct · sunrise`; one without `utc` keeps `Day 1 · 14 Oct`.
- Place heading unchanged: a day with named photos keeps `Day 1 · Namche Bazaar`.

- [ ] **Step 2: Run** — FAIL.

- [ ] **Step 3: Implement.** Compute `routePoints(next, items)` once; per day: `highestAlt` of the day's items, `dayMap` in the 20 mm box, heading width `s.w − (map ? 22 : 0)`, day line `text(next, { x: s.x, y: s.y + 12, w: same, h: 6 }, dayLine(g.date, alt), 'day-line', 11, { align: 'left' })`, photo area from `s.y + (map ? 22 : 20)`. Captions append ` · ${label}` when `sunLabel` gives one. `dayHeading` with no place returns `Day ${day}`.

- [ ] **Step 4: Run** the layout tests, then the whole `npx vitest run` (other tests may pin `Day N · date` headings or the 14 mm photo top: update them to the new spec behaviour and say which in the report); `npx tsc -b`.

- [ ] **Step 5: Commit** `Put a day line and small map on each day's first page`.

### Task 5: Layouts keep clear of the band; heading action; day distance

**Files:**
- Modify: `src/core/layout/pageLayouts.ts` (`headingBottom` + its doc comments), `src/core/dayPlace.ts` (`GENERATED`), `src/core/pieces.ts` (`newPiece` items), `src/ui/Editor/Editor.tsx` (pass `items`)
- Test: `tests/unit/page-layouts.test.ts`, `tests/unit/day-place.test.ts`, `tests/unit/pieces.test.ts`

**Interfaces:**
- Consumes: `dayLegKm`, `distanceLabel` (Task 3); `routePoints`.
- Produces: `newPiece(kind, book, page, centre, items?: MediaItem[])`.

- [ ] **Step 1: Write the failing tests:**
- `headingBottom` of a page with a heading (bottom s.y+12), a `'day-line'` (bottom s.y+18) and a `'day-map'` doodle (bottom s.y+20) is `s.y + 20`; `layoutArea` then starts at `s.y + 22`. A `'day-map'` doodle alone in the top quarter counts too.
- `putPlacesInHeadings` rewrites a `Day 2` heading on a day-2 page with a place to `Day 2 · <place>`; leaves `Day 3` on a day-2 page; `headingsToChange` counts it; day lines untouched.
- `newPiece('day', book, dayPage, c, items)` with a route where the page's day travels ~12.4 km has `fields.distance === '12 km'`; without items, or on a page with no `day`, or a day with no route points, `distance` is absent (today's fields).

- [ ] **Step 2: Run** the three files — FAIL.

- [ ] **Step 3: Implement.** `headingBottom` also counts `'day-line'` texts and `'day-map'` doodles whose top lies in the top quarter. `GENERATED = /^Day (\d+)(?: · \d{1,2} [A-Z][a-z]{2} \d{4})?$/`. `newPiece` fills `distance` for `'day'` only. Editor passes its `items`.

- [ ] **Step 4: Run** the full `npx vitest run`, `npx tsc -b`, then `npx playwright test` alone.

- [ ] **Step 5: Commit** `Keep layouts clear of the day band and fill the day's distance`.
