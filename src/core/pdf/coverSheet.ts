// The print shop's cover: one wide sheet with the back panel, the spine and the front panel side by side, plus the
// wrap (the bleed, or a hardcover's turn-in) all round. Each panel is drawn exactly as the book's own page, at the
// book's bleed, then placed on the sheet cropped at the spine edges.
import { PDFDocument } from 'pdf-lib'
import type { Book, Box, CrewMember, ExportSettings, Page } from '../model'
import { paperSpec } from '../paper'
import { LINE_HEIGHT, PT_TO_MM } from '../style'
import { currentCover, roleDefault } from '../styles'
import { mmToPt } from '../units'
import { EXPORT_DPI, JPEG_QUALITY, color, drawBackground, drawElement, drawOneLine, newAssetCache, type AssetCache, type ExportDeps } from './draw'
import { pdfTitle } from './plan'
import { printShopOf, spineColor, spineInk, spineSuffix, spineText, spineWidthMm } from './printShop'

const abortError = () => new DOMException('Export cancelled', 'AbortError')

export interface SheetGeometry { r: number; W: number; H: number; S: number; sheetW: number; sheetH: number; trim: Box; back: Box; spine: Box; front: Box }

/** The cover sheet in mm from its top-left corner. `r` is the wrap: the bleed on a softcover, the shop's turn-in on a hardcover. */
export function sheetGeometry(book: Book, spineMm: number): SheetGeometry {
  const ps = printShopOf(book)
  const r = ps.binding === 'hardcover' ? ps.wrapMm : book.bleed
  const { w: W, h: H } = book.trim, S = spineMm
  return {
    r, W, H, S, sheetW: r + W + S + W + r, sheetH: r + H + r,
    trim: { x: r, y: r, w: 2 * W + S, h: H },
    back: { x: r, y: r, w: W, h: H },
    spine: { x: r + W, y: r, w: S, h: H },
    front: { x: r + W + S, y: r, w: W, h: H },
  }
}

interface RunOptions { cache?: AssetCache; signal?: AbortSignal; onPage?(): void }

/**
 * The cover sheet PDF for one copy (and volume): `front` and `back` are its cover and back pages, `insidePageCount`
 * the inside file's page count, which sets the spine width and whether the spine carries the title; `member` is
 * whose copy it is (null: the plain copy), for the document title.
 */
export async function buildCoverPdf(
  book: Book, s: ExportSettings, deps: ExportDeps, front: Page, back: Page, insidePageCount: number, volume: number | null,
  member: CrewMember | null, run: RunOptions = {},
): Promise<Uint8Array> {
  const spineMm = spineWidthMm(insidePageCount, book.printShop).mm
  const g = sheetGeometry(book, spineMm)
  const doc = await PDFDocument.create()
  doc.setTitle(pdfTitle(book, member))
  if (book.author.trim()) doc.setAuthor(book.author.trim())
  doc.setCreator('Travel Book')
  doc.setProducer('Travel Book (pdf-lib)')
  const sheetW = mmToPt(g.sheetW), sheetH = mmToPt(g.sheetH)
  const sheet = doc.addPage([sheetW, sheetH])
  // mm from the sheet's top-left → pt from its bottom-left.
  const rect = (x: number, y: number, w: number, h: number) => ({ x: mmToPt(x), y: sheetH - mmToPt(y + h), width: mmToPt(w), height: mmToPt(h) })
  const cache = run.cache ?? newAssetCache()
  const dpi = EXPORT_DPI[s.quality], quality = JPEG_QUALITY[s.quality]

  // 1. A wrap wider than the bleed shows each panel's plain paper colour, split at the middle of the spine.
  const split = g.r + g.W + g.S / 2
  sheet.drawRectangle({ ...rect(0, 0, split, g.sheetH), color: color(paperSpec(back, book).base) })
  sheet.drawRectangle({ ...rect(split, 0, g.sheetW - split, g.sheetH), color: color(paperSpec(front, book).base) })

  // 2. Each panel drawn on its own page at the book's bleed, then placed with its bleed kept on the outer, top and
  // bottom edges (as much as the wrap has room for) and cut at the trim on the spine edge.
  const b = book.bleed, e = Math.min(b, g.r)
  const panel = async (p: Page, pageIndex: number, spineSide: 'left' | 'right', at: Box) => {
    if (run.signal?.aborted) throw abortError()
    const scratch = await PDFDocument.create()
    const page = scratch.addPage([mmToPt(g.W + 2 * b), mmToPt(g.H + 2 * b)])
    const ctx = { doc: scratch, page, pageIndex, book, deps, dpi, quality, cache, embedded: new Map() }
    await drawBackground(ctx, p)
    for (const el of p.elements) await drawElement(ctx, el)
    // embedPage copies the page's objects now, so its images must be written first.
    await scratch.flush()
    const left = spineSide === 'left' ? b : b - e, right = spineSide === 'right' ? b + g.W : b + g.W + e
    const embedded = await doc.embedPage(page, { left: mmToPt(left), right: mmToPt(right), bottom: mmToPt(b - e), top: mmToPt(b + g.H + e) })
    sheet.drawPage(embedded, rect(at.x - (spineSide === 'left' ? 0 : e), at.y - e, g.W + e, g.H + 2 * e))
    run.onPage?.()
  }
  await panel(back, 0, 'right', g.back)
  await panel(front, 1, 'left', g.front)

  // 3. The spine, the full height of the sheet.
  const fill = spineColor(back, front, book)
  sheet.drawRectangle({ ...rect(g.spine.x, 0, g.spine.w, g.sheetH), color: color(fill) })

  // 4. The title down the spine. The context's bleed is the wrap, so trim coordinates land on the sheet's trim.
  const st = spineText(book.title, volume, g.S, g.H, insidePageCount)
  if (st.text) {
    const w = g.H - 20, h = st.sizePt * PT_TO_MM * LINE_HEIGHT
    const box = { x: g.W + g.S / 2 - w / 2, y: g.H / 2 - h / 2, w, h }
    // Rotated 90° clockwise (the renderers' sign), the line runs down the spine: read top to bottom with the book
    // face up. One line only: the plan's estimate is checked against the real width and cut further if needed.
    const suffix = spineSuffix(volume)
    const { font } = roleDefault(book.theme, currentCover(book), 'title', 'cover')
    await drawOneLine({ doc, page: sheet, pageIndex: 0, book: { ...book, bleed: g.r }, deps, dpi, quality, cache, embedded: new Map() },
      box, 90, st.text.slice(0, st.text.length - suffix.length), suffix, font, st.sizePt, spineInk(fill))
  }

  // 5. Boxes: the whole sheet is bleed; the trim runs from the back's outer edge to the front's.
  sheet.setMediaBox(0, 0, sheetW, sheetH)
  sheet.setBleedBox(0, 0, sheetW, sheetH)
  const t = rect(g.trim.x, g.trim.y, g.trim.w, g.trim.h)
  sheet.setTrimBox(t.x, t.y, t.width, t.height)
  if (run.signal?.aborted) throw abortError()
  return doc.save()
}
