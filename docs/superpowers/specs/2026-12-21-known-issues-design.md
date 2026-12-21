# Known-issues cleanup — design

After roadmap 2. Outline approved 2026-12-21. A short design: seven small fixes found while building roadmap 2 or
reported by the owner.

## Why

Each issue is small, but together they are what someone meets first: a trip folder on an external drive that won't
open, a blank page that vanishes, a title cut short in French or German, faint lines across a QR code.

## Fixes

1. **A folder the browser refuses.** Chrome and Brave refuse some locations (an external drive mounted under
   `/run/media/…`) with "can't open this folder because it contains system files". The same folder opens through the
   plain read-only picker (`<input webkitdirectory>`). On the start card, when the browser has folder write access,
   show under **Open trip folder** a link-style button
   `Can't choose your folder? Open it read-only` that opens the folder through the plain picker. The book then behaves
   exactly as in a read-only browser today (Save downloads `travelbook.json`; a `travelbook.json` in the folder is
   still offered as **Continue where you left off**).
2. **"Arriving in …" for every new place.** Today the prompt comes only from chapters, so a trip with one place gets
   none. Offer `Arriving in {place}` on each day whose place is known and differs from the previous dated day's place,
   including the first day. Same position in the list as today.
3. **Only the app's own filler pages are removed.** A blank page the app adds before a panorama pair is marked
   `filler: true`. When pages are inserted or deleted, only a filler page (still empty) is dropped before a pair; a
   blank page the person added stays until they delete it. Older books have unmarked fillers, which are now kept.
4. **The "Start from a look" line on the Pick screen** sits on its own line directly above **Build book**, as the
   reuse-look spec said, checked by a screenshot at 1600 and 1024 px wide.
5. **Special-page titles fit in every language.** A test exports the five special pages in every language on a 6 × 6
   inch book and checks each title is laid out on one line and not shortened with "…". If one fails, the title's size
   is lowered until it fits (measured with the same text layout the PDF uses).
6. **No hairline seams in QR codes.** The dark modules are drawn as one filled path instead of one rectangle per run,
   so PDF viewers do not show hairlines between rows. The code still scans (the existing decode test).
7. **Nepali wording second read.** A second reader checks every Nepali word list for wrong or unnatural wording, as the
   other languages had; changes go into `src/core/lang/words.ts` and the spec's Nepali section together.

## Non-goals

The later items in the outline (place naming at Golden Gate, plane-window altitude, loop-from-base maps, versions cap
across trips), a native speaker's read, and a real print of Vintage map paper.

## Constraints

- English books build and print exactly as before, apart from the new "Arriving in" prompt on the menu.
- No new dependency. Commits: short imperative subject and a why body, no co-author line.

## Approaches

One small change per fix, each with its own test; no shared redesign. For fix 3 the alternative (guessing which blank
pages are fillers) was rejected: only a mark tells the app's pages from the person's.
