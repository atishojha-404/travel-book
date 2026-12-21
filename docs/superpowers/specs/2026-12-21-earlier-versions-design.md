# Keep earlier versions of a book — design

Roadmap 2, project 14 (idea #18 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-21.

## Why

Today the app keeps only the newest state of a book: the browser autosave (IndexedDB, one entry per folder key) and
`travelbook.json` in the trip folder (or a download). Undo lives in memory and is gone when the tab closes. A rebuild
the owner regrets, an accidental "Start fresh", or a mistake noticed the next day cannot be taken back. Versions let
the owner go back.

## Goals

- Automatic versions before big changes and every 10 minutes of editing, kept in the browser.
- Versions the owner saves on purpose, with an optional name.
- When the trip folder is writable, each Save keeps the previous `travelbook.json` in `versions/` inside the folder.
- A Versions panel to see, restore and delete versions. Restoring is one undoable step.

## Non-goals

- Comparing two versions, page-by-page previews, merging.
- Syncing versions between computers (the folder copies travel with the folder; browser versions do not).
- Restoring user-sticker images or photos: a version is the book JSON only, like the autosave.

## Anti-goals

- Losing the current work when restoring (the current state is always kept as a version first, and Undo works).
- Versions slowing editing down (writes happen off the editing path, debounced like the autosave).
- Unbounded storage growth.

## Approaches

1. **Browser only.** Works for every folder; lost if browser data is cleared or on another computer.
2. **Trip folder only.** Travels with the photos; nothing for read-only folders.
3. **Both (chosen).** Automatic and named versions in the browser; on a writable folder, Save also keeps the last
   saved copies in `versions/`.

## Design

### Browser versions — `src/platform/versions.ts`

- A new IndexedDB store (`travel-book-versions` / `versions`, via idb-keyval like the others).
- A version: `{ id: string; folderName: string; folderKey: string; savedAt: string /* ISO */; reason: VersionReason;
  label?: string; pages: number; book: Book }`.
- `VersionReason`: `'auto'` (every 10 minutes), `'before-build'`, `'before-page-size'`, `'before-style'`,
  `'before-notes'`, `'before-fresh'`, `'before-restore'`, `'named'`.
- A version belongs to a book when its `folderName` matches the open folder and its book shares photos with it (the
  same `sharesPhotos` test the autosave uses), so adding a photo to the folder does not hide old versions.
- **Limits:** at most **30** unnamed versions per folder name (oldest dropped first) and at most **20** named ones (the
  21st is refused with `You have 20 named versions; delete one to save another.`). A version identical to the newest
  one of the same folder is not stored again.

### When versions are made

- **Before big changes**, with the book as it was just before:
  - Build / Rebuild the layout (`before-build`), changing the page size (`before-page-size`), changing the book's style
    (`before-style`), bringing in a friend's notes (`before-notes`), restoring a version (`before-restore`).
  - Start fresh (`before-fresh`): the draft being discarded is kept as a version before the autosaves are cleared.
- **Every 10 minutes of editing:** when the book has changed since the last version and at least 10 minutes have passed
  since it, an `auto` version is written at the next autosave.
- **On purpose:** "Save a version now" in the panel, with an optional name (up to 60 characters) → `named`.

### The Versions panel

- A **Versions** button beside Save in the Workspace header opens a dialog.
- A list, newest first: date and time (`21 Dec, 09:41`), what made it (`Every 10 minutes`, `Before rebuilding the
  layout`, `Before changing the page size`, `Before changing the style`, `Before bringing in friends' notes`,
  `Before starting fresh`, `Before restoring a version`, or the version's name), and `48 pages`.
- Each row: **Restore** and **Delete**. At the bottom: **Save a version now** (with the name field) and **Delete all
  versions** (asks first: `Delete all versions of this book? This can't be undone.`).
- **Restore** asks `Restore the version from 21 Dec, 09:41? Your current book is kept as a version first.`, then keeps
  the current book as a `before-restore` version and replaces the book with the version's in one undoable step.
- A folder version (below) is listed in the same dialog under **Saved in the trip folder** and restores the same way.

### Folder versions (writable folders only)

- Before Save writes `travelbook.json`, if the file already exists and its book differs from the one being saved, its
  text is written to `versions/travelbook <YYYY-MM-DD HHmmss>.json` (time of that file's own `savedAt`, else now).
- Only the newest **10** files in `versions/` that match that name pattern are kept; older ones are removed. Other files
  in `versions/` are never touched.
- `TripFolder` gains `listDir(rel: string): Promise<string[]>` (file names directly inside a folder, empty when it does
  not exist) and `removeFile(rel: string): Promise<void>`.
- A folder version that fails to parse is listed as `Can't be read` without Restore.

### Start fresh and clearing

- Start fresh keeps versions (that is the point). Delete all versions removes this book's browser versions only; folder
  files are left alone (the owner manages the folder).

## Testing

- Unit: limits and pruning, de-duplication, `belongs`, labels, the 10-minute rule with a fake clock, folder version
  naming and pruning with an in-memory folder, reading a bad folder file.
- UI: the panel lists, restores (one undo brings back the current book; a `before-restore` version exists), deletes,
  saves a named version, refuses the 21st named one.
- Hooks: each big change makes its version (Build, page size, style, friends' notes, Start fresh).
- Playwright: edit, rebuild the layout, open Versions, restore the `Before rebuilding the layout` version and see the
  earlier edit back; Undo returns to the rebuilt book.

## Left to the builder

- Where the 10-minute check hooks into `BookProvider`'s autosave.
- The dialog's exact layout.

## Calls after the builder check

Answered by the approved outline or the code, or settled as my calls (marked *call*):

1. **Folder write rule widened, narrowly.** `assertAppWritePath` also allows exactly `versions/travelbook
   YYYY-MM-DD HHmmss.json` (that pattern, nothing else in `versions/`). A new `removeVersionFile(name)` on
   `TripFolder` deletes only names matching the same pattern (checked in the folder layer) via `removeEntry`; a new
   `listVersionFiles()` returns the matching names in `versions/` (empty if the folder does not exist). The read-only
   folder (`folderFromFiles`) lists its matching files and throws `ReadOnlyFolder` on remove. The rule's comment and
   error text name `versions/`. The scan's `APP_OUTPUT` pattern (src/platform/scan.ts) adds `versions/.*`, so folder
   versions are never photos and never change the folder key. *(the outline approved folder versions; the narrow
   pattern is my call)*
2. **Who makes versions: the callers, through one hook.** `BookApi` gains `keepVersion(reason, label?)`: it writes the
   *current* book (before the change) and resolves when stored. Callers call it right before the change:
   Build/Rebuild and page size (Workspace), the style buttons (`applyStyle`) and cover design (`setCoverDesign`) in the
   style panel, bringing in notes (Crew screen), and Restore. *Call:* style and cover-design clicks make at most one
   `before-style` version per 2 minutes (a run of swatch clicks is one change); other reasons always write. A failed
   version write never blocks the change (logged, the change goes ahead).
3. **The 10-minute rule.** The time of the newest version of this folder is read from the store when the Workspace
   opens and kept in memory. At each successful autosave, if the book differs from the newest version and 10 minutes
   have passed since it (or there is none yet), the autosaved (new) book is stored as `auto`. Opening alone writes
   nothing. Version writes are fire-and-forget off `flush`; nothing extra happens on `pagehide`. *(call)*
4. **Restore relinks.** Restoring runs the same `relink` + `withPhotos` against the folder's current photos as opening
   a saved copy, and shows the same relink notice when photos were renamed or are missing. Folder versions are listed
   only when they parse; `belongs` is not applied to them (they live in this folder). Browser versions use the
   Workspace's `folderKey` name part and its photo list for `belongs`. User stickers resolve as they do for an
   autosave (`getUserSticker` falls back by id). *(call)*
5. **Save state after a restore** reads "Unsaved changes"; undoing back to the saved book reads saved, as today. In
   `saveProject`, the previous file is copied to `versions/` first, before stickers are copied. "Differs" compares the
   parsed books with `savedAt` removed (`JSON.stringify` of each); if the old file does not parse it is still kept
   (it may be the one worth saving). A failed `versions/` copy does not stop the Save; the save status shows
   `Saved, but the previous copy could not be kept: <reason>` instead of the usual label. *(call)*
6. **Start fresh** keeps the draft being discarded: the autosave chosen by `startChoice` when it is the autosave, or
   the newer autosave if both a file and an autosave exist (the file is still in the folder). The version is written
   before clearing; if writing it fails, clearing still happens (Start fresh is the user's explicit choice). *(call)*
7. **Storage.** A book is JSON with paths, not images (stickers of a read-only folder live in their own store), so a
   version is small (tens to hundreds of KB). A `QuotaExceededError` while writing a version drops the oldest unnamed
   versions of the same folder and retries once; if it still fails the version is skipped. Named versions are never
   dropped automatically; "Delete all versions" deletes named ones too. *(call)*
8. **De-duplication** compares `JSON.stringify` of the books and applies only to `auto` and `before-*` reasons; a
   `named` version is always stored. The 20-named limit counts this folder name's named versions only. A named version
   shows its name; it has no other reason. *(call)*
9. Covered by 1: `versions/` is excluded from the scan.

## Calls after the final review (2026-12-21)

- **Same book, no new copy.** Whether the previous `travelbook.json` differs is decided on the serialised form: both
  books go through `toJson` with the same `savedAt`, and the texts are compared (key order no longer matters). The
  browser store's de-duplication and the provider's in-memory "newest version" compare the same canonical form.
- **Reads scoped to the open trip.** Browser versions are keyed `<folder name>\u0000<id>`; listing, adding, pruning and
  deleting read only the open folder name's records (keys first, then those values), never every trip's versions.
  Known limit: there is no cap across trips; each folder name holds at most 30 + 20 versions.
- **A "before" version is labelled as such.** When a `before-*` version is skipped because the newest version of the
  folder is an `auto` version of the identical book, that record's reason is changed to the `before-*` reason, so the
  list shows `Before rebuilding the layout` (etc.) where the owner expects it.
- **Delete failures are shown** in the dialog: `Couldn't delete the version: <reason>`.
- **Folder copies** show `Saved copy` in the reason column (not the book title).
