# UI Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the whole app chrome in the warm travel-journal direction, and show a real progress display while a trip folder opens.

**Architecture:**
- One stylesheet of design tokens and component classes: `src/ui/theme.css`.
- A small React kit in `src/ui/kit/`.
- A pure progress model in `src/core/progress.ts`, fed by an `onProgress` callback added to `scanFolder` and by
  the thumbnail count App already keeps.
- Screens swap their ad-hoc inline styles for kit components and classes. Book-page rendering is untouched.

**Tech Stack:** React 19, TypeScript 5.9, Vite 6, Vitest 4 with @testing-library, Playwright, and lucide-react,
which is new. Licence: ISC.

**Spec:** `docs/superpowers/specs/2026-12-10-ui-refresh-design.md`. Read it. Its "Settled after the builder
check" section is binding.

## Global Constraints

- Never touch `src/ui/render/*`, `src/core/pdf/*` or `src/core/style.ts`. Book pages must render identically.
- Nothing may load from another origin. The CSP is `default-src 'self'`, `style-src 'self' 'unsafe-inline'` and
  `font-src 'self' data:`, so fonts and icons must be bundled.
- Every accessible name the tests use stays exactly the same, as visible text or as an `aria-label`. That
  includes:
  - Build book, Save, Undo, Redo
  - Pick, Crew, Edit, Export
  - Change folder, Credits & licences
  - Open trip folder, Continue where you left off, Start fresh, Discard and start fresh, Start a new book
  - Export PDFs, Add person, Delete page, Add page, Next spread, Previous spread
  - Replace photo, Use this face, Choose face, Remove face, Rebuild layout, Replace my layout
  - Replace travelbook.json, Cancel, Move up, Move down, Remove
- Every `data-testid` stays. In particular there is exactly one `data-testid="status"`, carrying `data-phase`
  (`'idle' | 'scanning' | 'thumbnails' | 'done'`), and its text contains `N / M thumbnails`.
- No overflow menu. Change folder and Credits stay visible as ghost buttons.
- Light and dark modes come from `prefers-color-scheme`. Text contrast must be 4.5:1 or better in both.
  Focus-visible rings are required, and motion is turned off under `prefers-reduced-motion`.
- The handwriting font (Caveat, already in `public/fonts`) is used only for the wordmark and the big screen
  titles. All other text uses the system sans stack.
- No new dependency other than `lucide-react`.
- Tooling:
  - `npm run check` (tsc, then vitest, then playwright) must pass at the end of every task.
  - Commits are local only, never pushed. No Co-Authored-By trailer.
  - Commit messages: a short imperative subject, then a body that says why.

## Review Focus

1. **A 1,000+ photo trip opening:** the bar must keep moving and must not re-render the whole app on every
   thumbnail. Throttle progress state updates to at most about 10 per second. *Test in Task 2:* the
   `throttle`-style helper drops intermediate updates but always delivers the final one.
2. **A reopen where every thumbnail is cached:** the phases race through. The estimate must not show nonsense
   such as "NaN" or "Infinity" for zero elapsed time. *Test in Task 2:* `timeLeft` returns null before 5 items
   and before 3 s have passed.
3. **An empty folder or a folder with only videos:** total 0. Percent must not be NaN, and the view must not hang.
   *Test in Task 2:* `overallPercent` with total 0 returns 100 for a finished phase.
4. **Dark mode:** every kit component must be readable. *Check in Task 8:* dark screenshots of every screen,
   reviewed by eye.
5. **Keyboard-only use:** icon-only buttons must have names and visible focus.
   *Test in Task 1:* an IconButton renders a button whose accessible name is its `label` and which has a
   `title` tooltip.

---

### Task 1: Theme tokens and the UI kit

**Files:**
- Create: `src/ui/theme.css`
- Create: `src/ui/kit/Button.tsx`, `src/ui/kit/Card.tsx`, `src/ui/kit/Badge.tsx`, `src/ui/kit/Callout.tsx`,
  `src/ui/kit/ProgressBar.tsx`, `src/ui/kit/Stepper.tsx`, `src/ui/kit/index.ts`
- Modify:
  - `src/index.css`: keep only the reset and root sizing; tokens move to theme.css
  - `src/main.tsx`: import `./ui/theme.css` after `./index.css`
  - `package.json`: add `lucide-react`
- Test: `tests/unit/kit.test.tsx`

**Interfaces (Produces):**
- `Button(props: ButtonHTMLAttributes & { variant?: 'primary'|'secondary'|'ghost'|'danger'; icon?: ReactNode; size?: 'sm'|'md'|'lg' })`.
  The default variant is `'secondary'`. It always renders a `<button type="button">` unless a `type` is passed.
- `IconButton(props: ButtonHTMLAttributes & { label: string; icon: ReactNode; variant?: ButtonVariant })`: sets
  `aria-label={label}` and `title={label}`.
- `Card({ title?: ReactNode; actions?: ReactNode; children; className? })`: a `<section>` element, with an `<h2>`
  when there is a title.
- `Badge({ tone?: 'neutral'|'accent'|'success'|'danger'; children })`.
- `Callout({ tone: 'info'|'warning'|'error'; children; role? })`: `role="alert"` when the tone is `'error'`.
- `ProgressBar({ value: number | null /* 0..100, null = indeterminate */; label: string; valueText?: string; size?: 'sm'|'md' })`:
  `role="progressbar"`, `aria-label`, `aria-valuemin=0`, `aria-valuemax=100`, and `aria-valuenow` only when the
  value is not null. `aria-valuetext` comes from `valueText`.
- `Stepper({ steps: { id: string; label: string; disabled?: boolean }[]; current: string; onSelect(id) })`: one
  `<button>` per step, with its accessible name exactly equal to `label`, and `aria-current="step"` on the
  current one.
- CSS classes for the screens, defined in theme.css:
  - layout: `.tb-page`, `.tb-toolbar`, `.tb-row`, `.tb-stack`, `.tb-muted`, `.tb-hint`
  - controls: `.tb-input`, `.tb-select`, `.tb-range`
  - icon sizing: `.tb-icon`
  - the dialog pieces: `.tb-dialog-backdrop`, `.tb-dialog`, `.tb-dialog-actions`
  - the wordmark: `.tb-wordmark`, in Caveat
- The tokens are CSS custom properties named `--tb-*`. The palette roles and radii are the ones in the spec's
  "Visual language" section.

- [ ] **Step 1:** Install the dependency: `npm install lucide-react`. Then run `npm run build` and confirm
  `public/licenses` picks up lucide's notice through `scripts/npm-licenses.ts`.
- [ ] **Step 2:** Write the failing tests in `tests/unit/kit.test.tsx`:
  - `IconButton exposes its label as name and tooltip`:
    `getByRole('button', { name: 'Undo' })` has `title` set to `'Undo'`.
  - `ProgressBar determinate`: given `value={42.4} label="Opening"`, the progressbar has `aria-valuenow="42"`.
  - `ProgressBar indeterminate`: given `value={null}`, the progressbar has no `aria-valuenow`.
  - `Stepper marks the current step and disables steps`: given steps Pick, Crew and Edit (disabled) with
    current `crew`, the Crew button has `aria-current="step"`, the Edit button is disabled, and clicking Pick
    calls `onSelect('pick')`.
  - `Callout error is an alert`.
- [ ] **Step 3:** Run `npx vitest run tests/unit/kit.test.tsx` and expect it to FAIL because the modules are
  missing.
- [ ] **Step 4:** Implement the kit and `theme.css`, including dark tokens, focus-visible rings, reduced
  motion, and the `@font-face` for Caveat from `fonts/` (reuse the existing font file path the renderer uses).
- [ ] **Step 5:** Run `npm run check` and expect everything to PASS. No screen uses the kit yet.
- [ ] **Step 6:** Commit with the subject "Add the theme tokens and UI kit".

### Task 2: Progress model and scan progress

**Files:**
- Create: `src/core/progress.ts`
- Modify: `src/platform/scan.ts` (`scanFolder`)
- Test: `tests/unit/progress.test.ts`, plus an addition to the existing scan tests in `tests/unit/folder.test.ts`
  or `media.test.ts`, wherever `scanFolder` is tested today

**Interfaces (Produces):**
- `type OpenPhase = 'listing' | 'reading' | 'thumbnails' | 'done'`
- `interface OpenProgress { phase: OpenPhase; done: number; total: number | null; phaseStartedAt: number /* ms */; failures: number }`
- `PHASE_WEIGHTS: Record<'listing'|'reading'|'thumbnails', number>`, set to `{ listing: 5, reading: 15, thumbnails: 80 }`.
- `overallPercent(p: OpenProgress): number | null`: returns 0..100. While listing with an unknown total it
  returns null (indeterminate). A finished phase with total 0 counts as complete. `'done'` returns 100.
- `timeLeft(p: OpenProgress, now: number): number | null`: seconds left in the current phase, using the rate
  since `phaseStartedAt`. It returns null when `done < 5`, when less than 3000 ms has elapsed, or when the
  total is unknown.
- `formatTimeLeft(seconds: number): string`:
  - under 60 → "less than a minute"
  - under 90 → "about 1 min"
  - otherwise → `about ${Math.round(s / 60)} min`
- `throttled<T>(fn: (v: T) => void, ms: number): { push(v: T): void; flush(): void }`: delivers at most one
  value per `ms`, always the latest. `flush()` delivers any pending value at once.
- `scanFolder(folder, exif?, onProgress?: (phase: 'listing'|'reading', done: number, total: number | null) => void)`:
  - `'listing'` fires with the running count of media files found and `total` null.
  - Then `'reading'` fires with done going from 0 to media.length, always ending at `done === total`.

- [ ] **Step 1:** Write the failing tests:
  - `overallPercent`:
    - listing with total null gives null
    - reading 50/100 gives 5 + 7.5 = 12.5
    - thumbnails 0/0 gives 100
    - done gives 100
  - `timeLeft`:
    - null at done=4
    - null at 2 s elapsed
    - given done=10, total=110 and 10 s elapsed, it returns 100
  - `formatTimeLeft(30)` gives "less than a minute"; `formatTimeLeft(75)` gives "about 1 min";
    `formatTimeLeft(250)` gives "about 4 min".
  - `throttled`, with `vi.useFakeTimers`: three pushes inside the window deliver the first, then the last
    after `ms`. `flush` delivers the pending value immediately.
  - `scanFolder` reports progress: with a fake folder of 3 photos and 1 `.txt` file, the calls end with
    `['reading', 3, 3]`, every `'listing'` call has total null, and the reading counts never decrease.
- [ ] **Step 2:** Run `npx vitest run tests/unit/progress.test.ts` and expect it to FAIL.
- [ ] **Step 3:** Implement `src/core/progress.ts`, then add the callback to `scanFolder`. Its behaviour without
  the callback must stay unchanged.
- [ ] **Step 4:** Run `npm run check` and expect everything to PASS.
- [ ] **Step 5:** Commit with the subject "Report progress while a trip folder is read".

### Task 3: Start, opening and resume screens

**Files:**
- Create: `src/ui/OpeningView.tsx`, `src/ui/ProgressPill.tsx`
- Modify:
  - `src/ui/App.tsx`: start screen, progress state, status element
  - `src/ui/ResumePrompt.tsx`, `src/ui/RelinkSummary.tsx`
  - `src/ui/ConfirmDialog.tsx`, `src/ui/CreditsLink.tsx`: dialog look only
- Test: `tests/unit/opening.test.tsx`; update `tests/unit/resume.test.tsx` only if structure changes require it

**Interfaces:**
- Consumes:
  - from Task 1: Button, Card, Callout, ProgressBar, `.tb-wordmark`, `.tb-dialog*`
  - from Task 2: OpenProgress, overallPercent, timeLeft, formatTimeLeft, throttled, and scanFolder's
    `onProgress`
- Produces:
  - `OpeningView({ folderName: string; progress: OpenProgress; now: number; failures: ReactNode })`
  - `ProgressPill({ progress: OpenProgress })`: the compact form, a slim bar plus the text
    `Thumbnails n / total`
  - App passes a status node into Workspace exactly as today: the existing `status` prop, now a ProgressPill
    while not done.
  - The single `data-testid="status"` element, with `data-phase`, wraps whichever of OpeningView or
    ProgressPill is shown. Its text includes `${thumbCount} / ${items.length} thumbnails`.

Behaviour:
- **Start screen:**
  - a centred Card with the wordmark "Travel Book" and the tagline "Turn a trip folder into a printable diary
    book"
  - a large primary "Open trip folder" button with a folder icon
  - three how-it-works steps (Pick the best photos, Add your crew, Print the book) with icons
  - the privacy line "Your photos never leave this computer."
  - the read-only note as an info Callout
  - the `travelbook.json` chooser as a styled file button. Keep `data-testid="project-input"` on the `<input>`.
  - errors as an error Callout
  - Credits & licences in a footer
- **While scanning:** OpeningView replaces the start card.
  - Phase titles are "Finding photos" (listing), "Reading dates and cameras" (reading) and "Making thumbnails".
  - It shows the count, the percent, and "about N min left" when `timeLeft` is not null.
  - Failures appear in an expandable `<details>`, and the existing `thumb-error` list keeps its test ids.
- Progress state updates go through `throttled(…, 100)` and are flushed when each phase ends.
- The thumbnail phase starts when the scan resolves. It shows on the resume prompt and in the workspace as a
  ProgressPill until done.

- [ ] **Step 1:** Write the failing tests in `tests/unit/opening.test.tsx`:
  - `OpeningView shows phase, count and time left`:
    - given reading 40/100 with 10 s elapsed, it shows the text "Reading dates and cameras", "40 / 100", and
      "about 1 min left"
    - the progressbar has an `aria-valuenow` equal to `Math.round(overallPercent)`
  - `OpeningView listing is indeterminate`: the progressbar has no `aria-valuenow`, and the text shows
    "12 found".
  - `ProgressPill shows thumbnails count`: given thumbnails 512/1021, the text contains "512 / 1,021" and the
    progressbar is present.
- [ ] **Step 2:** Run `npx vitest run tests/unit/opening.test.tsx` and expect it to FAIL.
- [ ] **Step 3:** Implement the components and the App wiring. Restyle ResumePrompt, RelinkSummary,
  ConfirmDialog and CreditsLink with the kit, keeping all names and test ids.
- [ ] **Step 4:** Run `npm run check` and expect everything to PASS. That includes `tests/e2e/open-folder.spec.ts`
  and `save-reopen.spec.ts`, which read the status phase.
- [ ] **Step 5:** Commit with the subject "Restyle the start screen and show progress while a trip opens".

### Task 4: Workspace header

**Files:**
- Modify: `src/ui/Workspace.tsx`, `src/ui/UndoRedo.tsx`, `src/ui/SaveControls.tsx`
- Test: `tests/unit/workspace.test.tsx` (extend it), `tests/unit/save-ui.test.tsx` (keep passing)

**Interfaces:**
- Consumes: from Task 1, Stepper, IconButton, Button and Badge; from Task 3, the status node prop.
- Layout:
  - The header is a sticky bar: the wordmark plus the trip name on the left, the Stepper in the centre, and
    the actions on the right.
  - The right side holds, in order:
    - the status pill
    - Undo and Redo as IconButtons (lucide `Undo2` and `Redo2`, labels "Undo" and "Redo")
    - Save as a primary Button
    - the saved/unsaved text as a Badge
    - Change folder and Credits & licences as ghost Buttons
  - The tabs become the Stepper, with step labels exactly "Pick", "Crew", "Edit" and "Export". Disabled rules
    are unchanged.

- [ ] **Step 1:** Write the failing test in `tests/unit/workspace.test.tsx`:
  `header uses a stepper`. Before a book exists, the Crew button has `aria-current="step"` after you click it,
  and Edit and Export are disabled.
- [ ] **Step 2:** Run it and expect it to FAIL because `aria-current` is missing.
- [ ] **Step 3:** Implement the header.
- [ ] **Step 4:** Run `npm run check` and expect everything to PASS.
- [ ] **Step 5:** Commit with the subject "Restyle the workspace header as a step bar".

### Task 5: Pick screen

**Files:**
- Modify: `src/ui/PickScreen.tsx`, `src/ui/PhotoGrid.tsx`, `src/ui/PageSizeSetting.tsx`
- Test: `tests/unit/pick.test.tsx` and `tests/unit/photogrid.test.tsx` (keep passing; extend them)

The look:
- A toolbar Card with the "N of M photos picked" Badge, the per-day slider (`.tb-range`) with its note as
  `.tb-hint`, and Build book as a primary Button with an icon.
- Book settings and Camera clocks as collapsible Cards, using `<details>` styled as cards.
- Each day gets a heading row (day, date, and a picked Badge).
- Thumbnails get rounded corners and a hover lift. A picked photo gets a success-colour ring and a check badge.
  Unpicked photos are dimmed, and undated photos are labelled.
- The grid stays virtualised. Do not change PhotoGrid's windowing logic, only its look.

- [ ] **Step 1:** Add a test to `photogrid.test.tsx`, `picked tile is marked for assistive tech`: a picked tile's
  button has `aria-pressed="true"`. Add it only if it isn't already, and keep the current behaviour otherwise.
- [ ] **Step 2:** Run it and expect it to FAIL if `aria-pressed` is missing, or skip this if it already passes.
- [ ] **Step 3:** Implement the restyle.
- [ ] **Step 4:** Run `npm run check` and expect everything to PASS.
- [ ] **Step 5:** Commit with the subject "Restyle the Pick screen".

### Task 6: Crew screen

**Files:**
- Modify: `src/ui/CrewScreen.tsx`, `src/ui/FaceCrop.tsx`
- Test: `tests/unit/crew-screen.test.tsx` (keep passing)

The look:
- A settings Card holds the book title and author fields.
- Each person is a Card with:
  - a round face, or an initial when there is no face
  - name and nickname inputs
  - the dedication note textarea with a character counter (the existing limit, 400)
  - Move up, Move down and Remove as IconButtons with those exact labels
- The add-person row is a Card with a primary "Add person" Button.
- FaceCrop is restyled as a dialog using `.tb-dialog`.

- [ ] **Step 1:** Implement the restyle.
- [ ] **Step 2:** Run `npm run check` and expect everything to PASS.
- [ ] **Step 3:** Commit with the subject "Restyle the Crew screen".

### Task 7: Editor chrome

**Files:**
- Modify:
  - `src/ui/Editor/Editor.tsx`: the toolbar only
  - `src/ui/Editor/StickerTray.tsx`, `src/ui/Editor/Inspector.tsx`, `src/ui/Editor/PhotoPicker.tsx`
  - `src/ui/Editor/CropTool.tsx`
  - `src/ui/Editor/SpreadView.tsx`: the backdrop and shadow only
- Test: `tests/unit/pages-ui.test.tsx` and `tests/unit/elementbox.test.tsx` (keep passing)

The look:
- The toolbar is split into groups separated by hairlines:
  - navigation: Previous spread and Next spread as IconButtons with those labels, and the spread label between
    them
  - add: Add text, Add stamp, Add tape and Add photo, as Buttons with icons and the same visible text
  - pages: Add page and Delete page
  - the Guides toggle
- The sticker tray and the inspector become panels on the surface colour, with section titles.
- The canvas backdrop is a calm warm grey from the tokens, with a soft shadow under the spread.
- ElementBox handles and page rendering are not restyled.

- [ ] **Step 1:** Implement the restyle.
- [ ] **Step 2:** Run `npm run check` and expect everything to PASS, including `tests/e2e/edit.spec.ts` and
  `pages.spec.ts`.
- [ ] **Step 3:** Commit with the subject "Restyle the editor's toolbar and panels".

### Task 8: Export screen and visual verification

**Files:**
- Modify: `src/ui/ExportScreen.tsx`
- Test: `tests/unit/export-screen.test.tsx` (keep passing)
- Local only, not committed: `.local/shots.mjs`, extended to take light and dark screenshots of every screen

The look:
- A settings Card for quality, per-person copies and the plain copy.
- "Export PDFs" as a primary Button.
- Export progress uses ProgressBar.
- The results are a list of files with file icons.

- [ ] **Step 1:** Implement the restyle.
- [ ] **Step 2:** Run `npm run check` and expect everything to PASS.
- [ ] **Step 3:** Extend `.local/shots.mjs` with `colorScheme: 'dark'` runs. Capture every screen in both
  schemes, and the Opening view mid-scan. Inspect the images for contrast and layout problems, fix any, and
  re-run `npm run check`.
- [ ] **Step 4:** Commit with the subject "Restyle the Export screen".
