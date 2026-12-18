# Chapter openers — design

Roadmap 2, project 9 (idea #15 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-18.
The owner said "you make the calls"; every *(Call)* below is mine.

## Why

A long trip reads as one stream of days. Books from the big services break it into chapters at each stay, with an
opening page that says where you are and when. The day pages already name each day's place (project 6) and give the
best photo a page (project 8), so a per-day opener would only repeat them; a chapter per stay adds the missing level.

## Goals

- In auto-layout, each run of 2 or more consecutive days spent in the same place gets one opener page right before
  the run's first day page: the place name large, the dates, and a map of the trip with the chapter's part in colour.

## Non-goals

- Openers for one-day stops or per day; openers made by hand from the pages panel; a setting to turn them off.
- Changing books already laid out (only a fresh auto-layout: Build, or a page-size change).
- Grouping places into regions or countries (the place list has one name per photo, no regions).

## Anti-goals

- An opener that repeats the cover (a whole trip in one place gets none).
- An opener with a wrong place or dates.
- A map that is empty or misleading (no usable route → no map).

## Design

### Chapters

- A day's place is the most common place of its picked photos (`mostCommonPlace`, as the day heading uses).
- A chapter is a maximal run of book days on consecutive calendar dates (each day's `g.date` is the day after the
  previous one's) whose places are equal and non-null. *(Call: book days are numbered only over dates with picks, so
  a calendar gap — a date with no picked photos — breaks a run.)*
- A chapter needs 2 or more days. Days with no place never join one.
- If one chapter covers every day of the book, no openers are made.

### The opener page

- A `content` page with `day` set to the chapter's first day, so volume cuts keep it with its chapter, and the style's
  usual paper. *(Call: it carries no photos, so `dayPlace` and pieces that read the page's day are unaffected.)*
- In the safe box, vertically centred as a group:
  - the place name, in the style's heading font, large (up to 36 pt, shrunk with `fitWidth` to fit one line), centred,
    via `placeFor` like day headings, new text role `chapter-title`;
  - the dates under it, 12 pt, centred, new text role `chapter-dates`: `3–5 Nov · 3 days`; across months
    `30 Oct – 2 Nov · 4 days`; across years `30 Dec 2026 – 2 Jan 2027 · 4 days`; dates from the chapter's first and
    last days' own `g.date` (never the book's date range plus day numbers), the count being the number of days;
  - the map: a square box, as wide as the safe box's narrower side less 20 mm, below the dates — the whole route faint
    and each chapter day's leg in that day's colour (as `dayMap` does for one day), with a dot at the chapter's first
    point; new doodle role `chapter-map`. No map when `routeUsable` is false or no chapter day has points; the text
    then stays centred alone.
- Placed before the chapter's first day page, so the pages after it shift by one; sides are worked out as pages are
  made, as today.

### Saving

- The three roles are added to the role lists in `model.ts`/`serialize.ts`. Saved format stays `version: 1`
  (roles are optional; older books load unchanged).
- Restyling treats `chapter-title` like a day heading (heading font) and `chapter-dates` like the day line, in
  `styles.ts` (`roleDefault`, `usesBodyFont`), where role-based restyling lives. *(Call.)*

### Plumbing

- Chapters are found inside `autoLayout`, which already has the days, their places and the route. No new arguments.

## Left to the builder

Helper names and file (e.g. `chapters.ts` with `findChapters`, `chapterOpener`, `chapterDates`), whether `dayMap` is
generalised to several days or a sibling is added, and exact vertical spacing.

## Calls after the builder check

- **Calendar gaps break chapters, and dates are real dates** (see Chapters and the dates line above).
- **The opener is pushed before the day's hero is chosen**, so the hero's side (`pageSide(pages.length + 1)`) stays
  the side its page lands on. A test covers a chapter whose first day has a hero.
- **A panorama never spreads onto an opener.** `panoramaFacing` (src/core/layout/panorama.ts) does not offer a page
  holding a `chapter-title` element as the free facing page.
- **Pieces added on an opener** take the chapter's first day (date, place, distance), like any page of that day.
- **"Covers every day"** means every day of the book: if some days have no place, a single chapter does not cover
  them all, and its opener is made.

## Calls after the final review (2026-12-18)

- **A panorama never starts on an opener either:** `panoramaFacing` returns null when the page itself holds a
  `chapter-title` element, as well as when the facing page does (one shared check).
- **No tiny maps:** the opener draws its map only when the map's side is at least 20 mm (the day map's size);
  otherwise it shows the name and dates alone.
- The opener's map is built once, at its final box.
- The title keeps today's sizing rule (as day headings: up to 36 pt, shrunk to one line, no floor). *(Call: a very
  long place name is rare, and the print check already warns on tiny text.)*
