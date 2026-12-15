# Print-shop cover with spine, and volumes — design

Roadmap 2, project 4. Outline approved 2026-12-15. The user handed over the design calls ("you make the calls").

## Why

Softcover and hardcover printers (Lulu, Mixam, Blurb's PDF route, local print shops) want two files:
- the inside pages;
- one wide cover sheet with the back, spine and front side by side.

Today the cover is page 1 of the single PDF, so the book cannot go to those shops as it is. Long trips also run past
the page limits shops set (consumer services often stop at 100–140 pages; Blurb at 440; Polarsteps at about 400).
Success: a user can pick their binding, export, and upload both files to a print shop without opening another tool,
and a long trip comes out as several books that each stand on their own.

## Goals

1. On the Export screen, a cover choice:
   - **Inside the book** (today's output, the default);
   - **Separate cover for a print shop**, which gives an inside-pages PDF plus a cover PDF for every copy.
2. The binding (softcover or hardcover) sets the spine width from the page count. The user can type their shop's
   exact width instead.
3. The spine carries the book title, top to bottom, unless the book is too thin for spine text.
4. Page-count help: Export shows the page count and spine width, and warns when the book is longer than a "most pages
   your shop takes" setting.
5. Volumes: at export, the book can be split into volumes at spread boundaries near day starts. Each volume is a
   complete book with its own cover, which says "Volume 1 · Days 1–6".

## Non-goals

- Designing a different cover for the wide sheet. The front and back panels are the book's own front and back cover
  pages.
- A photo that wraps around the spine.
- Dust jackets, hinges, flaps, barcodes and ISBN boxes.
- Splitting the book you edit into separate books. Volumes exist only in the exported files.
- Printer-specific templates beyond the two binding presets and a typed width.

## Anti-goals

- A cover file whose panels are on the wrong sides (front on the left) or whose spine is not centred: the print
  shop rejects it or prints it wrong.
- Inside pages that flip sides once the cover is taken out. That would move gutter margins to the outside and break
  panoramas.
- A volume that splits a panorama, or starts with a lone right-hand page.
- Changing today's single-PDF output in any way when "Inside the book" is chosen.

## Constraints

- Offline, in the browser, with pdf-lib as today. No new dependencies.
- The saved format stays `version: 1`. New saved fields are optional, and files without them load as before.
- Every PDF page keeps its TrimBox and BleedBox. A cover sheet sets its own boxes for the whole sheet.
- Page sides: `pageSide(i)` makes index 0 a right page. Inside pages must keep their side in every file.
- Each PDF's page count is a multiple of 4.

## Approaches

1. **Embed whole pages into the wide sheet (chosen).** Draw the front and back cover pages with the existing
   page drawing code, each as an ordinary page in a scratch document. Then place them on the wide sheet with
   pdf-lib's `embedPage`, cropped so no bleed crosses the spine, and draw the spine strip between them. Photos stay
   vector-placed at full resolution, and none of the drawing code changes. The cost is a small scratch document per
   cover.
2. **Give the drawing code a sheet offset.** Every draw function would take an x/y origin so a page can be drawn
   anywhere on a larger sheet. This is the most direct, but it touches every function in `draw.ts`, which is risky
   for a feature the default export never uses.
3. **Render the cover panels to images.** This is simple, but it loses vector text and stickers, and doubles the
   resampling of photos. Rejected.

## Design

### Saved settings

`Book.printShop?: { binding: 'softcover' | 'hardcover'; spineMm?: number; wrapMm?: number; maxPages?: number }`

- Saved with the book, because these settings describe the user's print shop, which does not change between
  exports.
- `spineMm` absent means the width is worked out from the page count. A typed value is used for every copy and every
  volume. *(Builder call: with volumes, a typed width applies to all of them; the Export screen says so.)*
- `wrapMm` absent means the default: the book's bleed for softcover, 20 mm for hardcover.
- `maxPages` absent means 200.
- `serialize.ts` validates the field: a known binding, finite numbers in range (spine 1–80 mm, wrap 0–30 mm, max
  pages 24–1000). Anything else is dropped on load.
- The cover choice itself (inside / separate) and the volume count are export settings, like quality, and are not
  saved.
- `ExportSettings.coverMode` widens to `'same-pdf' | 'separate'`.
  `ExportSettings.volumes?: number` is 1 or absent for no split.

### Spine width

- **Page count** means the inside file's page count (see below), which is the number print shops ask for.
- **Softcover:** Lulu's formula, `pages / 444 + 0.06` inches, in mm `pages / 17.48 + 1.524`, rounded to 0.1 mm.
  100 pages gives 7.25 mm.
- **Hardcover:** Lulu's stepped table:
  - 24–84 pages: 6 mm
  - 85–140: 13 mm
  - 141–168: 16 mm
  - 169–194: 17 mm
  - 195–222: 19 mm
  - 223–250: 21 mm
  - 251–278: 22 mm
  - 279–306: 24 mm
  - 307–334: 25 mm

  Above 334 pages it rises linearly to 54 mm at 800 pages. Under 24 pages it is 6 mm. *(Builder call: the research
  has no table rows between 334 and 800, so above 334 the width is an estimate and the Export screen says to check
  the shop's calculator.)*
- A typed `spineMm` overrides both.
- One pure function: `spineWidthMm(pages, printShop): { mm: number; estimate: boolean }`.

### The inside file (separate mode)

- The pages are the copy's pages from `pagesForCopy` with the front cover (index 0) and the back cover (last
  index) each replaced by a **blank white page**.
- The page count stays the same, a multiple of 4, and every page keeps its side. A bound book's first inside page is
  a right-hand page, just like the cover was.
- The blank first and last pages are where many binders glue the block to the cover, so leaving them blank is
  normal.
- *(Builder call: the blanks are plain white, not the notes paper. White is what binders expect.)*
- The file name gets " - inside" before the extension, for example `Trip - Asha - inside.pdf`.

### The cover file (separate mode)

A single-page PDF. In mm, with `W`, `H` = trim, `S` = spine width and `r` = wrap (bleed for softcover, `wrapMm` for
hardcover):

```
sheet width  = r + W + S + W + r
sheet height = r + H + r
TrimBox      = (r, r) to (r + 2W + S, r + H)
BleedBox = MediaBox = whole sheet
back panel   x from r          to r + W          (the book's back page)
spine        x from r + W      to r + W + S
front panel  x from r + W + S  to r + 2W + S     (the copy's cover page, so a friend's copy has their name)
```

- Each panel is the page drawn by the existing code with the book's bleed `b`, then embedded:
  - On the outer, top and bottom edges, the panel's own bleed shows.
  - On the spine edge, it is cropped exactly at the trim.
- **Wrap wider than the bleed (hardcover):** panels are always drawn at the book's own bleed `b`, so each panel looks
  exactly as it does in the editor and in "Inside the book". Before placing them, fill the sheet outside the trim
  with each panel's paper base colour (the back panel's to the left, the front panel's to the right, top and bottom
  split at the spine). The panel's bleed then covers the first `b` mm, and the rest of the wrap shows plain paper
  colour; that part folds behind the board. *(Call: no stretching or mirroring of photos, and no drawing at a larger
  bleed, because that would move the background photo, illustration and patterns inside the trim.)*
- **Spine strip:** filled with the back page's paper base colour, which `backFor` matches to the cover design. If
  the back page has a background photo, the spine uses the cover page's `paperColor` when set, else `#2b2b2b`. It
  runs the full sheet height. *(Call.)*
- **Spine text:** the book title (with volumes: "Title · 2", the volume number after a middle dot), rotated to read
  top to bottom (spine turned clockwise, the English convention).
  - Font: the book style's title font, not the cover's title element (which the user may have deleted or restyled).
  - Colour: near-black `#1f1f1f` or cream `#f6efe0`, whichever contrasts more with the spine fill. *(Call: always
    readable, whatever the user did to the cover.)*
  - Centred on the spine, with at least 2 mm clear on each side and 10 mm clear at the top and bottom of the trim.
  - Font size: the largest size up to 14 pt that fits the spine width minus 4 mm and the height minus 20 mm.
  - When the full text won't fit above 6 pt, it is cut with "…".
  - No spine text when the inside file has 80 pages or fewer (Lulu's rule), or when the spine is under 6 mm wide.
  - **Fit is decided once, in font-free code** (`plan.ts` style, with the existing `estimateTextHeightMm`-type
    estimates, erring large). The decision (size, cut text, or none and why) is part of the cover plan; the PDF draws
    exactly that, and the Export screen's notes read the same plan, so they always agree. *(Call: no HarfBuzz on the
    Export screen.)*
- Personal copies: each copy gets its own cover file, because its front panel carries the friend's name. Both of a
  copy's files go in the same zip or folder as today.
- File name: `Trip - Asha - cover.pdf`.

### Volumes

- **Split points** are only at spread boundaries: between a right page at index `2k` and the left page at `2k+1`.
  Every volume then starts with a left page after its cover, sides stay right, and panoramas are never split.
- The book's own pages between the front matter and the back cover (`content` and `notes` pages; the crew and
  dedication pages stay in volume 1) are cut into `volumes` parts:
  - Aim for equal page counts.
  - For each cut, pick the spread boundary nearest the ideal point, preferring one where the next page starts a new
    day (`page.day` differs from the page before). A day-start boundary within ±4 pages of the ideal point beats a
    plain boundary at the ideal point.
- **Each volume** is: the copy's cover page with a volume line added, then volume 1's crew and dedication pages (only
  in volume 1), then its pages, then the back cover, padded to a multiple of 4 with notes pages before the back
  cover (`padToMultipleOf4`).
- **The volume line:**
  - With day numbers: "Volume 2 · Days 7–12". The numbers are the lowest and highest `page.day` in that volume.
  - With one day: "Volume 2 · Day 7".
  - With no day numbers: "Volume 2".
  - It sits directly under the title spot on every design (under the dates when the cover has them), in the cover
    title's font at 40% of the title's size, clamped to 9–16 pt, centred like the title. The friend's name keeps its
    own place. *(Call.)* The builder must check it overlaps nothing at the smallest trim preset for each of the four
    designs, shrinking towards 7 pt if needed.
- File names: `Trip - Volume 2.pdf`, or `Trip - Asha - Volume 2 - cover.pdf` in separate mode.
- **Choosing the count:**
  - Export offers "Split into volumes" when the book has more pages than `maxPages`, with the count set to
    `ceil(pages / maxPages)`. The user can change it, from 2 up to the number of spreads it can split at.
  - Under the limit, the choice is hidden.
  - If a volume would still be over the limit after the split, the Export screen says so.
- Volumes and the cover choice work together: each volume gets its own inside and cover files, with its own spine
  width.

### Export screen

A new "Print shop" group sits under "Copies and quality":
- Cover: ( ) Inside the book  ( ) Separate cover for a print shop.
- When separate:
  - Binding: Softcover / Hardcover.
  - Spine width, showing the worked-out value. When typed in, it shows "your value", with a "Use the worked-out
    width" link.
  - Hardcover only: wrap edge in mm.
  - A note under the spine width:
    - "No title on the spine: 80 pages or fewer" when that applies;
    - "Estimate — check your print shop's calculator" when the hardcover width is an estimate.
- Always shown: "N pages", and "Most pages your shop takes: [200]".
- When the book has more pages than that:
  - a warning, "This book has 312 pages; your shop takes up to 200";
  - a "Split into [2] volumes" checkbox and count;
  - a line listing each volume's pages and days.
- Changing binding, spine, wrap or max pages saves to `book.printShop` (one undo step each, like other book settings).
- Progress and the result list count files, not copies. The result says, for example, "6 files: inside and cover for
  each of 3 copies".

### Notes on the Export screen

- The print check itself is unchanged. The print-shop group shows two notes of its own, from the cover plan:
  - "The spine is too narrow for its full title" when spine text is cut or hidden for width. Not shown when the
    80-page rule is the reason (that has its own line).
  - "Volume 2 has 230 pages; your shop takes up to 200" when that applies.
- Hardcover shows: "Hardcover shops differ: check the spine and wrap against your shop's template." *(Call: the
  hardcover sheet is the generic case wrap, back + spine + front plus wrap, with no hinge allowances. Lulu's table
  gives a starting width; shops that need hinges, Lulu's own casewrap among them, need their template's values.)*

## Left to the builder

- How ideal cut points are worked out (recomputing on the remaining pages after each cut is fine). "Equal" counts the
  whole volume, front matter included.
- Where a duplicate-name suffix " (2)" goes relative to " - Volume 2 - inside".

- Module layout. My suggestion: `src/core/pdf/coverSheet.ts` for the sheet geometry and drawing, and
  `src/core/pdf/volumes.ts` for the split, both pure where they can be. Plan and naming changes go in `plan.ts`.
- How progress counts the cover sheet's two panels.
- Exact UI copy beyond the strings given here, in the app's plain style.
- Tests: spine widths at the table's edges, sheet geometry for both bindings, sides kept in the inside file,
  split points never inside a spread, the volume line text, the 80-page rule, file names, and that "Inside the book"
  output is byte-for-byte unchanged in structure (same page count and boxes as before).
