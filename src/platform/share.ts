// The book for friends who won't print: the plain copy's screen-quality PDF, drawn page by page with pdf.js
// (loaded only here), cropped to the trim and joined into spreads, then written as one flipbook HTML file or a zip
// of spread JPEGs. Everything stays on this machine; pdf.js and its worker come from the app's own files.
import type { Book } from '../core/model'
import { mmToPt } from '../core/units'
import { buildPdf, fileNameFor, pagesForCopy, zipWriter, type ExportDeps } from '../core/pdf/export'
import { flipbookParts, type FlipbookSpread } from '../core/share/flipbook'
import { groupSpreads, qrLinks, spreadFileNames, type Spread } from '../core/share/spreads'
import { downloadBlob } from './download'
import type { TripFolder } from './folder'

export type ShareKind = 'flipbook' | 'spreads'

export interface ShareResult {
  name: string
  size: number
  target: 'folder' | 'download'
  /** A flipbook still over FLIPBOOK_LIMIT after both smaller encodings. */
  overSize: boolean
  missing: string[]
  missingStickers: string[]
}

type Canvas = OffscreenCanvas | HTMLCanvasElement

export interface PageRenderer {
  pageCount: number
  /** One PDF page cropped to the trim, `trimPx` wide. */
  render(index: number, trimPx: number): Promise<Canvas>
  destroy(): void
}

/** Trim width of one page in pixels (a spread is twice that). */
export const PAGE_PX = 1000
export const SHARE_JPEG_QUALITY = 0.82
/** 20 MB: what most chat apps still send. */
export const FLIPBOOK_LIMIT = 20 * 1000 * 1000
/** Smaller encodings tried, in order, for a flipbook over the limit. Spread images always use the first settings. */
const FLIPBOOK_FALLBACKS = [{ pagePx: PAGE_PX, quality: 0.7 }, { pagePx: 800, quality: 0.7 }]

const abortError = () => new DOMException('Export cancelled', 'AbortError')

/** Opens the PDF with pdf.js, loaded on first use. Text is drawn as paths, so no fonts, CMaps or WASM are fetched. */
export async function openPdfRenderer(bytes: Uint8Array, book: Book): Promise<PageRenderer> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({
    data: bytes, useSystemFonts: false, useWorkerFetch: false, useWasm: false, disableWorkerRendering: true,
    stopAtErrors: true, verbosity: pdfjs.VerbosityLevel.ERRORS,
  })
  const doc = await task.promise
  const trimPt = mmToPt(book.trim.w), bleedPt = mmToPt(book.bleed)
  return {
    pageCount: doc.numPages,
    async render(index, trimPx) {
      const page = await doc.getPage(index + 1)
      try {
        const scale = trimPx / trimPt
        const bleedPx = bleedPt * scale
        const canvas = document.createElement('canvas')
        canvas.width = trimPx
        canvas.height = Math.round((trimPx * book.trim.h) / book.trim.w)
        const viewport = page.getViewport({ scale, offsetX: -bleedPx, offsetY: -bleedPx })
        await page.render({ canvas, viewport, background: '#ffffff' }).promise
        return canvas
      } finally {
        page.cleanup()
      }
    },
    destroy() { void task.destroy() },
  }
}

function newCanvas(w: number, h: number): Canvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  return Object.assign(document.createElement('canvas'), { width: w, height: h })
}

/** Lets the browser drop a canvas's pixels now rather than at garbage collection. */
function free(c: Canvas) { c.width = 0; c.height = 0 }

async function encodeJpeg(c: Canvas, quality: number): Promise<Uint8Array> {
  const blob = 'convertToBlob' in c
    ? await c.convertToBlob({ type: 'image/jpeg', quality })
    : await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('Could not encode a spread'))), 'image/jpeg', quality))
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Makes a flipbook or spread images from the plain copy of the whole book (screen quality; the export screen's copy
 * and volume settings don't apply), writing it to `exports/` when the folder is writable, else downloading it.
 * Progress counts PDF pages drawn, then pages rendered (total 2 × page count). Cancel writes nothing.
 */
export async function makeShare(
  kind: ShareKind, book: Book, deps: ExportDeps, folder: TripFolder | null,
  onProgress: (p: { done: number; total: number }) => void,
  opts: {
    signal?: AbortSignal
    download?: (name: string, blob: Blob) => void
    openRenderer?: typeof openPdfRenderer
    encode?: (c: Canvas, quality: number) => Promise<Uint8Array>
  } = {},
): Promise<ShareResult> {
  const { signal } = opts
  const encode = opts.encode ?? encodeJpeg
  const pages = pagesForCopy(book, null)
  const total = 2 * pages.length
  let done = 0
  const tick = () => { done = Math.min(total, done + 1); onProgress({ done, total }) }
  const missingIds = new Set<string>()
  const missingStickers = new Set<string>()
  const runDeps: ExportDeps = {
    ...deps,
    onMissing: (id) => { missingIds.add(id); deps.onMissing?.(id) },
    onMissingSticker: (id) => { missingStickers.add(id); deps.onMissingSticker?.(id) },
  }
  const spreads = groupSpreads(pages)
  let out: { name: string; blob: Blob; overSize: boolean }

  onProgress({ done, total })
  try {
    const pdf = await buildPdf(book, { quality: 'screen', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }, runDeps, null,
      { pages, signal, onPage: tick })
    if (signal?.aborted) throw abortError()
    const renderer = await (opts.openRenderer ?? openPdfRenderer)(pdf, book)
    try {
      // Each spread rendered, joined, encoded and freed in turn: only one spread's pixels are held at a time.
      const encodeAll = async (pagePx: number, quality: number, counted: boolean): Promise<Uint8Array[]> => {
        const jpegs: Uint8Array[] = []
        for (const s of spreads) {
          const pics: Canvas[] = []
          for (const i of s.pages) {
            if (signal?.aborted) throw abortError()
            pics.push(await renderer.render(i, pagePx))
            if (signal?.aborted) throw abortError()
            if (counted) tick()
          }
          const joined = join(pics, pagePx)
          jpegs.push(await encode(joined, quality))
          if (joined !== pics[0]) free(joined)
          pics.forEach(free)
        }
        return jpegs
      }
      if (kind === 'spreads') {
        const jpegs = await encodeAll(PAGE_PX, SHARE_JPEG_QUALITY, true)
        const zip = zipWriter()
        spreadFileNames(spreads).forEach((n, i) => zip.add(n, jpegs[i]))
        out = { name: fileNameFor(book.title, null, 'zip', ' - spreads'), blob: zip.finish(), overSize: false }
      } else {
        const html = (jpegs: Uint8Array[]) => new Blob(flipbookParts(book.title, flipbookSpreads(book, pages, spreads, jpegs), pages.length, book.trim.w / book.trim.h), { type: 'text/html' })
        let blob = html(await encodeAll(PAGE_PX, SHARE_JPEG_QUALITY, true))
        for (const f of FLIPBOOK_FALLBACKS) {
          if (blob.size <= FLIPBOOK_LIMIT) break
          blob = html(await encodeAll(f.pagePx, f.quality, false))
        }
        out = { name: fileNameFor(book.title, null, 'html', ' - flipbook'), blob, overSize: blob.size > FLIPBOOK_LIMIT }
      }
    } finally {
      renderer.destroy()
    }
    if (signal?.aborted) throw abortError()
  } finally {
    deps.dispose?.()
  }

  const toFolder = !!folder?.canWrite
  if (toFolder) await folder!.writeFile(`exports/${out.name}`, out.blob)
  else (opts.download ?? downloadBlob)(out.name, out.blob)
  const byId = new Map(book.photos.map((p) => [p.id, p.relPath]))
  const stickerPath = new Map(book.userStickers.map((u) => [`user:${u.id}`, u.relPath]))
  return {
    name: out.name, size: out.blob.size, target: toFolder ? 'folder' : 'download', overSize: out.overSize,
    missing: [...missingIds].map((id) => byId.get(id) ?? id),
    missingStickers: [...missingStickers].map((id) => stickerPath.get(id) ?? id),
  }
}

/** A lone page as is; two pages side by side with no gap (panorama halves stay joined). */
function join(pics: Canvas[], pagePx: number): Canvas {
  if (pics.length === 1) return pics[0]
  const c = newCanvas(pagePx * pics.length, pics[0].height)
  const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
  if (!ctx) throw new Error('Could not draw a spread')
  pics.forEach((p, i) => ctx.drawImage(p, i * pagePx, 0))
  return c
}

function flipbookSpreads(book: Book, pages: Book['pages'], spreads: Spread[], jpegs: Uint8Array[]): FlipbookSpread[] {
  return spreads.map((s, i) => ({ label: s.label, jpeg: jpegs[i], single: s.pages.length === 1, links: qrLinks(book, pages, s) }))
}
