# Reuse a Book's Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save a book's look (style, cover, page size, papers, frame, filter, print settings) and start or restyle
another book from it, including from another book's `travelbook.json`.

**Architecture:** Pure look logic in a new `src/core/bookLook.ts` (`lookOf`, `applyLook`, `applyPageLook`), a
`pageLook` on the book that `autoLayout` re-applies on every build, a saved-looks store in `src/platform/looks.ts`
(idb-keyval, like `versions.ts`), and UI in the Book style panel and the Pick screen.

**Tech Stack:** Vite 6, React 19, TypeScript, Vitest (happy-dom), Playwright, idb-keyval.

**Spec:** `docs/superpowers/specs/2026-12-21-reuse-look-design.md` (read "Calls after the builder check" too)

## Global Constraints

- Offline, no new dependencies, self-only CSP unchanged.
- Saved looks: store `travel-book-looks` / `looks`; at most 20; names 1–60 chars trimmed; default name = book title, else `My look`.
- Copy, exactly: `You can keep 20 looks. Delete one to save this one.` · `Couldn't save the look: <reason>` ·
  `Save this look` · `Saved "<name>".` · `Use a saved look` · `From another book's file…` · `Manage looks…` ·
  `Used "<name>".` · `Used "<name>". The page size stays at <preset label>; change it under Page size.` ·
  `Delete the look "<name>"? Books that used it keep their look.` · `Start from a look:` · `Use it` ·
  `Use the look of another book…` · `Using "<name>".` · `This isn't a Travel Book file.` ·
  version reason text `Before using a saved look`.
- A look never carries title, author, crew, dedication, photos, captions, writing, stickers, pieces or page layouts; papers never carry `bgPhotoId`.
- Frames/filters from a look skip crew faces, `cover-hero` and `back-photo` photos and panorama halves.
- Commits: short imperative subject, body says why. No `Co-Authored-By` or any co-author line, ever. Never commit `.claude/` or `.superpowers/`.

## Review Focus

1. A look chosen on the Pick screen before the first build: after Build book the cover design, illustration and cloth colour must be the look's, not kraft.
2. Rebuild layout on a book with a `pageLook`: papers, frame and filter come back as the look's, and hero/photo-backed pages keep their photo paper.
3. Applying a look to a built book whose page size differs: page size, margins and pages' layout stay; the message names the kept size.
4. Another book's file that is damaged, too new, or not JSON: `This isn't a Travel Book file.`, nothing changes.
5. The 21st save is refused with the exact message and the store keeps 20.

---

### Task 1: The look — read it from a book and apply it

**Files:**
- Modify: `src/core/model.ts` (Book.cover gains `clothColor?: string`; Book gains `pageLook?: PageLook`)
- Modify: `src/core/serialize.ts` (read `cover.clothColor` (`#rrggbb` only) and `pageLook`: drop unknown paper kinds, frames, filters)
- Modify: `src/core/look.ts` (`setCoverDesign` records `clothColor` on `book.cover`)
- Create: `src/core/bookLook.ts`
- Test: `tests/unit/book-look.test.ts`

**Interfaces:**
- Produces (in `bookLook.ts`):
  - `type LookKind = 'content' | 'notes' | 'crew' | 'dedication'` (exported from `model.ts`, with `PageLook`)
  - `interface PageLook { papers?: Partial<Record<LookKind, PaperPatch>>; frame?: FrameId; filter?: FilterId | null }` (exported from `model.ts`)
  - `interface Look { theme: StyleId; cover: { design: CoverDesign; illustration?: IllustrationId; clothColor?: string }; trim: Book['trim']; bleed: Mm; safe: Mm; gutterSafe: Mm; papers: Partial<Record<LookKind, PaperPatch>>; frame?: FrameId; filter?: FilterId | null; printShop?: PrintShop; copyNameOnCover?: boolean }`
  - `lookOf(book: Book): Look`
  - `applyLook(look: Look, opts: { pageSize: boolean }): Op`
  - `applyPageLook(book: Book): Book` — applies `book.pageLook` to the pages now (papers to pages of each kind without `bgPhotoId`; frame and filter to counted photos); no `pageLook` → same book.
  - `lookPhotos(book: Book)` — the counted photo elements (exclude `role` crew-face / cover-hero / back-photo and `panorama`), used by both `lookOf` and `applyPageLook`.

Rules (spec "What a look is", "Applying a look", builder calls 1–4, 7): `lookOf` takes the most common paper per kind
(background + paperColor + bgFade; ties → first page), skipping `bgPhotoId` pages and leaving out a kind equal to
`stylePaper(theme, kind)`; most common frame (ties → `FRAMES` order) and filter (counting none; ties → none) over
`lookPhotos`; no counted photos → no frame/filter. `applyLook`: `applyStyle(theme)`, then sets `book.cover`
itself and runs `setCoverDesign` when a cover page exists (photo design with no cover photo → kraft), page size and
margins only when `pageSize`, `printShop`/`copyNameOnCover` set or removed, `pageLook = { papers, frame, filter }`,
then `applyPageLook`. One Op, so one undo step.

- [ ] **Step 1: Write the failing tests**

```ts
test('lookOf reads style, cover with cloth colour, size, margins, print shop and name-on-cover', ...)
test('lookOf takes the most common content paper and skips photo-backed pages', ...)
test('lookOf leaves out a kind whose paper is the style default', ...)
test('lookOf frame: most used among day photos, ignoring crew faces, cover hero, back photo and panoramas; tie by FRAMES order', ...)
test('lookOf filter counts no filter; tie goes to no filter', ...)
test('lookOf of a book with no counted photos has no frame or filter', ...)
test('applyLook on a pageless book stores theme, cover (with clothColor), size and pageLook', ...)    // Review Focus 1
test('applyLook with pageSize false keeps trim, margins and every page box', ...)                   // Review Focus 3
test('applyLook on a built book sets frames and filters on day photos only and papers on non-photo pages', ...)
test('applyLook photo cover with no cover photo becomes kraft', ...)
test('applyLook is one Op and never touches title, crew, captions or texts other than restyling', ...)
test('setCoverDesign records clothColor on book.cover', ...)
test('a book with pageLook and cover.clothColor round-trips; bad kinds/frames/filters/colours are dropped', ...)
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/book-look.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the above.
- [ ] **Step 4: Run** `npx vitest run tests/unit/book-look.test.ts tests/unit/styles.test.ts` and `npx tsc -b` — Expected: PASS.
- [ ] **Step 5: Commit** — subject `Read a book's look and apply it to another`.

### Task 2: Keep the look through builds and edits

**Files:**
- Modify: `src/core/layout/autoLayout.ts` (cloth colour from `book.cover.clothColor` first; end with `applyPageLook`)
- Modify: `src/core/look.ts` (`applyStyle` clears `pageLook.papers`, keeps frame/filter)
- Modify: `src/core/bookLook.ts` (combined ops below)
- Modify: `src/ui/Editor/Inspector.tsx:93-94`, `src/ui/Editor/PagePaper.tsx:205` (use the combined ops)
- Test: `tests/unit/book-look-build.test.ts`

**Interfaces:**
- Consumes: Task 1's `applyPageLook`, `PageLook`.
- Produces: `framesForAll(frame: FrameId): Op`, `filtersForAll(filter: FilterId | null): Op`, `paperForAll(kind: PageKind, patch: PaperPatch): Op` — each runs the existing op (`setAllPhotoFrames`, `setAllPhotoFilters`, `setPaperForKind`) and records the choice in `pageLook` in the same Op (`filter: null` for none; paper only for a `LookKind` and never with a `bgPhotoId` — a photo paper records nothing).

- [ ] **Step 1: Write the failing tests**

```ts
test('build with a pageLook gives its papers, frame and filter; hero pages keep photo paper', ...)     // Review Focus 2
test('rebuild after edits brings back the pageLook papers and frame', ...)
test('build takes the cloth colour from book.cover.clothColor; an older book without it still uses the old cover page', ...)
test('a book without pageLook builds exactly as before', ...)
test('applyStyle clears pageLook.papers but keeps frame and filter', ...)
test('framesForAll / filtersForAll / paperForAll record in pageLook in one Op; photo paper records nothing', ...)
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/book-look-build.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**, then switch the Inspector and PagePaper buttons to the combined ops.
- [ ] **Step 4: Run** `npx tsc -b` and the full `npx vitest run --maxWorkers=2` — Expected: PASS (existing autoLayout, inspector and paper tests unchanged).
- [ ] **Step 5: Commit** — subject `Keep a book's chosen look through rebuilds`.

### Task 3: Saved looks store and the before-look version

**Files:**
- Create: `src/platform/looks.ts`
- Modify: `src/platform/versions.ts` (`VersionReason` adds `'before-look'`, text `Before using a saved look`)
- Test: `tests/unit/looks-store.test.ts`

**Interfaces:**
- Consumes: `Look`, `lookOf` (Task 1); `readProjectText` from `src/platform/project.ts`.
- Produces:
  - `interface SavedLook { id: string; name: string; savedAt: number; look: Look }`
  - `LOOKS_MAX = 20`, `LOOK_NAME_MAX = 60`, `LOOKS_FULL = 'You can keep 20 looks. Delete one to save this one.'`
  - `defaultLookName(book: Book): string` (title trimmed, else `My look`, cut to 60)
  - `listLooks(): Promise<SavedLook[]>` (newest first) · `saveLook(name: string, look: Look): Promise<SavedLook>` (throws `Error(LOOKS_FULL)` at 20; trims name; empty → throws) · `renameLook(id, name)` · `deleteLook(id)`
  - `lookFromFile(text: string): { ok: true; name: string; look: Look } | { ok: false; message: "This isn't a Travel Book file." }` (any parse failure, `bad` or thrown, gives the message)

Tests mock `idb-keyval` the way `tests/unit/versions-store.test.ts` does (there is no fake IndexedDB).

- [ ] **Step 1: Write the failing tests**

```ts
test('saveLook stores a trimmed name and listLooks returns newest first', ...)
test('the 21st save throws LOOKS_FULL and the store keeps 20', ...)                 // Review Focus 5
test('rename and delete', ...)
test('defaultLookName uses the title, else My look, cut to 60', ...)
test("lookFromFile on a real project gives its title and lookOf; on junk, damaged or too-new text gives This isn't a Travel Book file.", ...)  // Review Focus 4
test('before-look has the text Before using a saved look', ...)
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/looks-store.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/unit/looks-store.test.ts tests/unit/versions.test.ts` and `npx tsc -b` — Expected: PASS.
- [ ] **Step 5: Commit** — subject `Keep saved looks in the browser`.

### Task 4: Looks in the Book style panel and the Pick screen

**Files:**
- Modify: `src/ui/Editor/BookStylePanel.tsx` (Looks section)
- Create: `src/ui/LooksDialog.tsx` (Manage looks: rename, delete with ConfirmDialog), `src/ui/LookFilePicker.ts` (hidden `<input type=file accept=".json,application/json">` helper returning the file text)
- Modify: `src/ui/PickScreen.tsx` (Start from a look line, only when `!hasPages`)
- Test: `tests/unit/looks-ui.test.tsx`, `tests/e2e/looks.spec.ts`

**Interfaces:**
- Consumes: `lookOf`, `applyLook` (Task 1); store functions, `lookFromFile`, `defaultLookName` (Task 3); `keepVersion('before-look')` from `useBook`.

Behaviour (spec "Where it shows"):
- Panel: `Save this look` asks for the name (input prefilled with `defaultLookName`) → `saveLook(name, lookOf(book))` → `Saved "<name>".`; errors show `Couldn't save the look: <message>` (LOOKS_FULL shown as is).
  `Use a saved look` (MenuButton): saved looks newest first, then `From another book's file…`. Choosing:
  `keepVersion('before-look')`, `apply(applyLook(look, { pageSize: false }))`, message `Used "<name>".` or the
  page-size variant when `look.trim` differs (preset label as the Page size setting names it). `Manage looks…` opens LooksDialog.
- Pick screen (no pages): `Start from a look:` select of saved looks + `From another book's file…`, `Use it`;
  applying uses `{ pageSize: true }` and shows `Using "<name>".`. If the store fails or has no looks, only the
  button `Use the look of another book…`. No version is kept here (the book has no pages yet).
- A file that fails: show `This isn't a Travel Book file.`, change nothing.

- [ ] **Step 1: Write the failing tests**

```tsx
test('Save this look saves lookOf with the default name and shows Saved', ...)
test('saving the 21st shows the LOOKS_FULL message', ...)
test('Use a saved look keeps a before-look version, keeps the page size and shows the page-size message', ...)  // Review Focus 3
test('Manage looks renames and deletes after confirming', ...)
test('Pick screen lists saved looks before the first build and Use it applies page size too', ...)            // Review Focus 1
test('Pick screen hides the line once the book has pages', ...)
test("a junk file shows This isn't a Travel Book file. and changes nothing", ...)
```

```ts
// tests/e2e/looks.spec.ts
test('a look carries to the next trip', async ({ page }) => {
  // open trip A (as tests/e2e/versions.spec.ts does), build, open Book style, choose Scrapbook and Cloth, Save this look;
  // Change folder to trip B, on Pick choose the look, Use it, Build book;
  // expect the Scrapbook style and the cloth cover in trip B's book.
})
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/looks-ui.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx tsc -b`, `npx vitest run --maxWorkers=2`, then `npx playwright test` alone in the foreground — Expected: all pass (the `ECONNREFUSED 127.0.0.1:3000` line is harmless).
- [ ] **Step 5: Commit** — subject `Offer saved looks when starting or restyling a book`.
