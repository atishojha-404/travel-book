# Line up, select and copy items

## Why

The app lays pages out by itself, and people then arrange some by hand. They can't make two photos line up by eye, can't
move a photo and its words together, and can't repeat on another page what they made on this one. Nor can they put a
sticker behind a photo: what was added last is always in front.

## What the person sees

**Lining up.** While something is dragged or resized it catches gently on the edges and middles of the other things on
the page, of the page and of its safe area, and where it stands at the same distance from two neighbours. Thin lines show
what it caught on, small bars the equal distances. **Line up** beside Guides (More, on phones) turns it off, and so does
holding Ctrl, Cmd or Alt during a drag. Arrow keys move by exactly 1 mm, or 5, as before.

**Several at once.** Shift or Ctrl + click adds a thing to the selection or takes it out. With the mouse a box can be drawn
on empty paper. By finger: **Select several**, then taps. Ctrl/Cmd + A takes everything on the page, Escape lets go.
From the keyboard: Tab to a thing, Enter or Space selects it, with Shift or Ctrl it is added. Dragging one of them, or the
arrow keys, moves all; Delete removes all.

**Arrange** (in the panel on a laptop, a button on phones and tablets):
- To front, To back, Forward, Backward
- for several: Line up left, middle, right, top, centre, bottom; Space evenly across or down (three or more)
- Copy, Cut, Paste, Duplicate, with Ctrl/Cmd + C, X and V.

A short line at the foot of the pages says what was done, or why it can't be; screen readers hear it, and how many are
selected.

## Rules

**One page.** A selection is on one page. Shift + click on the other page starts a new one there.

**By what is seen.** Lining up, spacing and catching go by the bounds of a thing as it is turned.

**Gentle.** The catch is 6 px of the screen, at most 3 mm, whatever the zoom. Edges catch on edges and middles on middles;
the middle of the page catches edges too. Two lines near each other share the room between them, a third each, so
there is always a free place between. A line the thing already stood on, or near, when the drag began holds it only from
half that distance until it has been left behind: so a photo that sits on a line can still be moved by half a millimetre.
A photo also catches on the bleed line, where one that fills the page has to end.
A resize that keeps the shape catches on the nearer of the two lines only.

**In front and behind.** The order is that of the list of elements, as always, so nothing new is saved. Forward and
Backward pass the next thing that *touches* it, as passing one elsewhere on the page would look like nothing had happened.
A photo's own tape goes with it. The photo across both pages stays behind everything. Until now a selected thing was
drawn in front while it was selected; it is now shown where it is, with its outline and handles on top.

**What a copy is.** A copy is the person's own thing. The app knows its own by their *role* (the title, a day's heading, a
friend's note, a crew face...) and rewrites, replaces or counts them by it; two of one role would be changed or removed
together. So a copy has a new id and no role:

| | A copy |
|---|---|
| Title, dates, day and chapter headings, day line, crew names, dedication, back cover lines | plain words as they read now. The headings' place in the page, "Put place names in headings", the order of days, Crew edits and personal copies go on using the originals alone. Words the app wrote and nobody changed still follow the book's language (`said` stays) |
| A friend's note | plain words: bringing the friend's file in again replaces the note, not the copy |
| Writing prompt and answer | plain words; an empty answer is not copied |
| Crew face | a round photo |
| Cover photo, back cover photos and barcode | an ordinary photo, tape or drawing; the cover's design and the tick boxes keep to theirs |
| Route maps, doodles, QR codes, travel pieces and journal cards, stamps, stickers | the same thing again |
| The photo across both pages | the whole photo on one page, in the same shape, as wide as the safe area. It can't be cut, moved, reordered or selected with others |

**Cut** takes things away as Delete does. Pasted on the same page, or on another of the same kind and day, they are the very
same again, roles and all, as long as they are not back already (by Undo, or because the app made a new one). A writing
prompt and its answer are so only on their own page, which they share.

**Where a paste lands.** On the page in use, in front, in the same place. If that would hide a thing of the same size (the
original, or an earlier copy), 5 mm further, on the side where it stays inside the safe area. On a page of the other side
it is shifted by the difference of the margins, by the rule of `keepSides`: what is as wide as the page stays. Something that
would be off the page (another page size since) is brought back onto it.

**The clipboard is the app's own.** It lives as long as the trip is open, through Pick, Crew and Export, and goes with it.
Nothing is read from or put on the system's. In text fields Ctrl + C, X, V and A are the browser's, and so is Ctrl + C while
words are marked.

**Fingers.** Nothing about them changes until Select several is pressed. Then a tap adds or takes out; swipes, zooming and
dragging the selected things stay the same. A tap on paper keeps the selection. Done ends it.

**A full page.** A page has at most 500 things, or the book could not be opened again; a paste that would pass that is refused.

Nothing new is saved in the book: `version: 1`, and older copies of the app open it. Whether Line up is on is
remembered in the browser.

## How it is built

- `core/snap.ts`: lines, catching and equal distances: pure arithmetic. The lines are worked out once as a drag begins.
- `core/arrange.ts`: moving, removing, ordering, lining up and spacing several, each one `Op`.
- `core/clipboard.ts`: what a copy is, and where it lands.
- `ui/Editor/dragStore.ts`: what a drag shows meanwhile (the guide lines, how far a group has gone), outside React's state,
  so that a move draws only what moves.
- `ui/Editor/useArrange.ts`: the commands and their words; `ArrangeFields.tsx`: their buttons; `SeveralBar.tsx`: the bar on
  phones; `useLassoDrag.ts`: the box drawn on paper; `PageMarks.tsx`: what is drawn of it and of the guide lines. What was
  copied is kept by the Workspace, which is made anew for each trip.

## Edge cases

- Undo takes a selected thing away: it is no longer selected.
- A second finger, a pen, or Escape ends a group's drag or a box, and nothing moves.
- Pressing one of several and letting go without moving selects that one alone.
- A deleted sticker or photo file: a sticker the person uploaded comes with its entry if Undo took that away; a photo the
  book no longer knows is not pasted.
- Turning the page or opening All pages lets go of the selection, not of what was copied.

## Left out

Resizing or turning several at once; groups that stay together; lining one thing up with the page by a button; matching
sizes; selecting over two pages; colour or frame for several; copying to another trip.
