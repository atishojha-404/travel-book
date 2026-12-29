# Go through photos one by one: keep or skip

Drawing and choices approved by the owner on 2026-12-24 ("Yes, build it").

## Why

Research on 2026-12-23: people who don't finish a photo book mostly stop at choosing. They have hundreds of photos and little
time. The app picks by itself, but the only way to change that is tapping small pictures in a grid: no large view, no
goal, no way to stop and go on later.

## Goals

- Someone with 500 photos and ten minutes here and there gets to a set they are happy with, and never starts over.
- Fewer judgements: alike photos are decided together, poor ones come last, the app's suggestion is there to lean on.
- At any moment there is a whole book's worth of picks.

## Anti-goals

- A decision the person made is lost or changed by the app.
- Anything of the person's photos is deleted, moved or changed. Skip only means "not in the book".
- The grid, and everyone who never opens this, works differently from today, but for the slider (below).
- A book's pages change before a rebuild. `version: 1` stays, and older versions of the app can still open the file.

## The view

**Go through photos one by one** on the Pick screen opens it over the whole screen, once the photos have been read. When it was
begun before, the button says how far: "Go on choosing (118 left)".

**One photo:** the day and date; how many were kept of the goal, with a bar; how many are left; the photo as large as fits, its whole
frame, never cropped; **Skip** and **Keep**; **Undo last**; a way out. The app's own picks carry a small "Suggested".
A photo with a guessed date says so, as on Pick.

**Alike photos** of a day are one step: "These 3 look alike. Keep the best?", with the app's best one chosen, any number to choose, and
**Skip all** / **Keep 1**. Pressing one longer, or a small button on it, shows it large. At most nine at a time.

**Order:** days in order, photos by time. Blurry-looking, very dark, washed-out and tiny photos and screenshots come after all days as
a part of their own: "12 dark, small or screenshot photos. Look at them?" It can be left out as a whole. (The app can't
tell blur from fog, so it doesn't call a photo blurry.)

**No date:** photos without a day aren't shown. At the end, and on Pick, it says how many there are and leads to them.

**Swipe and keys:** on touch, right keeps and left skips, the photo following the finger, with a word showing which. On a
keyboard: → or K keeps, ← or S skips, Backspace or Ctrl/Cmd+Z takes back, Esc leaves; in a group, 1 to 9 choose and Enter goes on.
The buttons always do the same.

## Goal

- Set as it is first opened: "How many photos do you want?", starting at the number the app has picked, 10 to 500, with
  what that means: "about 6 a day". It can be changed at any time.
- The number shown is **what the person kept**. The goal is an aim, not a limit. A photo that was skipped, lost its day and is then
  kept counts too; the last screen says that it is not in the book until it has a day.
- A hint per day keeps the pace: "Day 2: 4 kept, about 6 fits your goal".
- **Reached:** "You have your 60 photos". It says truly what is in the book: if later days haven't been looked at, "The book also
  has the app's 14 picks from days 6 to 9", with **Leave those out**. Then **Build book** (or Rebuild layout), **Keep going**, **Look at
  my 60** (the grid). Going on, it isn't shown again for that goal.
- **Everything seen** before the goal: the same screen says so, with "Look again at the ones you skipped".

## Rules

- A photo not decided yet keeps the app's choice (or whatever was picked before). Deciding sets it.
- What was decided is saved in the book: which photos were decided on, and the goal. It is the same on Pick: tapping a
  photo in the grid decides it too.
- **The photos-per-day slider** no longer undoes decisions: it re-picks only the photos not decided yet, and its hint says so. A
  photo put on a day by hand counts as decided.
- Photos added later, or given a day later, are new to go through. A photo that is renamed keeps its decision, as its other
  marks do.
- Each decision is one undo step, a group one. **Undo last** in the view goes back through this visit's steps, and shows the photo again.
  A double click or tap on it (the second within 300 ms) takes back one; keys count each time.
- A quick second press, or a second Enter or Space, never reaches what comes where the first one was: not the alike photos of the
  next step, nor the Pick screen, nor the question a rebuild asks. On Pick the same holds for what is done with photos' dates.
- Rebuilding, page size, looks and versions work as today with these picks.

## Pictures

The 512 px thumbnail shows at once; a sharper one, made for the screen's size, replaces it when ready, and the next one or two
are made ahead. One full photo is decoded at a time on phones, and what is no longer shown is let go. A photo that can't be read
shows its name and can still be skipped or kept as today.

## Checking it

- Unit tests for order, groups, goal, slider, saving, relinking. Browser tests of a whole trip by mouse, keyboard and touch on
  phone and laptop sizes, stopping and going on, with HEIC, and without internet.
- 1,000 photos: opening and each step stay quick, and memory level.
- Real phones and Safari are the owner's to try.

## Approaches considered

- Judge every photo alone (simplest, but ten near-equal shots are ten decisions). Groups of alike photos (chosen).
- Goal counts everything in the book (starts at the goal, so it shows no progress). Counts what the person kept, and says
  what else is in (chosen).
- Start from nothing picked (clean, but stopping halfway leaves half a book). Start from the app's choice (chosen).

## Left to the builder

Exact look within the app's style and the approved drawing; the limits for groups; the size of the sharper picture.
