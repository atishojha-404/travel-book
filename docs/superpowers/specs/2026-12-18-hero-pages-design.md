# Hero page for each day's best photo — design

Roadmap 2, project 8 (idea #14 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-18.
The owner said "you make the calls"; every *(Call)* below is mine.

## Why

Every photo-book service gives its best shots a full page; this app's auto-layout only makes grids of up to three
polaroids, so a book reads as a contact sheet. One big photo per day gives each day a moment to stop on.

## Goals

- In auto-layout, each day with 4 or more picked photos gets one hero page: its best photo alone on the page, after
  the day's first page.

## Non-goals

- Hero pages for days with 1–3 photos; more than one hero per day; a setting to turn heroes off.
- Changing books already laid out (only a fresh auto-layout: Build, or a page-size change).
- Choosing heroes by faces, composition or anything beyond the existing quality score.

## Anti-goals

- **Never crop a hero.** No heads or edges cut off on the most prominent photo of the day.
- **Never a soft hero.** A full-page photo that prints blurry is worse than none.
- The cover photo is never repeated as a hero.

## Constraints

- Offline; saved format stays `version: 1`; nothing new is saved (a hero page is an ordinary content page with one
  photo element).
- Photo quality comes from the existing `Features` map (`src/core/score.ts`, filled per photo as thumbnails are made,
  held in `App` and passed to `Workspace`). `autoLayout` today takes only `(book, items)`.

## Approaches

1. **Hero chosen and placed inside auto-layout (picked).** Auto-layout already groups days and makes pages; it gains
   the features map and puts the hero page in. One place, tested like the rest of the layout.
2. **A separate "Add hero pages" action after layout.** Works on existing books too, but needs free pages and
   re-flowing photos the user may have arranged by hand.
3. **Mark heroes at pick time** and let layout honour the mark. Adds saved state for something layout can decide.

## Design

### Which days and which photo

- A day qualifies when it has 4 or more picked, dated photos (the same day grouping auto-layout uses).
- Candidates: the day's picked photos that have `Features`, are not the cover's hero photo, and would print at
  200 dpi or more when fitted whole inside the page's safe box. *(Call: 200 dpi is the print check's "fine" line.)*
  The dpi uses the photo's pixel size after orientation, as the print check's `dpiOf` does.
- The hero is the candidate with the highest `qualityScore`; ties go to the earliest in the day. No candidate means
  no hero for that day. Photos without features (thumbnails not ready yet) are simply not candidates.

### The hero page

- Placed straight after the day's first page. The first page keeps its band (heading, day line, map) and takes
  photos from the rest; the remaining photos fill pages after the hero as today (`chunk`).
  *(Call: the day opens on a spread of band and hero whenever the first page is a left page; on a right page the
  hero simply follows.)*
- Content page with the day's `day` number, the style's usual paper, one photo element: frame `'none'`, rotation 0,
  no caption, no tape, its box the largest box with the photo's own aspect ratio that fits the safe box, centred,
  and its crop the whole photo (`{ x: 0, y: 0, w: 1, h: 1 }`). *(Call: "contain", never "cover".)*
- The hero photo is removed from the grid photos of its day, so it appears once.
- Page count: one more page per qualifying day; padding to a multiple of 4 works as today.

### Plumbing

- `autoLayout(book, items, features?)`: without `features` (or an empty map) no heroes are made, so every existing
  caller and test keeps today's output. `Workspace` passes its features map to both auto-layout calls (Build and the
  page-size re-layout).

## Left to the builder

The helper names (e.g. `pickHero`, `heroPage`), where the contain-fit helper lives, and test fixtures for features.

## Calls after the builder check

- **Unknown pixel size means not a candidate.** A photo whose size is unknown (the print check's `dpiOf` gives
  null) cannot be shown to print sharp, so it is never a hero. Cost: a trip of such photos gets no heroes.
- **Rejected photos are not candidates** (`isRejected`: dark, blown, screenshots, tiny), even when picked by hand.
- **The cover's photo is excluded always**, whatever the cover design, so switching to a photo cover later never
  repeats it. (It is the day's first photo, rarely its best.)
- **No page shifting** to force the band-and-hero spread; the hero always follows the day's first page. The hero's
  safe box is the one for the side its page lands on.
- **A day of exactly 4 photos** gets its first page with 3 and the hero; nothing follows. That is fine.
- **Page limits:** the extra pages count like any other; the print-shop page limit and volumes from project 4 handle
  them as today.
- `Workspace` reads the features map at the moment of the layout call (it is a mutable ref). Existing tests that
  pass features into Build are updated to the new output where they change; tests without features stay as they are.

## Calls after the final review (2026-12-18)

- **Page size waits for scores.** The page-size setting is disabled while the folder is still being read (the same
  `busy` that disables Build), so a re-layout never runs on half-loaded scores and the same folder always gives the
  same book.
- **The layouts panel never crops a whole frameless photo by accident.** On a one-photo page, "Full page" and
  "Framed centre" fit a frameless photo whose crop is the whole photo inside their area at its own shape (centred,
  as the hero is placed). "Edge to edge" still fills the page and crops: that is what it is for.
