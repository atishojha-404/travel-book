# Travel Book: personal copies

Date: 2026-12-14. Status: outline approved 2026-12-14; builder check done; this document is awaiting approval.

This is project 6 of 7 in the customisation work. Projects 1–5 are live: book look, photo frames and filters,
travel pieces, layouts and special pages, and doodles. The owner handed the design calls to Claude. Every decision
below marked **Call** is Claude's, and the owner can overturn it.

## Intent

The book is made once and printed once for each friend who was on the trip. Today the copies differ only on the
dedication page ("This copy belongs to Aisha" plus a note). Every friend gets the same cover. Idea 12 asked for
"a different cover photo or name for each friend's copy, which builds on the dedication pages". A friend
picking up their copy should see straight away that it is theirs: their favourite shot on the front, and their
name on it.

These promises still hold:

- The editor and the printed PDF match. Here that means the Crew screen preview matches the cover in that
  friend's PDF.
- Old books open and print exactly as before.
- Nothing leaves the computer.

## Goals

1. **A cover photo for each friend (optional).** On the Crew screen, each person has a "Cover photo for their
   copy" choice. It is either the book's own cover photo (the default) or a photo they pick from the trip.
2. **Their name on their cover.** Each friend's copy shows a short line, "Aisha's copy", on the cover. This is
   one setting for the whole book, **Put each friend's name on their cover**, and it is on by default.
3. **A preview.** The Crew screen shows the selected person's cover next to their dedication page preview.
4. **The plain copy is unchanged.** It keeps the book's cover exactly as it is in the editor.
5. **Both are made at export time**, the way the dedication page already is. The book in the editor is never
   copied or changed per friend.

## Non-goals

- A different title, cover design, cover style, colour or layout for each friend.
- Editing a friend's cover in the editor (moving the name, adding stickers to only their cover).
- A per-friend choice of whether their name appears. The setting covers the whole book.
- Changes to any page other than the cover and the dedication page.

## Anti-goals

- A friend's copy that looks broken: a name over a face, unreadable text on a photo, or a cropped-off name.
- An old book whose copies suddenly change when exported again. Old books have no per-friend cover photos, so
  only the name line is new, and the owner can turn it off.
- Cover edits the owner made by hand being lost in a friend's copy: their stickers, moved title, changed frame
  or filter must carry over.

## Approaches

- **A. Build each friend's cover at export time (picked).** Same mechanism as the dedication page: start from
  the book's cover, swap the photo, add the name. One cover to edit; friends' copies follow every later edit.
- **B. Store a separate, editable cover page per friend in the book.** Full control per copy, but the book
  multiplies covers, the editor needs a "whose cover" switch, and every later cover edit must be repeated for
  each friend. This works against "edit once, print many".
- **C. Name only, no photo choice.** Small, but drops half of idea 12.

## Design

### Data

- `CrewMember` gains `coverPhotoId?: string`: the id of a photo in `book.photos`. If it is absent, the friend's
  copy uses the book's cover photo.
- `Book` gains `copyNameOnCover?: boolean`. Absent means on. **Call:** the setting is saved on the book, not
  just held by the Export screen, so the Crew screen preview can show the same thing the export will make, and
  the choice survives a reload. It is written only when it is `false`, so books that never touch it save
  exactly as before.
- The saved format stays `version: 1`.
  - The reader accepts `coverPhotoId` as an optional string. If it names a photo not in `photos`, the reader
    drops it and the person loads without it, the same way an unknown `bgPhotoId` is dropped today. The
    rest of the person loads as usual.
  - The reader accepts `copyNameOnCover` as an optional boolean. Any other value fails the same way other
    damaged book fields do.
- **Relinking renamed or moved photos** (the remap in `serialize.ts`) must also remap `coverPhotoId`, the same
  way it remaps `facePhotoId`.

### Ops

- Setting or clearing a friend's cover photo goes through `applyCrew`, as every other crew edit does. It must not
  refresh the crew page, so `coverPhotoId` stays out of `visible()`, the same way `note` does. It is one undo
  step.
- `setCopyNameOnCover(on: boolean): Op`. It returns the same book when nothing changes. It is one undo step.

### Building a friend's cover

`coverForCopy(book, member): Page` is a pure function in `src/core/pdf/plan.ts`, next to `pagesForCopy`.
`pagesForCopy(book, member)` uses it for the cover page when `member` is not null. With `null` it returns the
pages exactly as today.

1. **Photo.** If `member.coverPhotoId` is set, is in `book.photos` and differs from the book's cover photo, apply
   the existing `setCoverPhoto(member.coverPhotoId)` op to the book and take its cover page. That op already:
   - swaps the background on a photo cover;
   - otherwise swaps the hero polaroid's photo with a full crop, keeping its frame, filter, caption, box and
     rotation;
   - otherwise (no hero on the cover) makes a hero in the design's spot.
   So the owner's cover edits carry over.
2. **Name.** If `copyNameOnCover !== false`, add one text element with the role `copy-name` and the text
   `` `${name}'s copy` ``, where `name` is the member's name trimmed.
   - **Call:** always `'s`, even after a final s ("James's copy"). This is simple, works for every name, and is
     accepted modern English.
   - **Call:** a name longer than 30 characters (code points) is cut to 29 and given "…".
   - **Font and colour.** They come from `text(book, box, …, 'copy-name', 22, {}, design)` with the cover's
     current design. In `roleDefault` and `sizeFactor`, `copy-name` behaves exactly like `dates`, including
     the "on cream" rule for covers.
     - **Call:** the name follows the design's default look, not a title the owner recoloured or re-fonted by
       hand. On a photo cover, copying a hand-picked dark title colour onto the band could make the name
       unreadable. The design default is always readable where the name sits.
   - **Fitting, measured with the app's existing estimate.** **Call:** the measure is
     `estimateTextHeightMm`, the same one the dedication note uses (it counts each letter as about 0.5 em).
     There is no real font measuring, so `coverForCopy` stays synchronous and free of the font and PDF code.
     The estimate is on the generous side, so a line it accepts fits in reality. The text "fits" when the
     estimate for the box's width is at most one line's height. The steps, in order:
     1. Start at the role's size and step down 1 pt at a time to 10 pt.
     2. If it still does not fit, keep stepping down to 7 pt.
     3. If it still does not fit at 7 pt, cut the name one code point at a time (adding "…") until it fits.
     The name never wraps onto a second line. On every page preset with the default margins, a 30-character
     name fits at 10 pt or more. The builder checks this with a test, and another test checks that the
     smallest custom trim with the widest margins still gives one line.
3. **Where the name goes.** **Call:** positions come from `coverSpots` and `layoutCover`'s sticker spots,
   never from where the owner has since dragged things. The name's spot stays where the design keeps it
   readable, even if the owner moved the title.
   - **Photo cover.** The name goes in a line right under the `coverSpots` dates spot. If the cover has no
     `dates` text element, it goes under the title spot instead. That keeps it inside the readable top band.
     The box is the safe box's width and at most 10 mm tall, ending 1 mm above the bottom of the band (fix wave); if that leaves less than one 7 pt line, the box is one 7 pt line ending there.
   - **Every other design** (kraft, cloth, illustrated). The name goes in a line at the bottom centre, between
     the two corner sticker spots, vertically centred on them.
     - The box runs from the right edge of the left sticker's spot plus 2 mm to the left edge of the right
       sticker's spot minus 2 mm, and is 12 mm tall.
     - If that box would be narrower than 40 mm (only on small custom trims), the name instead takes the
       safe box's full width in a 12 mm line just above the sticker spots.
     - It may sit over the bottom of the hero polaroid. That part of a polaroid is the white card or caption
       strip, so the name stays readable. This is the same "stuck over the edge" look the stickers already
       have.
   - The name goes last in the element list, so it draws on top.
4. The cover keeps its page id and everything else. Nothing is written back to the book.

### Crew screen

- Each person's row gets a **Cover photo** line under the face controls:
  - a small thumbnail of their cover photo, or of the book's cover photo with the hint "Same as the book";
  - **Choose cover photo**, which opens the same photo grid the face chooser uses (`PhotoGrid`, same items).
    Clicking a photo sets it and closes the grid, and focus returns to the button;
  - **Use the book's cover**, shown only when they have their own; it clears `coverPhotoId`.
  - **Call:** the grid offers only photos in `book.photos`. Items not in the book (videos, skipped files) are
    left out, so the chosen id always prints.
- The preview area shows the selected person's cover (`coverForCopy(book, active)`) beside the dedication
  preview, at the same scale, labelled "Their cover".
- A checkbox under the preview, **Put each friend's name on their cover**, sets `copyNameOnCover`. It is the
  same setting as on the Export screen.
- With no crew, nothing new shows.

### Export screen

- Under "One copy per crew member…", add the checkbox **Put each friend's name on their cover**, bound to
  `copyNameOnCover` through `setCopyNameOnCover`. It is disabled when per-person copies are off or there is no
  crew.
- Update the per-person label to "…each with their own dedication page and cover".
- **Call:** the checkbox is an undoable book edit, like the print margins on the same screen.

### PDF

`buildPdf` already draws `pagesForCopy(book, dedicateTo)`. It needs no new drawing code: the cover is ordinary
elements. A friend's chosen cover photo goes through the same photo loading, cache and "Photo missing" path as
every other photo. A missing one is listed in the export summary as usual.

## Constraints

- Saved format `version: 1`. No new required fields.
- The screen draws in `src/ui/render/*` and the PDF in `src/core/pdf/draw.ts`. They must match. The Crew preview
  uses `PageView` on the page that `coverForCopy` returns, so it shows the same elements the PDF draws.
- No network at run time. The CSP is self-only.
- Ops are pure `(b) => Book` and return the same book when nothing changes.
- Copy is in plain English, with UI labels exactly as written above.

## Testing (what must be proven)

- `coverForCopy`:
  - photo cover swaps the background;
  - a hero cover swaps the hero photo and keeps frame, filter, caption, box and rotation;
  - a cover with no hero gets one;
  - an unknown or same photo leaves the cover photo as it is;
  - the name is present or absent per the setting, with the right text and position per design;
  - a 30-character name fits one line at or above 10 pt on every preset with default margins, and the smallest custom trim with the widest margins still gives one line;
  - `null` returns the book's cover unchanged;
  - the book itself is never changed.
- Reading:
  - `coverPhotoId` is read, and an unknown one is dropped;
  - `copyNameOnCover` is read, and a non-boolean fails;
  - old books load with neither field;
  - relink remaps `coverPhotoId`.
- Ops: setting a cover photo leaves the crew page untouched and undoes in one step. `setCopyNameOnCover` makes
  no change when it is already at the given value.
- UI:
  - Crew screen: choose and clear a cover photo, the preview shows the friend's cover, the checkbox toggles;
  - Export screen: the checkbox state and disabled rules.
- E2E: export with two friends, one with their own cover photo. Each PDF's first page shows the right photo
  and name, and the plain copy shows no name.

## Left to the builder

- Component structure inside the Crew screen and the exact thumbnail size, as long as they match the face
  controls.
- Test file names.
