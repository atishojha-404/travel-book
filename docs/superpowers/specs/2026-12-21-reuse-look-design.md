# Reuse a book's look for the next trip — design

Roadmap 2, project 16 (idea #10 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-21.

## Why

Someone who made one book has already chosen a style, cover, paper and frames they like. Today every new book
starts at Diary, 8-inch pages, polaroid frames and the style's own papers, and all of that has to be chosen again.
Starting the next trip from the last book's look saves that work and makes a shelf of books match.

## Goals

- Save a book's look under a name in this browser, and start a new book from it in one step.
- Take the look from another book's `travelbook.json` when no saved look exists (a new computer, a cleared browser).
- Apply a saved look to a book already built, without laying its pages out again.
- Keep a look's paper and frame choices through **Rebuild layout**.

## Non-goals

- A separate "look file" to share or download.
- Looks that ship with the app.
- Reusing anything that belongs to one trip: title, author, crew, dedication, cover photo, photos, captions,
  writing, stickers, pieces, special pages, each page's own layout.
- Moving a look between browsers other than through a book file.

## Anti-goals

- Changing a built book's page size, or laying its pages out again, when a look is applied.
- Taking anything but the look from another book's file (its photos, names or text never enter this book).
- Applying a look that cannot be undone or restored.

## Approaches considered

- **A. Saved looks in this browser.** One click to reuse; lost with the browser.
- **B. Look taken from another book's file.** Nothing to save ahead; needs the old folder.
- **C. Both (chosen).** Saved looks for the usual case, another book's file for a new computer.

## What a look is

```
Look = {
  theme: StyleId
  cover: { design: CoverDesign; illustration?: IllustrationId; clothColor?: string }
  trim: Book['trim']; bleed; safe; gutterSafe
  papers: Partial<Record<'content' | 'notes' | 'crew' | 'dedication', PaperPatch>>
  frame: FrameId | null        // most-used photo frame, null = the style's default
  filter: FilterId | null      // most-used filter, null = none
  printShop?: PrintShop
  copyNameOnCover?: boolean
}
```

Read from a book (`lookOf(book)`):

- `theme`, `trim`, margins, `printShop`, `copyNameOnCover`: as stored.
- `cover`: `currentCover(book)` and `book.cover.illustration`; `clothColor` is the cover page's `paperColor` when the
  design is cloth.
- `papers`: for each of the four kinds, the most common paper (`background` + `paperColor`, with `bgFade`) among
  the book's pages of that kind; pages with a `bgPhotoId` are skipped (a photo background belongs to its trip), and
  a kind with no such page is left out. A tie goes to the first page's paper.
- `frame`: the most common `frame` among photo elements, leaving out crew faces, cover-hero and back photos and
  panorama halves; a tie goes to the first in `FRAMES` order; no photos → null.
- `filter`: the most common filter among the same photos, counting "no filter" too; a tie goes to no filter.

## Saved looks

- Kept in the browser store `travel-book-looks` / `looks` (same idb-keyval pattern as earlier versions), as
  `{ id, name, savedAt, look }`. At most **20**; a 21st is refused with
  `You can keep 20 looks. Delete one to save this one.`
- A name is 1–60 characters, trimmed; the default is the book's title, else `My look`. Names need not be unique.
- If the store cannot be read or written (private mode, full), the save shows
  `Couldn't save the look: <reason>` and the lists show only "From another book's file…".

## Where it shows

### Book style panel (any book with pages)

A new **Looks** section at the bottom:

- **Save this look** — asks for a name (default as above), then saves. Message `Saved "<name>".`
- **Use a saved look** — a menu listing saved looks by name (newest first), then `From another book's file…`.
  Choosing one keeps a `before-look` version (`Before using a saved look`), then applies the look **without the page
  size or margins** and shows `Used "<name>". The page size stays at <preset label>; change it under Page size.`
  when the look's size differs; otherwise just `Used "<name>".`
- **Manage looks…** — a small dialog: each saved look with Rename and Delete (delete asks to confirm:
  `Delete the look "<name>"? Books that used it keep their look.`).

### Pick screen (before the first build)

While the book has no pages, above the Build book button:
`Start from a look: [<select>] [Use it]`, listing saved looks newest first and `From another book's file…`. Hidden
when there are no saved looks and the browser store failed (the file option alone is still offered as a plain
button `Use the look of another book…`). Using a look here applies **everything, page size and margins included**
(it is still only a setting before the build), and shows `Using "<name>".`

### From another book's file

A file picker for `.json`. The text goes through the existing project reading (`readProjectText` / `fromJson`) with
all its checks; a file that is not a Travel Book project shows `This isn't a Travel Book file.` Only `lookOf` of it
is used. Its name is the file's book title.

## Applying a look

`applyLook(look, { pageSize: boolean }): Op`, one undo step:

1. Style: `applyStyle(look.theme)` (it restyles text, tape and stamps as a style change does today).
2. Cover: `setCoverDesign(look.cover.design, { clothColor, illustration })`. A `photo` design on a book with no
   cover photo falls back to kraft, as building does.
3. Page size and margins: only when `pageSize` is true.
4. `printShop`, `copyNameOnCover`: set as in the look (missing → removed).
5. Papers: stored on the book as `book.pageLook.papers`, and applied now to every page of that kind that has no
   `bgPhotoId` (hero and photo-backed pages keep theirs).
6. Frame and filter: stored on the book as `book.pageLook.frame` / `filter`, and applied now with
   `setAllPhotoFrames` / `setAllPhotoFilters` (null frame → the style's default frame, `polaroid`).

### Building and rebuilding

`autoLayout` reads `book.pageLook` and, after laying out, applies its papers (to pages of those kinds without a
`bgPhotoId`), its frame and its filter the same way. So **Build book** after choosing a look, and every later
**Rebuild layout**, comes out in the look.

- Choosing a new style in the panel clears `pageLook.papers` (the new style's papers win), keeping frame and filter.
- Choosing **Use on all photos** for a frame or filter in the Inspector updates `pageLook.frame` / `filter`, and
  **Use on all <kind> pages** for paper updates `pageLook.papers[kind]`, so rebuilds keep the user's latest choice.

## Saving

- `Book` gains optional `pageLook?: { papers?: …; frame?: FrameId; filter?: FilterId | null }`, checked in
  `serialize.ts` like other optional fields (unknown kinds, frames or filters dropped). Older files load as before.
- `VersionReason` gains `before-look`, text `Before using a saved look`.

## Constraints

- Offline, no new dependencies, self-only CSP unchanged.
- Copy exactly as written above.
- Pure logic (`lookOf`, `applyLook`, `pageLook` in `autoLayout`, the store's planning) in `src/core/` or
  `src/platform/` with unit tests; the UI only calls it.
- One e2e test: save a look from a built book, start a new book in another folder, use the look before building,
  build, and see the style and frame carried over.

## Calls after the builder check

1. **The cover is stored on the book.** `book.cover` gains optional `clothColor` (`#rrggbb`). `applyLook` always
   sets `book.cover = { design, illustration?, clothColor? }` itself, so a look chosen before the first build keeps
   its cover; when a cover page exists it also runs `setCoverDesign`. `autoLayout` takes the cloth colour from
   `book.cover.clothColor`, else (older books) from the old cover page as today. `setCoverDesign` also records
   `clothColor` on `book.cover`.
2. **Frames and filters skip trip photos.** Applying a look's frame or filter (now, and in `autoLayout`) uses a
   look-specific op that leaves out crew faces, cover-hero and back photos and panorama halves, the same set
   `lookOf` counts. The Inspector's own **Use on all photos** keeps its current reach.
3. **A photo cover with no cover photo** becomes kraft, as building already does; `lookOf` records the design as it
   is. Illustration and cloth colour do nothing on kraft.
4. **Meaning of empty values.** In `pageLook`, a missing `frame` or `filter` means "leave as built"; `filter: null`
   means "no filter". A look read from a book with no counted photos has no frame or filter, so applying it changes
   neither. Papers never carry a `bgPhotoId`.
5. **Inspector buttons update `pageLook` in the same undo step**, through new combined ops; the existing ops stay as
   they are. "Use on all photos" with no filter stores `filter: null`. "Use on all <kind> pages" stores the paper
   without `bgPhotoId` (and stores nothing when the paper is a photo background).
6. **Rebuild** applies `pageLook` over whatever the old pages had; hand-set paper on single pages is lost on a
   rebuild as today (the rebuild already warns that edits on pages are lost).
7. **`lookOf` leaves out a kind whose paper equals the style's own** (`stylePaper(theme, kind)`), so a later style
   change still brings that style's paper.
8. **`before-look` versions** count like the other before-* versions (the 30 unnamed per trip).
9. **The e2e test** saves a look, then uses the page's "Change folder" to open a second trip folder in the same
   browser context, where the saved look is listed.

## Calls after the final review

1. A look whose papers are the style's own resets a target book's hand-set papers to that style's papers when
   applied (still not recorded in `pageLook`), so the book shown and a later rebuild agree.
2. A look never carries the typed spine width (`printShop.spineMm`): it is measured for one book's page count.
   Applying a look keeps the target book's own spine width.
3. A look from a book with no day photos keeps the target book's remembered frame and filter.
4. A look read from a book that has no pages yet takes its papers, frame and filter from that book's `pageLook`.

## Left to the builder

- File and function names beyond `lookOf`, `applyLook` and `pageLook`.
- How the name prompt and Manage looks dialog are laid out, following existing dialogs.
