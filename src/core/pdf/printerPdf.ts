// Makes the files for the printer the book names, by the same drawing code as every other PDF: pages cut to the bleed that
// printer wants, and a cover sheet of its measurements.
import type { PDFPage } from 'pdf-lib'
import type { Book, ExportSettings, Page } from '../model'
import { printerOf, type ChosenPrinter } from '../printerChoice'
import { mmToPt } from '../units'
import type { TripFolder } from '../../platform/folder'
import { buildCoverPdf } from './coverSheet'
import type { AssetCache, ExportDeps } from './draw'
import { buildPdf, runJobs, type ExportJob, type ExportOptions } from './export'
import { fitBook, fitPage } from './fitPage'
import { fileNameFor, type ExportProgress, type ExportResult } from './plan'
import { coverPlan, plannedPrinterFiles, type PrinterFile } from './printerFiles'

/** Cuts a page drawn with the book's bleed on every side to `bleed`, and to none at the fold unless `foldBleed`. */
export function cutPage(page: PDFPage, index: number, book: Book, bleed: number, foldBleed: boolean): void {
  const rightHand = index % 2 === 0
  const left = rightHand && !foldBleed ? 0 : bleed, right = !rightHand && !foldBleed ? 0 : bleed
  const w = mmToPt(book.trim.w), h = mmToPt(book.trim.h), b = mmToPt(bleed)
  const W = w + mmToPt(left) + mmToPt(right), H = h + 2 * b
  page.translateContent(mmToPt(left - book.bleed), mmToPt(bleed - book.bleed))
  page.setMediaBox(0, 0, W, H)
  page.setCropBox(0, 0, W, H)
  page.setBleedBox(0, 0, W, H)
  page.setTrimBox(mmToPt(left), b, w, h)
}

type Run = { cache?: AssetCache; signal?: AbortSignal; onPage?(): void }

export function buildPrinterPdf(book: Book, s: ExportSettings, deps: ExportDeps, chosen: ChosenPrinter, file: PrinterFile, insideCount: number, run: Run = {}): Promise<Uint8Array> {
  const { printer } = chosen
  if (file.part === 'cover') {
    const plan = coverPlan(book, chosen, insideCount)!
    const sheet: Book = { ...fitBook(book, plan.panel), printShop: { binding: 'hardcover', wrapMm: plan.panel.bleed, spineMm: plan.spineMm } }
    const [front, back] = file.pages.map((p) => fitPage(p, book, plan.panel))
    return buildCoverPdf(sheet, s, deps, front, back, insideCount, file.volume, file.member, run)
  }
  // Drawn with the book's own bleed where that is enough, so a page looks as it does in every other export.
  const frame = { w: book.trim.w, h: book.trim.h, bleed: Math.max(book.bleed, printer.bleed) }
  const pages: Page[] = file.pages.map((p) => fitPage(p, book, frame)), drawn = frame.bleed === book.bleed ? book : fitBook(book, frame)
  return buildPdf(drawn, s, deps, file.member, { ...run, pages, marks: file.marks(), finish: (page, i) => cutPage(page, i, drawn, printer.bleed, printer.foldBleed) })
}

/** Builds every file of the book for the printer it names. */
export async function exportForPrinter(
  book: Book, s: ExportSettings, deps: ExportDeps, folder: TripFolder | null, onProgress: (p: ExportProgress) => void, opts: ExportOptions = {},
): Promise<ExportResult> {
  const chosen = printerOf(book)
  if (!chosen) throw new Error('No printer is chosen')
  let insideCount = 0 // each cover comes right after its pages
  const jobs = plannedPrinterFiles(book, s, chosen).map((f): ExportJob => {
    if (f.part !== 'cover') insideCount = f.pages.length
    const count = insideCount
    return {
      fileName: f.fileName, steps: f.pages.length, pages: f.part === 'cover' ? 1 : f.pages.length,
      build: (runDeps, run) => buildPrinterPdf(book, s, runDeps, chosen, f, count, run),
    }
  })
  return runJobs(book, jobs, fileNameFor(book.title, null, 'zip', ` - ${chosen.printer.name}`), deps, folder, onProgress, opts)
}
