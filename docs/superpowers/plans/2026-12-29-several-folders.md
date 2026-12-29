# Several folders in one book: build plan

**Goal:** Friends' photos can be copied into the trip folder, named as theirs, shown apart, picked fairly and clock-corrected apart.

**Architecture:** Pure rules about people and paths in `src/core/whose.ts`; copying from one folder into another in
`src/platform/friendFolder.ts`, over one new, narrow way of writing in `folder.ts`; the screens in new files that Pick shows.
The rest of the app goes on seeing one folder with ordinary paths.

**Spec:** docs/superpowers/specs/2026-12-29-several-folders-design.md (it decides wherever this plan is silent)

## Global constraints

- `.local/agents/rules.md` holds for every task. No new packages, no downloads, no `npx` of a tool that is not installed.
- `writeFile` and `assertAppWritePath` stay as strict as they are.
- No photo of the person is ever overwritten, moved, renamed or deleted, in the trip folder or the friend's.
- In a book without `folders` nothing changes: same saved file, same picks, golden records untouched.
- Commits carry no attribution line of any kind.
- Example names only: "Goa 2024", "Ravi", "Meera".

## Review focus

- The disk fills up, or the stick is pulled out, in the middle of a photo: no half file and no empty file stays, the rest is kept, the line says how many.
- Two windows, or two presses, add at once: neither writes over what the other wrote.
- A name such as `CON`, `exports`, `.ravi`, `Ravi/Meera`, `रवि`, or 60 letters: a folder that every system takes, and that the scan reads.
- `IMG_1.jpg` is there and `IMG_1.JPG` comes: both are kept, also on a drive that takes the two for one.
- The first photos of a trip are a friend's (the trip folder itself has none): adding works and all days are offered.

## Task 1: People and paths (core)

Files: create `src/core/whose.ts`, `tests/unit/whose.test.ts`; modify `src/core/model.ts`, `src/core/serialize.ts`.

Produces:
- `Book.folders?: PersonFolder[]`, `interface PersonFolder { path: string; name: string }`, `path` ending in one `/`; `MAX_PEOPLE = 20`.
- `personOf(relPath, folders?): PersonFolder | null`, the longest path that begins it.
- `MediaItem.from?: string`, the path of the named folder a photo is below.
- `withPeople(items, folders?): MediaItem[]`: sets `from`, and `camera` becomes `path + camera`; a null camera stays; a photo with
  `from` is left alone; without folders the same array.
- `cameraLabel(camera, folders?): string`: `Pixel 7 (Ravi)`, or the camera as it is.
- `nameFolder(path, name, cameras: string[]): Op` adds or renames. It copies the plain correction of each of `cameras` to its new
  key when that has none; a folder just made for a friend is named with `[]`.
- `unnameFolder(path): Op` takes its corrections out too.
- `moveNames(book, relinked: { from: string; to: string }[], items): { book: Book; lost: string[] }`, as the design says of a renamed folder.
- `folderNameFor(name, taken: Iterable<string>): string`: safe on Windows, macOS and Linux, compared without case, numbered " 2".
- `subfolders(items): { path: string; count: number }[]`, the top folders that hold photos.
- `serialize.ts`: `folders` in `TOP_ORDER`, cleaned entry by entry (path form, name 1 to 60 letters, no path twice, at most 20), never a reason to refuse a book.

Tests: each function; a damaged list; a book without folders gives the same bytes as before; naming keeps every photo on its day.

## Task 2: Fair picking (core)

Files: modify `src/core/score.ts`, `src/core/choose.ts`; tests in the existing files for them.

`pickerOf` reads `MediaItem.from`, and takes a last argument `fair = true`. `perDayOf` and `untracked` try both and take the closer.
The rule is the one in the design, and is in the function `pickerOf` returns. Tests: two people; one kept photo counts; a person with
only poor or alike photos gets none; the number a day stays; without `from`, and with one person, the results are identical to before.

## Task 3: Copying into the trip folder (platform)

Files: create `src/platform/friendFolder.ts`, `tests/unit/friendFolder.test.ts`; modify `src/platform/folder.ts`.

Produces:
- `TripFolder.addPhoto?(dir: string, name: string, file: File): Promise<string>`, only for folders from a handle that can be written;
  returns the path it was kept under. It refuses a `dir` that is empty, the app's own, hidden or has `..`, and a name that is no photo or `.json`.
- `TripFolder.relation?(other): Promise<'same' | 'holds' | { inside: string } | null>`, by `isSameEntry` and `resolve`.
- `pickFriendFolder(readOnly?: boolean): Promise<TripFolder>`, picker id `friend`, mode `read`.
- `lookAt(friend, trip, tripItems, { onProgress, signal }): Promise<Found>`: what is there already, by size and then bytes, and the rest
  split into `near` (the trip's days and one before and after), `undated` and `far`, each with its bytes, and the first and last day of the friend's photos and of the trip's.
- `copyIn(trip, dir, files, { signal, onProgress }): Promise<{ added: string[]; same: number; failed: { name: string; why: string }[]; full: boolean; cancelled: boolean }>`

The seven steps of writing, what happens on an error, and the rule for Google's small files are in the design, and are each tested, with
a fake file system that can fail on open, on write and on close, and can put a file there between two steps. `scanFolder` leaves out an
empty photo below a folder, and says so in `failures` only when the book knows it.

## Task 4: The screens for a trip folder

Files: create `src/ui/AddSomeone.tsx`, `src/ui/PeopleRow.tsx`, their tests, `tests/e2e/several-folders.spec.ts`; modify `useOpening.ts`,
`App.tsx`, `Workspace.tsx`, `PickScreen.tsx`, `ChooseView.tsx`, `PhotoDates.tsx`, `VersionsDialog.tsx`, `theme.css`.

- `useOpening.addFolder(…)` scans only what was added and joins it as `addPhotos` does; what those two share becomes one function.
- `withPeople` runs once, in `Workspace.tsx`, on the raw scan, whose name says that it is raw. `PhotoDates.tsx` stays as it is.
- `withPhotos` on late photos for these trips too, once photos were added; not at opening.
- Restore, start fresh and relink treat names as the design says.
- Leaving the trip while copying asks first.
- All words are those of the design. The row of people is there only when someone is named. Its choice is not saved.

E2E with Chromium's private file system behind `showDirectoryPicker`, as it can really be written: add, copy, close, open again, the
same folder once more, cancel; a read-only trip; naming a folder inside; clocks; 320, 390 and 1440 pixels.

## Task 5: Trips kept in the browser

Files: modify `src/platform/copyPhotos.ts`, `src/ui/App.tsx`, `src/ui/AddSomeone.tsx`; tests beside theirs.

`copyPhotos` takes `into?: string`, put before each name it keeps; what an incomplete copy notes of names goes by the name alone.

## Task 6: Words and the whole

README (what the app writes, and the new steps), screenshots looked at in light and dark, `npx tsc -b`, all unit and browser tests.
