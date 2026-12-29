# Several folders in one book

Date: 2026-12-29. Number 6 of the additions in the research of 2026-12-23; the first of the bigger ones, built one by one.

## Why

On a group trip the good photos are on everyone's phone. One person makes the book, and friends hand over their photos:
a USB stick, a shared drive, a chat. Today the book has one folder. Whoever makes it has to copy everything together by
hand, can't see whose photo is whose, and two friends with the same phone share one clock correction, though only one
clock was wrong.

## What the person sees

**Adding.** On Pick stands "Add someone's photos". It asks for a name ("Ravi"; names from the crew are offered) and then
for their folder. Their photos are read and join the same days. A line says what came: "120 photos from Ravi. None are
picked yet." with the button "Pick the best again", which keeps every choice made by hand.

**Folders that are inside already.** Photos in folders inside the trip folder have always been found. When there are
such folders, the same place lists them ("Ravi, 120 photos"), and one can be said to be someone's.

**Whose is whose.** A row above the photos shows "Everyone", "Mine" and each name with its number; choosing one shows
only those photos. The name is in each photo's label, and in the view that goes through photos one by one.

**Picking.** On a day with room for it, each person with a good photo has at least one among the app's picks. Nothing
else about picking changes, and nothing at all in a book of one person.

**Clocks.** "Camera clocks" lists a camera once for each person: "Pixel 7", "Pixel 7 (Ravi)".

**The same photo twice.** An exact copy of a photo that is there already is set aside under "Other versions", as for
Google Photos today. A copy that a chat app made smaller is another file; the picking that avoids alike photos sees to it.

**Opening the book again.** Chrome and Edge remember added folders. If they may still be read, they open with the trip.
If not, a line says "Ravi's folder is not open, and 12 of its photos are in the book", with the button "Open it".
Safari and Firefox can't remember a folder, so there the person chooses it again. The book can be worked on meanwhile;
those photos show as missing. The same line is on Export before anything is made.

**Taking out.** A person's folder can be taken out while none of its photos are on a page; else it says how many are.

**Trips kept in the browser**, as on phones, have the same button. It asks for the name, then for photos (or a folder,
where the browser can choose one), and copies them in as "Add photos" does.

## Decisions

- **Added folders are read where they are, and only read.** The app asks for reading alone and never writes there. It
  goes on writing only to the first folder: travelbook.json, exports, stickers and versions.
- **The first folder stays the trip.** Its name and photos alone decide which draft and versions belong to it, so
  adding a friend never loses a book, nor does a friend's folder that is not there today.
- **A person here is a name on a folder**, not a crew member. The crew decides who gets a copy of the book; not everyone
  who sent photos wants one, and the other way round.
- **New photos are not picked by themselves**, as with "Add photos" today.

## How

- The book gets an optional list `folders: { id, path, name }[]`; without added folders nothing new is saved. `path` is
  how the photo's path begins: `Ravi//` for an added folder, `Ravi/` for one inside. No real path has `//`, so the two
  never meet. The name can be changed later, the path stays.
- The app before this one opens such a book, leaves the list out, and shows these photos as missing.
- `MediaItem.camera` of a photo of a named folder is the path and the camera, so every place that corrects clocks works
  as it is; only the label is worked out for people. Naming a folder inside carries over the correction its cameras had.
- The trip's `TripFolder` is wrapped: `getFile` of a path with an added folder's beginning asks that folder. All else
  goes to the first folder.
- Each added folder has a scan of its own (`scanFolder`), so Google's files beside its photos count too. Then photos of
  equal size in different folders are compared byte by byte; the later one gets `standIn`.
- Matching renamed photos (`relink`) works for each folder apart: a friend's photo is never taken for one of the trip's.
  What is found after the book was opened goes through `rewriteQuiet`, so undo knows it as well.
- `sharesPhotos` and `photosAllIn` look only at photos of the first folder.
- Folder handles are kept in a store of their own under the `id`, the newest 50. `queryPermission` tells whether a folder
  may be read; `requestPermission` needs a press, hence the button.
- In trips kept in the browser the photos are stored under the same `Ravi//` paths.
- Thumbnails are made by the same queue, and what is on the screen is drawn again when a folder is opened later.

## Approaches

1. **Read added folders where they are** (chosen). No copies, works with large folders, the app's promise about what it
   writes stays. Costs: they may have to be opened again.
2. **Copy friends' photos into the trip folder.** All in one place for good. But the app would write photos into the
   person's folder, which it promises never to do, it doubles the space, and only Chrome and Edge can.
3. **Copy them into the browser.** Works everywhere, but fills the browser's storage, which can be cleared, and hides
   where the photos are. It is right only for trips that are kept there anyway.

## Edge cases

- The folder chosen is the trip's own, holds it, or lies in it: the app says so and adds nothing. Where the browser can't
  tell, all its photos turn out to be there already, and it says that.
- No photos in the folder; the choice is called off; the name is empty or in use: said there, nothing added.
- A friend's folder that has a travelbook.json, exports or versions of its own: these are left alone and not read.
- The folder now chosen for "Open it" has none of the photos expected: it asks before using it.
- A folder on a drive that Chrome won't open: "Can't choose the folder? Open it read-only" as on the start screen.
- At most 20 folders, and the book's own limit on the number of photos.
- The trip is deleted in another window while photos are added: as for "Add photos".

## Left out

- Whose photo it is on the page, or a page for each person.
- Finding out by itself that a friend's clock is wrong.
- Several trips in one book: that is the year book, which can build on this.
- Editing one book on several devices.

## Tested by

Unit tests for paths, saving, relinking, clocks, picking and draft matching; browser tests for each kind of folder,
opening again with and without permission, a missing folder at export, and 320, 390 and 1440 pixels in light and dark.
The golden records must not change, as nothing changes in a book of one folder.
