# Day line and mini map — design

Roadmap 2, project 6 (ideas #7 and #8 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-16.
The owner said "you make the calls"; every *(Call)* below is mine.

## Why

Trip apps (Polarsteps, FindPenguins, Journi) put a strip on each stop with place, date, altitude and a small map, and
the research found people love it. In this app, day headings became "Day 3 · Namche Bazaar" in project 5, so the date
fell off the page. A day line brings the date back and adds what the photos already know: how high you got and when
the light was good. A small map shows where in the trip this day sits.

## Goals

1. **Day line** under the heading on each day's first page: date, plus the day's highest altitude when notable.
2. **Mini map** in the top-right corner of each day's first page: the whole trip faint, the day's part in its colour.
3. **Time of day on captions**: "· sunrise" or "· sunset" on photos taken then, worked out from where the sun was.
4. **Day details piece**: its Distance field starts with the day's distance.

## Non-goals

- Changing books already laid out. The line and map come with a fresh auto-layout (Build, or a page-size change).
  Existing pages, headings and captions are never rewritten.
- An action to add them to existing books, a setting to turn them off (they are ordinary elements: delete them).
- Feet, other languages (project 9), weather, a base map, place names on the mini map.
- Altitude or time of day as new piece fields.

## Anti-goals

- **A wrong label is worse than none.** No "sunrise" from a guessed time zone; no altitude from a bad reading.
- **No latitude or longitude in the book.** As with the route map page, only page millimetres reach the elements.
- No network, no new files to download. Opening a book never counts as an edit (project 5's rule stands).

## Constraints

- Offline, self-only CSP, saved format stays `version: 1`. Old books load unchanged; new books open in the old app
  only as far as the old app already tolerates unknown roles (it drops them; acceptable).
- Photo metadata (`MediaItem`) is read from the folder on every open and is not saved in the book, so new fields
  need no migration.

## Approaches

1. **Generated elements at auto-layout (picked).** A text element and one doodle element per day, made from the
   items when the book is laid out, like the route map page. No new element type, nothing new to draw in the PDF,
   moves and deletes like everything else. Cost: only new layouts get them.
2. **A new "day strip" element drawn live from the photos.** Always current, but a new element type in the editor,
   the preview and the PDF, and it would need GPS at draw time, which the book does not keep.
3. **An action to add them to laid-out pages.** Reaches existing books, but there is no free space on those pages:
   it would have to move or shrink photos the user may have placed by hand.

## Design

### Reading more from photos

`MediaItem` gains two optional fields, read by `readExif` (src/core/media.ts):

- `alt?: number` — metres above sea level, from `GPSAltitude` (negative when `GPSAltitudeRef` is 1). Kept only when
  the photo also has `gps`, the value is finite and it lies in −450…9,000 m. *(Call: the Dead Sea shore to just
  above Everest.)*
- `utc?: number` — the moment taken, in ms since 1970 UTC. From `GPSDateStamp` + `GPSTimeStamp` (UTC by
  definition) when both are present; else from `DateTimeOriginal` with `OffsetTimeOriginal`; else absent. Kept only
  when it is within 14 hours of `takenAt` read as UTC (time zones run −12…+14); otherwise dropped as stale or wrong.
  `exifr` must be asked for these tags (the `exif` and `gps` blocks are already on).

### Day line

A text element with the new role `'day-line'`, under the heading on the day's first page.

- Text: `<Wkd> <d> <Mon> <yyyy>` then, when the day's highest altitude is 1,000 m or more, ` · up to <n> m` with
  `n` rounded to the nearest 10 and grouped with commas: `Tue 14 Oct 2026 · up to 4,380 m`.
  *(Call: 1,000 m is where height starts to matter to a traveller; "up to 4 m" on a beach day is noise.)*
- Highest altitude: the largest `alt` among that day's picked photos (the same day grouping auto-layout uses).
- Every day's first page gets a line: the date always, the altitude when notable. *(Call, after the builder check:
  the line owns the date from now on.)* So in new layouts a day with no place gets the heading `Day 3` alone, not
  `Day 3 · 14 Oct 2026`; the date is in the line just under it.
- "Put place names in day headings" (project 5) also rewrites a heading that is exactly `Day N` (N the page's `day`),
  besides the dated form it already rewrites. Its count and messages are unchanged. It never touches day lines.
- English weekday and month abbreviations, as the existing `MONTHS`. 11 pt, left-aligned, the style's body font and
  ink (role default). *(Call.)*

### Mini map

One doodle element with the new role `'day-map'` on the day's first page, 20 × 20 mm, its top-right corner at the
safe box's top-right corner.

- Drawn from `routePoints(book, items)` (the cleaned, single route the Route map page uses), projected into the box
  with `projectRoute` and a 1.5 mm margin. Only page mm are stored.
- Strokes, in drawing order:
  1. a thin square frame just inside the box: `#b5b5b5`, 0.3 mm;
  2. the whole route: `#b5b5b5`, 0.4 mm, `simplify: false`;
  3. the day's part: its points, joined from the previous drawn day's last point as on the Route map page, in the
     day's colour (`ROUTE_COLOURS[(day − 1) % 5]`), 0.9 mm;
  4. a dot at the day's first point in the day's colour, 1.6 mm.
- "The day's part" and "the previous drawn day" follow the Route map page exactly: only points in the cleaned route
  count, and the previous drawn day is the nearest earlier day that has points in it. A day the cleaner dropped
  (a flight, a stray fix) gets no map and no distance, even if its photos have altitude.
- A plain doodle in the editor: its colours never follow a style change, and the role only marks what it is and
  survives save and load (`serialize.ts` keeps `'day-map'` as it keeps `'back-barcode'`).
- Shown only when `routeUsable(points)` and the day has at least one point in the route. Otherwise no map, and the
  heading and line take the full width.
- With a map, the heading and the day line are 22 mm narrower so they never run under it.

### First-page band

Today the first page has a 12 mm heading, a 2 mm gap, then the photos. With a day line it becomes: heading 12 mm,
day line 6 mm, 2 mm gap, then the photos (the photo area is 6 mm shorter). A map alone needs 20 mm, so with a map
the photos start 22 mm below the safe top.

The page layouts (`headingBottom` in `pageLayouts.ts`) count the day line and the mini map as part of the heading
band: re-applying a layout or "Edge to edge" on a day's first page keeps photos below the lowest of heading, day
line and map, so nothing is covered.

### Time of day on captions

Auto-layout captions stay `Day N · d Mon`; a photo with `gps` and `utc` gets ` · sunrise` or ` · sunset` added when
the sun's elevation at that moment and place is between −4° and +6°: sunrise before local solar noon, sunset after.
*(Call: −4°…+6° covers the glow before the sun is up and the first low light; outside it the label would surprise.)*
Local solar noon comes from the longitude and the equation of time. Only auto-layout captions get the label, and
only for photos with both `gps` and `utc`.
The sun's elevation comes from the standard NOAA solar-position formulas (declination and equation of time from the
day of year), in a small pure module. No other labels (no "night", "morning"): they add words without adding much.

### Day details piece

A new Day details piece on a day page gets `distance` filled in: the length along that day's part of the route
(from the previous drawn day's last point, through the day's points), as `12 km`, or `3.4 km` under 10 km. Left empty
when the day has no part of the route or it is under 0.1 km. `newPiece` gains an optional `items` argument; the
editor passes its items. Without items, or on a page with no `day`, the piece keeps today's example fields.

### Saved format

`TextRole` gains `'day-line'`; the doodle `role` gains `'day-map'`. `serialize.ts` accepts both (doodle role today
keeps only `'back-barcode'`). Version stays 1.

## Left to the builder

Module boundaries (a `dayLine.ts` / `sun.ts` split or similar), test fixtures for the new EXIF tags, and how
auto-layout passes items' altitude and route points to the first-page band.

## Changes after the final review (2026-12-16)

*(Calls, each replacing the text above where they differ:)*
- **World time.** `OffsetTimeOriginal` (with `DateTimeOriginal`) wins when present, because Android writes the GPS
  stamp at the last location fix, which can be hours old. When both exist and disagree by more than 5 minutes, `utc` is
  dropped. When only the GPS stamp exists, it is kept only if the camera clock minus it is within 2 minutes of a whole
  multiple of 15 minutes (a real time zone); the 14-hour check stays.
- **Caption with a label.** When a photo gets a sun label, its caption is `Day N · sunrise` (or `sunset`), without
  the date: the day line now carries the date, and the dated form did not fit printed polaroid captions.
- **Polar days.** No sun label on a day the sun does not cross the horizon at that place (midnight sun, polar night).
- **Long headings.** The day heading's size shrinks so it fits its width on one line, never over the day line.
- **Smaller saved files.** The faint whole-route stroke in each mini map is simplified at 0.05 mm (invisible at this
  size); `routeUsable` is worked out once per layout.
