# Known-issues Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Seven small fixes after roadmap 2 (folder fallback, arrival prompts, filler pages, Pick-screen look line, title fit, QR seams, Nepali wording).

**Architecture:** Independent small changes, each with its own test, in the files named per task.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright, pdf-lib.

**Spec:** `docs/superpowers/specs/2026-12-21-known-issues-design.md`

## Global Constraints

- English books build and print exactly as before, apart from the new "Arriving in" prompt in the Write menu.
- Copy: `Can't choose your folder? Open it read-only`; prompt `Arriving in {place}`.
- No new dependency. Commits: short imperative subject plus why body; no co-author line; never commit `.claude/` or `.superpowers/`.

## Review Focus

1. A read-only open of a folder holding `travelbook.json` still offers **Continue where you left off** (Task 1 e2e).
2. Cancelling the read-only picker leaves the start card as it was, with no error (Task 1 unit test).
3. A blank page the person added before a panorama survives inserting and deleting pages elsewhere; an app filler still goes (Task 2).
4. A book saved with `filler` loads, and an older file without it loads unchanged (Task 2).
5. The QR code still decodes after the path change (Task 4, existing jsqr test).

---

### Task 1: Open a folder read-only on request

**Files:** Modify `src/platform/folder.ts` (export `pickFolderReadOnly(): Promise<TripFolder>`, the existing `pickViaInput`), `src/ui/App.tsx` (start card; `open(readOnly = false)`). Test: `tests/unit/` (start-card test next to the existing App tests), `tests/e2e/open-folder.spec.ts`.

- [ ] Failing tests: with `showDirectoryPicker` present, the start card shows the button `Can't choose your folder? Open it read-only` under **Open trip folder**; clicking it uses the plain picker (not `showDirectoryPicker`); without `showDirectoryPicker` the button is absent (the callout already covers that browser); cancelling shows no error. e2e: keep `showDirectoryPicker` defined, click the new button, set `tests/fixtures/trip`, scanning finishes and the read-only callout or download behaviour applies (Save downloads), and a fixture with a `travelbook.json` offers **Continue where you left off**.
- [ ] Run, see them fail; implement; run `npx tsc -b`, the unit tests and `npx playwright test tests/e2e/open-folder.spec.ts`; commit `Let a refused folder open read-only`.

### Task 2: Arrival prompts and marked filler pages

**Files:** Modify `src/core/prompts.ts` (`dayPrompts`), `src/core/model.ts` (`Page.filler?: true`), `src/core/layout/panorama.ts` (`fillForPanoramas` marks its pages), `src/core/ops.ts` (`dropFillers` drops only `filler` pages), `src/core/serialize.ts` (keep `filler: true`, drop other values). Test: `tests/unit/prompts.test.ts`, the ops/panorama tests.

- [ ] Failing tests: a three-day trip all in `Pokhara` offers `Arriving in Pokhara` on day 1 only; a trip Kathmandu → Kathmandu → Pokhara offers it on days 1 and 3; it is not offered again once used (as other prompts); a day with no known place gets none. Fillers: `fillForPanoramas` pages carry `filler: true`; inserting a page before a panorama pair removes an empty filler but keeps an empty page made by `insertPageAfter`; a filler with an element on it is kept; `fromJson` keeps `filler: true` and drops `filler: 'x'`; an older file loads unchanged.
- [ ] Run, fail; implement; `npx tsc -b` and full `npx vitest run --maxWorkers=2`; commit `Offer arrival prompts for every new place and keep added blank pages`.

### Task 3: The look line above Build book

**Files:** Modify `src/ui/PickScreen.tsx` (around the `StartFromLook` and Build button) and its CSS in `src/ui/theme.css`. Test: existing `tests/unit/looks-ui.test.tsx` keeps passing; add an assertion that the look line comes before the Build button in the DOM inside its own row element.

- [ ] Failing test; implement so the line sits on its own row directly above **Build book**, right-aligned with it; run tests; take screenshots of the Pick screen at 1600×900 and 1024×768 (Playwright scratch run with `tests/fixtures/trip`, deleted afterwards) and attach their paths in the report; commit `Put the look line above Build book`.

### Task 4: Titles that fit and seamless QR codes

**Files:** Modify `src/core/layout/specialPages.ts` / `specialCommon.ts` only if the test fails; `src/core/pdf/draw.ts` (`drawQr`). Test: `tests/unit/language-editor.test.ts` or a new `tests/unit/title-fit.test.ts`; the existing QR decode test.

- [ ] Failing/new test: for every language, add the five special pages to a 6×6 inch book, export through the PDF path with the trace and the text layout (`layoutText` from `src/core/pdf/text.ts` with the real fonts), and assert each title's layout is one line and not shortened. If a title fails, lower its size by the measured width (keep English sizes unchanged).
- [ ] QR: test that `drawQr` issues one `drawSvgPath` for the modules (spy on the page) and the existing decode test still passes; implement as one SVG path of all runs.
- [ ] `npx tsc -b`, full vitest, commit `Fit special-page titles in every language and draw QR codes as one shape`.

### Task 5: Nepali second read

**Files:** Modify `src/core/lang/words.ts` (Nepali only) and the Nepali section of `docs/superpowers/specs/2026-12-21-book-language-design.md`.

- [ ] Review every Nepali word, list and sentence as a careful native-level reader (wrong, unnatural or inconsistent wording, spelling consistency such as ँ/ं and nukta-free Nepali spelling), list each change with its reason in the report, apply them to both files, keep no ZWJ, run `npx vitest run tests/unit/lang-*.test.ts` (font coverage must still pass) and `npx tsc -b`; commit `Revise the Nepali word list after a second read`.
