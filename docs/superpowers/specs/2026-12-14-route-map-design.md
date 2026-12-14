# Travel Book: route map

Date: 2026-12-14. Status: outline approved 2026-12-14; builder check done; this document is awaiting approval.

This is project 7 of 7 in the customisation work. Projects 1–6 are live. The owner handed the design calls to
Claude. Every decision below marked **Call** is Claude's, and the owner can overturn it.

## Intent

A trip is a line across the land. Most phone photos carry the place they were taken, and the app already reads
it when it scans a trip folder, then throws it away. This project turns those points into a **route map page**:
the path the group walked or drove, day by day, drawn like a hand-made trail map in the book's own style.

The promises still hold:

- **Offline.** The CSP is self-only, there are no map tiles and no lookups, and photos never leave the
  computer.
- **The editor and the printed PDF match.**
- **Old books do not change.**

## Goals

1. **A "Route map" special page.** It is a new entry in the existing special-page menu, next to Trip stats,
   Packing list, Best moments and Crew awards. Choosing it adds one page where Add page would.
2. **The route, day by day.**
   - The path runs from photo spot to photo spot in time order, one colour per day.
   - Each day has a dot and its day number at its first spot.
   - There is a 📍 sticker at the start and a 🏁 sticker at the finish.
   - The page also has a north arrow, a distance scale bar, and the line "About N km between photo spots".
3. **Built from ordinary elements**, like every other special page. The page carries the information below.
   Every piece moves, resizes, recolours and deletes like any element, prints with the existing PDF code, and
   follows a later style change where its parts already do.
   - **Each day's line is a doodle element (project 5).** It can be recoloured or deleted on its own.
   - **Text elements:** the title, day numbers, "N", the scale label and the distance line.
   - **Stickers:** 📍 at the start and 🏁 at the finish.
   - **A doodle** for the north arrow and the scale bar.
4. **No raw GPS is saved.** The page stores only the drawn shapes, as box fractions inside elements. The saved
   book holds no latitude or longitude, and the PDF prints no coordinates.

## Non-goals

- Map backgrounds of any kind: tiles, terrain, roads, borders, coastlines. This is approach A; see Approaches.
- Place names from GPS. Reverse geocoding needs a service.
- Elevation.
- A route on ordinary pages, or a small map inset next to photos.
- Live updating. The map is a snapshot, like Trip stats. To redraw it after changing photos, delete the page and
  add it again.
- A "which days to show" dialog. **Call:** each day is its own doodle, so leaving a day off the map is
  "select its line, press Delete". This replaces the separate "Edit route" list mentioned in the outline. It
  uses tools the editor already has, and it covers the main privacy case (a first or last day that starts at
  home). The day's dot and number are separate elements, so they are deleted the same way.

## Anti-goals

- A map that leaks something private by default. No coordinates are printed. Only photos in the book are used.
  Deleting a day is easy, and the page's hint says so.
- A map that looks broken:
  - one point;
  - all points on top of each other;
  - a line that shoots off to 0,0 or across the world from one bad GPS reading;
  - a squashed or stretched shape.
- Network use of any kind.

## Approaches

- **A. Route only, hand-drawn style (picked).** Draws the path from the photos alone on the style's paper. It is
  small, fully offline, and looks like part of a journal.
- **B. A plus bundled country outlines and lakes** (public-domain world data, about 0.5 MB). Gives context on long
  road trips, but at trek scale it shows almost nothing and it grows the app.
- **C. Real map tiles.** Needs the network, which the offline promise forbids.

## Design

### Where the points come from

- **Photos:** the book's `picks` (the photos the book was built from) whose scanned `MediaItem` has `gps` and a
  `takenAt`. Photos without a time are skipped, because their order is unknown. **Call:** using `picks`, not
  every photo on every page, keeps day numbers identical to the book's day pages.
- **Days:** `groupByDay(pickedItems, book.cameraOffsetsMin)`, the same numbering as the day headings. Within a
  day the points are in corrected time order.
- **Bad points are dropped:** exactly (0, 0), or outside lat [−90, 90] or lon [−180, 180].
- **Repeats:** consecutive points closer than 10 m are merged (keep the first), so a burst of photos is one spot.
- **Stray readings are dropped.** **Call:** a point p (with neighbours a before it and c after it, in time order
  across the whole trip) is a spike when all three hold:
  - d(a, p) > 5 km;
  - d(p, c) > 5 km;
  - d(a, c) < 0.25 · min(d(a, p), d(p, c)).
  Spikes are dropped, one pass. This catches a single cached or wrong-city reading without judging later points
  against it. A bad first or last point has only one neighbour; the break rule below handles it.
- **Breaks: flights and other fast legs.** **Call:** between two consecutive kept points, a leg implying more than
  300 km/h is a **break**. Distance is haversine. Time is the corrected time difference, with at least 1 minute
  assumed. The points split into **segments** at breaks.
  - The map shows only the segment with the most points. A tie goes to the later one.
  - Other segments are left off, along with their days' lines, dots and numbers.
  - This handles "photos at home, flight, trek" by itself: the trek fills the map, and home is not shown, which
    is what the privacy anti-goal wants. A lone bad first or last point becomes a one-point segment and is
    dropped the same way.
  - A road trip with no fast leg stays one segment and is drawn whole.
- **Disabled:** the menu item is disabled when fewer than 2 points remain, or all points fit inside 100 m. Its
  description is **Not enough photo locations** (or **Pick some photos first** with no picks). This goes through
  the existing `specialDisabled(kind, book, items)`.

### Projection

- **Call:** an equirectangular projection around the points' mean latitude: x = lon·cos(meanLat),
  y = −lat, in km. This is exact enough at trip scale, keeps shapes true (no squashing), and needs no library.
  The route's bounding box is fitted into the map area with its aspect kept, centred, with a 6 mm inner margin.
- **Map area:** the safe box below the title row (the same `belowTitle` as other special pages), less 14 mm at
  the bottom for the scale bar and distance line.
- **The date line:** a trip that crosses ±180° longitude is not handled specially. The non-goals accept this,
  and the speed filter keeps it from drawing a world-wide line.

### The elements (all page mm, then fitted into each element's own box)

- **Order:** the title; then, per drawn day in day order, its line, dot and number together; then 📍 and 🏁; the
  north arrow and "N"; the scale bar and its label; the distance line. A day's elements sit side by side so that
  leaving it out means deleting neighbouring elements.
- **Title:** "Our route", built like the other special pages' titles, `s.w − 14` mm wide so the north arrow fits at
  the right end of the title row.
- **One doodle per day.**
  - Its stroke is the day's points, starting from the last point of the previous **drawn** day so the route is
    continuous. Days with no points on the map are skipped, and the line joins across them.
  - Width is 1.2 mm (the medium pen).
  - **Call:** the colour comes from the real day number, `ROUTE_COLOURS[(day − 1) % 5]`. A skipped day also skips
    its colour, so day 3 is always the same colour. The colours are fixed hexes, the same in every style:
    Red #c0392b, Blue #2f6fd6, Green #2e8b57, Yellow #e0a100, Dark grey #333333. The first four are the doodle
    pen colours, fixed rather than taken from `doodleColours`. The fifth is #333333, not the Black pen's #222222,
    because no day colour may equal a style's ink (Minimal's is #222222): a restyle recolours ink strokes.
  - The box is that day's bounding box padded by 2 mm (at least `DOODLE_MIN_MM`). Points are fractions of that
    box, and the width is a fraction of max(box.w, box.h).
  - Points are not simplified (`doodleFromStrokes(..., { simplify: false })`), so every photo spot is kept; they
    are split per the doodle limits as `commitStroke` does. Because the drawn curve runs through midpoints, each
    middle point gets one extra point 0.8 mm before it and one 0.8 mm after it along its legs (at most half the
    leg), so the line turns tightly at the spot and passes within about 0.2 mm of it.
  - A first day with a single point has no line; its dot shows it.
- **Day dots and numbers:**
  - At each drawn day's own first point (its first photo spot, not where its line starts), a doodle with one
    point and a 3 mm wide stroke in that day's colour.
  - Next to the dot, a text element with the day number: 'body' role, 11 diary pt, a 7 × 6 mm box placed
    up-right of the dot.
  - **Call:** a number is nudged to the down-right if up-right would leave the map area.
  - **Call:** a number at the first or last point (under the 📍 or 🏁, which are drawn above their point) goes
    down-right, or down-left if down-right would leave the map area.
  - **Call:** numbers are left to overlap on a dense map. The owner can drag them.
- **Stickers:** 📍 (`tw:1f4cd`, 10 mm) with its point at the first kept point, and 🏁 (`tw:1f3c1`, 10 mm) at the
  last.
- **North arrow:** a doodle with an upward arrow (a 12 mm shaft and two 3 mm barbs, 0.8 mm wide, Ink colour) in
  the last 14 mm of the title row, clear of the map area. A text "N" sits to its left, 'body', 12 pt.
- **Scale bar:**
  - A doodle at the bottom-left under the map: a horizontal line with 2 mm end ticks, 0.8 mm wide, Ink.
  - Its length is the largest of 1, 2 or 5 × 10ⁿ km (n may be negative, so 0.5 km and 0.2 km are allowed) that
    is at most a quarter of the map area's width in km.
  - A text label sits under it, 'body', 10 pt: "5 km", or "500 m" below 1 km.
- **Distance line:** text at the bottom-right: "About N km between photo spots". N is the sum of haversine
  distances over the kept points, rounded to a whole km (one decimal below 10 km), 'body' role.
  - **Call:** this is honest about being straight lines between photos, not the track walked.
- **Hint:** none on the page. The menu item's description, when enabled, reads **Drawn from your photos'
  locations — to leave a day out, delete its line, dot, number and any pin on it**. The menu's description text
  wraps (at most 22rem wide) rather than widening the menu.
- **Restyling:** `applyStyle` moves doodle strokes in the old style's ink to the new style's ink, so the north
  arrow and scale bar follow their "N" and label (and a hand-drawn Ink doodle follows, matching the pen's "Ink"
  name). Day colours never equal an ink, so day lines keep their colours.

### Where things live

- `src/core/layout/routeMap.ts` (new): the pure functions `routePoints(book, items)`,
  `project(points, area)`, `scaleBar(kmWide)` and `routeMapPage(book, items, side)`.
- `specialPages.ts`:
  - adds `'map'` to `SpecialKind`, with the label "Route map" and the title "Our route";
  - adds the disabled reason and the enabled description;
  - adds a `buildSpecial` case.
- `SPECIAL_KINDS` (the menu list in the editor) gets `'map'` last.
- The saved format does not change. The page is ordinary elements.

## Constraints

- No network, no new dependencies, no bundled map data.
- Saved format `version: 1`, unchanged.
- The screen and the PDF use the existing renderers. No new drawing code is expected.
- Ops are pure. Adding the page is one undo step, through `insertSpecial`.
- No coordinates appear in the saved book or the PDF.

## Testing (what must be proven)

- `routePoints`:
  - uses only picks with gps and time;
  - drops (0,0) and out-of-range values; drops a single spike, including a wrong-city first photo; splits at a >300 km/h leg and keeps the biggest segment (home → flight → trek shows only the trek);
  - merges points within 10 m;
  - day numbers match `groupByDay`.
- Disabled reasons: no picks; fewer than 2 points; all within 100 m.
- Projection:
  - aspect is kept (a square route stays square on any page shape);
  - it fits the area with its margin;
  - north is up.
- `scaleBar` picks 1/2/5 × 10ⁿ and labels metres below 1 km.
- `routeMapPage`:
  - one doodle per day, in the right colours;
  - each day's line starts at the previous drawn day's last point, and a day with no points is skipped with its colour;
  - each day's dot sits at its own first point, and the drawn curve passes within 0.3 mm of every kept point;
  - elements come in the order above; the north arrow is clear of the map area;
  - a number at the pin's or flag's point sits below it;
  - stickers at the first and last points;
  - the distance text;
  - every element is inside the safe box;
  - no element or text holds a coordinate (check the page's JSON for no number that equals an input
    latitude or longitude).
- `applyStyle` on a map page moves the arrow, scale bar, "N" and label to the new ink and leaves day colours; a
  hand-drawn Ink doodle follows and a Red one does not.
- PDF: a route map page prints, with one doodle event per day in the trace, plus the north arrow and scale bar.
- UI: the menu shows "Route map", disabled with the reason when there is no GPS, and adding it inserts the page.
- E2E: the fixture trip needs photos with GPS (add EXIF GPS to two or three fixture JPEGs, or a new small
  fixture). Add the page, then export; the trace shows the doodles.

## Left to the builder

- How the GPS fixture photos are made, as long as they are committed small files.
- Exact helper names inside `routeMap.ts`.
