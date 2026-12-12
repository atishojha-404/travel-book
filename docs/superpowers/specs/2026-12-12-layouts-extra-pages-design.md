# Layouts and extra pages — design

Status: outline approved 2026-12-12; builder check done; this document is awaiting approval.
Project 4 of 7 in the customisation roadmap.

## Why

When the book is built, every day gets pages of up to three photos in fixed arrangements. After that, the only way
to change a page's shape is to drag photos by hand, and the only way to add a page is **Add page**, which gives a
blank page.

This project gives people two things:
- a fast way to reshape a page they don't like;
- a few ready-made pages that make a travel book feel finished: the numbers of the trip, what they packed, the
  highlights, and a bit of fun about the crew.

The owner handed the design calls to Claude. Calls made here are marked as such.

## Goals

1. **Layout picker.** When a page is selected and no element is, the side panel shows **Layout**, with small previews.
   Picking one moves that page's photos into the new arrangement. Everything a photo carries is kept: its picture,
   crop focus, frame, filter and caption. Picking a layout is one undo step.
2. **Special pages.** A **Special page** menu next to **Add page** inserts one of four pages after the pages being
   viewed:
   - **Trip stats**
   - **Packing list**
   - **Best moments**
   - **Crew awards**
3. Special pages are built only from elements the book already has: text, photo, sticker, tape, stamp and piece.
   So they are fully editable, look the same in the PDF, and follow a later style change like the rest of the book.

## Non-goals

- The book's automatic build does not use chosen layouts. Rebuilding the book, after changing the photo picks,
  rebuilds pages as it does today.
- Stats do not update live. A Trip stats page is a snapshot taken when it is added; to refresh it, the person adds
  it again.
- There are no new page kinds, no new element types, no PDF drawing changes and no saved-format changes.
- There are no custom layouts. People get the presets and can drag things by hand as now.

## Anti-goals

- A layout change must never lose anything a person added. Text, stickers, pieces, stamps and hand-added tape stay
  where they are; only photos and their own tape move.
- A photo must never end up cropped somewhere the person didn't choose: the focus of their crop stays the focus.
- Old books and saved files must open and print exactly as before.

## Approaches considered

1. **Special pages as new page kinds with their own drawing (rejected).** For example, a stats page that recounts
   live. This needs drawing code on screen and in the PDF, a saved-format change, and its contents could not be
   edited like everything else.
2. **Special pages generated from ordinary elements at insert time (chosen).** It costs nothing in the renderers,
   the format or the PDF, and every word and photo is editable. The cost is that stats are a snapshot.
3. **Layouts stored on the page and respected by the automatic build (rejected for now).** It would survive a
   rebuild, but a rebuild already discards hand edits today, so this would be one special case among many. That
   belongs with a future "keep my edits on rebuild" project.
4. **Layouts as a one-time rearrangement (chosen).** It is the same kind of edit a person could make by hand, just
   faster. It uses pure ops and is undoable.

## Layout picker

### Where it shows

The **Layout** panel appears in the side panel for a selected **content** page (not cover, crew, dedication, notes
or back) that has at least one *layout photo*.

A *layout photo* is a photo element with no `role`. Cover heroes and crew faces are never moved.

The panel sits above the page paper controls. It is a radio group of preview swatches, using the same SwatchGroup
as paper and frames. Each preview is a small SVG drawn from the same cell boxes the layout will use, on a page of
the book's trim proportion.

### Which layouts are offered

The layouts on offer depend on the number of layout photos, n. They use the existing day-page cells as the base.

| n | Layouts (label) |
|---|---|
| 1 | Full page; Framed centre |
| 2 | Side by side; Stacked; Overlapping |
| 3 | One big, two small (today's default); Three in a row |
| 4 | Grid of four; One big, three small |
| 5–6 | Grid of six (2 × 3) |
| any | Scattered |

Layouts for other counts are not shown. The previews make clear what each one does.

### The area

The area the layout fills is the page's safe box for its side.
- If the page has a day heading (a text element with role `day-heading`), the area starts 2 mm below the heading's
  box, as it does in `autoLayout`.
- The heading never moves.

### Placing a photo in its cell

Photos are assigned to cells in their current reading order: top to bottom, then left to right, by the centre of
each photo's box.

How a photo fits its cell depends on its frame:
- **Polaroid:**
  - placed as `polaroid()` places it today: the 1.2 aspect, tilted with `tiltFor(photo.id)`;
  - its tape is re-made at its top edge, as in `autoLayout`;
  - layouts marked *straight* (Full page, Grid of four, Grid of six) use rotation 0.
- **Every other frame:** the photo fills its cell, inset by 2 mm on each side, rotation 0.

The crop follows the new box's shape:
- The crop's centre stays fixed. The crop grows or shrinks to the new aspect ratio, within 0..1.
- The result is the largest crop of that aspect inside the picture that keeps the centre where possible, then
  slides it in bounds.
- A polaroid keeps its square crop rule.

**Overlapping** (n = 2):
- The two photos sit at 60% of the area's width.
- One is up and to the left, the other down and to the right, tilted -4° and +5°.
- The second one is drawn on top.

**Scattered** (any n):
- Photos are tilted polaroid-style (±3–8°, from `tiltFor`).
- Their centres lie on a jittered grid with ceil(√n) columns, jittered by up to 12% of a cell, stable per photo id.
- Size: the cell size × 1.15, so neighbours overlap a little.
- Photos with a non-polaroid frame keep their frame but take the same tilt.

### Tape

A tape element *belongs* to a photo when its centre is within 6 mm of that photo's top-centre (rotated). Belonging
tape is removed and re-made with the photo when the new placement is a polaroid; otherwise it is removed. All other
tape stays.

### Elements that stay

Every non-photo element, every photo with a role, and every tape that doesn't belong to a photo stays exactly where
it is.

Elements are drawn in array order: the layout keeps the page's element order, and replaces each photo, and its tape,
in place.

### Undo

Picking a layout is one `apply()` of a pure op: `applyLayout(pageId, layoutId)` in `src/core/layout/pageLayouts.ts`.
Picking the layout the page already has still rearranges it, which is harmless.

## Special pages

The **Special page** menu uses the same menu-button pattern as Add piece. Its items are:
- Trip stats
- Packing list
- Best moments
- Crew awards

A menu item is disabled, with the reason shown as its description, when its page would be empty:
- Best moments when no photo is picked: "Pick some photos first".
- Crew awards when the trip has no crew: "Add your crew first".

Each choice:
- inserts one new `content` page, or several for Crew awards (see below), at the same place **Add page** would;
- gives it the same paper as **Add page**;
- re-pads the book to a multiple of 4 as **Add page** does;
- is one undo step, and scrolls the view to the new page.

Page builders live in `src/core/layout/specialPages.ts`. They are pure: `(book, items) => Page[]`.

All generated text uses the style's fonts and ink through the same `text()` helper and roles the existing pages use,
so `applyStyle` restyles it:
- page titles take role `title`;
- body lines take the role that restyles to the body font. The builder adds a role if none fits; see "What is left
  to the builder".

### Trip stats

The title is "Our trip in numbers". Below it is a 2 × 3 grid of stat cards. Each card is a big number in the heading
font and a small label in the body font:

| Stat | Source | Shown when |
|---|---|---|
| Days | the number of calendar days in `dateRange` | dateRange set |
| Photos | `picks.length` | always |
| Places | distinct non-empty `place` fields over every Day details, Ticket and Postcard piece in the book (trimmed, case-insensitive) | > 0 |
| Kilometres | the sum of numbers in Day details `distance` fields that read like a number followed by "km" (e.g. "8.5 km", "12km"), rounded to whole km | > 0 |
| Crew | `crew.length` | > 0 |
| Dates | `formatRange(dateRange)` as the label, with the year range as the number | dateRange set |

Cards that are not shown leave no gap: the grid fills in order and is centred. A small stamp sits in a corner: "THE
END?" in the style's stamp colour (my call: a wink, since the page usually goes near the back).

### Packing list

The title is "What we packed". Below it is one text element in the body font with these lines, each starting with
"– ":
- Passport and tickets
- Phone and charger
- Camera
- Comfortable shoes
- Rain jacket
- Sunscreen
- Snacks for the road
- Something to read

A small sticker sits beside the title: the bundled backpack `tw:1f392`. No new download is needed.

**Call:** the dash rather than a checkbox character, because every style's font is sure to have it, and screen and
PDF must draw the same glyph.

### Best moments

The title is "Best moments". It has up to four layout photos, placed by the **Grid of four** layout (or the layout
for 1–3 photos when there are fewer). They have polaroid frames, and their captions read "Day N · <short date>"
like the day pages.

Photos are chosen from the picks:
- Group the picks by day, as `autoLayout` does.
- If there are 4 or more days, take the first photo of 4 days spread evenly: day indices round(i × (D − 1) / 3)
  for i = 0..3.
- With fewer days, take photos spread evenly across all picks in time order.

People swap a photo the usual way (the photo picker in the side panel).

### Crew awards

The title is "Crew awards".

**Members per page:**
- Up to 9 members per page, in a 3 × 3 grid, each cell built like the crew page's: face photo (if set), then name,
  then award.
- More than 9 members: more Crew awards pages follow, each with the title.
- Members are in crew order. `MAX_CREW` (16) still caps the crew list as on the crew page.

**Each member's award:**
- The award is a text line in the body font. It is taken in order from this list, wrapping round:
  1. Chief navigator
  2. Snack keeper
  3. Early riser
  4. Photographer in chief
  5. Best travel playlist
  6. Always lost, always happy
  7. Bargain hunter
  8. Last one to bed
  9. Map reader
  10. Keeper of the plan
- The award is plain editable text.
- Faces use role `crew-face` like the crew page, so layouts never move them.

## Editor changes

- **Layout panel:** a new component `src/ui/Editor/PageLayout.tsx`, shown by the Inspector above the paper controls.
- **Special page menu:** a menu button next to **Add page** in `Editor.tsx`, with the same keyboard behaviour as Add
  piece: arrows, Home/End, Enter/Space and Escape. Disabled items keep focus order but cannot be chosen.
- **Accessibility:** visible labels are contained in accessible names (WCAG 2.5.3). The layout previews are
  `aria-hidden`, and the swatch label carries the name.

## Testing

- **Unit tests for `applyLayout`, for every layout and count:**
  - cells inside the area;
  - the heading kept;
  - the order of non-photo elements unchanged;
  - roles untouched;
  - belonging tape re-made, other tape kept;
  - crops keep their centre and fit within 0..1;
  - one undo step;
  - a page with no layout photos offers no layouts.
- **Unit tests for each special page builder:**
  - the stats sources and hiding rules, including the km parsing ("8.5 km", "12km", "about 3 km" counted; "far"
    not);
  - the Best moments choice of days;
  - Crew awards paging at 9 and 10 members, and the award list wrapping;
  - every element inside the safe box;
  - restyle follows (applyStyle on a book with each special page).
- **The old-book checks** stay as they are: the legacy fixture, the Diary snapshot and the PDF hash test.
- **One e2e test:**
  1. Pick "Grid of four" on a page.
  2. Add Trip stats and Crew awards.
  3. Export.
  4. The trace contains "Our trip in numbers" and an award line.
- **Screenshots in all four styles,** light and dark: each layout, each special page, the Layout panel and the
  Special page menu.

## What is left to the builder

- Exact geometry within the rules above: card sizes, title sizes, the gaps, and where the stamp and sticker sit.
  Tune by eye in all four styles.
- Which `TextRole`, if any, to add for generated body text so `applyStyle` moves its font. Extending `TextRole` is
  allowed; the serializer must accept it, and old books don't contain it.
- The preview drawing style in the Layout panel.

## Details settled after the builder check

These are my calls. Where they differ from the text above, they override it.

1. **Crops are not changed.**
   - A layout change keeps each photo's `crop` exactly as it is.
   - The renderer already fits the crop to the photo's window around the crop's centre (`coverFit` in PhotoEl.tsx,
     and the same in the PDF). So the person's focus and zoom are kept, and no picture sizes are needed.
   - `applyLayout(pageId, layoutId)` needs no media items.
   - The "crop follows the new box's shape" paragraph above is withdrawn. Polaroids keep their crop too.
2. **The area starts below the page's heading.** The heading is the lowest-bottomed text element with role
   `day-heading` or `title` whose top lies in the top quarter of the safe box. The area starts 2 mm below it. Best
   moments, Trip stats and the other special pages put their titles there, so a later layout change never covers
   them.
3. **Layouts are buttons, not a radio group.**
   - The Layout panel is a group (`role="group"`, labelled "Layout") of ordinary buttons. Each button shows a preview
     and its visible label, and Tab moves between them.
   - A click, Enter or Space applies the layout as one undo step.
   - Nothing shows as current, because layouts are not stored.
   - This avoids arrow keys applying each layout in turn, which is what a radio group would do.
4. **Tape is only re-made if it was there.**
   - A photo whose belonging tape the person deleted gets none.
   - Frames don't change in a layout, so a photo is placed as a polaroid only if it already is one.
   - New tape takes the old tape's place in the element order.
5. **Element order never changes.**
   - "On top" means later in the element array.
   - For Overlapping, the photo later in the array gets the lower-right cell, so it is drawn on top.
   - More generally, cells are assigned in reading order to photos sorted by reading order. Only Overlapping uses
     array order, since there it decides what is on top.
6. **Scattered uses its own tilt.** A new `scatterTilt(id)` gives ±3–8°, stable per photo id. `tiltFor` is
   unchanged, so existing pages, the Diary snapshot and the PDF hash test don't move.
7. **Example text is not counted as a place.** Trip stats ignores a piece's `place` when it equals the example value
   `newPiece` would give that kind in this book: "Kathmandu" for a Ticket, the book's title for a Postcard.
8. **Undated photos are a last resort in Best moments.**
   - Dated picks are used first, by the day rule.
   - Undated picks fill in only when there are fewer than four dated ones, and their caption is empty.
   - The menu item is disabled only when there are no picks at all.
9. **A body-text role is added.**
   - Generated body lines use a new `TextRole` `'body'`, added to the serializer's list. Old books never contain it.
   - `roleDefault` and `sizeFactor` in styles.ts get entries for it, so `restyleText` moves body text to the new
     style's body font like the other roles.
   - Stat numbers use `title`. Stat labels, the packing lines and the awards use `body`. Crew names on the awards
     page use `crew-name`.
