# Better text tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bold, italic and even edges for whole text boxes, page numbers for the book, and spelling help in the book's language, printing as they look.

**Architecture:** One small core file says how a text's look is drawn; the screen (CSS) and the PDF (HarfBuzz paths) both read it. Page numbers are worked out by one core function from a volume's pages, before a printer's file adds blanks, and travel with the planned file by page id.

**Tech Stack:** TypeScript, React 19, HarfBuzz WASM, pdf-lib, Vitest, Playwright (Chromium). No new packages or files to download.

**Spec:** docs/superpowers/specs/2026-12-30-text-tools-design.md

## Global Constraints

- `bold?: true`, `italic?: true`, `justify?: true` on a text element and `pageNumbers?: true` on the book; absent when off, never `false` or `undefined`. `justify` only with `align: 'left'`. `align` gets no new value.
- Outline 0.04 em; slant tan(14 degrees), corrected to the browser's own if the pictures differ; bold estimated 8% wider; page number 9 pt times the font's usual factor.
- Books without the new keys draw, print and save exactly as before.
- Copy, exactly: "Style", "Bold", "Italic", "Amatic SC is always bold", "Even edges", "Page numbers", "Show page numbers", "In the bottom outside corner. Left off the covers, and where something lies there."
- No downloads. No device, folder or file names of a real person in code, tests or commits; use names like `example/Goa 2024`.
- Commits: short imperative subject, a body saying why, **no Co-Authored-By trailer**. Never push, merge or touch another branch.
- Code style of the files around: dense, comments in plain words saying why.

## Review Focus

- Bold text with Nepali letters in every font: borrowed letters have the same weight or outline on screen and in print (Task 2, 7).
- A long bold line that just fits: the PDF breaks it where the screen does (Task 7).
- Ctrl+B while typing: the words typed so far are neither lost nor reset (Task 3).
- A book edited in this version and opened, undone, copied or given a look: no `undefined` keys, so it is not seen as changed (Task 1).
- Page numbers on, pages moved in All pages, then exported for Prodigi in two volumes: same numbers everywhere, outside corner (Task 5, 6).

---

### Task 1: What a text's look is, saved and changed

**Files:** Create `src/core/textLook.ts`, `tests/unit/text-look.test.ts`. Modify `src/core/model.ts`, `src/core/serialize.ts`, `src/core/ops.ts`, `src/core/layout/backCover.ts` (`isAppLine`), `src/core/layout/coverWords.ts`, `coverLayout.ts`, `backPlaces.ts`, `src/core/prompts.ts`.

**Produces** (`textLook.ts`):
- `OUTLINE_EM = 0.04`, `SLANT = Math.tan(14 * Math.PI / 180)`, `BOLD_WIDER = 1.08`
- `boldKind(font: FontId, bold?: true): 'none' | 'weight' | 'outline'`: Amatic `none`; Caveat, Nunito, Playfair, Kalam `weight`; the other three `outline`; `none` when not bold.
- `justifies(el: Pick<TextEl, 'text' | 'align' | 'justify'>): boolean`: false also for text with a tab, right-to-left letters, or Han, Hiragana, Katakana, Hangul, Bopomofo, Yi, Thai, Lao, Khmer or Myanmar letters.
- `setTextLook(pageId: string, elId: string, look: { bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right' | 'justify' }): Op` (in `ops.ts`): writes or deletes the keys; `'justify'` sets `align: 'left', justify: true`, another `align` deletes `justify`. Gives back the same book when nothing changes. It does not touch `noteBy`, `said` or `part`.
- `setPageNumbers(on: boolean): Op` (in `ops.ts`), like `setKeepHome`.

- [ ] Tests first: `boldKind` for all 8 fonts; `justifies` for Latin, Nepali (true), Hebrew, Japanese, Korean, Thai, tab, `justify` absent; both ops on, off, unchanged gives the same object, no `undefined` keys; round trip through `toJson`/`parseProject`; `bold: false`, `italic: 'yes'`, `justify` beside `align: 'right'` and `pageNumbers: 1` dropped; two books differing only in `pageNumbers` are not `sameBook`; a file without the keys comes out byte for byte the same.
- [ ] Implement. `pageNumbers` joins `TOP_ORDER`.
- [ ] Tests, then code: `isAppLine` is false for a line with any of the three. Applying a look with those parts off, and a design without room for them, keeps such a line.
- [ ] Tests, then code: wherever an estimate decides whether a text element's own words fit (cover title and dates, back lines, writing answers), its width counts `BOLD_WIDER` when `boldKind(...) !== 'none'` is `'weight'`. Recognising the app's own size or place accepts both the plain and the bold estimate. Test: a long title, bolded without a refit, then the book renamed: the title is refitted; pressing bold itself moves and resizes nothing.
- [ ] Run the new tests and those of the files touched, `npx tsc -b`, commit.

### Task 2: The PDF

**Files:** Modify `src/core/pdf/text.ts`, `draw.ts`, `letters.ts`, `src/platform/letters.ts`, `src/platform/exportDeps.ts`. Test `tests/unit/text.test.ts`, `letters.test.ts`, a new `tests/unit/text-look-pdf.test.ts`.

**Consumes:** Task 1's `textLook.ts`.
**Produces:**
- `TextFonts` gains `weight?: 700` and `slant?: number`; the HarfBuzz font cache is by file and weight. `layoutText(..., align: 'left' | 'center' | 'right' | 'justify', ...)`.
- `ExportDeps.kalamBold?: ArrayBuffer`, always given by `exportDeps.ts` (`Kalam-Bold.ttf`), optional only so that tests and callers without bold need not have it; without it, Kalam is outlined.
- `DeviceLetters` methods take an optional last `look?: { weight?: 700; outline?: number; italic?: true }`, which is part of every cache key.

- [ ] Tests first: weight 700 of Caveat, Nunito and Playfair is wider and differs in path, and 400 is unchanged also when 700 was asked for first; bold Kalam uses the bold file, and is the fallback for the `weight` fonts; outline adds a stroke of `OUTLINE_EM * sizePt` with round joins and changes no width; slant moves each point by `y * SLANT` and changes no width or break; justify: every line but a paragraph's last ends at the box's width, room shared equally among its spaces, not after a line's end, a line without spaces untouched, blank lines and several spaces together safe; the device's letters stay in their justified place; without the new keys the drawn paths equal those before.
- [ ] Implement in `drawTextEl` only: added lines, captions, stamps, pieces, QR captions and the spine stay as they are. A text for which `justifies` is false is drawn left.
- [ ] Device letters: canvas font `italic`/`700`, `strokeText` for the outline, never for emoji.
- [ ] Run the PDF and letter tests, `npx tsc -b`, commit.

### Task 3: The editor

**Files:** Modify `src/ui/render/TextEl.tsx` (`textCss`), `src/ui/Editor/Inspector.tsx`, `ElementBox.tsx`, `Editor.tsx`, `Field.tsx`, `src/ui/theme.css`. Test `tests/unit/text-tools-ui.test.tsx`.

**Consumes:** `boldKind`, `justifies`, `OUTLINE_EM`, `setTextLook`.

- [ ] Tests first: CSS for each kind (`fontWeight` 700 for `weight`, else 400; `WebkitTextStroke` 0.04em in the text's colour for `outline`; `fontStyle: 'italic'`; `textAlign: 'justify'` with `textJustify: 'inter-word'`), and no new CSS keys for a plain text; the "Style" group's two buttons with `aria-pressed`; Bold disabled with its reason in Amatic SC; "Even edges" as the fourth choice and what choosing another does; the same in the phone drawer's look part; one undo step each; Ctrl/Cmd+B and I with one text selected, in the page's typing box and in the panel's and drawer's Text field, words typed so far kept; not in a photo caption, not with several things selected, not for Ctrl on a Mac; the key's own browser action is prevented when it is used.
- [ ] Implement with `setTextLook`. The typing box shows the look. Emoji are not outlined on screen either: check in Chromium, and if they are, say so in the report.
- [ ] `lang={langOf(book)}` on the fields that hold the book's own words: the typing box, Text, Caption, Stamp lines. Not on names, links or numbers. Nothing sets `spellCheck={false}`.
- [ ] Look at it in Chromium with a script and keep pictures in the scratch folder: wide, and 390 px wide.
- [ ] Run the editor's tests, `npx tsc -b`, commit.

### Task 4: Page numbers, worked out and printed

**Files:** Create `src/core/layout/pageNumbers.ts`, `tests/unit/page-numbers.test.ts`. Modify `src/core/pdf/plan.ts`, `printerFiles.ts`, `booklet.ts`, `export.ts`, `bookletPdf.ts`, `printerPdf.ts`, `draw.ts`, `src/platform/share.ts`, `src/core/printerCheck.ts`.

**Produces:**
- `interface PageMark { text: string; box: Box; align: 'left' | 'right'; font: FontId; sizePt: number; color: string }`
- `pageMark(book: Book, page: Page, index: number): PageMark | null`: `index` is the page's place in its copy or volume, front cover 0. Null when `pageNumbers` is off, for kinds `cover` and `back`, for paper that is a photo, and when any element's box, turned as it is, touches the mark's box. The box is as wide as the drawn figures need and one line high, in the bottom outside corner of `safeBox(book, pageSide(index))`.
- `pageMarks(book: Book, pages: Page[]): ReadonlyMap<string, PageMark>` by page id, empty when off.
- `PlannedFile.marks`, `BookletFile.marks` and `RunOptions.marks`, all `ReadonlyMap<string, PageMark>`; `buildPdf` without given pages makes its own.
- `drawPageMark(ctx, mark)` in `draw.ts`, after the page's elements, traced as text.

- [ ] Tests first: text, side and corner for left and right pages; every reason for null; a turned element whose box only reaches the corner by being turned, and one that no longer does; ink readable on the style's papers; marks taken from the volume before blanks, so for Prodigi, WhiteWall and a print shop's separate inside file editor page 2 prints 2 on the outside corner, and the cover stand-ins and added blanks print nothing; volumes start again at 1; a friend's copy and the booklet; flipbook; off: byte-equal traces with before.
- [ ] Implement.
- [ ] Printer check: with page numbers on and the book's `safe` smaller than the printer's, one finding `{ id: 'numbers', severity: 'against' }`: "The page numbers are {safe} mm from the edge; {name} asks for {printer.safe} mm." Test both sides of the limit and the setting off.
- [ ] Run the export, booklet, printer and share tests, `npx tsc -b`, commit.

### Task 5: Page numbers on screen

**Files:** Modify `src/ui/render/PageView.tsx`, `src/ui/PagesView.tsx`, `src/ui/Editor/BookStylePanel.tsx`, `src/ui/theme.css`. Test `tests/unit/page-numbers-ui.test.tsx`.

**Consumes:** `pageMark`, `setPageNumbers`.

- [ ] Tests first: the editor's pages and All pages show the mark, `aria-hidden`, no pointer events; it goes when something is moved over the corner; previews on the Crew screen and in Book style show none (a page whose id is not in the book gets none; Book style's previews use the book's real pages, so they need a prop saying so); in All pages numbers follow a move, a delete and the tick box, while with numbers off a page that only got another number is still not drawn again; the tick box, its hint tied by `aria-describedby`, one undo step.
- [ ] Implement after "Day headings" in Book style.
- [ ] Run the page view and Book style tests, `npx tsc -b`, commit.

### Task 6: In a real browser

**Files:** Create `tests/e2e/text-tools.spec.ts`.

- [ ] For each of the 8 fonts, plain, bold, italic, both and with even edges, with Latin, Nepali, an emoji and a sign such as ★: the lines the screen breaks (read with `Range`) are the lines the PDF is given (the export's trace, or `layoutText` run in the page), and word places agree within 0.5% of the box's width.
- [ ] One bold (weight), one outlined and one slanted word drawn on screen and rendered from the PDF: the pictures' ink overlaps by at least 90%. Correct `SLANT` and `OUTLINE_EM` if they don't.
- [ ] A person's path at 1440 and at 390 px: type, B, I, Even edges, page numbers on, save, open again, export. Everything is still there.
- [ ] Run the new spec three times in a row, then commit.
