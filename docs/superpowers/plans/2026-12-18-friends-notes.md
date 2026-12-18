# Friends' Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crew members fill in an offline notes file; the owner brings it back and the notes land on friends' notes pages after the right days.

**Architecture:** A pure core module `src/core/friendNotes.ts` builds the friend's HTML file, reads a returned file, and applies notes to the book as one op. The model gains two text roles and a `noteBy` field. The crew screen gets two buttons.

**Tech Stack:** TypeScript, React 19, Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-friends-notes-design.md`

## Global Constraints

- Saved format stays `version: 1`. New text roles `friends-heading`, `friend-note`; new optional text field `noteBy: string`.
- File names: `notes-for-<name>.html` (owner → friend) and `notes-from-<name>.html` (friend's save); `<name>` made file-safe.
- JSON block: `<script type="application/json" id="tb-notes">` holding `{ kind: "travel-book-notes", v: 1, memberId, memberName, title, days: [{ date, label }], notes: { [date]: string }, other: string }`; `<` escaped as `<` inside it. The page's `<meta>` CSP: `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`.
- Day label: `Day N · 3 Nov · Kathmandu` (place left out when unknown). Days without a real date are left out.
- Notes: trimmed, at most 2,000 characters each (cut, not rejected).
- Messages, exactly: wrong book or removed member → `This notes file is for another book or a crew member who has been removed.`; success → `Added Priya's notes: 5 days and a closing note.` (`1 day`; `and a closing note` only when `other` is non-empty; no days → `Added Priya's notes: a closing note.`). A file with no readable `tb-notes` block → `This isn't a Travel Book notes file.`
- Friends' notes page: `content` page, `day` set, notes paper; heading `Notes from friends · Day 3` (role `friends-heading`); one text per note, role `friend-note`, text `<note>\n— <memberName>`, `noteBy` = member id; 14 pt down to 10 pt; 4 mm gaps; crew order. The "Anything else" page: heading `Notes from friends`, no `day`; dates that are not book days go here as `<d Mon>: <note>`.
- No `Co-Authored-By` line in any commit; never push.

## Review Focus

1. A note containing `</script>`, `<img onerror=…>`, quotes and emoji: survives the round trip as text and never runs.
2. A returned file whose JSON is malformed, has extra fields, a non-string note, or 50,000-character notes: rejected or cut, never thrown into the UI.
3. Re-importing the same friend after the owner edited one of their notes: the edited note stays; the others are replaced.
4. A day whose last page is half of a panorama pair: the notes page goes after the pair.
5. A book whose end is padded with blank notes pages: the "Anything else" page lands before them and the book re-pads to a multiple of 4.

---

### Task 1: Roles, `noteBy`, and the edit rule

**Files:**
- Modify: `src/core/model.ts`, `src/core/serialize.ts`, `src/core/styles.ts`, `src/core/ops.ts` (`updateElement`), `src/core/pieces.ts` (export `realDayDate`)
- Test: `tests/unit/friend-notes-model.test.ts`

**Interfaces:**
- Produces: `TextEl.noteBy?: string`; roles `friends-heading`, `friend-note`; `export function realDayDate(book: Book, day: number, items: MediaItem[]): string | null`.

- [ ] **Step 1: Failing tests:** serialize round-trips both roles and `noteBy`; a non-string `noteBy` is dropped on load; `roleDefault` gives the body font to `friend-note` and the heading font to `friends-heading`; `updateElement` with `{ text }` on an element with `noteBy` removes `noteBy`; with `{ box }` or `{ color }` keeps it.
- [ ] **Step 2: Run** `npx vitest run tests/unit/friend-notes-model.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx tsc -b`, `npx vitest run` — PASS.
- [ ] **Step 5: Commit** "Let text remember which friend wrote it" (why-body).

### Task 2: The notes file, both ways

**Files:**
- Create: `src/core/friendNotes.ts` (file part)
- Test: `tests/unit/friend-notes-file.test.ts`, `tests/e2e/friend-notes.spec.ts`

**Interfaces:**
- Consumes: `realDayDate` (Task 1).
- Produces:
  - `interface NotesFile { memberId: string; memberName: string; title: string; days: { date: string; label: string }[]; notes: Record<string, string>; other: string }`
  - `notesFileDays(book: Book, items: MediaItem[]): { date: string; label: string }[]`
  - `notesFileHtml(file: NotesFile): string`
  - `readNotesFile(text: string): NotesFile | null`
  - `notesFileName(kind: 'for' | 'from', name: string): string`

- [ ] **Step 1: Failing tests:** `notesFileHtml` → `readNotesFile` round-trips notes holding `</script>`, `<img onerror=x>`, quotes, new lines and emoji; the HTML has the CSP meta and no `http`/`https` URLs; `readNotesFile` returns null for plain HTML, malformed JSON, wrong `kind`/`v`, non-string fields, bad dates; cuts a 50,000-character note to 2,000; `notesFileDays` leaves out a day with no real date and builds the label with and without a place; `notesFileName` makes `Priya / K.` file-safe. Playwright: write the HTML to a temp file, open it via `file://`, type in a day's box and "Anything else", click "Save my notes", read the download, and check `readNotesFile` on it gives the typed notes; reopen the downloaded file and see the notes in the boxes.
- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** The page's script reads the JSON block on load, fills the boxes, and on save rebuilds the whole document string (same template, new JSON) and downloads it with a Blob and `<a download>`.
- [ ] **Step 4: Run** `npx tsc -b`, `npx vitest run`, `npx playwright test` alone — PASS.
- [ ] **Step 5: Commit** "Make an offline notes file a friend can fill in" (why-body).

### Task 3: Notes land in the book, and the crew screen buttons

**Files:**
- Modify: `src/core/friendNotes.ts` (book part), `src/ui/CrewScreen.tsx`
- Test: `tests/unit/friend-notes-apply.test.ts`, `tests/unit/crew-screen.test.tsx`, `tests/e2e/friend-notes.spec.ts`

**Interfaces:**
- Consumes: Task 1 and Task 2 interfaces; `insertIndex`, `keepSides`, `deletePage`/`repad` from `src/core/ops.ts`; `downloadBlob` from `src/platform/download.ts`.
- Produces: `addFriendNotes(file: NotesFile, items: MediaItem[]): Op` and `friendNotesSummary(file: NotesFile, book: Book, items: MediaItem[]): string` (the success message), or one function returning both — builder's choice, named in the report.

- [ ] **Step 1: Failing tests:** notes for days 1 and 3 → a friends' notes page right after each day's last page, heading and notes as in Global Constraints, `noteBy` set; a second friend's notes for day 3 join the same page in crew order; re-import of friend A replaces A's notes but keeps one the owner edited (no `noteBy`) and keeps friend B's; a page left with only its heading is removed; a day ending in a panorama pair gets its page after the pair; the "Anything else" page lands before trailing blank notes pages and the book stays a multiple of 4; a date not in the book goes to that page as `3 Nov: …`; notes too long for one page continue on a second page for the same day and no text is under 10 pt; wrong member id → the exact message, book unchanged; summary messages exactly as specified. Crew screen: "Notes file" calls `downloadBlob` with `notes-for-<name>.html`; "Add notes from a friend" with a valid file applies the op (one undo step) and shows the summary; an invalid file shows the matching message.
- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx tsc -b`, `npx vitest run`, then `npx playwright test` alone (add an e2e: save the notes file from the crew screen, fill it in via `file://`, bring it back, see the friends' notes page in the editor) — PASS.
- [ ] **Step 5: Commit** "Bring friends' notes into the book" (why-body).
