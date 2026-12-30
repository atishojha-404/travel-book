// What an export makes: which copies, their file names and pages. Kept free of the PDF and font
// code so the Export screen can show the plan without loading HarfBuzz.
import { LEAST_PT, copyNameText, cutToFit, nameLine, placed, readsAsIs } from '../layout/addedLines'
import { coverSpots, hasLinePlaces } from '../layout/coverLayout'
import { fitsLine, layoutDedicationPage, text } from '../layout/diary'
import { langOf } from '../lang'
import { pageMarks, type PageMark } from '../layout/pageNumbers'
import { padToMultipleOf4 } from '../layout/spreads'
import { coverHeroId, setCoverPhoto } from '../look'
import { coverChoice, currentCover, stylePaper } from '../styles'
import { uid, type Book, type CrewMember, type Element, type ExportSettings, type Page } from '../model'
import { renewed } from '../stack'
import { onPage } from '../units'
import { volumePages } from './volumes'

export { copyNameText } from '../layout/addedLines'

/** The book's pages for one copy, padded to a multiple of 4 before the last page. */
export const pagesForCopy = (book: Book, member: CrewMember | null): Page[] => padToMultipleOf4(copyPages(book, member), stylePaper(book.theme, 'notes'))

/** The book's own pages for one copy: the cover and the dedication placeholder become `member`'s (plain copy: as is). */
export function copyPages(book: Book, member: CrewMember | null): Page[] {
  const cover = member ? book.pages.find((p) => p.kind === 'cover') : undefined
  return book.pages.map((p) => {
    if (!member) return p
    if (p === cover) return coverForCopy(book, member) ?? p
    if (p.kind !== 'dedication') return p
    const personal = layoutDedicationPage(book, member)
    // Keep what the user added to the placeholder (stickers, own text), in front or behind; replace the generated lines.
    return { ...p, elements: renewed(p.elements, (e) => e.type === 'text' && !!e.role?.startsWith('dedication-'), personal.elements) }
  })
}

// ---- A friend's cover ----------------------------------------------------------------------------

/**
 * The cover page of `member`'s copy (`undefined` when the book has no cover). Their own cover photo, when it is in
 * the book and differs from the book's, goes where the book's is (background, hero, or a new hero; the first photo of a
 * collage, where one already shown changes places); a design without photos shows none of it. Then, unless the book turns
 * it off, "<name>'s copy" is added last on one line, on a paper label where it would not read (see addedLines). The book itself is never changed.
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
  if (hasLinePlaces(choice)) return withLine(cover, { ...el, ...sized(nameLine(member.name, lang, el.font)(box, el.sizePt)) })
  let size = el.sizePt
  while (size > LEAST_PT && !fitsLine(el.text, size, box)) size = Math.max(LEAST_PT, size - 1)
  const line = { ...el, text: cutToFit(member.name, lang, (t) => fitsLine(t, size, box)), sizePt: size }
  // Whatever is under it: on the plain cover it stays as it is, elsewhere it goes on a label.
  return withLine(cover, readsAsIs(book, cover, line) ? line : placed(book, cover, el, nameLine(member.name, lang, el.font)))
}
const sized = ({ text: t, pt }: { text: string; pt: number }) => ({ text: t, sizePt: pt })
const withLine = (cover: Page, line: Element): Page => ({ ...cover, elements: [...cover.elements, line] })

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
export function copyMembers(book: Book, s: Pick<ExportSettings, 'perPerson' | 'includePlainCopy'>): (CrewMember | null)[] {
  const members: (CrewMember | null)[] = s.perPerson ? [...book.crew] : []
  if (s.includePlainCopy || members.length === 0) members.push(null)
  return members
}

/**
 * Per member, the first duplicate suffix ('' or " (k)") under which every name `namesOf` gives is still free.
 * At most members.length suffixes are taken, so k never passes members.length + 1.
 */
export function withSuffixes<T>(members: (CrewMember | null)[], namesOf: (m: CrewMember | null, dup: string) => T[], nameOf: (t: T) => string): T[][] {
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
 * one sheet; it always comes right after its 'inside' file, whose page count sets the spine. `marks`: gives the page
 * numbers of the volume the file is made of, by page id; worked out when the file is made, as the Export screen plans again
 * and again only to show names and counts.
 */
export interface PlannedFile { member: CrewMember | null; volume: number | null; part: 'book' | 'inside' | 'cover'; fileName: string; pages: Page[]; marks(): ReadonlyMap<string, PageMark> }

/** Every file an export makes: per copy, per volume, the whole book or an inside file and its cover. */
export function plannedFiles(book: Book, s: ExportSettings): PlannedFile[] {
  const volumesOf = (m: CrewMember | null) => volumePages(book, pagesForCopy(book, m), s.volumes ?? 1)
  return withSuffixes(copyMembers(book, s), (m, dup) => {
    const vols = volumesOf(m)
    return vols.flatMap((pages, i): PlannedFile[] => {
      const volume = vols.length > 1 ? i + 1 : null, marks = () => pageMarks(book, pages)
      const file = (part: PlannedFile['part'], pages: Page[]): PlannedFile => {
        const suffix = `${dup}${volume === null ? '' : ` - Volume ${volume}`}${part === 'book' ? '' : ` - ${part}`}`
        return { member: m, volume, part, pages, marks, fileName: fileNameFor(book.title, m ? m.name : null, 'pdf', suffix) }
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
  /** Papers and illustrations of the app left out because they could not be loaded, by name. */
  missingArt?: string[]
  /** Texts with letters neither the app's fonts nor the device can draw, shortened to the part with the first of them. */
  missingLetters: string[]
  target: 'folder' | 'download'
  /** The downloaded file (one PDF, or a zip of several). */
  downloadName?: string
  ms: number
}

