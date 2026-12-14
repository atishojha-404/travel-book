# Back Cover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A built book gets a filled back cover (blurb, photo strip, facts line, closing line, decorative barcode),
made of ordinary role-tagged elements, and refillable from the Book style panel.

**Architecture:** New roles on text, photo and doodle elements mark what the back cover made. A new module
`src/core/layout/backCover.ts` builds those elements and provides the `fillBackCover` op. `autoLayout` calls the op
on a new book. The style rules (`roleDefault`, `restyleText`) learn a page "place" so back text gets the cover's
cream-or-ink colour. The Book style panel gets a Fill/Refill button.

**Tech Stack:** Vite 6, React 19, TypeScript, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-back-cover-design.md` (the spec is the authority; read its "Calls made
after the builder check").

## Global Constraints

- The saved format stays `version: 1`. All new fields are optional.
- No network at run time (the CSP is self-only).
- The screen (`src/ui/render/*`) and the PDF (`src/core/pdf/draw.ts`) draw back elements with the existing element
  code. Add no new drawing code.
- New roles, exactly:
  - `TextRole` gains `'back-blurb' | 'back-line'`;
  - `PhotoRole` gains `'back-photo'`;
  - the doodle element gains `role?: 'back-barcode'`.
- Exact copy:
  - closing sentence "Every page is a day we don't want to forget.";
  - bottom-left "Until the next trip";
  - small centre "Made with Travel Book";
  - buttons "Fill the back cover" and "Refill the back cover";
  - hint "Replaces the blurb, photos and marks it made; anything you added stays".
- Sizes:
  - blurb 14 pt (body font) in a box `0.8·s.w` wide, centred, top at `s.y + 0.12·s.h`;
  - facts line 12 pt, "Until the next trip" 12 pt, year 9 pt, "Made with Travel Book" 8 pt (all heading font);
  - barcode 30 × 12 mm with 28 bars;
  - polaroid width `min(40, (s.w − 2·gap) / 3)` mm;
  - the strip is dropped when its row height is under 25 mm.
- Colour: on the back page, back-role text and barcode strokes are `CREAM` when the cover design is not
  `'illustrated'`, and the style's ink otherwise.
- Commits: a short imperative subject plus a body explaining why. No `Co-Authored-By` trailer.

## Review Focus

1. A book whose back already has owner elements (stickers, own text) is refilled. Owner elements stay, with their
   ids and positions unchanged. Pinned in Task 2.
2. The cover design is switched Kraft → Illustrated → Cloth. Back text and barcode flip cream → ink → cream, and the
   owner's own text on the back does not change colour. Pinned in Task 2.
3. A trip with no dates, no crew, no pieces and 1 photo that is the cover hero gives:
   - a blurb with only the closing sentence;
   - no strip and no facts line;
   - no year;
   - no "0" anywhere.

   Pinned in Task 2.
4. Every trim preset (`PAGE_PRESETS`) keeps every back element inside the safe box. Pinned in Task 2.
5. A saved book with the new roles reloads with them intact, and an unknown doodle role is dropped without losing
   the doodle. Pinned in Task 1.

---

### Task 1: Roles, saving and the back's colour rule

**Files:**
- Modify: `src/core/model.ts` (TextRole, PhotoRole, doodle `role?`)
- Modify: `src/core/serialize.ts:74-75` (TEXT_ROLES, PHOTO_ROLES) and the doodle validation
- Modify: `src/core/styles.ts` (`roleDefault`, `sizeFactor`, `restyleText`)
- Modify: callers `src/core/look.ts:55,141`, `src/core/layout/diary.ts:59`, `src/ui/Editor/Editor.tsx:247`
- Test: `tests/unit/styles.test.ts` (or the existing roleDefault test file), `tests/unit/serialize.test.ts`

**Interfaces:**
- Produces:
  - `export type PagePlace = 'cover' | 'back' | 'inside'` in `styles.ts`;
  - `roleDefault(style: StyleId, cover: CoverDesign, role: TextRole | null, place: PagePlace): { font: FontId; color: string }`;
  - `restyleText(el: TextEl, from: Look, to: Look, place: PagePlace): TextEl`;
  - `export const placeOf = (kind: PageKind): PagePlace`.
- `'back-blurb'` takes the body font and `sizeFactor`'s kalam base. `'back-line'` takes the heading font. On
  `place === 'back'` both roles are `CREAM` unless the cover is `'illustrated'`. The existing cover rule is unchanged
  (`place === 'cover'` replaces `onCover === true`).

- [ ] **Step 1: Write failing tests:**
  - `roleDefault('diary','kraft','back-blurb','back')` gives `{ font: STYLES.diary.bodyFont, color: CREAM }`;
  - `roleDefault('diary','illustrated','back-line','back').color === STYLES.diary.ink`;
  - `roleDefault('diary','kraft','back-line','inside').color === STYLES.diary.ink`;
  - the existing cover cases still hold with `'cover'`;
  - serialize round-trips a back page with a `'back-blurb'` text, a `'back-photo'` photo and a doodle with
    `role: 'back-barcode'`;
  - a doodle with `role: 'nonsense'` loads with the role removed and the strokes kept.
- [ ] **Step 2: Run** `npx vitest run tests/unit/styles.test.ts tests/unit/serialize.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** the types, the serialize lists and the doodle role check. Change the `roleDefault` and
  `restyleText` signatures and update every caller:
  - `look.ts:55` passes `'cover'`;
  - `look.ts:141` passes `placeOf(p.kind)`;
  - `diary.ts` `text()` passes `coverDesign !== undefined ? 'cover' : 'inside'`;
  - `Editor.tsx:247` passes `'inside'`.
- [ ] **Step 4: Run** `npx tsc --noEmit && npx vitest run`. Expect all PASS.
- [ ] **Step 5: Commit** ("Teach the style rules about back cover roles").

### Task 2: Build and refill the back cover

**Files:**
- Create: `src/core/layout/backCover.ts`
- Modify: `src/core/layout/specialPages.ts` (extract `tripCounts`; `tripStats` uses it)
- Modify: `src/core/layout/diary.ts:358` (`autoLayout` fills the back)
- Modify: `src/core/look.ts` (`setCoverDesign` recolours back roles)
- Test: `tests/unit/back-cover.test.ts`; adjust any `autoLayout` test that expected an empty back

**Interfaces:**
- Consumes (Task 1): `roleDefault(..., 'back')`, `restyleText(..., 'back')`, and the new roles.
- Produces:
  - `export function tripCounts(book: Book): { days: number; photos: number; places: number; km: number; crew: number }` in `specialPages.ts`;
  - `export function backBlurb(book: Book): string`;
  - `export function backFacts(book: Book): string`, which returns `''` when there are no facts;
  - `export function backElements(book: Book, items: MediaItem[], side: 'left' | 'right'): Element[]`;
  - `export const isBackElement = (e: Element): boolean`, true for the four roles and for a back photo's tape;
  - `export const fillBackCover = (items: MediaItem[]): Op`, which returns the same book when there is no back page.
- The tape of a back photo has id `${photo.id}.tape`. Refill removes a tape whose id is `<removed photo id>.tape`.
- The back page's side is `pageSide(index of the back page)`. `autoLayout` pads first, then applies
  `fillBackCover(items)` to the padded book.
- The barcode is one doodle made with `doodleFromStrokes` (`{ simplify: false }`), with 28 vertical strokes and
  `role: 'back-barcode'`.
  - Bar `i`'s width comes from `[0.35, 0.7, 1.1][hash(book.title + i) % 3]` mm.
  - Bars are evenly spaced across 30 mm and run the full 12 mm minus the year line.
  - The stroke colour is the back colour rule's colour for `'back-line'`.
- `setCoverDesign` (`look.ts` ~line 98), after repainting the back paper, does two things:
  - maps back-page texts with back roles through `restyleText(e, {style, cover: from}, {style, cover: design}, 'back')`;
  - recolours barcode strokes whose colour equals the old `'back-line'` colour to the new one.

- [ ] **Step 1: Write failing tests** in `back-cover.test.ts`:
  - **`backBlurb`**:
    - 3 days with crew of 6 gives "Three days, 2 – 4 November 2024. Six friends, one trip. Every page is a day we
      don't want to forget." (use `formatRange`'s exact output);
    - 15 days gives "15 days, …";
    - crew 1 named "James" gives "James's trip.";
    - crew 1 named "  " gives no crew sentence;
    - undated with no crew gives only the closing sentence.
  - **`backFacts`**:
    - "3 days · 248 photos · 12 places · 86 km";
    - "1 day · 1 photo";
    - `''` when every count is 0.
  - **`backElements`** on the 8in diary book with 6 picks over 6 days:
    - order is blurb, then the photos (each followed by its tape), then the facts, "Until the next trip", the
      barcode, the year and "Made with Travel Book";
    - 3 photos, none of them the cover hero;
    - every text is `CREAM` on kraft.
  - **Every `PAGE_PRESETS` entry, both sides:** every element's rotated bounds sit inside `safeBox`.
  - **Small trims:**
    - on a 60 × 60 mm trim (safe 5, gutterSafe 5) the strip is gone, the blurb and the "Until the next trip" row
      stay, and "Made with Travel Book" is gone;
    - in general, "Made with" is never present when it would overlap the left text or the barcode horizontally.
  - **Review Focus 3** case: no dates, no crew, no pieces, one photo that is the hero.
  - **`fillBackCover`**:
    - on a book whose back has an owner sticker and an owner text plus a previous fill, the owner elements keep
      their ids and boxes, old back-role elements and their tapes are gone, and there is exactly one new set;
    - `History` counts it as one undo step.
  - **`autoLayout`**: the built book's last page is `'back'` with a non-empty blurb.
  - **`setCoverDesign`**: kraft → illustrated turns back texts and bars to ink, → cloth turns them `CREAM`, and an
    owner text (role-less, ink) on the back is unchanged.
  - **`hash`**: the same title twice gives identical barcode strokes.
- [ ] **Step 2: Run** `npx vitest run tests/unit/back-cover.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** `tripCounts` (move the counting out of `tripStats`, which then formats from it),
  `backCover.ts` (reuse `polaroid()` with no caption, `rotatedBounds`, `safeBox`, `fitWidth`, `formatRange`), the
  `autoLayout` change and the `setCoverDesign` change. Spelled numbers:
  `['One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve']`.
- [ ] **Step 4: Run** `npx tsc --noEmit && npx vitest run`. Expect all PASS. Fix existing tests that assumed
  `elements: []` on the back by asserting the new content, not by deleting them.
- [ ] **Step 5: Commit** ("Fill the back cover from the trip").

### Task 3: Fill/Refill in Book style, and the end-to-end check

**Files:**
- Modify: `src/ui/Editor/BookStylePanel.tsx` (gains an `items` prop and a "Back cover" section)
- Modify: `src/ui/Editor/Editor.tsx:312` (passes `items`)
- Test: `tests/unit/book-style.test.tsx`, new `tests/e2e/back-cover.spec.ts`

**Interfaces:**
- Consumes (Task 2): `fillBackCover(items)`, `isBackElement`.
- The section has an `h3` "Back cover" (class `tb-editor__section`, like "Cover"). Under it:
  - a `Button size="sm"` labelled "Refill the back cover" when the back page has any `isBackElement`, else "Fill
    the back cover";
  - the hint (`tb-hint`, linked with `aria-describedby`).
  
  With no back page the section is not rendered.

- [ ] **Step 1: Write failing unit tests:**
  - a book with an empty back shows "Fill the back cover", and clicking it fills the back (blurb present) in one
    undo step;
  - the label then reads "Refill the back cover";
  - with no back page there is no "Back cover" heading.
- [ ] **Step 2: Run** `npx vitest run tests/unit/book-style.test.tsx`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Write the e2e** `tests/e2e/back-cover.spec.ts`, following the 'a doodle prints' pattern in
  `edit.spec.ts` (`__tbTrace` init script, open the `trip` fixture with the filechooser):
  - build the book, go to the last spread and see "Until the next trip" and "Every page is a day we don't want to
    forget.";
  - export and check the trace has, on the last page, a text event "Until the next trip" and a doodle event;
  - no page errors.
- [ ] **Step 5: Run** `npx tsc --noEmit && npx vitest run && npx playwright test`. Expect all PASS.
- [ ] **Step 6: Screenshot** the back page in the editor, light and dark, at 1600 × 900 with the `trip-gps` fixture
  (a throwaway script in the scratchpad, not committed) to
  `/tmp/claude-1000/s/012285209984/scratchpad/back-cover.png` and `back-cover-dark.png`.
- [ ] **Step 7: Commit** ("Offer Fill the back cover in Book style").
