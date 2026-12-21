# Book Language Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Book language setting (English, Hindi, Nepali, French, Spanish, German) that every date and heading the app writes into a book follows, with language changes that never touch words the person changed.

**Architecture:** One `src/core/lang/` module holds the word lists, the date and number formatters, and `say(lang, said)`, which renders a recorded `Said` (a key plus arguments) as text. Every writer stores the `Said` next to the text it writes; `setLanguage` re-renders each value whose text still equals the old language's rendering. Text drawn at PDF time and weather/mood names follow `book.lang` directly.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-21-book-language-design.md` — the word tables, formats and examples in it are the exact values for every task. Copy them from the spec; never retype them from memory.

## Global Constraints

- English output stays byte-for-byte as today; every existing test that reads English text keeps passing unchanged.
- No new dependency, no new font, no `Intl` date or number formatting for printed text (`Intl.Segmenter` already used for grapheme cutting is fine).
- `LangId = 'en' | 'hi' | 'ne' | 'fr' | 'es' | 'de'`; `Book.lang` is absent for English and one of the other five otherwise.
- Select label: `Book language`. Options, in order: `English`, `हिन्दी (Hindi)`, `नेपाली (Nepali)`, `Français (French)`, `Español (Spanish)`, `Deutsch (German)`.
- Hint under the select: `Dates and headings the app writes. Words you changed stay as they are.`
- Note for unmarked older books: `Pages built before this version keep their headings. Rebuild layout to write them in {language}.` — `{language}` is the option's own name before the bracket (`English`, `हिन्दी`, `नेपाली`, `Français`, `Español`, `Deutsch`).
- A language change is one undo step, keeps no version, and moves/resizes/lays out nothing.
- App words are never accent-folded; place names keep today's `placeFor` folding.
- Old files load unchanged; unknown `lang` or a damaged `said` is dropped on read, never failing the load.
- Commits: short imperative subject plus a why body; no `Co-Authored-By` or any co-author line; never commit `.claude/` or `.superpowers/`.

## Review Focus

1. Switching English → French → German → English returns every unedited value to its original English text exactly (Task 2 round-trip test).
2. A value the person edited, then a language switch, then a switch back: it stays as they typed both times (Task 2 test).
3. A book built before this version (no records): "Put place names in day headings" and the crew-stamp refresh still find their English text (Task 3 test).
4. Longer words in a fixed box: a French or German special-page title stays inside the safe box, shrinking as typed text does (Task 4 test).
5. A file with `lang: 'xx'`, a `said` with an unknown key, or wrong argument types loads, with those dropped (Task 2 test).

---

### Task 1: Word lists, formatters and `say`

**Files:**
- Create: `src/core/lang/words.ts`, `src/core/lang/format.ts`, `src/core/lang/say.ts`, `src/core/lang/index.ts` (re-exports)
- Test: `tests/unit/lang-format.test.ts`, `tests/unit/lang-say.test.ts`, `tests/unit/lang-words.test.ts`

**Interfaces:**
- Produces:
  - `type LangId = 'en' | 'hi' | 'ne' | 'fr' | 'es' | 'de'`; `LANGS: readonly LangId[]` in that order; `LANG_LABEL: Record<LangId, string>` (the option labels); `LANG_NAME: Record<LangId, string>` (the name used in the note); `langOf(book: { lang?: LangId }): LangId` (absent → `'en'`).
  - `WORDS: Record<LangId, Words>` — one object per language with the same keys: months, short months, weekdays, number words 1–12, every row of the spec's word tables, `packing: string[]` (8), `awards: string[]` (10), `weather: Record<string, string>` and `mood: Record<string, string>` keyed by the existing `WEATHER`/`MOOD` keys in `src/core/pieces.ts`, piece samples, back-cover lines.
  - Formatters in `format.ts`, all `(lang: LangId, …) => string`: `dayMonth(lang, iso)`, `shortDate(lang, iso)`, `dayLineText(lang, iso, highestM: number | null)`, `dateRange(lang, [a, b])` (today's `formatRange`), `chapterRange(lang, first, last)`, `km(lang, value)` (today's `distanceLabel` rule: whole above 10, one decimal below, with the language's decimal mark), `copyLine(lang, name)`, `volumeLine(lang, v, lo: number | null, hi: number | null)`, `photoMissing(lang)`.
  - `type SayArg = string | number | null`; `interface Said { key: SayKey; args?: SayArg[] }`; `SAY_KEYS: readonly SayKey[]`; `say(lang: LangId, s: Said): string`. Stamps render as lines joined by `\n`.
  - `SayKey` and its arguments (exactly these): `day` [n]; `dayPlace` [n, place]; `dayLine` [iso, highestM|null]; `caption` [n, iso]; `captionSun` [n, 'sunrise'|'sunset']; `range` [a, b]; `chapterDates` [first, last, count]; `crewTitle`; `crewStamp` [year|null]; `dedicationLabel`; `dedicationCrew`; `specialTitle` [kind: 'stats'|'packing'|'moments'|'awards'|'map']; `statLabel` ['days'|'photos'|'places'|'km'|'crew']; `statsStamp`; `packing` (the `– {line}` lines joined by `\n`, as `specialPages.ts:179` prints them); `award` [i] (cycled by index as today); `momentCaption` [n, iso]; `routeLine` [km]; `north`; `friendsHeading` [n|null]; `friendNoteUndated` [iso, note, name]; `blurb` [days, a, b, crewCount, singleName|null]; `facts` [days, photos, places, km]; `until`; `madeWith`; `newText`; `newStamp` [year]; `qrCaption`; `pieceSample` ['train'|'wish'|'everyone'|'home']; `pieceDate` [iso]; `distance` [km].

- [ ] **Step 1: Write the failing format tests** — `tests/unit/lang-format.test.ts`, one `describe` per language, asserting every row of the spec's "Formats" table and the Nepali examples, plus:

```ts
expect(dayMonth('fr', '2024-11-01')).toBe('1er nov.')
expect(dateRange('de', ['2024-11-05', '2024-11-09'])).toBe('5.–9. November 2024')
expect(dateRange('es', ['2024-11-05', '2024-11-05'])).toBe('5 de noviembre de 2024')
expect(dateRange('hi', ['2026-12-30', '2027-01-02'])).toBe('30 दिसंबर 2026 – 2 जनवरी 2027')
expect(chapterRange('de', '2024-11-03', '2024-11-05')).toBe('3.–5. Nov.')
expect(dayLineText('fr', '2024-11-14', 4380)).toBe('jeu. 14 nov. 2024 · jusqu\'à 4\u00a0380 m')
expect(dayLineText('de', '2024-11-14', 4380)).toBe('Do. 14. Nov. 2024 · bis 4.380 m')
expect(km('fr', 3.4)).toBe('3,4 km'); expect(km('en', 3.4)).toBe('3.4 km')
expect(copyLine('ne', 'Atish')).toBe('Atishको प्रति')
expect(volumeLine('es', 2, 7, 12)).toBe('Volumen 2 · Días 7–12')
// English matches today's functions for a spread of dates (import the current shortDate/formatRange/dayLine/chapterDates and compare).
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/lang-format.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement `words.ts` and `format.ts`** with the spec's tables verbatim. Dates are split, never parsed (as `dates.ts` does); the weekday uses `Date.UTC(...).getUTCDay()` as `dayLine.ts` does.
- [ ] **Step 4: Run** the format test — Expected: PASS.
- [ ] **Step 5: Write the failing `say` and words tests**:
  - `lang-say.test.ts`: for every language, `say` of `day` [3], `dayPlace` [3, 'Pokhara'], `blurb` for 1, 2 and 13 days with crew 1 (`{name}`) and 3, `facts` [1, 1, 1, 0] and [3, 248, 12, 86], `crewStamp` [2024] → `CREW\n2024` in English; German possessive `Hans' Reise.` and `Annas Reise.`; Hindi blurb ends with `।`; every English rendering equals what today's code prints (`backBlurb`, `backFacts`, `dayHeading`, `PACKING_LINES`, `AWARDS`, `MAP_TITLE`, …).
  - `lang-words.test.ts`: every language has every key with the same array lengths as English; every character of every word list is in every bundled font (load `public/fonts/*.ttf` with `harfbuzzjs` as `src/core/pdf/text.ts` does; Devanagari characters are checked against Kalam only).
- [ ] **Step 6: Run** both — Expected: FAIL.
- [ ] **Step 7: Implement `say.ts`.**
- [ ] **Step 8: Run** `npx vitest run tests/unit/lang-*.test.ts` and `npx tsc -b` — Expected: PASS, clean.
- [ ] **Step 9: Commit** `Add word lists for six book languages`.

### Task 2: The setting, records and changing language

**Files:**
- Modify: `src/core/model.ts` (Book, Element), `src/core/serialize.ts`, `src/core/bookLook.ts` (Look, lookOf, applyLook), `cleanLook` in `serialize.ts`
- Create: `src/core/language.ts`
- Test: `tests/unit/language.test.ts`, additions to `tests/unit/book-look.test.ts` and `tests/unit/looks-store.test.ts`

**Interfaces:**
- Consumes: Task 1 `LangId`, `LANGS`, `Said`, `SAY_KEYS`, `say`, `langOf`.
- Produces:
  - `Book.lang?: Exclude<LangId, 'en'>`; `Book.langReady?: true`.
  - Records: text element `said?: Said`; stamp element `said?: Said`; photo element `captionSaid?: Said`; piece element `fieldsSaid?: Record<string, Said>`; qr element `captionSaid?: Said`.
  - `setLanguage(lang: LangId): Op` in `src/core/language.ts`.
  - `rendered(book: Book, s: Said): string` = `say(langOf(book), s)` (writers in Tasks 3–4 use it).
  - `Look.lang?: Exclude<LangId, 'en'>`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/language.test.ts` (build pages by hand with recorded elements of every kind above):
  - `setLanguage('fr')` rewrites a text whose text equals `say('en', said)` to `say('fr', said)`; sets `book.lang = 'fr'`; leaves boxes, sizes and every non-recorded field untouched.
  - An edited value (text ≠ old rendering) keeps its text and loses its record; switching back to English leaves it too.
  - Round trip en → fr → de → en returns every unedited value's original text (`toEqual` on the pages).
  - `setLanguage('en')` removes `lang`; setting the current language returns the same book object.
  - Stamp lines, photo captions, piece fields and qr captions follow the same rule.
  - `fromJson` drops `lang: 'xx'`, a `said` with an unknown key, a `said` whose args are not string/number/null, and loads the rest; keeps a valid `lang`, `langReady` and `said`.
  - Look: `lookOf` carries `lang`; `applyLook` with `lang: 'hi'` sets it and rewrites like `setLanguage`; a look without `lang` sets English; `cleanLook` drops an unknown `lang`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/language.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the model fields, `cleanSaid` and `lang`/`langReady` reading in `serialize.ts` (same style as `cleanPageLook`), `setLanguage`, and the Look changes (`applyLook` ends with `setLanguage(look.lang ?? 'en')`).
- [ ] **Step 4: Run** the tests, the full `npx vitest run --maxWorkers=2` and `npx tsc -b` — Expected: PASS.
- [ ] **Step 5: Commit** `Record what the app wrote so a language change can rewrite it`.

### Task 3: Build-time words in the book's language

**Files:**
- Modify: `src/core/dates.ts`, `src/core/dayLine.ts`, `src/core/layout/autoLayout.ts`, `src/core/layout/diary.ts`, `src/core/layout/chapters.ts`, `src/core/dayPlace.ts`, `src/core/crew.ts`, `src/core/layout/backCover.ts`, `src/core/look.ts` (cover-design switch back text)
- Test: `tests/unit/language-build.test.ts`

**Interfaces:**
- Consumes: Task 1 formatters and `Said` keys; Task 2 `rendered`, records, `langReady`.
- Produces: every build-time writer stores `said` (or `captionSaid`) for what it wrote; `autoLayout` sets `langReady: true`. The old English-only helpers (`shortDate`, `formatRange`, `chapterDates`, `dayLine`, `dayHeading`, `backBlurb`, `backFacts`) either take the book's language or delegate to Task 1 with `'en'`; keep their current English signatures working for existing callers and tests.

- [ ] **Step 1: Write the failing tests**:
  - A Hindi book built by `autoLayout` has day headings `दिन 1` (and `दिन 1 · {place}` when a place is known), Hindi day lines, Hindi cover dates and back cover, a Hindi crew page title and stamp, a Hindi dedication label, Hindi draft captions; every one carries a `said` whose `say('hi', said)` equals its text; `langReady` is true.
  - An English book builds exactly as before (compare to a build of the same input on `main`'s behaviour: the existing layout tests already pin this; add one asserting the recorded `said` renders to the same English text).
  - "Put place names in day headings" on a French book turns an unedited `Jour 2` into `Jour 2 · {place}` and records `dayPlace`; on a book with no records it still turns `Day 2` into `Day 2 · {place}` (today's regex kept as the fallback for unrecorded English headings).
  - The crew stamp refresh finds a recorded crew stamp in any language, and an unrecorded `CREW` stamp as today.
  - `refreshBackBlurb`, `fillBackCover` and the cover-design switch write the blurb/lines in the book's language and record them; an edited blurb stays.
- [ ] **Step 2: Run** `npx vitest run tests/unit/language-build.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the writers. Place names stay folded with `placeFor` and are stored folded in the `dayPlace` args.
- [ ] **Step 4: Run** the new tests, the full vitest run and `npx tsc -b` — Expected: PASS.
- [ ] **Step 5: Commit** `Write build-time dates and headings in the book's language`.

### Task 4: Editor-time and PDF-time words

**Files:**
- Modify: `src/core/layout/specialPages.ts`, `src/core/layout/routeMap.ts`, `src/core/layout/dayRoute.ts`, `src/core/friendNotes.ts`, `src/core/pieces.ts` (`sampleFields`, `newPiece`, `pieceParts(el, theme, lang)`), `src/core/qrCode.ts`, `src/ui/Editor/QrForm.tsx`, `src/ui/Editor/Editor.tsx` (Add text, Add stamp), every `pieceParts` caller (editor render, `src/core/pdf/draw.ts`, the flipbook renderer), `src/core/pdf/plan.ts` (copy line), `src/core/pdf/volumes.ts`, `src/core/pdf/draw.ts` (Photo missing)
- Test: `tests/unit/language-editor.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `pieceParts(el: PieceEl, theme: StyleId, lang: LangId): Part[]`; `newStamp`/`newText` defaults from `say`; QR form initial caption `say(lang, { key: 'qrCaption' })`, recorded only when inserted unchanged.

- [ ] **Step 1: Write the failing tests** (German and Nepali books, plus English unchanged):
  - Each special page's title, stats labels, date card, stamp, packing lines, awards and Best moments captions render in the book's language and carry records.
  - Every language's special-page titles stay inside the safe box (`title` box within `safeBox`), for a 6×6 inch book.
  - Route line, north letter and Day details distance (`3,4 km` in German).
  - Friend-note headings (`Grüße von Freunden · Tag 3`) and an undated note's date.
  - A new piece's sample fields and date; a German day piece draws `Teils bewölkt` and `Begeistert` for the existing partly-cloudy and loved-it keys of `WEATHER`/`MOOD`.
  - Add text gives `Liebes Tagebuch…`, Add stamp `BESUCHT` with the year; the QR caption pre-fill is `Zum Ansehen scannen`, recorded when unchanged and not recorded when edited.
  - PDF: the friend copy line, the volume line and the missing-photo text use the book's language (use the PDF trace as the existing export tests do).
- [ ] **Step 2: Run** `npx vitest run tests/unit/language-editor.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new tests, the full vitest run and `npx tsc -b` — Expected: PASS.
- [ ] **Step 5: Commit** `Write editor and export words in the book's language`.

### Task 5: The Book language select

**Files:**
- Modify: `src/ui/Editor/BookStylePanel.tsx`
- Test: `tests/unit/language-ui.test.tsx`, `tests/e2e/language.spec.ts`

**Interfaces:**
- Consumes: Task 1 `LANGS`, `LANG_LABEL`, `LANG_NAME`, `langOf`; Task 2 `setLanguage`.

- [ ] **Step 1: Write the failing unit tests** (follow `tests/unit/book-style.test.tsx`): the select sits under the style choice with the label, the six options in order and the hint; choosing `Français (French)` applies `setLanguage('fr')` as one undo step and keeps no version; a book with pages and no `langReady` shows the note with the chosen language's name; a book with no pages or with `langReady` shows no note.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the select and note.
- [ ] **Step 4: Write the e2e test** `tests/e2e/language.spec.ts` (open a trip folder as `tests/e2e/versions.spec.ts` does, build): open Book style, pick `हिन्दी (Hindi)`; the first day heading reads `दिन 1`; undo; it reads `Day 1`.
- [ ] **Step 5: Run** `npx tsc -b`, `npx vitest run --maxWorkers=2`, then `npx playwright test` alone in the foreground — Expected: all pass.
- [ ] **Step 6: Commit** `Offer a book language in Book style`.
