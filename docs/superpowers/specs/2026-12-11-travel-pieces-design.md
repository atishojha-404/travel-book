# Travel Book: travel pieces and day details

Date: 2026-12-11. Status: approach and outline approved 2026-12-11 (download of 7 Twemoji images approved);
builder check done; this document is awaiting approval.

This is project 3 of 7 in the customisation work. Projects 1 (book look) and 2 (photo frames and filters) are
live. The owner handed the design calls to Claude. Every decision below marked **Call** is Claude's, and the
owner can overturn it.

## Intent

A paper travel journal is full of things people keep from the trip: train tickets, boarding passes, postcards,
luggage tags, and a few notes on each day (where we were, the weather, how it felt). The app has only a rubber
stamp today. This project adds those keepsakes as pieces you can stick on any page and fill in, plus a small
day-details card. The promises still hold:

- The editor and the printed PDF match.
- Old books do not change.
- Nothing leaves the computer.

## Goals

1. **Five kinds of piece**, each a single element on the page:
   - Ticket
   - Boarding pass
   - Postcard
   - Luggage tag
   - Day details
2. **Adding a piece:** an **Add piece** button on the editor toolbar opens a menu of the five kinds. The new piece
   lands in the middle of the current page, like **Add stamp**.
3. **Editing a piece:**
   - With a piece selected, the Inspector shows its labelled fields and its accent colour.
   - Every change is one undo step.
4. **Pieces behave like other elements.** They can be moved, rotated, resized (keeping their shape), deleted and
   undone.
5. **Pieces follow the book style:** its heading and body fonts, its ink, and its first stamp colour as the
   default accent.
6. **Screen and PDF match**, using the same fonts, positions, shapes and icons.

## Non-goals

- Filling pieces in automatically. Place and distance from photo locations belong to project 7. Weather from the
  internet is ruled out by the privacy promise.
- Barcodes or QR codes that scan. The boarding pass shows a decorative bar strip only.
- Free-form piece designs or user templates.
- Inline (double-click) editing of piece text. Fields are edited in the Inspector.
- Photos inside pieces. The postcard has no picture area; a photo can be placed next to it.

## Anti-goals: what would make this a failure even if it works

- A piece prints differently from the editor: other text wrapping, missing icons, or shifted lines.
- An old book changes in any way.
- Anything is fetched from another site at run time.
- Text overflowing a piece and spilling outside it. Long text must shrink or be cut with an ellipsis, the same
  way on screen and in the PDF.

## Constraints

- The CSP is self-only and nothing is uploaded.
- The saved format stays `version: 1`. The new element type is validated in `src/core/serialize.ts`.
  - **Call:** an older copy of the app skips piece elements, just as it skips unknown frames (project 2 accepted
    the same).
- Edits are pure Ops (`src/core/ops.ts`) applied through `useBook`.
- Every page is drawn twice:
  - on screen (`src/ui/render`)
  - in the PDF (`src/core/pdf/draw.ts`)
- PDF text is drawn as HarfBuzz outlines (`src/core/pdf/text.ts`, `layoutText`).
- PDF icons are drawn with the existing sticker path: the vector SVG reader, falling back to `rasterizeSvg`.
- New Twemoji images:
  - 7 images: `26c5`, `2601`, `1f327`, `1f32c`, `1f62b`, `1f914`, `1f97e`.
  - Download them from jdecked/twemoji (`assets/svg/`), unmodified, into `public/stickers/`.
  - Add them to `public/stickers/CREDITS.md`, in the same CC-BY 4.0 terms as the other 65.
  - The download was approved on 2026-12-11.

## Approaches considered

1. **One shared drawing description per piece (chosen).**
   - A pure function in `src/core` turns a piece into a list of simple parts, all in mm inside the piece's box:
     - shapes: rounded rectangles, lines (solid or dashed), circles
     - text runs: font, size, colour, alignment, box
     - icons: Twemoji id and box
   - The screen draws the parts as SVG and HTML.
   - The PDF draws the same parts with pdf-lib and HarfBuzz.
   - This is how papers and frames already stay in step. Layout is unit-testable in core.
2. **Bundled SVG artwork per piece with text laid over it.**
   - Easy to make pretty, but the artwork's colours could not follow the book style.
   - The PDF's SVG reader handles only filled paths, so dashed lines and strokes would need rasterising.
   - Rejected.
3. **Build pieces from existing elements** (a group of text, stamp and tape).
   - The app has no grouping, so moving a "ticket" would mean moving five elements, and it would fall apart on
     resize.
   - Rejected.

## Design

### Saved data

New element type in `src/core/model.ts`:

```
{ id; type: 'piece'; box; rotation; kind: PieceKind; fields: Record<string, string>; color: string /* #rrggbb accent */ }
PieceKind = 'ticket' | 'boarding' | 'postcard' | 'tag' | 'day'
```

- `fields` holds only the keys listed below for that kind. On load:
  - unknown keys are dropped
  - values are strings, clipped to the existing `LIMITS.stringChars`
  - missing keys mean empty
- An unknown `kind` makes the element unreadable, so it is skipped like other damaged elements.
- `color` must be `#rrggbb`.
- For Day details, `weather` and `mood` hold one of the icon ids below or are empty. Other values are dropped.

### The five pieces

All sizes are in mm. Each kind has a fixed aspect ratio, and resizing keeps it. Every part is laid out as a
fraction of the box, so the piece scales as a whole: text size scales with the box too.

| Kind | Default size | Fields (label → key) | Look |
|---|---|---|---|
| Ticket | 70 × 32 | What (`title`, e.g. "Train", "Museum"), Place (`place`), Date (`date`), Number (`number`) | Paper card in a light tint of the accent, with notched half-circle cut-outs on the top and bottom edges at the stub. A dashed tear line divides the main part (title big, place and date below) from the stub (number). |
| Boarding pass | 96 × 40 | From (`from`), To (`to`), Flight (`flight`), Seat (`seat`), Date (`date`), Name (`name`) | White card with a solid accent band along the top reading "BOARDING PASS". From and To are large 3-letter-style text with a ✈ icon between. Flight, Seat, Date and Name sit in small labelled cells. A decorative bar strip runs along the right edge. |
| Postcard | 90 × 60 | Place (`place`), Message (`message`), To (`to`) | Cream card with a thin accent border. "Greetings from" sits above the place in big heading font. A dashed vertical divider separates it from the right part, which has a stamp-shaped rectangle in the accent and address lines with the To text. The message (body font, up to 4 lines) sits under the place. |
| Luggage tag | 40 × 70 | Name (`name`), From (`from`), To (`to`) | A tag shape (rectangle with the top corners cut) in a tint of the accent, with a reinforced hole circle near the top. NAME, FROM and TO labels each have their value on a line below. |
| Day details | 70 × 34 | Place (`place`), Weather (`weather`, icon choice), Mood (`mood`, icon choice), Distance (`distance`) | White card with a thin accent border. Each row starts with an icon: 📍 then the place; the weather icon then its label; the mood icon then its label; 🥾 then the distance. Empty rows are hidden and the rest move up (rows sit from the top). |

- **Call:** the builder tunes the exact positions, tints and proportions by eye from screenshots. They become
  fixed constants in the one layout function per kind.
- Labels on the pieces ("BOARDING PASS", "Greetings from", "NAME"…) are fixed English text.

### Weather and mood icons

| Weather (id → label, Twemoji) | Mood (id → label, Twemoji) |
|---|---|
| sunny → Sunny, 2600 | happy → Happy, 1f600 |
| partly → Partly cloudy, 26c5 | loved → Loved it, 1f60d |
| cloudy → Cloudy, 2601 | tired → Tired, 1f634 |
| rain → Rain, 1f327 | party → Celebrating, 1f973 |
| snow → Snow, 2744 | exhausted → Worn out, 1f62b |
| windy → Windy, 1f32c | thoughtful → Thoughtful, 1f914 |

Other icons used: ✈ `2708` (boarding pass), 📍 `1f4cd` and 🥾 `1f97e` (day details).

### Fonts and colours

- Big text (ticket title, the places, "BOARDING PASS", From and To) uses `STYLES[theme].headingFont`.
- Everything else uses `bodyFont`.
- Text colour is `STYLES[theme].ink`. On the boarding-pass band it is white.
- Sizes are multiplied by `FONT_SCALE[font]` as elsewhere.
- **Call:** fonts and ink are read from `book.theme` at draw time and are not stored on the piece, the same as
  captions in project 2. The accent colour is stored, because the user can change it.
- The default accent for a new piece is `STYLES[theme].stamp[0]`.
- `applyStyle` restyles a piece's accent only when it is still the old style's default, following the existing
  `restyleText` rule for stamps.

### Fitting text

Each text slot has a box and a maximum line count:

- 1 line for most slots
- 4 lines for the postcard message
- 2 lines for the ticket title and the place

The text is laid out with the same `layoutText` the PDF already uses. If it does not fit, the font shrinks in 5%
steps down to 70%. If it still does not fit, the last line is cut with "…". The same function decides this for
screen and print, and the screen draws the lines it returns (it never re-wraps in the browser), so line breaks
match.

- **Call:** this needs `layoutText` measurements in the browser. (Corrected after the builder check: the editor does not load HarfBuzz or the fonts today; export loads them
  when it runs. See Details settled 2.) The builder decides whether to lay pieces out with HarfBuzz on screen (preferred, exact) or
  measure with canvas `measureText`. In either case one fitting function in core takes a "measure" callback, and
  a test checks that screen and PDF give the same lines for sample text.

### Shared drawing

- `src/core/pieces.ts` exports:
  - `PIECE_KINDS`
  - `PIECE_SIZE`
  - `PIECE_FIELDS: Record<PieceKind, {key, label}[]>`
  - `WEATHER` and `MOOD` (ids, labels, Twemoji ids)
  - `pieceParts(el, theme, measure): Part[]`
- `Part` is one of:
  - `{ shape: 'rect', box, radius, fill?, stroke?, dash?, cut? }`
  - `{ shape: 'line', from, to, stroke, dash? }`
  - `{ shape: 'circle', centre, r, fill?, stroke? }`
  - `{ shape: 'text', box, lines, font, sizeMm, color, align }`
  - `{ shape: 'icon', box, twemoji }`

  Units are mm and coordinates are relative to the piece's top-left. The notched ticket and the tag shape need a
  path. **Call:** add `{ shape: 'path', d, fill?, stroke? }` with a small SVG path string in mm. Both renderers can
  draw it (the PDF through `drawSvgPath`).
- The screen draws the parts in one `<svg>` sized to the box. Text is drawn as SVG `<text>`, one `<tspan>` per
  line from `lines`, so the browser never re-wraps it.
- The PDF draws the same parts inside the element's rotated frame, as stamps do now.

### Editor

**Toolbar:** **Add piece** (icon: ticket) is placed after **Add stamp**. It opens a menu (a menu button with five
items) and adds the chosen piece to the target page, centred, at its default size, with empty fields. The new
piece is selected.

Inspector for a piece:
- One text field per field key, with its label. The Postcard Message is multi-line, and Day details Distance is a
  short field.
- Weather and Mood are radiogroups of their icons with labels, reusing `SwatchGroup`, plus a "None" option.
- The accent colour uses the colour field already used for stamps and tape.
- Rotation and Delete work as for other elements.

Resizing:
- Resize handles keep the kind's aspect ratio. **Call:** the builder uses the existing resize code with an
  aspect lock for pieces.
- The minimum size is the existing minimum, scaled to keep the aspect.

### Auto-layout

Unchanged. New books get no pieces.

## Details settled after the builder check

1. **A new piece comes filled with example text.**
   - **Call.** The example values are real field values: they show in the Inspector as ordinary text and print
     if left unchanged. So the screen and the PDF still match and need no editor-only placeholders.
   - The examples:
     - Ticket: "Train", "Kathmandu", the date, "042".
     - Boarding pass: "KTM", "PKR", "YT 671", "12A", the date, the book's author.
     - Postcard: the book's title as Place, "Wish you were here!", "Everyone at home".
     - Luggage tag: the book's author, "Home", the book's title.
     - Day details: Place empty, Weather Sunny, Mood Happy, Distance empty.
   - "The date" is the page's day date (`Day N` of the trip, from `book.dateRange`) when the page is a day page,
     otherwise the trip's first date, otherwise empty. It uses the short form used by day headings.
   - A Day details card with every row empty draws just its card. It always has at least Weather and Mood when
     first added.
2. **Text measuring in the editor.**
   - **Call:** the screen lays pieces out with HarfBuzz, exactly as the PDF does, so line breaks match by
     construction.
   - HarfBuzz and only the fonts the current style uses (heading and body font, at most 2 files) load lazily, the
     first time a page with a piece is shown or **Add piece** is used. They are cached for the session through
     the same loader the export uses.
   - Until they are ready, a piece draws its shapes and icons with no text. The text appears when loading
     finishes, typically well under a second, because the files are already in the browser cache from the app's
     own origin.
   - The editor's start-up does not change for books with no pieces.
   - Unit tests pass a measure function backed by HarfBuzz in Node, as the PDF tests already do.
3. **The new Twemoji images are icons for pieces only.**
   - **Call.** They go into `public/stickers/` with their credits, but are not added to `index.json`, so the
     sticker tray is unchanged.
4. **The Mood row shows its icon and its label,** like Weather.

## What is left to the builder

- The exact geometry, tints and proportions of each piece, tuned with light and dark screenshots of each kind and
  a sample book page. The values stay fixed constants in the one layout function per kind.
- Whether screen layout uses HarfBuzz or canvas measurement (see Fitting text). Matching lines is the requirement.
- Test layout, following the existing tests. It must include:
  - an old-book round-trip
  - one undo step per action
  - serialize validation (unknown kind, unknown keys, bad weather or mood)
  - a screen-vs-PDF test that the lines of each text slot match
  - an e2e test that adds a boarding pass and a day-details card, fills them in, exports, and finds their text in
    the PDF
