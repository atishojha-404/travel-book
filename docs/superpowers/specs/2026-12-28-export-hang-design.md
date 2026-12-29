# An export that never gets past "Loading fonts and the PDF writer…"

## Why

The test of a withdrawn release failed now and then: Export stayed on "Loading fonts and the PDF writer…" for good, with
no error, and Cancel did nothing. The trace shows why the page waited: the request for the export worker's script never
got any answer. It was made while a new service worker was taking over from the old one.

## The cause

Found with probes that start workers and fetch files all the time while a new release takes over, on real builds.

- **Proved: Chrome can lose a request made in that moment.** It gets no answer and no error (watched for 30 s). The same
  request made again right afterwards is answered in a few milliseconds.
- **It is not the withdrawal.** An ordinary new release does it as well.
- **It is not our worker.** One of a few lines, which answers every request and does nothing else of note, does both of
  the following too.
- **Worker scripts** were lost only with a debugger attached to the service worker, as Playwright does: in 12 of 45
  take-overs of ours with nothing else attached, in none of over 400 without a debugger. This is what the test met.
- **Plain fetches** were lost without any debugger, on a busy computer: in 5 of 423 take-overs by an ordinary release of
  ours, and in 1 of 551 by the simple worker. All were made within about 13 ms before the page heard of the new worker.
  So people can meet it too, rarely.
- **Not proved:** where in Chrome it is lost, and whether `import()` is lost the same way; it goes the same way as a
  fetch, so it is taken to be. Firefox and Safari were not tried.

There is nothing to repair in our worker for this. Taking over at once is what lets a repaired worker reach everyone, so
that stays. The page must not wait for ever, whatever the reason.

## What changed

**Every part that is loaded late has a limit on its coming, never on its work** (`src/platform/latePart.ts`).

- **Workers** (photos of the export, thumbnails, the flipbook's PDF reader) say a first word when their script runs.
  Without it for 10 s the script is fetched, which shows whether it can be had and whether it moves; while it moves,
  nothing is given up. Then a second worker is made.
- **Files** (fonts, stickers, papers, pictures, places, the HEIC decoder, credits) are read piece by piece. With no
  answer for 10 s a file is asked for a second time, and the first to answer is taken. The first request goes on, as on a
  slow line it may only be waiting for its turn: an export asks for 8 fonts at once, and a server may send them one after
  another. Giving it up would cost it its place, and gain nothing.
- **How long nothing may come**, for a file or its next piece: 30 s where all files of the version are in the browser,
  else 3 minutes. What counts is that nothing comes for any part, not only for this one: on a poor line one file can take
  all of it while another gets nothing. The app's workers and other windows tell each other when something comes. Of the
  files that the service worker gets to keep nothing can be seen, so while the page has it do so the line counts as in
  use, and for a minute and a half after. That loading ends by itself after three tries without a file.
- **Scripts** (`import()`) can't be seen to move, and asking again joins the request that is lost. They have the same two
  limits, for all of their coming: alone on the line, 3 minutes is less than 4 kB a second for the largest part.
- **A file that breaks off** half-way is a lacking part too, however the browser words it, so no book is made with holes.
- What is given up is a lacking part, with the words there were for it: "Your book is safe: reload the page, then
  export again.", or that it needs internet. Only where there was no answer though all files are in the browser it says to
  reload also without internet, as that is what helps.
- **Reload the page** is a button beside those words, only where they say so. It keeps the book first, as "Use it now" of a
  new version does, and does not reload when that fails. A book this window did not change is not written, as another
  window may have kept a newer one meanwhile; only one from a travelbook.json chosen by hand is, and only where there is
  no draft yet. Then the app opens as always, and once at the Export screen: a
  trip kept in the browser opens by itself; a folder has to be opened again by the person, who then presses Continue.
- **Cancel** ends the wait for any of them at once, and ends the export worker with the photo it is at.
- **Thumbnails:** when a part gave one photo no answer at all, those of its kind fail with it for a minute, rather than
  each waiting in its turn. A refused or broken download costs only the photos in work: the next one tries again.

**Two repairs in the service worker**, both proved earlier on real builds. An open page could lose its files:

- A store that took more than 4 s was passed over, and the server's 404 for a file of the older release was the answer.
  Now, on a 404, the store gets up to 20 s more.
- "One window left" was taken to be the one that asks. If that one had closed, the one left was the old page, and its
  files were deleted. Now the window left has to be the one that asked, by its id.

**The test** fails with the export's own words when there are any, instead of waiting two minutes for a download.

## What stays

- The service worker otherwise: its rules, messages, stores, name and address, and withdrawal.
- A lost `import()` costs a reload. The HEIC decoder can take the whole 3 minutes to be given up, as it is loaded in
  a worker, which can't look up whether everything is kept.
- Pictures and fonts that the browser itself loads for the screen are not watched.
- A sticker, paper or illustration of the app that the server answers with a 404 is still left out of the PDF. All are named
  in the result.
- The choices on the Export screen that are not part of the book (quality, copies) start anew after a reload.
