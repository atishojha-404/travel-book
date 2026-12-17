# "How it will print" preview and brightness lift — design

Roadmap 2, project 7 (idea #13 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-17.
The owner said "you make the calls"; every *(Call)* below is mine.

## Why

Books printing darker than the screen is the most repeated complaint about photo books (Apple, Mixbook, uPhotogifts
reviews in `docs/research/reports/Travel photo book features.md`). Screens run at about 300 cd/m²; print-matched
viewing is 80–120. The app cannot calibrate a screen, but it can show roughly how paper will look and offer a gentle,
visible fix for the photos it already flags as dark.

## Goals

1. **"How it will print" view** in the editor: the pages shown a little darker and less saturated.
2. **"Brighten for print"** per photo: a gentle shadow and mid-tone lift, shown in the editor and printed in the PDF.
3. **Fix from the print check**: a "Brighten" button on each dark-photo row and "Brighten all dark photos".

## Non-goals

- Automatic brightening at export; a brightness slider; levels, curves or exposure tools.
- Screen calibration, ICC profiles, CMYK soft-proofing.
- Brightening page background photos (`bgPhotoId`) or crew-face photos (they follow the filter rule: crew faces
  take no photo treatment).

## Anti-goals

- **Never change a photo the user did not choose to change.** No silent export-time edits.
- The preview never changes the book, the saved file or the PDF.
- Brightened photos must not look washed out: black stays black, white stays white.

## Constraints

- Offline, self-only CSP, saved format stays `version: 1`; old books load unchanged.
- The editor and the PDF must match, as filters do today: SVG filters with `colorInterpolationFilters="sRGB"` on
  screen, the same maths on pixels in the export worker (`encodeWindow`).

## Approaches

1. **Per-photo setting, shown and printed (picked).** A saved flag on the photo element, drawn in the editor like a
   filter and applied in the export worker. WYSIWYG, undoable, the print check can set it.
2. **Automatic lift on export for photos the check flags.** No clicks, but invisible until the book arrives, and it
   would change photos the user liked dark (night shots).
3. **A brightness slider per photo.** Most control, but easy to overdo on a bright screen, which is the very problem.

## Design

### Brighten for print

- Saved as `brighten?: true` on photo elements (`Element` type `'photo'`). Absent means off. `serialize.ts` keeps it
  only when it is exactly `true`.
- The curve, per colour channel in sRGB: `out = 255 · (in / 255) ^ 0.8`, rounded. *(Call: a mean luma of 0.22, the
  print check's "very dark" line, becomes about 0.30, its "fine" line; 0 and 255 are unchanged.)*
- Order: brighten first, then the photo's filter (a sepia of a brightened photo).
- **Editor:** each filter gets a brightened twin in `FilterDefs` (`feComponentTransfer` with `feFuncR/G/B
  type="gamma" amplitude="1" exponent="0.8" offset="0"`, then the filter's `feColorMatrix`), plus one brighten-only
  filter. `filterCss(filter, brighten)` picks the right one. Everywhere a photo is drawn with `filterCss` today
  (pages, thumbnails in the Photo look panel) passes `brighten`.
- **PDF:** `loadImage` and the export job gain `brighten`; `encodeWindow` applies the curve (a 256-entry table)
  before the filter matrix. The image cache key includes it, as it includes the filter.
- **Panorama halves** change together, as filters do (`withPhotoPair`).
- **UI:** in the Photo look panel (`PhotoLook.tsx`), under the filters, a checkbox "Brighten for print" with the hint
  "Lifts shadows so the photo doesn't print murky". Hidden for crew faces. One undo step per change.

### "How it will print" view

- A toggle button "How it will print" in the editor's view controls (beside zoom). When on, the spread view gets the
  CSS filter `brightness(0.88) saturate(0.9)` and a small label "Roughly how it will look on paper" under the spread.
  *(Call: about the step between a 300 cd/m² screen and paper in normal room light; it is a hint, not a proof.)*
- Not saved in the book; it resets when the app reloads. *(Call.)* Element selection and editing keep working while
  it is on; handles and selection outlines are not darkened (apply the filter to the page content layer only).

### Print check

- The dark-photo measurement reads both the plain and the brightened mean luma of each photo's thumbnail in one pass.
  A use whose element has `brighten` is judged by the brightened value, so a fixed photo leaves the list.
- Each dark row (warn or note) whose element is a brightenable photo on a book page (not a crew face, not a personal
  copy page) gets a button "Brighten". Above the list, when there are two or more such rows, a button
  "Brighten all dark photos (N)". Each click is one undo step; "all" brightens exactly the photos those rows name.
- After a click the check runs again as it does after any edit.

## Left to the builder

How the export job message and worker carry `brighten`, how `FilterDefs` ids are named, the exact placement of the
toggle in the editor's toolbar, and the op names (`setPhotoBrighten(pageId, elId, on)`,
`brightenPhotos(refs)` or similar).

## Calls after the builder check

- **No "Use on all photos" for Brighten.** Unlike frames and filters, brightening every photo would change bright
  photos too, against the first anti-goal. The only "all" is the print check's, which names dark photos.
- **Panoramas.** The ops expand a ref to both halves (`withPhotoPair`). "Brighten all dark photos (N)" counts a
  panorama once. Both halves share one photo, so they share one measurement.
- **Measuring.** The brightened value is the mean of the curve applied to each pixel of the unfiltered thumbnail,
  read in the same pass as the plain mean. The dark check's cache may change shape to hold both values.
- **Every surface that draws a photo element's filter also draws its brighten**, the crop tool included: what you see
  anywhere is what prints.
- **The ops enforce the exclusions**: crew faces are skipped as filters are; personal-copy pages get no button and
  are not changed.
- **The preview dims whole pages**, paper colour and backgrounds included (white paper is what changes most), but not
  the app around them, the selection outlines or the handles.

## Calls after the final review (2026-12-17)

- **Brighten belongs to the image, not the frame.** Replacing a photo (`setPhoto`, the cover photo) drops `brighten`;
  the filter, a style, is kept as today. Otherwise a bright replacement would print washed out unnoticed.
- The print check judges crew faces by their plain value (they are never brightened on screen or in the PDF).
- A dark row for a photo that is already brightened says so: its message ends ` (already brightened)`.
- The "Brighten for print" hint is tied to its checkbox (`aria-describedby`).
