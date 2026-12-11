# Travel Pieces and Day Details Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tickets, boarding passes, postcards, luggage tags and a day-details card become one new element type,
`piece`. Each piece is drawn identically in the editor and the PDF.

**Architecture:**
- `src/core/pieces.ts` turns a piece into a list of parts in mm: shapes, icons and text slots.
- `src/core/pieceText.ts` fits each text slot with HarfBuzz (`layoutText`) and returns glyph outlines.
- The editor draws those same outlines as SVG paths, so line breaks and letter shapes match the PDF exactly.
- The PDF draws them through pdf-lib.
- In the editor, HarfBuzz and the style's fonts load lazily, the first time a piece is shown.

**Tech Stack:** React 19, TypeScript, Vite 6, Vitest (happy-dom), Playwright, pdf-lib, harfbuzzjs.

**Spec:** `docs/superpowers/specs/2026-12-11-travel-pieces-design.md`. It is binding. Its "Details settled after
the builder check" section overrides older lines.

**Branch:** `travel-pieces`, from `main`.

## Global Constraints

- The saved format stays `version: 1`.
  - New element: `{ id; type: 'piece'; box; rotation; kind: PieceKind; fields: Record<string,string>; color: '#rrggbb' }`.
  - `PieceKind = 'ticket' | 'boarding' | 'postcard' | 'tag' | 'day'`.
  - An unknown kind skips the element.
  - Unknown field keys are dropped.
  - Values are clipped to `LIMITS.stringChars`.
  - A bad `weather` or `mood` value is dropped.
  - A bad colour skips the element.
- Fields and labels:

  | Kind | Fields (label `key`) |
  |---|---|
  | ticket | What `title`, Place `place`, Date `date`, Number `number` |
  | boarding | From `from`, To `to`, Flight `flight`, Seat `seat`, Date `date`, Name `name` |
  | postcard | Place `place`, Message `message`, To `to` |
  | tag | Name `name`, From `from`, To `to` |
  | day | Place `place`, Weather `weather`, Mood `mood`, Distance `distance` |

- Default sizes in mm, with the aspect ratio locked:
  - ticket 70×32
  - boarding 96×40
  - postcard 90×60
  - tag 40×70
  - day 70×34
- Weather: id → label → Twemoji
  - sunny → Sunny → 2600
  - partly → Partly cloudy → 26c5
  - cloudy → Cloudy → 2601
  - rain → Rain → 1f327
  - snow → Snow → 2744
  - windy → Windy → 1f32c
- Mood: id → label → Twemoji
  - happy → Happy → 1f600
  - loved → Loved it → 1f60d
  - tired → Tired → 1f634
  - party → Celebrating → 1f973
  - exhausted → Worn out → 1f62b
  - thoughtful → Thoughtful → 1f914
- Other icons: ✈ `2708`, 📍 `1f4cd`, 🥾 `1f97e`.
- New Twemoji files: `26c5 2601 1f327 1f32c 1f62b 1f914 1f97e`.
  - Download them unmodified from https://github.com/jdecked/twemoji `assets/svg/` (branch `main`) into
    `public/stickers/`. The download was approved on 2026-12-11.
  - Credit them in `public/stickers/CREDITS.md`.
  - Do **not** add them to `index.json`, so the tray is unchanged.
- Fonts:
  - Big text uses `STYLES[theme].headingFont`, the rest `bodyFont`.
  - Colour is `STYLES[theme].ink`, except white on the boarding-pass band.
  - Size × `FONT_SCALE[font]`.
  - Kalam is the fallback font, as in the PDF.
- The default accent is `STYLES[theme].stamp[0]`. `applyStyle` moves an accent only while it is still one of the
  old style's stamp colours, the same rule as stamps (`src/core/look.ts:141`).
- Text fitting:
  - Max lines: 1 per slot; postcard message 4; ticket title 2; place 2.
  - If the text doesn't fit, shrink in 5% steps down to 70%, then cut the last line with "…".
  - One function decides this for both screen and PDF.
- Screen startup is unchanged for books without pieces. HarfBuzz and the fonts (heading, body and kalam) load only
  when a piece is first shown or **Add piece** is used. Until then a piece draws its shapes and icons without text.
- No network access at run time. Old books are unchanged: the legacy fixture, the Diary snapshot and the PDF
  output are all identical.
- Each user action is one undo step. Commits have no co-author line. Never push.

## Review Focus

1. **Very long text in every slot** (a 300-character place name). It must stay inside the piece and be cut with
   "…", with the same lines on screen and in the PDF. (Task 3 test.)
2. **A Devanagari place name.** It must draw with the Kalam fallback on both sides. (Task 3 test.)
3. **A piece rotated and resized very small.** Text scales with the box and the aspect stays locked. (Tasks 5 and
   6 tests.)
4. **Changing the book style** moves a piece's accent only if it was the default. Fonts and ink follow the style.
   (Task 1 and Task 4 tests.)
5. **A book whose only piece is on the cover or a crew page.** It is drawn there too, with no page-kind
   assumptions. (Task 5 test.)

---

### Task 1: Saved data, example values and edits for pieces

**Files:**
- Modify: `src/core/model.ts`, `src/core/serialize.ts` (`readElement`), `src/core/ops.ts`, `src/core/look.ts:141`
  (accent restyle)
- Create: `src/core/pieces.ts` (data part only: constants and `newPiece`)
- Test: `tests/unit/serialize.test.ts`, `tests/unit/ops.test.ts`, `tests/unit/look.test.ts`, new
  `tests/unit/pieces.test.ts`

**Interfaces:**
- Produces, from `model.ts`:
  - `PieceKind`
  - `PIECE_KINDS`
  - the element union member `type: 'piece'`
- Produces, from `pieces.ts`:
  - `PIECE_LABEL: Record<PieceKind,string>`: Ticket, Boarding pass, Postcard, Luggage tag, Day details
  - `PIECE_SIZE: Record<PieceKind,{w,h}>`
  - `PIECE_FIELDS: Record<PieceKind,{key:string,label:string}[]>`
  - `WEATHER` and `MOOD`: `{ id, label, twemoji }[]`
  - `newPiece(kind, book, page, centre: {x,y}): PieceEl`. It fills the example values from spec Details 1:
    - "the date" is the day page's date, or the trip's first date, or `''`, formatted by `shortDate` from
      `src/core/dates.ts`
    - the day card gets `weather:'sunny'` and `mood:'happy'`
    - the accent is `STYLES[book.theme].stamp[0]`
    - rotation is 0
- Produces, from `ops.ts`:
  - `setPieceField(pageId, elId, key, value): Op`. It sets the field, or removes the key when `value === ''`. It
    returns the same book when nothing changes. Keys not in `PIECE_FIELDS[kind]` are ignored.

- [ ] **Step 1: Write the failing tests.**
  - serialize:
    - every kind round-trips
    - unknown kind → skipped
    - unknown field key dropped
    - `weather:'hail'` dropped
    - colour `'red'` → skipped
    - over-long value clipped
    - the legacy fixture is unchanged
  - pieces:
    - `newPiece('boarding', …)` on a day-2 page of a trip starting 2024-11-02 has `date` equal to
      `shortDate('2024-11-03')`
    - `name` equals `book.author`
    - box centred at `centre` with size `PIECE_SIZE.boarding`
    - day card: `weather 'sunny'`, `mood 'happy'`, `place` absent
  - ops: `setPieceField` sets, removes on `''`, ignores foreign keys, and returns the same book when unchanged
  - look: `applyStyle('minimal')` on a diary book changes a piece with diary `stamp[0]` to minimal `stamp[0]`, and
    leaves a hand-picked `#123456` alone
- [ ] **Step 2:** Run `npx vitest run tests/unit/serialize.test.ts tests/unit/pieces.test.ts tests/unit/ops.test.ts
  tests/unit/look.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. Rendering switches (`PageView`, `draw.ts`) get a `case 'piece'` that draws nothing
  for now, so TypeScript is exhaustive. Later tasks fill them in.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: all PASS.
- [ ] **Step 5:** Commit: "Save travel pieces and give new ones example text".

### Task 2: The icons and the shapes of each piece

**Files:**
- Create: the 7 Twemoji SVGs in `public/stickers/`
- Modify: `public/stickers/CREDITS.md`, `src/core/pieces.ts` (layout)
- Test: `tests/unit/pieces.test.ts`, `tests/unit/licenses.test.ts` (if it checks the credits list)

**Interfaces:**
- Produces, in `pieces.ts`:
  - `type Part`, one of:
    - `{ shape:'rect', box, radius, fill?, stroke?, strokeW?, dash? }`
    - `{ shape:'path', d, fill?, stroke?, strokeW?, dash? }`: SVG path in mm
    - `{ shape:'line', from, to, stroke, strokeW, dash? }`
    - `{ shape:'circle', centre, r, fill?, stroke?, strokeW? }`
    - `{ shape:'icon', box, twemoji }`
    - `{ shape:'slot', box, text, font: FontId, sizeMm, maxLines, align, color }`
  - Units are mm and coordinates are relative to the piece's top-left, y down.
  - `pieceParts(el: PieceEl, theme: StyleId): Part[]` gives, for each kind:
    - the look in spec "The five pieces", laid out as fractions of `el.box`
    - for day details, hidden empty rows, with the rest moving up from the top
    - tints derived from `el.color` through one helper `tint(hex, amount)`
    - slots use the theme's heading font for big text and the body font otherwise, with size already multiplied
      by `FONT_SCALE`
  - `icon(id): string`: the bundled sticker id `tw:<hex>`

- [ ] **Step 1:** Download the 7 SVGs. Check each is valid SVG text, unmodified. Add their rows to CREDITS.md.
- [ ] **Step 2: Write failing tests:**
  - Every part of every kind lies inside `[0,w]×[0,h]` for the default size and for half and double size.
  - Parts scale linearly: at double the box, every coordinate doubles.
  - Boarding has a filled band part, an icon part `2708`, and slots for from, to, flight, seat, date and name.
    The band slot colour is `#ffffff`.
  - Day details with only `weather` set has exactly one icon row plus its label slot, placed at the top row's
    position.
  - Slot fonts: on minimal, big slots use `playfair` and others `nunito`. On diary, `caveat` and `kalam`.
  - Ticket: title `maxLines` 2. Postcard message `maxLines` 4.
  - Every referenced Twemoji file exists in `public/stickers/`.
- [ ] **Step 3:** Run `npx vitest run tests/unit/pieces.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement the five layout functions. The starting geometry follows the spec's table. The final
  tuning happens by eye in Task 6.
- [ ] **Step 5:** Run `npx tsc -b && npx vitest run`. Expected: PASS.
- [ ] **Step 6:** Commit: "Lay out the five travel pieces once for screen and print".

### Task 3: Fitting text into a slot

**Files:**
- Create: `src/core/pieceText.ts`
- Test: new `tests/unit/piece-text.test.ts`

**Interfaces:**
- Consumes: `layoutText`, `TextLayout` and `fontMetrics` from `src/core/pdf/text.ts`, and `Part` slots from
  Task 2.
- Produces:
  - `type PieceFonts = Partial<Record<FontId, ArrayBuffer>>`
  - `fitSlot(slot, fonts: PieceFonts): FittedText | null`. It returns null when the slot's font is not loaded.
  - `FittedText = { lines: { d: string; x: number; width: number }[]; sizePt: number; lineHeightPt: number;
    baselinePt: number; top: number }`. Glyph outlines are in pt, as `layoutText` returns them; `top` is in mm
    within the slot. Lines are vertically centred in the slot box.
  - The algorithm:
    1. Try 100%, 95%, … down to 70% of `sizeMm`, until `lines.length <= maxLines`.
    2. If it still doesn't fit at 70%, keep `maxLines` lines and drop the last line's trailing characters (by
       grapheme) until `line + '…'` fits the width.
    3. Re-shape that line.
  - Kalam is the fallback (`fonts.kalam`).

- [ ] **Step 1: Write failing tests.** Use real fonts read from `public/fonts` and HarfBuzz in Node, as
  `pdf.test.ts` does.
  - A short place fits at 100% on one line.
  - A 300-character place gives ≤ 2 lines at 70%, and the last line ends in "…" with its width ≤ the slot width.
  - The message wraps to ≤ 4 lines.
  - A Devanagari place (`पोखरा`) gives non-empty `d` through the Kalam fallback.
  - Missing font → null.
  - Results are deterministic: the same input gives identical output.
- [ ] **Step 2:** Run `npx vitest run tests/unit/piece-text.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit: "Fit piece text the same way for screen and print".

### Task 4: Pieces in the editor

**Files:**
- Create: `src/ui/render/PieceEl.tsx`, `src/ui/render/pieceFonts.ts`
- Modify: `src/ui/render/PageView.tsx` (`case 'piece'`), `src/platform/exportDeps.ts` (export `FONT_FILES`'s
  loader so it can be reused per font)
- Test: `tests/unit/render.test.tsx` or new `tests/unit/piece-render.test.tsx`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces:
  - `usePieceFonts(theme): PieceFonts | null`. It loads `harfbuzzjs`/`pieceText` by dynamic `import()`, fetches
    only the heading, body and kalam fonts, and caches them module-wide. It returns null until ready.
  - `loadFont(id: FontId): Promise<ArrayBuffer>` in `exportDeps.ts`. Export reuses it, so a font is fetched once
    per session.
  - `<PieceEl el theme scale />` renders one `<svg>` with `width = box.w*scale` and a viewBox in mm:
    - Shapes and paths are drawn as SVG elements.
    - Icons are drawn as `<image href>` of the bundled sticker URL.
    - Slots are drawn as `<path d>` per line, transformed from pt to mm (`PT_TO_MM`) and placed at the slot's
      x and top plus the line index × lineHeight plus the baseline.
    - With no fonts yet, slots are skipped.

- [ ] **Step 1: Write failing tests:**
  - A boarding pass renders an svg with a band rect of fill `el.color`, and an `image` whose href ends
    `2708.svg`.
  - Once fonts resolve, there is one `path[data-slot="from"]` per line, and its `d` equals `fitSlot(...)` for the
    same slot (the screen and PDF line-identity test).
  - Before fonts resolve, no slot paths.
  - A book with no pieces never calls the font loader (spy on `loadFont`).
  - Minimal theme: the slots' `data-font` attribute is `playfair` or `nunito`.
- [ ] **Step 2:** Run the focused test. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS, with the Diary snapshot unchanged.
- [ ] **Step 5:** Commit: "Draw travel pieces in the editor".

### Task 5: Pieces in the PDF

**Files:**
- Modify: `src/core/pdf/draw.ts` (`drawPiece`, the `case 'piece'` inside `inFrame`)
- Test: `tests/unit/pdf.test.ts`

**Interfaces:**
- Consumes: `pieceParts`, `fitSlot`, `ctx.deps.fonts` and `loadSticker` (the same path as stickers, cached by id).
- Produces:
  - `drawPiece(ctx, el, w, h)`. It converts y-down mm to the frame's y-up pt and draws:
    - rects as rounded rectangles
    - paths through `drawSvgPath`
    - dashes through a dash array
    - circles
    - icons through the sticker drawing
    - slot lines through `drawSvgPath(d)` at the same offsets as the screen
  - It traces each slot's text (`trace({type:'text', text})`) so the e2e test can find it.

- [ ] **Step 1: Write failing tests:**
  - A boarding pass on a content page produces trace texts for its from, to, flight, seat, date and name values.
  - The `2708` sticker is loaded through `loadSticker('tw:2708')`.
  - A piece on the cover page is drawn (trace present).
  - A rotated piece's content sits inside its rotation `cm`.
  - A legacy Diary book's PDF content streams are unchanged. Use the existing approach in `pdf.test.ts`/
    `legacy.test.ts`: an unchanged trace or operator count for a book with no pieces.
- [ ] **Step 2:** Run `npx vitest run tests/unit/pdf.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit: "Print travel pieces in the PDF".

### Task 6: Add piece, the piece Inspector, end-to-end check and screenshots

**Files:**
- Modify:
  - `src/ui/Editor/Editor.tsx`: the **Add piece** menu button after Add stamp (lucide `Ticket` icon)
  - `src/ui/Editor/Inspector.tsx`: the piece fields
  - `src/ui/Editor/ElementBox.tsx`: aspect always locked for pieces
  - `src/ui/theme.css`
- Create: `src/ui/Editor/PieceFields.tsx`
- Test: new `tests/unit/piece-editor.test.tsx`, `tests/unit/elementbox.test.tsx`, `tests/e2e/edit.spec.ts`

**Interfaces:**
- Consumes: `newPiece`, `setPieceField`, `PIECE_FIELDS`, `WEATHER`, `MOOD`, `SwatchGroup` (from
  `src/ui/Editor/PagePaper.tsx`), and the colour `Field` used for stamps.
- Produces:
  - The Add piece menu: a button with `aria-haspopup="menu"` and five `menuitem`s labelled from `PIECE_LABEL`.
    Arrow keys and Escape work, and focus returns to the button. Choosing one does
    `apply(addElement(page, newPiece(...)))` and selects the new piece.
  - `PieceFields({ el, onField(key, value), onColor(hex) })`:
    - one text `Field` per field (Message is multiline)
    - Weather and Mood as `SwatchGroup`s with icon images and labels, plus a "None" option that maps to `''`
    - Colour
  - **Call:** text fields commit on blur or Enter, as the existing `Field` does. That is one undo step per commit.

- [ ] **Step 1: Write failing tests** (real Editor + BookProvider, as `book-style.test.tsx` does):
  - The menu lists the five kinds.
  - Choosing Boarding pass adds one piece with the example values and selects it, in one undo step.
  - Editing From to "BKK" is one undo step and shows in the element.
  - Choosing Weather "Rain" sets `weather:'rain'`. "None" removes it.
  - Changing the colour is one undo step.
  - The menu is keyboard operable.
  - In `elementbox.test.tsx`: resizing a piece keeps its aspect without Shift, and has a minimum size.
- [ ] **Step 2:** Run the focused tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Add the e2e test to `edit.spec.ts`: "a boarding pass and day details print with their text".
  1. Add a Boarding pass. Set From "KTM" and To "PKR".
  2. Add Day details. Set Place "Pokhara".
  3. Export, and check the PDF downloads.
  4. Through the existing `__tbTrace` hook, expect trace texts "KTM", "PKR" and "Pokhara".
- [ ] **Step 5:** Run `npx tsc -b && npx vitest run && npx playwright test`. Expected: all PASS.
- [ ] **Step 6: Screenshots.** Save light and dark screenshots to
  `/tmp/claude-1000/s/012285209984/scratchpad/pieces-shots/`:
  - each of the five pieces in each of the four styles
  - a day page with a ticket and a day card
  - the Add piece menu open
  - the Inspector for a boarding pass and for day details
  - a PDF page with all five, rendered with `pdftoppm`, next to the editor

  View each one. Tune the geometry and tints only in `pieces.ts`, then re-run the tests.
- [ ] **Step 7:** Commit: "Add travel pieces to the editor".
