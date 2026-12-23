# Any Device, Part 3: Choosing Photos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Someone with only a phone chooses photos from their gallery, makes the book, finds it there the next day, and can take it to another device as one file.

**Architecture:** A *device trip* is a `TripFolder` whose files are copies in IndexedDB, so scanning, thumbnails, editing and export work on it as they do on a folder. A trip has an id, and its key never changes when photos are added. A backup is a stored zip laid out as a trip folder; it is made by saving into a folder that writes a zip, and opened by copying out of it.

**Tech Stack:** TypeScript, React 19, idb-keyval, fflate (only to unpack a zip someone has re-made), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-any-device-design.md`, Part 3 and "Big trips on small devices". Parts 1 and 2 are live.

**Two releases.** Tasks 1–5 make a book from chosen photos and are published first, so that the owner can find out on a real phone how many photos it takes. Tasks 6–9 add the backup, and may change with what is learned.

## Global Constraints

- Nothing is uploaded. The page's security policy stays as it is.
- Photos are kept at full size, unchanged, as the device handed them over. Only one full-size photo is held in memory at a time while copying, zipping or unzipping.
- No photo is dropped without a word: each one skipped, failed or left out is counted or named, with the reason.
- Folder trips work as they do now. Nothing a folder trip does may touch a device trip's photos, draft or versions, and the other way round.
- Saved books stay `version: 1`; the trip's id, sizes and hashes are never in the book.
- Exact words from the spec: `Choose photos`, `My trip`, `Trips on this device`, `Continue`, `Delete`, `Add photos`, `Your trips`, `Back up`, `Open a backup`, `Your browser may clear trips you haven't opened for a while. Back up to be safe.`
- Controls are at least 44 px for a finger, every screen fits 320 px, and dialogs fill a phone, as in parts 1 and 2.
- Laptop pictures may differ only where this plan adds something: the start screen, and `Back up` in the header (Task 7).
- No new dependency.
- Commits: short imperative subject plus a body saying why; no co-author line; never commit `.claude/` or `.superpowers/`. Nothing is merged or pushed without the owner's word.

## Review Focus

1. The phone is locked, the tab is closed, or the browser is killed while photos are being copied: what was copied is there next time, said to be incomplete, and the rest can be added (Tasks 2, 3).
2. Phones hand over photos under made-up names, such as `image.jpg` for each of them, or a new number each time: none overwrites another, and choosing the same ones again adds none (Task 2).
3. A trip on the device and a folder on a laptop are both called `My trip`, or share photos: starting fresh in one, or deleting one, leaves the other alone (Tasks 1, 3).
4. Storage is full, blocked (private windows), or stops taking pictures as files, as Safari has at times: the person is told what is and is not kept, and no half photo is stored (Tasks 1, 2).
5. A backup was unzipped and zipped again by a computer: a folder around everything, `__MACOSX`, squeezed files, or accented and Nepali names: it still opens (Tasks 6, 8).

## Files

| File | Responsibility |
|---|---|
| `src/platform/trips.ts` (new) | The device's trips and their photo copies in IndexedDB |
| `src/platform/copyPhotos.ts` (new) | Copying files into a trip: doubles, names, space, cancel |
| `src/platform/deviceFolder.ts` (new) | A device trip as a `TripFolder` |
| `src/ui/useOpening.ts` (new) | Opening a trip, taken out of `App.tsx`; adding photos to an open one |
| `src/ui/StartScreen.tsx`, `TripsList.tsx`, `NewTripDialog.tsx`, `CopyProgress.tsx` (new) | The start card, its trips, naming and copying |
| `src/ui/PlaceNote.tsx`, `src/platform/keepAwake.ts` (new) | The note about missing places; keeping the screen on |
| `src/core/zip.ts` (new) | Writing and reading a zip of stored files, by reference |
| `src/platform/backupZip.ts` (new), `src/ui/BackUp.tsx`, `OpenBackup.tsx` (new) | Making and opening a backup |
| `App.tsx`, `Workspace.tsx`, `HeaderMenus.tsx`, `SaveControls.tsx`, `BackupLine.tsx`, `PickScreen.tsx`, `ExportScreen.tsx`, `store.ts`, `scan.ts`, `folder.ts`, `thumbs.ts`, `backup.ts`, `theme.css`, `README.md` | Changed |

Commands: unit `npx vitest run <file>`; types `npx tsc -b`; browser `.local/any-device/e2e.sh device-trips` against the dev server on 5299, and `E2E_PORT=4273 npx playwright test` for the real build.

---

## Release 1: a book from chosen photos

### Task 1: Trips on the device

**Files:** Create `src/platform/trips.ts`, `src/platform/deviceFolder.ts`, `tests/unit/trips.test.ts`. Modify `folder.ts`, `scan.ts`, `store.ts`, `versions.ts`.

**Interfaces:** Produces:
- `interface TripPhoto { relPath: string; size: number; type: string; lastModified: number }`
- `interface DeviceTrip { id: string; name: string; createdAt: string; photos: TripPhoto[]; incomplete?: true; placeNoteSeen?: true }`
- `listTrips(): Promise<DeviceTrip[]>` newest first; `getTrip(id)`; `createTrip(name): Promise<DeviceTrip>`; `freeName(name, taken: string[]): string` (`My trip`, `My trip 2`, …; blank gives `My trip`; `|` and control characters are taken out; at most 60 letters);
- `putPhoto(id, file: Blob, meta: TripPhoto)`, `getPhoto(id, relPath): Promise<File | null>`, `updateTrip(id, patch)`, `deleteTrip(id)`;
- `deviceKey(trip): string`: `<name>|device|<id>`; `isDeviceKey(key): boolean`;
- `deviceFolder(trip): TripFolder` with `canWrite: false`. `TripFolder` gains `key?: string` and `device?: string` (the id); `scanFolder` uses `folder.key` when there is one.

- [ ] **Step 1:** Branch `any-device-photos` in its own worktree from `main`; commit this plan; copy `.local/any-device`; take the laptop pictures and check that they are steady.
- [ ] **Step 2: Failing tests** (idb-keyval replaced by Maps, as `versions-store.test.ts` does):
  - a photo put is got back byte for byte, with its name, type and date; a missing one is `null`;
  - the record is written after the photo, so a photo half-way is never listed;
  - when storing a `Blob` fails with anything but a full store, its bytes are stored instead and read back the same;
  - `freeName('My trip', ['My trip', 'My trip 2'])` is `My trip 3`;
  - `folderNameOf(deviceKey(t))` is the trip's name, and `scanFolder(deviceFolder(t))` gives `deviceKey(t)` before and after a photo is added;
  - `findAutosave` and `clearFolderAutosaves` for a *folder* called `My trip` that shares photos neither find nor clear a device trip's draft, and a device trip finds only its own;
  - `deleteTrip` removes its record, photos, draft, stickers, thumbnails and versions, and nothing of another trip of nearly the same name.
- [ ] **Step 3:** Run; fail; implement: databases `travel-book-trips` and `travel-book-trip-photos`, keys `<id>` and `<id>/<relPath>`. Run; pass. Commit "Keep trips on the device".

### Task 2: Copying photos in

**Files:** Create `src/platform/copyPhotos.ts`, `tests/unit/copy-photos.test.ts`.

**Interfaces:** Produces:
- `interface CopyResult { added: string[]; same: number; videos: number; notPhotos: number; failed: { name: string; why: string }[]; full: string[]; cancelled: boolean }`
- `copyPhotos(trip: DeviceTrip, files: File[], opts: { signal?: AbortSignal; onProgress?(done: number, total: number): void }): Promise<CopyResult>`
- `spaceFor(bytes: number): Promise<{ fits: boolean; needed: number; free: number | null }>`: needs 5% more than the photos; when the browser does not say how much is free, it fits.
- `copySummary(r: CopyResult): string`.

- [ ] **Step 1: Failing tests:**
  - three different files called `image.jpg` become `image.jpg`, `image (2).jpg`, `image (3).jpg`; a fourth equal to the second is counted in `same`, under any name;
  - equal means the same bytes: files of one size but different contents are both kept, and contents are only compared when the sizes match (count the reads);
  - choosing all of a trip's photos again adds none;
  - a video and a text file are counted, not stored; an unreadable file and an empty one are in `failed` with a reason;
  - a full store part-way: what was copied stays listed, that photo is not half there, and it and all after it are named in `full`;
  - cancelling stops before the next photo;
  - one file is read at a time;
  - while copying, the trip is `incomplete`; it no longer is once every file was handled, whatever became of each.
  - `copySummary`: `112 photos added. 3 were there already. 2 videos left out.`
- [ ] **Step 2:** Run; fail; implement (SHA-256 of both when sizes match). Run; pass. Commit "Copy chosen photos into a trip".

### Task 3: Choosing, naming, continuing, deleting

**Files:** Create `useOpening.ts`, `StartScreen.tsx`, `TripsList.tsx`, `NewTripDialog.tsx`, `CopyProgress.tsx`, `tests/unit/start-trips.test.tsx`, `tests/e2e/device-trips.spec.ts`. Modify `App.tsx`, `Workspace.tsx`, `HeaderMenus.tsx`, `folder.ts`, `theme.css`.

**Interfaces:** Consumes Tasks 1, 2. Produces:
- `useOpening()`: what `App` holds for an open trip (`folder`, `items`, `videos`, `failures`, `phase`, `key`, `assets`, …) with `openTrip(f: TripFolder, opts?: { pickedFile?: string; straight?: boolean })` and `close()`. `straight` goes into the newest draft without the question.
- `canPickFolder(): boolean`: `showDirectoryPicker`, or `'webkitdirectory' in input`.
- `pickPhotos(accept?: string): Promise<File[]>`, rejecting with an `AbortError` on cancel; `PHOTO_ACCEPT = 'image/*'`.

- [ ] **Step 1:** Move opening out of `App.tsx` into `useOpening` with no change in behaviour; every existing test passes, and the laptop pictures differ by 0 pixels. Commit "Take opening a trip out of the app's frame".
- [ ] **Step 2: Failing unit tests** of the start screen:
  - `Choose photos` is there on every device: the main button where a finger is the main way to point, second to `Open trip folder` elsewhere; without folder support `Open trip folder` is not there;
  - trips are listed with name, `112 photos`, `1.2 GB`, when last changed (the draft's time, else when it was made), and `Not all photos were copied` for an incomplete one;
  - the line about the browser clearing trips is under the list, and in the naming dialog;
  - Delete asks, naming what goes and that it cannot be undone; Cancel has the focus;
  - when the store cannot be used (a private window), choosing says that photos cannot be kept here, and offers a folder where it can.
- [ ] **Step 3: Failing browser tests** at 390×844 and 1440×900:
  - choose six fixture photos, take the offered name, see the progress, and build the book; reload; the trip is listed; Continue opens the edited book straight on the Edit step, with every photo, no question asked, and the PDF exports with none missing;
  - Cancel while copying leaves no trip and no photo behind;
  - close the page while copying; the trip is listed as incomplete, opens, and has what was copied;
  - too little space (CDP `Storage.overrideQuotaForOrigin`): how much is needed and free is said, and nothing is copied;
  - `Your trips` (in ⋯ on small screens, in place of Change folder) saves the draft and goes to the start screen, with nothing lost;
  - delete a trip: it is gone after a reload, and another trip still opens;
  - a folder called `My trip` with the same photos: Start fresh there leaves the device trip's book as it was.
- [ ] **Step 4:** Run; fail; implement. The chooser opens straight from the press; naming comes after it. `askToKeepStorage` runs in the press that names the trip. Run; pass. Commit "Make a book from chosen photos".

### Task 4: Adding photos

**Files:** Modify `useOpening.ts`, `Workspace.tsx`, `PickScreen.tsx`; tests in `pick.test.tsx`, `device-trips.spec.ts`.

**Interfaces:** `useOpening` gains `addPhotos(files: File[]): Promise<CopyResult>`; `PickScreen` gains `onAddPhotos?(): void`.

- [ ] **Step 1: Failing tests:** `Add photos` is on Pick for a device trip only; new photos appear on their days unpicked, and the pages, picks, selection of days and undo steps are what they were; undoing past the adding does not lose them; the result is said (`copySummary`) in a status; nothing new says so; Cancel keeps those already added; adding while thumbnails are still being made works; the autosave still goes under the same key, and a reload has it all.
- [ ] **Step 2:** Run; fail; implement: only new files are scanned; the book learns of them through `rewriteQuiet(withPhotos)`. Run; pass. Commit "Add photos to a trip on the device".

### Task 5: Places, and going easy on a phone

**Files:** Create `PlaceNote.tsx`, `keepAwake.ts`, tests `place-note.test.tsx`, `keep-awake.test.ts`. Modify `PickScreen.tsx`, `thumbs.ts`, `ExportScreen.tsx`, `CopyProgress.tsx`, `README.md`.

- [ ] **Step 1: Failing tests:**
  - with no place in any photo of a device trip, Pick says once: `These photos came without the places they were taken at, so the book has no route map or place names.` It has a Close, and is not shown again for that trip. On Android it also offers `Choose them as files instead`, which adds `application/octet-stream` to what may be chosen: reports say that this opens the file chooser, which keeps places, rather than the gallery, which does not. **Unproven until the owner tries it**; if it does not help, the offer goes. Photos chosen that way that are the same but for the place replace nothing by themselves: they are added, and the summary says so.
  - `thumbConcurrency` is 1 where a finger is the main way to point, and as now elsewhere;
  - the screen is kept on while copying and exporting (`navigator.wakeLock`), let go at the end, on an error and on cancel, and asked for again when the page comes back into view; without support nothing happens;
  - while either runs: `Keep this page open until it's done.`;
  - an export that fails on a device trip says that the book is safe, and suggests the Screen quality.
- [ ] **Step 2:** Run; fail; implement; pass. Commit "Say when places are missing, and go easy on a phone".
- [ ] **Step 3: Measure** in Chromium with 100 made-up 12-megapixel photos (about 4 MB each) at 390×844, with the processor slowed four times: time and peak memory of copying, opening and exporting one print PDF; then 300. Write the figures into the ledger. They are a warning sign, not proof of what a phone can do.

### Stop: the first release

- [ ] The full suites, a review of the whole branch by a fresh reviewer, its fixes, and pictures. Ask the owner before merging and publishing.
- [ ] Then ask the owner to try it on their phone, with this list: choose about 100 photos from the gallery; how long copying and exporting a print PDF take, and whether either fails; whether the book is there after closing the browser; on Android, whether `Choose them as files instead` brings the places.
- [ ] If 100 photos do not work, tell the owner what does, and agree what to do before Task 6.

---

## Release 2: backups

### Task 6: A zip that does not fill the memory

**Files:** Create `src/core/zip.ts`, `tests/unit/zip.test.ts`.

**Interfaces:** Produces:
- `writeZip(entries: AsyncIterable<{ name: string; blob: Blob }>, opts?: { signal?: AbortSignal }): Promise<Blob>`: files stored, not squeezed; the result refers to the given blobs rather than holding their bytes, which are read once, in pieces of 1 MB, for the checksum. Names in UTF-8. Over 4 GB, or 65,535 files, it throws `ZipTooLarge` before reading anything it can tell from the sizes.
- `readZip(blob: Blob): Promise<{ name: string; size: number; read(): Promise<Blob> }[]>`: from the directory at the end; stored files are slices of `blob`; squeezed ones are unpacked one at a time when read. Throws `NotAZip`, or `DamagedZip` with the file's name when a checksum is wrong.

- [ ] **Step 1: Failing tests:** what is written is read back, with empty files and names in Nepali; `python3 -m zipfile -t` and `fflate.unzipSync` accept it (the first in the browser spec's Node side); a zip made by `fflate` with squeezed files is read; a comment at the end does not confuse it; a cut-off file, a picture and an empty file are `NotAZip`; one changed byte is `DamagedZip`; no more than 1 MB is read at once while writing.
- [ ] **Step 2:** Run; fail; implement; pass. Commit "Write and read zips without holding them in memory".

### Task 7: Back up

**Files:** Create `src/platform/backupZip.ts`, `BackUp.tsx`, `tests/unit/backup-zip.test.ts`. Modify `SaveControls.tsx`, `HeaderMenus.tsx`, `BackupLine.tsx`, `src/core/backup.ts`, `Workspace.tsx`, `device-trips.spec.ts`.

**Interfaces:** Consumes `writeZip`. Produces `makeBackup(book, folder, folderKey, opts: { signal?; onProgress? }): Promise<{ blob: Blob; missing: string[] }>`; `LastCopy.by` gains `'zip'`.

- [ ] **Step 1: Failing tests:**
  - the zip holds `travelbook.json`, `stickers/…` and every photo under its path, and nothing else (no exports, versions or videos); unzipped and opened as a folder it gives the same book, with nothing to relink;
  - it is made by `saveProject` into a `TripFolder` that collects what is written, so the file is the one Save writes;
  - for a device trip the header's button reads `Back up`, and Ctrl/Cmd+S does it; the words are `Not backed up`, `Backed up today at 14:05`, `Changed since your backup`; the one reminder line says `Press Back up to download a copy with its photos.`;
  - a folder trip has `Back up` beside Versions (in ⋯ on small screens), and its Save and words are as they were;
  - before starting: how large it will be, and that videos are not in it; progress and Cancel; the screen is kept on;
  - photos that cannot be read are named, and it is asked whether to go on without them;
  - the question before deleting a trip that is not backed up as it is now offers `Back up first`;
  - too large for a zip, or a failure: says so, and offers `Download the book without its photos`.
- [ ] **Step 2:** Run; fail; implement; pass; laptop pictures differ only by the new button. Commit "Back up a trip with its photos as one file".

### Task 8: Opening a backup, on any device

**Files:** Create `OpenBackup.tsx`, `tests/unit/open-backup.test.tsx`. Modify `backupZip.ts`, `StartScreen.tsx`, `useOpening.ts`, `device-trips.spec.ts`.

**Interfaces:** `readBackup(file: File): Promise<{ book: Project; photos: { relPath: string; size: number; read(): Promise<Blob> }[]; stickers: … }>`, throwing with words for a person.

- [ ] **Step 1: Failing tests:**
  - `Open a backup` on the start screen makes a device trip of it, with the space checked first, progress and Cancel, and opens the book as it was, stickers and hand-set days included; it reads as backed up, until it is changed;
  - a zip of a zip-again: one folder around everything, `__MACOSX/`, `.DS_Store`, squeezed files;
  - a zip with photos and no `travelbook.json` starts a new book from them; one with neither says what it lacks; a damaged photo is named and the rest open; a book from a newer version says so;
  - when a trip on the device shares its photos with it (`sharesPhotos`): `You already have this trip here`, with when each was last changed, and `Replace the book`, `Keep both` or Cancel. Replacing keeps the book that was there as an earlier version, adds the photos it lacks and removes none;
  - a trip from a laptop folder with photos in subfolders goes to a phone, is edited, backed up, unzipped over a copy of that folder and opened there: the book has both rounds of changes.
- [ ] **Step 2:** Run; fail; implement; pass. Commit "Open a backup on any device".

### Task 9: When the browser has cleared the photos

**Files:** Modify `useOpening.ts`, `RelinkSummary.tsx`, `TripsList.tsx`; tests in `device-trips.spec.ts`, `start-trips.test.tsx`.

- [ ] **Step 1: Failing tests:** with a trip's photo database gone, the trip opens with `Photo missing` in their places and `Choose the photos again`; choosing them puts each back where it was, by name and size, or date and size; one matched by its name alone is listed under Changed; the crew, words and pages are untouched; opening a backup does the same; with the trips' records gone but a draft left, the draft is offered in the list, marked as without photos.
- [ ] **Step 2:** Run; fail; implement with `relink` as folders use it; pass. Commit "Find a trip's photos again".

### Task 10: The whole way, and release checks

- [ ] **Step 1: Journey** at 390×844 by finger: choose photos, build, edit, close, continue, add two more, back up, delete the trip, open the backup, export. At 1440×900: open a folder, back it up, open that at 820×1180, edit, back up, and open it as a folder again.
- [ ] **Step 2:** Every new screen and dialog goes through part 2's "every control is big enough" and part 1's "nothing sticks out" tests.
- [ ] **Step 3:** README: phones no longer need a folder; how to move a book between devices; that the browser can clear trips.
- [ ] **Step 4:** The full suites; a fresh reviewer; fixes; pictures. Ask the owner about Safari's test engine, which can run this part's tests. Ask before merging and publishing. Then the owner moves a real book from phone to laptop and back.
