// Friends' notes: the offline file a friend fills in, and the reading of the file that comes back. The returned file
// is untrusted: only the JSON in its data block is read (never parsed as HTML, never run), and every field is checked.
import { MONTHS } from './dates'
import { dayPlace } from './dayPlace'
import type { MediaItem } from './media'
import type { Said } from './lang'
import { rendered } from './language'
import { estimateTextHeightMm, saidText, text } from './layout/diary'
import { pageSide } from './layout/spreads'
import type { Book, Element, Page } from './model'
import { markUsed } from './model'
import { deletePage, insertIndex, insertPagesAfter, type Op } from './ops'
import { realDayDate } from './pieces'
import { STYLES, stylePaper } from './styles'
import { safeBox } from './units'

export interface NotesFile {
  memberId: string; memberName: string; title: string
  days: { date: string; label: string }[]
  notes: Record<string, string>
  other: string
}

const MAX_NOTE = 2000
const MAX_ENTRIES = 400
export const MAX_NOTES_FILE_BYTES = 2_000_000
const MAX_OFF_DAY_NOTES = 20 // notes for dates that are not days of the book
const MAX_FIELD = 500 // ids, names, titles and day labels

/** A real calendar date written YYYY-MM-DD. */
function isDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

/** The book's days that have a real date, in day order, each with its label: `Day 3 · 5 Nov · Kathmandu`. */
export function notesFileDays(book: Book, items: MediaItem[]): { date: string; label: string }[] {
  const days = [...new Set(book.pages.flatMap((p) => (p.day === undefined ? [] : [p.day])))].sort((a, b) => a - b)
  return days.flatMap((day) => {
    const date = realDayDate(book, day, items)
    if (!date || !isDate(date)) return []
    const place = dayPlace(book, day)
    return [{ date, label: `Day ${day} · ${+date.slice(8)} ${MONTHS[+date.slice(5, 7) - 1]}${place ? ` · ${place}` : ''}` }]
  })
}

/** `notes-for-<name>.html` (owner to friend) or `notes-from-<name>.html` (the friend's save), the name made file-safe. */
export function notesFileName(kind: 'for' | 'from', name: string): string {
  const safe = name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
  return `notes-${kind}-${safe || 'friend'}.html`
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** The data block's JSON: `<` and the two line separators escaped, so the text can never close the script tag. */
function dataJson(f: NotesFile): string {
  return JSON.stringify({ kind: 'travel-book-notes', v: 1, ...f })
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

// The page script. It holds no data: it reads the data block, fills the boxes with .value, and on save writes the
// current notes back into the data block of its own document and downloads that document, so the saved copy comes
// from the same template. Nothing the friend types is ever read as markup.
const PAGE_SCRIPT = `
(function () {
  var block = document.getElementById('tb-notes');
  var data;
  try { data = JSON.parse(block.textContent); } catch (e) { return; }
  var boxes = Array.prototype.slice.call(document.querySelectorAll('textarea[data-date]'));
  boxes.forEach(function (b) { var v = data.notes && data.notes[b.getAttribute('data-date')]; if (typeof v === 'string') b.value = v; });
  var other = document.getElementById('tb-other');
  if (typeof data.other === 'string') other.value = data.other;
  document.getElementById('tb-save').addEventListener('click', function () {
    var notes = {};
    boxes.forEach(function (b) { var v = b.value.trim(); if (v) notes[b.getAttribute('data-date')] = v; });
    data.notes = notes;
    data.other = other.value.trim();
    var saved = document.getElementById('tb-saved');
    saved.hidden = true;
    block.textContent = JSON.stringify(data).replace(/</g, '\\\\u003c').replace(/\\u2028/g, '\\\\u2028').replace(/\\u2029/g, '\\\\u2029');
    var text = '<!doctype html>\\n' + document.documentElement.outerHTML;
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/html' }));
    a.download = document.body.getAttribute('data-save-as') || 'notes.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    saved.hidden = false;
  });
})();
`

const STYLE = `
body { font: 16px/1.5 Georgia, serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; color: #222; background: #fbf8f1; }
h1 { font-size: 1.6rem; margin-bottom: .25rem; }
label { display: block; font-weight: bold; margin-top: 1.25rem; }
textarea { display: block; width: 100%; box-sizing: border-box; min-height: 6rem; margin-top: .25rem; padding: .5rem; font: inherit; border: 1px solid #b9ae98; border-radius: 6px; background: #fff; }
button { margin-top: 1.5rem; padding: .6rem 1.2rem; font: inherit; border: 0; border-radius: 6px; background: #3b6e5a; color: #fff; cursor: pointer; }
`

/** The page a friend fills in: one box per day, "Anything else", and a button that saves a copy with their notes. */
export function notesFileHtml(file: NotesFile): string {
  const sections = file.days.map((d) =>
    `<label>${esc(d.label)}<textarea maxlength="${MAX_NOTE}" data-date="${esc(d.date)}"></textarea></label>`).join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(file.title)} · notes from ${esc(file.memberName)}</title>
<style>${STYLE}</style>
</head>
<body data-save-as="${esc(notesFileName('from', file.memberName))}">
<h1>${esc(file.title)}</h1>
<p>Hi ${esc(file.memberName)}! Write what you remember of each day, then press Save my notes and send the saved file back.</p>
${sections}
<label>Anything else<textarea maxlength="${MAX_NOTE}" id="tb-other"></textarea></label>
<button type="button" id="tb-save">Save my notes</button>
<p id="tb-saved" hidden>Saved. Send the downloaded file back to the book's maker.</p>
<script type="application/json" id="tb-notes">${dataJson(file)}</script>
<script>${PAGE_SCRIPT}</script>
</body>
</html>
`
}

const OPEN = /<script type="application\/json" id="tb-notes">([\s\S]*?)<\/script>/

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const field = (v: unknown): string | null => (typeof v === 'string' && v.length <= MAX_FIELD ? v : null)
const note = (s: string): string => s.trim().slice(0, MAX_NOTE).trim()

/** The notes a returned file holds, or null when it has no readable, valid data block. Never throws. */
export function readNotesFile(text: string): NotesFile | null {
  if (typeof text !== 'string' || text.length > MAX_NOTES_FILE_BYTES) return null
  const m = OPEN.exec(text)
  if (!m) return null
  try {
    const o: unknown = JSON.parse(m[1])
    if (!isObject(o) || o.kind !== 'travel-book-notes' || o.v !== 1) return null
    const memberId = field(o.memberId), memberName = field(o.memberName), title = field(o.title)
    if (memberId === null || memberName === null || title === null) return null
    if (!Array.isArray(o.days) || o.days.length > MAX_ENTRIES || !isObject(o.notes) || typeof o.other !== 'string') return null
    const days: NotesFile['days'] = []
    for (const d of o.days) {
      if (!isObject(d)) return null
      const label = field(d.label)
      if (typeof d.date !== 'string' || !isDate(d.date) || label === null) return null
      days.push({ date: d.date, label })
    }
    const entries = Object.entries(o.notes)
    if (entries.length > MAX_ENTRIES) return null
    const notes: Record<string, string> = {}
    const dayDates = new Set(days.map((d) => d.date))
    let offDay = 0
    for (const [date, v] of entries) {
      if (!isDate(date) || typeof v !== 'string') return null
      const n = note(v)
      if (!n) continue
      if (!dayDates.has(date) && ++offDay > MAX_OFF_DAY_NOTES) continue
      notes[date] = n
    }
    return { memberId, memberName, title, days, notes, other: note(o.other) }
  } catch {
    return null
  }
}

// ---- Bringing a friend's notes into the book ----

export const WRONG_BOOK = 'This notes file is for another book or a crew member who has been removed.'
export const FRIENDS_NOTES_WARNING = " Friends' notes are removed too; bring their files in again afterwards."
export const EMPTY_NOTES_FILE = 'This file has no notes yet, so nothing was changed.'
export const NOT_A_NOTES_FILE = "This isn't a Travel Book notes file."
const GAP_MM = 4
const START_PT = 14
const MIN_PT = 10
const HEADING_PT = 16

/** A note as placed on a page: its text, whose it is, and what the app wrote when the whole line is the app's. */
interface Note { text: string; by: string; said?: Said }

type TextEl = Extract<Element, { type: 'text' }>
const isFriendNote = (e: Element): e is TextEl => e.type === 'text' && e.role === 'friend-note'
const isHeading = (e: Element) => e.type === 'text' && e.role === 'friends-heading'
const hasHeading = (p: Page) => p.elements.some(isHeading)

/** The message for a file this book cannot take (its member is not in the crew), or null when it can be added. */
export function friendNotesProblem(file: NotesFile, book: Book): string | null {
  return book.crew.some((m) => m.id === file.memberId) ? null : WRONG_BOOK
}

/** True when the file holds no day note and no closing note: importing it changes nothing. */
/** True when the book holds any friend's note. */
export const hasFriendNotes = (b: Book): boolean => b.pages.some((p) => p.elements.some(isFriendNote))

export const friendNotesEmpty = (file: NotesFile): boolean => Object.keys(file.notes).length === 0 && !file.other

/** The success message, with the member's current name in the book: `Added Priya's notes: 5 days and a closing note.` */
export function friendNotesSummary(file: NotesFile, book: Book): string {
  const name = book.crew.find((m) => m.id === file.memberId)?.name ?? file.memberName
  const n = Object.keys(file.notes).length
  const parts = [...(n ? [`${n} ${n === 1 ? 'day' : 'days'}`] : []), ...(file.other ? ['a closing note'] : [])]
  return `Added ${name}'s notes: ${parts.length ? parts.join(' and ') : 'nothing new'}.`
}

/** Takes the member's notes out of every page; a page left with only its heading is deleted through deletePage. */
function removeOld(b: Book, memberId: string): Book {
  const emptied: string[] = []
  const pages = b.pages.map((p) => {
    if (!p.elements.some((e) => isFriendNote(e) && e.noteBy === memberId)) return p
    const elements = p.elements.filter((e) => !(isFriendNote(e) && e.noteBy === memberId))
    if (elements.every(isHeading)) emptied.push(p.id)
    return markUsed({ ...p, elements })
  })
  return emptied.reduce((acc, id) => deletePage(id)(acc), { ...b, pages })
}

/** Wider glyph estimate (em) for monospace body fonts, so Vintage notes do not spill past their boxes. */
export const glyphEmFor = (b: Book): number => (STYLES[b.theme].bodyFont === 'special-elite' ? 0.6 : 0.5)

/** The bottom of everything on a page, in mm (0 when empty). */
const lowest = (p: Page) => p.elements.reduce((y, e) => Math.max(y, e.box.y + e.box.h), 0)

/**
 * Places `notes` (already worded) on the page: under its lowest element, at the largest size from 14 pt down to
 * 10 pt at which they all fit, else as many as fit at 10 pt. A page just made for these notes (`justMade`) with no room for even one takes one anyway;
 * an existing page takes none, so the caller makes a new page.
 * Returns the page and how many notes it took.
 */
function fillPage(b: Book, page: Page, side: 'left' | 'right', notes: Note[], heading: Said | null, justMade: boolean): { page: Page; taken: number } {
  const area = safeBox(b, side)
  const bottom = area.y + area.h
  const elements = page.elements.slice()
  let y = elements.length ? lowest(page) + GAP_MM : area.y
  if (heading !== null) {
    const h = estimateTextHeightMm(rendered(b, heading), HEADING_PT, area.w)
    elements.push(saidText(b, { x: area.x, y: area.y, w: area.w, h }, heading, 'friends-heading', HEADING_PT, { sizePt: HEADING_PT }))
    y = area.y + h + GAP_MM
  }
  const gem = glyphEmFor(b)
  const heights = (pt: number) => notes.map((n) => estimateTextHeightMm(n.text, pt, area.w, gem))
  const used = (hs: number[]) => hs.reduce((a, h) => a + h + GAP_MM, -GAP_MM)
  let pt = START_PT
  while (pt > MIN_PT && y + used(heights(pt)) > bottom) pt--
  const hs = heights(pt)
  let taken = 0, end = y
  while (taken < notes.length && end + (taken ? GAP_MM : 0) + hs[taken] <= bottom) end += (taken ? GAP_MM : 0) + hs[taken++]
  if (!taken && justMade && notes.length) taken = 1 // not reached for notes split by splitNote; never lose a note
  let top = y
  for (let i = 0; i < taken; i++) {
    const h = Math.min(hs[i], Math.max(bottom - top, 1))
    const said = notes[i].said
    elements.push(text(b, { x: area.x, y: top, w: area.w, h }, notes[i].text, 'friend-note', pt, { sizePt: pt, noteBy: notes[i].by, align: 'left', ...(said ? { said } : {}) }))
    top += h + GAP_MM
  }
  return { page: { ...page, elements }, taken }
}

/**
 * `body` and its signature as parts that each fit a whole fresh page at 10 pt (`cap` mm tall, `w` wide), split after
 * whitespace (or inside a word longer than a line). Only the last part carries the signature; joined, the parts are
 * `body + sig`. A note that fits whole is returned as it is.
 */
export function splitNote(body: string, sig: string, cap: number, w: number, glyphEm: number): string[] {
  const fits = (t: string) => estimateTextHeightMm(t, MIN_PT, w, glyphEm) <= cap
  if (fits(body + sig)) return [body + sig]
  const parts: string[] = []
  let cur = ''
  const tokens: string[] = body.match(/\S+\s*|\s+/g) ?? []
  const push = (t: string) => { parts.push(cur); cur = t }
  tokens.forEach((tok, i) => {
    const last = i === tokens.length - 1
    while (!fits(tok) && tok.length > 1) { // a word longer than a page: cut it by characters
      let n = tok.length - 1
      while (n > 1 && !fits(tok.slice(0, n))) n--
      if (cur) push('')
      parts.push(tok.slice(0, n)); tok = tok.slice(n)
    }
    if (cur && !fits(cur + tok + (last ? sig : ''))) push(tok)
    else cur += tok
  })
  parts.push(cur + sig)
  return parts
}

/**
 * Puts `notes` on the friends' notes pages for `day` (the "Anything else" pages when `day` is undefined): the existing
 * ones first, then new ones straight after `anchorId`'s page (or after the last existing one).
 */
function place(b: Book, day: number | undefined, heading: Said, notes: Note[], anchorOf: (b: Book) => number): Book {
  const area = safeBox(b, 'right')
  const cap = area.y + area.h - (area.y + estimateTextHeightMm(rendered(b, heading), HEADING_PT, area.w) + GAP_MM)
  let rest = notes.flatMap((n): Note[] => {
    const at = n.text.lastIndexOf('\n— ')
    const body = n.text.slice(0, at), sig = n.text.slice(at)
    const parts = splitNote(body, sig, cap, area.w, glyphEmFor(b))
    // A note split over pages is no longer the app's whole line, so its parts record nothing.
    return parts.length === 1 && n.said ? [{ text: parts[0], by: n.by, said: n.said }] : parts.map((text) => ({ text, by: n.by }))
  })
  const existing = () => b.pages.filter((p) => p.kind === 'content' && p.day === day && hasHeading(p))
  for (const old of existing()) {
    if (!rest.length) return b
    const side = pageSide(b.pages.findIndex((p) => p.id === old.id))
    const { page, taken } = fillPage(b, old, side, rest, null, false)
    rest = rest.slice(taken)
    b = { ...b, pages: b.pages.map((p) => (p.id === old.id ? markUsed(page) : p)) }
  }
  while (rest.length) {
    const group = existing()
    const after = group.length ? b.pages.findIndex((p) => p.id === group[group.length - 1].id) : anchorOf(b)
    const side = pageSide(insertIndex(b, after))
    const blank: Page = { id: crypto.randomUUID(), kind: 'content', ...stylePaper(b.theme, 'notes'), elements: [], ...(day !== undefined ? { day } : {}) }
    const { page, taken } = fillPage(b, blank, side, rest, heading, true)
    rest = rest.slice(taken)
    b = insertPagesAfter(after, [page], true)(b)
  }
  return b
}

/** Adds the friend's notes to the book (see the spec: day pages, "Anything else", re-import). The book is unchanged if the member is not in the crew. */
export function addFriendNotes(file: NotesFile, items: MediaItem[]): Op {
  return (book) => {
    const member = book.crew.find((m) => m.id === file.memberId)
    if (!member || friendNotesEmpty(file)) return book
    let b = removeOld(book, member.id)
    const byDate = new Map<number, string>()
    const dayOf = new Map<string, number>()
    const days = [...new Set(b.pages.flatMap((p) => (p.day === undefined ? [] : [p.day])))].sort((x, y) => x - y)
    for (const day of days) { const d = realDayDate(b, day, items); if (d && !dayOf.has(d)) dayOf.set(d, day) }
    const strays: Note[] = []
    for (const date of Object.keys(file.notes).sort()) {
      const note = file.notes[date]
      const day = dayOf.get(date)
      if (day === undefined) {
        const said: Said = { key: 'friendNoteUndated', args: [date, note, member.name] }
        strays.push({ text: rendered(b, said), by: member.id, said })
        continue
      }
      byDate.set(day, note)
    }
    for (const [day, note] of [...byDate].sort((x, y) => x[0] - y[0])) {
      const lastOfDay = (bk: Book) => bk.pages.reduce((at, p, i) => (p.day === day ? i : at), -1)
      b = place(b, day, { key: 'friendsHeading', args: [day] }, [{ text: `${note}\n— ${member.name}`, by: member.id }], lastOfDay)
    }
    if (file.other) strays.push({ text: `${file.other}\n— ${member.name}`, by: member.id })
    if (strays.length) {
      // Before the trailing blank notes pages (the padding), which are then re-padded.
      const beforePadding = (bk: Book) => {
        let cut = bk.pages.length && bk.pages[bk.pages.length - 1].kind === 'back' ? bk.pages.length - 1 : bk.pages.length
        while (cut > 0 && bk.pages[cut - 1].kind === 'notes' && !bk.pages[cut - 1].elements.length) cut--
        return cut - 1
      }
      b = place(b, undefined, { key: 'friendsHeading', args: [null] }, strays, beforePadding)
    }
    return b
  }
}
