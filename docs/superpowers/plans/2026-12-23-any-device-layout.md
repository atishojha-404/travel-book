# Any Device, Part 1: Layout — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every screen fits phones and tablets, with the book as the biggest thing on Edit, and laptops exactly as today.

**Architecture:** One provider measures the window and gives every component an arrangement (`wide`, `medium`, `small`, plus sideways or not), also written on `<html>` for the CSS. The Editor stays one mounted component: its actions move into a shared object that today's toolbar and the new compact bars both call. Panels become drawers outside `wide`.

**Tech Stack:** TypeScript, React 19, plain CSS (`src/ui/theme.css`), Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-any-device-design.md`, Part 1, Accessibility and Checking it. Part 2 (touch) and Part 3 (choosing photos) get plans of their own.

## Global Constraints

- **Wide** is 1200 px and wider and at least 500 px high: exactly today's layout. **Medium** is 700–1199 px wide and at least 500 px high. **Small** is under 700 px wide or under 500 px high.
- The arrangement follows the space available, never the device's name. If the size cannot be measured, the app uses Wide.
- Turning or resizing keeps the page, the selection, typed text and any open dialog.
- Every feature is reachable at every size.
- No screen scrolls sideways at 320 px or wider. Notches cover nothing. Browser zoom is never disabled.
- Screen size, arrangement or zoom never changes the exported PDF; nothing about them is saved in the book.
- Drawers, bars and the step menu work with a keyboard and a screen reader and give focus back when closed. Motion follows reduced-motion.
- Existing tests at 1280 px and wider pass unchanged. Those at narrower sizes (`cover-styles.spec.ts` at 320, 375, 600 and 1024 px; `photo-dates.spec.ts` at 390 px) may change how they reach a control, never what they check.
- No new dependency.
- Commits: short imperative subject plus a body saying why; no co-author line; never commit `.claude/` or `.superpowers/`. Nothing is pushed without the owner's word.

Not in this plan, because the spec puts it in Part 2: swipes, pinch, zoom buttons, tap-before-drag, handle sizes, Keep shape, 44 px targets, and the font size that stops iPhones zooming into fields.

## Review Focus

1. The phone's keyboard opens on a tablet and leaves under 500 px of height: the arrangement must not flip while someone types (Task 1).
2. A phone is turned while text is half typed in a drawer, or a laptop window is narrowed with a draft in the Inspector: the words are kept, as one undo step (Task 6).
3. The page shown alone is deleted, or undo removes it: the nearest page is shown, never an empty stage (Task 4).
4. A panorama half shown alone: its page is cut at the edge as in print, and Both pages shows the whole (Task 4).
5. A long folder name, a 12 in or A4 landscape book, and an autosave error on a 320 px screen: nothing is pushed off, and the error is still seen (Tasks 2, 5, 7).

## Files

| File | Responsibility |
|---|---|
| `src/ui/arrangement.tsx` (new) | The rule, the provider, `useArrangement()` |
| `src/ui/kit/Drawer.tsx` (new) | A non-modal panel from the bottom or the side |
| `src/ui/HeaderMenus.tsx` (new) | Step menu and ⋯ menu |
| `src/ui/Editor/actions.ts` (new) | `EditorActions` and `EditorView` types shared by all bars |
| `src/ui/Editor/EditorToolbar.tsx` (new) | Today's toolbar, moved out of `Editor.tsx` |
| `src/ui/Editor/paging.ts` (new) | Which pages are shown, and stepping |
| `src/ui/Editor/CompactBar.tsx`, `CompactDrawers.tsx`, `SelectionBar.tsx` (new) | Medium and small bars and drawers |
| `src/ui/useWidth.ts`, `src/ui/useKeyboardInset.ts` (new) | An element's width; room taken by the on-screen keyboard |
| `Editor.tsx`, `Inspector.tsx`, `SpreadView.tsx`, `Workspace.tsx`, `PickScreen.tsx`, `PhotoGrid.tsx`, `CrewScreen.tsx`, `theme.css`, `main.tsx`, `index.html` | Changed |

Commands used throughout: unit `npx vitest run <file>`; types `npx tsc -b`; browser `E2E_PORT=4273 npx playwright test any-device --project=chromium` (its own port, as another session may be testing).

---

### Task 1: The arrangement, and proof that laptops don't change

**Files:** Create `src/ui/arrangement.tsx`, `tests/unit/arrangement.test.tsx`, `tests/e2e/any-device.spec.ts`, `.local/any-device/shots.mjs` (not committed). Modify `src/main.tsx`, `index.html`.

**Interfaces:** Produces:
- `type Size = 'wide' | 'medium' | 'small'`; `interface Arrangement { size: Size; sideways: boolean }`
- `arrangementFor(w: number, h: number): Arrangement` — `sideways` is `w > h`; a width or height that is 0 or not finite gives `{ size: 'wide', sideways: true }`.
- `ArrangementProvider({ children })`, `useArrangement(): Arrangement`. The context's default is Wide, so component tests without the provider see today's layout.
- `<html data-size="…" data-sideways>` (the second only when sideways), set by the provider and used by all new CSS.

- [ ] **Step 1:** Start a branch `any-device-layout` in its own worktree from `main` (superpowers:using-git-worktrees). Bring over and commit the spec and this plan.
- [ ] **Step 2:** Before changing any code, write `.local/any-device/shots.mjs`: on `tests/fixtures/trip`, at 1280×720 and 1440×900, capture Start, Pick, Crew (one person), Edit (cover, a day spread, a photo selected, Book style open) and Export into `before/`. With `compare` it captures `after/` and prints the number of differing pixels per picture (`sharp`, raw buffers). Freeze the clock with `page.clock`. Run it twice against unchanged code: every count must be 0, or the script is not steady enough to prove anything.
- [ ] **Step 3: Failing unit tests** in `arrangement.test.tsx`:
```ts
expect(arrangementFor(1200, 500)).toEqual({ size: 'wide', sideways: true })
expect(arrangementFor(1199, 800).size).toBe('medium')
expect(arrangementFor(700, 1000)).toEqual({ size: 'medium', sideways: false })
expect(arrangementFor(699, 1000).size).toBe('small')
expect(arrangementFor(1400, 499).size).toBe('small')
expect(arrangementFor(844, 390)).toEqual({ size: 'small', sideways: true })
expect(arrangementFor(0, 0).size).toBe('wide')
expect(arrangementFor(NaN, 800).size).toBe('wide')
```
  Also: `useArrangement` without a provider is Wide; a resize event changes it; and "keeps the arrangement while a field has focus and only the height shrinks": 820×1180, focus an input, resize to 820×450 → still `medium`, upright; blur → `small`.
- [ ] **Step 4:** Run; expect failure (module missing).
- [ ] **Step 5:** Implement. The provider reads `window.innerWidth`/`innerHeight` on `resize` in a layout effect, and keeps the same object while nothing changed. While `isTyping(document.activeElement)` and the width is unchanged, a smaller height is ignored; it measures again on `focusout`. Wrap `<App />` in `main.tsx`, not inside `App` (App's own tests must stay Wide). In `index.html` add `viewport-fit=cover` to the viewport tag.
- [ ] **Step 6:** `any-device.spec.ts`: a helper `openAt(browser, w, h)` (touch on when under 1200 wide) that opens the fixture trip, plus a test that `<html data-size>` is `small` at 390×844 and 844×390, `medium` at 820×1180 and 1180×820, and `wide` at 1280×720.
- [ ] **Step 7:** Run unit, types and browser tests: pass. Commit "Know how much room the app has".

### Task 2: One header row, and a frame that fits

**Files:** Create `src/ui/HeaderMenus.tsx`, `tests/unit/header-menus.test.tsx`. Modify `Workspace.tsx`, `SaveControls.tsx`, `CreditsLink.tsx` (export `CreditsDialog`), `Editor/MenuButton.tsx`, `App.tsx`, `ExportScreen.tsx`, `README.md`, `theme.css`.

**Interfaces:** Consumes `useArrangement`. Produces:
- `StepMenu<Id>({ steps, current, onSelect }: StepperProps<Id>)`: a `MenuButton` named `Step: Edit`, listing the four steps with their disabled state. Reason text for a disabled step: `Build the book first`.
- `MoreMenu({ items, status, buttonRef })`, `items: MenuItem<'versions' | 'folder' | 'credits'>[]`, accessible name `More options`; `status` is the save wording, as the first, non-choosable line.
- `MenuButton` gains `ariaLabel?: string` and `hideLabel?: boolean`.
- `SaveControls` gains `compact?: boolean`: the badge becomes a dot, with the full words kept for screen readers and in `title`. The dot shows for `unsaved` and `error`.

- [ ] **Step 1: Failing unit tests**, rendering `Workspace` inside an exported `ArrangementContext.Provider`:
  - small: no `Book steps` list; the step menu opens, `Crew` goes to the Crew screen, `Edit` is `aria-disabled` before a build;
  - small and medium: `Versions`, `Change folder` and `Credits & licences` are menu items, each does what its button did, and closing its dialog gives focus back to `More options`;
  - medium: the four step buttons are there;
  - wide: the header's markup is unchanged (`toMatchInlineSnapshot` of button names in order, written against today's code first);
  - compact Save: `data-testid="project-status"` still has its `data-state` and full words;
  - a save error shows its text in every size.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. Small: step menu · undo · redo · Save with dot · ⋯. Medium: wordmark · stepper · undo · redo · Save with dot · ⋯. The folder name is shown in Wide only and as a line of ⋯ elsewhere. The thumbnails pill and the "could not be read" list go on their own line under the header when there is something to show. Remove the workspace's `minHeight: 480`; use `100dvh` with `100svh` as fallback. Pad the header and frame with `env(safe-area-inset-*)`. Replace the `max-width: 600px` header rules with `[data-size]` ones.
- [ ] **Step 4:** Change the wording: "Your photos never leave this device." (`App.tsx`), "Photos stay on this device." (`ExportScreen.tsx`), "Your photos never leave your device." (`README.md`). Update tests that quote the old words.
- [ ] **Step 5: Browser tests:** at 320×640, 390×844 and 844×390 the header is one row (height ≤ 56 px); at 700×900 and 820×1180 as well, with a 60-letter folder name; `document.documentElement.scrollWidth <= innerWidth` on Pick.
- [ ] **Step 6:** Run all; run `shots.mjs compare`: only the pictures holding the changed wording may differ (Start, Export). Commit "Fit the header in one row on small screens".

### Task 3: The drawer

**Files:** Create `src/ui/kit/Drawer.tsx`, `tests/unit/drawer.test.tsx`. Modify `kit/index.ts`, `theme.css`.

**Interfaces:** Produces `Drawer({ title, from, onClose, returnFocusTo, tall, children })` with `from: 'bottom' | 'side'`, `tall?: boolean` (starts tall). Rendered as `<section role="region" aria-label={title} class="tb-drawer">`. Not `role="dialog"`: `dialogOpen()` would switch off undo and the other shortcuts.

- [ ] **Step 1: Failing tests:** its heading takes focus on opening; `Close` and Escape call `onClose`; Escape inside `[data-own-escape]` does not, nor does Escape while a dialog is open; focus returns to `returnFocusTo` on unmount if it is still there; from the bottom, `Make taller` toggles to `Make shorter` and sets `data-tall`; dragging the grip up 80 px makes it tall, down 80 px from half closes it, and 20 px does nothing; from the side there is no grip.
- [ ] **Step 2:** Run; expect failure.
- [ ] **Step 3:** Implement. It is a flex child, not an overlay. Bottom: half the editor's height, tall is 85%. Side: 300 px, at most 45% of the width. The body scrolls inside with `overscroll-behavior: contain`; head and Close stay in view. The opening slide is dropped under reduced motion.
- [ ] **Step 4:** Run; pass. Commit "Add a drawer for panels on small screens".

### Task 4: One page at a time

**Files:** Create `src/ui/Editor/paging.ts`, `actions.ts`, `EditorToolbar.tsx`, `tests/unit/paging.test.tsx`. Modify `Editor.tsx`, `SpreadView.tsx`, `Workspace.tsx`.

**Interfaces:** Produces:
- `type Show = 'one' | 'both'`; `shownPages(at: number, count: number, show: Show): number[]`; `stepPage(at: number, dir: 1 | -1, count: number, show: Show): number | null` (null at the ends; `both` gives the first page of the next or previous spread).
- `SpreadView` gains `only?: string | null`, a page id: that page is drawn alone, with no blank half and no fold line.
- `EditorActions`: `addText()`, `addStamp()`, `addTape()`, `addPiece(kind)`, `addPhoto(opener)`, `addQr(opener)`, `write(key)`, `toggleDraw()`, `stopDrawing()`, `addPage()`, `addSpecial(kind)`, `askDeletePage()`, `bookStyle(opener)`, `setGuides(on)`, `setPrintPreview(on)`, `setShow(show)`, `go(dir: 1 | -1)`.
- `EditorView`: `label`, `canGoBack`, `canGoOn`, `target: Page | null`, `targetNo`, `fixed`, `day`, `drawing`, `guides`, `printPreview`, `show`, `saveState`, and the `writeItems`, `pieceItems`, `specialItems` lists.
- `EditorToolbar({ actions, view, qrButton, writeButton, drawButton })`.
- `Editor` gains `initialPage?: number` and `onPageChange?(index: number)`; `Workspace` keeps the page across tabs beside `spread`.

- [ ] **Step 1:** Move the toolbar into `EditorToolbar` behind `EditorActions` and `EditorView`, with no change in behaviour. Run every editor unit test and `shots.mjs compare`: all pass, 0 pixels differ. Commit "Move the editor's toolbar out of the editor".
- [ ] **Step 2: Failing tests:**
```ts
expect(shownPages(2, 8, 'both')).toEqual([1, 2])
expect(shownPages(0, 8, 'both')).toEqual([0])
expect(shownPages(7, 8, 'both')).toEqual([7])
expect(shownPages(2, 8, 'one')).toEqual([2])
expect(stepPage(2, 1, 8, 'both')).toBe(3)
expect(stepPage(4, -1, 8, 'both')).toBe(1)
expect(stepPage(1, -1, 8, 'both')).toBe(0)
expect(stepPage(1, 1, 8, 'one')).toBe(2)
expect(stepPage(7, 1, 8, 'one')).toBeNull()
```
  In the Editor, small and upright: one `page` is drawn; the label is `Page 1 of 8`; `Next page` shows page 2, then 3; Add text goes on the page shown; clicking page 2 in Both and going back to One shows page 2; Show me on page 3 opens page 3; deleting the shown page shows its neighbour, and undoing an added page that is shown does too; a page with a panorama half draws alone without a fold line. Small and sideways starts with both, and each direction remembers its own choice.
- [ ] **Step 3:** Run; expect failures.
- [ ] **Step 4:** Implement. The page shown alone is `targetPage()`; stepping sets `activePage` and `spread` together, so there is no second record of where one is. Fit: one page needs `trim.w + 2 × bleed`, two need today's width; the padding is 24 px a side in Wide and Medium, 8 px in Small, from one constant used by the CSS and the fit. Use `align-items: safe center` on the stage, so that a page taller than it can be scrolled to its top.
- [ ] **Step 5:** Run; pass; compare: 0 pixels. Commit "Show one page at a time where two don't fit".

### Task 5: Bars and drawers for small and medium

**Files:** Create `CompactBar.tsx`, `CompactDrawers.tsx`, `tests/unit/compact-editor.test.tsx`. Modify `Editor.tsx`, `Inspector.tsx`, `StickerTray.tsx`, `theme.css`, `any-device.spec.ts`.

**Interfaces:** Consumes `Drawer`, `EditorActions`, `EditorView`. Produces:
- `type DrawerId = 'add' | 'stickers' | 'page' | 'more' | 'text' | 'look' | 'crop'`; Editor state `drawer: DrawerId | null`, one at a time.
- `CompactBar({ actions, view, open, onOpen })`: `role="toolbar"`, name `Editor`; buttons Add, Stickers, Page, Style (accessible name `Book style`), More, each with `aria-expanded` where it opens a drawer.
- `PagePanel`: the layout and paper part of `Inspector`, taken out and used by both.
- `StickerTray` gains `bare?: boolean`: no `aside` and no heading, and the hint reads `Tap to add to the page.`

- [ ] **Step 1: Failing tests** (small):
  - *Add* offers Photo, Text, Stamp, Travel piece (with every kind), Tape, QR code, Write (with the day's prompts, or the reason it is off) and Draw;
  - *Page* offers paper, layout, Add page, Special page (each kind with its reason) and Delete page (with its reason when off);
  - *More* offers Guides, How it will print, Both pages, and the autosave state;
  - adding text or a sticker closes the drawer and selects the new thing;
  - Draw swaps the bar for the Drawing bar, and Done brings it back;
  - opening one drawer closes another; tapping the book closes it;
  - medium: the same bar is a row above the book with page turning in it, and no `Both pages`;
  - an autosave error shows `Autosave failed` without opening More;
  - wide: neither `CompactBar` nor any drawer is there; an open drawer closes on becoming wide.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. The stage stays the same React element in the same place in every arrangement, so inline typing survives a change. Places:

| | Bar | Drawer |
|---|---|---|
| Small upright | bottom | bottom |
| Small sideways | rail, 56 px, at the left | side |
| Medium upright | row above the book | bottom |
| Medium sideways | row above the book | side |

  A bottom drawer does not shrink the page: the fit is worked out from the editor's body, and the shorter stage scrolls. A side drawer does refit the page. Bars are padded with `env(safe-area-inset-*)`.
- [ ] **Step 4: Browser tests:** the page's share of the room, no drawer open: at 390×844 the page is ≥ 340 px wide; at 844×390 the spread is ≥ 280 px high; at 820×1180 the spread is ≥ 740 px wide; at 1180×820 it is ≥ 1000 px wide. (The fixture's 8 in square book. If a header or bar makes one impossible, report the figure reached; do not lower the test quietly.) Every action above can be reached at 390×844. No sideways scroll at 320×640 with each drawer open, also for a 12 in and an A4 landscape book.
- [ ] **Step 5:** Run; compare: 0 pixels. Commit "Give the book the room on phones and tablets".

### Task 6: The selected thing, and typing

**Files:** Create `SelectionBar.tsx`, `src/ui/useKeyboardInset.ts`, `tests/unit/selection-bar.test.tsx`, `tests/unit/keyboard-inset.test.tsx`. Modify `Editor.tsx`, `Inspector.tsx`, `ElementBox.tsx`, `Field.tsx`, `any-device.spec.ts`.

**Interfaces:** Produces:
- `selectionActions(el: Element): ('text' | 'replace' | 'look' | 'crop' | 'delete')[]` and `textLabel(el): string | null`:

| Element | Actions | Text label |
|---|---|---|
| text | text, look, delete | Edit text |
| photo, polaroid | text, replace, look, crop, delete | Caption |
| photo, other frame | replace, look, crop, delete | – |
| crew face | look, delete | – |
| stamp | text, look, delete | Edit text |
| QR code | text, look, delete | Edit link |
| travel piece | text, look, delete | Edit details |
| sticker, tape, doodle | look, delete | – |

- `SelectionBar({ el, actions, open, onOpen, onReplace, onDelete, onDone })`, taking `CompactBar`'s place while something is selected.
- `Inspector`'s `Fields` gains `part?: 'text' | 'look' | 'crop'`; left out, it shows everything, as today. `look` holds all that is in neither other part, `Back to one page` included.
- `Field` gains `live?: boolean`: each keystroke is applied with `{ mergeKey, gesture: true }`, one key per focus, so a whole visit is one undo step.
- `ElementBox` gains `onEditText?()`: when given, a double-click or `autoEdit` calls it instead of typing on the page.
- `useKeyboardInset(): number`, px, from `window.visualViewport`; 0 without it.

- [ ] **Step 1: Failing tests:** the table above, row by row; every field that today's Inspector shows for each element is in exactly one part; Done deselects; Edit text opens the drawer with the field focused, and the page's words change as one types; a pause of over 500 ms while typing, then one undo, gives back the words from before; the same for a writing prompt's answer, which is finished with `finishAnswer` on leaving, and an emptied one goes; a new prompt opens its field in the drawer; changing small → wide with `Hello` half typed keeps it, and one undo takes it all away; the same for wide → small with an uncommitted draft in the Inspector (`Field` commits on unmount today: pin it); in Wide, double-click still types on the page.
  `useKeyboardInset`: a fake `visualViewport` of height 500 in a 844 px window gives 344; a pinch-zoomed one (`scale` 2) gives 0.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. While a drawer is open the editor's bottom is raised by the keyboard inset. When a drawer opens, or its height or the selection changes, the selected element is scrolled into view in the stage (`block: 'center'`; `behavior: 'smooth'` unless reduced motion).
- [ ] **Step 4: Browser tests** at 390×844 and 844×390: select a photo low on the page, open Look: the element's box lies inside the stage; change a caption, crop, replace, filter, then delete, each through the bar; turn the phone (`setViewportSize`) with a drawer open: same page, selection and drawer.
- [ ] **Step 5:** Run; compare: 0 pixels. Commit "Edit the selected thing from a bar and a drawer".

### Task 7: Pick, Crew, Export and the dialogs

**Files:** Create `src/ui/useWidth.ts`. Modify `PickScreen.tsx`, `PhotoGrid.tsx`, `CrewScreen.tsx`, `ExportScreen.tsx`, `PrintCheck.tsx`, `theme.css`, `any-device.spec.ts`; tests in `photogrid.test.tsx`, `pick.test.tsx`, `crew-screen.test.tsx`.

**Interfaces:** Produces `useWidth(ref: RefObject<HTMLElement | null>): number | null`; `PhotoGrid` gains `columns?: number`, which overrides `cellW`/`cellH`: tiles fill the width, keeping `cellW : cellH`.

- [ ] **Step 1: Failing unit tests:** `PhotoGrid columns={3}` in a 366 px box with gap 6 draws 118 px wide tiles, three in a row, and tells `colsRef` 3; Pick in small has both settings panels closed and Build book in a bar at the bottom, which gives way to the date bar while photos are selected for a day; Crew's preview scale is `min(2, width / trim.w)` in small and medium and 2 in wide.
- [ ] **Step 2:** Run; expect failures. Then implement:
  - **Pick:** as tested; the screen scrolls as one.
  - **Crew:** small is one column that scrolls, form first and then the previews at full width; medium has two columns with the previews at most 45% wide.
  - **Export:** one column in small; a print-check line stacks its severity and page, its message, then its buttons.
  - **Dialogs in small:** every `Modal` fills the screen, square-cornered, inside the safe areas, with its heading and actions always in view: photo picker, Book style, face crop, Versions, looks, QR, prompts, credits. `ConfirmDialog` stays a small box. The photo picker shows three across. Crop is not a dialog: it opens its drawer tall.
  - Replace the width media queries for these screens with `[data-size]` rules, so that a sideways phone gets them too.
- [ ] **Step 3: Browser tests** at 320×640, 390×844, 844×390 and 820×1180: no sideways scroll on Start, Pick, Crew (one person, with a note) and Export (print shop open); in each dialog the closing button is in view at once; Build book is in view without scrolling at 390×844 with the page at the top; both Crew previews are wholly inside the width, for A4 landscape too.
- [ ] **Step 4:** Update the narrow tests named under Global Constraints where a control is now reached another way. Run `cover-styles`, `photo-dates`, `crew`, `print-check` and `any-device`; compare: 0 pixels. Commit "Fit Pick, Crew, Export and the dialogs to small screens".

### Task 8: The whole journey, and release checks

**Files:** Modify `any-device.spec.ts`, `README.md`.

- [ ] **Step 1: Journey test** at 390×844, 844×390, 820×1180 and 1180×820: open the trip, build, add a person with a note, turn to a day page, add text and a sticker, change the paper, delete a page and undo it, go to Export, export the screen PDF, and check it opens with `pdf-lib` and has the expected page count.
- [ ] **Step 2: Same PDF:** build one book, export at 1440×900; resize the same window to 390×844, visit Edit, use Both pages and a drawer without changing the book, export again. The two files are equal once `/CreationDate`, `/ModDate` and `/ID` are blanked.
- [ ] **Step 3: Keyboard and names** at 390×844: from the header, Tab reaches every bar button and shows its focus; each has a name; opening and closing each drawer gives focus back to its button.
- [ ] **Step 4:** Run `npx tsc -b`, `npx vitest run` and the full browser suite with `E2E_PORT=4273`; compare one last time. Report anything red as it is.
- [ ] **Step 5:** Ask the owner before downloading Safari's test engine (`npx playwright install webkit`, a one-time download; tell them its size). With a yes, add a `webkit` project that runs `any-device.spec.ts` only. Without it, say Safari is untested.
- [ ] **Step 6:** README: say that the app fits phones and tablets, and that a phone still needs photos in a folder and finger editing is basic until the next two parts. Commit "Test the whole book on every size".
- [ ] **Step 7:** Take screenshots of every screen at the five sizes and show the owner. Ask before merging and before pushing. After a push, the owner checks it on an iPhone and an Android phone; until then report it as not checked on real devices.
