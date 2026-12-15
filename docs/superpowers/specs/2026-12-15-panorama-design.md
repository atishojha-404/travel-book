# Two-page panorama: one photo across a spread

Roadmap 2, project 3 (idea #12 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-15.

## Why

Wide trip photos (a lake, a skyline, a mountain range) are the ones people most want big, and photo book services
all offer a photo across both pages of a spread. Today the app can only put a photo on one page, so a wide photo is
either small or cropped hard.

## Goals

- A one-photo content page whose facing page has no photos offers a layout **"Across both pages"**.
- The photo then runs across the spread, over the fold, and off every outer edge into the bleed.
- The two pages stay one picture: moving the picture, changing its filter or photo, or removing it acts on both pages.
- Adding or deleting pages anywhere never pulls the two halves onto different spreads.
- The print check gives one clear note about the fold instead of fold warnings.

## Non-goals

- Finding faces or detail automatically. There is no offline model to do it reliably; the user slides the picture
  with "Adjust crop", helped by a fold line in the editor.
- A binding setting (lay-flat versus ordinary). The photo always runs straight across, as services print it.
- Panoramas on the cover, the back cover, page 1 or special pages.
- Panoramas made from two photos, or spanning more than two pages.
- Auto layout making panoramas.

## Anti-goals

- Halves that drift apart: different crops, filters or photos on the two pages.
- A panorama split across spreads after pages are added or removed.
- A heading printed over the photo.
- Old books changing. Nothing changes until someone makes a panorama.

## Approaches considered

1. **Two linked halves, each the whole spread-wide photo shifted (chosen).** Each page of the spread holds a copy of
   the photo element. Both copies have the spread's full width and the same crop. The right page's copy is shifted
   left by one page width, so each page shows its own half. Each page is already cut off at its trim (project 2), so
   the halves meet exactly at the fold, in the editor and in the PDF, with no new drawing code. A shared link id ties
   the two copies together.
2. **The panorama stored on the spread.** Clean in principle, but books are stored page by page; spreads exist only as
   pairs of page indexes. It would change the saved format and every renderer.
3. **Two independent photos, each with half the crop.** No model change, but every edit has to keep two crops in
   step by hand, and the halves drift apart.

## Design

### Model

- The photo element gains an optional field `panorama?: { id: string; half: 'left' | 'right' }`.
  `id` is shared by the two halves (new uid per panorama); `half` says which page of the spread it belongs on.
  The saved format stays `version: 1` (an optional field).
- A valid panorama is: a `'left'` half on a left page at index `i` and the `'right'` half with the same `id` on page
  `i + 1`, both content pages.

### Geometry

With `W = trim.w`, `b = bleed`:

- Spread box in left-page coordinates: `x = -b`, `w = 2W + 2b`.
- Left half box: `{ x: -b, y: top, w: 2W + 2b, h }`. Right half box: `{ x: -W - b, y: top, w: 2W + 2b, h }`.
- `top`: 2 mm below the lower of the two pages' headings, using the existing `headingBottom` rule (no floor), or
  `-b` when neither page has a heading. `h = max(1, trim.h + b - top)`. Both halves always share `y` and `h`.
- Both halves: rotation 0, `frame: 'none'`, the same `crop`, `filter` and `photoId`. Each half is first in its page's
  element list, so everything else on both pages is drawn on top.

### Making one

- In the Layout panel, a page offers **"Across both pages"** (label exact) when: it is a content page with exactly one
  layout photo, it has a facing page (left page `i` faces `i + 1`; right page `i ≥ 2` faces `i - 1`), and the facing
  page is a content page with no photos at all.
- Applying it: the page's photo becomes its half (box, rotation, frame, order as above; its own tape removed, caption
  data kept but not shown, as for frame none); the facing page gets the other half (a new element, new id). The filter
  comes from the original photo; the crop resets to the whole photo (call 2). One op, one undo step.

### Editing

- Halves are not layout photos: `layoutPhotos` skips them, so the Layout panel offers nothing else on those pages.
- A half cannot be dragged, resized, rotated or nudged with the arrow keys; it shows no handles. Clicking it selects
  it and the Inspector shows its controls.
- **Adjust crop**, **Replace photo** and the **filter** act on both halves (the ops `setCrop`, `setPhoto`,
  `setPhotoFilter` update the partner too). "Apply to all" for filters reaches both halves as ordinary photos do.
- The frame picker is hidden for halves; `setAllPhotoFrames` skips them, so they stay frameless.
- **Back to one page** (Inspector button, label exact): removes both halves and puts the photo, as an ordinary photo
  with its filter, the whole photo (crop reset, see call 2) and frame `'none'`, on the left page, placed as the "Full page" layout would.
- **Delete** (key or button) on a half removes both halves.
- The editor draws a thin dashed vertical line at the fold over any spread that holds a panorama. It is a guide only:
  not in previews, the page strip or the PDF.

### Keeping the halves together

Today inserting or deleting a page moves every later page to the other side, and `keepSides` shifts their contents.
For panoramas:

- After any page insert or delete, before re-padding: walk the pages in order; wherever a `'left'` half would now sit
  on a right page, insert one blank content page just before it (paper as Add page would give it). This puts that
  panorama, and everything after it, back on its old side.
- "Add page" after the left page of a panorama inserts after the right page instead (never between the halves).
- Deleting a page that holds one half turns the remaining half into an ordinary photo on its own page, placed as
  "Edge to edge" would place it (project 2). The same repair applies to any half whose partner is missing or not on
  the facing page (a safety net for odd states).
- `keepSides` never shifts a panorama half.

### Print check

- A panorama's left half gets one **note**, check `'fold'`, text exactly:
  `This photo crosses the centre fold; keep faces and text out of the middle`
- Neither half gets the usual fold warning or fold note, and the right half gets no fold issue at all.
- The edge rules from project 2 already treat the halves' sides as deliberate bleed (the gutter side reaches past
  the bleed line). Blurry uses each half's own window box, which is the whole spread: correct as is.

### PDF

No new drawing: each page draws its half, cut off at its media box. The builder checks that the same image is not
embedded twice per panorama if the existing image cache can share it; if not, record it and move on.

## Tests

- Model and layout: offered only under the stated conditions (facing page with a photo, page 1, back page, non-content
  facing page all excluded); applying gives the two boxes, shared crop/filter/photo/y/h, halves first, one undo step.
- Headings on one page, the other, or both: shared `top` is 2 mm below the lower heading.
- Ops on one half reach both: crop, photo, filter. Frames: picker hidden, set-all skips. Back to one page. Delete.
- Keeping together: insert a page before a panorama, delete a page before it, add page after its left page, delete a
  page holding a half, two panoramas in a row.
- Print check: one fold note on the left half, none on the right, no fold warnings.
- Editor: no handles on a half, drag does nothing, fold line drawn on that spread only.
- E2E: make a panorama from the Layout panel, see it continuous across both pages, add a page earlier in the book
  and see it still on one spread.

## Calls made after the builder check

1. **One repair pass, `repairPanoramas(book)`, run in a few places.**
   - After page insert/delete it does the blank-fill walk and the orphan repair. The order is: splice, blank-fill
     walk, `repad`, then `keepSides`. `repad` then fixes the multiple of 4.
   - After `setTrim` and `setPrintMargins` it re-fits both halves' boxes to the new `W` and `b`.
   - After `removeElement` it runs the orphan repair, though removing a half already removes both.
   - When a book is loaded it runs the orphan repair only.
   - The UI offers no other way to move, duplicate or change a half. Any path that copies an element drops its
     `panorama` field.
2. **The crop resets to the whole photo** when a panorama is made and when it goes back to one page. A crop chosen
   for a page-shaped box would zoom in hard on a spread-wide box. The user adjusts it afterwards with "Adjust crop".
   The filter is kept.
3. **The source page must have exactly one photo in total.** Its other elements (text, stickers, doodles, pieces) stay
   and are drawn on top. The facing page must have no photos; its other elements stay too. Only headings are kept
   clear of the photo.
4. **`insertPagesAfter` gets the same redirect** as Add page: it never inserts between the halves. Blank pages added
   by the walk are ordinary content pages that can be deleted.
5. **Deleting a page before a panorama** removes that page, and the walk adds a blank page just before the panorama.
   This is the only way to keep the panorama on one spread; the user sees a blank page there and can fill it or add
   pages around it.
6. **A remaining half** (after its partner's page is deleted) becomes an ordinary photo placed as Edge to edge would
   place it. It keeps its crop and filter, its caption data is kept, and no tape comes back. "Back to one page" leaves
   the right page with whatever else it held; if nothing, it is an empty content page, which the print check already
   notes.
7. **A partner is found by `panorama.id` on the facing page.** An op that changes a half updates both pages in one
   op, so it is one undo step. Merged crop drags merge as one step, as they do today.

## Left to the builder

- Where the panorama helpers live (a new `src/core/layout/panorama.ts` is the natural place).
- How ElementBox is told an element is locked.
- How the fold line is drawn.
