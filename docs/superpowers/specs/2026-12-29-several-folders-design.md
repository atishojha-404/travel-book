# Several folders in one book

Date: 2026-12-29. Number 6 of the additions in the research of 2026-12-23; the first of the bigger ones, built one by one.

## Why

On a group trip the good photos are on everyone's phone. One person makes the book, and friends hand over their photos:
a USB stick, a shared drive, a chat. Today that person has to copy everything together by hand, can't see whose photo is
whose, and two friends with the same phone share one clock correction, though only one clock was wrong.

## What the person sees

**Adding.** On Pick stands "Add someone's photos". It asks for a name ("Ravi"; names from the crew are offered) and for
their folder. The app reads the photos there, and then says what it found and what it would do:

> Ravi's folder has 1,400 photos, from 3 Mar 2021 to 9 Nov 2024. 120 are from the days of your trip (4 to 9 Nov, and a
> day before and after). 14 have no date.
> They are copied into "Goa 2024/Ravi" (480 MB). Ravi's own folder is not changed.
> [ ] Also the 14 without a date
> [Copy the 120]  [Copy all 1,400 (6 GB)]  [Cancel]

When none are from the trip's days it shows both ranges and adds: "If Ravi's camera had the wrong date, copy all and correct
it under Camera clocks." Those without a date can then be copied alone too, as the others may be in the trip already.

After that the photos are the trip's, and Ravi's folder or stick is not needed any more. A line says what came: "120 photos
from Ravi. None are picked yet." with the button "Pick the best again", which keeps every choice made by hand.

**Folders that are inside already.** Photos in folders inside the trip folder have always been found. The same place
lists such folders ("Ravi, 120 photos"), and one can be named as someone's. Someone who presses "Add someone's photos"
and chooses such a folder is offered just that: "This folder is already in your trip. Show its 120 photos as Ravi's?"

**Whose is whose.** A row above the photos shows "Everyone", each person with their number, and last "No name"; choosing one shows only those photos. The name is in each photo's label, and in the view that goes through
photos one by one.

**Picking.** On a day with room for it, each person with a good photo has at least one among the app's picks.

**Clocks.** "Camera clocks" lists a camera once for each person: "Pixel 7", "Pixel 7 (Ravi)". A date that was wrong by days or
years is put right with "Wrong date?": it names the camera's first photo and asks when that was taken.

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
- **In a book from before choices were noted, "Pick the best again" only adds.** Picks made by hand can't be told from the app's
  there, so all of them stay, and the line says that, or that no day has room for more. The first decision or goal, or
  the picks it adds, would make the book look like a new one at the next opening. So the same edit notes on those picks that they are
  `unsure`. A noted pick stays at "Pick the best again", but not when the slider is moved, as before, which takes the note
  away; and it is still asked about when going through photos one by one. What the app added itself is not noted.
  Where the slider was is told by the app's own picks, and by the noted ones where there are no others or those fit several numbers.
  Picks are held against the photos the book had when they were made, not against a friend's that came later.
- **Nobody's days are moved by somebody else's camera.** The trip's days, by which a friend's photos are offered, are those of
  the owner's photos, and of all only when the owner's have none. A date in the name of a chat photo counts within the days of
  that person's own photos, and for a friend's also within the owner's.
- **The names are a fact about the trip**, like the photos: they reach every undo step and the draft at once, and a
  restored version keeps those the book has now. A name is changed or taken away where it was given, not by Undo. The
  photos stay.

## How

- The book gets an optional list `folders: { path, name }[]`, with `path` such as `Ravi/`; at most 20, no path twice, each
  entry checked on reading. Without names nothing new is saved. The app before this one opens such a book with every photo
  in place, but drops the names and doesn't know the corrections of named folders.
- Adding and naming go through `applyThroughout`, so an unedited book is autosaved too.
- One pure function of the scanned photos and `folders` puts the path before the camera's name, and notes the path as `from`
  on every photo below it, also those without a camera, as photos from chats are. It is used once, in Workspace, on the raw
  scan; the three calls of `datedItems` there use its result, and PhotoDates, which gets prepared photos, stays as it is. It
  leaves a photo that has `from` alone. The longest path wins; without names the list is returned as it is.
- **Clock corrections.** For a new folder the name is saved before the first photo is copied, no correction is copied, and
  the name goes again if nothing came. For a folder that is inside already, its cameras' corrections are copied once, never
  over one that exists. Taking a name away gives them up, and the person is told if days change by it; also without a
  correction, as chat photos then go by everyone's days. A friend's photos are
  matched to the trip's days without the owner's corrections.
- **Names that come and go.** Restoring a version puts the present names on it by the same function as for a folder inside.
  Start fresh keeps the names whose folders still have photos. When all photos found again from below a named path are now
  below one other path, and none are at the old one, the name and its corrections move there; else the notice says that no
  photos of Ravi were found. Photos in a named folder inside another count only for the inner one.
- The trip folder gets a second way to write, `addPhoto`, apart from `writeFile` and its rule, which stays as strict as it is.
  It takes photos, and Google's small files beside them, only below a new folder of the app's own or one the person named.
  In order: (1) one adding at a time over all windows, by a Web Lock; a second one says that photos are being added
  elsewhere. (2) The target is listed afresh and names are compared by `normalize('NFC').toLowerCase()`. (3) The source is
  opened and read before anything is made. (4) The exact name is asked for without `create`; only `NotFoundError` goes on.
  (5) The new file must be empty, and is opened with `mode: 'exclusive'` where that is known. (6) Its size is looked at again
  before `close()`; no longer empty means abort, and the next number. (7) After it the size must be the source's.
  The browser has no "create only if new", so a tiny gap against other programs remains.
- On any error or cancel it aborts and never closes; the entry goes only if this call made it and it is still empty. So there
  is never a half photo. An empty one can stay only when the tab or computer stops; it counts as unfinished, is not
  scanned as a photo, and is filled the next time.
- Paths are compared with accents written either way, as some drives give "José" back in another form than it was written in.
- A draft is found again also when copying into an empty trip was cut off (it has a name, and photos are in that folder), and
  when a friend's folder is gone but the trip's own photos are there.
- **Google's small files stay with their photos.** When a photo that has one meets another photo of its name, that whole folder of the
  friend's goes into a new subfolder with its names unchanged ("Ravi/Goa 2/"); the one that has its photos already is
  used when it is added again. Only photos without a small file are given numbers.
- The folder's name is made from the person's: without characters that Windows or macOS refuse, no dot in front, not a name
  the app uses, and with a number when it is taken ("Ravi 2"). Folders inside the friend's folder are kept.
- The friend's folder is chosen with `mode: 'read'` and a picker id of its own, or read-only where Chrome refuses it. Hidden
  files and videos are not copied, nor, when it is a trip of this app (it has a travelbook.json), its exports, stickers and versions.
- A photo is known to be there already by size and then by its bytes, only against photos of the trip.
- Cancel, a pulled stick or a full disk keep what was copied, and the line says how many; adding the same folder again copies
  the rest. Leaving the trip while copying asks first, and stops it.
- Once copied, everything below the person's folder is scanned, with Google's small files and videos, and takes the place of what was known
  below it; only new photos get thumbnails. The book learns of them (`withPhotos`), else a day or a decision given to one would
  be lost. While the trip is open its draft stays under
  its key; the next opening finds it by the folder's name, as after adding photos by hand.
- The picking rule is in `pickerOf`, so everything that works out picks shares it. It runs only on a day whose free and
  kept photos, without the alike ones, are from two or more people. For each person without any, in the order of the list,
  their best photo takes the place of the poorest app pick of someone who has more than one. `perDayOf` and `untracked` try
  the picks without the rule, with today's names, and with only the first of them, as they were given one after another; they
  are not worked out again after adding. Picks made with a name that was taken away since can't be told: the slider may then start
  at a slightly wrong number, and the hint about picks changed by hand may show without need. No pick is changed by it.
- In trips kept in the browser `copyPhotos` gets the folder as an option and puts it before the cleaned name. What an
  incomplete copy notes of photos goes by the part after the last slash.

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
- A person's folder made by hand has a name the app may not write to, such as "Ravi: phone": said at once, with a name to give it.
- Naming a folder that is inside changes the day of a chat photo: the number is said.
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
