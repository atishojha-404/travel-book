# Print-Ready Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Before export, list what may surprise the owner in print (blurry, cut, folded, tiny, dark, empty,
missing), each with "Show me".

**Architecture:**
- A pure `printCheck(book, items, opts)` in `src/core/printCheck.ts` does the geometry, resolution, text and
  empty-page checks, plus personal-copy covers.
- An async step in `src/ui/printCheckAsync.ts` adds the dark-photo and missing-file checks through the asset source,
  with the pixel decoding injected so it can be tested.
- The Export screen shows the merged list. "Show me" switches the workspace to Edit at the page's spread, with the
  element selected.

**Tech Stack:** Vite 6, React 19, TypeScript, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-print-check-design.md` (the authority; read its "Calls made after the
builder check").

## Global Constraints

- Type check with `npx tsc -b` (plain `npx tsc --noEmit` checks no files in this repo).
- Nothing new is saved. The format stays `version: 1`, with no network and no new dependencies.
- Export is never disabled or delayed by the check, and there are no pop-ups.
- Thresholds:
  - blurry: under 150 dpi is a warning, 150 to under 200 dpi a note;
  - tiny text: under 6 pt is a warning, 6 to under 8 pt a note;
  - dark: mean luma under 0.22 is a warning, 0.22 to under 0.30 a note;
  - edge tolerance: 1 mm.
- Exact copy:
  - heading "Check before printing";
  - status "Checking…", "Checking… (`n` of `m`)", "All clear: nothing should surprise you in print",
    "`N` things to look at" or "1 thing to look at";
  - severity "Fix before printing" or "Worth a look";
  - buttons "Show me" and "Check again".
- Messages, exactly:
  - "`<file>` will print blurry (`N` dpi)" and "`<file>` may look soft (`N` dpi)";
  - "`<what>` runs into the edge and may be trimmed";
  - "`<what>` runs into the centre fold";
  - "Part of a photo sits in the centre fold; faces or text there will disappear";
  - "Text is too small to read in print (`N` pt)" and "Text is very small (`N` pt)";
  - "`<file>` may print very dark" and "`<file>` may print darker than on screen";
  - "This page is empty";
  - "`<file>` is missing and will print as a grey box";
  - "A sticker image is missing and will be left out".
- `<file>` is the photo's file name (the last part of `relPath`, falling back to the id).
- `<what>` is either:
  - the element's text clipped to 30 characters, in curly quotes, with "…" when cut; or
  - "A photo", "A sticker", "A stamp" or "A `<piece kind>`".
- Labels:
  - "Page `n`", where `n` is the index + 1;
  - "Cover" for index 0 when its kind is `cover`;
  - "Back cover" for the last page when its kind is `back`;
  - "`<name>`'s cover" for personal copies.
- Commits: a short imperative subject plus a body explaining why. No `Co-Authored-By` trailer.

## Review Focus

1. A rotated polaroid whose straight box is inside the safe box but whose rotated bounds poke out must be flagged
   (rotated bounds are used). It is pinned in Task 1.
2. A photo with EXIF orientation 6 must use swapped width and height for dpi. Pinned in Task 1.
3. A friend with no cover photo of their own adds no duplicate rows, while a friend whose name text runs into the
   edge on a tiny trim does add one. Pinned in Task 1.
4. Editing the book while the async step runs must not show stale results from the earlier run, which is
   cancelled. Pinned in Task 2.
5. "Show me" for an issue on the back cover must land on the last spread, with that element selected. Pinned in
   Task 3.

---

### Task 1: The pure check

**Files:**
- Create: `src/core/printCheck.ts`
- Test: `tests/unit/print-check.test.ts`

**Interfaces:**
- Produces:
  - `export type Severity = 'warn' | 'note'`;
  - `export type CheckId = 'blurry' | 'edge' | 'fold' | 'tiny' | 'dark' | 'empty' | 'missing'`;
  - `export interface PrintIssue { check: CheckId; severity: Severity; pageId: string | null; elId: string | null; label: string; message: string; key: string }`,
    where `key` is `${check}:${pageId ?? copyLabel}:${elId ?? ''}`;
  - `export function printCheck(book: Book, items: MediaItem[], opts: { copies: boolean }): PrintIssue[]`, covering
    checks blurry, edge, fold, tiny and empty, plus copy covers;
  - `export function pageLabel(book: Book, index: number): string`;
  - `export function fileName(book: Book, photoId: string): string`;
  - `export interface PhotoUse { pageId: string; elId: string | null; photoId: string; label: string }`;
  - `export function photoUses(book: Book, opts: { copies: boolean }): PhotoUse[]`, listing every photo element
    and background photo (copy covers included, with `pageId` set to the cover's id and `label` set to the copy's
    label). Task 2 uses it.
  - Copy-cover issues have `pageId: null` (no "Show me").
- Uses:
  - `rotatedBounds` (`src/core/layout/diary.ts:25`);
  - `safeBox` (`src/core/units.ts:37`), replaced by `book.safe` on all sides for the cover and back;
  - `pageSide` (`src/core/layout/spreads.ts:7`);
  - `pictureWindowBox` (`src/core/style.ts:92`);
  - `captionLook` (`src/core/styles.ts:122`);
  - `PT_TO_MM` (`src/core/style.ts:28`);
  - `coverForCopy` (`src/core/pdf/plan.ts:73`).
  - `pdf/plan.ts` must not import `printCheck`, so the import graph stays acyclic.

- [ ] **Step 1: Write failing tests** (8in book, `safe` 5, `gutterSafe` 15, unless a test says otherwise). Each
  expects an exact message, severity and label:
  - **Blurry:**
    - photo pixel sizes chosen, with the dpi computed in the test, so a frameless photo lands at 120 dpi
      (warning, "… will print blurry (120 dpi)"), 175 dpi (note, "… may look soft (175 dpi)") and 300 dpi (no
      issue);
    - a crop of 0.5 halves the dpi;
    - a polaroid uses its picture window, not its box;
    - orientation 6 swaps width and height;
    - a background photo uses the page trim;
    - a photo with no `MediaItem` gives no blurry issue.
  - **Edge:**
    - text 2 mm past the top safe line is a warning with `<what>` = the quoted clipped text;
    - 0.5 mm past gives nothing;
    - tape and doodles past the edge give nothing;
    - a photo past it is a warning ("A photo runs into the edge and may be trimmed");
    - a rotated polaroid poking out only by rotation is flagged.
  - **Fold:**
    - on a right page (index 1), text crossing the left inner line by 2 mm is a warning "… runs into the centre
      fold";
    - a photo there gives the photo message;
    - a sticker gives a note;
    - the cover (index 0) never gives a fold issue, and its gutter side uses `book.safe`.
  - **Background photos:** never give edge or fold issues.
  - **Tiny:**
    - 5 pt text is a warning, 7 pt a note, 8 pt nothing;
    - a polaroid caption follows the `captionLook` size;
    - piece fields are not checked.
  - **Empty:**
    - an empty `content` page is a note "This page is empty";
    - an empty `notes` page gives nothing;
    - a content page with a background photo gives nothing.
  - **Labels:** "Cover", "Page 3", "Back cover".
  - **Order:** page order, then element order, then check order.
  - **Copies:**
    - with `copies: true` and a member with their own low-res cover photo, there is a "Maya's cover" blurry
      warning with `pageId: null`;
    - a member without their own photo, whose name fits, adds nothing;
    - on a 60 mm trim, a member's name crossing the edge adds an edge issue;
    - `copies: false` adds no copy rows.
  - **`photoUses`:** lists element photos, backgrounds and copy covers.
- [ ] **Step 2: Run** `npx vitest run tests/unit/print-check.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Dpi is rounded to an integer; pt is rounded to 1 decimal place, with ".0" dropped.
- [ ] **Step 4: Run** `npx tsc -b && npx vitest run`. Expect all PASS.
- [ ] **Step 5: Commit** ("Check a book for print problems").

### Task 2: Dark and missing (async)

**Files:**
- Create: `src/ui/printCheckAsync.ts`
- Test: `tests/unit/print-check-async.test.ts`

**Interfaces:**
- Consumes (Task 1): `PrintIssue`, `photoUses`, `fileName`, `pageLabel`.
- Produces:
  - `export function meanLuma(rgba: Uint8ClampedArray): number`, which gives Rec. 709 luma (0.2126 R + 0.7152 G +
    0.0722 B, each value / 255) averaged over the pixels and ignoring alpha;
  - `export type DecodePixels = (url: string) => Promise<Uint8ClampedArray | null>`;
  - `export const canvasDecode: DecodePixels`, which draws the image into one reused canvas of at most 64 px on
    the long side;
  - `export async function asyncChecks(book: Book, assets: AssetSource, opts: { copies: boolean; decode?: DecodePixels; signal?: AbortSignal; onProgress?(done: number, total: number): void }): Promise<PrintIssue[]>`.
- Behaviour of `asyncChecks`:
  - Unique photo ids are loaded one at a time with `assets.photoUrl`, in `photoUses` order.
  - `null` gives a `missing` warning for every use of that id.
  - Otherwise the pixels are decoded and the luma is checked against 0.22 and 0.30, giving one issue per use.
  - A decode that returns `null` gives no dark issue and is not counted as missing.
  - User stickers (`stickerId` starting with `user:`) go through `assets.userStickerUrl` (id plus `relPath` from
    `book.userStickers`, or whatever the editor passes: check `src/ui/assets.ts:109`). `null` gives the sticker
    missing warning.
  - If `signal` aborts, the function stops and rejects with an `AbortError`.
  - Issues come back in page order, then element order.

- [ ] **Step 1: Write failing tests:**
  - `meanLuma` of all white is 1 and of all black is 0, and pure red gives 0.2126;
  - with a fake asset source and decode:
    - a photo at luma 0.15 gives a warning "x.jpg may print very dark";
    - a photo at 0.25 gives a note;
    - a photo at 0.5 gives nothing;
    - a photo whose url is `null` gives a missing warning and no dark issue;
    - the same id used on two pages gives two issues, with `photoUrl` called once;
    - a user sticker url of `null` gives the sticker warning;
    - Twemoji stickers are never looked up;
    - `onProgress` reports (1,3), (2,3), (3,3);
    - aborting after the first photo rejects and makes no further `photoUrl` calls.
- [ ] **Step 2: Run** `npx vitest run tests/unit/print-check-async.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx tsc -b && npx vitest run`. Expect all PASS.
- [ ] **Step 5: Commit** ("Spot dark and missing photos before printing").

### Task 3: Show it on Export, with "Show me"

**Files:**
- Create: `src/ui/PrintCheck.tsx`
- Modify: `src/ui/ExportScreen.tsx` (renders `<PrintCheck copies={perPerson && hasCrew} onShow={…} />` above the
  options and gains an `onShow` prop)
- Modify: `src/ui/Workspace.tsx` (passes `onShow` to `ExportScreen`, which sets the spread and tab, and passes the
  selection to `Editor`)
- Modify: `src/ui/Editor/Editor.tsx` (optional prop `initialSelection?: { pageId: string; elId: string } | null`,
  applied on mount)
- Modify: `src/ui/theme.css` (rows, the two severity colours, dark mode)
- Test: `tests/unit/print-check-ui.test.tsx`, `tests/e2e/print-check.spec.ts`

**Interfaces:**
- Consumes: `printCheck` (Task 1) and `asyncChecks` / `canvasDecode` (Task 2).
- `onShow(issue: PrintIssue): void`. The workspace finds the page's index, then calls
  `setSpread(i <= 0 ? 0 : Math.floor((i + 1) / 2))` (the same rule as `spreadOf` in `Editor.tsx:52`; export it
  from Editor or move it to `spreads.ts` and use it in both places). It then sets the tab to `'edit'` and passes
  the selection.
- `PrintCheck` behaviour:
  - It runs `printCheck` synchronously, then `asyncChecks` in an effect.
  - It is debounced at 300 ms after book changes, and a new run aborts the previous one.
  - It merges both lists in page order and renders the status line and rows.
  - Rows are a `<ul>`. Each row is: severity text, label, message and, when `pageId` is set, the "Show me" button.
  - The "Check again" button re-runs both steps.

- [ ] **Step 1: Write failing unit tests** with a fake asset source and decode:
  - "All clear: nothing should surprise you in print" for a clean book;
  - "2 things to look at" with a blurry photo and an empty page;
  - each row's text shows severity, label and message;
  - "Show me" calls `onShow` with the issue;
  - a copy row has no "Show me";
  - "Checking… (1 of 2)" shows during the async run;
  - changing the book mid-run shows only the new run's results;
  - "Check again" re-runs.
- [ ] **Step 2: Run** `npx vitest run tests/unit/print-check-ui.test.tsx`. Expect FAIL.
- [ ] **Step 3: Implement** the component, the props through Export, Workspace and Editor, and the CSS.
- [ ] **Step 4: Write the e2e test** `tests/e2e/print-check.spec.ts`:
  - open the `trip` fixture and build;
  - in Edit, add an empty page (Add page) and add a text, then drag it past the top edge (or set its box through
    the Inspector fields if dragging is unreliable);
  - go to Export and see "Check before printing" with rows "This page is empty" and "… runs into the edge and
    may be trimmed";
  - click that row's "Show me" and land on Edit, with the text selected (the Inspector shows text fields);
  - export still works;
  - no page errors.
- [ ] **Step 5: Run** `npx tsc -b && npx vitest run && npx playwright test`. Expect all PASS.
- [ ] **Step 6: Screenshot** the Export screen with issues, light and dark, at 1600 × 900, to
  `/tmp/claude-1000/s/012285209984/scratchpad/print-check.png` and `print-check-dark.png`, using a throwaway spec
  under `tests/e2e/_tmp/`. Delete it and `test-results/` afterwards.
- [ ] **Step 7: Commit** ("Show the print check on Export").
