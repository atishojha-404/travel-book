# All pages: see, move and copy pages

## Why

The app lays the book out by itself. Afterwards people want another order: a page earlier, a day's best photo at the
end, the same page twice. Today a page can only be added after the current ones or deleted, one at a time, and there
is no place to see the whole book. Other book makers have a page view.

## What the person sees

**All pages** (in the editor's toolbar; on phones and tablets in the **Page** drawer) opens the whole book over the
screen, as small pages in the spreads they are printed in: the cover alone on the right, then pairs, the back alone.
It opens at the page one was on. Smaller and Larger change how many fit.

- **Press a page** to go to it in the editor. **Close** goes back to the page one came from, wherever it is now.
- **Under each page** is a tick with its number. Ticked pages are moved, copied and deleted together. Shift, or
  **Those between**, ticks a run.
- **Drag** a page, or any of the ticked ones, with the mouse, or with a finger after holding it a moment. A thick
  line shows where it will land, and words say it: "Lands after page 8". Near the top or bottom the book scrolls.
- **Buttons** for the ticked pages: Move earlier, Move later, Move to…, Duplicate, Add page (after them), Delete.
- **Keys**: arrows go from page to page, Enter opens, Space ticks, Shift + arrows tick a run, Alt (or Ctrl) + arrows
  move, Delete asks to delete, Ctrl/Cmd + Z takes back.
- Every one of these is one undo step; Undo and Redo are in the view.
- A line at the bottom says what was done ("Page 12 is now page 5"), or why something can't be. Screen readers hear it.
- The first page of each day carries a small "Day 3".

## Rules

**What stays.** Cover, crew, dedication and back never move, and nothing lands before the last of the first three or
after the back. A page added before them long ago (Add page on the cover) can be moved out, not in. Blank notes pages at
the end are the book's padding: "the end" is before them, but one of them can be moved to where it is wanted.

**Panoramas.** Both halves are ticked, moved, copied and deleted as one. Nothing lands between them. The blank page the
app puts before a pair to keep it on one spread belongs to it: it comes, goes, and is found again with the pair, and
can't be moved by itself (the view says so).

**Days.** `day` says which day a page is *about*, not where it is. So a moved page keeps it, with its heading, date line,
map and captions: all still true. What looks a day up (writing prompts, friends' notes, place names, travel pieces) goes
by that number, so it finds the page wherever it is. A chapter opener is a page like others. When an order no longer
follows the days, nothing is refused: the line says "The days are now out of order: Day 3 comes after Day 5. Each page
keeps its own heading and date.", and the top of the view keeps a short "not in day order" while it is so. The same when
a day's heading page no longer comes first of its day.

**Rebuild layout** puts the pages back in the order of the days. It already asks; its words now name the order too.

**Copies.** A duplicate has new ids for the page, its elements, its panorama and its prompt blocks, each mapped
together. What says where words came from (`said`, `noteBy`) stays: a language change rewrites both pages, and notes
sent again by a friend replace those on both. Copies go right after the last of the copied pages. Fixed pages and the
padding can't be copied.

**Sides.** A page that changes side has its contents shifted by the difference of the margins, as today (`keepSides`).
New: something as wide as the page, as it is turned and by the print check's tolerance, stays put: one that covers the
page slid off and left a white strip. Its width decides, not where it is: a shift can bring a wide photo to cover the
page, and by its place it would then not be shifted back. Copies are shifted from the side of their original.

**Padding.** The count goes back to a multiple of four as for Add and Delete, with the blank notes pages before the back.
A blank notes page moved to the end becomes one of these; the view says so and unticks it.

**A blank page before a panorama.** The app's own can't be deleted. One the person made can, with the panorama or alone;
alone, one of the app's takes its place where it is needed, and the view says so.

Nothing new is saved: `version: 1`, and older copies of the app open the book.

## How it is built

- `src/core/pageOrder.ts`: pure operations (`movePages`, `duplicatePages`, `deletePages`), where things may land, and
  the words about the order of days. They end in the same steps as `insertPageAfter` and `deletePage`.
- `src/ui/PagesView.tsx`: the view, on the kit's `Modal` like ChooseView; `src/ui/pagesLayout.ts`: the arithmetic of the
  small pages and of where a drag lands.
- Pages are placed by numbers, not by the browser, so only those in sight (and a little more) exist. They are drawn by
  `PageView`, the editor's renderer, a few per frame, on their paper first; a page that didn't change isn't drawn again.
  `drawQueue.ts` keeps a page until it is on the screen and tries again whatever is thrown.
- `pressGuard.ts`: what is left of the press that opens or closes the view (a double click's second half, a held key)
  does not reach what comes under it. Pick and ChooseView use it too, and have it stop a quick second Enter or Space.

## Edge cases

- Undo or Redo takes a ticked page away: it is no longer ticked. The page that has the focus stays drawn.
- A drag ends without a move on Escape, a second finger, or when the window loses it; letting go then does nothing.
- A drag that never left its place, or ends beside the page it was taken up by, changes nothing, ticks included.
- A move that changes nothing says so, and leaves no undo step.
- An older book whose cover photo's origin isn't recorded: a rebuild guesses it from the first trip photo, now of the
  first *day* rather than of the first page.
- Volumes: a volume is named by its lowest and highest day ("Days 1–9"), also when the days are mixed. Left as is.

## Left out

Lining up, selecting and copying things on a page (a later job); renaming or renumbering days; moving a page to another
day; dragging pages between books.

## Checking it

Random moves, copies and deletions over books with panoramas, fillers and padding: no element lost or doubled, fixed
pages in place, pairs whole and on one spread, a multiple of four, everything at the same place in its safe area, no new
print warnings, and undo gives back the very same books. Then the view by mouse, keys and finger, and its speed with
200 pages and 600 photos on a slowed phone.
