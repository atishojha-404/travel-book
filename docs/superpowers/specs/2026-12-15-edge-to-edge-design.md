# Edge to edge: a photo that runs off the page

Roadmap 2, project 2 (idea #11 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-15.

## Why

Every photo book service offers a full page photo with no white border: the photo is printed past the page edge and
the printer trims through it. The app's "Full page" layout stops at the safe margin (about 10 mm in), so a one-photo
page always has a white frame. People want the big photo of the trip to fill the page.

## Goals

- A one-photo content page offers a third layout, **"Edge to edge"**, after "Full page" and "Framed centre".
- Applying it places the photo past the trim, into the bleed, on every side except where a day heading or title is.
- The print check accepts a photo that runs into the bleed on purpose and does not warn that it "runs into the edge".
- The editor shows what will be trimmed: page content is cut off at the trim line.

## Non-goals

- A photo across both pages of a spread (project 3).
- Edge-to-edge for pages with two or more photos.
- Edge-to-edge on the cover, the back cover or special pages (layouts only apply to content pages today).
- Auto layout choosing Edge to edge (project 8, hero pages, may use it later).
- Remembering which layout a page has. Layouts are not stored today and stay that way.

## Anti-goals

- A heading printed over a busy photo where it can't be read.
- A thin white line at the page edge in print.
- Old books printing differently. Nothing changes for a page until someone applies the new layout.

## Approaches considered

1. **Photo covers the whole page, heading drawn on top with a light band behind it.** Fills every edge, but needs a
   band style for every book style and still hides part of the photo.
2. **Photo runs off the edges the heading doesn't use (chosen).** With a heading, the photo starts 2 mm below it and
   runs off the left, right and bottom. With no heading it covers the page. The heading stays on plain paper, readable
   in every style, with no new drawing code.
3. **Photo runs off the outer edges only, stopping at the gutter safe line.** Avoids the fold, but leaves a white
   strip on the inside edge, which is not what services mean by a full page photo.

## Design

### The layout

- New `LayoutId` `'edge'`, label `'Edge to edge'`. `layoutsFor(1)` returns `['full', 'centre', 'edge', 'scatter']`.
  It is straight (rotation 0); add it to `STRAIGHT`.
- Its one cell is the **edge area**: the bleed box (`bleedBox(book)`: x = -bleed, y = -bleed, w = trim.w + 2 bleed,
  h = trim.h + 2 bleed), with its top moved down to 2 mm below the heading when the page has one. "Has a heading" uses
  the same rule as `layoutArea` (the lowest-bottomed `day-heading` or `title` text whose top is in the top quarter of
  the safe box). So the photo's top is `heading bottom + 2`, its other three sides are on the bleed line.
- The photo is placed exactly on the cell: no 2 mm inset, no polaroid fit.
- Applying Edge to edge also:
  - sets the photo's `frame` to `'none'` (a frame makes no sense when the edges are trimmed off). The caption text is
    kept in the data but not shown, as for any non-polaroid photo; going back to a polaroid later shows it again;
  - removes the photo's own tape, as today for any non-polaroid frame;
  - moves the photo to the start of the page's element list, so every other element (heading, text, stickers,
    doodles, role photos) is drawn on top of it rather than hidden under it.
- Crop and filter are kept, as for every layout.
- Applying another layout afterwards works as today. The frame stays `'none'`; the user picks a frame again if they
  want one. The element order is not restored.
- The Layout panel's preview for Edge to edge shows the cell running off the preview page (the SVG clips it at the
  page), so it reads as "to the edge".

### Print check

Today a photo whose rotated bounds pass the safe box gets "runs into the edge" (warn), and on an inside page one
that passes the gutter safe line gets "sits in the centre fold" (warn).

New rule, for photos only (`el.type === 'photo'`, unrotated): a side of the photo that **reaches the bleed line**
(within 0.5 mm of it, or beyond) is a deliberate bleed on that side.

- A deliberate bleed on an outer, top or bottom side does not count toward the edge warning. A side that passes the
  safe line but stops short of the bleed line still warns, as today.
- A deliberate bleed on the gutter side of an inside page gives a **note** instead of the fold warning:
  `'This photo runs into the centre fold; a little of it will be hidden in the binding'`.
- If the book's bleed is 0 and a photo has a deliberate bleed on any side, add a **note**, check `'edge'`:
  `'This book has no bleed, so a photo to the page edge may show a thin white line when trimmed'`.
  (With bleed 0 the bleed line is the trim line, so the 0.5 mm rule still finds the photo.)
- Blurry uses the photo's own window box as today, which is now the larger edge box: correct, no change.

Copy covers and the cover/back pages are unaffected (no layouts there), but the rule is generic and applies to any
photo that reaches the bleed line.

### Editor and previews: cut off at the trim

Today `PageView` does not clip elements, so anything past the trim is drawn over the gap and the facing page. After
this change, element **content** is clipped to the trim box in `PageView` (the editor, the page strip and every other
preview that uses it). The bleed guide still shows where the print is cut.

In the editor the selection outline and resize handles of the selected element must **not** be clipped: an
edge-to-edge photo has to stay selectable, movable and resizable, and its handles sit outside the page. How to
split content from handles is left to the builder (for example a clip on the content inside `ElementBox`, or a
clipped content layer plus an unclipped handle layer).

Existing elements that already poke past the trim (old Scattered pages, hand-placed elements) will now show cut off
at the trim, which is how they print.

### PDF

No change expected: the PDF page is the bleed box and a frameless photo is drawn into its box, so a photo on the
bleed line prints to the bleed. The builder confirms this with a test (the photo's drawn rectangle reaches the PDF
page edge).

## Tests

- Layout: `layoutsFor(1)` includes `'edge'` third; the cell equals the bleed box with no heading, and starts 2 mm below
  the heading with one; works on left and right pages and for each preset size; frame becomes `'none'`, tape goes,
  the photo moves first in the element list, crop/filter/caption data kept; nothing else on the page moves.
- Print check: an edge-to-edge photo gives no edge warning; on an inside page it gives the fold note, not the fold
  warning; a photo that passes the safe line but not the bleed line still warns; bleed 0 gives the no-bleed note.
- Editor: content past the trim is not visible past the page; the selected edge photo's handles are visible and work.
- PDF: an edge-to-edge photo's image reaches the PDF page edges.
- E2E: apply Edge to edge from the Layout panel, see the photo fill the page to the trim, and see no edge warning on
  Export.

## Calls made after the builder check

1. **Clipping is visual only.** Only an element's drawn content is clipped at the trim. The element's own box
   (the part that takes clicks and drags) is not, so an element partly or wholly past the trim stays clickable across
   its whole box, as today. This keeps old Scattered photos and hand-placed elements reachable.
2. **The selection outline and every handle (resize and rotate) are never clipped**, for any element, not only for
   edge-to-edge photos.
3. **Only the heading is avoided.** The heading rule is `layoutArea`'s (`day-heading` or `title` in the top quarter of
   the safe box). Other text on the page is drawn on top of the photo, as the user placed it.
4. **No floor on the photo's top.** It is `heading bottom + 2` mm. A tall heading gives a shorter photo; that is fine.
5. **No re-fit when the bleed or page size changes later.** Layouts are not stored. The print check warns again, and
   applying Edge to edge again fixes it.
6. **The Layout panel preview** draws the edge cell (with its heading gap) clipped at the preview page, like the
   other previews. It does not draw the heading.
7. **"Unrotated" means `rotation === 0`.** A tilted photo gets no deliberate-bleed exemption.
8. **The deliberate-bleed rule applies to every photo**, role photos and cover and back pages included. The cover
   and back have no fold, so only the edge part applies there.
9. Existing tests that pin elements drawing past the trim are updated as part of this work.

## Left to the builder

- How the clip is split from the handles in the editor.
- Where the deliberate-bleed test lives in `printCheck.ts`.
- Naming of internal helpers.
