// What an export makes: which copies, their file names and pages. Kept free of the PDF and font
// code so the Export screen can show the plan without loading HarfBuzz.
import { COVER_STICKER_MARGIN_MM, COVER_STICKER_MM, coverSpots } from '../layout/coverLayout'
import { estimateTextHeightMm, layoutDedicationPage, text } from '../layout/diary'
import { copyLine, langOf, type LangId } from '../lang'
import { padToMultipleOf4 } from '../layout/spreads'
import { coverHeroId, setCoverPhoto } from '../look'
import { BAND_FRACTION } from '../paper'
import { LINE_HEIGHT, PT_TO_MM } from '../style'
import { coverChoice, currentCover, stylePaper } from '../styles'
import { safeBox } from '../units'
import { uid, type Book, type Box, type CrewMember, type ExportSettings, type Page } from '../model'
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
/** The copy line in `lang` with the name cut to its first `n` code points, trailing spaces dropped, plus "…". */
const cutCopyLine = (lang: LangId, cps: string[], n: number) => copyLine(lang, `${cps.slice(0, n).join('').trimEnd()}…`)

/** "Asha's copy" (in `lang`): the name trimmed, always 's in English; over 30 code points it is cut to 29 plus "…". */
export function copyNameText(name: string, lang: LangId = 'en'): string {
  const cps = Array.from(name.trim())
  return cps.length > COPY_NAME_MAX ? cutCopyLine(lang, cps, COPY_NAME_MAX - 1) : copyLine(lang, cps.join(''))
}

/** One line's drawn height at `sizePt` (both renderers centre a LINE_HEIGHT-em line in the box). */
const lineMm = (sizePt: number) => sizePt * PT_TO_MM * LINE_HEIGHT

/** Where the friend's name goes: from the design's spots, never from where the owner has moved things. */
function copyNameBox(book: Book, cover: Page): Box {
  const s = safeBox(book, 'right')
  const design = currentCover(book)
  if (design === 'photo') {
    const hasDates = cover.elements.some((e) => e.type === 'text' && e.role === 'dates')
    const spots = coverSpots(book, { design: 'photo' }, hasDates)
    const above = hasDates ? spots.dates : spots.title
    // Under the spot, at most 10 mm, ending 1 mm above the darkened band's bottom so the name stays readable.
    const y = above.y + above.h, bottom = Math.min(y + 10, BAND_FRACTION * book.trim.h - 1)
    // Too little room for even a 7 pt line: one such line ending at the same place (it may overlap the dates a little).
    if (bottom - y < lineMm(7)) return { x: s.x, y: bottom - lineMm(7), w: s.w, h: lineMm(7) }
    return { x: s.x, y, w: s.w, h: bottom - y }
  }
  // Between the two corner stickers, centred on them; on a narrow cover, a full-width line just above them.
  const st = COVER_STICKER_MM, m = COVER_STICKER_MARGIN_MM, h = 12
  const x = s.x + m + st + 2, w = s.x + s.w - m - st - 2 - x
  if (w < 40) return { x: s.x, y: s.y + s.h - m - st - h, w: s.w, h }
  return { x, y: s.y + s.h - m - st / 2 - h / 2, w, h }
}

/** One line across the box, and that line no taller than the box. */
const fits = (t: string, sizePt: number, box: Box) =>
  lineMm(sizePt) <= box.h && estimateTextHeightMm(t, sizePt, box.w) <= estimateTextHeightMm('x', sizePt, box.w)

/**
 * The cover page of `member`'s copy (`undefined` when the book has no cover). Their own cover photo, when it is in
 * the book and differs from the book's, goes where the book's is (background, hero, or a new hero); then, unless
 * the book turns it off, "<name>'s copy" is added last on one line. The book itself is never changed.
 */
export function coverForCopy(book: Book, member: CrewMember | null): Page | undefined {
  const own = book.pages.find((p) => p.kind === 'cover')
  if (!own || !member) return own
  const id = member.coverPhotoId
  const swap = id !== undefined && id !== coverHeroId(book) && book.photos.some((p) => p.id === id)
  const cover = swap ? setCoverPhoto(id)(book).pages.find((p) => p.kind === 'cover') ?? own : own
  if (book.copyNameOnCover === false) return cover

  const box = copyNameBox(book, cover)
  const lang = langOf(book)
  const el = text(book, box, copyNameText(member.name, lang), 'copy-name', 22, {}, coverChoice(book))
  // Step down 1 pt to 10 pt, then on to 7 pt; then cut the name a code point at a time. Never a second line.
  let size = el.sizePt
  while (size > 7 && !fits(el.text, size, box)) size = Math.max(7, size - 1)
  let t = el.text
  const cps = Array.from(member.name.trim())
  // `n`: the code points `t` shows now (copyNameText has already cut a long name to 29).
  for (let n = cps.length > COPY_NAME_MAX ? COPY_NAME_MAX - 1 : cps.length; n > 0 && !fits(t, size, box);) t = cutCopyLine(lang, cps, --n)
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

