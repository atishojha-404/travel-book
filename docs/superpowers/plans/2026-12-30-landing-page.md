# 3D Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New visitors first meet a page with a 3D travel book that opens as they scroll; everyone else gets the start screen at once.

**Architecture:** `src/main.tsx` renders a small gate, `Entry`, which asks `firstScreen()` what comes first and loads the app (`src/ui/App.tsx`) as a separate part. The landing page lives in `src/ui/landing/`. Its book is six leaves of ordinary elements turned with CSS 3D from one number, worked out from the scroll position by pure functions.

**Tech Stack:** what the project has: React 19, TypeScript, Vite, plain CSS with the `--tb-*` tokens, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-30-landing-page-design.md`

## Global Constraints

- No new package. The CSP in `vite.config.ts` stays as it is. Nothing is loaded from another site.
- Saved books stay `version: 1` and are not touched. The editor, export and start screen change in nothing but the **About Travel Book** link.
- `<title>Travel Book</title>` stays exactly so: `OUR_PAGE` in `src/offline/worker.ts` knows the app by it.
- `src/offline/install.ts` is imported by `main.tsx` itself: the browser gives `beforeinstallprompt` once and early.
- `offline.start()` is called by the app only, never by the landing page.
- Files of `public/` through `publicUrl()`. New folders in `public/`: small letters only.
- Landing page before the app: under 150 KB packed (JS and CSS). Most frames under 33 ms on a 390×844 screen with the processor slowed four times.
- The words of the page are those of the spec. Colours and fonts from the tokens; text contrast at least 4.5:1 in light and dark; controls at least 44 px high on a coarse pointer.
- Made-up names only. No personal photos, device, drive or folder names, anywhere.
- The website's address is not known yet: `AUTHOR.website` is `null` until the owner gives it. Never guess one.
- Commit messages: short imperative subject, then why. No co-author lines. Push nothing without the owner's word.

## Review Focus

1. **Storage that fails or hangs** (private window, Safari losing its database): the start screen comes within a second, never a blank page. (Task 1)
2. **The app part can't be fetched** (offline, or a new version came out while the page was open): the page says so, and a press tries again. (Task 2)
3. **A press on Make your book before the app has arrived:** it shows that it is loading, and one press is enough. (Task 2)
4. **Scrolling very fast, jumping to the end, or coming back by reload at the middle:** the book shows the state of that place, no leaf half turned or through another. (Tasks 3 and 4)
5. **Large text on a small or sideways phone:** the fixed book never covers the words it belongs to. (Task 4)

---

### Task 1: Who sees what first

**Files:** Create `src/ui/firstScreen.ts`, `tests/unit/first-screen.test.ts`. Modify `src/platform/store.ts`, `src/platform/trips.ts`.

**Consumes:** `readBack()` (`src/ui/comeBack.ts`), `inOwnWindow()` (`src/offline/install.ts`).

**Produces:**
- `hasAutosaves(): Promise<boolean>` in `store.ts`, `hasTrips(): Promise<boolean>` in `trips.ts`; both read keys only, never a book.
- `type First = 'landing' | 'start'`
- `firstScreen(world?: Partial<World>): First | Promise<First>`: plain `'start'` without waiting when rules 1, 2, 4 or 5 hold, so that nothing flashes. `World` has `hash`, `ownWindow`, `back`, `noted`, `hasBook(): Promise<boolean>`, `hasWorker(): Promise<boolean>`, `waitMs` (1000).
- `noteStarted(): void`: localStorage `travel-book-started` = `1`, a failure ignored.

- [ ] **Step 1: Tests that fail.** One for each row:

| Given | Result |
| --- | --- |
| nothing at all | `'landing'` |
| `hash: '#start'` / `ownWindow` / `noted` / `back` set | `'start'`, not a promise |
| a trip; an autosave; a worker, each alone | `'start'`, and it is noted |
| the lookup rejects | `'start'`, not noted |
| the lookup never answers (fake timers) | `'start'` after 1000 ms, not noted |
| localStorage throws | no throw; as if not noted |

- [ ] **Step 2:** `npx vitest run first-screen`. Expected: FAIL, module not found.
- [ ] **Step 3: Write it.** The worker counts only when its scope is the app's own address: other sites may share the origin.
- [ ] **Step 4:** `npx vitest run first-screen trips store && npx tsc -b`. Expected: PASS.
- [ ] **Step 5:** Commit "Know who has used the app before".

### Task 2: The gate, and a landing page of words

**Files:** Create `src/ui/Entry.tsx`, `src/ui/landing/Landing.tsx`, `src/ui/landing/steps.ts`, `src/ui/landing/author.ts`, `src/ui/landing/landing.css`, `tests/unit/entry.test.tsx`, `tests/unit/landing.test.tsx`, `tests/e2e/landing.spec.ts`. Modify `src/main.tsx`, `src/ui/App.tsx` (passes `onAbout` on), `src/ui/StartScreen.tsx` (the link), `playwright.config.ts`, `tests/e2e/offline.spec.ts`.

**Produces:**
- `Entry({ first, load }: { first?: First | Promise<First>; load?: () => Promise<{ App: ComponentType<{ onAbout?(): void }> }> })`, defaults the real ones (`loadPart(import('./App'), 'the app')`).
- `Landing({ onStart, starting, failed }: { onStart(): void; starting: boolean; failed: string | null })`
- `STEPS: readonly { id: 'pick' | 'days' | 'style' | 'friends' | 'print'; title: string; text: string }[]`, words from the spec's table.
- `AUTHOR: { name: string; website: string | null }` = `{ name: 'Atish Ojha', website: null }`

**Rules:**
- The app is fetched when the start screen comes first at once; with the landing page, once that is on screen and the browser is idle.
- **Make your book** calls `noteStarted()` and shows the app. Until it is there the button reads "Opening…" and stays pressed (`aria-busy`). A failure shows `lackingPart()`'s kind of message in an alert: "The app could not be loaded. Check your internet connection, then try again." with **Try again**, which reloads at `#start`, as a script that failed is not asked for twice by the browser.
- With the start screen, `#start` is taken out of the address with `replaceState`. No history entry is ever added.
- Focus goes to the start screen's heading after the press, and to the landing page's heading after **About Travel Book**. That link does not undo the note: a reload brings the start screen.
- `CreditsLink` is used as it is.
- Website link: `target="_blank" rel="noopener noreferrer"`; with `website: null` plain text and no `<a>`.
- Playwright: `use.storageState` notes both test origins as started; `person()` in `offline.spec.ts` notes it with its init script. `landing.spec.ts` starts with an empty state.

- [ ] **Step 1: Unit tests that fail:** all of the words of `STEPS` are there as headings and paragraphs in order; the name with and without a website; a press before the app has arrived needs no second one; a failed load says so and offers **Try again**; a waiting `first` shows neither screen; `offline.start` is not called on the landing page; About and back.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Write it, words only, readable and laid out in all three sizes.
- [ ] **Step 4: Browser tests** in `landing.spec.ts`: a new visitor sees the landing page, presses, sees the start screen, reloads and sees it again; a browser with only a folder's autosave (made before this, the note removed) goes to the start screen, and a `MutationObserver` set before load never saw `[data-testid=landing]`; no request leaves the origin and `sw.js` is not asked for on the landing page.
- [ ] **Step 5:** `npx vitest run entry landing start offline && npx tsc -b`, then `E2E_PORT=4273 npx playwright test landing open-folder device-trips export-reload offline --workers=5`. Expected: all PASS; the older specs without changes in what they check.
- [ ] **Step 6:** Commit "Welcome new visitors with a page of their own".

### Task 3: The book in space

**Files:** Create `src/ui/landing/turning.ts`, `src/ui/landing/Book3D.tsx`, `tests/unit/turning.test.ts`, `tests/unit/book3d.test.tsx`. Modify `landing.css`.

**Produces:**
- `LEAVES = 6`, `LAST = 6`. `at` runs from 0 (closed, front up) over 1 to 5 (open at that step) to 6 (closed, back up).
- `leafTurn(at: number, leaf: number): number`: degrees, 0 unturned to -180 turned. Leaf `n` turns while `at` goes from `n` to `n + 1`, and rests at both ends: the turn takes the middle 70 % of the way, eased.
- `leafLift(at: number, leaf: number): number`: its place in the pile, so that no two leaves share a height at any `at`.
- `bookShift(at: number): number`: -0.5 closed at the front, 0 open, 0.5 closed at the back, in page widths, so that the book stays in the middle.
- `facesNear(at: number): readonly number[]`: the leaves that have to be drawn.
- `Book3D({ at, still, faces, label }: { at: number; still?: boolean; faces: readonly ReactNode[]; label: string })`: 12 faces in reading order (leaf 0 front is the cover, leaf 5 back the back cover), `role="img"` with `label`, everything inside `aria-hidden` and `inert`. It sets custom properties only; a `ref` handle `set(at)` changes them without drawing anew in React.

- [ ] **Step 1: Tests that fail.** `leafTurn(0, n)` is 0 and `leafTurn(6, n)` -180 for all; at every whole `at` each leaf is at exactly 0 or -180; it never goes back as `at` grows (1000 places); never two leaves with one lift at one place; `at` below 0, above 6 or `NaN` gives an end state; the two faces up at `at = k` are 2k-1 and 2k for k from 1 to 5; `facesNear` always has every leaf that is on its way and the pile's tops.
- [ ] **Step 2:** See them fail. **Step 3:** Write it. Thickness by a page edge drawn on each cover; a soft shadow on the table; `backface-visibility` with its `-webkit-` form.
- [ ] **Step 4:** See them pass; look at `at` = 0, 0.5, 1, 2.5, 5, 6 in pictures at 1280 and 390 px, light and dark.
- [ ] **Step 5:** Commit "Make a book that opens in 3D".

### Task 4: Pages to look at, scrolling and leaning

**Files:** Create `src/ui/landing/samplePages.tsx`, `src/ui/landing/useBookScroll.ts`, `tests/unit/book-scroll.test.ts`. Modify `Landing.tsx`, `landing.css`, `tests/unit/landing.test.tsx`, `tests/e2e/landing.spec.ts`.

**Produces:**
- `SAMPLE_FACES: readonly ReactNode[]` (12), showing what the spec's table names. Only the files of `public/illustrations`, `public/papers`, `public/stickers` and `public/fonts`, and only what the app can really make. Names: "Maya", "Tom", "Asha"; trip: "Ten days in the hills".
- `bookAt(centre: number, middles: readonly number[]): number`: pure; the middles of the seven sections (opening, five steps, end) in px, and the middle of what is seen; whole numbers at the middles, straight between them, held at the ends.
- `useBookScroll(book, sections, on: boolean)`: one passive scroll listener, one `requestAnimationFrame` at a time; measures anew with a `ResizeObserver`; also at load, so a reload at the middle is right.
- `useLean(book, on: boolean)`: at most 6 degrees; only `(hover: hover) and (pointer: fine)`; back to rest when the mouse leaves.

**Rules:**
- The book is `position: sticky`; no scroll is prevented, snapped or animated by script.
- `wide`, `medium` and any sideways phone: words and book side by side. `small`: book above, at most `50svh`, on the page's own ground so that words pass under it unseen. Where that leaves the words less than 240 px of height, the book is not sticky but stands above its step.
- `prefers-reduced-motion: reduce`, also when changed while open: no `useBookScroll`, no `useLean`; every section has its own still `Book3D`.

- [ ] **Step 1: Tests that fail:** `bookAt` at, between, before and after the middles, with sections of unequal height, and with one section only; the hooks off for less motion; 12 faces; every picture's address goes through `publicUrl`.
- [ ] **Step 2:** See them fail. **Step 3:** Write it.
- [ ] **Step 4: Browser tests:** scrolled to each step, exactly that spread is up (`data-at` on the book); `End` at once gives 6, `Home` gives 0; a reload at step 3 gives 3; less motion: no element's transform changes while scrolling, and all words are there; with keys only, from the top to the website link; `small()` is empty and `sticksOut()` is 0 at 320, 390, 768, 844×390, 1024, 1280 and 1440, also with the text at 200 %, where in addition no heading of a step is covered by the book when it is scrolled to.
- [ ] **Step 5: Measure:** a script in `.local/landing/` scrolls the whole page at 390×844 with `Emulation.setCPUThrottlingRate` 4, three times, on the real build. Expected: at least 90 % of frames under 33 ms. And the packed size of all that loads before the press. Expected: under 150 KB. If either fails, make the pages simpler, not the limit larger.
- [ ] **Step 6:** Commit "Turn the pages as the visitor scrolls".

### Task 5: Link preview, README and the whole way

**Files:** Create `public/preview.png` (1200×630, under 100 KB), `scripts/make-preview.ts`. Modify `index.html`, `package.json` (script `make-preview`), `README.md`, `tests/e2e/landing.spec.ts`, `tests/e2e/full.spec.ts`.

- `index.html`: `description`, `og:title`, `og:description`, `og:type`, `og:image` with its full address, `twitter:card`. The full address comes from the build: `SITE_URL` in the environment, by default `https://atishojha-404.github.io/travel-book/`. The title stays.
- `make-preview` takes its picture from the built landing page with Playwright's Chromium.
- README: the landing page in "What it does", `#start`, where the author's website is set, `npm run make-preview`.
- [ ] **Step 1:** Tests that fail: the tags in the built page, the picture's size and that it is there; in `full.spec.ts` the whole journey begins on the landing page, also under `/travel-book/`.
- [ ] **Step 2:** Write it; see them pass.
- [ ] **Step 3: An update from today's version** in `offline.spec.ts`: a browser with the worker of a build from `main` gets the start screen after the update, not the landing page, and still opens without internet; a new visitor who pressed gets "Ready to use without internet", and opens it offline.
- [ ] **Step 4:** Everything: `npx tsc -b`, `npx vitest run`, `E2E_PORT=4273 npx playwright test --workers=5`. Laptop pictures of Pick, Crew, Edit and Export as before.
- [ ] **Step 5:** Commit "Show the book where its link is shared".
- [ ] **Step 6:** A fresh review of the whole branch, fixes, then pictures and a short film of the scrolling for the owner. **Ask before merging or publishing.** After that the owner tries an iPhone, an Android phone and Safari.
