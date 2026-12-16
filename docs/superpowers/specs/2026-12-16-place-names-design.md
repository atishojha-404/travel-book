# Offline place names — design

Roadmap 2, project 5. Outline approved 2026-12-16. The user handed over the design calls ("you make the calls").

## Why

Photos already carry GPS. The route map uses it, but nothing turns it into words. Day headings read "Day 2 · 14 Mar",
pieces start with a sample place ("Kathmandu"), and the back cover's "Places" count only counts places typed into
pieces by hand. Travel books from trackers print a place on every stop, and Popsa is criticised for dropping that
context (research report, ranking #5).

Success:
- a trip folder with GPS photos lays out with headings like "Day 2 · Kyanjin Gompa";
- new pieces start with the right place;
- the Places count is non-zero without typing;
- all of it works with no internet.

## Goals

1. A bundled, offline list of world places, loaded only when it's needed.
2. Each photo with a location gets the name of the nearest listed place within 15 km. The name is saved with the
   photo in the book.
3. Day headings from auto-layout read "Day N · <place>" when the day has a place.
4. A "Put place names in day headings" action for books that already exist. It is one undo step, and it only
   changes headings the user hasn't edited.
5. New ticket, postcard and day pieces start with their page's place.
6. The Places count, and the back cover's facts line built from it, include the distinct places of the picked
   photos.

## Non-goals

- Landmarks (peaks, passes, monasteries that are not populated places), and names in other languages.
- Reverse geocoding through any online service.
- Changing a heading, piece or caption the user wrote, without being asked.
- Showing places anywhere else, such as captions or the route map. That is project 6.

## Anti-goals

- A wrong-sounding name: a town 40 km away named as where a photo was taken. Better no name.
- A slower first load. The place list must not be in the main bundle or fetched on start.
- Any network request outside the app's own origin. The CSP is self-only and stays that way.
- Changing an existing book's saved text when it is opened.

## Constraints

- The saved format stays `version: 1`. `PhotoRef.place?: string` is optional, and older files load unchanged.
- No new runtime dependencies. `fflate`, which is already a dependency, may decompress the data.
- The data comes from GeoNames `cities500` (CC BY 4.0). Credit goes in `public/licenses/THIRD-PARTY.md` and
  `SOURCES.txt`: "Place names: GeoNames (geonames.org), CC BY 4.0".
- Fetching `cities500.zip` from download.geonames.org (about 11 MB) needs the user's OK at build time. The raw
  download is not committed; only the generated data file is.

## Approaches

1. **A compact packed file served from the app, looked up in the browser (chosen).**
   - A build script turns `cities500.txt` into `public/places/places.bin.gz`, about 2–3 MB.
   - The app fetches it from its own origin the first time places are needed, decompresses it with fflate, and
     keeps a grid index in memory for the session.
2. **A smaller list (`cities15000`, about 25k places, about 0.6 MB).** It loads faster, but it misses villages and
   most trekking stops, which is the case that motivated the feature. Rejected.
3. **OpenStreetMap place extracts.** These have better coverage of small places, but they are far bigger, need a
   heavier processing pipeline, and come under ODbL share-alike terms. Rejected for now.

## Design

### The data file

- **Built by** `scripts/make-places.ts` (`npm run make-places`). It reads `cities500.txt`, a tab-separated
  GeoNames dump, from a path given on the command line. *(Builder call: the script does not download; the user
  or controller fetches the zip once, with permission.)*
- **What is kept from each row:**
  - the name: `name` (column 2, UTF-8) when every character is in U+0020–U+017F (Basic Latin, Latin-1 Supplement,
    Latin Extended-A); otherwise `asciiname` (column 3). *(Call: the handwriting fonts print missing glyphs as
    blanks; this keeps "Zürich" and "Kraków" but never prints a script the fonts lack. The builder checks that every
    bundled font covers U+00C0–U+017F and reports any that does not; a per-font fallback is out of scope.)*
  - latitude and longitude (columns 5 and 6), each rounded to 1e-4°, which is about 11 m;
  - feature class P only.
- **Duplicates:** places with the same name less than 1 km apart are kept once, keeping the one with the larger
  population.
- **Format,** little-endian, then gzipped:
  ```
  magic "TBPL", u32 version=1, u32 count
  count × { i32 lat×1e4, i32 lon×1e4 }   (sorted by 1° cell: floor(lat)+90, then floor(lon)+180, then lat)
  count × u32 name byte offset, then one UTF-8 blob of names joined by "\n"
  ```
  *(Builder call: any equally compact layout is fine if the reader and writer share one module of constants and a
  round-trip test.)*
- **Committed** as `public/places/places.bin.gz`. The file's size goes in the plan's report.

### Looking up

- `src/core/places.ts` is pure:
  - `parsePlaces(bytes: Uint8Array): PlaceIndex` builds a 1° grid (cell → index range).
  - `nearestPlace(index, lat, lon, maxKm = 15): string | null` searches the cell and its 8 neighbours, plus one
    more ring near the poles where cells are narrow. It uses `haversineKm` from routeMap.ts.
  - Ties go to the lower index.
  - Invalid fixes (0,0, out of range) give null, using the same rule as routeMap's `validFix`.
- `src/platform/places.ts` handles loading:
  - `loadPlaces(): Promise<PlaceIndex | null>` fetches `${import.meta.env.BASE_URL}places/places.bin.gz`, gunzips
    it only if it starts with the gzip magic bytes (a server may already have decoded it), and parses it.
  - The result is cached in memory.
  - It resolves null on any failure, and the app carries on without names.

### Choosing among nearby places (added after the final review, 2026-12-16)

Plain nearest-point naming gave wrong-sounding names at famous spots (Eiffel Tower → "Neuilly-sur-Seine", Golden
Gate → "Sausalito", Lukla → "Namche Bazaar" 13 km away). *(Call, replacing plain nearest within 15 km:)*
- The data file (format version 2) stores a population tier per place: `min(9, floor(log10(max(1, population))))`.
- Let `d0` be the distance to the nearest place. Candidates are places within `max(2 × d0, d0 + 5)` km. Among
  them, the highest tier wins; ties go to the nearest.
- The winner must also be close enough for its size: tier ≤ 3 (under 10,000 people) within 7 km, tier 4 within
  12 km, tier ≥ 5 within 15 km. Otherwise the photo gets no name.

### Naming photos

- **When:** after a scan or a reopen has read the photo items, and only if at least one item has GPS and its
  `PhotoRef` has no `place`.
- **What happens:** the app loads the places and sets `place` on every such `PhotoRef`.
- **How it is applied:** through the existing no-undo path (`History.rewrite` in ops.ts). It does **not** by itself
  make the book unsaved: names are saved with the next real save, and recomputed on each open until then. *(Call:
  opening a book never counts as an edit, matching the anti-goal.)*
- **New trips:** auto-layout runs when the user clicks Build (`Workspace.tsx`). If the places load is still running,
  Build shows "Finding place names…" and waits for it, at most 5 seconds; then it lays out with whatever names
  exist. Photos named later still get their `place`.
- **Photo place is never overwritten:**
  - A `PhotoRef.place` already in the book is not overwritten, so a later list version won't churn saved books.
  - A photo with no fix within 15 km gets no `place`. *(Call: absent means "unknown or none". The lookup is
    re-tried on each open, which costs a few milliseconds.)*

### Day places

- `dayPlace(book, day: number): string | null` uses only the book: the photos placed on pages whose `page.day ===
  day` (photo elements' `photoId` → `PhotoRef.place`). It returns the most common place; ties go to the place
  that appears first in page order; with no named photos it returns null. *(Call: this always matches what is
  printed on those pages, and needs no photo items.)*
- Auto-layout, which builds those pages, works out the same thing from the day group's photos as it lays them out.
- Builder: put it in a core module that pieces, the heading action and auto-layout can share without new import
  cycles.

### Headings

- **Auto-layout:** the first page of a day gets "Day N · <place>" when `dayPlace` is not null, and
  "Day N · <shortDate>" as today otherwise. Photo captions stay "Day N · 14 Mar".
- **"Put place names in day headings":** a button in the Book style panel (`BookStylePanel.tsx`).
  - For each page whose `day` has a place, it looks for a `day-heading` text whose text still matches the generated
    form, `Day N · <d> <Mon> <yyyy>` (as `shortDate` writes it) with N equal to the page's `day`, and replaces it
    with "Day N · <place>".
  - It is one undo step, through `apply`.
  - The button is disabled when nothing would change, with the hint "No day headings to change".
  - After running it says "Changed N headings".
  - *(Call: only text in the exact generated form counts as unedited; the date itself is not checked, because it
    cannot be rebuilt from the book alone. Anything else is the user's.)*

### Pieces

- **Prefill:** `exampleFields` gives ticket, postcard and day pieces the page's `dayPlace` (the page's `day`) as
  `place` when there is one. Otherwise they keep today's sample.
- **The Places count:** `tripCounts` skips a piece whose place equals the fixed sample (`sampleFields(kind, book)`,
  today's examples without the prefill: "Kathmandu" for tickets and day cards, the book title for postcards). A
  prefilled real place is counted like a typed one. *(Call: comparing against the prefilled value would skip
  exactly the places this feature adds.)*

### Places count

- `tripCounts(book).places` is the number of distinct lowercase names in the union of:
  - piece places, as today;
  - `place` of every picked photo.
- The back cover's facts line and the stats page already read `tripCounts`, so they follow.

### Licences

- `THIRD-PARTY.md` and `SOURCES.txt` get the GeoNames credit and the licence link
  (https://creativecommons.org/licenses/by/4.0/).

## Left to the builder

- `readBook`/`validate` in serialize.ts: `place` must be a string of at most 200 characters, else dropped.

- Module boundaries beyond those named above, and how the platform loader is tested (a fixture file built by the
  script from a few hand-written rows).
- Exact UI copy around the button, in the app's plain style.
- Tests:
  - the binary round trip;
  - nearest-place search across a cell edge and at ±180° longitude;
  - the 15 km cut-off;
  - `dayPlace` ties;
  - headings that are and are not rewritten by the action;
  - the piece prefill;
  - the Places count with photo places;
  - an older file without `place` loading unchanged;
  - the app working with the places file missing.
