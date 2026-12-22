// What an export makes: which copies, their file names and pages. Kept free of the PDF and font
// code so the Export screen can show the plan without loading HarfBuzz.
import { coverSpots, hasLinePlaces, linePt } from '../layout/coverLayout'
import { fitsLine, layoutDedicationPage, text } from '../layout/diary'
import { cutGraphemes, graphemes } from '../graphemes'
import { copyLine, langOf, type LangId } from '../lang'
import { padToMultipleOf4 } from '../layout/spreads'
import { coverHeroId, setCoverPhoto } from '../look'
import { coverChoice, currentCover, stylePaper } from '../styles'
import { uid, type Book, type CrewMember, type ExportSettings, type Page } from '../model'
import { onPage } from '../units'
import { volumePages } from './volumes'

/** The book's pages for one copy: the cover and the dedication placeholder become `member`'s (plain copy: as is). */
export function pagesForCopy(book: Book, member: CrewMember | null): Page[] {
  const cover = member ? book.pages.find((p) => p.kind === 'cover') : undefined
  const pages = book.pages.map((p) => {
    if (!member) return p
    if (p === cover) return coverForCopy(book, member) ?? p
    if (p.kind !== 'dedication') return p
    const personal = layoutDedicationPage(book, member)
    // Keep what the user added to the placeholder (stickers, own text); replace the generated lines.
    const added = p.elements.filter((e) => !(e.type === 'text' && e.role?.startsWith('dedication-')))
    return { ...p, elements: [...personal.elements, ...added] }
  })
  return padToMultipleOf4(pages, stylePaper(book.theme, 'notes'))
}

// ---- A friend's cover ----------------------------------------------------------------------------

const COPY_NAME_MAX = 30
/** The copy line in `lang` with the name cut to at most its first `n` visible characters, trailing spaces dropped, plus "…". */
const cutCopyLine = (lang: LangId, chars: string[], n: number) => copyLine(lang, `${cutGraphemes(chars, n)}…`)

/** How many visible characters of a name the copy line shows at most: all of 30 code points, else what 29 of them hold (one at least). */
function shownChars(chars: string[]): number {
  let n = 0, points = 0
  const most = Array.from(chars.join('')).length > COPY_NAME_MAX ? COPY_NAME_MAX - 1 : COPY_NAME_MAX
  while (n < chars.length && (points += Array.from(chars[n]).length) <= most) n++
  return Math.max(n, Math.min(1, chars.length))
}

/** "Asha's copy" (in `lang`): the name trimmed, always 's in English; over 30 code points it is cut to 29 at most plus "…". */
export function copyNameText(name: string, lang: LangId = 'en'): string {
  const chars = graphemes(name.trim()), n = shownChars(chars)
  return n < chars.length ? cutCopyLine(lang, chars, n) : copyLine(lang, chars.join(''))
}

/**
 * The cover page of `member`'s copy (`undefined` when the book has no cover). Their own cover photo, when it is in
 * the book and differs from the book's, goes where the book's is (background, hero, or a new hero; the first photo of a
 * collage, where one already shown changes places); a design without photos shows none of it. Then, unless the book turns
 * it off, "<name>'s copy" is added last on one line. The book itself is never changed.
 */
export function coverForCopy(book: Book, member: CrewMember | null): Page | undefined {
  const own = book.pages.find((p) => p.kind === 'cover')
  if (!own || !member) return own
  const id = member.coverPhotoId
  const swap = id !== undefined && id !== coverHeroId(book) && book.photos.some((p) => p.id === id)
  const cover = swap ? setCoverPhoto(id)(book).pages.find((p) => p.kind === 'cover') ?? own : own
  if (book.copyNameOnCover === false) return cover

  // Where the design keeps a place for it, never by where the owner has moved things.
  const choice = { ...coverChoice(book), design: currentCover(book) }
  // With the title and the dates, on the page these were laid out for.
  const box = coverSpots(hasLinePlaces(choice) ? onPage(book, choice.wordsOn) : book, choice, cover.elements.some((e) => e.type === 'text' && e.role === 'dates')).copyName
  const lang = langOf(book)
  const el = text(book, box, copyNameText(member.name, lang), 'copy-name', 22, {}, coverChoice(book))
  // Smaller, to 7 pt; then the name is cut a visible character at a time. Never a second line.
  let size = el.sizePt
  let fits = (line: string) => fitsLine(line, size, box)
  if (hasLinePlaces(choice)) {
    size = linePt(el.text, el.font, box, size).pt
    fits = (line) => linePt(line, el.font, box, size).fits
  } else while (size > 7 && !fits(el.text)) size = Math.max(7, size - 1)
  let t = el.text
  const chars = graphemes(member.name.trim())
  // `n`: the visible characters `t` shows now (copyNameText has already cut a long name).
  for (let n = shownChars(chars); n > 0 && !fits(t);) t = cutCopyLine(lang, chars, --n)
  return { ...cover, elements: [...cover.elements, { ...el, text: t, sizePt: size }] }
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

/** A copy's PDF title, the same for its whole book, inside and cover files: the book title, plus " - <name>" for a friend's. */
export const pdfTitle = (book: Book, member: CrewMember | null): string => (member ? `${book.title} - ${member.name}` : book.title)

export interface PlannedCopy { member: CrewMember | null; fileName: string }

/** Who gets a copy: each friend when asked for, then the plain copy (also when nothing else is). */
function copyMembers(book: Book, s: ExportSettings): (CrewMember | null)[] {
  const members: (CrewMember | null)[] = s.perPerson ? [...book.crew] : []
  if (s.includePlainCopy || members.length === 0) members.push(null)
  return members
}

/**
 * Per member, the first duplicate suffix ('' or " (k)") under which every name `namesOf` gives is still free.
 * At most members.length suffixes are taken, so k never passes members.length + 1.
 */
function withSuffixes<T>(members: (CrewMember | null)[], namesOf: (m: CrewMember | null, dup: string) => T[], nameOf: (t: T) => string): T[][] {
  const used = new Set<string>()
  const free = (ts: T[]) => ts.every((t) => !used.has(nameOf(t).toLowerCase()))
  return members.map((m) => {
    let ts = namesOf(m, '')
    for (let k = 2; !free(ts) && k <= members.length + 1; k++) ts = namesOf(m, ` (${k})`)
    for (const t of ts) used.add(nameOf(t).toLowerCase())
    return ts
  })
}

export function plannedCopies(book: Book, s: ExportSettings): PlannedCopy[] {
  return withSuffixes(copyMembers(book, s), (m, dup) => [{ member: m, fileName: fileNameFor(book.title, m ? m.name : null, 'pdf', dup) }], (c) => c.fileName).flat()
}

/** A copy's pages for the print shop's inside file: the covers become blank white pages; count and sides unchanged. */
export function insidePages(pages: Page[]): Page[] {
  const blank = (): Page => ({ id: uid(), kind: 'notes', background: 'plain', paperColor: '#ffffff', elements: [] })
  return pages.map((p, i) => (i === 0 || i === pages.length - 1 ? blank() : p))
}

/**
 * One file of an export. A 'cover' file's `pages` are the volume's [front, back] cover pages, drawn side by side on
 * one sheet; it always comes right after its 'inside' file, whose page count sets the spine.
 */
export interface PlannedFile { member: CrewMember | null; volume: number | null; part: 'book' | 'inside' | 'cover'; fileName: string; pages: Page[] }

/** Every file an export makes: per copy, per volume, the whole book or an inside file and its cover. */
export function plannedFiles(book: Book, s: ExportSettings): PlannedFile[] {
  const volumesOf = (m: CrewMember | null) => volumePages(book, pagesForCopy(book, m), s.volumes ?? 1)
  return withSuffixes(copyMembers(book, s), (m, dup) => {
    const vols = volumesOf(m)
    return vols.flatMap((pages, i): PlannedFile[] => {
      const volume = vols.length > 1 ? i + 1 : null
      const file = (part: PlannedFile['part'], pages: Page[]): PlannedFile => {
        const suffix = `${dup}${volume === null ? '' : ` - Volume ${volume}`}${part === 'book' ? '' : ` - ${part}`}`
        return { member: m, volume, part, pages, fileName: fileNameFor(book.title, m ? m.name : null, 'pdf', suffix) }
      }
      if (s.coverMode === 'same-pdf') return [file('book', pages)]
      return [file('inside', insidePages(pages)), file('cover', [pages[0], pages[pages.length - 1]])]
    })
  }, (f) => f.fileName).flat()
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

