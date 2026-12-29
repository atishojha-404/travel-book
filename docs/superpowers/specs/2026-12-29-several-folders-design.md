# Several folders in one book

Date: 2026-12-29. Number 6 of the additions in the research of 2026-12-23; the first of the bigger ones, built one by one.

## Why

On a group trip the good photos are on everyone's phone. One person makes the book, and friends hand over their photos:
a USB stick, a shared drive, a chat. Today that person has to copy everything together by hand, can't see whose photo is
whose, and two friends with the same phone share one clock correction, though only one clock was wrong.

## What the person sees

**Adding.** On Pick stands "Add someone's photos". It asks for a name ("Ravi"; names from the crew are offered) and for
their folder. The app reads the photos there, and then says what it found and what it would do:

> 134 photos are from the days of your trip, 14 of them without a date. 1,266 are from other days.
> They are copied into "Goa 2024/Ravi" (480 MB). Ravi's own folder is not changed.
> [Copy these 134]  [Copy all 1,400 (6 GB)]  [Cancel]

After that the photos are the trip's, and Ravi's folder or stick is not needed any more. A line says what came: "134 photos
from Ravi. None are picked yet." with the button "Pick the best again", which keeps every choice made by hand.

**Folders that are inside already.** Photos in folders inside the trip folder have always been found. The same place
lists such folders ("Ravi, 120 photos"), and one can be named as someone's. Someone who presses "Add someone's photos"
and chooses such a folder is offered just that: "This folder is already in your trip. Show its 120 photos as Ravi's?"

**Whose is whose.** A row above the photos shows "Everyone", "The others" for photos without a name, and each person with
their number; choosing one shows only those photos. The name is in each photo's label, and in the view that goes through
photos one by one.

**Picking.** On a day with room for it, each person with a good photo has at least one among the app's picks.

**Clocks.** "Camera clocks" lists a camera once for each person: "Pixel 7", "Pixel 7 (Ravi)".

**The same photo twice.** An exact copy of a photo that is in the trip is not copied again: "3 were there already".

**A trip opened read-only** (Safari, Firefox, some drives): the app can't copy into it. The button says how to do it by hand:
copy Ravi's folder into "Goa 2024", open the trip again, and name the folder here.

**Trips kept in the browser**, as on phones: the button asks for the name and then for photos, or a folder where the browser
can choose one, and copies them in as "Add photos" does.

## Decisions

- **Friends' photos are copied into the trip folder.** This changes a rule of the app: until now it wrote only
  travelbook.json, exports, stickers and versions. Now it also writes photos, but only when the person presses "Copy", only
  into the folder named on that button, and never over or in place of a file that is there. It deletes no photo.
- **Only the trip's days are offered first,** with one day before and after, as friends hand over whole camera folders.
  When the trip has no dated photos, all are offered.
- **A person here is a name on a folder**, not a crew member. The crew decides who gets a copy of the book.
- **New photos are not picked by themselves**, as with "Add photos" today.
- **The names are a fact about the trip**, like the photos: they reach every undo step and the draft at once, and a
  restored version keeps those the book has now. A name is changed or taken away where it was given, not by Undo. The
  photos stay.

## How

- The book gets an optional list `folders: { path, name }[]`, with `path` such as `Ravi/`; at most 20, no path twice, each
  entry checked on reading. Without names nothing new is saved. The app before this one opens such a book with every photo
  in place, and only drops the names.
- Adding and naming go through `applyThroughout`, so an unedited book is autosaved too.
- One pure function of the scanned photos and `folders` puts the path before the camera's name, before `datedItems` in every
  place that uses it. The longest path wins, a photo without a camera stays so, and without names the list is returned as
  it is. Naming a folder copies the corrections its cameras had. Only the label is worked out for people.
- The trip folder gets a second way to write, `addPhoto`, apart from `writeFile` and its rule, which stays as strict as it is.
  It takes photos, and Google's small files beside them, only below a new folder of the app's own or one the person named.
  It looks for the name first, whatever its case, and gives a number to one that is taken by another photo.
- The folder's name is made from the person's: without characters that Windows or macOS refuse, no dot in front, not a name
  the app uses, and with a number when it is taken ("Ravi 2"). Folders inside the friend's folder are kept.
- The friend's folder is chosen with `mode: 'read'` and a picker id of its own, or read-only where Chrome refuses it. Its own
  travelbook.json, exports, stickers and versions, hidden files and videos are not copied.
- A photo is known to be there already by size and then by its bytes, only against photos of the trip.
- Files are written one at a time and each is complete or not there. Cancel, a pulled stick or a full disk keep what was
  copied, and the line says how many; adding the same folder again copies the rest.
- Once copied, the new photos are scanned and join as those of "Add photos" do. While the trip is open its draft stays under
  its key; the next opening finds it by the folder's name, as after adding photos by hand.
- The picking rule is in `pickerOf`, so everything that works out picks shares it. It runs only on a day whose free and
  kept photos, without the alike ones, are from two or more people. For each person without any, in the order of the list,
  their best photo takes the place of the poorest app pick of someone who has more than one.
- In trips kept in the browser the photos are stored under `Ravi/…` paths, with the same rules for the folder's name.

## Approaches

1. **Copy into the trip folder** (chosen). All is in one place: the stick can go back, the folder can be moved to another
   computer or a backup, and nothing needs opening again. Costs: the space, and the app writes photos.
2. **Read friends' folders where they are.** This was the first design. No copies, but checked against the code and real use it
   went wrong often: a stick given back means grey boxes in print; Safari and Firefox need every folder chosen again each
   day; and rebuilding while one is closed drops that friend from the book.
3. **Only name folders that are inside.** Simplest, and part of this design, but leaves all copying to the person.

## Edge cases

- The folder chosen is the trip's own or holds it: said, and nothing is added.
- No photos in it, none from the trip's days, or all there already: said.
- The name is empty, or already someone's: with a name in use, "Add to Ravi's photos?" and they go into the same folder.
- Photos that can't be read are left out and named. The book's limit on photos is checked before copying.
- An export that runs goes on; adding waits for a save that runs.
- The trip is deleted in another window meanwhile (browser trips): as for "Add photos".

## Left out

- Whose photo it is on the page, or a page for each person.
- Finding out by itself that a friend's clock is wrong. The days found are shown, so a wrong year is seen.
- Deleting photos from the trip folder.
- Several trips in one book: that is the year book, which can build on this.

## Tested by

Unit tests for names of folders, the rule on writing (never over a file, never outside), copying cut short, saving,
clocks, picking and draft matching. Browser tests with a writable folder, a read-only one and a trip kept in the browser,
closing and opening again, and 320, 390 and 1440 pixels in light and dark. The golden records must not change.
