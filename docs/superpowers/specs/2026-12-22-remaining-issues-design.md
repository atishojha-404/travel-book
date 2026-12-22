# Remaining known issues — design

Outline approved 2026-12-22 (with three downloads: GeoNames cities500, Firefox 115 ESR, Playwright WebKit; the
browsers are for checking only and never ship). The owner said "you make the calls"; every *(Call)* is mine.

## Why

What was left after the known-issues cleanup. The worst is place names: at 15 famous spots the app got several wrong,
among them Bhaktapur ("Madhyapur Thimi"), the Gateway of India ("Dhārāvi") and the Golden Gate ("Chinatown").

## 1. Place names

**Cause.** The list keeps only a population's order of magnitude, does not say which places are city districts, and
Bhaktapur's population in GeoNames is 0.

**Place file, version 3.** Same layout and size as version 2, but the one byte per place becomes:
- low 7 bits: `min(127, round(16 × log10(population)))`;
- high bit: set for a section of a city (GeoNames feature code `PPLX`).

`parsePlaces` refuses other versions, as today. A population of 0 is replaced when packing by what the feature code
suggests: `PPLC` 200,000; `PPLA` 50,000; `PPLA2` and `PPLA3` 5,000; `PPLA4` 2,000; anything else 300. Rows dropped
today (historical, abandoned, destroyed, numbered districts) stay dropped; `PPLCH` (historical capital) is dropped too.

**Corrections.** A small table in `places.ts`, keyed by geonameid, puts right rows GeoNames has wrong at well-known
places when packing. Only two: Sintra (2262912), listed 36 km south in the sea, goes back to 38.8010, -9.3783; Bhaktapur
(1283617), listed with 0 people, gets 80,000.

Rows of the same name within 1 km are merged: a town beats a section, then the larger known population wins (a
stand-in never beats a real one; between two stand-ins the larger wins).

**Rule** (replaces the window-and-tier rule in `nearestPlace`):
- A place can name a photo within its reach: 7 km below 10,000 people, 12 km below 100,000, 15 km below 3,000,000,
  25 km from there up. *(Call: 25 km because Mumbai's point is 17.5 km from the Gateway of India.)*
- The reach goes by the packed, rounded population, which is within about 7% of the real one.
- Among places in reach that are **not** sections, the highest `population / (km + 0.5)²` wins.
- Only if there is none, the same among sections.
- Otherwise no name. Saved books keep the names they have.

**Tried on 61 spots:** right or acceptable at all but three: Kochi's fort (Kanayannur) is an oddity of the data;
Lumbini and Lukla are not in cities500 at all and get no name.

**Tried on 70 more, not tuned on:** right or acceptable at 64. Changu Narayan gives Kathmandu, Hallstatt its neighbour
Obertraun, and the Bund the district across the river, Pudong. Bandipur, Gorkha and Mont-Saint-Michel are not in
cities500 and get no name.

## 2. Altitude from a plane window

Read `GPSSpeed` (+ `GPSSpeedRef`: K km/h, M mph, N knots; K when missing) into `ExifInfo.speedKmh`.

A dated photo with GPS counts as **in the air** when
- its own speed is over 250 km/h; or
- it has an altitude, and on **each** side in time there is a photo more than 1,000 m lower, at least one minute away,
  such that the leg to the nearest such photo is faster than 300 km/h. Photos already in the air by speed are skipped
  when looking for that neighbour.

*(Call: comparing with the nearest much lower photo on each side catches a whole run of window photos, whose own
neighbours are at the same height. Needing both sides keeps Delhi → Leh: nothing much lower follows Leh at speed.)*

A leg's time is world time (`MediaItem.utc`) when both photos have it and the book sets no clock offset for either
camera, else the corrected wall clock. Which side in time a photo is on goes by the same clock. Wall clocks alone make a
flight east look slow, and put the end of a flight west before its window photos.

The day line and "The climb" prompt leave out altitudes of photos in the air. Altitudes over 8,849 m are never kept.
All photos, picked or not, are used to judge a flight. An unknown speed and too few neighbours means "on the ground".

## 3. Home left off the maps

`Book.keepHome?: true` — the maps keep the start and end near the first photo. `routePoints` skips `trimHome` then.
`serialize` keeps only `true`.

In **Book settings** on the Pick screen, only when trimming would change this trip's route, a tick box (ticked by
default, i.e. `keepHome` unset): `Leave {place} off the maps at the start and end`, `{place}` being the most common
place among the trimmed photos, or `home` when none is known. Hint: `For when {place} is where you live. Untick it if
you stayed there on the trip.` When the book has pages, also: `Maps already in the book change when you rebuild the
layout.` The box stays visible while unticked. One undo step.

## 4. Earlier versions

- **Per trip, not per folder name.** The 30 unnamed / 20 named limits count only versions of the same trip: the same
  folder name, and the same folder key or books that share photos (the `sharesPhotos` rule).
- **200 unnamed versions across all trips** (`VERSION_LIMITS.total`). After a version is added, the oldest unnamed ones
  of any trip go until 200 are left. Never dropped: named versions, the one just added, and the newest 5 unnamed of
  each folder key (`VERSION_LIMITS.floor`), so the total can go over 200 when there are very many trips.
- Other trips' books must not be read on each add. A small index in its own store
  (`travel-book-versions-index` / `versions`) holds `{ savedAt, folderKey, named }` under each version's key. A version
  missing from it is read once and added; an index entry without a version is removed. A failed index never stops a
  version being kept.
- When storage is full, this trip's own oldest unnamed versions beyond its newest 5 are deleted one at a time, with a
  retry after each, at most 5 for one add. If it still does not fit, the new version is not kept. Nothing else ever
  goes: no other trip's version, no named one, none of this trip's newest 5. Each delete is a transaction of its own,
  because neither Chromium nor Firefox (115) counts the deletes of the transaction that writes towards its room. After
  a write that did not fit, Firefox lets the next writing transaction only delete, so a write it refuses is tried
  again once.
- An add answers once the version is stored. The next add waits for the tidying behind it, at most 10 seconds, and
  deleting versions does not wait for the index, so an index that never answers holds nothing up for long.
- When the last version could not be kept because storage is full, the Versions dialog says `The browser's storage is
  full, so new versions can't be kept. Delete some versions to make room.` until a version is stored.
- Shared photos are also asked the other way round, for a book that lost most of its photos: then every photo of the
  open book, or at least 5, must be in the version.

## 5. Change folder

In browsers with folder write access, **Change folder** opens a small dialog, title `Change folder`, with
**Open trip folder** and `Can't choose your folder? Open it read-only`, the same two choices as the start card, and the
start card's **Choose travelbook.json** row, since a book saved from a read-only folder is a downloaded file. A file
chosen there is forgotten when the dialog is closed without opening a folder, also when it is still being read. In
other browsers it opens the read-only picker straight away, as today.

## 6. The blank page mark

`filler` is removed from a page as soon as its own contents or paper are changed by the person, including becoming
either side of a panorama. Book-wide changes (a style, a look, paper for all pages) and the app's own page shuffling
leave it. So a page someone has used is never dropped later, even if emptied again.

## 7. Checks

- The flipbook: made and opened in Firefox 115 ESR, and opened in WebKit if it runs on this machine.
- "How it will print" and turning spreads with the CPU slowed 6× at phone size; fix clear jank in our own code.
- A proof PDF for the owner: the Vintage map paper as the app prints it, and the hi, ne, fr, es, de word lists beside
  English. It is handed over, not committed.

## Non-goals

A setting for which place is home; renaming places in saved books; naming spots GeoNames lacks; Safari itself.

## Approaches

- **Names:** (a) finer population steps with the old window rule still lets a near small town beat a city or the
  reverse; (b) always the nearest place gives suburbs; (c) a population-over-distance score with districts last —
  chosen, tested on the 61 spots.
- **Home:** guessing home from nights stayed cannot tell a hotel from a house; asking is the only sure way.
- **Cap:** reading every version on each add is slow; time in the key would need renaming stored records; an index is
  small and can rebuild itself.
