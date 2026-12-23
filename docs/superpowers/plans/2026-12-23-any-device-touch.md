# Any Device, Part 2: Touch — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything in the editor can be done well with one or two fingers, and nothing moves by accident.

**Architecture:** One hook on the stage watches fingers before anything under it does. It decides between a tap, a swipe, moving the view and a pinch; only drags of the selected element, its handles and the pen are left to the components that handle them today. Zoom is a factor on top of the fitted scale. A provider knows whether a finger or a mouse was last used.

**Tech Stack:** TypeScript, React 19, Pointer Events, plain CSS, Vitest (happy-dom), Playwright (real multi-touch through Chrome's `Input.dispatchTouchEvent`).

**Spec:** `docs/superpowers/specs/2026-12-23-any-device-design.md`, Part 2. Part 1 is live (`plans/2026-12-23-any-device-layout.md`).

## Global Constraints

- The rules follow the pointer actually used. **Mouse behaviour does not change**, and someone using only a mouse never sees anything new at laptop size.
- A pen works like a mouse for selecting and dragging, and draws like a finger *(planner's call: it is as exact as a mouse)*.
- Tap selects. **Only a selected thing can be dragged.** Any other drag turns the page (fitted) or moves the view (zoomed in).
- Two fingers zoom, up to 4×, and move the view. During a drag, resize, rotation or stroke they cancel it, and nothing is recorded for undo.
- Turning the page returns to Fit. Zoom is never saved in the book and never changes the PDF.
- Handles are at least 44 px to touch and look about 16 px. Buttons and list rows are at least 44 px high for touch.
- Keep shape is on at first for touch. Rotating by finger settles on 0°, 90°, 180° and 270° when within 3°.
- The browser's own back-swipe at the screen edge is left alone. Browser zoom outside the pages is never disabled.
- Motion follows reduced-motion. No new dependency.
- Existing tests with a mouse pass unchanged. Laptop pictures (`.local/any-device/shots.mjs`, dev server on 5299) differ by 0 pixels.
- Commits: short imperative subject plus a body saying why; no co-author line; never commit `.claude/` or `.superpowers/`. Nothing is merged or pushed without the owner's word.

## Review Focus

1. A palm rests on the screen while a pen draws: the stroke goes on, and nothing zooms (Task 5).
2. One of two fingers lifts and the other keeps moving: the view stays put; it neither drags a thing nor turns the page (Task 3).
3. A tiny sticker, one in the page's corner, and one turned by 45°: each can be moved, resized and rotated by finger at 320 px (Task 4).
4. A phone call, a notification or a turn of the device interrupts a drag: the thing goes back, with no undo step, and the next touch works (Tasks 2, 3).
5. Zoomed in, a drawer opens, the keyboard comes up, or a thing is added: what is selected or new is in view, and is not hundreds of pixels away (Task 3).

## Files

| File | Responsibility |
|---|---|
| `src/ui/touch.tsx` (new) | Finger or mouse: provider and `useTouch()` |
| `src/ui/Editor/gestures.ts` (new) | The numbers and pure decisions: slop, swipe, snapping, handle places |
| `src/ui/Editor/useStageGestures.ts` (new) | Watches fingers on the stage; taps, swipes, moves the view, pinches |
| `src/ui/Editor/ZoomButtons.tsx`, `TouchBar.tsx` (new) | −, +, Fit; the laptop's floating bar for a finger |
| `ElementBox.tsx`, `SpreadView.tsx`, `DrawLayer.tsx`, `Editor.tsx`, `SelectionBar.tsx`, `PagePaper.tsx`, `CoverSection.tsx`, `PickScreen.tsx`, `theme.css`, `main.tsx` | Changed |

Commands: unit `npx vitest run <file>`; types `npx tsc -b`; browser `E2E_PORT=4273 npx playwright test tests/e2e/touch.spec.ts --project=chromium`. For quick turns against the dev server: `.local/any-device/e2e.sh touch`.

---

### Task 1: Finger or mouse, and the decisions

**Files:** Create `src/ui/touch.tsx`, `src/ui/Editor/gestures.ts`, `tests/unit/touch.test.tsx`, `tests/unit/gestures.test.ts`. Modify `src/main.tsx`.

**Interfaces:** Produces:
- `TouchProvider({ children })`, `TouchContext` (default `false`), `useTouch(): boolean`; `isFinger(e: { pointerType: string }): boolean`. The provider starts at `matchMedia('(pointer: coarse)').matches`, becomes true on a `pointerdown` by touch and false on one by mouse; a pen leaves it as it is. Listens on `window` in the capture phase.
- In `gestures.ts`: `TAP_SLOP = 10`, `EDGE = 24`, `ZOOM_MAX = 4`, `HANDLE_HIT = 44`, `HANDLE_LOOK = 16`;
  - `swipeOf(dx: number, dy: number, ms: number): 1 | -1 | null`: 1 is the next page (finger goes left);
  - `settle(angle: number): number`;
  - `handleOut(sidePx: number): number`: how far a handle is moved outward along one side;
  - `rotateSide(box: Box, rotation: number, scale: number, trim: { w: number; h: number }, away: number): 'top' | 'bottom'`;
  - `clampZoom(z: number): number`;
  - `CANCEL = 'tb-cancel-gesture'`, a window event that ends any drag or stroke without recording it.

- [ ] **Step 1:** Start a branch `any-device-touch` in its own worktree from `main`; commit this plan. Copy `.local/any-device` from the main folder. Take the laptop pictures (`shots.mjs before`), then run `after` twice: 0 pixels each time.
- [ ] **Step 2: Failing tests:**
```ts
expect(swipeOf(-80, 10, 300)).toBe(1)
expect(swipeOf(80, 10, 300)).toBe(-1)
expect(swipeOf(-35, 5, 60)).toBe(1)       // short but quick
expect(swipeOf(-35, 5, 400)).toBeNull()   // short and slow
expect(swipeOf(-80, 60, 300)).toBeNull()  // more down than along
expect([2, -2.5, 87, 92.9, 178, -178].map(settle)).toEqual([0, 0, 90, 90, 180, 180])
expect([4, 86, -94].map(settle)).toEqual([4, 86, -94])   // too far to settle
expect([200, 88, 60, 20].map(handleOut)).toEqual([0, 0, 14, 22])
expect(clampZoom(0.4)).toBe(1); expect(clampZoom(9)).toBe(4)
const trim = { w: 200, h: 200 }
expect(rotateSide({ x: 80, y: 80, w: 40, h: 40 }, 0, 2, trim, 40)).toBe('top')
expect(rotateSide({ x: 80, y: 2, w: 40, h: 40 }, 0, 2, trim, 40)).toBe('bottom')
expect(rotateSide({ x: 80, y: 158, w: 40, h: 40 }, 180, 2, trim, 40)).toBe('bottom')
```
  Swipe rule: `|dx| > 1.5 |dy|`, and `|dx| ≥ 60`, or `|dx| ≥ 30` at 0.5 px/ms or more. `rotateSide` picks the bottom only when the handle's middle, `away` px beyond the top edge, falls off the page and the one at the bottom does not. `useTouch`: false without a provider; touch → true; mouse → false; pen → unchanged; a coarse primary pointer starts true.
- [ ] **Step 3:** Run; expect failure. Implement; wrap the app with `TouchProvider` in `main.tsx`. Run; pass.
- [ ] **Step 4:** Commit "Know whether a finger or a mouse is used".

### Task 2: One finger

**Files:** Create `src/ui/Editor/useStageGestures.ts`, `tests/unit/stage-gestures.test.tsx`, `tests/e2e/touch.spec.ts`. Modify `ElementBox.tsx`, `SpreadView.tsx`, `Editor.tsx`, `theme.css`.

**Interfaces:** Consumes Task 1. Produces:
- `useStageGestures({ stage, sheet, zoom, drawing, onTap, onSwipe, onZoom })` with `stage`, `sheet: RefObject<HTMLElement | null>` (`sheet` is the wrapper around the pages, which may be moved while a gesture runs), `onTap(target: Element)`, `onSwipe(dir: 1 | -1)`, `onZoom(z: number, at: { x: number; y: number })` (client px). It registers its own listeners on the stage in the capture phase, and leaves mouse and pen alone.
- `ElementBox` and `SpreadView` ignore a finger's `pointerdown` unless the element is selected (or the press is on a handle). `ElementBox` listens for `CANCEL`.
- The Editor's `tapped(target: Element)`: the nearest `[data-testid="el"]` is selected and focused; a page deselects and becomes the active page; the bare stage closes the drawer.
- In `touch.spec.ts`, `fingers(page)` with `down(id, x, y)`, `move(id, x, y, steps?)`, `up(id)`, sent through `Input.dispatchTouchEvent`.

- [ ] **Step 1: Failing unit tests** (pointer type `touch` unless said otherwise):
  - a drag on an unselected photo neither selects nor moves it, and leaves no undo step; a tap selects it; a drag then moves it by the right millimetres as one undo step;
  - a tap that wanders 8 px still selects; 12 px does not;
  - dragging a selected thing starts after 10 px by finger, and after 3 px by mouse as today;
  - a drag on empty paper with something selected keeps it selected; a tap there deselects;
  - `pointercancel` in the middle of a drag puts the thing back, no undo step, and the next tap works;
  - mouse and pen: press and drag an unselected photo in one go, as today.
- [ ] **Step 2: Failing browser tests** at 390×844: a swipe left shows the next page and right the one before; the first and last page stay; a swipe starting 10 px from the left edge does nothing; a swipe that starts on a photo turns the page and moves nothing; with a drawer open from the bottom, a vertical drag scrolls the page behind it; a tap on a panorama half selects it.
- [ ] **Step 3:** Run both; expect failures.
- [ ] **Step 4:** Implement. A finger's first 10 px decide: mostly sideways with nothing to scroll sideways is a swipe; otherwise the stage is scrolled by hand if it has anywhere to go. While swiping, the sheet follows the finger (a third as far where there is no page to go to; not at all under reduced motion). `touch-action: none` on the stage and all in it; `-webkit-touch-callout: none` and no selection there; `contextmenu` from a finger is prevented, so a long press shows no image menu.
- [ ] **Step 5:** Run; compare: 0 pixels. Commit "Select by a tap, and turn pages by a swipe".

### Task 3: Two fingers and zoom

**Files:** Create `ZoomButtons.tsx`, `tests/unit/zoom.test.tsx`. Modify `useStageGestures.ts`, `Editor.tsx`, `theme.css`, `touch.spec.ts`.

**Interfaces:** Produces:
- Editor state `zoom: number` (1 is Fit); the scale handed to `SpreadView` is `fitted × zoom`. `zoomTo(z: number, at?: { x: number; y: number })` keeps the point of the page under `at` in place (`at` defaults to the middle of the selected thing if it is in view, else of the stage).
- `ZoomButtons({ zoom, onZoom })`: `role="group"`, name `Zoom`; `Zoom in` always; `Zoom out` and `Fit` once zoomed in, as they do nothing before and would cover the page *(planner's call)*. One press is ×1.5, within 1–4. Each change is announced as `Zoom 150%`.

- [ ] **Step 1: Failing unit tests:** the buttons step 100 → 150 → 225 → 338 → 400 % and back, Fit goes to 100; next page, a swipe, Show me on another page, one or both pages, and turning the device *(planner's call)* all return to Fit; adding, selecting and undoing do not; there are no buttons in Wide without a finger; the saved book is the same object after zooming.
- [ ] **Step 2: Failing browser tests** with two fingers at 390×844:
  - spreading from 100 to 200 px apart gives about 2× (±5%), and the point of the page that was between the fingers is within 4 px of it at the end; spreading on stops at 4×, pinching stops at Fit;
  - moving both fingers moves the view; at 2× one finger moves the view, and reaches all four edges of the page;
  - a second finger during a drag of the selected photo puts it back and zooms; Undo stays off;
  - after a pinch, lifting one finger and moving the other 100 px changes nothing until all are up;
  - at 3×, selecting a thing and opening Look, opening Caption, or adding text brings it into view;
  - browser zoom is not touched: `visualViewport.scale` stays 1.
- [ ] **Step 3:** Run; expect failures.
- [ ] **Step 4:** Implement. The second finger's `pointerdown` stops there and sends `CANCEL`. While the fingers move, only the sheet's `transform` changes; on release the zoom is set once, and a layout effect scrolls so that the anchored point (kept in page mm) is where the fingers left it. The buttons float at the stage's lower right corner, over the pages, 44 px each. When something is added while zoomed in, `showSelected` runs.
- [ ] **Step 5:** Run; compare: 0 pixels. Commit "Zoom in on a page with two fingers".

### Task 4: Handles for fingers, and keeping the shape

**Files:** Modify `ElementBox.tsx`, `SpreadView.tsx`, `SelectionBar.tsx`, `Editor.tsx`, `theme.css`; tests in `elementbox.test.tsx`, `selection-bar.test.tsx`, `touch.spec.ts`.

**Interfaces:** Consumes `useTouch`, `handleOut`, `rotateSide`, `settle`. Produces:
- `ElementBox` gains `keepShape?: boolean`, used only for a finger's resize.
- `canKeepShape(el: Element): boolean` in `SelectionBar.tsx`: photo (not a panorama half), sticker, tape, stamp. Text has no switch and always resizes freely: a wider box is how its lines are changed *(planner's call)*. Travel pieces, doodles and QR codes always keep their shape and have none either.
- `SelectionBar` gains `keepShape: boolean`, `onKeepShape(on: boolean)`: a button `Keep shape` with `aria-pressed`, there while a finger is used.

- [ ] **Step 1: Failing unit tests:** with a finger, each handle's box is 44×44 and what it shows 16×16; with a mouse they are as today (10 px, and 14 px for rotate); on a 20 px element the four handles leave its middle free (`document.elementFromPoint` cannot tell in happy-dom: check their places from `handleOut`); a finger's corner drag of a photo keeps its proportions with the switch on, and not with it off; Shift with a mouse works as today; text resizes freely; rotating by finger to 88° gives 90 and to 85° gives 85; by mouse 88° stays 88; the rotate handle of a thing at the page's top is under it, and turning by it is not off by 180°.
- [ ] **Step 2: Failing browser tests** at 320×640 and 390×844: a 6 mm sticker in the page's corner, and one turned by 45°, are each moved, made larger and rotated by finger, one undo step each; all the handles' middles are inside the stage or can be scrolled there.
- [ ] **Step 3:** Run; expect failures. Implement: the 44 px box is transparent with the drawn handle in its middle. Run; pass.
- [ ] **Step 4:** Seven actions fit a phone's bar at 320 px without scrolling sideways, and the tablet's bar stays one row from 700 px (left over from part 1): test both.
- [ ] **Step 5:** Compare: 0 pixels. Commit "Give fingers handles they can hold".

### Task 5: Drawing with a finger, a pen and a palm

**Files:** Modify `DrawLayer.tsx`, `useStageGestures.ts`; tests in `draw-mode.test.tsx`, `touch.spec.ts`.

- [ ] **Step 1: Failing tests:** one finger draws at 2×, and the line is where the finger was, in page mm within 0.5; a second finger drops the unfinished line, adds no undo step, and zooms; lifting one of the two and going on draws nothing until all are up; one finger never turns the page while drawing, nor moves the view; while a pen draws, a touch anywhere is ignored and the stroke is whole; a pen can draw right after a palm was lifted. The existing test "a second pointer while drawing is ignored" keeps its pen case and changes for two fingers, as the spec asks.
- [ ] **Step 2:** Run; expect failures. Implement: `DrawLayer` listens for `CANCEL`; the hook ignores fingers while a pen is down. Run; pass; compare: 0 pixels.
- [ ] **Step 3:** Commit "Draw with one finger and zoom with two".

### Task 6: A finger on a laptop

**Files:** Create `TouchBar.tsx`, `tests/unit/touch-bar.test.tsx`. Modify `Editor.tsx`, `theme.css`.

**Interfaces:** `TouchBar({ el, zoom, onZoom, keepShape, onKeepShape, onEditText, onReplace, onDelete, onDone })`: `role="toolbar"`, name `Touch`; the zoom buttons always, and with something selected Edit text (or its other name), Replace, Keep shape, Delete, Done. Look and Crop are left out: the Inspector is open beside the page.

- [ ] **Step 1: Failing tests:** in Wide it is not there at first; a touch on the book brings it; a mouse press takes it away; its Edit text types on the page as a double-click does; nothing under it moves when it comes (it floats). At 1366×1024 with touch, swipe, pinch and drag work as on a tablet.
- [ ] **Step 2:** Run; fail; implement; pass; compare: 0 pixels. Commit "Give a finger on a laptop its own small bar".

### Task 7: Everything big enough, and nothing hidden

**Files:** Modify `theme.css`, `PagePaper.tsx`, `CoverSection.tsx`, `PickScreen.tsx`, `ElementBox.tsx`, `Editor.tsx`, `touch.spec.ts`.

- [ ] **Step 1: Failing browser test** "every control is big enough for a finger": at 390×844, 844×390 and 820×1180 with a coarse pointer, on Start, Pick, Crew (one person), Edit (each drawer, with and without a selection), Export and each dialog, collect every visible button, link, select, summary, text field and labelled checkbox under 44 px high, or under 44 px wide if it has only an icon. For a checkbox, its label counts. Links inside a sentence do not count. The list must be empty.
- [ ] **Step 2:** Run; it names what to change. Fix in one block under `@media (pointer: coarse)`, not by `useTouch`: a laptop's bars must not grow under the finger at the first touch. The header stays within 56 px, and part 1's sizes for the book still hold.
- [ ] **Step 3: Failing tests, then text for reasons** that only a tooltip gives today, shown while a finger is used: `Add a photo to the book first` (photo paper and cover photos), `All … already use this paper`, why a video cannot be picked. Go through every `:hover` rule and every `title` in `src/ui`: anything seen or explained only there gets another way; list what was checked in the commit.
- [ ] **Step 4:** Left over from part 1: Escape after typing opened from the page gives the focus to the thing typed in, not to `body`: test, then fix in `openText`.
- [ ] **Step 5:** Run all; compare: 0 pixels. Commit "Make every control big enough for a finger".

### Task 8: A whole book by finger, and release checks

- [ ] **Step 1:** In `touch.spec.ts`, at 390×844 and 820×1180, only through `fingers`: open, build, swipe to a day, tap a photo, move, resize and rotate it, zoom in, draw a line, add a sticker and pull it to a corner, undo and redo, export; the PDF opens with the right page count and the photo is where it was left.
- [ ] **Step 2:** Same PDF: export, zoom, swipe about and select things without changing any, export again: the same bytes.
- [ ] **Step 3:** `npx tsc -b`, the full unit suite, and the full browser suite on port 4273; a last comparison of the laptop pictures.
- [ ] **Step 4:** README: finger editing is no longer "basic for now".
- [ ] **Step 5:** Ask the owner about Safari's test engine again (a one-time download; tell its size). Two-finger tests cannot run in it; the rest of `any-device.spec.ts` can.
- [ ] **Step 6:** Final review, fixes, pictures. Ask before merging and publishing. Then the owner tries on a real iPhone and Android phone: tap, drag, swipe, pinch, handles, drawing, a long press on a photo, and the back-swipe at the edge. Until then it is reported as not checked on real devices.
