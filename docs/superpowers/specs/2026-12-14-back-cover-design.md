# Back cover — design

Approved outline: 2026-12-14. Follow-up to the 7-project customisation roadmap.

## Intent

Right now the back cover is blank. Building a book gives the back page paper that matches the cover (kraft, cloth,
charcoal for a photo cover, cream for an illustrated one), but nothing is printed on it. A real book's back has
words, a picture or two, and small marks. The goal is a back cover that finishes the book the way a printed book
does, filled in from the trip, with nothing for the owner to do.

## Goals

- A built book gets a filled back cover automatically.
- Everything on the back is an ordinary page element (text, photo, doodle), so the owner can edit, move or delete it.
- The back follows the cover: text and marks are light on a dark back and dark on a light one, in the style's fonts.
- Books built before this change can get the same back from a button, as one undo step. The button never touches
  elements the owner added.

## Non-goals

- A different back for each personal copy. Every copy shares the book's back.
- A real ISBN or any code that scans. The barcode is decoration.
- Changing the saved format version. It stays `version: 1`, and new fields are optional.
- Changing the front cover or the special pages.

## Anti-goals

- A back that shows "0 km", "0 places" or an empty slot. Unknown facts are left out, never printed as zero or as
  placeholder text.
- Overwriting what the owner made. Filling the back again replaces only the elements it made itself.
- Anything leaving the computer. As everywhere in the app, there are no network calls at run time.

## Approaches

1. **Built from ordinary elements, tagged with roles (chosen).** Each back element carries a role (as copy-name and
   cover-hero do), so a refill can find and replace exactly what it made. Editing, the PDF, restyling and undo all
   work with no new rendering code.
2. **A fixed back template drawn by the renderer and the PDF.** This looks the same every time, but the owner can't
   edit it, and it needs matching new drawing code on screen and in the PDF. Rejected because both must stay in step
   and because the owner can't change it.
3. **A "Back cover" special page in the menu.** This reuses the special-page path, but the back is a fixed page, not
   an inserted one. Owners would have to know to look for it, and it wouldn't fill on build. Rejected.

## Design

### What's on the back (top to bottom, inside the back page's safe box `s`)

Sizes below are for a 150 mm wide safe box and are multiplied by `k = clamp(s.w / 150, 1, 1.5)` (see call 8).

1. **Blurb.** Text with role `'back-blurb'`, in the style's body font, at diary size 14k pt, centred. Its box is
   `0.8·s.w` wide, centred, with its top at `s.y + 0.12·s.h`. The text is made of these sentences, each left out
   when its fact is missing:
   - Days: when `book.dateRange` is set, "`<Days>` day(s), `<formatRange(range)>`." `<Days>` is the calendar day
     count, spelled as a capitalised word for 1–12 ("Three days") and as digits above 12 ("15 days").
   - Crew: with 2 or more crew, "`<Word>` friends, one trip." The word is spelled out for 2–12, digits above 12,
     and capitalised when it starts the sentence. With exactly 1 crew member, "`<name>`'s trip." With 0 crew, left
     out.
   - Closing (always): "Every page is a day we don't want to forget."
2. **Photo strip.** Up to 3 polaroids (photo role `'back-photo'`, the usual tape included) in a row across `s.w`,
   centred, below the blurb. The photos come from `bestMoments(book, items)` with the cover's hero photo
   (`coverHeroId`) left out, taking the first 3. Fewer photos give a shorter centred strip; none gives no strip.
   Each polaroid is at most `max(40, min(60, 0.22·s.w))` mm wide. Tilts work as on content pages (the existing `polaroid()` tilt). No captions.
3. **Facts line.** Text with role `'back-line'`, in the heading font, at 12k pt, centred, a gap above the bottom
   row. The strip is centred vertically between the blurb and the facts line (or the bottom row when there is no
   facts line). It lists
   these `tripStats` counts, in this order, joined with " · ", each only when it is > 0: days ("3 days" / "1 day"),
   photos ("248 photos"), places ("12 places"), kilometres ("86 km"). When none are known, there is no line.
4. **Bottom row** (its bottom edge at `s.y + s.h`):
   - Left: "Until the next trip" (role `'back-line'`, 12k pt), left-aligned, centred on the bars.
   - Right: the barcode, a doodle with doodle role `'back-barcode'`, 30k × 12k mm. It is made of 28 vertical strokes
     whose widths (thin, medium or thick) come from `hash(book.title + i)`, so the same book always gets the same
     bars. Under it, the year (role `'back-line'`, 9k pt, centred under the bars): the year of `dateRange[0]`, or no
     year text when the trip is undated.
   - Centre, small: "Made with Travel Book" (role `'back-line'`, 8k pt), centred on the bars.

### Colour and font

- Back roles take their font from the style: `'back-blurb'` uses the body font, `'back-line'` the heading font.
- Colour: on a back whose cover design is not `'illustrated'` (kraft brown, cloth, charcoal), text and barcode
  strokes are `CREAM`. On an illustrated book's cream back they are the style's ink. This is the same rule
  `roleDefault` already uses for cover text, extended to back roles on the back page.
- `applyStyle` restyles back text like other role text. `setCoverDesign`, which already repaints the back's paper,
  also recolours back-role texts and the barcode strokes when the cream/ink rule changes (to or from Illustrated).

### When it is made

- **On build:** `autoLayout` (diary.ts) builds the back with these elements instead of `elements: []`.
- **On demand:** the Book style panel gets a "Back cover" heading with a button. It reads "Fill the back cover" when
  the back has no back-role elements, and "Refill the back cover" otherwise. It applies `fillBackCover(items)`, one
  undo step that:
  - removes every element on the back page with a back role (text `'back-blurb'` or `'back-line'`, photo
    `'back-photo'`, doodle `'back-barcode'`), plus the tape attached to a removed back photo;
  - adds a freshly built set;
  - keeps every other element on the back where it is.
  With no back page, the button is not shown.

### Model and saving

- `TextRole` gains `'back-blurb' | 'back-line'`. `PhotoRole` gains `'back-photo'`. The doodle element gains an
  optional `role?: 'back-barcode'`.
- `serialize.ts` accepts and validates the new role values. An unknown doodle role is dropped. The format stays
  version 1.

### Small trims

Parts are dropped in this order when they don't fit inside the safe box: first "Made with Travel Book", then the
photo strip (dropped when its row would be under 25 mm tall), then the facts line. The blurb and the bottom row
always stay. Every element stays inside the safe box on every trim preset (as the special pages' tests check).

### Privacy

The back holds only text built from facts already in the book (days, date range, crew count or a crew name, counts).
No coordinates and no file names.

## Calls made after the builder check (mine, for the owner to check)

1. **Cream on every non-illustrated back, as on the front.** Every cloth colour (navy, forest, burgundy, mustard,
   charcoal, taupe) and kraft is mid to dark, and the front cover already puts cream title text on each of them.
   The back follows the same design-based rule literally, not a luminance test.
2. **Facts are recomputed on every fill.** On build, the back is made after the content pages. On refill, places and
   km are counted again from the current pages. Add a small helper that returns the counts as numbers, used by both
   `tripStats` and the back, rather than parsing `tripStats` labels.
3. **`roleDefault` may change signature.** It can take the page kind (or an "on the back" flag) instead of
   `onCover`. Update its callers and tests to match.
4. **Refill replaces edited back elements too.** A blurb the owner re-worded still has its back role, so "Refill
   the back cover" replaces it. That is the point of the button, and it is one undo step. The button's hint says so:
   "Replaces the blurb, photos and marks it made; anything you added stays".
5. **Crew and day edge cases:**
   - With 1 crew member whose name is empty or only spaces, there is no crew sentence.
   - Possessives always add "'s" ("James's trip").
   - The days sentence is left out when the day count is under 1.
6. **No caption text on the back's polaroids.** The caption strip stays blank.
7. **Strip size:** each polaroid's width is `min(max(40, min(60, 0.22·s.w)), (s.w − 2·gap) / 3)` mm, and the row is that polaroid's height.
   The strip is dropped below 25 mm of row height. "Made with Travel Book" is also dropped when it would overlap the
   left text or the barcode horizontally.
8. **Sizes scale with the page so large trims don't look empty.** With `k = clamp(s.w / 150, 1, 1.5)`, the blurb
   (14 pt), every `'back-line'` size (facts 12, "Until the next trip" 12, year 9, "Made with Travel Book" 8 pt) and
   the barcode (30 × 12 mm) are multiplied by `k`. Polaroids may reach `max(40, min(60, 0.22·s.w))` mm (they only grow on large
   trims, never below the original 40 mm), still limited to `(s.w − 2·gap) / 3`.

## Left to the builder

- How the blurb box height is fitted (reuse the existing text-fitting helpers).
- The exact gaps between the parts (keep them even and the page balanced).
- How the tape belonging to a back photo is recognised on refill (for example, the tape `polaroid()` returns
  alongside it, found by position or id convention). It must be reliable and covered by a test.
- Which side helper gives the back page's safe box (use whatever the other fixed pages use).
