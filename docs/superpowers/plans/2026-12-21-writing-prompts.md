# Writing Prompts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A **Write** menu on each day's pages offers prompts that fit the day; tapping one adds a prompt and an answer
block to that day's lined writing page and opens it for typing.

**Architecture:** Pure logic in a new `src/core/prompts.ts` (which prompts a day gets, the writing-page ops: add a
block, finish an answer, restack and overflow). The text element gains an optional `block` id and two roles. The
editor adds a Write menu, a More prompts dialog, auto-opening of the inline editor and a placeholder; Workspace adds
a rebuild warning line.

**Tech Stack:** Vite 6, React 19, TypeScript, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-writing-prompts-design.md`

## Global Constraints

- Offline, no new dependencies, self-only CSP unchanged.
- Copy, exactly: button `Write`; last menu item `More prompts…`; answer placeholder `Start writing…`; disabled
  title `Go to a day's pages to write about it`; rebuild line ` Your writing on the days is removed too; Earlier versions keeps a copy of the book from before.`
- General prompts, in order: `Best thing we ate`, `What went wrong`, `The moment we laughed most`,
  `Something we didn't expect`, `Overheard today`, `The view I want to remember`, `Who we met`,
  `What it smelled and sounded like`, `Today's small win`, `Where we got lost`, `Best moment of the day`,
  `Something we found or bought`, `How we got around`, `The weather today`, `If we came back, we would…`.
- Day prompts, in order: `Getting there` (first day), `Heading home` (last day, not when it is also the first),
  `Arriving in <place>` (first day of a chapter with a place), `Up before the sun` (a `sunrise` photo),
  `Watching the sunset` (a `sunset` photo), `The climb` (highest altitude ≥ 2500 m).
- Menu: day prompts that apply, then general from index `((day - 1) * 3) mod 15` wrapping; used ones dropped; first 6.
- Answer starts 14 pt, fits down to 10 pt; prompt is 3 pt smaller; 4 mm between blocks; a new empty answer is 3
  lines tall; a finished answer at least 1 line.
- Prompt colour: the style ink mixed 45% toward the page's paper colour.
- Writing page: `content` page with `day`, `stylePaper(theme, 'notes')`, holding any text of role `prompt` or
  `prompt-answer`.
- Commits: short imperative subject, body says why. No `Co-Authored-By` or any co-author line, ever.
- Never commit `.claude/` or `.superpowers/`.

## Review Focus

1. A day whose last page is the left half of a panorama pair: the new writing page must go after the pair, never between its halves.
2. Escape on an answer that already has text: the text and block stay exactly as they were.
3. A Vintage book (monospace body font): restack must measure with 0.6 em glyphs so text does not spill past its box.
4. A writing page that still holds a sticker after its last block is removed: the page stays.
5. Typing on a writing page that is itself the target page: Write lists that page's day (writing pages carry `day`).

---

### Task 1: Model, roles and the day's prompts

**Files:**
- Modify: `src/core/model.ts` (TextRole, text element)
- Modify: `src/core/serialize.ts:81` (TEXT_ROLES), `:164-182` (text element reading)
- Modify: `src/core/styles.ts:109` (usesBodyFont), add `fadeInk`
- Create: `src/core/prompts.ts`
- Test: `tests/unit/prompts.test.ts`, `tests/unit/styles.test.ts`, serialize round-trip in `tests/unit/prompts.test.ts`

**Interfaces:**
- Produces:
  - `TextRole` adds `'prompt' | 'prompt-answer'`; text element adds `block?: string`.
  - `fadeInk(ink: string, paper: string, t: number): string` in `styles.ts` (`#rrggbb` in and out; `t` = share of paper).
  - In `prompts.ts`: `GENERAL_PROMPTS: readonly string[]`, `MENU_PROMPTS = 6`,
    `dayPrompts(book: Book, day: number, items: MediaItem[]): { shown: string[]; all: string[] }`
    (`all` = applying day prompts then all 15 general, used ones dropped; `shown` = first 6 of the rotated list),
    `isWritingPage(p: Page): boolean`, `writingPagesOf(book: Book, day: number): Page[]` (in book order),
    `usedPrompts(book: Book, day: number): Set<string>`, `hasWriting(book: Book): boolean` (any non-empty
    `prompt-answer` text).

- [ ] **Step 1: Write the failing tests**

```ts
test('day 1 starts with Getting there, then general prompts from index 0', () => {
  expect(dayPrompts(book3Days, 1, items).shown).toEqual(['Getting there', 'Best thing we ate', 'What went wrong', 'The moment we laughed most', "Something we didn't expect", 'Overheard today'])
})
test('day 2 starts general prompts at index 3', () => {
  expect(dayPrompts(book3Days, 2, items).shown[0]).toBe("Something we didn't expect")
})
test('last day gets Heading home; a one-day book gets only Getting there', ...)
test('first day of a chapter with a place gets Arriving in <place>', ...)          // two days, same place
test('sunrise and sunset photos add Up before the sun and Watching the sunset', ...)
test('altitude 2500 m adds The climb; 2499 m does not', ...)
test('a used prompt is dropped and the next one fills the 6', () => { /* day 1 writing page holds a prompt 'Best thing we ate' */
  expect(dayPrompts(b, 1, items).shown).not.toContain('Best thing we ate'); expect(dayPrompts(b, 1, items).shown).toHaveLength(6)
})
test('all lists applying day prompts then 15 general, used dropped', ...)
test('isWritingPage: content page with day holding prompt or prompt-answer text', ...)
test('hasWriting is false for empty answers and true once one has text', ...)
test('fadeInk mixes toward the paper', () => { expect(fadeInk('#000000', '#ffffff', 0.45)).toBe('#737373') })
test('a book with block and prompt roles round-trips through toJson/fromJson; an unknown role still fails', ...)
test('prompt and prompt-answer take the style body font', () => { expect(roleDefault('diary', 'kraft', 'prompt-answer', 'inside').font).toBe('kalam') })
```

Build `items`/books with the existing helpers the friend-notes tests use (`tests/unit/friend-notes-apply.test.ts`).
Day facts come from `groupByDay(picked items, book.cameraOffsetsMin)` (undated dropped), places from
`book.photos[].place` via `mostCommonPlace`, chapters via `findChapters`, light via `sunLabel` (only when the item
has finite `utc` and `gps`, as `captionFor` in `autoLayout.ts` checks), altitude via `highestAlt`. First/last day =
lowest/highest `day` on the book's pages.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/unit/prompts.test.ts tests/unit/styles.test.ts`
Expected: FAIL (module not found / missing exports).

- [ ] **Step 3: Implement** the model, serialize (accept `block` as an optional string, drop it otherwise, as `noteBy`), `usesBodyFont`, `fadeInk`, and the `prompts.ts` functions above.

- [ ] **Step 4: Run** `npx vitest run tests/unit/prompts.test.ts tests/unit/styles.test.ts` and `npx tsc -b`. Expected: PASS, no type errors.

- [ ] **Step 5: Commit** — `git add src/core tests/unit && git commit` with subject `Choose writing prompts for each day`.

### Task 2: Writing page ops

**Files:**
- Modify: `src/core/prompts.ts`
- Modify: `src/core/friendNotes.ts` (export `splitNote` and `glyphEmFor`; no behaviour change)
- Test: `tests/unit/prompts-ops.test.ts`

**Interfaces:**
- Consumes: Task 1's `isWritingPage`, `writingPagesOf`, `fadeInk`; `insertIndex`, `insertPagesAfter`, `deletePage`
  from `ops.ts`; `estimateTextHeightMm`, `text` from `layout/diary.ts`; `safeBox` from `units.ts`; `pageSide` from
  `layout/spreads.ts`; `paperBase` from `paper.ts`.
- Produces:
  - `addPrompt(day: number, prompt: string, ids: { block: string; prompt: string; answer: string }): Op` — the ids
    are made by the caller so it can find and open the answer afterwards.
  - `finishAnswer(pageId: string, answerId: string, value: string | null): Op` — `null` = Escape.
  - `findElement(book: Book, elId: string): { pageId: string } | null`.

Rules (from the spec, with the builder-check calls):
- `addPrompt` targets the day's last writing page; with none, makes one after the day's last page that is not a
  friends' notes page (a page holding `friends-heading` or `friend-note` text), with `insertIndex`/`insertPagesAfter(…, true)`.
  The block goes under the page's last block (blocks only; other elements ignored), full safe-area width, left
  aligned: prompt text (role `prompt`, colour `fadeInk(ink, paperBase(page.background, page.paperColor), 0.45)`,
  size = the page's answer size − 3), then 1 mm, then an empty answer (role `prompt-answer`, 3 lines tall). The
  page's answer size is that of its existing answers, else 14 pt. If it does not fit above the safe-area bottom, the
  block goes on a new writing page straight after.
- `finishAnswer`: empty (trimmed) value, or `null` on an answer whose text is empty → remove every element of that
  block; a page left with no elements at all is removed with `deletePage`. `null` on a written answer → book
  unchanged. Otherwise set the text and restack.
- Restack a page: its blocks in top-to-bottom order (by the top of each block's first element) from the safe-area
  top; prompt height `estimateTextHeightMm(prompt, pt − 3, w, gem)`, answer height the same at `pt`, at least one
  line; 1 mm prompt→answer, 4 mm between blocks; `pt` the largest from 14 down to 10 at which all fit (prompt follows
  at pt − 3); `gem` = `glyphEmFor(book)`. Still too tall at 10 pt: whole blocks from the bottom move, in order, to the
  front of the day's next writing page (made straight after if none), which is restacked the same way. A single block
  taller than a fresh page: its answer is split with `splitNote(text, '', cap, w, gem)`; the first part stays, each
  further part is a new prompt-less block (fresh `block` id) carried on. Blocks never move back.

- [ ] **Step 1: Write the failing tests**

```ts
test('first prompt makes a notes-paper writing page right after the day, before friends notes', ...)
test('second prompt on the day reuses the page and goes under the first block', ...)
test('the new block: prompt 11 pt faint ink, empty answer 3 lines at 14 pt, shared block id', ...)
test('a day ending on a panorama left half gets its writing page after the pair', ...)          // Review Focus 1
test('the book stays a multiple of 4 and the back cover stays last', ...)
test('finishing with blank text removes the block and the now-empty page', ...)
test('Escape on an empty answer removes the block; on a written answer changes nothing', ...)  // Review Focus 2
test('a page that still has a sticker stays when its last block goes', ...)                   // Review Focus 4
test('restack sizes answers to their text and shrinks to 10 pt before moving blocks', ...)
test('overflow at 10 pt moves whole bottom blocks to the front of the next writing page', ...)
test('an answer longer than a page splits into a prompt-less continuation block; joined text is unchanged', ...)
test('a Vintage book measures with 0.6 em glyphs', ...)                                       // Review Focus 3
test('stickers on the page are not moved by a restack', ...)
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/prompts-ops.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the ops in `prompts.ts`; export `splitNote` and `glyphEmFor` from `friendNotes.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/unit/prompts-ops.test.ts tests/unit/friend-notes-apply.test.ts` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** — subject `Add prompt blocks to a day's writing page`.

### Task 3: Editor, rebuild warning and end-to-end

**Files:**
- Modify: `src/ui/Editor/MenuButton.tsx` (add `disabled?: boolean` prop, passed to the button with `title`)
- Modify: `src/ui/Editor/Editor.tsx` (Write menu after Add text; More prompts dialog; auto-edit request)
- Modify: `src/ui/Editor/SpreadView.tsx`, `src/ui/Editor/ElementBox.tsx` (auto-open inline editor; placeholder; finish through `finishAnswer`)
- Modify: `src/ui/Workspace.tsx` (rebuild and page-size confirmations)
- Create: `src/ui/Editor/PromptDialog.tsx`
- Test: `tests/unit/prompts-ui.test.tsx`, `tests/unit/workspace.test.tsx`, `tests/e2e/prompts.spec.ts`

**Interfaces:**
- Consumes: `dayPrompts`, `addPrompt`, `finishAnswer`, `findElement`, `hasWriting` from Task 1–2.
- Produces: `WRITING_WARNING` (the rebuild line) exported from `prompts.ts`; `ElementBox` props `autoEdit?: boolean`, `onAutoEdit?(): void`.

Behaviour:
- `Write` (icon `NotebookPen` from lucide-react) uses `targetPage()`; its `day` picks the prompts. No day → button
  disabled with the title. Items: `shown` then `More prompts…` (key `more`).
- `More prompts…` opens `PromptDialog` (modelled on `QrForm`): heading `More prompts`, one button per `all` prompt,
  and `Cancel`; choosing one acts as the menu would.
- Choosing a prompt: make three `uid()`s, `apply(addPrompt(day, prompt, ids))`, go to the spread holding the answer
  (`findElement`), select it and ask its `ElementBox` to open the inline editor (`autoEdit`; it clears the request with
  `onAutoEdit` once editing starts).
- Inline editor on a `prompt-answer`: placeholder `Start writing…`; on done, `apply(finishAnswer(pageId, el.id, v))`
  (including `v === null`), instead of `updateElement`.
- Workspace: append `WRITING_WARNING` to both confirmation messages when `hasWriting(book)`, after the friends' notes line.

- [ ] **Step 1: Write the failing tests**

```tsx
test('Write is disabled with the title on the cover spread', ...)
test('Write lists the 6 prompts for the target day and More prompts…', ...)
test('choosing a prompt adds the writing page and opens the answer for typing with Start writing…', ...)
test('typing and blurring keeps the text; blurring empty removes the block', ...)
test('adding and finishing are two undo steps', ...)
test('More prompts… lists all prompts and choosing one adds it', ...)
test('on a writing page, Write lists that page\'s day', ...)                    // Review Focus 5
test('rebuild confirmation adds the writing line only when an answer has text', ...)  // workspace.test.tsx
```

```ts
// tests/e2e/prompts.spec.ts
test('write about a day from a prompt', async ({ page }) => {
  // open the sample trip and build (as tests/e2e/friend-notes.spec.ts does), go to day 1,
  // Write → 'Best thing we ate', type 'Momos by the lake', click away;
  // expect a page holding 'Best thing we ate' and 'Momos by the lake', and the page count still a multiple of 4.
})
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/prompts-ui.test.tsx tests/unit/workspace.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the UI above.
- [ ] **Step 4: Run** `npx tsc -b`, `npx vitest run --maxWorkers=2`, then `npx playwright test` (alone, foreground). Expected: all pass (the `ECONNREFUSED 127.0.0.1:3000` log line is harmless).
- [ ] **Step 5: Commit** — subject `Offer writing prompts in the editor`.
