# Print-ready check — design

Approved outline: 2026-12-15. This is project 1 of roadmap 2 (`docs/ideas/2026-12-14-next-features.md`).

## Intent

People find print problems only after paying for the book: blurry photos, a title cut off at the edge, faces lost
in the centre fold, pages darker than on screen. The research for roadmap 2 found these to be the most repeated
complaints, and found that book editors catch little of it beforehand (Shutterfly checks resolution only).
Travel Book's Export step today reports missing photos only after the PDF is made.

The check gives the owner, before export, a short list of what may surprise them in print. Each entry has a
one-click way to the page.

## Goals

- At the top of Export, a "Check before printing" section runs by itself and lists issues in page order.
- There are seven checks: blurry photos, cut at the edge, in the centre fold, tiny text, dark photos, empty pages,
  and missing photos and stickers.
- Each issue has "Show me", which opens Edit on that page with the element selected (or just the page, for page
  issues).
- Personal copies' own cover photos are checked too.

## Non-goals

- Fixing anything automatically. Brightening dark photos is roadmap 2, project 7.
- Print-shop page-count limits and the spine cover. Those are roadmap 2, project 4.
- Recognising faces. There is no face detection offline; the fold check is by position.
- An "ignore this" button, or saving dismissed issues. Nothing new is saved and the format stays `version: 1`.

## Anti-goals

- Blocking or nagging. Export is never disabled or delayed by the check, and there are no pop-ups.
- False alarms on things that are meant to be that way: tape and doodles near the edge, blank lined notes pages,
  page background photos (which are meant to fill the page), and a fold on the cover and back (they have none).
- Anything leaving the computer. Everything runs locally on data already loaded.

## Approaches

1. **A pure check function plus one async step, shown on Export (chosen).** The pure part covers geometry,
   resolution, text and empty pages, and is tested like the layout code. The async part (dark photos, missing
   files) reads the already-cached 512 px thumbnails through the asset source. Results show at the top of Export.
2. **Live warnings in the editor** (badges on elements as you edit). Problems are seen sooner, but it is a much
   bigger change, adds clutter while designing, and needs the same checks anyway. It can come later on top of
   approach 1.
3. **Checks inside the PDF export run.** This is the most exact, but the results come only after a long export,
   which is what people complain about today.

## Design

### Where it shows

The Export step gets a section headed "Check before printing" above the export options. It contains:

- **A status line.** One of:
  - "Checking…" while the async part runs;
  - "All clear: nothing should surprise you in print" when there are no issues;
  - "`N` things to look at" otherwise (singular "1 thing to look at").
- **A list, one row per issue, in page order** (cover first, back last; personal-copy covers after the back). Each
  row shows:
  - a severity mark: "Fix before printing" (warning) or "Worth a look" (note), as an icon with visible text for
    screen readers;
  - the page label: "Page `n`", "Cover", "Back cover" or "`<name>`'s cover";
  - the message;
  - a "Show me" button. Copy covers have no button, because Edit does not show them; the message names the friend.
- **A "Check again" button**, which re-runs the check. The check also re-runs whenever the book changes while
  Export is open.

### The checks

Geometry uses each element's rotated bounds (`rotatedBounds`), in mm on the trim. A page's safe box is
`safeBox(book, side)` for inside pages. For the cover and the back, every side uses `book.safe`: they have no fold.
The inner edge is the side facing the fold: the right edge of a left page, and the left edge of a right page. A
1 mm tolerance applies to every edge comparison.

1. **Blurry photos.**
   - Applies to every photo element and every page background photo (`background === 'photo'` with a
     `bgPhotoId`), including the photo cover's.
   - Effective resolution in dpi is the smaller of:
     - `(source width px · crop.w) / (window width mm / 25.4)`;
     - `(source height px · crop.h) / (window height mm / 25.4)`.
   - The window is `pictureWindowBox(el)` for frames, the page trim for backgrounds, and the full box otherwise.
   - Source pixels come from the `MediaItem` (width and height swapped for orientations 5–8).
   - Under 150 dpi is a warning: "`<file name>` will print blurry (`N` dpi)".
   - From 150 to under 200 dpi is a note: "`<file name>` may look soft (`N` dpi)".
   - Photos with no `MediaItem` (pixels unknown) are skipped here; check 7 covers them.
2. **Cut at the edge.** Applies to text, sticker, stamp, piece and photo elements, but not tape or doodles. Any
   rotated bound more than 1 mm past the safe box on an outer side (top, bottom, outer edge, and for cover and back
   all four sides) is a warning: "`<what>` runs into the edge and may be trimmed".
   - `<what>` is the element's text clipped to 30 characters in quotes, or "A photo", "A sticker", "A stamp" or
     "A `<piece kind>`".
3. **In the centre fold.** The same elements on inside pages only, past the safe box on the inner side by more than
   1 mm:
   - text is a warning: "`<what>` runs into the centre fold";
   - a photo is a warning: "Part of a photo sits in the centre fold; faces or text there will disappear";
   - anything else is a note.
4. **Tiny text.** Applies to text elements and non-empty polaroid captions (caption size from `captionLook`,
   converted to pt):
   - under 6 pt is a warning: "Text is too small to read in print (`N` pt)";
   - from 6 to under 8 pt is a note: "Text is very small (`N` pt)".
   - Pieces' own fields are not checked.
5. **Dark photos** (async).
   - Applies to the same photos as check 1, once per photo id per page.
   - Measures the mean luma (Rec. 709 weights on sRGB values, 0–1) of the cached thumbnail (`assets.photoUrl`),
     drawn into a canvas of at most 64 px on the long side.
   - Under 0.22 is a warning: "`<file name>` may print very dark".
   - From 0.22 to under 0.30 is a note: "`<file name>` may print darker than on screen".
   - Filters are ignored, so the measure uses the unfiltered thumbnail.
6. **Empty pages.** A `content` page with no elements and no background photo is a note: "This page is empty".
   `notes` pages are never flagged.
7. **Missing photos and stickers** (async).
   - A photo element or background whose thumbnail does not load (`state: 'missing'`) is a warning: "`<file name>`
     is missing and will print as a grey box".
   - A user sticker whose image does not load is a warning: "A sticker image is missing and will be left out".
   - The existing after-export missing lists stay as they are.

The order within a page follows the elements' order, then the checks' order above. One element can have several
issues (for example blurry and in the fold).

### Personal copies

When the crew is non-empty and the Export screen's "per person" option is on, `coverForCopy(book, member)` builds
each member's cover. Checks 1, 2 and 5 run on it and are listed as "`<name>`'s cover". A member without their own
cover photo adds nothing new, because it shares the book's cover.

### "Show me"

- It switches the workspace to Edit, at the spread holding that page, with the element selected (or no selection,
  for page-level issues).
- The editor gains an optional `initialSelection: { pageId, elId }`. The workspace already keeps the spread, so it
  sets it to the page's spread.

### Code shape

- Pure: `src/core/printCheck.ts` exports:
  - `type Severity = 'warn' | 'note'`;
  - `interface PrintIssue { severity: Severity; pageId: string | null; elId: string | null; label: string; message: string; key: string }`;
  - `printCheck(book: Book, items: MediaItem[], opts: { copies: boolean }): PrintIssue[]`, which covers checks 1,
    2, 3, 4 and 6 plus copy covers.
- Async: `src/ui/printCheckAsync.ts` (or a hook) adds checks 5 and 7 using the asset source. It reuses one canvas
  and runs photos one at a time, so a 1,400-photo book stays responsive.
- `key` is stable (check, page id, element id), so React rows keep identity across re-runs.

## Calls made after the builder check

1. **Pending thumbnails are waited on, not reported.** `assets.photoUrl` already awaits a thumbnail that is still
   being made. Only a `null` after that counts as missing, which is the same rule the editor uses for its "Photo
   missing" box, so the check and the editor always agree. On a big book the status reads "Checking… (`n` of
   `m`)", and export is never held up by it.
2. **Page backgrounds, the photo cover included, are one case.** A photo cover is the cover page with
   `background: 'photo'` and a `bgPhotoId`. `coverForCopy` swaps that id on a photo cover, and the hero polaroid
   otherwise. Background photos get the blurry, dark and missing checks, and never the edge or fold checks.
3. **There are no separate "inside cover" pages.** The cover and back are ordinary pages: they get every check,
   except that their safe box uses `book.safe` on all four sides and they have no fold check.
4. **A user sticker is missing when `assets.userStickerUrl` returns `null`.** The check goes through the same asset
   source the editor uses, which caches per id, so re-runs create no new object URLs. Built-in Twemoji stickers are
   bundled and never checked.
5. **Page labels match the editor.** "Page `n`" uses `n = index in book.pages + 1`, the same number as the editor's
   "Page `n` paper" heading. The cover is labelled "Cover" and the last page, when its kind is `back`, is "Back
   cover". Notes pages are numbered like any other page.
6. **Copies follow Export's "per person" option.** It is local state in `ExportScreen`, which passes it to the
   check as `copies`. Checks 1, 2 and 5 run on every member's cover from `coverForCopy`. An issue identical to one
   on the book's own cover (same check and same element id) is dropped, so only what differs is listed, such as
   a friend's own photo or their name text.
7. **Export can change the book** (copy name on cover, print margins). The check re-runs after any book change
   while Export is open, debounced at about 300 ms. An earlier async run is cancelled when a new one starts.

## Left to the builder

- The visual design of the rows: use the existing kit, tokens and dark-mode colours, the warning colour for
  "Fix before printing", and a muted colour for "Worth a look".
- How the async part is cancelled when the book changes or the screen closes.
- Debouncing the re-run while the book changes.
