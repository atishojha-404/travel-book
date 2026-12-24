# Booklet to print at home

Built from the owner's brief of 2026-12-24.

## Why

The usual home-made book is a stack of sheets, folded and stapled. It is cheap, and any printer or copy shop will do. It
fails for two reasons: the page count is no multiple of four, or the backs come out upside down. Today people have to
work it out in the print dialog of another program. The app knows the pages, so it can lay them out itself, and it can
show on one test sheet whether the printer does what was chosen.

## What the person sees

A card on Export, **Booklet to print at home**, after the print-shop export:

- **Paper**: A4, Letter, A3, Tabloid.
- **How your printer prints the backs**:
  - Both sides, flip on short edge (the usual one)
  - Both sides, flip on long edge (the backs are turned round for you)
  - One side at a time (you print the backs yourself), with "My printer needs the stack put back without turning it over"
- **What comes out**: "5 sheets of A4: 20 pages, 2 of them blank. Each page is 140 × 197 mm."
- Above 15 sheets in one fold, a warning, and **Split into N booklets**, each with a cover of its own.
- **Three or four steps** in plain words, for the choice made: print, fold, staple.
- **Make test sheet** and **Make booklet**, with progress, Cancel and the result, as the other exports have. Quality and
  copies are the ones chosen higher up on the screen.

## Decisions

**Folding order.** Sheet k (0 is the outermost) of n pages has page n−1−2k left and 2k right on its front, 2k+1 left and
n−2−2k right on its back. The file goes sheet by sheet from the outside in, front then back.

**The page on the paper.** A sheet lies on its side with the fold down its middle. Each page is scaled, its shape kept, to
fit half a sheet less 6.35 mm (a quarter inch, what most home printers can't print) at the top, bottom and outside. There is
**no margin at the fold**: the page touches it, so a panorama goes across without a gap; up and down it is centred.

**Edges.** Pages are cut off at their trim: no bleed, no crop marks. A full-page photo or a coloured paper ends in a clean
straight edge with white around it, the same on every page. White paper to the edge can't be had from a home printer, and a picture running
into the unprintable edge would be cut off unevenly. Who has a cutter can cut along the edge.

At the fold the left page is drawn 1 mm further, into its bleed, under the right one. Otherwise a viewer that
smooths edges shows a hairline of white down the middle of a panorama. (Some still tint that one pixel slightly at some zooms, from
the paper under the photo; there is no gap, and on paper it is the crease.)

**Blanks.** Added before the back cover, as in the other exports, so no page before them changes sides. A book without
a back cover gets them at its end instead: the other exports put them before the last page, which there may be half of a panorama.
"Blank" on screen counts every page with nothing on it, also those already in the book.

**Turning.**
- *Short edge*: both sides upright in the file. This is how every booklet program does it.
- *Long edge*: the whole back side is turned by 180°.
- *One side at a time*: two files, "1 fronts" and "2 backs", and one question: is the stack turned over before it goes back in, or does it go
  back as it lies? Which one is right depends on how the sheets come out and on which side of the paper the printer prints, so half
  of all printers need the one, half the other. Turned over, the first sheet is on top, and the backs come in the order of the fronts; as it lies the last
  sheet is on top, and they come the other way round. So the one tick box drives the order, the steps and the hint: the order can't be chosen apart from what is done with the stack.
  Backs that are upside down need no other file: the stack is turned half round before it goes in.
- Fronts and backs are written to the folder together, once both are made. A browser can't write two files at once; when the second one can't be written, the message says
  that the first is new already.
- The PDF also carries the wish (both sides, which edge, actual size) for the programs that heed it. The steps say it too.

**Test sheet.** One sheet made like a booklet of four pages, by the very same code, so it can't differ from the real one: big
numbers 1 to 4, "Fold here" and a line on the fold. Page 1 says how to look at it, pages 2 and 3 say which other choice to take when
they are upside down, page 4 shows a frame the size of the book's pages.

One side at a time it is two sheets, as one can't show whether the order is right. All the words are on the front page, one thing at a time, "the first that fits":
backs printed on top of the fronts, then upside down, then out of order. Upside-down backs also leave the numbers out of order, so
a cure for the order must not be met first. The words stand above and below a middle band that alone holds the numbers of the backs, so they can be read
when the backs were printed over them, either way up. The card says the first cure too. The tests follow the words themselves on a paper model of every
such printer, from every start (turned over or not, half round or not, ticked or not), and get to a right booklet in at most three cures.
The few printers that take their paper from under the pile need the backs printed in reverse order; the cure for the order says so to those who did as told.
The booklet's own step says to do just as with the test sheets that came out right, or the half turn would be forgotten.

**Thickness.** Office staplers take 15 to 25 sheets. The warning comes above 15 (60 pages). The split first offered is the smallest that leaves
no booklet above 15, as each adds a cover, a back and blanks; one that is above is marked. Splitting uses the existing volumes:
each is a whole booklet with cover, volume line and back, cut between days and never inside a panorama. Sections sewn into
one book are bookbinding, and are left out.

**Drawing.** Pages are drawn by the same code as in every other PDF, one at a time into the same document, then put on the sheet as
a form, and the loose page is dropped. Photos are in the file once. They are made for the size they are printed at: 300 (or 150) dpi on the paper, so an A4 page
at two thirds takes less memory than in the full-size book.

**Remembering.** Paper and turning are kept in the book, as the print-shop settings are: optional `homePrint`,
`version` stays 1, an older app ignores it, a bad value is dropped. Each change is one undo step. Splitting isn't kept, as for volumes.
Saved looks carry both to the next book, which is printed on the same printer; what that book already has set stays.

**Paper to start with.** Letter where the device's time zone is in a country that uses it, else A4. The browser's
language would say Letter for everyone who never changed "English (US)".

## Edge cases

- A one- or two-page book becomes one sheet. A book without pages: the buttons are off, as elsewhere.
- Landscape pages come out small (A4 landscape on A4: 142 × 101 mm); the size on screen says so. They still fold on their left side.
- No bleed in the book (0 mm): the 1 mm under the fold is left out.
- One thing runs at a time: while a booklet is made, the other exports are off, and the other way round.

## Left out

Pushing inner pages towards the fold to make up for the paper's thickness (nothing is trimmed, so nothing is lost), booklets for
other foldings, print-shop names, album files, printing from the page itself (browsers can't set the flip).
