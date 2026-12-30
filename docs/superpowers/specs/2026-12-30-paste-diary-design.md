# Pasting in a diary: design

From the research list of 2026-12-23 (step 7). The outline was approved by the owner on 2026-12-30; every *(Call)* is the
builder's own, as the owner asked.

## Why

Some people already wrote about their trip: in a notes app, in emails home, on a blog. Today they would have to copy it into
the book one day at a time. A touring cyclist who asked how to make a book from an online journal was told to do just that.
The app knows the trip's days, so it can do the sorting.

## Goals

- Paste a whole diary once; each day's words land on that day's writing pages, in the book's handwriting.
- Nothing goes into the book before the person has seen how it was split and where each part goes.
- Nothing is put on a wrong day without a date that says so, and no words are dropped unless the person leaves them out.

## Non-goals

Photos, bold or links in what is pasted; Word, PDF or web files; the Bikram Sambat calendar (such dates are not recognised,
the day can be chosen by hand); any AI; carrying writing over "Build again" (it warns and keeps an earlier version, as now);
tidying up spelling, chat names or email headers.

## Approaches

- **A. Split by date onto each day's writing pages (chosen).** The pages, their sizes, and the overflow to further pages
  exist: they are those the Write menu makes (`src/core/prompts.ts`).
- **B. One diary part at the back.** Simpler, but the words end up far from their photos.
- **C. Text on the photo pages.** Covers the photos.

## What the person sees

### Where it starts

The last item of the editor's **Write** menu, on every size of screen: **Paste in a diary…**. The menu can now be opened on
pages that belong to no day too: there it holds only this item, and the reason for the missing prompts is still shown. In a
book without any day the item is off: "This book has no days yet".

### Step 1: paste

A window "Paste in a diary" with one line of explanation, a large text box ("Your diary"), **Open a text file…**, **Cancel**
and **Next**. The box has the book's language as its `lang`.

- A file replaces nothing silently: with words in the box already, its text is added after them, a blank line between.
- `.txt` and `.md`, or any file that reads as text: UTF-8, UTF-16 with its mark, else Windows-1252. A file with NUL
  characters (Word, PDF, pictures) is refused: "This file isn't plain text. Open it, copy the words and paste them here."
- At most 200,000 characters: "That's too long to paste at once. Paste it in parts." The words stay in the box.
- What was pasted is kept while the editor stays open, so closing the window by mistake loses nothing. It goes once added.

### Step 2: check

The parts in the order they were pasted. Each shows its heading as it was written, the start of its words (all of them on
request), and:

- **Goes to**: a list with every day of the book (`Day 3 · 5 Nov · Lukla`) and **Leave out**. A part the app can't place
  starts on **Choose a day…**.
- **Join to the part above** (not on the first), for a line taken for a heading by mistake. **Split again** undoes it.
- A note where there is something to say: "No photos on 6 Nov, so it goes with the day before.", "Already in the book.",
  "This date is not in the trip."

Above the list, only when needed: the question which way round dates like 05/11 are, and a tick box **Join lines that were
cut short** (see below).

Below: what will happen, in words (`9 parts, 14 new pages`), **Back**, **Cancel** and **Add to the book**. The number of
pages is what the change itself gives, blanks for the page count included. While a part still needs a day, **Add to the
book** goes to the first of them and says how many are left, instead of adding.

### Afterwards

The first page that got words is shown, and the status line says `Added 9 parts of your diary.` It is one undo step. The
words are ordinary writing: they can be edited, moved and restyled, and long ones run on to further pages.

## How the text is split

Pure functions in `src/core/pasteDiary.ts`; they read the text and the book's days, and know nothing of the screen.

**Cleaning.** Line ends made one kind; marks of no width taken out, except the two joiners that letters and emoji need; tabs
to spaces; spaces at the ends of lines gone; more than one blank line becomes one.

**A heading** is a line that has a date or "Day 3", and looks like a heading:

- In front may stand signs of lists and headings (`#`, `*`, `-`, `>`, `•`, `_`, `[`), a weekday, or "Date:", "Posted on",
  "Published".
- After the date may stand a weekday, a time (`21:03`, `9.30 pm`, `at 21:03:00 GMT+5:45`), which is dropped, and a title or
  the first words.
- With nothing else on the line, it is a heading.
- With more on the line: after a colon, dash, dot, bar or middle dot, always. After a comma or a space, only when what
  follows starts with a capital letter or a figure, the line is at most 80 characters long and does not end a sentence. In
  scripts without capitals only the signs count. So "5 November was cold." is no heading, "5 Nov Kathmandu to Lukla" is.
- The date may also end the line ("Over the pass – 5 Nov 2024"), when the line stands after a blank line or at the start,
  is at most 80 characters long, and a dash, comma, bar, bracket or weekday comes before the date.

What follows the date is the part's **title** when it is at most 80 characters and ends no sentence, else the first words of
its text.

**Dates:** `5 November (2024)`, `5th of November`, `Nov(ember) 5(th)(, 2024)`, `2024-11-05`, `5/11(/2024)`, `5.11.(2024)`,
`5-11-2024`, two-figure years; month and weekday names, long and short, in the book's six languages whatever the book's own,
with or without a full stop, accents and capitals not needed; Devanagari figures. Only real days. "Day 3" and its word in the
six languages, with the number after it. A date beats "Day 3" on the same line.

**Without a year** the year is the one that brings the date into the trip, else nearest to it.

**Day or month first** in dates of figures only: settled for the whole text at once. An order that makes an impossible date
is out. Of two possible ones, that which puts more parts in the trip wins. When that does not settle it and it matters, the
person is asked: `Is 05/11 the 5th of November or the 11th of May?`, and those parts wait for a day until it is answered.

**Parts.** From one heading to the next. Words before the first heading are a part of their own that waits for a day.
Neighbours with the same date and no title of their own become one (chat exports date every line). A heading with nothing
under it and no title is no part. Text without any heading is one part, and waits for a day. More than 400 parts: "This
splits into more than 400 parts. Paste it in smaller pieces."

**Lines cut short.** Email programs break lines at a fixed width. In a paragraph of three lines or more, whose longest is 50
to 100 characters, where every line but the last had no room left for the next one's first word, the lines are joined with
spaces. When that happened anywhere, the tick box is shown, ticked.

## Which day a part goes to

A book day's real date is `realDayDate` (`src/core/pieces.ts`), the same as for friends' notes.

1. The day with that date; for "Day 3" without a date, the book's day 3.
2. A date between two days, or up to 7 days after the last: the day before it, with the note above.
3. Anything else, such as before the trip: waits.

A part whose words are already among the book's written answers (spaces apart) starts on **Leave out**, "Already in the book."

## What goes onto the pages

A new op `addWriting` in `src/core/prompts.ts` adds each part as a block, as a prompt and its answer are: the small faint line
(`prompt`) and the words (`prompt-answer`), in the pasted order, under what the day's writing pages hold already.

- The faint line is the title. On a day with another date than the part's own, or none, it starts with that date in the book's
  language (`6 Nov · Rest day`), so the book never says a wrong day. "Day 4" put on another day keeps its "Day 4".
  Without either there is no faint line.
- Then the page is restacked as after typing an answer: 14 to 10 pt, whole blocks on to the next writing page, one too long
  for a page split at words. The same function does it, so nothing about existing writing changes but its size and place.
- A block needs only room for its own words, not the three empty lines a new answer gets.

Nothing new is saved in the book file: no new role, no new field. Older copies of the app open it as it is.

## Edge cases

- Days without a real date (undated photos): in the list as `Day 4`, matched only by "Day 4".
- Two days with the same date cannot be: book days are grouped by date.
- A panorama pair, the back cover and the page count are held by the page machinery the writing pages already use.
- Letters no font has: shown and printed as in any text, with the notes the print check gives.
- Very long diaries: 200,000 characters must be split in well under a second and added in a few; the page count under the list
  must not be worked out again on every key press.

## Screens and reading aloud

Works at 320x568, 390x844, 844x390, 820x1180 and 1440x900, light and dark, by touch, mouse, keyboard and screen reader. Each
part is a group named by its heading or its first words. Messages about the count and what is missing are said aloud. On a
phone the list scrolls and the buttons stay in reach, also with the keyboard up.
