# Small known issues

Date: 2026-12-29. Asked for: "fix the small known issues". Faults known from earlier projects, put right in one release.
What each part does is written in the design it belongs to; this is the list, with the choices made.

## What changes for the person

**Trips and windows**
- "Your trips", "Change folder" and "Start screen" ask first while files are being made. Undoing the build no longer ends
  an export. Closing the browser tab still does, without a question.
- A trip deleted in one window is noticed in the others: they offer to download the book or to leave. Nothing is written
  back for a deleted trip.
- The keyboard focus has a place when copying starts, and after a trip is deleted.
- Videos after the point where the storage was full are counted in what was left out.
- On Android, "Add from files" stands beside "Add photos", which there opens the gallery only.

**Going through photos**
- A double click on "Undo last" takes back one choice, and Enter after it keeps the photo shown.
- A second quick press on a button that opens a question, or closes the view, does nothing to what comes then.
- A skipped photo whose date was taken away counts when it is kept again.

**Covers**
- The app's tape goes with its photo at a change of design, also when something lies between the two and the photo was
  moved. The photo notes its tape (`tapeId`) only when an edit parts them. The person's own tape is never taken.
- What lay between the photos of the front cover comes back there after designs without photos (`between`).
- On a phone held sideways a small arrow shows that the bar has more buttons.

**Export**
- It waits for as long as anything of the app still comes, and ends after 3 minutes in which nothing does.
- "Reload the page" is a button beside the words that say so, and leads back to Export.
- Papers and illustrations that could not be loaded are named in the result.

## Choices

- A reload never writes a book this window did not change. The first version did, and put an old window's book over newer
  work of another; found in review. A travelbook.json chosen by hand becomes the draft only where there is none, checked
  in the same transaction.
- Both new notes in a saved book are optional. The app before this one opens such books, and drops or ignores the notes.
- The service worker is not changed.

## Left

- A cover on which something was put between photo and tape and the photo moved, both before this release: the tape stays
  at a change of design, as nothing tells it from one the person made.
- The back cover's collage: what lay between two photos comes back behind them all.
- A travelbook.json chosen by hand, not changed, while the browser has an older draft: after a reload that draft is
  offered, and the file has to be chosen again.
- An unsaved edit in each of two windows: the later one is kept, as before.
- Not tried on real phones, nor in Safari and Firefox.
