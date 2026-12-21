# Writing prompts for each day — design

Roadmap 2, project 15 (idea #4 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-21.

## Why

Writing is where most people stall: the photos go in, the pages stay wordless. A blank "Dear diary…" box does not
help. A gentle starter that fits the day ("Best thing we ate", "Up before the sun") makes the first sentence easy,
and the book ends up with words in it.

## Goals

- From any day's pages, offer a short list of prompts that fit that day; one tap starts writing.
- The writing lands on a lined writing page that belongs to the day, not on top of the photos.
- The writing prints in the style's handwriting (body) font, with the prompt as a small, fainter lead-in line.
- A prompt that was tapped but never answered never prints.

## Non-goals

- Prompts in other languages (project 17).
- AI-written or AI-suggested text. Prompts are a fixed list chosen by simple rules.
- Prompts in the friends' notes file.
- A heading on the writing page; the day's pages just before it already say which day it is.

## Anti-goals

- Moving, covering or shrinking any photo or element on the day's own pages.
- Losing written text: a long answer is never cut off silently.
- Breaking the page count's multiple of 4, panorama pairs, or the back cover position.

## Approaches considered

- **A. Prompt menu that adds a text box to the current page.** Cheapest, but day pages are full of photos, so the
  text lands on them.
- **B. A writing page for each day (chosen).** A tapped prompt goes onto a lined writing page straight after the
  day's pages, made the first time and reused after. Photos stay clear; reads like a real diary.
- **C. Prompt chips floating over the page in the editor.** Fiddly on full pages, and still needs somewhere for the
  text to go.

## The design

### Where it shows

- A **Write** menu button in the editor toolbar's "Add to the page" group, after **Add text**.
- It works on the page the editor targets today (the one **Add photo** uses). When that page has a `day`, the menu
  lists that day's prompts. When it has none (cover, crew, dedication, padding, back, "Anything else" notes), the
  button is disabled with the title `Go to a day's pages to write about it`.
- The menu shows up to **6** prompts for the day, then a last item **More prompts…** that lists every prompt (the
  day-specific ones that apply first, then all general ones), already-used ones left out.

### The prompts

General prompts, in this order (15):

1. Best thing we ate
2. What went wrong
3. The moment we laughed most
4. Something we didn't expect
5. Overheard today
6. The view I want to remember
7. Who we met
8. What it smelled and sounded like
9. Today's small win
10. Where we got lost
11. Best moment of the day
12. Something we found or bought
13. How we got around
14. The weather today
15. If we came back, we would…

Day-specific prompts, shown first when they apply, in this order:

- `Getting there` — the book's first day.
- `Heading home` — the book's last day (a one-day book gets only `Getting there`).
- `Arriving in <place>` — the first day of a chapter (a stay of two or more days, as `findChapters` finds them) that
  has a place name.
- `Up before the sun` — the day has a photo `sunLabel` calls `sunrise`; `Watching the sunset` — one it calls `sunset`.
  Both can apply.
- `The climb` — the day's highest altitude (`highestAlt`) is 2,500 m or more.

The list for a day: the day-specific prompts that apply, then general prompts starting at index
`((day - 1) * 3) mod 15` and wrapping, so neighbouring days start in different places; a prompt already used on that
day (its text is on one of the day's writing pages) is left out; the first 6 are shown.

### What tapping a prompt does

1. Finds the day's writing page, or makes one. A writing page is a `content` page with the day's `day`, the style's
   `notes` paper (`stylePaper(theme, 'notes')`), and at least one prompt element. A new one goes straight after the
   day's last page that is not a friends' notes page (so after the day's photo and hero pages, before friends'
   notes), inserted with `insertIndex`/`insertPagesAfter` so pairs, the back cover and the multiple of 4 hold, as
   friends' notes do.
2. Adds a **block** under the last block on that page: a prompt line (new text role `prompt`) and, under
   it, an empty answer (new text role `prompt-answer`), both full safe-area width, left-aligned.
3. Shows that spread and opens the answer for typing straight away (the inline editor, as a double-click does).

If the block does not fit under what is there, it goes on a new writing page for the day after the last one.

### The look

- Answer: the style's body font (`STYLES[theme].bodyFont`) and ink, starting at 14 pt.
- Prompt: same font, 3 pt smaller than the answer on that page, in the ink mixed 45% toward the page's paper colour
  so it reads as a fainter lead-in. It prints as it shows.
- While the answer is empty in the editor it shows a light hint `Start writing…` that is never stored or printed.

### When typing ends

- **Empty answer** (only spaces, or Escape on a never-written answer): the block's prompt and answer are both
  removed in the same step. A writing page left with nothing on it is deleted through `deletePage` (which re-pads).
- **Written answer:** the writing page is restacked: its blocks, in their top-to-bottom order, each answer sized to
  its text (`estimateTextHeightMm`), a 4 mm gap between blocks, at the largest common size from 14 pt down to 10 pt
  at which they all fit (prompt 3 pt smaller), exactly as friends' notes fill a page. Other elements on the page
  (stickers, tape, doodles, photos a user added) stay where they are.
- **Still too long at 10 pt:** whole blocks from the bottom move to the next writing page for the day (made if
  needed), keeping their order. An answer too long for a fresh page on its own is split at word breaks the way
  friends' notes are (`splitNote`); the continuation is an answer block with no prompt line on the next writing page.
  Nothing is cut off.
- Adding a prompt is one undo step; finishing an answer (with any restack, move or removal) is one more.

### Editing afterwards

- A prompt line and answer are ordinary text elements: they can be selected, moved, resized, restyled or deleted
  like any text. Double-clicking an answer edits it and restacks as above when done.
- Restacking only happens when a prompt is added or an answer's text changes; it does not undo a move the user made
  to some other element.
- Deleting a prompt line by hand leaves its answer as plain writing; deleting an answer by hand leaves the prompt,
  which then prints. (The print check does not look for this.)

### Rebuilding the book

"Build again" makes new pages, so writing pages go with it. The rebuild confirmation adds
` Your writing on the days is removed too; Earlier versions keeps a copy of the book from before.` when the book has any
`prompt-answer` text, next to the friends' notes line. The `before-build` version kept by project 14 holds it.

### Saving

- `TEXT_ROLES` in `serialize.ts` gains `prompt` and `prompt-answer`; files from before this still load; files with
  them load in this version only (as with every new role).
- `prompt` and `prompt-answer` use the body font in `styles.ts` (`usesBodyFont`).
- Personal copies, the flipbook, spread images and the plain copy show writing pages like any other page.

## Constraints

- Offline, no new dependencies, self-only CSP unchanged.
- Copy is exactly as written above (`Write`, `More prompts…`, `Start writing…`, the disabled title, the rebuild line).
- Pure logic (prompt choice, block placement, restack, removal) lives in `src/core/` with unit tests; the editor only
  calls it.
- One e2e test: tap a prompt on a day, type, see the writing page in the book with the prompt and the answer.

## Calls after the builder check

1. **Blocks are linked by id.** A prompt line and its answer both carry the same new optional text field
   `block: string` (a fresh id per block). A block is the set of text elements sharing a `block`; one left with only
   a prompt or only an answer (after a hand delete, or a split continuation) is still a block. `serialize.ts` accepts
   `block` as an optional string; older files have none and load as before.
2. **A writing page** is a `content` page with a `day` that holds any text with role `prompt` or `prompt-answer`.
   Page lookup, "already used" and delete-when-empty all use this rule. "Empty" for deletion means no elements left
   at all; a page that still has a sticker stays.
3. **A new answer is 3 lines tall** at the page's current answer size until typing ends, so there is room to type
   and the fit test has a real height. After typing, an answer is sized to its text, at least 1 line. The restack runs
   only after the inline editor closes, never under the cursor.
4. **Restacks count blocks only.** Blocks stack from the top of the safe area; other elements (stickers, tape,
   doodles, photos) are ignored and may overlap. A new block goes under the last block, not under the lowest element.
5. **A new prompt goes to the day's last writing page.** Overflow pushes whole blocks, in order, to the front of
   the day's next writing page (made if needed), which is then restacked in turn, and so on. Blocks are never pulled
   back from a later page when an answer shrinks.
6. **Friends' notes added later** go after the day's writing pages (their current rule: after the day's last page),
   and writing pages made later go before friends' notes pages. A friends' notes page never takes writing blocks,
   and a writing page never takes friends' notes, because each looks only for its own roles.
7. **The rebuild line** is softened to say Earlier versions keeps a copy, since keeping the `before-build` version
   can fail when storage is full (a known limit of project 14).
8. The general-prompt start uses the day number as it is; days need not be contiguous. The cap of 6 applies after
   used prompts are left out.

## Left to the builder

- Exact names and file for the core module (for example `src/core/prompts.ts`).
- How the editor opens inline editing on a freshly added element.
- The colour-mix helper for the fainter prompt.
