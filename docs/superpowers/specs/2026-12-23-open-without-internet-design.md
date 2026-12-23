# Open without internet, and install like an app

## Why

Photos and books stay on the device, but the page itself is loaded from the internet at every visit. On a trip, on a
plane or in the hills the app does not open at all. The owner picked this on 2026-12-23 from the research list. It
reverses the "installing to the Home Screen, or working offline" non-goal of the any-device design. The later phone page
for writing during a trip needs it.

## Goals

- After one visit with internet, the whole app works without it: opening a folder or a trip on the device, HEIC photos,
  place names, stickers, papers, every font, PDF export and the flipbook.
- It can be installed from the browser and then opens in its own window, on computers, Android and iPhone.
- A new version never breaks an open book, and never needs the person to clear anything.
- The person can see that the app is ready to use without internet.

## Anti-goals

- Someone stuck on an old version, or on a broken one that can't be repaired from our side.
- An open book reloaded, or a file missing in the middle of an export, because a new version came out.
- Anything loaded from or sent to another site; asking to send notifications; working in the background.
- Nagging people to install.
- Touching what other sites under the same address (`<owner>.github.io/...`) have stored.

## How it works

- **A service worker of our own**, no package. The build writes the list of every file the app is made of, with the
  SHA-256 of each and one version for the whole set. All of it is kept (about 12 MB, 6 MB to download), so nothing is missing
  later. License texts are kept too.
- **All or nothing.** A version is used only when every file is stored and matches its hash. A half-finished or mixed
  download (a new version going out at that moment, a lost connection) is thrown away or continued at the next visit, and
  the app goes on as before.
- **After start, not before.** It downloads when the app has started and is idle, so the first visit is no slower. With the
  browser's data saver on it waits for the person's press.
- **One version per window.** A window uses the files of the version it opened with, to the end. Old files are removed only
  when no window uses them.
- **New versions.** Looked for at each start and when the app comes back to view after an hour or more. When one is ready:
  - at a start, before a trip is opened, it is used at once, without a visible reload after someone has begun;
  - with a trip open, a small line says "A new version is ready" with **Use it now** (saves the book first, asks nothing if all is
    kept) and a close button. Otherwise it is used at the next start. The line that a book is only in the browser goes
    first; the two are never there together.
- **Repair.** Each version has a note that it has started, and another that its last start went well. When a kept
  version can't start, the next visit asks the internet for the page. Without internet, or on a slow line, it opens all
  the same if it ever started, as that start may only have been cut short; else the last other version that has started,
  which stays until a newer one has started. With no version known to work, the internet gets all the time it needs.
- **A server without the worker.** When the server answers but has no good `sw.js`, as after a plain revert, the next visit
  asks the internet first. Still, the feature is never reverted but withdrawn, and the workflow stops without `sw.js`.
- **Only our own page.** What the internet sends in place of a kept page has to be this app's page: a login page is not.
- **Withdrawal.** A build made with `WITHDRAW_OFFLINE=1` removes the worker and its files from everyone who visits, in case
  the whole idea has to be withdrawn. `0` or nothing is off; any other value stops the build.
- **Limits.** With always another window open, at most two old versions stay beside those known to be in use. A store that
  does not answer in a few seconds is passed over. A file that fails is tried twice more.
- **Room.** Where the app does not fit, it is not tried again for a day. A trip, photo, version, sticker or look that does
  not fit takes the room of the app's files, but only when it is really written and there is internet to load them again;
  choosing photos removes nothing. Without internet only the draft of the open book does. A write that waits for room is
  dropped once a newer one, or a deletion, has overtaken it.
- **A part that can't be loaded** without internet is said to need it, and the window is to be kept open; never to reload.
- **Tabs from before the first release** find fonts, stickers, papers and places at their old addresses, which the site
  serves as well for now.
- **Only our own names.** Stored files carry the app's own prefix and path; only those are ever removed.
- **No internet and never visited:** the browser's own message, as today. A failed first download is tried again later
  without a word.

## Installing

- A web app manifest: name, colours, standalone window, start page, icons made from today's mark (192, 512, a maskable one,
  and an Apple touch icon with a solid background).
- **Install app** on the start screen where the browser offers it (Chrome, Edge, Android). On iPhone and iPad a short
  hint instead: "To install: Share, then Add to Home Screen". Nothing where neither works, or when already installed.
- In its own window everything the browser gave for free is still there: a way back to the start screen, reload when a new version
  is ready, links to other sites opening in the browser.
- On iPhone an installed app keeps its own storage, separate from Safari's: trips made in Safari are not in it. The hint says
  so when there are trips on the device: back them up or install before making a book.

## What the person sees

- On the start screen one quiet line: "Ready to use without internet" once it is, or "Getting ready to work without
  internet…" while it downloads. With data saver: "Keep the app on this device (6 MB)" as a button.
- When there is no connection: "No internet. Everything still works." Links that need it (a QR code's address is only drawn, never
  opened) say so.
- README: what is stored, how to install, how to remove it.

## Checking it

- Browser tests on the production build, at the root and under `/travel-book/`: first visit, connection off, then the whole
  journey including HEIC, place names, PDF and flipbook; an update with a trip open and without; an interrupted download; a file
  that doesn't match; two windows on two versions; the withdrawal build; other sites' stored data left alone.
- The rest of the tests run as before. Development runs without the worker.
- Installing, and Safari's and Firefox's behaviour, are tried by the owner on real devices after release.

## Approaches considered

- Keep only what was used (smaller, but export or HEIC fails on the first try offline). Keep everything (chosen).
- Reload everyone at once on a new version (simple, but can lose work). One version per window (chosen).
- The Workbox package (well tested, but a new dependency and a download the owner hasn't approved). Our own small worker
  (chosen), kept short and tested hard.
