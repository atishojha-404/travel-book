# Travel Book: doodles

Date: 2026-12-14. Status: outline approved 2026-12-14; builder check done; this document is awaiting approval.

This is project 5 of 7 in the customisation work. Projects 1–4 (book look, photo frames and filters, travel
pieces, layouts and special pages) are live. The owner handed the design calls to Claude. Every decision below
marked **Call** is Claude's, and the owner can overturn it.

## Intent

A paper travel journal gets drawn on: an arrow to a face, a circle round a view, a scribbled heart, a wobbly
underline. Stickers and stamps are ready-made; doodles are the hand-made mark that makes a page feel like it was
yours. This project lets a person draw freehand on any page with a mouse, finger or stylus. The promises still
hold:

- The editor and the printed PDF match.
- Old books do not change.
- Nothing leaves the computer.

## Goals

1. **Draw mode.** A **Draw** button on the editor toolbar turns drawing on and off. While it is on, pressing on
   either page of the spread and dragging draws a line on that page.
2. **A drawing bar** shows while drawing: pen colours, three line widths and **Done**.
3. **Doodles are elements.** All the lines drawn on one page during one draw session make one **doodle**
   element. Out of draw mode it moves, resizes (keeping its shape), rotates, deletes and undoes like a sticker.
4. **Recolour.** With a doodle selected, the Inspector shows colour swatches that recolour the whole doodle.
5. **Every finished line is one undo step**, so Ctrl+Z (the existing undo) takes back the last line, in or out of
   draw mode.
6. **Saved as lines, printed as lines.** Lines are saved as simplified point lists, never as pictures. The PDF
   draws them as vector strokes with round ends and joins, so they stay crisp at any size.
7. **Screen and PDF match**, using one shared path builder.

## Non-goals

- An eraser. Undo removes the last line; a whole doodle is deleted like any element.
- Pressure-sensitive or tapering lines. Each line has one width.
- Ready-made shapes (arrows, hearts, stars). Stickers cover those.
- Drawing with the keyboard. The Draw button, the drawing bar and finished doodles are keyboard-reachable; the
  drawing itself needs a pointer.
- Recolouring doodles when the book style changes. The person chose those colours.
- Highlighter, dashed or textured pens; fills; text inside doodles.
- Adding lines to a doodle from an earlier draw session.

## Anti-goals

These would make it a failure even if it technically works:

- A line lands on a different page from the one it was started on, or runs past the page edge.
- Drawing moves, selects or changes anything already on the page.
- Pressing on a page outside draw mode draws anything.
- A line that was drawn is lost (not saved, not undoable, not printed), or the PDF line differs from the screen.
- Scribbling makes the saved book big enough to slow autosave noticeably.
- Lines look jagged or laggy while drawing on an ordinary laptop.

## Constraints

- Saved format stays `version: 1`. `doodle` is a new element type; old books contain none and are unchanged
  (Diary snapshot, legacy and PDF content-hash tests stay byte-identical).
- No new dependencies, no network. pdf-lib's `drawSvgPath` with `borderColor`, `borderWidth` and
  `borderLineCap: Round` (and no fill) is the PDF route.
- Ops are pure `(b: Book) => Book` in `src/core/ops.ts`, applied through `useBook().apply`; an op that changes
  nothing returns the same book.
- Light and dark editor themes; existing focus styles.

## Approaches

1. **A new `doodle` element of vector strokes (picked).** Points are saved, smoothed into curves, drawn as SVG on
   screen and as vector paths in the PDF. Crisp in print, small to save, recolourable.
2. **Save each doodle as a PNG** (like an uploaded sticker). Rejected: blurry at print resolution, large saved
   books, no recolour.
3. **Reuse the sticker SVG reader** by saving doodles as SVG text. Rejected: that reader handles filled shapes
   only, not strokes, and the saved book would carry free-form SVG to validate.

## Design

### Data

```ts
type Stroke = { color: string /* '#rrggbb' */; width: number /* fraction of max(box.w, box.h) */; pts: number[] /* x0,y0,x1,y1… fractions of the box, 0..1 */ }
| { id: string; type: 'doodle'; box: Box; rotation: number; strokes: Stroke[] }
```

- **Call:** colour and width are per stroke, so one doodle can mix colours and widths. Switching colour or width
  mid-session does not start a new doodle.
- **Call:** points are fractions of the box and width is a fraction of the box's longer side, and doodles always
  resize keeping their shape (like travel pieces), so lines scale evenly and never stretch. Because the box is
  padded by half the widest stroke, a width is never more than the longer side, even for a dot or a straight
  vertical line.
- Serialize: `doodle` joins `ELEMENT_TYPES`. A doodle is read only if every stroke has a `#rrggbb` colour, a
  finite width in (0, 1], and an even-length list of finite numbers. Points are clamped to [−0.05, 1.05].
  **Call:** at most 500 strokes per doodle and 4000 numbers (2000 points) per stroke; extra strokes or points
  are dropped when reading. A doodle with no valid stroke is dropped.
- **Call:** the app never writes past these limits, so reading never cuts a doodle the app made. `addStroke`
  splits a simplified stroke longer than 2000 points into consecutive strokes that share their joining point, and
  a stroke that would be a doodle's 501st starts a new doodle on that page (which becomes the session's doodle
  for that page).

### Drawing

- **Draw** button (lucide `PenLine`) in the "Add to the page" group, after Add tape. It is a toggle
  (`aria-pressed`). Turning it on clears the selection.
- **Drawing bar** (`role="toolbar"`, `aria-label="Drawing"`) appears under the editor toolbar while drawing:
  - **Colour:** a radio group of swatches, each named (e.g. "Ink", "Black", "Red"). **Call:** the style's ink
    first, then black `#222222`, white `#ffffff`, red `#c0392b`, blue `#2f6fd6`, green `#2e8b57`, yellow
    `#e0a100`, with duplicates of the ink removed. Default: the style's ink.
  - **Width:** a radio group, Fine 0.6 mm, Medium 1.2 mm, Bold 2.4 mm (as drawn on the page at the doodle's
    starting size). Default: Medium.
  - **Done** button.
  - The chosen colour and width last for the editor session (not saved).
- Draw mode ends on Done, the Draw button again, Escape (unless focus is in a text field), or changing spread.
  **Call:** other toolbar buttons stay usable; using one of them ends draw mode first.
- While drawing: element boxes ignore the pointer (so nothing underneath is selected or moved), pages show a
  crosshair cursor and use `touch-action: none` so a finger draws instead of scrolling.

### A stroke

- `pointerdown` (primary button, or any touch/pen contact) on a page starts a stroke on that page; the page
  captures the pointer. Only one pointer draws at a time; a second finger is ignored.
- Points are taken in page millimetres from `pointermove` (using coalesced events when the browser offers them)
  and **clamped to the page trim**.
- While the pointer is down the live line is drawn in a light overlay on that page; the book is not changed.
- `pointerup` commits the stroke as **one op**. `pointercancel` discards it.
- Before committing, points are simplified (Ramer–Douglas–Peucker, tolerance 0.15 mm). **Call:** a tap with no
  movement keeps a single point and draws a round dot.
- **Which doodle:** the first committed stroke on a page in a draw session appends a new doodle element (on top
  of everything) and remembers its id for that page; later strokes on that page in the same session go into it.
  If it has been deleted or undone away, the next stroke starts a new one.
- **Box:** the doodle's box is the bounding box of all its points, padded by half the widest stroke (in mm),
  with a minimum of 2 mm in each direction. Adding a stroke recomputes the box and re-expresses every stroke's
  points and width as fractions of the new box, so nothing moves on the page. Rotation stays 0 during a session.

### Ops (`src/core/ops.ts` or a new `src/core/doodle.ts`)

- `addStroke(pageId, doodleId: string | null, stroke: { color; widthMm; pts: number[] /* page mm */ }): Op` and a
  way for the caller to learn the id used (e.g. the caller passes a fresh id when `doodleId` is null).
- `recolourDoodle(pageId, elId, color): Op`: sets every stroke's colour; same book if nothing changes.
- Pure helpers, shared by screen and PDF: `simplify(pts, tol)`, `doodleBox(strokesMm)`, and
  `strokePath(pts, w, h): string`, an SVG path in box units (mm) built as quadratic curves through midpoints
  (a single point → `M x y l 0 0`).

### Showing and printing

- `DoodleEl` (`src/ui/render/`): an SVG with `viewBox="0 0 box.w box.h"`, one `<path>` per stroke with
  `fill="none"`, `stroke=color`, `stroke-width = width × max(box.w, box.h)`, round caps and joins.
- PDF: a `doodle` case in `drawElement` through the same `inFrame` as other elements, drawing each stroke's
  `strokePath` with `drawSvgPath` (stroke only, round cap, width converted mm → pt) so it lands exactly where the
  screen draws it.
- ElementBox names it "Doodle element"; doodles resize keeping their shape.

### Inspector

With a doodle selected: a **Colour** swatch group (the same colours as the drawing bar), the current colour shown
only when every stroke has it, plus the existing Delete. One undo step per pick.

## Tests the builder must include

- Serialize: round-trip; bad colour, odd-length or non-finite points, zero width → stroke dropped; limits
  enforced on reading; a dot and a straight vertical line round-trip; a doodle with no valid stroke dropped; old fixtures unchanged.
- `addStroke`: new doodle on top; second stroke joins it; box grows and earlier strokes keep their page
  positions (within 0.01 mm); points clamped to the trim; one undo step each; a 2500-point stroke is split and nothing is lost; the 501st stroke starts a new doodle.
- `simplify` keeps end points and removes collinear points; `strokePath` of one point is a dot.
- Editor: draw mode toggles; drawing on a page with a photo neither selects nor moves the photo; Escape and Done
  end draw mode; pointer cancel adds nothing; outside draw mode a drag on the page draws nothing.
- Recolour: all strokes change, one undo step.
- PDF: a doodle draws a stroked path (round cap, no fill) at the same place as the screen; e2e "a doodle prints":
  draw two lines with the mouse, Done, export, the trace records the doodle.
- Size: a 2000-point scribble saves under 40 KB.

## Left to the builder

- Exact swatch and bar styling (use the existing toolbar and swatch styles).
- Whether ops live in `ops.ts` or `doodle.ts`.
- How the live overlay is drawn, as long as it matches the committed line.
