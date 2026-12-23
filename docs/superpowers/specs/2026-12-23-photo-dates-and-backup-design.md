# Photos with no date, and work kept only in the browser

## Why

Research on 2026-12-23 found two faults in the live app. Photos with no date in their data, which includes most photos
sent by WhatsApp, can't be picked and are left out of the built book unless added one at a time. And Safari can delete
what a site has stored after seven days of browser use without a visit: the app's autosave, earlier versions and uploaded
stickers, with no warning. The owner asked for both to be fixed.

## Goals

- Photos friends sent can be picked and laid out on the right day, with little work.
- A date the app guessed can always be told from a camera's date, and changed.
- A person whose only copy of a book is in the browser knows it, and knows what to press.

## Anti-goals

- A wrong guess adds days to the trip, changes its dates or its day numbers by itself.
- A saved book looks different, or its pages change, just because it was opened. `version: 1` stays, and today's live
  app can still open the file.
- Made-up times: no time of day, sunrise, flight or map order is worked out from a photo whose time isn't known.
- Nagging.

## Part 1: dates

**From the file name.** A photo with no date in its data gets one from its name when the name holds a real one:
- names from cameras, phones and screenshots with a time: `IMG_20241105_102345`, `PXL_20241105_102345678`,
  `Screenshot_20241105-102345`, `signal-2024-11-05-102345`, `photo_2024-11-05_10-23-45`,
  `WhatsApp Image 2024-11-05 at 10.23.45` (also with AM or PM);
- names with a day only: `IMG-20241105-WA0003`, `2024-11-05 beach`.
Numbers that only look like a date are not used: it must be a real day, from 1990 to tomorrow, and stand by itself.

**Only a camera's own name is sure.** (Changed after the review: first every name but a chat's was sure, and a scan or a
foreign screenshot made the trip longer.) Sure are the known shapes with a time: `IMG`, `MVIMG`, `DSC`, `P`, `WP` and
`C360` names, or a bare date and time and nothing else. Every other name is a guess, `2024-11-05 beach` too: it may say
when a photo was sent, scanned or saved. Its time is not used, except a screenshot's, or that of a bare date and time with
something added. Pixel's `PXL_` names are guesses without a time, as they are in world time.
A guess counts by itself only when it falls between the first and last day known from the photos' own data or camera names,
or when the photo is already picked, so that one camera photo added to a book of chat photos doesn't take its days away.
Outside that, the photo stays under "No date", with the guess offered. With no such days at all, all guesses count.
A photo dated by its name alone changes the book's dates only when it is picked. The rebuild question says how many
picked photos have no date.
**Auto-pick.** A photo named by a chat app is taken for a screenshot by its shape only when it is tall and upright, never
for being 16:9. Other photos without a camera are judged as before.

**By hand.** On the Pick screen the "No date" photos can be selected, one or many, and put on a day: a list of the trip's
days ("Day 3 · 7 Nov 2024") or another date. A guessed or hand-set date can be changed or taken away the same way.
A date from the camera's own data can't (that is what Camera clocks is for). It is one undo step, and photos put on a day
by hand are picked. Hand-set dates are saved in the book by photo, follow a photo that is renamed or moved, and win over a
guess. A renamed photo without a date of its own is found again by its exact size, when that fits one photo and one file.

**Shown.** A guessed photo carries a small mark and words, "Date from the file name"; a hand-set one, "Date set by you".

**Without a time**, a photo goes after the day's timed photos, in name order. It counts for its day's pictures, captions
and place, but not for anything that needs a time.

**Existing books** keep their pages, picks and day numbers on opening. Newly dated photos are simply there to pick; the
layout changes only on a rebuild, as today. Moving the photos-per-day slider picks from them too.

## Part 2: work kept only in the browser

- The app asks the browser to keep its storage (`navigator.storage.persist`) once, when a book is built or continued, by
  a click. A refusal or a browser without it changes nothing else.
- **When Save downloads a file** (the folder is read-only, as in Firefox and Safari), the state by the Save button says
  what is true: "Not backed up", "Downloaded today at 14:05", "Changed since your download".
- One line, on the first build and when a book is continued from the browser's copy, says: "This book is kept in your
  browser, which can clear it if you don't come back for a while. Press Save to download a copy." It has a Save button and
  can be closed. It comes back only when the book has changed and the last download is over three days old or there is none.
- Where Save writes into the trip folder (Chrome, Edge), nothing is added except that request; "Unsaved changes" already
  says it.
- When the last download was is remembered with the autosave, never in the book.
- The same wording in the README.

## Not here

Zip backups, a trips list and phone layouts belong to the separate "any device" design. This work must leave room for them:
one small module for asking to keep storage, that it can use too.

## Approaches considered

- Dates: only by hand (safe, but slow for 50 WhatsApp photos), or trusting every name (fast, but a photo sent weeks later
  adds a day to the trip). Chosen: use the name inside the trip, ask outside it.
- Backup: asking the browser alone (Safari may ignore it), or downloading a file by itself every few days (surprising).
  Chosen: ask, and say plainly.

## Left to the builder

Exact look of the marks and the day chooser, within the app's style; where the effective dates are worked out (one place).
