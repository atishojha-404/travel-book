// The booklet to print at home: two book pages on each side of a sheet, in folding order. Which page goes where, on what
// paper, which way up, and the files that makes. Free of the PDF code, so the Export screen can show the plan.
import { pageMarks, type PageMark } from '../layout/pageNumbers'
import { padToMultipleOf4 } from '../layout/spreads'
import { uid, type Book, type CrewMember, type ExportSettings, type HomePrint, type Mm, type Page } from '../model'
import { stylePaper } from '../styles'
import { copyMembers, copyPages, fileNameFor, withSuffixes } from './plan'
import { maxVolumes, volumePages } from './volumes'

export type HomePaper = NonNullable<HomePrint['paper']>
export type HomeTurn = NonNullable<HomePrint['turn']>

/** The papers lying on their side, as they are printed and folded. `inch`: their sizes are thought of in inches. */
export const PAPERS: Record<HomePaper, { w: Mm; h: Mm; inch?: true }> = {
  A4: { w: 297, h: 210 }, Letter: { w: 279.4, h: 215.9, inch: true }, A3: { w: 420, h: 297 }, Tabloid: { w: 431.8, h: 279.4, inch: true },
}
/** Most home printers leave up to a quarter inch along the edges unprinted. */
export const MARGIN_MM = 6.35
/** Sheets in one fold above which it gets hard to staple: staplers take 15 to 25. */
export const MOST_SHEETS = 15

// Time zones of the Americas where A4 is used; the others, and a few places beyond, use Letter.
const A4_AMERICA = /^America\/(Argentina|Buenos_Aires|Catamarca|Cordoba|Jujuy|Mendoza|Rosario|Sao_Paulo|Araguaina|Bahia|Belem|Boa_Vista|Campo_Grande|Cuiaba|Eirunepe|Fortaleza|Maceio|Manaus|Noronha|Porto_Velho|Porto_Acre|Recife|Rio_Branco|Santarem|Lima|Guayaquil|La_Paz|Asuncion|Montevideo|Cayenne|Paramaribo|Guyana|Nuuk|Godthab|Danmarkshavn|Scoresbysund|Thule|Miquelon|Martinique|Guadeloupe)/
/** The paper sold where the device is. Its language would say Letter for everyone who never changed "English (US)". */
export const usualPaper = (timeZone: string | undefined): HomePaper =>
  timeZone && /^(America|US|Canada|Mexico)\/|^Pacific\/Honolulu$|^Asia\/Manila$/.test(timeZone) && !A4_AMERICA.test(timeZone) ? 'Letter' : 'A4'

export const homePrintOf = (book: Book, timeZone: string | undefined): { paper: HomePaper; turn: HomeTurn; stackAsItLies: boolean } =>
  ({ paper: book.homePrint?.paper ?? usualPaper(timeZone), turn: book.homePrint?.turn ?? 'short', stackAsItLies: book.homePrint?.stackAsItLies ?? false })

/** Where a page goes on its half of the sheet (mm): at the fold, centred up and down, as large as it fits. */
export function placePage(trim: { w: Mm; h: Mm }, paper: HomePaper): { scale: number; w: Mm; h: Mm; top: Mm } {
  const sheet = PAPERS[paper]
  const scale = Math.min((sheet.w / 2 - MARGIN_MM) / trim.w, (sheet.h - 2 * MARGIN_MM) / trim.h)
  return { scale, w: trim.w * scale, h: trim.h * scale, top: (sheet.h - trim.h * scale) / 2 }
}

// ---- Pages ---------------------------------------------------------------------------------------

const endsWithBack = (pages: Page[]): boolean => pages.length > 1 && pages[pages.length - 1].kind === 'back'
/** For splitting, which gives every volume the last page: a book without a back cover gets an empty one. */
export const withBack = (pages: Page[]): Page[] => (endsWithBack(pages) ? pages : [...pages, { id: uid(), kind: 'back', background: 'plain', elements: [] }])

/**
 * A copy's pages, booklet by booklet, each a multiple of 4: blanks go before the back cover, or at the end of a book
 * without one, so no page before them changes sides.
 */
export function bookletPages(book: Book, member: CrewMember | null, count = 1): Page[][] {
  const pages = copyPages(book, member)
  if (!pages.length) return []
  if (count > 1) {
    const volumes = volumePages(book, withBack(pages), count)
    if (volumes.length > 1) return volumes
  }
  const notes = stylePaper(book.theme, 'notes')
  if (endsWithBack(pages)) return [padToMultipleOf4(pages, notes)]
  const missing = (4 - (pages.length % 4)) % 4
  return [[...pages, ...Array.from({ length: missing }, (): Page => ({ id: uid(), kind: 'notes', ...notes, elements: [] }))]]
}

/** Into how many booklets the book can be split. */
export const maxBooklets = (book: Book): number => (book.pages.length ? maxVolumes(withBack(copyPages(book, null))) : 1)

/**
 * Into how many booklets to split a book too thick for one: the fewest that each have at most MOST_SHEETS sheets, where
 * every one adds a cover, a back and blanks of its own. When the book can't be cut that small, the split whose thickest is thinnest.
 */
export function suggestedBooklets(book: Book): number {
  const max = maxBooklets(book)
  let best = 1, thinnest = Infinity, tried = 0
  for (let n = Math.min(max, Math.max(2, Math.ceil(book.pages.length / 4 / MOST_SHEETS))); n <= max; n++) {
    const thickest = Math.max(...bookletPages(book, null, n).map((p) => p.length / 4))
    if (thickest < thinnest) { best = n; thinnest = thickest; tried = 0 }
    // One that more cuts no longer make thinner has something that is never cut.
    if (thickest <= MOST_SHEETS || ++tried > 5) break
  }
  return best
}

/** A page with nothing on it but its paper. */
export const isBlank = (p: Page): boolean => p.kind !== 'cover' && p.kind !== 'back' && !p.bgPhotoId && p.elements.length === 0

// ---- Sheets --------------------------------------------------------------------------------------

/** One side of a sheet: the pages (0-based) on its left and right half, before the whole side is `turned` by 180°. */
export interface SheetSide { sheet: number; face: 'front' | 'back'; left: number; right: number; turned: boolean }

/**
 * The sides of a booklet of `pages` pages (a multiple of 4), file by file, the outermost sheet first. Printing on both
 * sides makes one file, front then back of each sheet. By hand there are the fronts and the backs, in the same order, as
 * a stack that is turned over has its first sheet on top again; one put back as it lies (`stackAsItLies`) has its last.
 */
export function bookletSides(pages: number, turn: HomeTurn, stackAsItLies: boolean): SheetSide[][] {
  const sheets = Array.from({ length: pages / 4 }, (_, k): [SheetSide, SheetSide] => [
    { sheet: k, face: 'front', left: pages - 1 - 2 * k, right: 2 * k, turned: false },
    { sheet: k, face: 'back', left: 2 * k + 1, right: pages - 2 - 2 * k, turned: turn === 'long' },
  ])
  if (turn !== 'hand') return [sheets.flat()]
  const backs = sheets.map(([, back]) => back)
  return [sheets.map(([front]) => front), stackAsItLies ? backs.reverse() : backs]
}

// ---- Files ---------------------------------------------------------------------------------------

export interface BookletSettings extends Pick<ExportSettings, 'quality' | 'perPerson' | 'includePlainCopy'> {
  paper: HomePaper; turn: HomeTurn; stackAsItLies: boolean
  /** Into how many booklets the book is split; 1 for one. */
  booklets: number
}
/** One file: the sides it holds of a booklet with these `pages`, numbered by `marks`, on so many `sheets`. */
export interface BookletFile { member: CrewMember | null; fileName: string; pages: Page[]; /** Worked out when the file is made. */ marks(): ReadonlyMap<string, PageMark>; sides: SheetSide[]; sheets: number; /** Fronts, whose backs come next. */ withNext?: true }

const PARTS = ['1 fronts', '2 backs']
export const bookletFiles = (pages: Page[], s: Pick<BookletSettings, 'turn' | 'stackAsItLies'>, member: CrewMember | null, name: (part: string) => string, marks: BookletFile['marks'] = () => new Map()): BookletFile[] =>
  bookletSides(pages.length, s.turn, s.stackAsItLies).map((sides, i, all) => ({ member, fileName: name(all.length > 1 ? ` ${PARTS[i]}` : ''), pages, marks, sides, sheets: pages.length / 4, ...(i < all.length - 1 ? { withNext: true as const } : {}) }))

/** Every file the booklets are made of: per copy, per volume, one, or the fronts and the backs. */
export const plannedBooklets = (book: Book, s: BookletSettings): BookletFile[] =>
  withSuffixes(copyMembers(book, s), (m, dup) => {
    const all = bookletPages(book, m, s.booklets)
    return all.flatMap((pages, i) =>
      bookletFiles(pages, s, m, (part) => fileNameFor(book.title, m ? m.name : null, 'pdf', `${dup}${all.length > 1 ? ` - Volume ${i + 1}` : ''} - booklet${part}`), () => pageMarks(book, pages)))
  }, (f) => f.fileName).flat()
