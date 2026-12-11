# Travel Book: photo frames and filters

Date: 2026-12-11. Status: approach and outline approved 2026-12-11; builder check done; this document is awaiting approval.

This is project 2 of 7 in the customisation work. Project 1 (the book's look: covers, papers, styles, fonts)
is merged and live. The owner handed the design calls to Claude. Every decision below marked **Call** is
Claude's, and the owner can overturn it.

## Intent

Every photo in a book today sits in the same polaroid, or in no frame at all, and is printed with its original
colours. Photo-book and journal apps let people dress each picture: a white border, rounded corners, a round
cut-out, a strip of film, and a colour treatment such as black and white or sepia. This project adds that
choice to each photo. The editor and the printed PDF must still match, old books must not change, and photos
must never leave the computer.

## Goals

1. **Six frames per photo:**
   - Polaroid (today's, with its caption)
   - White border
   - Rounded
   - Round
   - Film strip
   - None
2. **Seven colour treatments (filters) per photo:**
   - Original
   - Black & white
   - Sepia
   - Faded
   - Warm
   - Cool
   - Vivid
3. **Choosing:**
   - Select a photo and the Inspector (the right-hand panel) shows a Frame row and a Filter row.
   - The Filter row shows the selected photo itself in each treatment.
   - Each change is one undo step.
4. **Use on all photos:** a button under each row applies that frame, or that filter, to every photo in the book
   in one undo step. Crew-page faces are left alone.
5. **Captions follow the book style.**
   - A polaroid caption uses its style's caption font and colour.
   - Diary stays Caveat in INK_BLUE, as today.
6. **Screen and PDF match.** A filter looks the same in the editor and in the printed PDF, and so does a frame.

## Non-goals

- A strength slider for filters, or custom colour adjustments (brightness, contrast, saturation sliders).
- Frames with textures or images (washi frames, torn paper, painted edges).
- Styles choosing frames or filters. Changing the book style never touches a photo's frame or filter.
- Captions on frames other than Polaroid.
- Per-caption font choice.
- Filters for stickers, the page background photo or the photo cover. Only photo elements get filters.

## Anti-goals: what would make this a failure even if it works

- A filtered photo prints with different colours than the editor shows.
- An old book changes in any way: on screen, in the PDF, or in its saved file.
- Anything is fetched from another site, or a photo leaves the computer.
- Choosing a filter feels slow. The editor must apply it straight away, with no re-decoding of the photo.

## Constraints

- The CSP is self-only and nothing is uploaded (see the README's Privacy section).
- The saved format stays `version: 1`. New fields are optional and validated in `src/core/serialize.ts`.
- Edits are pure Ops in `src/core/ops.ts`, applied through `useBook` for undo.
- Every page is drawn twice and they must match:
  - on screen by `src/ui/render/PhotoEl.tsx`
  - in the PDF by `drawPhoto` in `src/core/pdf/draw.ts`
- The PDF photo pipeline is `encodeWindow` in `src/platform/exportImage.ts`. It runs in the export worker and
  turns the photo's visible window into a JPEG at the print size. Filters are applied there, so they are baked
  into the printed image.
- Browsers: Chrome, Edge, Firefox and Safari (see the README's Browser support section).

## Approaches considered

1. **A colour recipe shared by screen and PDF (chosen).**
   - Each filter is a fixed 4×5 colour matrix, written once in `src/core`.
   - The screen applies it through an SVG `feColorMatrix` filter that the CSS refers to (`filter: url(#…)`).
   - The PDF applies the same matrix to the pixels in `encodeWindow`.
   - Both use the same numbers, so they cannot drift apart. It works in every supported browser, and the
     matrix can be unit-tested in core.
2. **CSS filter names (`grayscale()`, `sepia()`…) on screen and `ctx.filter` on the export canvas.**
   - Less code. But canvas `ctx.filter` arrived in Safari only recently, and in a worker on OffscreenCanvas
     its support is uneven. Where it is missing the PDF would silently print the original colours, which is an
     anti-goal.
   - Rejected.
3. **Save filtered copies of the photos.**
   - This writes new files into the trip folder, doubles the storage, and is slow to switch.
   - Rejected.

## Design

### Saved data

On a photo element (`src/core/model.ts`):

- `frame` widens from `'none' | 'polaroid'` to
  `'none' | 'polaroid' | 'border' | 'rounded' | 'round' | 'film'`.
- New optional field `filter?: FilterId`, where
  `FilterId = 'bw' | 'sepia' | 'faded' | 'warm' | 'cool' | 'vivid'`. A missing field means Original, so old books
  are unchanged.
- The caption text is kept when the frame changes away from Polaroid. It is simply not shown, and it comes
  back when the photo returns to Polaroid.
- Validation:
  - An unknown `filter` is dropped.
  - **Call:** an unknown `frame` is read as `'none'`. The old reader's behaviour on bad input stays the same for
    the two old values.
- Crew-face photos (`role: 'crew-face'`) keep `frame: 'none'` and their ring. The Inspector does not offer frames
  or filters for them.

### Frames

All sizes are in mm and live as constants in `src/core/style.ts`. Both renderers read them. The frame never
changes the element's box. Only the photo window inside it changes, and the crop (fractions) is applied to that
window as today. A shared helper, `photoWindow(el)`, which generalises the existing one in style.ts, gives the
window for every frame. Both renderers and the crop tool use it.

| Frame | What it draws | Window |
|---|---|---|
| Polaroid | Unchanged: `POLAROID_CARD`, insets 3/3/12, caption in the bottom strip | as today |
| White border | `POLAROID_CARD` card, even 2.5 mm border | box minus 2.5 mm each side |
| Rounded | No card. The photo is clipped to a rounded rectangle, corner radius = 8% of the shorter side, at most 6 mm | the whole box |
| Round | No card. The photo is clipped to the ellipse that fills the box (a circle when the box is square) | the whole box |
| Film strip | `#1c1c1c` strip. Bands at the top and bottom each 14% of the height hold sprocket holes: rounded rectangles in `#efe9dd`, sized and spaced from the band height | box minus the bands, minus 1 mm at the sides |
| None | The photo fills the box | the whole box |

- Polaroid, White border and Film strip keep today's screen-only drop shadow, as the polaroid has now. Rounded and
  Round get the same shadow following their shape. The PDF stays flat, as today.
- In the PDF, Rounded and Round clip the image with a path, the same way the crew face is clipped now
  (`pushGraphicsState`, path, `clip`, `endPath`).
- **Call (Film strip):** the sprocket-hole sizes and spacing are tuned by the builder by eye. They must be fixed
  constants and identical on screen and in the PDF. Holes are drawn in a solid colour, not cut through to the
  page.
- **Call:** the "Photo missing" placeholder is drawn inside the window of any frame, and the frame is still drawn
  around it.

### Filters

`src/core/filters.ts` defines `FILTERS: Record<FilterId, ColorMatrix>`. A `ColorMatrix` is 20 numbers in the order
`feColorMatrix` expects: rows for R, G, B and A, each with 4 weights and an offset in 0..1. It works on sRGB values
in 0..1, and the results are clamped. It also defines `FILTER_LABEL`.

Starting values (the builder may tune them by eye; tuned values are fixed constants):

- **Black & white:** luminance with Rec. 709 weights 0.2126, 0.7152, 0.0722 in every colour row.
- **Sepia:** the classic sepia matrix:
  - R: 0.393 0.769 0.189
  - G: 0.349 0.686 0.168
  - B: 0.272 0.534 0.131
- **Faded:** saturation 0.75 and contrast 0.8 about mid-grey, with the blacks lifted by +0.06.
- **Warm:** R × 1.08, G × 1.02, B × 0.88.
- **Cool:** R × 0.90, G × 1.00, B × 1.08.
- **Vivid:** saturation 1.35 (the standard saturate matrix) and contrast 1.05 about mid-grey.

**Screen:**
- An SVG `<defs>` holding one `<filter id="tb-filter-<id>">` per filter is mounted once in the app. Each filter
  has a single `feColorMatrix type="matrix"` and **must set `color-interpolation-filters="sRGB"`**. The default,
  linearRGB, would make the screen differ from the PDF.
- The photo `<img>` gets `filter: url(#tb-filter-<id>)`. The image is never re-decoded.
- The editor's crop tool shows the filter too.

**PDF:**
- `encodeWindow` takes the filter. After `drawImage` it applies the matrix to the canvas pixels (`getImageData`,
  loop, `putImageData`) and then encodes the JPEG.
- The export's image cache key includes the filter.
- One pure function, `applyMatrix(data: Uint8ClampedArray, m: ColorMatrix)`, lives in core and is unit-tested.
  The worker calls it.

**Matching test:** a unit test renders the screen's matrix and the PDF function on the same pixels and expects the
same result within ±1 per channel.

### Captions follow the style

`StyleDef` (`src/core/styles.ts`) gains `caption: { font: FontId; color: string }`:

| Style | Caption font | Caption colour |
|---|---|---|
| Diary | caveat | `#2b3a67` (INK_BLUE, as today) |
| Minimal | nunito | `#222222` |
| Vintage | special-elite | `#5a3e2b` |
| Scrapbook | patrick-hand | `#2b3a67` |

- The caption is drawn from `book.theme` at render time and is not stored per photo. So a style change restyles
  every caption, and old Diary books look exactly as before.
- The size is today's `POLAROID_CAPTION_MM`, multiplied by `FONT_SCALE[font]` as other text already is.

### Editor

With a photo selected (and not a crew face), the Inspector shows:

- **Frame:** a radiogroup of six small drawn swatches, one per frame, each with its name. It reuses project 1's
  `SwatchGroup`.
- **Filter:** a radiogroup of seven swatches showing the selected photo's thumbnail in each treatment, with names.
- **Use on all photos** under each group: sets that frame, or that filter, on every photo element in the book
  except crew faces. It is one Op and one undo step. **Call:** there is no confirmation dialog, because undo
  reverses it.
- The caption field shows only for Polaroid, as today.

New Ops (pure, in `src/core/ops.ts`):

- `setPhotoFrame(pageId, elId, frame)`
- `setPhotoFilter(pageId, elId, filter | null)`
- `setAllPhotoFrames(frame)`
- `setAllPhotoFilters(filter | null)`

Each returns the same book when nothing changes. `null` means Original and removes the field.

### Auto-layout

New books still get Polaroid with no filter, as today.

## Details settled after the builder check

1. **Captions in books already made in Minimal, Vintage or Scrapbook do change.**
   - **Call.** Project 1 went live on the same day. Those books show Caveat captions because the caption font was
     never styled, which the project 1 review recorded as a defect.
   - Following the style is the fix, so the anti-goal "an old book changes" covers books made before project 1,
     and every Diary book.
   - Nothing about this is stored, so no new field is needed.
2. **The cover photo's frame and filter across cover design changes.**
   - **Call.** Switching between Kraft, Cloth and Illustrated keeps the cover photo's frame and filter. The
     rebuilt cover photo carries them over, just as it carries the photo over.
   - Going through the Photo cover loses them, as it already loses the photo's size and tilt (project 1 ruling R8c).
   - The full-page cover photo takes no filter (a non-goal).
3. **Matching test.**
   - **Call.** The unit tests check two things:
     - the SVG filters carry exactly the numbers in `FILTERS`, with `color-interpolation-filters="sRGB"`
     - `applyMatrix` gives the expected values on known pixels
   - One Playwright test (Chromium, as the suite runs) sets Sepia on a photo. It then compares the average colour
     of the photo on screen with the same window in the exported PDF's JPEG, within a small tolerance.
   - Colour profiles are handled as they are today for unfiltered photos. This project does not change decoding.
4. **Tape on photos is left alone.**
   - **Call.** Tape is a separate element and nothing links it to its photo. Changing a frame, or using one on all
     photos, does not move or remove tape.
   - The tape sits at the top centre of the box, which still overlaps the photo for every frame.
   - The user can move or delete tape as now.
5. **Older copies of the app.**
   - **Call.** An older copy of the app skips photos with a new frame when it opens the book.
   - This is accepted, because the site is one Pages build that everyone loads fresh, and the format stays
     `version: 1` as the constraints require.
   - No dual-field trick.

## What is left to the builder

- Final filter matrices and Film strip hole sizes, tuned by eye with screenshots of the six frames and seven
  filters, in light and dark themes. All values stay single constants shared by screen and PDF.
- How the Frame swatches are drawn (simple CSS shapes are fine).
- Whether `PhotoEl` gets the book theme through a prop or a context.
- Test layout, following the existing tests in `tests/unit`. It must include:
  - old-book round-trip and render equality, using the committed legacy fixture
  - one undo step per action
  - the screen and PDF matrix matching test
  - an e2e test that sets Sepia and Round on a photo, exports, and gets a PDF
