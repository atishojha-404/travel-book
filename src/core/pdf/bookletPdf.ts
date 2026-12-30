// Writes the booklet to print at home: each page is drawn as in every other PDF, on a loose page of the same document,
// cut at the trim, scaled and put on its half of the sheet, touching the fold.
import { Duplex, PDFDocument, PDFPage, PDFRef, PrintScaling, degrees, rgb } from 'pdf-lib'
import type { TripFolder } from '../../platform/folder'
import type { Book } from '../model'
import { mmToPt } from '../units'
import { MARGIN_MM, PAPERS, placePage, plannedBooklets, type BookletFile, type BookletSettings } from './booklet'
import { bookletTest } from './bookletTest'
import { EXPORT_DPI, JPEG_QUALITY, drawBackground, drawElement, drawPageMark, newAssetCache, type AssetCache, type ExportDeps } from './draw'
import { runJobs, type ExportOptions } from './export'
import { fileNameFor, pdfTitle, type ExportProgress, type ExportResult } from './plan'

const abortError = () => new DOMException('Export cancelled', 'AbortError')
/** How far the left page goes on under the right one: a viewer that smooths edges shows a white line at the fold else. */
const UNDER_MM = 1

interface RunOptions { cache?: AssetCache; signal?: AbortSignal; onPage?(): void }

/** `test`: for the test sheet, a line on the fold, and on the last page a frame of this size (mm). */
export async function buildBookletPdf(
  book: Book, s: Pick<BookletSettings, 'quality' | 'paper' | 'turn'>, deps: ExportDeps, file: Pick<BookletFile, 'pages' | 'marks' | 'sides' | 'member'>,
  run: RunOptions = {}, test?: { frame: { w: number; h: number } },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(pdfTitle(book, file.member))
  if (book.author.trim()) doc.setAuthor(book.author.trim())
  doc.setCreator('Travel Book')
  doc.setProducer('Travel Book (pdf-lib)')
  const wish = doc.catalog.getOrCreateViewerPreferences()
  wish.setPrintScaling(PrintScaling.None)
  wish.setDuplex({ short: Duplex.DuplexFlipShortEdge, long: Duplex.DuplexFlipLongEdge, hand: Duplex.Simplex }[s.turn])

  const paper = PAPERS[s.paper], W = mmToPt(paper.w), H = mmToPt(paper.h)
  const { bleed: b, trim } = book, at = placePage(trim, s.paper)
  const under = Math.min(b, UNDER_MM / at.scale)
  const cache = run.cache ?? newAssetCache()
  const embedded = new Map(), marks = file.marks()

  /** Draws page `index` and gives it as a form, cut at the trim, the left one `under` further at the fold. */
  const drawn = async (index: number, half: 'left' | 'right') => {
    if (run.signal?.aborted) throw abortError()
    const page = PDFPage.create(doc)
    page.setSize(mmToPt(trim.w + 2 * b), mmToPt(trim.h + 2 * b))
    // Photos are made for the size they are printed at.
    const ctx = { doc, page, pageIndex: index, book, deps, dpi: EXPORT_DPI[s.quality] * at.scale, quality: JPEG_QUALITY[s.quality], cache, embedded }
    await drawBackground(ctx, file.pages[index])
    for (const el of file.pages[index].elements) await drawElement(ctx, el)
    const mark = marks.get(file.pages[index].id)
    if (mark) await drawPageMark(ctx, mark)
    const w = trim.w + (half === 'left' ? under : 0)
    const form = await doc.embedPage(page, { left: mmToPt(b), right: mmToPt(b + w), bottom: mmToPt(b), top: mmToPt(b + trim.h) })
    await form.embed()
    // The form has its own copy of the page's contents: the loose page would only make the file larger.
    const contents = page.node.normalizedEntries().Contents
    for (const ref of contents?.asArray() ?? []) if (ref instanceof PDFRef) doc.context.delete(ref)
    doc.context.delete(page.ref)
    run.onPage?.()
    return { form, w: w * at.scale }
  }

  for (const side of file.sides) {
    const sheet = doc.addPage([W, H])
    // A side that is turned round: the same places, measured from the other corner.
    const put = side.turned ? (x: number, y: number) => ({ x: W - mmToPt(x), y: H - mmToPt(y), rotate: degrees(180) }) : (x: number, y: number) => ({ x: mmToPt(x), y: mmToPt(y), rotate: degrees(0) })
    const fold = paper.w / 2
    for (const half of ['left', 'right'] as const) {
      const p = await drawn(side[half], half)
      sheet.drawPage(p.form, { ...put(half === 'left' ? fold - at.w : fold, at.top), width: mmToPt(p.w), height: mmToPt(at.h) })
    }
    if (!test) continue
    const grey = rgb(0.45, 0.45, 0.45)
    if (side.face === 'front') sheet.drawLine({ start: { x: W / 2, y: mmToPt(MARGIN_MM) }, end: { x: W / 2, y: H - mmToPt(MARGIN_MM) }, thickness: 0.8, color: grey, dashArray: [6, 4] })
    if (side.left === file.pages.length - 1) sheet.drawRectangle({ ...put(fold - test.frame.w, (paper.h - test.frame.h) / 2), width: mmToPt(test.frame.w), height: mmToPt(test.frame.h), borderWidth: 0.8, borderColor: grey })
  }
  if (run.signal?.aborted) throw abortError()
  return doc.save()
}

const job = (book: Book, s: BookletSettings, file: BookletFile, test?: { frame: { w: number; h: number } }) => ({
  fileName: file.fileName, steps: 2 * file.sides.length, pages: file.sides.length, ...(file.withNext ? { withNext: true as const } : {}),
  build: (deps: ExportDeps, run: RunOptions) => buildBookletPdf(book, s, deps, file, run, test),
})

/** Every booklet, written or downloaded as the other exports are. */
export const exportBooklets = (book: Book, s: BookletSettings, deps: ExportDeps, folder: TripFolder | null, onProgress: (p: ExportProgress) => void, opts: ExportOptions = {}): Promise<ExportResult> =>
  runJobs(book, plannedBooklets(book, s).map((f) => job(book, s, f)), fileNameFor(book.title, null, 'zip', ' - booklet'), deps, folder, onProgress, opts)

/** The test sheet for these settings (two sheets when printing one side at a time). */
export function exportBookletTest(book: Book, s: BookletSettings, deps: ExportDeps, folder: TripFolder | null, onProgress: (p: ExportProgress) => void, opts: ExportOptions = {}): Promise<ExportResult> {
  const test = bookletTest(book, s)
  return runJobs(book, test.files.map((f) => job(test.book, s, f, { frame: test.frame })), fileNameFor(book.title, null, 'zip', ' - booklet test'), deps, folder, onProgress, opts)
}
