// Friends' notes: the offline file a friend fills in, and the reading of the file that comes back. The returned file
// is untrusted: only the JSON in its data block is read (never parsed as HTML, never run), and every field is checked.
import { MONTHS } from './dates'
import { dayPlace } from './dayPlace'
import type { MediaItem } from './media'
import type { Book } from './model'
import { realDayDate } from './pieces'

export interface NotesFile {
  memberId: string; memberName: string; title: string
  days: { date: string; label: string }[]
  notes: Record<string, string>
  other: string
}

const MAX_NOTE = 2000
const MAX_ENTRIES = 400
const MAX_INPUT = 2_000_000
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
    block.textContent = JSON.stringify(data).replace(/</g, '\\\\u003c').replace(/\\u2028/g, '\\\\u2028').replace(/\\u2029/g, '\\\\u2029');
    var text = '<!doctype html>\\n' + document.documentElement.outerHTML;
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/html' }));
    a.download = document.body.getAttribute('data-save-as') || 'notes.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    document.getElementById('tb-saved').hidden = false;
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
  if (typeof text !== 'string' || text.length > MAX_INPUT) return null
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
    for (const [date, v] of entries) {
      if (!isDate(date) || typeof v !== 'string') return null
      const n = note(v)
      if (n) notes[date] = n
    }
    return { memberId, memberName, title, days, notes, other: note(o.other) }
  } catch {
    return null
  }
}
