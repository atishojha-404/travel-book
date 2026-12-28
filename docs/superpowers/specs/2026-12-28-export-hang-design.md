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
- **Files** (fonts, stickers, papers, pictures, places, the HEIC decoder, credits) are read piece by piece. Nothing at
  all for 10 s, or nothing more for 30 s: asked for once more, then given up after 30 s without movement.
- **Scripts** (`import()`) can't be seen to move, and asking again joins the request that is lost. Where all files of the
  version are in the browser they are given up after 30 s; else after 3 minutes, which is less than 4 kB a second for the
  largest part.
- What is given up is a lacking part, with the words there were for it: "Your book is safe: reload the page, then
  export again.", or that it needs internet.
- **Cancel** ends the wait for any of them at once, and ends the export worker with the photo it is at.
- **Thumbnails:** when one photo waited for a part in vain, those of its kind fail with it for a minute, rather than each
  waiting in its turn.

**Two repairs in the service worker**, both proved earlier on real builds. An open page could lose its files:

- A store that took more than 4 s was passed over, and the server's 404 for a file of the older release was the answer.
  Now, on a 404, the store gets up to 20 s more.
- "One window left" was taken to be the one that asks. If that one had closed, the one left was the old page, and its
  files were deleted. Now the window left has to be the one that asked, by its id.

**The test** fails with the export's own words when there are any, instead of waiting two minutes for a download.

## What stays

- The service worker otherwise: its rules, messages, stores, name and address, and withdrawal.
- A lost `import()` costs a reload. HEIC's script in a worker can take the whole 3 minutes, as a worker can't look up
  whether everything is kept.
- Pictures and fonts that the browser itself loads for the screen are not watched.
- A sticker, paper or illustration of the app that the server answers with a 404 is still left out of the PDF; only the
  stickers are reported.
