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
pages that belong to no day too: there it holds only this item, under the reason why there are no prompts. In a book without
any day the item is off: "This book has no days yet".

### Step 1: paste

A window "Paste in a diary" with a line of explanation, a large text box ("Your diary"), **Open a text file…**, **Cancel** and
**Next**. The box has the book's language as its `lang`.

- With words in the box already, a file's text is added after them, a blank line between.
- A file is read as UTF-8, UTF-16 with its mark, else Windows-1252. One with NUL characters (Word, PDF, pictures) is refused:
  "This file isn't plain text. Open it, copy the words and paste them here."
- At most 200,000 characters: "That's too long to paste at once. Paste it in parts." The words stay in the box.

### Step 2: check

The parts in the order they were pasted. Each shows its heading as it was written, the start of its words (all on request), and:

- **Goes to**: every day of the book (`Day 3 · 5 Nov · Lukla`) and **Leave out**. A part the app can't place starts on **Choose
  a day…**.
- **Join to the part above** (not on the first), for a line taken for a heading by mistake; **Split again** undoes it.
- **Start a new part here**, at each paragraph once all the words are shown, for a heading the app missed. The new part waits
  for a day.
- A note where there is something to say: "6 Nov is not in the book, so it goes with the day before.", "Already in the
  book.", "This date is not in the trip.", and "There may be another date in here: '5 nov kathmandu…'" for a line that starts
  with a date but was not taken for a heading. *(Call)* So it is said of a short line that stands free and starts with "Day 3"
  or `5.11`, or has a date after a word or two.

Above the list, only when needed: the two questions below, and the tick box **Join lines that were cut short**.

Under the list, what will happen: `9 parts on 12 pages. The book grows from 44 to 56 pages.` (or `stays at 44 pages`), then
**Back**, **Cancel** and **Add to the book**. The count is worked out once the choices have rested a moment, and the book worked
out for it is the one that is added. While a part still needs a day, **Add to the book** goes to the first of them and says how
many are left. If the book would get more pages than a saved book may have, nothing is added and the window says so.

### Closing, going back, undoing

The text, the step and every choice stay while the trip is open, also when Pick, Crew or Export is looked at, and are there
again when the window is opened. Back and Next
keep the choices as long as the text has not changed. After adding, the text stays until another is pasted, so that undoing and
adding again needs no second paste.

After adding, the first page that got words is shown and the status line says `Added 9 parts of your diary.` It is one undo step.
The words are ordinary writing.

## How the text is split

Pure functions in `src/core/pasteDiary.ts`; they know the text, the book's days with their dates, and the language names.

**Cleaning.** Line ends made one kind; marks of no width taken out, except the two joiners that letters and emoji need; tabs to
spaces; spaces at the ends of lines gone; more than one blank line becomes one; a line of only `=`, `-`, `*` or `_` goes.

**Order of work.** 1. The width at which lines were cut short, if any. 2. The headings; a line that starts with a date is none
when the line before was cut short (it had no room for this line's first word, and ends no sentence). 3. Lines are joined within
each part, heading lines never among them. 4. Neighbours are made one.

**A heading** is a line that starts with a date or "Day 3" and looks like one:

- In front may stand signs of lists and headings (`#`, `*`, `-`, `>`, `•`, `_`, `[`, `(`, a long dash, a picture, a number as in
  `2. 5 Nov`), a weekday (read first when a whole date follows, so `mar. 5 nov.` is a Tuesday and `Mar 5` is in March), `le`, `el`,
  `den`, `on`, after a weekday also `the`, and with a colon a word such as
  Date, Posted on, Published, Sent, Datum, Gesendet, Envoyé, Fecha, Enviado, दिनांक, तारीख, मिति. Signs that close those in front go too, after
  the date and at the end of the title, and so do signs round the whole title (`*Lukla*`) and a weekday in brackets after the date.
- **With nothing else on the line** but a weekday or a time it is a heading. So it is with an author right behind it, no dash
  between: after a label of a blog (`Posted on 5 Nov by Asha`), where the name is left out, and after a date with a year
  (`5 Nov 2024 by Asha Rai`, `by Asha and Ben`) when one to three words with capitals, or two such names, end the line; under a title that name is left out, else it is the
  title. "3 Nov - by Jeep to Salleri" keeps its words. "Posted by Asha on" is a label too.
- **A date in square brackets, and a figure date with a year followed by a time with minutes and a dash,** are chat lines: always a
  heading, and what follows is words, never a title. The time goes only as a program's stamp: in brackets with a year, or before a
  `Name:`; else the person may have written it.
- **After a colon, a long dash, a bar or a middle dot,** or a hyphen, full stop or stroke with a space after it: always. The full stop of
  a short month counts when a capital follows.
- **After a comma or a space:** when a capital letter or a figure follows, and either the line stands at the start, after a blank
  line or after a line that ends a sentence, or it is at most 80 characters long and ends no sentence. In scripts without
  capitals a comma counts as a sign, and a space only on such a line, after a date with a year or, where the line stands free, a "Day 3".
- **Figures before what is counted are no date:** "5/6 Stunden". Nor is a "Day 3", or a caseless date, before a word that goes on with
  the sentence or counts it: "दिन 3 को", "दिन 3 घंटे तक", "दिन 2 बजे". But a short line that stands free and starts with a date with its
  year is a heading ("3 नवंबर 2024 को काठमांडू"), and a unit with a capital opens a title ("Day 4 Days of rest", "Tag 3 Stunden im Bus"),
  save a German one after figures.
- So "5 November was cold.", "Day 3 was hard." and "May 5 people came" are no headings; "5 Nov Kathmandu to Lukla" and
  "4 Nov We woke at five and walked all day." are.
- **A date without a year more than a month outside the trip** is a heading only when it stands alone, and has no say in day or
  month first. That keeps out "1/2 Cup Rice" and "3 Mars Bars".
- **A date at the end of a line** ("Over the pass – 5 Nov 2024") counts when the line stands after a blank line or at the start,
  is at most 80 characters long, has a dash, comma, bar, bracket or weekday before the date, and the date has a year or a
  bracket, or no heading in the text starts with a date or "Day 3".

What follows the date is the **title** when it is at most 80 characters and ends no sentence, else the first words. When nothing
stands under the heading, it is the words: no part ever has empty words. Further:

- A date alone on its line takes the line right above it as its title when that is at most 80 characters, ends with no full stop
  (`!` and `?` may stand there) and stands at the start or after a blank line: the usual shape of a blog. With a blank line between, only when that line is marked
  `#`, or when every lone date in the text has such a line above it.
- **Plans.** Two or more dated lines in a row right under a line that ends in a colon ("The plan:") are words of that day, with the usual
  hint; also under a heading line with words, and over a blank line when they are a list. They are headings all the same when no heading
  stands before ("Our trip:"), when the only one is the range of a whole trip, when their first date is before that of the heading
  (a letter that looks back), and when they end in a colon themselves. So they are under the name of the next stretch of the way
  ("Khumbu:") when they go on from the last heading and none of their days comes again further down: under a line that stands after a
  blank line or is marked (`#`, `**`) once two days stand before it, else only when every day so far is one line in the same form.
- **Dates under the words** ("Posted by Asha on 3 November 2024" at the foot of each post): when every dated heading is a line with a label
  and nothing more, words stand before the first, and each stands right under words that are no title, with a blank line behind it,
  each date belongs to the words above it, up to the date before. Short lines with a colon or a number right under it ("Labels: Nepal",
  "2 comments") stay with their post; what follows the last ("Older posts") is a part that waits. A line that stands over its words,
  after a blank line, belongs to those, also when the last has no words yet. Where the lines may as well be read either way the text
  stays in one part and waits. In a diary with "Day 3" headings the parts are those, and the lines with labels are words.
- "Day 3: Lukla" followed directly by a line with only a date, or the other way round, is one heading.
- A date beats "Day 3" only right after it: `Day 3 – Tue 5 Nov – Lukla`, `Day 3 (5 Nov)`, `Day 3 / 5 Nov / Lukla`. There it counts in
  front of small letters too (`Day 3 - 8 Nov, by bus`), and `3 - 8` is no range. Further along it is part of the title.
  But `5/6` without a year counts there only when nothing, a sign, a bracket, a capital, a weekday or a time follows, or a weekday stands
  in front, so that "Day 4: 5/6 hours to Namche" and "Day 1: 11/7 bus to the lake" keep their words. Unless a unit follows, such
  figures *may* be a date when that lies in the trip or up to 7 days off it. And a date without a year that small letters go on with after
  a mere space ("Day 2 - 8 Nov flight booked") may be one the words speak of: it is *not sure*, except in brackets. What both are
  good for is said under "Which day a part goes to".
- A range (`5–6 Nov`, `Nov 5-6`, `3 Nov – 10 Nov 2024`, `Day 3-4`, also with &, / or the words to, and, et, y, bis, und) counts as its first day, and stays whole in
  the title.
- A time goes when it ends the line or before the words of a chat (brackets, or a name with a colon), else it stays in front of the title or words. Known: `21:03(:15)`, `9.30 pm`, `9 pm`,
  `21h03`, `21:03 Uhr`, with at, à, um, a las before parts of a second and a zone after (`GMT+5:45`, `+0545`, 2 to 5 capitals).

**Dates:** `5 November (2024)`, `5th of November`, `Nov(ember) 5(th)(, 2024)`, `1er novembre`, `5. November 2024`, `5 de noviembre (de|del) 2024`,
`1º de noviembre`, `2024-11-05`, `5/11(/2024)`, `5.11.(2024)`, `5-11-2024`, `5-Nov-2024`, `2024/11/05`. Two-figure years in dates of figures;
after the name of a month only one of the trip's, at the end, before a sign or with an apostrophe (`5 Nov 24`, `5 Nov '24`). The 24
of `24-hour bus`, `24, 25 or 26 people` and `24 – 26 people` is a number; before a colon it is the year. Month and weekday
names, long and short, in the book's six languages whatever its own, capitals and full stops not needed, Latin accents and the
nukta ignored, vowel signs kept; besides those in `lang/words.ts` the other usual Hindi and Nepali spellings (नवम्बर, सितम्बर,
दिसम्बर, अक्तूबर, फरवरी; नोभेम्वर, सेप्टेम्वर, डिसेम्वर, अक्टुबर, अगष्ट; weekdays with वार or बार). Devanagari figures. Only real days. "Day 3", "Day
Three" up to twelve, `3. Tag`, `3e jour`, and the word for day in the six languages. Every date that `lang/format.ts` prints is read
back, in all six languages (a test holds that).

**Without a year** the year is the one that brings the date into the trip, else nearest to it. In a trip of more than a year it is
rather the one in which the date is a day of the book.

**Day or month first** in dates of figures: settled for the whole text at once. Dates with dots are day first. The order that puts
more parts in the trip wins, an impossible date counting as outside; then the one with fewer impossible dates. If they are still
equal and the dates differ, the person is asked, `Is 05/11 the 5th of November or the 11th of May?`, and those parts wait.

**Neighbours.** Parts next to each other with the same date and no title become one, chat messages each on its own line. Words
before the first heading are a part that waits for a day, and so is a text without any heading. More than 400 parts after that:
"This splits into more than 400 parts. Paste it in smaller pieces."

**Lines cut short.** Email programs break lines at a fixed width. A paragraph of three lines or more, whose longest is 50 to 100
characters and where every line but the last had no room for the next one's first word, shows that width; paragraphs of two lines
are then judged by it too. Such lines are joined with spaces, but never one that starts with a list sign, a number and a dot,
or a chat stamp. A heading line that had no room for the next word has no title: what follows its date is the start of the
words, joined with the next line. When that happens anywhere, the tick box is shown, ticked.

## Which day a part goes to

The days and their dates (`realDayDate`, as for friends' notes) are worked out once when the window opens. Photos can be moved by
hand, so two days may have one date: the first takes it. "The day before" goes by dates, not by day numbers.

1. The day with that date.
2. A date between two days, or up to 7 days after the last: the day before it, with the note.
3. Anything else, such as before the trip: waits.

**"Day 3" without a date.** The book numbers only days with chosen photos, a diary counts every day. When the book's day 3 and
the third day by the calendar from its first are the same, it goes there. Undated days before the first dated one are counted.
Where other parts of the diary have both a date and "Day 3", and agree, those settle what day 1 is; a single one
only when its day 1 is the trip's own first day, else the question below is asked with its count. When they do not count every
day, their numbers are the book's where every one of them says so; else the parts without a date wait. Otherwise the person is asked once for all of them: `Your diary counts days. Is its Day 3
the 5 Nov (counting every day) or 7 Nov (the book's Day 3)?`, and they wait. In a book without dates it is the book's day.
Dates that are not sure, or only may be dates, count for this where no sure one stands, or to bear those out: "Day 1 - 5 Nov fly to
Lukla" and "Day 2 - 6 Nov walk to Namche" settle that day 1 is the 5th; one of them alone is asked about, unless it is the trip's own
count. A part with such a date waits when the date is not the day its number says by that count (or, when not sure, by the trip's
count or the book's).

**Already in the book:** a part whose words, all spaces taken out, stand in the answers of one day of the book, read one after
the other, from the start of an answer to the end of one. So is one that was added while the trip is open, as long as its answer
is there, whatever its words are by now. It starts on **Leave out**.

## What goes onto the pages

A new op `addWriting` in `src/core/prompts.ts` adds each part as a block, as a prompt and its answer are: the small faint line
(`prompt`) and the words (`prompt-answer`), in the pasted order, after what the day's writing pages hold.

- The faint line is the title. On a day with another date than the part's own, or none, it starts with that date in the book's
  language (`6 Nov · Rest day`), so the book never says a wrong day. "Day 4" put on another day keeps its "Day 4". With neither
  there is no faint line. An empty answer is never added.
- **Size.** When it all fits on the day's last writing page (or, without one, on a new page) at 14 to 12 pt, it is set as large as
  fits, together with what is there. Otherwise what is there stays as it is, and the new parts follow from under it and on to new
  pages, all at 12 pt, so that a long diary has one size.
- **Running on.** A part that does not fit in what is left of a page starts there if there is room for its faint line and four
  lines, and runs on to the next page; else it starts on the next. Its pieces share one `block` id, by which they are known as one.
- **Editing later.** When a page gets too full, a part that runs on hands its last words to the front of its next piece, not to a
  page of their own. Typed answers keep to their rule: whole blocks move on. Taking words away pulls nothing back.
  Where two paragraphs were parted by a page's foot, the blank line comes back when their pieces meet again on one page. A row of
  emoji parted there is one row again. *(Call)* Between two emoji nothing in the book tells the two apart; it counts as a row,
  unless the next one would still have gone on that line.
- **Other letters.** Another book style, a saved look, or a font, size or bold chosen for one answer lays the pages it touches out
  again in the same undo step, as full pages would else run off the paper. Sizes stay; after a change of style a page of whole
  blocks that no longer fits gets a smaller one. *(Call)* A page whose writing was moved, turned or made narrower by hand is left as it
  is, also when a page before it gets too full: what has no room there gets a page of its own in between, within a part that runs on
  too. Adding words still goes on to the next page, however it was arranged. The answer stays selected when it moves to another page.
- **Other letters while typing.** Nobody's words move while they are being written: bold then changes only the letters, and the page
  is laid out when the field is left, also when no word was typed. "Nothing typed" means as when the typing began. The words and
  the bold are one undo step, and none when all is as it was.
- **Fonts.** The usual and the bold letters are fetched before they can be chosen. Where one is still on its way a change to the
  letters of the writing is made when it has come, has failed, or has not come for five seconds; changes keep their order, and each
  goes by the book as it is by then, so that Bold pressed twice is off again. Every other change, and any to other texts, is made
  at once. Bold chosen while typing stays one undo step with the words. Undo takes back a change that still waits when it was the
  last thing done, or belongs to the typing that is undone.
- **Too many pages.** Letters or a style that would take the book past the pages a saved book may have change nothing, and the status
  line says so.
- **Measuring.** Today the height is a guess on the tall side, and the words stand in the middle of their box: a full page would
  start 20 to 35 mm down, and Chinese or Japanese would run off the page. The editor therefore measures the words with the real
  fonts, breaking lines as the PDF does, for pasted and for typed writing; the core takes the measure as a parameter. Without
  one (tests, no fonts yet) the guess stays, but knows wide letters. The box is as tall as its words.
  In Kalam the PDF sets Devanagari behind Latin letters wider, without joining its letters. Mending that changes how books made
  before are printed, so it is left; such writing is measured on the wide side instead and stays on its page.
- **Speed.** Restacking stops measuring once a page is full. 200,000 characters go in within a second on a computer: as one
  part, as 400 parts on one day, and without any space.

Nothing new is saved in the book file: no new role, no new field. Older copies of the app open it as it is.

## Edge cases

- Days without a real date (undated photos): in the list as `Day 4`, matched only by "Day 4".
- Panorama pairs, the back cover and the page count are held by the page machinery the writing pages already use.
- A date on the faint line stays in the language it was added in.
- Letters no font has: as in any text, with the notes the print check gives.

## Screens and reading aloud

Works at 320x568, 390x844, 844x390, 820x1180 and 1440x900, light and dark, by touch, mouse, keyboard and screen reader. Each part
is a group named by its heading or its first words. The count and what is missing are said aloud. On a phone the list scrolls
and the buttons stay in reach, above the keyboard too (`useKeyboardInset`).

## Tests

The Write menu's present tests change where the behaviour does: the button is on for the cover, the exact list has one item more,
and the browser test goes on until the menu holds "More prompts…". Typed answers keep their tests.
