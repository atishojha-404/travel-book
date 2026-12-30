# Pasting in a diary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Paste a whole diary once, check how it was split, and put each part on the writing pages of its day.

**Architecture:** One pure core file reads the text into parts, a second says which day each goes to, and `prompts.ts` gains an op that lays parts onto writing pages. The editor gives that op a way to measure with the real fonts. A window in two steps shows and corrects the parts.

**Tech Stack:** TypeScript, React 19, Vitest, Playwright (Chromium). No new packages.

**Spec:** docs/superpowers/specs/2026-12-30-paste-diary-design.md (binding; where this plan and the spec differ, the spec wins)

## Global Constraints

- Words on screen exactly as the spec quotes them.
- No new saved field or role; `version: 1`; typed answers and friends' notes keep their rules, and golden files stay untouched.
- 200,000 characters at most, 400 parts at most, at most `LIMITS.pages` (serialize.ts) pages.
- No regex lookbehind. Every pattern run on pasted text takes time in proportion to its length.
- No words lost or repeated: what goes in is what stands on the pages, but for headings, times and line ends the spec drops.
- No device, folder or file names of a real person; made-up diaries only.
- Commits: short imperative subject, a body saying why, **no Co-Authored-By trailer**. Never push, merge or touch another branch.

## Review Focus

- A chat export of 3,000 lines over 10 days: ten parts, quickly (Task 1).
- A trip with a day without photos, and a diary that counts "Day 1" to "Day 9": nothing on a wrong day unasked (Task 2).
- A long part added after a typed answer, then a sentence added to its first page: no nearly empty page (Task 3).
- The window closed by a stray click after thirty choices: all still there (Task 5).
- A phone with the keyboard up: Next in reach (Task 5).

---

### Task 1: Reading a diary into parts

**Files:** Create `src/core/diaryDates.ts` (dates, ranges, "Day 3", times in a line), `src/core/pasteDiary.ts` (cleaning, headings, parts), `tests/unit/diary-dates.test.ts`, `tests/unit/paste-diary.test.ts`.

**Produces** (`pasteDiary.ts`):
- `MAX_DIARY_CHARS = 200_000`, `MAX_PARTS = 400`
- `interface TripDay { day: number; date: string | null }` (in book order)
- `interface DiaryPart { id: string; heading: string; title: string; text: string; date: string | null; dayN: number | null; hint?: string }`: `id` stays the same for the same text (the place of its first line); `heading` as written, '' for none; `hint` the line that may hold another date.
- `interface Split { parts: DiaryPart[]; tooMany: boolean; joined: boolean; order: { example: string; dayFirst: string; monthFirst: string } | null; dayOne: string | null }`: `joined` when lines were cut short anywhere; `order` when it must be asked (the dates as ISO); `dayOne` the date the diary's own Day 1 has, when parts with both settle it.
- `splitDiary(text: string, trip: TripDay[], opts?: { join?: boolean; dayFirst?: boolean; joinedParts?: ReadonlySet<string>; cutAt?: ReadonlySet<string> }): Split`: `joinedParts` ids of headings the person joined to the part above, `cutAt` ids of paragraphs that start a part. A part not dated because the order must be asked has `date: null`.
- `paragraphsOf(part: DiaryPart): { id: string; text: string }[]`, whose ids `cutAt` takes.

- [ ] Tests first, one for every rule and example of "How the text is split", plus: each of `dayMonth`, `shortDate`, `dayLineText` and the full dates of `lang/format.ts` read back in six languages; at least 30 made-up diaries of all the shapes the spec names, asserting parts, titles, dates and words; every word of the text in some part, title or heading; 200,000 characters in each worst shape (one line, all spaces, all digits, all dates, 3,000 chat lines) under 1 s.
- [ ] See them fail, write the code, see them pass, `npx tsc -b`, commit.

### Task 2: Which day a part goes to

**Files:** Create `src/core/diaryDays.ts`, `tests/unit/diary-days.test.ts`.

**Produces:**
- `tripDays(book: Book, items: MediaItem[]): (TripDay & { label: string })[]`, labels as `Day 3 · 5 Nov · Lukla` or `Day 4`
- `type Why = 'before' | 'outside' | 'already' | 'count' | null` (`before`: goes with the day before)
- `placeParts(book: Book, split: Split, trip: TripDay[], countsAll?: boolean): { places: { part: DiaryPart; day: number | null | 'out'; why: Why }[]; askCount: { dayN: number; everyDay: string; book: string } | null }`: `day: null` waits.
- `faintLine(book: Book, part: DiaryPart, day: number, trip: TripDay[]): string`

- [ ] Tests first for each rule of "Which day a part goes to", the faint line, two days with one date, dates out of day order, days without dates, and "already in the book" for a part split over pages and for a short one that only stands inside a longer sentence. Then code, `npx tsc -b`, commit.

### Task 3: Laying parts onto the writing pages

**Files:** Modify `src/core/prompts.ts`, `src/core/friendNotes.ts` (`splitNote`'s cutting of a long word only). Create `src/core/writingFit.ts`, `tests/unit/add-writing.test.ts`.

**Produces:**
- `writingFit.ts`: `interface Measure { lines(text: string, el: Pick<TextEl, 'font' | 'bold'>, pt: number, wMm: number): number; cut(text: string, el: Pick<TextEl, 'font' | 'bold'>, pt: number, wMm: number, lines: number): number }` (`cut`: how many characters fill at most so many lines, at a word's end where there is one) and `guess(book: Book): Measure`, today's estimate but with `wideEm` letters.
- `addWriting(parts: { day: number; line: string; text: string }[], measure?: Measure): Op`; `addPrompt` and `finishAnswer` take a last optional `measure`.
- `writtenAnswers(book: Book, day: number): string[]`, in reading order (Task 2 uses it; until it exists Task 2 may read the pages itself).

- [ ] Tests first: the sizes, running on, the `block` id the pieces share, editing a full page, typed answers after and before pasted parts, friends' notes, panorama pairs, no words lost in 200 random cases, all four styles, wide letters and capitals within the safe area when laid out with the PDF's own `layoutText`, the three speed cases. `tests/unit/prompts*.test.*` and `friend-notes*.test.ts` stay green unchanged.
- [ ] See them fail, write the code, `npx tsc -b`, commit.

### Task 4: Measuring with the real fonts

**Files:** Create `src/ui/measureWriting.ts`, `tests/unit/measure-writing.test.ts`. Modify `src/ui/Editor/Editor.tsx`.

**Consumes:** `Measure`, `guess`. **Produces:** `writingMeasure(book: Book): Measure`, by canvas at a large size with the element's own font stack and weight (no rounding to whole pixels), widths of words kept, lines broken as `layoutText` breaks a text without a look (words at spaces, a long word anywhere, scripts without spaces as it does); `guess(book)` where the canvas or the font is not there. The editor passes it to `addPrompt` and `finishAnswer`. The fonts needed are loaded before it is used for a paste.

- [ ] Tests with a made-up canvas, code, then a check in Chromium: for all eight fonts and four styles the number of lines equals that of `layoutText` on long English, Nepali, German and mixed texts. Commit.

### Task 5: The window and the menu

**Files:** Create `src/ui/Editor/PasteDiary.tsx`, `src/ui/readTextFile.ts`, `tests/unit/paste-diary-ui.test.tsx`, `tests/unit/read-text-file.test.ts`. Modify `Editor.tsx`, `EditorToolbar.tsx`, `CompactDrawers.tsx`, `actions.ts`, `src/ui/theme.css`, `tests/unit/prompts-ui.test.tsx`.

- [ ] Tests first for everything under "What the person sees": the menu on a cover, both steps, each control of a part, both questions, the tick box, the count and its rest, waiting parts, the pages limit, closing and opening again, adding, undo, adding again, focus and what is said aloud.
- [ ] Code. The draft lives in the editor, not in the window. The book worked out for the count is the one applied.
- [ ] Screenshots of both steps at the five sizes, light and dark, looked at and corrected. Commit.

### Task 6: A real browser

**Files:** Create `tests/e2e/paste-diary.spec.ts`. Modify `tests/e2e/prompts.spec.ts`, `README.md` (one line under what the app does).

- [ ] A person pastes a diary with a date, a "Day 3", a day without photos and a long part, corrects one part, adds it, sees the words on the right days, undoes, adds again, saves, opens the book again and exports a PDF; at 1440 px and by touch at 390 px. The words in the PDF pages (by their drawn places) stay within the safe area. A text file by the button. Wait for `document.fonts.status === 'loaded'` before measuring.
- [ ] A full page of writing in each of the four styles, as pictures: words start at the top. Commit.
