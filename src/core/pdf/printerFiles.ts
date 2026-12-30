// The files for a printer chosen by name: which pages go in, in what order, how many, and what the cover measures. Free of
// the PDF code, so the Export screen can show and check it before anything is made.
import { uid, type Book, type CrewMember, type ExportSettings, type Mm, type Page } from '../model'
import { pageMarks } from '../layout/pageNumbers'
import { padToMultipleOf4 } from '../layout/spreads'
import { measureFor, type ChosenPrinter } from '../printerChoice'
import { stylePaper } from '../styles'
import { withBack } from './booklet'
import type { PageFrame } from './fitPage'
import { copyMembers, copyPages, fileNameFor, insidePages, withSuffixes, type PlannedFile } from './plan'
import { spineWidthMm } from './printShop'
import { maxVolumes, volumePages } from './volumes'

/** A copy's pages, cover to back, ready to be split: a book without a back cover gets an empty one. */
export const printerPages = (book: Book, member: CrewMember | null): Page[] => padToMultipleOf4(withBack(copyPages(book, member)), stylePaper(book.theme, 'notes'))

/**
 * The pages of the file with the pages in it, from a volume's (cover first, back last). In the book page 2 is a left-hand
 * page; a printed book's first inside page is a right-hand one, so a blank goes before it, and one comes last. When there are too few,
 * `added` blanks go before that last one.
 */
export function printerInside(book: Book, pages: Page[], { printer, kind }: ChosenPrinter): { pages: Page[]; added: number } {
  const inner = insidePages(pages)
  const all = printer.covers === 'inside' ? [pages[0], ...inner, pages[pages.length - 1]] : inner
  let count = Math.max(all.length, kind.least)
  while ((count - kind.least) % printer.step) count++
  const added = count - all.length
  if (!added) return { pages: all, added }
  const notes = stylePaper(book.theme, 'notes'), end = all.length - (printer.covers === 'inside' ? 2 : 1)
  return { pages: [...all.slice(0, end), ...Array.from({ length: added }, (): Page => ({ id: uid(), kind: 'notes', ...notes, elements: [] })), ...all.slice(end)], added }
}

/** The page counts of the plain copy's volumes, as the printer counts them. */
export const printerCounts = (book: Book, chosen: ChosenPrinter, volumes = 1): { pages: number; added: number }[] =>
  volumePages(book, printerPages(book, null), volumes).map((v) => { const i = printerInside(book, v, chosen); return { pages: i.pages.length, added: i.added } })

export const maxPrinterVolumes = (book: Book): number => maxVolumes(printerPages(book, null))

/** The fewest volumes that the printer takes; when none are small enough, the split whose longest is shortest. */
export function suggestedVolumes(book: Book, chosen: ChosenPrinter): number {
  const max = maxPrinterVolumes(book), whole = printerCounts(book, chosen)[0].pages
  let best = 1, least = whole, tried = 0
  for (let n = Math.max(2, Math.ceil(whole / chosen.kind.most)); n <= max && least > chosen.kind.most && tried <= 5; n++) {
    const longest = Math.max(...printerCounts(book, chosen, n).map((c) => c.pages))
    if (longest < least) { best = n; least = longest; tried = 0 } else tried++
  }
  return best
}

export type PrinterFile = PlannedFile

export function plannedPrinterFiles(book: Book, s: ExportSettings, chosen: ChosenPrinter): PrinterFile[] {
  return withSuffixes(copyMembers(book, s), (m, dup) => {
    const vols = volumePages(book, printerPages(book, m), s.volumes ?? 1)
    return vols.flatMap((pages, i): PrinterFile[] => {
      // From the volume, before the printer's blanks go in.
      const volume = vols.length > 1 ? i + 1 : null, marks = () => pageMarks(book, pages)
      const file = (part: PrinterFile['part'], ps: Page[]): PrinterFile => {
        const suffix = `${dup}${volume === null ? '' : ` - Volume ${volume}`} - ${chosen.printer.name}${part === 'book' ? '' : ` ${part}`}`
        return { member: m, volume, part, pages: ps, marks, fileName: fileNameFor(book.title, m ? m.name : null, 'pdf', suffix) }
      }
      const inside = printerInside(book, pages, chosen).pages
      return chosen.printer.covers === 'inside' ? [file('book', inside)] : [file('inside', inside), file('cover', [pages[0], pages[pages.length - 1]])]
    })
  }, (f) => f.fileName).flat()
}

// ---- The separate cover --------------------------------------------------------------------------

/** How far (mm) each side of a cover may be from the page's before what was typed can't be for this book. */
const COVER_NEAR_MM = 25

export interface CoverPlan {
  spineMm: Mm
  /** The spine was typed; else it is a guess. */
  typed: boolean
  /** One of the cover's panels, and the bleed around the sheet. */
  panel: PageFrame
  sheet: { w: Mm; h: Mm }
  /** A typed file size that can't belong to this book, so it is not used. */
  misfit: boolean
}

/** The cover sheet for an inside file of `pages` pages; null for a printer who wants the covers in the file. */
export function coverPlan(book: Book, { printer }: ChosenPrinter, pages: number): CoverPlan | null {
  if (!printer.cover) return null
  const m = measureFor(book, pages), b = printer.cover.bleed
  const spineMm = m?.spineMm ?? spineWidthMm(pages, { binding: 'hardcover' }).mm
  const w = m?.coverW === undefined ? book.trim.w : (m.coverW - 2 * b - spineMm) / 2
  const h = m?.coverH === undefined ? book.trim.h : m.coverH - 2 * b
  const misfit = Math.abs(w - book.trim.w) > COVER_NEAR_MM || Math.abs(h - book.trim.h) > COVER_NEAR_MM
  const panel = misfit ? { w: book.trim.w, h: book.trim.h, bleed: b } : { w, h, bleed: b }
  return { spineMm, typed: m?.spineMm !== undefined, panel, sheet: { w: 2 * panel.w + spineMm + 2 * b, h: panel.h + 2 * b }, misfit }
}
