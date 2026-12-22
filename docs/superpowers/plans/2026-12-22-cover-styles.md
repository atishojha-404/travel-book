# Cover Styles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ten cover designs with any colour for the front and, separately, the back, with title places, patterns, collages and tick boxes for the back's parts.

**Architecture:** A design sets a cover page's paper and places ordinary photo and text elements marked with roles. `book.cover` and `book.backCover` record the choices; pure ops in core re-lay a cover when a choice changes. The only new drawing is the pattern and the movable dark band, described once in `paperSpec` and drawn by both renderers.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-12-22-cover-styles-design.md`

## Global Constraints

- Exact names, colours, sizes and copy come from the spec.
- A book made before this opens, draws, exports and restyles exactly as before until a new choice is made. Saved format stays `version: 1`; new fields are optional, and damaged ones are dropped one by one.
- Text colour, font or wording the owner changed is never changed; elements the owner added never move.
- Every choice is one undo step; choosing what is already chosen returns the same book object.
- Contrast of app-coloured words is at least 4.5:1 on every colour design, pattern included.
- Screen and PDF draw the same thing from the same `PaperSpec`.
- No new dependency. Nothing leaves the computer.
- Commits: short imperative subject plus a body saying why; no co-author line; never commit `.claude/` or `.superpowers/`.

## Review Focus

1. Trying every design in turn and returning to the first gives back the cover photo with its crop and filter, the stickers and hand-moved owner elements (Task 3).
2. A mid-grey such as `#7a7a7a` still gets readable words, with and without a pattern (Tasks 1, 2).
3. A long two-line title with dates, copy name and volume line fits in every design on A4 landscape without touching a photo (Tasks 3, 5).
4. A book with one photo, or none: no empty slot, no crash, right tiles greyed out, sensible fallbacks (Tasks 3, 4).
5. An older book whose back texts carry no `said`: ticks show right, unticking removes the right part (Task 4).

---

### Task 1: Saved fields and colours

**Files:** Modify `src/core/model.ts`, `src/core/serialize.ts`, `src/core/styles.ts`, `src/core/pdf/printShop.ts` (use the shared contrast). Create `src/core/coverColour.ts`. Test: new `tests/unit/cover-golden.test.ts`, new `tests/unit/cover-colour.test.ts`, `tests/unit/serialize.test.ts`.

**Interfaces:** Produces in `model.ts`:
- `CoverDesign` plus `'plain' | 'split' | 'framed' | 'window' | 'collage' | 'pattern'`; `PatternId = 'contours' | 'stripes' | 'dots'`; `TitlePlace = 'top' | 'middle' | 'bottom'`; `BackPart = 'blurb' | 'photos' | 'facts' | 'barcode' | 'until' | 'made'`.
- `PhotoLook { crop: Box; filter?: FilterId; brighten?: true }`.
- `CoverChoice { design: CoverDesign; illustration?; clothColor?; color?: string; pattern?: PatternId; titleAt?: TitlePlace; photoIds?: string[]; photoCount?: 2 | 3 | 4; keptPhotoId?: string; photoLooks?: Record<string, PhotoLook>; stickersOff?: true }` for `Book.cover`.
- `BackChoice = Partial<Omit<CoverChoice, 'titleAt' | 'stickersOff'>> & { off?: BackPart[] }` for `Book.backCover`; no `design` means Same as front.
- `Page.pattern?: PatternId`; `PhotoRole` plus `'cover-extra' | 'back-hero'`.

In `coverColour.ts`: `COVER_COLOURS: Record<string, string>`; `luminance(hex)`, `contrast(a, b)`; `isColourDesign(d)`; `inkOn(base: string, styleInk: string): string`; `patternInk(base: string, text: string): string`; `isVeryDark(hex): boolean`. In `styles.ts`: `roleDefault` and `restyleText` take a cover choice in place of a bare design (a bare design still works for the old four), so colour designs get `inkOn`.

- [ ] First, before any other change: golden tests that record, for each old design × style (16 books, fixed ids and photos), the pages' JSON after build, after switching design and back, and the PDF's drawing operators of cover and back. They must stay green through every task.
- [ ] Failing colour tests: the spec's 16 colours; `inkOn` picks the better of ink and `CREAM`, black or white for `#7a7a7a`, and at least 4.5 over a sweep of 4,096 colours × 4 style inks; `patternInk` keeps text at 4.5 or more over the same sweep and differs from the base; the six cloth colours keep today's cream; `isVeryDark` true for Charcoal, Navy, Burgundy, false for Forest.
- [ ] Failing serialize tests: every new field round-trips; each damaged one (bad hex, unknown pattern or place or part, ids not in the book, count 7, wrong types, thousands of `photoLooks`) is dropped alone and the book opens; an unknown front design still refuses as today, an unknown back design falls back to Same as front.
- [ ] Implement; `npx tsc -b`, full vitest; commit `Add cover colours and the fields cover styles need`.

### Task 2: Patterns and the movable band

**Files:** Create `src/core/pattern.ts`. Modify `src/core/paper.ts`, `src/ui/render/PageView.tsx`, `src/core/pdf/draw.ts`. Test: new `tests/unit/pattern.test.ts`, `paper`, `render`, `pdf` unit tests.

**Interfaces:** Consumes `Page.pattern`, `patternInk`, `inkOn`. Produces `patternShapes(id: PatternId, trim: { w; h }, bleed): PatternShape[]` in trim mm, `PatternShape = { kind: 'line'; pts: number[]; width: number } | { kind: 'rect'; box: Box } | { kind: 'dot'; x; y; r }`; `PaperSpec.cover: PatternId | null`; `PaperSpec.band: { y: number; h: number } | null` in mm (was a boolean).

- [ ] Failing tests: shapes cover the bleed box on 8 in square, A4 portrait and A4 landscape; the same input gives the same shapes; stripes 12 mm; dots 3 mm on a 12 mm grid, alternate rows shifted by half; contours are smooth (no kink over 40°), number under 400 lines and 40,000 points, and take under 100 ms; band rectangles for Top (as today), Middle, Bottom and the back's lower 45%.
- [ ] Failing render tests: the screen's SVG and the PDF's operators hold the same shapes in the same ink; swatches draw the pattern too; `withPaper` leaves `pattern` alone, as it does `illustration`.
- [ ] Implement; `npx tsc -b`, full vitest; commit `Draw cover patterns and a band that can move`.

### Task 3: Front cover designs

**Files:** Create `src/core/layout/coverLayout.ts` (all cover geometry; `coverSpots` and `layoutCover` move there from `diary.ts`). Modify `src/core/look.ts`, `src/core/layout/autoLayout.ts`, `src/core/styles.ts`, `src/core/layout/diary.ts`. Test: new `tests/unit/cover-designs.test.ts`, `look`, `layout`, `back-cover` unit tests.

**Interfaces:** Consumes Tasks 1 and 2. Produces:
- `titlePlaces(design): readonly TitlePlace[]`, `titleAtOf(choice): TitlePlace`
- `coverSpots(book, choice, hasDates): { title: Box; dates: Box; copyName: Box; volume: Box; hero: … | null; photos: Box[] }`
- ops `setCoverDesign(design, opts?)`, `setCoverColor(hex)`, `setCoverPattern(id)`, `setTitlePlace(place)`, `setCoverPhoto(photoId, slot?: number)`, `setCollageCount(n: 2 | 3 | 4, items)`
- `coverHeroId(book)` also finds the kept photo; `coverPhotoIds(book): string[]` lists what the front shows
- `designProblem(book, design): string | null`, the reason a design can't be chosen

- [ ] Failing tests for every design × title place × page size: title, dates, copy name and volume boxes inside the safe box, not overlapping each other or a photo (Photo: inside the band); photos at the spec's sizes and to the bleed; collage of 2, 3 and 4.
- [ ] Failing tests for changing: all ten designs in a chain and back again keep the photo, its crop, filter and brightening, the owner's elements, hand-set font, colour and wording; the title place is kept or defaults; the colour carries over from cloth and between colour designs, else Navy; stickers leave, return and move as specified; undo is one step; no change returns the same book.
- [ ] Failing tests for rebuild: every choice survives; a chosen photo survives though unpicked; a missing one is replaced; the older-book rule; Collage → Framed, colour photo designs → Plain, Photo → Kraft.
- [ ] Implement; golden tests green; `npx tsc -b`, full vitest; commit `Add six front cover designs and title places`.

### Task 4: The back cover's own design and parts

**Files:** Modify `src/core/layout/backCover.ts`, `src/core/look.ts`, `src/core/styles.ts`, `src/core/backRoles.ts`, `src/core/layout/autoLayout.ts`. Test: new `tests/unit/back-designs.test.ts`, `back-cover` unit tests.

**Interfaces:** Consumes Tasks 1 to 3. Produces ops `setBackDesign(design | 'same', items, opts?)`, `setBackColor(hex, items)`, `setBackPattern(id, items)`, `setBackPhoto(photoId, slot?)`, `setBackCollageCount(n, items)`, `setBackPart(part, on, items)`; `backParts(book, items): Record<BackPart, { on: boolean; problem: string | null }>`; `effectiveBack(book): CoverChoice` (its own choice, or what the front implies).

- [ ] Failing tests for following: each front design gives the back the spec says, before and after the back had its own design; the back's own design survives front, colour and style changes.
- [ ] Failing tests for each design on the back × page size: parts inside the free area and never overlapping, strips dropped where there is no room, `No room with this design` and `Nothing to show yet`; words readable; Photo's lower band; Illustrated's top third.
- [ ] Failing tests for parts: untick removes only that part; tick returns it to its place; edited wording elsewhere stays; hand-deleted parts show unticked and return on Refill and rebuild; an empty back fills; texts without `said` are recognised in English; `off` survives rebuild; strip unticked by default with a photo design but an owner-changed strip kept.
- [ ] Implement; golden tests green; `npx tsc -b`, full vitest; commit `Let the back cover have its own design and parts`.

### Task 5: Styles, looks, copies, volumes and print shop

**Files:** Modify `src/core/look.ts` (`applyStyle`), `src/core/bookLook.ts`, `src/core/serialize.ts` (`cleanLook`), `src/core/ops.ts` (`setAllPhotoFrames`), `src/core/pdf/plan.ts`, `src/core/pdf/volumes.ts`, `src/core/pdf/printShop.ts`, `src/core/printCheck.ts` if it misjudges the new photos, `src/ui/CrewScreen.tsx`. Test: `look`, `book-look`, `looks-store`, `copy-cover`, `volumes`, `cover-sheet`, `print-check`, `crew-screen` unit tests.

**Interfaces:** `Look.cover` gains `color`, `pattern`, `titleAt`, `photoCount`; `Look.back?: BackChoice` without photos (absent in older looks).

- [ ] Failing tests: a style sets the front and leaves an own back; a look carries both covers and never a photo id; an older look leaves an own back alone, a new one with Same as front resets it; a look with a photo design on a book with too few photos falls back as specified; "Use on all photos" frames skip cover-design photos and filters do not; a look's frame and filter skip them.
- [ ] Failing tests: a friend's own cover photo in each photo design (first of a collage), none in Plain and Pattern, with the Crew screen's `This cover has no photo.`; the name and volume lines sit in their boxes and overlap nothing; old designs at Top unchanged; spine colour and wrap with different front and back; no false print warnings from the six designs.
- [ ] Implement; golden tests green; `npx tsc -b`, full vitest; commit `Carry cover styles through looks, copies and volumes`.

### Task 6: The Book style panel

**Files:** Create `src/ui/Editor/CoverSection.tsx`, `src/ui/Editor/CoverColours.tsx`, `src/platform/photoColours.ts` (reads the thumbnail), `src/core/photoColours.ts` (pure). Modify `src/ui/Editor/BookStylePanel.tsx`, `src/ui/Editor/PagePaper.tsx`, `src/ui/Editor/Editor.tsx`, `src/ui/theme.css`. Test: `book-style`, `page-paper` unit tests, new `tests/unit/photo-colours.test.ts`; `tests/e2e/back-cover.spec.ts`, new `tests/e2e/cover-styles.spec.ts`.

**Interfaces:** Consumes Tasks 3 and 4's ops. Produces `photoColours(rgba: Uint8ClampedArray, w: number, h: number): string[]` (up to 5).

- [ ] Failing unit tests: section order and copy; only the chosen design's controls show; greyed tiles with their reason; arrow keys and names for every swatch group; the colour box previews live and commits once; the dark hint shows and is announced; the photo colours are distinct, stable and absent when the photo can't be read; tick boxes; `Open Book style` lands on the right section and shows that page; choosing the current value adds no undo step; "before the style" versions as today.
- [ ] Failing e2e: choose Plain colour and Sage for the front, Round photo and a photo for the back, untick the barcode, export, reopen: all kept; axe-style keyboard walk through the panel.
- [ ] Implement; `npx tsc -b`, full vitest, `npx playwright test`; commit `Give each cover its own controls in Book style`.

### Task 7: Look at every design

**Files:** Whatever the look shows needs tuning; README's feature list; `docs/ideas/2026-12-14-next-features.md`.

- [ ] Contact sheets from the real app and from the exported PDF: ten designs on both sides, the title places, 8 in square, A4 portrait and A4 landscape, long and short titles, all four styles. Looked at by eye; layout numbers tuned within the spec's allowance, with tests kept in step.
- [ ] Personal copy, two volumes, print-shop sheet, flipbook and spread images with new designs, looked at.
- [ ] README and ideas list updated; commit `Tune the cover designs by eye`.
