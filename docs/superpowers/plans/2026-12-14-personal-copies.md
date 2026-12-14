# Personal copies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each friend's exported copy can carry their own cover photo and an "Aisha's copy" line on the cover,
built at export time like the dedication page.

**Architecture:** Two optional saved fields: `CrewMember.coverPhotoId` and `Book.copyNameOnCover`. A pure
`coverForCopy(book, member)` in `src/core/pdf/plan.ts` builds the friend's cover from the book's cover. It uses
the existing `setCoverPhoto` op and adds a generated `copy-name` text element. `pagesForCopy` uses it, so the PDF
needs no new drawing code. The Crew screen gets the picker and a preview. The Export screen gets the checkbox.

**Tech Stack:** Vite 6, React 19, TypeScript, Vitest (happy-dom), Playwright, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-12-14-personal-copies-design.md`

## Global Constraints

- The saved format stays `version: 1`. No new required fields. `copyNameOnCover` is written only when it is
  `false`. Absent means on.
- `coverPhotoId` must name a photo in `book.photos`. If it does not, the reader drops it and the rest of the
  person loads.
- The friend's copy text is exactly `` `${name}'s copy` `` with the name trimmed, always `'s`. A name over 30
  code points is cut to 29 code points plus "…".
- The `copy-name` role behaves exactly like `dates` in `roleDefault` and `sizeFactor`. Its diary size is 22.
- Fitting uses `estimateTextHeightMm`. The steps are:
  1. Step down 1 pt from the role's size to 10 pt.
  2. If it still does not fit, keep stepping down to 7 pt.
  3. If it still does not fit, cut code points (adding "…") until it fits.
  The text never wraps onto a second line.
- Name position comes from `coverSpots` and `layoutCover`'s sticker spots, never from the current element boxes.
  - **Photo cover:** a box the safe box's width and 10 mm tall, directly under the `coverSpots` dates spot. If the
    cover has no `dates` text element, it goes directly under the title spot instead.
  - **Other designs:** the box runs from `s.x + m + st + 2` to `s.x + s.w - m - st - 2`, where `st` = 18 and
    `m` = 3. It is 12 mm tall and centred vertically on the sticker spots' centre line, `s.y + s.h - m - st/2`.
    If that width is under 40 mm, use the full safe-box width in a 12 mm line ending at the top of the sticker
    spots, `y = s.y + s.h - m - st - 12`.
  - The name is the last element on the cover.
- UI labels:
  - **Cover photo** (row heading)
  - **Choose cover photo**
  - **Use the book's cover**
  - **Same as the book** (hint)
  - **Their cover** (preview label)
  - **Put each friend's name on their cover** (checkbox, on both screens)
  - The Export screen's per-person label ends: "…each with their own dedication page and cover"
- The plain copy (`member === null`) gets the book's cover exactly as it is.
- Ops are pure `(b) => Book` and return the same book when nothing changes. Commits have no `Co-Authored-By`
  trailer. Each commit has a short imperative subject and a body explaining why.

## Review Focus

1. A friend whose chosen photo has since been removed from the book. The copy falls back to the book's cover
   photo and nothing crashes. Test in Task 2.
2. A long name or a non-Latin name (Devanagari "सुमन") stays on one line and in the box. Test in Task 2.
3. The owner changed the cover design (for example kraft → photo) after picking friends' photos. The friend's
   photo goes to the background on a photo cover. Test in Task 2.
4. Relinking renamed photos keeps the friend's choice. Test in Task 1.
5. Undo after choosing a friend's cover photo restores the previous choice in one step, and the crew page is
   untouched. Test in Task 1.

---

### Task 1: Saved fields, the role, and the op

**Files:**
- Modify:
  - `src/core/model.ts` (`CrewMember`, `Book`, `TextRole`)
  - `src/core/styles.ts:107-111` (`roleDefault`) and `src/core/style.ts` (`sizeFactor`) only if `copy-name`
    is not already covered by their defaults; `roleDefault` needs it in the `onCream` rule
  - `src/core/serialize.ts` (`TOP_ORDER`, `validate`, `parseProject`, relink remap)
  - `src/core/crew.ts` (new `setCopyNameOnCover`)
- Test: `tests/unit/serialize.test.ts`, `tests/unit/crew.test.ts`

**Interfaces:**
- Produces:
  - `CrewMember.coverPhotoId?: string`
  - `Book.copyNameOnCover?: boolean`
  - `TextRole` includes `'copy-name'`
  - `setCopyNameOnCover(on: boolean): Op` from `src/core/crew.ts`. Turning it on deletes the field, and
    turning it off sets `false`.
  - Crew cover photos are set with the existing `applyCrew(crew)`. `visible()` stays unchanged, so the crew
    page is not refreshed.
- `copy-name` is **not** added to serialize's `TEXT_ROLES`. It is never saved, because it is generated only
  for export.

- [ ] **Step 1: Write the failing tests**

In `serialize.test.ts`:
- `test('a crew member's coverPhotoId round-trips')`: `fromJson(toJson(book))` keeps
  `crew[0].coverPhotoId === book.photos[0].id`.
- `test('an unknown coverPhotoId is dropped and the person still loads')`: crew `[{ id:'c1', name:'Asha',
  coverPhotoId:'nope', note:'hi' }]` reads back as `{ id:'c1', name:'Asha', note:'hi' }`, with no
  `coverPhotoId` key.
- `test('a non-string coverPhotoId fails like other damaged crew')`: `coverPhotoId: 5` throws `InvalidProject`.
- `test('copyNameOnCover: false round-trips, absent stays absent, a non-boolean fails')`.
- `test('relink remaps a crew coverPhotoId')`: same pattern as the existing `facePhotoId` relink test, with
  `coverPhotoId` following the new id.

In `crew.test.ts`:
- `test('setting a cover photo changes the crew but not the crew page')`: pages are `toBe` the old pages, and
  `crew[0].coverPhotoId` is set.
- `test('setCopyNameOnCover: off writes false, on removes the field, same value returns the same book')`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run tests/unit/serialize.test.ts tests/unit/crew.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement**

- Add `'copyNameOnCover'` to `TOP_ORDER` after `'gutterSafe'`.
- In `validate`, check:
  - `optStr(c.coverPhotoId)` per crew member;
  - `o.copyNameOnCover === undefined || typeof o.copyNameOnCover === 'boolean'`, failing with the label
    `'copyNameOnCover'`.
- In `parseProject`, after the pages are read, drop `coverPhotoId` from each crew member whose id is not in
  the photo-id set.
- In the relink remap, remap `coverPhotoId` the same way as `facePhotoId`.
- In `roleDefault`, the `onCream` rule becomes `role === 'title' || role === 'dates' || role === 'copy-name'`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/unit/serialize.test.ts tests/unit/crew.test.ts && npx tsc --noEmit`
Expected: PASS, tsc clean.

- [ ] **Step 5: Commit**: "Save a cover photo per friend and the name-on-cover setting"

---

### Task 2: Build each friend's cover

**Files:**
- Modify: `src/core/pdf/plan.ts`
- Test: `tests/unit/copy-cover.test.ts` (new), `tests/unit/pdf.test.ts`

**Interfaces:**
- Consumes: Task 1's fields and role; `setCoverPhoto(photoId)` and `coverHeroId(b)` from `src/core/look.ts`;
  `coverSpots`, `text`, `estimateTextHeightMm` from `src/core/layout/diary.ts` (export `COVER_STICKER_MM`
  there); `safeBox(book, 'right')` from `src/core/units.ts`; `currentCover` from `src/core/styles.ts`.
- Produces:
  - `coverForCopy(book: Book, member: CrewMember | null): Page | undefined`. It returns the cover page for
    that copy, or `undefined` when the book has no cover.
  - `copyNameText(name: string): string`, which handles the trim and the 30-character cut.
  - `pagesForCopy(book, member)` now uses `coverForCopy` for the cover when `member` is not null. The
    signature is unchanged.

Fitting rule ("fits" at size p in box width w): `estimateTextHeightMm(t, p, w) <= estimateTextHeightMm('x', p, w)`.

- [ ] **Step 1: Write the failing tests** (`copy-cover.test.ts`, built on a real `autoLayout` book like
  `layout.test.ts` does)

- `null member returns the book's cover object unchanged` (`toBe`).
- `copyNameText`:
  - `'  Asha '` gives `"Asha's copy"`;
  - `'James'` gives `"James's copy"`;
  - a 31-code-point name gives the first 29 code points + `"…'s copy"`;
  - a 30-code-point name is not cut.
- `a friend's own photo replaces the hero's photo and keeps its frame, filter, caption, box and rotation`:
  give the hero `filter: 'sepia'` and `caption: 'hi'` first.
- `on a photo cover the friend's photo becomes the background` (`bgPhotoId`).
- `a cover with no hero gets one for the friend's photo` (delete the hero first).
- `an unknown coverPhotoId, or the book's own cover photo, leaves the photo as it is`.
- `the name is added last with role copy-name, unless copyNameOnCover is false`.
- `the book is not changed`: deep-equal before and after.
- `on kraft the name box sits between the sticker spots`: x and w per the Global Constraints, h 12, and its
  centre y on `s.y + s.h - 3 - 9`.
- `on a photo cover the name box sits under the dates spot, or under the title spot without a dates element`.
- `when the gap between the stickers is under 40 mm the name takes the safe box width above them`: trim 60×60.
- `a 30-character name fits one line at 10 pt or more on every PAGE_PRESET with default margins`.
- `on a 60 mm trim with safe 30 and gutter 40 the name is still one line`: assert that
  `estimateTextHeightMm(el.text, el.sizePt, el.box.w)` is at most the one-line height and that
  `el.sizePt >= 7`.
- `a Devanagari name stays one line` (`'सुमन'`).

In `pdf.test.ts`:
- `a friend's copy draws their cover photo and name`:
  - Book with crew `[{ id:'a', name:'Asha', coverPhotoId: <second photo> }]`.
  - `buildPdf(..., member)` calls `loadImage` with the second photo's id on page 0.
  - The trace has `{ page: 0, type: 'text', text: "Asha's copy" }`.
  - `buildPdf(..., null)` traces no `'s copy` text.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run tests/unit/copy-cover.test.ts tests/unit/pdf.test.ts`

- [ ] **Step 3: Implement `coverForCopy` and `copyNameText` in `src/core/pdf/plan.ts`, and use them in `pagesForCopy`**

- **Photo:**
  - If `member.coverPhotoId` is set, is in `book.photos` and differs from `coverHeroId(book)`, take the cover
    page from `setCoverPhoto(id)(book)`.
  - Otherwise use the book's cover.
- **Name:**
  - Build it with `text(book, box, copyNameText(member.name), 'copy-name', 22, {}, currentCover(book))`.
  - Fit it per the Global Constraints: step down to 10 pt, then to 7 pt, then cut.
  - Append it last.
- **Ids:** keep the cover's page id, and never mutate the input.

- [ ] **Step 4: Run tests**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all PASS. The existing `pdf.test.ts` legacy trace test still passes, because the plain copy is
unchanged.

- [ ] **Step 5: Commit**: "Give each friend's copy their own cover photo and name"

---

### Task 3: Crew screen: picker, preview, checkbox

**Files:**
- Modify: `src/ui/CrewScreen.tsx`, `src/ui/theme.css` (only if needed)
- Test: `tests/unit/crew-screen.test.tsx`

**Interfaces:**
- Consumes: `coverForCopy` (Task 2), `setCopyNameOnCover` and `applyCrew` (Task 1), `coverHeroId` from
  `src/core/look.ts`, `PhotoGrid` and `PhotoThumb`, as the face chooser uses them.

**Behaviour:**
- Each `crew-member` row gets a **Cover photo** line.
  - It shows a thumbnail of `m.coverPhotoId ?? coverHeroId(book)`. Without their own photo, it adds the hint
    **Same as the book**.
  - **Choose cover photo** toggles a `PhotoGrid` (label "Photos to choose a cover from"). Its items are the
    face grid's items filtered to ids in `book.photos`.
  - Clicking a photo sets `coverPhotoId` through `update(m.id, { coverPhotoId })`, closes the grid, and
    returns focus to the button.
  - **Use the book's cover** is shown only when the person has their own; it clears `coverPhotoId`.
  - Opening the cover grid closes the face chooser, and the reverse.
- The preview area shows `coverForCopy(book, active)` through `PageView` at `PREVIEW_SCALE`, beside the
  dedication preview. It is labelled **Their cover** and has `data-testid="copy-cover-preview"`. It renders
  only when the book has a cover page.
- A checkbox **Put each friend's name on their cover** under the previews is bound to
  `book.copyNameOnCover !== false` through `setCopyNameOnCover`.
- With no crew, none of this shows.

- [ ] **Step 1: Write the failing tests** (`crew-screen.test.tsx`)

- `choosing a cover photo sets it, closes the grid and returns focus`.
- `Use the book's cover clears it and shows "Same as the book"`.
- `the cover grid offers only photos in the book`: give one item that is not in `book.photos`.
- `the cover preview shows "Asha's copy" and hides it when the checkbox is unticked`.
- `no crew: no cover controls`.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run tests/unit/crew-screen.test.tsx`

- [ ] **Step 3: Implement** as described in Behaviour.

- [ ] **Step 4: Run tests**

Run: `npx vitest run && npx tsc --noEmit`

- [ ] **Step 5: Commit**: "Pick each friend's cover photo and preview their cover"

---

### Task 4: Export screen checkbox and the end-to-end check

**Files:**
- Modify: `src/ui/ExportScreen.tsx`
- Test: `tests/unit/export-screen.test.tsx`, `tests/e2e/export.spec.ts`

**Behaviour:**
- Under the per-person checkbox, add **Put each friend's name on their cover**.
  - It is bound to `book.copyNameOnCover !== false` through `apply(setCopyNameOnCover(checked))`.
  - It is disabled while running, when there is no crew, or when per-person copies are unticked.
- The per-person label text becomes `One copy per crew member (N), each with their own dedication page and
  cover`. The no-crew wording stays as it is.

- [ ] **Step 1: Write the failing tests**

In `export-screen.test.tsx`:
- `the name-on-cover checkbox reflects and sets copyNameOnCover`.
- `it is disabled with no crew and when per-person copies are off`.

In `export.spec.ts`, a new test, `each friend's copy has their name on the cover, the plain copy has none`:
- Set `__tbTrace = []` in the init script, as the doodle e2e does.
- Add crew Asha and सुमन.
- On Asha's row, click **Choose cover photo** and pick the second photo in the grid.
- Expect `copy-cover-preview` to contain "Asha's copy".
- Build the book and export with the plain copy ticked.
- Expect the trace's text events to include "Asha's copy" and "सुमन's copy" exactly once each.
- Expect `three` to have the three files, and no errors.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run tests/unit/export-screen.test.tsx`

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run everything**

Run: `npx tsc --noEmit && npx vitest run && npx playwright test`
Expected: all PASS.

- [ ] **Step 5: Commit**: "Turn friends' names on covers on or off from Export"
