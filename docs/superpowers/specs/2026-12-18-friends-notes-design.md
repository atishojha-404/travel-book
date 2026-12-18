# Friends' notes files — design

Roadmap 2, project 11 (idea #5 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-18.
The owner said "you make the calls"; every *(Call)* below is mine.

## Why

A trip book is shared memory, but only the owner can write in it. Friends who were there remember different things.
The app has no server and no accounts, so the friend's side has to be a file: they write in their own browser,
offline, and send the file back.

## Goals

- From the crew screen, the owner saves a notes file for one crew member.
- The friend opens it in any browser, writes a note per day and an "Anything else" note, saves, reopens to continue,
  and sends the saved file back.
- The owner brings the file in; each day's notes land on a friends' notes page after that day's pages, signed with
  the friend's name; "Anything else" notes land on one page near the end.

## Non-goals

- Photos in the notes file; friends editing anything but their own notes; merging two friends into one file;
  syncing, servers or accounts; friends who are not in the crew.

## Anti-goals

- Running anything from a returned file (it is untrusted: only data is read from it).
- Losing the owner's own writing: notes the owner edited, and any element the owner added, survive a re-import.
- A note landing on the wrong day.

## Design

### The notes file (owner → friend)

- Crew screen, per member: a "Notes file" button. It downloads `notes-for-<name>.html` (name made file-safe), built
  by a pure function from the book and the member.
- One self-contained HTML page: inline CSS and one inline script, no network, no external files. It shows the trip
  title and the friend's name, then one section per book day — `Day N · 3 Nov · Kathmandu` (place omitted when
  unknown) — each with a textarea, then an "Anything else" textarea, then a "Save my notes" button.
- Embedded data, in `<script type="application/json" id="tb-notes">`: `{ kind: "travel-book-notes", v: 1,
  memberId, memberName, title, days: [{ date, label }], notes: { [date]: string }, other: string }`. Every string
  put into the HTML is escaped, and the JSON block escapes `<` as `<`.
- "Save my notes" rebuilds the page with the current notes in the JSON block and the textareas, and downloads it as
  `notes-from-<name>.html`. Reopening that file shows the notes, so the friend can carry on. *(Call: one file goes
  both ways, so a friend never has to tell two files apart.)*
- Each textarea is capped at 2,000 characters.

### Bringing it in (friend → owner)

- Crew screen: "Add notes from a friend" opens a file picker (`.html`).
- The app reads the file as text, takes only the JSON from the `tb-notes` block, parses it and validates it strictly:
  `kind`, `v`, string fields, dates `YYYY-MM-DD`, each note a string trimmed and cut to 2,000 characters, at most one
  note per date. Nothing else in the file is used.
- `memberId` must match a crew member of the open book; otherwise the file is turned away: "This notes file is for
  another book or a crew member who has been removed." Notes for dates that are not days of the book go to the
  "Anything else" page, each prefixed with its date. *(Call.)*
- Success message: "Added Priya's notes: 5 days and a closing note."

### Where notes land

- A day's real date comes from the day's photos as travel pieces now do (`realDayDate` in `src/core/pieces.ts`,
  exported for reuse).
- A friends' notes page: a `content` page with `day` set to that day, the style's notes paper, a heading text
  (new role `friends-heading`, heading font, e.g. `Notes from friends · Day 3`) and one text per note (new role
  `friend-note`, body font, the note followed by a new line and `— Priya`). The note text element carries a new
  optional saved field `noteBy: <memberId>`.
- Notes stack top to bottom in the safe box under the heading, a 4 mm gap between them, starting at 14 pt and
  shrinking to no less than 10 pt so all of a day's notes fit; if they still don't fit, the rest go on a second
  friends' notes page for the same day. Notes are in crew order.
- The day's friends' notes page goes straight after the last page whose `day` is that day; the "Anything else" page
  (heading `Notes from friends`, no `day`) goes before the back cover and its padding. Pages are inserted with the
  existing page machinery so sides stay right (`keepSides`).

### Bringing the same friend in again

- First every `friend-note` element whose `noteBy` is that member is removed. Then their new notes are added as
  above. A friends' notes page left with only its heading is removed.
- Editing a note's text in the editor drops its `noteBy`, so it becomes the owner's and is never removed by an
  import. *(Call.)*
- The friends' notes page that receives the new notes is the day's existing one when there is one (notes are added
  under its lowest element, shrinking as above); a new page is made only when there is none or it is full.

### Saving

- Saved format stays `version: 1`. New text roles `friends-heading`, `friend-note`; new optional text field
  `noteBy` (string), validated in `serialize.ts`.
- Restyling: `friend-note` uses the body font, `friends-heading` the heading font (`styles.ts`).

## Left to the builder

File and helper names (e.g. `src/core/friendNotes.ts` with `notesFileHtml`, `readNotesFile`, `addFriendNotes`), the
look of the friend's page (plain, readable, printable on a phone), the exact estimate used for "fits", and tests.

## Calls after the builder check

- **"Anything else" page placement:** inserted before the trailing run of blank notes pages (padding), then the book
  is re-padded, so no blank pages are left mid-book. A day's friends' notes page goes after the day's last page; when
  that page is half of a panorama pair, after the pair (as `insertIndex` already does).
- **Removing an emptied friends' notes page** goes through the existing delete path (`deletePage` or its rebuild), so
  sides and padding stay right. A page holding anything besides its heading (an owner's sticker, an edited note) is
  kept.
- **Only a text change drops `noteBy`,** inside `updateElement` itself (one place for the editor and the inspector).
  Moving, resizing, restyling or recolouring a note keeps it. The `friends-heading` text is kept as it is on re-import.
- **No re-stacking on re-import.** Remaining notes keep their sizes and places; new notes go under the lowest element,
  shrinking to fit, else onto a new friends' notes page for that day. Gaps left by removed notes stay.
- **Personal copies** include every friend's notes (they are ordinary content pages).
- **The notes file carries its own CSP** in a `<meta>`: `default-src 'none'; style-src 'unsafe-inline';
  script-src 'unsafe-inline'`. It is saved with `downloadBlob` (`src/platform/download.ts`). The app's own CSP is
  untouched.
- **Days without a real date** (no dated photos on their pages and none among the picks) are left out of the file.
  Book days are grouped by date, so two days never share one.
- **Volumes** are worked out from the page list at export, so inserted pages need nothing special.

## Calls after the final review (2026-12-18)

- **Rebuilding warns about friends' notes.** When the book holds any `friend-note`, both rebuild confirmations (Build
  and the page-size re-layout) add: `Friends' notes are removed too; bring their files in again afterwards.`
- **A file with no notes never changes the book.** It shows `This file has no notes yet, so nothing was changed.`
  and leaves that friend's earlier notes in place (the blank file the owner sent out has the same member id).
- **A note is forced onto a page only when that page was just made for it**; on an existing page with no room it
  goes to a new friends' notes page instead, so no note is ever placed outside the safe box.
- **Monospace body fonts** are measured at a wider character estimate (0.6 em) when fitting notes, so notes in the
  Vintage style do not spill past their boxes.
- The success message uses the crew member's current name.
- The friend's saved copy opens without the "Saved" message showing.
- **At most 20 notes for dates that are not book days** are taken from a file (the rest are dropped), so a hostile
  file cannot add dozens of pages.
