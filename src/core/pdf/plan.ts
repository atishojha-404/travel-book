// What an export makes: which copies, their file names and pages. Kept free of the PDF and font
// code so the Export screen can show the plan without loading HarfBuzz.
import { layoutDedicationPage } from '../layout/diary'
import { padToMultipleOf4 } from '../layout/spreads'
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
  return padToMultipleOf4(pages)
}

// ---- Files ---------------------------------------------------------------------------------------

const clean = (s: string) => s
  .replace(/[/\\|]/g, '-')
  .replace(/[:*?"<>\u0000-\u001f\u007f]/g, '')
  .replace(/\s+/g, ' ')
  .replace(/^[\s.-]+|[\s.-]+$/g, '')
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join('').trim() // whole code points

/** `<title> - <name>.pdf` (or `<title>.pdf`), safe on Windows, macOS and Linux. */
export function fileNameFor(title: string, name: string | null, ext = 'pdf'): string {
  const t = cut(clean(title), 80) || 'Travel Book'
  const n = name === null ? '' : cut(clean(name), 60)
  return `${n ? `${t} - ${n}` : t}.${ext}`
}

export interface PlannedCopy { member: CrewMember | null; fileName: string }

export function plannedCopies(book: Book, s: ExportSettings): PlannedCopy[] {
  const members: (CrewMember | null)[] = s.perPerson ? [...book.crew] : []
  if (s.includePlainCopy || members.length === 0) members.push(null)
  const used = new Set<string>()
  return members.map((m) => {
    let fileName = fileNameFor(book.title, m ? m.name : null)
    for (let k = 2; used.has(fileName.toLowerCase()); k++) fileName = fileNameFor(book.title, m ? `${m.name} (${k})` : `(${k})`)
    used.add(fileName.toLowerCase())
    return { member: m, fileName }
  })
}

export interface ExportProgress { done: number; total: number; copy: number; copies: number; fileName: string }
export interface ExportResult {
  files: { name: string; size: number; pages: number }[]
  /** Relative paths of photos drawn as "Photo missing". */
  missing: string[]
  target: 'folder' | 'download'
  /** The downloaded file (one PDF, or a zip of several). */
  downloadName?: string
  ms: number
}

