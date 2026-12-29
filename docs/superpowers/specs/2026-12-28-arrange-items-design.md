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
A resize never takes the corner further than the catch from where the hand has it: a line just beside a flat or turned thing
may be centimetres away along its length, and then doesn't hold it. Two lines hold at once only within that distance; else,
and for a thing that keeps its shape, the one that moves the corner less.

**In front and behind.** The order is that of the list of elements, as always, so nothing new is saved. Forward and
Backward pass the next thing that *touches* it, as passing one elsewhere on the page would look like nothing had happened.
A photo's own tape goes with it. The photo across both pages stays behind everything. Until now a selected thing was
drawn in front while it was selected; it is now shown where it is, with its outline and handles on top, during a drag too.

**Behind the app's things.** What was put behind them stays there wherever the app makes them anew: a friend's copy of the
dedication, Refill the back cover, the crew and dedication pages after an edit, the photos of either cover in another design.
One rule (`core/stack.ts`): the app's things come in the app's order; each of the person's stays behind all it was behind, and
as near as that allows to what it was on; what nothing of the app's covered stays on top. A page nobody reordered comes out as
it did before. Two things to know: something put *between* two of the app's whose own order was changed too may end behind both,
and a crew stamp the person reworded lies over the app's new one, as ever, unless it was moved from its place in the order.
The print check doesn't look for words that a photo covers, in the book or in a copy.

**Behind photos that are not there.** The front's photos leave with Plain, Pattern or Full photo. What was put behind them all
then goes behind the last line of words (the dates, or the title where there are none), above which the next photos come; so
it needs nothing saved, and still lies over the title. What was put *between* them, or between the cover photo and its tape,
stays above the words and is noted in the choice of cover (`between`: what, and on how many of the photos) until photos come
again; one brought to the front meanwhile stays in front. An older copy of the app drops the note. On the back, the first photos go above what lies behind the app's parts.

**The cover photo's tape** goes and moves with it. On a cover nobody reordered it is known by lying right after the photo.
An edit that ends that (another order, a cut, deleting the tape) notes its id on the photo (`tapeId`), so the photo and the
tape can be moved a little by hand after it. In a book reordered before there was a note it is known by lying just as the app
puts it, and is noted at the next move of either. A tape of the person's own stays where it is, also one put between the two
or in place of the app's. An older copy of the app keeps the note and doesn't look at it.

**The bar on a phone held sideways.** Delete and Done stay whole at its foot, in one place, and the other buttons scroll above
them. Shape comes only at the first touch, and used to push Delete under a finger that was on its way to Done. While there is
more to scroll to, a small arrow on the line above Delete says so (at 667x375 five buttons fill the bar exactly). It covers no
word there, takes no press, and goes at the end.

**What a press is on.** A selected thing under others can be dragged by its covered middle: a clear layer in front takes the
press. With Shift or Ctrl a press is on what is seen in front there, and while several are selected or being chosen that
layer takes none. Shift or Ctrl adds by a *click*; a drag begun so on a thing not selected moves that alone and freely.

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
same again, roles and all, as long as nothing has their role now that wasn't there when they were cut: by Undo, or because
the app made another, whatever that says or shows. That goes for the page, for a day for all of its pages, for a friend's
note for the whole book; a cover's photo also needs those it was laid out with. Otherwise they are copies. A writing
prompt and its answer are so only on their own page, which they share.

**What was copied is pasted as of now.** The app's own words come in the book's present language, and a cut title with the
book's present name.

**The crew stamp** has no role; the app knows it by its record or its first word. A copy's id ends in `.copy`, which tells the two
apart in any order. Older copies of the app take it for an id like any other.

**Where a paste lands.** On the page in use, in front, in the same place. If that would hide a thing of the same size (the
original, or an earlier copy), 5 mm further, on the side where it stays inside the safe area. On a page of the other side
it is shifted by the difference of the margins, by the rule of `keepSides`: what is as wide as the page stays. Something that
would be off the page (another page size since) is brought back onto it.

**The clipboard is the app's own.** It lives as long as the trip is open, through Pick, Crew and Export, and goes with it.
Nothing is read from or put on the system's. In text fields Ctrl + C, X, V and A are the browser's, and so is Ctrl + C while
words are marked; what was marked before something was selected, or in a dialog, no longer is. The keys go by the letter, and where the letters
are not Latin by the place of the key.

**Fingers.** Nothing about them changes until Select several is pressed. Then a tap adds or takes out; swipes, zooming and
dragging the selected things stay the same. A tap on paper keeps the selection. Done ends it.

**A full page.** A page has at most 500 things, or the book could not be opened again; a paste that would pass that is refused.

Of all this only two notes on a reordered cover are saved in the book: `version: 1`, and older copies of the app open it. Whether Line up is on is
remembered in the browser.

## How it is built

- `core/snap.ts`: lines, catching and equal distances: pure arithmetic. The lines are worked out once as a drag begins.
- `core/arrange.ts`: moving, removing, ordering, lining up and spacing several, each one `Op`.
- `core/clipboard.ts`: what a copy is, and where it lands.
- `core/stack.ts`: the order of a page whose own things the app makes anew.
- `core/coverTape.ts`: which tape on the front is the app's.
- `ui/Editor/dragStore.ts`: what a drag shows meanwhile (the guide lines, how far a group has gone), outside React's state,
  so that a move draws only what moves.
- `ui/Editor/useArrange.ts`: the commands and their words; `ArrangeFields.tsx`: their buttons; `SeveralBar.tsx`: the bar on
  phones; `MoreBelow.tsx`: its arrow held sideways; `useLassoDrag.ts`: the box drawn on paper; `PageMarks.tsx`: what is drawn of it and of the guide lines. What was
  copied is kept by the Workspace, which is made anew for each trip.

## Edge cases

- Undo takes a selected thing away: it is no longer selected.
- A second finger, a pen, or Escape ends a group's drag or a box, and nothing moves.
- Pressing one of several and letting go without moving selects that one alone.
- A deleted sticker or photo file: a sticker the person uploaded comes with its entry if Undo took that away; a photo the
  book no longer knows is not pasted.
- Turning the page or opening All pages lets go of the selection, not of what was copied.

## Known

- What was behind a cover photo that was deleted by itself is on top of the next one.
- On the back, what lay between two photos of a collage is behind them after a design without photos.
- On a crew page without the app's stamp, one the person put right after the title counts as the app's, reworded, and comes on top.
- The cover photo's tape stays behind at a change of design in a book where, before the app noted it (29 December 2026),
  something was put between the two *and* the photo was moved: nothing then tells it from a copy the person made.

## Left out

Resizing or turning several at once; groups that stay together; lining one thing up with the page by a button; matching
sizes; selecting over two pages; colour or frame for several; copying to another trip.
