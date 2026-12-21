# Earlier Versions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep earlier versions of a book (in the browser, and previous saved copies in the trip folder) and let the owner restore any of them as one undoable step.

**Architecture:** A new IndexedDB store of versions (`src/platform/versions.ts`) whose rules (limits, de-duplication, quota fallback) are pure functions over a version list, with a thin idb-keyval wrapper. The folder layer gets a narrow `versions/` write rule and `saveProject` keeps the previous `travelbook.json` there. `BookProvider` gains `keepVersion(reason, label?)` and the 10-minute automatic version; the callers of big changes call `keepVersion` first. A Versions dialog beside Save lists, restores (with relink), deletes and saves named versions.

**Tech Stack:** React 19, TypeScript, idb-keyval, Vitest (happy-dom; no fake IndexedDB, so storage rules are tested as pure functions and the UI with injected deps), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-earlier-versions-design.md` (binding, including "Calls after the builder check").

## Global Constraints

- Limits: at most **30** unnamed versions per folder name (oldest dropped first); at most **20** named per folder name; the 21st named is refused with `You have 20 named versions; delete one to save another.`
- Folder: only the newest **10** `versions/travelbook YYYY-MM-DD HHmmss.json` files are kept; other files in `versions/` are never touched.
- Automatic version every **10 minutes** of editing (at a successful autosave, if the book differs from the newest version and ≥ 10 min since it, or none yet). Opening alone writes nothing.
- `before-style` (style buttons and cover design): at most one per **2 minutes**. Every other reason always writes (subject to de-duplication).
- De-duplication (`JSON.stringify` of the books equal to the newest version of the folder) applies to `auto` and `before-*`; `named` is always stored.
- Name: optional, up to **60** characters, trimmed; empty means no name.
- A failed version write never blocks the change it precedes, Save, or Start fresh.
- Write rule: `assertAppWritePath` additionally allows exactly `versions/travelbook YYYY-MM-DD HHmmss.json`; its comment and error text name `versions/`. Scan `APP_OUTPUT` adds `versions/.*`.
- Exact copy:
  - Button: `Versions`; dialog title `Earlier versions`; section heading for folder copies `Saved in the trip folder`.
  - Reasons: `Every 10 minutes`, `Before rebuilding the layout`, `Before changing the page size`, `Before changing the style`, `Before bringing in friends' notes`, `Before starting fresh`, `Before restoring a version`; a named version shows its name.
  - Row: time as `21 Dec, 09:41` (day, short month, 24-hour time, local), then `48 pages` (`1 page` when one).
  - Buttons: `Restore`, `Delete`, `Save a version now`, `Delete all versions`; name field label `Name (optional)`.
  - Restore confirm: title `Restore this version?`, message `Restore the version from 21 Dec, 09:41? Your current book is kept as a version first.`, confirm `Restore`.
  - Delete-all confirm: title `Delete all versions?`, message `Delete all versions of this book? This can't be undone.`, confirm `Delete all`.
  - Folder file that does not parse: `Can't be read` (no Restore).
  - Empty list: `No earlier versions yet. One is kept before big changes and every 10 minutes while you edit.`
  - Save status when the previous copy could not be kept: `Saved, but the previous copy could not be kept: <reason>`.
- Never add a Co-Authored-By line to commits; never push.

## Review Focus

1. A trip folder name containing `|` (folder keys are `<name>|<count>|<bytes>`): versions must still group by the full name — `folderNameOf` takes everything before the last two `|`. Test in Task 1.
2. Restoring a version from before photos were renamed or removed: restore relinks, missing photos show the relink notice, never a crash. Test in Task 4.
3. Two quick big changes (Rebuild then immediately change page size) while the first version write is still pending: both versions stored, in order, neither lost. Test in Task 3 (keepVersion awaits a per-provider queue).
4. Read-only folder (download save): no `versions/` copying, no error, Versions dialog shows browser versions only. Test in Task 2 and Task 4.
5. A previous `travelbook.json` that is damaged (does not parse): it is still copied to `versions/`; listed as `Can't be read`. Tests in Task 2 and Task 4.

---

### Task 1: The version store

**Files:**
- Create: `src/platform/versions.ts`
- Test: `tests/unit/versions.test.ts`

**Interfaces:**
- Produces:
  - `type VersionReason = 'auto' | 'before-build' | 'before-page-size' | 'before-style' | 'before-notes' | 'before-fresh' | 'before-restore' | 'named'`
  - `interface Version { id: string; folderName: string; folderKey: string; savedAt: string; reason: VersionReason; label?: string; pages: number; book: Book }`
  - `interface NewVersion { folderKey: string; reason: VersionReason; label?: string; book: Book }`
  - `const VERSION_LIMITS = { unnamed: 30, named: 20, nameMax: 60 }`
  - `const NAMED_FULL = "You have 20 named versions; delete one to save another."`
  - `folderNameOf(folderKey: string): string`
  - `planAdd(existing: Version[], v: NewVersion, now: Date, newId: string): { add: Version | null; drop: string[]; refused?: string }` — `existing` is every stored version (any folder); de-dup and limits apply within `folderNameOf(v.folderKey)`.
  - `versionsFor(all: Version[], folderName: string, belongs: (b: Book) => boolean): Version[]` — newest first: same folder name and `belongs(book)`.
  - `reasonText(v: Pick<Version, 'reason' | 'label'>): string`, `versionTime(iso: string): string`, `pagesText(n: number): string`
  - `addVersion(v: NewVersion): Promise<{ stored: boolean; refused?: string }>` (reads all, applies `planAdd`, writes/deletes; on `QuotaExceededError` drops the oldest unnamed of that folder and retries once, else resolves `{ stored: false }`)
  - `listVersions(folderName: string, belongs: (b: Book) => boolean): Promise<Version[]>`
  - `deleteVersion(id: string): Promise<void>`, `deleteAllVersions(folderName: string, belongs: (b: Book) => boolean): Promise<void>`
  - Store: `createStore('travel-book-versions', 'versions')`, key = `id`.

- [ ] **Step 1: Write the failing tests** (`tests/unit/versions.test.ts`), pure functions only:
  - `folderNameOf('Ladakh|12|3400')` → `'Ladakh'`; `folderNameOf('A|B|3|9')` → `'A|B'`.
  - `planAdd` stores a new version with `pages = book.pages.length`, `folderName`, `savedAt = now.toISOString()`, `id = newId`; label trimmed and cut to 60; empty label → no `label`.
  - De-dup: an `auto` or `before-build` identical (`JSON.stringify(book)`) to the newest of the same folder → `add: null`; an identical `named` → stored; identical to an older (not newest) → stored; identical but other folder name → stored.
  - 31st unnamed of a folder → `drop` holds the oldest unnamed id of that folder only (named and other folders untouched).
  - 21st named → `add: null`, `refused: NAMED_FULL`, `drop: []`.
  - `versionsFor` keeps same name + `belongs`, newest first; drops other names, including `'Ladakh 2'` for `'Ladakh'`.
  - `reasonText` gives each exact reason text from Global Constraints; a named version gives its label.
  - `versionTime('2026-12-21T09:41:00')` (local) → `'21 Dec, 09:41'`; `pagesText(1)` → `'1 page'`, `pagesText(48)` → `'48 pages'`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/versions.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `src/platform/versions.ts` (pure parts plus the idb-keyval wrapper as in `store.ts`). `versionTime` uses `Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })` parts assembled as `<day> <month>, <hh>:<mm>`. Ids: `crypto.randomUUID()` in `addVersion`.
- [ ] **Step 4: Run** the test file — PASS; `npx tsc -b` clean.
- [ ] **Step 5: Commit** — "Keep earlier versions of a book in the browser".

### Task 2: Previous saved copies in the trip folder

**Files:**
- Modify: `src/platform/folder.ts` (write rule; `TripFolder` gains two methods; both implementations), `src/platform/scan.ts` (`APP_OUTPUT`), `src/platform/project.ts` (`saveProject`, `SaveOutcome`), `src/ui/useBook.ts` (`PersistResult` object form gains `versionWarning?: string`; provider keeps it as `projectWarning: string | null` on `BookApi`, cleared on the next save), `src/ui/SaveControls.tsx` (label), every test/fake `TripFolder` that `tsc` flags.
- Test: `tests/unit/folder.test.ts`, `tests/unit/project.test.ts`, `tests/unit/save-ui.test.tsx`

**Interfaces:**
- Produces:
  - `VERSION_FILE = /^travelbook \d{4}-\d{2}-\d{2} \d{6}\.json$/` and `versionFileName(d: Date): string` (local time, `travelbook 2026-12-21 094100.json`) in `folder.ts`.
  - `TripFolder.listVersionFiles(): Promise<string[]>` (matching names directly in `versions/`, newest name first, `[]` when absent) and `TripFolder.removeVersionFile(name: string): Promise<void>` (throws on a non-matching name; File System Access: `removeEntry`; read-only folder: throws `ReadOnlyFolder`).
  - `SaveOutcome.versionWarning?: string`; `BookApi.projectWarning: string | null`.
  - `FOLDER_VERSIONS_KEPT = 10`.

- [ ] **Step 1: Failing tests:**
  - folder.test: `assertAppWritePath('versions/travelbook 2026-12-21 094100.json')` passes; `versions/notes.txt`, `versions/a/travelbook 2026-12-21 094100.json`, `versions/../travelbook.json` throw; the error text mentions `versions/`. `versionFileName(new Date(2026, 11, 21, 9, 41, 0))` → `'travelbook 2026-12-21 094100.json'`. The read-only folder lists matching files from its file list and throws `ReadOnlyFolder` on remove.
  - scan: a file at `versions/travelbook 2026-12-21 094100.json` is not a photo and does not change `folderKey` (extend the existing scan/APP_OUTPUT test).
  - project.test (fake writable folder with an existing `travelbook.json` whose book differs, `savedAt` `2026-12-20T08:00:00Z`): saving writes `versions/travelbook <local time of that savedAt>.json` with the old text **before** `travelbook.json` and before stickers; same book (only `savedAt` differs) → no copy; no existing file → no copy; existing file that does not parse → copied, named by now; with 11 existing version files the oldest name is removed and other files in `versions/` are untouched; a write failure of the copy → `travelbook.json` still written and `versionWarning` set to the error text; a read-only folder never lists, copies or removes.
  - save-ui: when persist resolves `{ target: 'folder', versionWarning: 'disk full' }` the status reads `Saved, but the previous copy could not be kept: disk full`; the next successful save clears it.
- [ ] **Step 2: Run** those files — FAIL.
- [ ] **Step 3: Implement.** In `saveProject` (writable branch, first): read `travelbook.json`; if present, compare `JSON.stringify` of parsed books with `savedAt` dropped (unparseable → treat as different); write the copy, then prune to `FOLDER_VERSIONS_KEPT`; wrap the whole copy-and-prune in try/catch → `versionWarning`. File name time: the old file's `savedAt` if valid, else now.
- [ ] **Step 4: Run** those files, then `npx tsc -b` — PASS/clean.
- [ ] **Step 5: Commit** — "Keep the previous saved copies in the trip folder".

### Task 3: Versions before big changes and every 10 minutes

**Files:**
- Modify: `src/ui/useBook.ts` (`BookApi.keepVersion`; provider props `keep?: (v: NewVersion) => Promise<{ stored: boolean; refused?: string }>` default `addVersion`, `newestVersionAt?: () => Promise<{ at: number; json: string } | null>` default reading `listVersions(folderNameOf(folderKey), () => true)[0]`; 10-minute rule in `flush`'s success path), `src/ui/Workspace.tsx` (Build/Rebuild → `before-build`, page-size rebuild → `before-page-size`), `src/ui/Editor/BookStylePanel.tsx` (`applyStyle` and every `setCoverDesign` → `before-style`, throttled 2 min), `src/ui/CrewScreen.tsx` (`addFriendNotes` → `before-notes`), `src/ui/App.tsx` (Start fresh → `before-fresh`).
- Test: `tests/unit/save-ui.test.tsx` (provider), `tests/unit/workspace.test.tsx`, `tests/unit/book-style.test.tsx`, `tests/unit/crew-screen.test.tsx`, `tests/unit/resume.test.tsx` (or the App test that covers Start fresh)

**Interfaces:**
- Consumes: Task 1 `NewVersion`, `addVersion`, `listVersions`, `folderNameOf`.
- Produces: `BookApi.keepVersion(reason: VersionReason, label?: string): Promise<{ stored: boolean; refused?: string }>` — stores the **current** book; calls run one after another through a per-provider promise queue; never rejects (a failure resolves `{ stored: false }` and `console.warn`s). Callers do `void keepVersion(r)` then `apply(...)` synchronously after it (the book is captured at call time), so the change is never delayed.

- [ ] **Step 1: Failing tests:**
  - Provider (fake timers, injected `keep` and `newestVersionAt` → null): after an edit and its autosave, one `auto` version holding the **new** book; another edit 5 minutes later → no new version; one at 10 minutes → a second `auto`; mounting with no edits → no version. With `newestVersionAt` → `{ at: now − 3 min }` the first auto waits until 10 minutes after that.
  - `keepVersion('before-build')` passes the book as it was at the call, even when `apply` runs right after; two quick calls are both passed, in order (Review Focus 3); a rejecting `keep` resolves `{ stored: false }` and the edit still applies.
  - Workspace: confirming Rebuild calls `keep` with `before-build` and the pre-build book; changing the size with pages calls `before-page-size`.
  - Style panel: clicking two styles within 2 minutes → one `before-style`; after 2 minutes another click → a second.
  - Crew: bringing in a notes file → `before-notes` with the book before the notes.
  - Start fresh: the discarded autosave (the `Candidate` with `source: 'autosave'`, primary or alternate) is passed to `addVersion` with `before-fresh` before the clearing; when `addVersion` rejects, clearing still happens; with only a file candidate, nothing is stored.
- [ ] **Step 2: Run** those files — FAIL.
- [ ] **Step 3: Implement.** Start fresh calls `addVersion` directly (no provider exists there), awaited inside a try/catch that ignores failure. The 2-minute style throttle lives in the panel as a ref of the last `before-style` time.
- [ ] **Step 4: Run** those files, `npx tsc -b`, then `npx vitest run --maxWorkers=2` — all PASS.
- [ ] **Step 5: Commit** — "Keep a version before big changes and every ten minutes".

### Task 4: The Versions dialog

**Files:**
- Create: `src/ui/VersionsDialog.tsx`
- Modify: `src/ui/SaveControls.tsx` or `src/ui/Workspace.tsx` header (the `Versions` button right after Save; shown whenever the book is open), `src/ui/Workspace.tsx` (a local `RelinkInfo` from a restore overrides the `relink` prop), `src/ui/theme.css` (dialog styles in the existing tokens)
- Test: `tests/unit/versions-ui.test.tsx`, `tests/e2e/versions.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`listVersions`, `deleteVersion`, `deleteAllVersions`, `reasonText`, `versionTime`, `pagesText`, `NAMED_FULL`, `VERSION_LIMITS.nameMax`), Task 2 (`folder.listVersionFiles`, `folder.readText('versions/<name>')`, `readProjectText`), Task 3 (`keepVersion`), `relink`/`withPhotos`/`sharesPhotos` from `src/core/serialize.ts`, `ConfirmDialog`, kit `Modal`.
- Produces: `VersionsDialog({ folder: TripFolder | null; folderKey: string; items: MediaItem[]; onClose(): void; onRestored(info: RelinkInfo | null): void; deps?: VersionsDeps })` where `VersionsDeps` injects the Task 1 storage functions for tests.

- [ ] **Step 1: Failing tests** (`versions-ui.test.tsx`, injected deps, inside a `BookProvider`):
  - Lists browser versions newest first with `21 Dec, 09:41`, reason text, `48 pages`; empty state text when none.
  - Restore asks with the exact confirm text; confirming calls `keepVersion('before-restore')` with the current book, then replaces the book in one step: one Undo brings back the pre-restore book.
  - A restored version whose photos were renamed is relinked to the current `items` (`withPhotos(relink(...).book, items)`); `onRestored` receives the relink info when anything relinked or is missing (Review Focus 2).
  - Delete removes one row; Delete all asks with the exact text and calls `deleteAllVersions`.
  - Save a version now with name `  Before Ladakh edits  ` stores `named` with the trimmed label; the field caps at 60; a refusal shows `NAMED_FULL`.
  - Writable folder with two version files (one valid, one damaged): `Saved in the trip folder` lists both; the damaged one shows `Can't be read` and no Restore (Review Focus 5). Read-only folder (`canWrite: false`): no folder section, no `listVersionFiles` call (Review Focus 4).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `VersionsDialog` and the header button.
- [ ] **Step 4: Playwright** `tests/e2e/versions.spec.ts`, following `tests/e2e/save-reopen.spec.ts` setup: open the sample trip, build, edit the book title to `Before`, wait past autosave, Rebuild the layout (confirm), open `Versions`, restore the `Before rebuilding the layout` row, see title `Before` and the pre-rebuild page count; Undo returns to the rebuilt book.
- [ ] **Step 5: Run** `npx tsc -b`, `npx vitest run --maxWorkers=2`, then `npx playwright test` alone — all PASS.
- [ ] **Step 6: Commit** — "Show earlier versions and restore them".
