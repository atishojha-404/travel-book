# Travel Book — UI refresh and open-folder progress

Date: 2026-12-10. Status: draft for approval.

## Intent

The app works, but its chrome looks like an unstyled form. It uses default browser buttons, a bare centred start
screen and about 180 one-off inline styles. The owner wants it to look current and attractive, because they will
share it with friends at atishojha-404.github.io/travel-book.

Opening a big trip takes minutes (Langtang: 1,021 photos, about 8 minutes). Today the only sign of progress is a
text line, so opening needs a real progress bar.

Direction chosen by the owner: **warm travel journal**. That means a modern layout (cards, real icons, a step bar,
consistent spacing) in a palette and type that feel like part of the diary being made.

## Goals

- One consistent visual system across every screen of the app's chrome:
  - start
  - opening
  - resume prompt
  - Pick
  - Crew
  - Edit
  - Export
  - dialogs
- A progress display while a trip opens. It covers every phase, with counts, a percentage and a rough time left.
  A compact version stays visible in the workspace while thumbnails are still building in the background.
- Light and dark modes. The app already follows the system setting through `prefers-color-scheme`.
- Readable at laptop sizes, 1280 px wide and up. The start and opening screens should also work on a narrow window.

## Non-goals

- No change to how book pages look on screen or in the PDF (`src/ui/render/*`, `src/core/pdf/*`,
  `src/core/style.ts`). Polaroids, tape, handwriting and stamps stay exactly as they are.
- No new features and no change to behaviour or flow. The only new behaviour is the progress reporting.
- No phone layout for the editor. It needs a large screen.

## Anti-goals (failure even if it "works")

- Anything that loads from another site, such as a font CDN or icon CDN. The CSP allows the app's own files only,
  and the privacy promise depends on that.
- A heavier or slower app: no UI framework, and no CSS-in-JS runtime.
- Kitsch: no emoji used as UI decoration, and no handwriting font for body text, which would be hard to read.
- Worse accessibility. Keep visible focus rings, real buttons and labels, contrast of 4.5:1 or better for text,
  and a progress bar that screen readers can read.

## Constraints

- **CSP:** `default-src 'self'`; `style-src 'self' 'unsafe-inline'`; `font-src 'self' data:`. Fonts and icons
  must be bundled.
- **Tests find controls by role and name, and by `data-testid`.** That covers the browser tests in `tests/e2e`
  and the unit tests in `tests/unit/*.tsx`. Keep every accessible name and test id. Where wording must change,
  update the tests in the same change.
- **Browsers:** Chromium is the main target. Firefox and Safari use the read-only folder fallback and must still
  render properly.
- **Fonts and licences:** Caveat and Kalam (OFL) are already bundled in `public/fonts`. New third-party code
  must be credited. `scripts/npm-licenses.ts` collects npm notices at build time.

## Approaches considered

1. **Plain CSS design tokens plus a small in-house component kit — chosen.**
   - One stylesheet holds CSS custom properties (colours, radii, shadows, spacing, type scale) and component
     classes.
   - A handful of small React components (Button, IconButton, Card, Field, ProgressBar, Stepper, Badge) replace
     the ad-hoc inline styles.
   - No new build tooling. Dark mode comes from swapping the tokens.
2. **Tailwind CSS.** Rejected: it adds a build dependency and would mean rewriting every screen's markup into
   utility classes. Large churn for the same visual result.
3. **A component library (MUI, Chakra and similar).** Rejected: heavy, gives a generic look that fights the
   journal direction, and runtime style injection is awkward under the CSP.

Icons come from **lucide-react** (ISC licence). It is tree-shaken, so only the icons used ship, and it is
credited through the existing npm-licenses step. This was the controller's call; the owner did not choose it.

## Design

### Visual language

- **Palette, light:**
  - warm paper background, around `#faf6ee`
  - card surface, around `#fffdf9`
  - ink text, around `#2b2620`
  - muted text, around `#6f665b`
  - hairline border, around `#e8e0d2`
  - terracotta accent, around `#c0623b`, with a darker hover shade and a pale tint for selected states
  - forest green for success and picked photos, around `#3d7a5a`
  - a red for danger
- **Dark:** the same roles on a deep warm brown-grey (around `#1c1916`), with lifted text and a brighter
  terracotta. Exact values are left to the builder, as long as contrast holds.
- **Type:**
  - Body and UI: the system sans stack, as today.
  - Brand wordmark and the big screen titles ("Travel Book" and the start-screen headline): **Caveat**, which is
    already bundled.
  - Section headings: the sans at weight 600.
  - Use a small type scale (12/14/16/20/28/44).
- **Shape and depth:**
  - radius 10 px for cards, 8 px for buttons and inputs, 999 px for pills
  - soft, warm shadows; cards have a hairline border plus a light shadow
  - very subtle paper texture or grain on the app background, done in CSS only, optional
- **Controls:**
  - Buttons come in four kinds:
    - primary: terracotta filled
    - secondary: surface with a border
    - ghost: text only
    - danger
  - Each button has an optional leading icon, and disabled and focus-visible states.
  - Inputs, selects and the range slider are restyled to match, including the accent colour.
- **Motion:** short (150 ms) transitions on hover and focus only, turned off under `prefers-reduced-motion`.

### Screens

- **Start:**
  - A centred card on the paper background. It shows the Caveat wordmark "Travel Book" and a one-line tagline,
    for example "Turn a trip folder into a printable diary book".
  - A large primary **Open trip folder** button with a folder icon.
  - Under it, three short "how it works" steps with icons: pick, crew, print.
  - A privacy line: photos never leave your computer.
  - The read-only browser note becomes a soft info callout. The `travelbook.json` chooser becomes a styled
    secondary file button showing the chosen file's name.
  - Credits & licences becomes a footer link.
  - Errors show as an error callout.
- **Opening (new progress view):** replaces the start card while a folder opens.
  - It shows the folder name and the current phase:
    1. *Finding photos* — listing the folder. The total is unknown, so the bar is indeterminate and shows the
       count found so far.
    2. *Reading dates and cameras* — EXIF. Shows n / total.
    3. *Making thumbnails* — shows n / total, cached ones included, so a reopen jumps quickly.
  - The bar shows overall progress, an "about N min left" estimate once enough items are done, and a count of
    failures that can be expanded.
  - `role="progressbar"` with `aria-valuenow`, `aria-valuemax` and `aria-valuetext`. The existing
    `data-testid="status"` and its `data-phase` attribute stay on the status element.
  - Today the workspace appears as soon as the scan finishes, while thumbnails keep building. That stays.
  - The workspace header then shows a **compact progress pill** ("Thumbnails 512 / 1,021"), with a slim bar,
    until the open is done.
- **Resume prompt and relink summary:** same card style, with clear primary and secondary actions. Start fresh
  keeps its confirmation.
- **Workspace header:** a sticky top bar.
  - Left: the wordmark and the trip name.
  - Centre: a **stepper** for Pick → Crew → Edit → Export, with the current step highlighted. Edit and Export are
    disabled until a book is built, as today.
  - Right:
    - undo and redo as icon buttons with tooltips
    - Save, with its saved/unsaved status as a small pill
    - Change folder and Credits, moved into a small overflow menu or kept as ghost buttons (builder's choice;
      keep their accessible names)
- **Pick:**
  - A toolbar card holds:
    - the "4 of 6 photos picked" count as a badge
    - the photos-per-day slider, with its explanatory note as hint text
    - **Build book** as the primary action
  - Book settings and Camera clocks become tidy collapsible cards.
  - Day sections get a heading row: day, date, and a "picked" badge.
  - Thumbnails have rounded corners and a hover lift. Picked photos get a green ring and a check badge. Unpicked
    and undated photos are dimmed, with a clear label.
- **Crew:**
  - Each person is a card with a face circle, name, nickname and dedication note fields.
  - The "add person" row is a card with a primary Add button.
  - Book title and author fields go into a settings card.
- **Edit:**
  - The toolbar is grouped:
    - navigation: prev, "Pages 2–3", next
    - add: text, stamp, tape, photo, with icons
    - pages: add and delete
    - the guides toggle
  - Groups are separated by hairlines.
  - The sticker tray and the inspector become panels on the surface colour with section titles. The sticker
    tray's category headings stay.
  - The canvas backdrop is a calm warm grey with a soft shadow under the spread. Page rendering itself is
    untouched.
- **Export:**
  - A settings card: quality, per-person copies, plain copy.
  - The export button is the primary action.
  - Export progress uses the same ProgressBar component.
  - Results are a list of files with icons.
- **Dialogs (ConfirmDialog, credits):**
  - Shown as a centred card on a dimmed, blurred backdrop.
  - The title, the message, then the actions on the right.
  - The danger action is styled as danger.

### Progress reporting (the only logic change)

- `scanFolder` gets an optional `onProgress(phase, done, total)` callback:
  - `'listing'`: `done` is the number found so far, `total` is null
  - `'reading'`: `done` and `total` are files
- App also tracks the thumbnail count it already keeps.
- The progress model and the time-left estimate should be small pure functions, so they can be unit tested:
  - The estimate uses the rate since that phase started.
  - It appears after at least 5 items and 3 seconds.
  - It is rounded to a friendly value ("less than a minute", "about 4 min").
- Overall percent weights the phases: listing about 5%, reading about 15%, thumbnails about 80%. This is the
  builder's call.

### Code shape

- The tokens and component styles go in `src/ui/theme.css`, which replaces the chrome parts of
  `src/index.css`. The kit components go in `src/ui/kit/`.
- Screens drop their inline layout styles in favour of the kit and classes. Inline styles stay only for truly
  dynamic values, such as positions and sizes computed from the book.

## Settled after the builder check (controller's calls)

- **Accessible names stay identical.** The tests find these buttons by role and name, so each keeps exactly the
  name it has today, as visible text or as an `aria-label`:
  - Build book, Save, Undo, Redo
  - Pick, Crew, Edit, Export
  - Change folder, Credits & licences
  - Open trip folder, Continue where you left off, Start fresh
  - Export PDFs, Add person, Delete page, Add page
  - Next spread and Previous spread

  Icon-only buttons carry the name as `aria-label` plus a tooltip. **No overflow menu:** Change folder and
  Credits stay visible as ghost buttons, so no extra click is needed and the tests are unaffected.
- **There is exactly one status element.** It keeps `data-testid="status"` and `data-phase`
  (`'scanning' | 'thumbnails' | 'done'`, plus `'idle'`). The opening view and the header pill are two
  presentations of the same progress state. Only the one currently shown carries the test id. The text
  "N / M thumbnails" stays somewhere in it, because the browser tests read it.
- **Time left is estimated per phase.** It uses the current phase's rate. The overall percent uses the phase
  weights. A cached reopen can race through the phases; nothing special is shown for that.
- **Flow:**
  1. Start.
  2. The Opening view, for listing and reading.
  3. When the scan finishes: the resume prompt if there is something to resume, otherwise the workspace.
     Thumbnails keep building while either is shown. The resume prompt shows the compact progress pill too.
- **Firefox and Safari:** listing goes through the same `TripFolder.list()` async iteration, so the same
  callback works there.
- **Screenshots:** use the existing fixture trip `tests/fixtures/trip` and the local script `.local/shots.mjs`,
  which is git-ignored.

## Left to the builder

- Exact colour values within the palette roles, provided contrast holds in both modes.
- Spacing details, and whether secondary header actions go into an overflow menu.
- Icon choices per control.
- The weights of the progress phases.

## Verification

- `npm run check` stays green: type check, unit tests and browser tests. The tests are updated only where
  wording or structure changed on purpose.
- New unit tests cover the progress model, the time-left estimate, and the scan progress callback.
- Before and after screenshots of each screen, in light and dark, on the fixture trip.
- A manual open of Langtang to see the progress bar on a real trip.
