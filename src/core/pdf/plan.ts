// What an export makes: which copies, their file names and pages. Kept free of the PDF and font
// code so the Export screen can show the plan without loading HarfBuzz.
import { layoutDedicationPage } from '../layout/diary'
import { padToMultipleOf4 } from '../layout/spreads'
import { stylePaper } from '../styles'
import type { Book, CrewMember, ExportSettings, Page } from '../model'

/** The book's pages for one copy: the dedication placeholder becomes `member`'s page (plain copy: as is). */
export function pagesForCopy(book: Book, member: CrewMember | null): Page[] {
  const pages = book.pages.map((p) => {
    if (p.kind !== 'dedication' || !member) return p
    const personal = layoutDedicationPage(book, member)
    // Keep what the user added to the placeholder (stickers, own text); replace the generated lines.
    const added = p.elements.filter((e) => !(e.type === 'text' && e.role?.startsWith('dedication-')))
    return { ...p, elements: [...personal.elements, ...added] }
  })
  return padToMultipleOf4(pages, stylePaper(book.theme, 'notes'))
}

// ---- Files ---------------------------------------------------------------------------------------

const clean = (s: string) => s
  .replace(/[/\\|]/g, '-')
  .replace(/[:*?"<>\u0000-\u001f\u007f]/g, '')
  .replace(/\s+/g, ' ')
  .replace(/^[\s.-]+|[\s.-]+$/g, '')
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join('').trim() // whole code points

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i // Windows device names

/**
 * `<title> - <name><suffix>.pdf` (or `<title><suffix>.pdf`), safe on Windows, macOS and Linux. The
 * suffix (" (2)") is added after the length cut, so it can never be cut off again.
 */
export function fileNameFor(title: string, name: string | null, ext = 'pdf', suffix = ''): string {
  const t = cut(clean(title), 80 - (name === null ? suffix.length : 0)) || 'Travel Book'
  const n = name === null ? '' : cut(clean(name), 60 - suffix.length)
  const base = `${n ? `${t} - ${n}` : t}${suffix}`
  return `${RESERVED.test(base) ? `${base}_` : base}.${ext}`
}

export interface PlannedCopy { member: CrewMember | null; fileName: string }

export function plannedCopies(book: Book, s: ExportSettings): PlannedCopy[] {
  const members: (CrewMember | null)[] = s.perPerson ? [...book.crew] : []
  if (s.includePlainCopy || members.length === 0) members.push(null)
  const used = new Set<string>()
  return members.map((m) => {
    const name = m ? m.name : null
    let fileName = fileNameFor(book.title, name)
    // At most members.length names are taken, so k never passes members.length + 1.
    for (let k = 2; used.has(fileName.toLowerCase()) && k <= members.length + 1; k++) fileName = fileNameFor(book.title, name, 'pdf', ` (${k})`)
    used.add(fileName.toLowerCase())
    return { member: m, fileName }
  })
}

export interface ExportProgress { done: number; total: number; copy: number; copies: number; fileName: string }
export interface ExportResult {
  files: { name: string; size: number; pages: number }[]
  /** Relative paths of photos drawn as "Photo missing". */
  missing: string[]
  /** Stickers left out because their image could not be found or read (path of a user sticker, else its id). */
  missingStickers: string[]
  target: 'folder' | 'download'
  /** The downloaded file (one PDF, or a zip of several). */
  downloadName?: string
  ms: number
}

