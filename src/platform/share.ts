// The book for friends who won't print: the plain copy's screen-quality PDF, drawn page by page with pdf.js
// (loaded only here), cropped to the trim and joined into spreads, then written as one flipbook HTML file or a zip
// of spread JPEGs. Everything stays on this machine; pdf.js and its worker come from the app's own files.
import './oldBrowsers'
import { pageMarks } from '../core/layout/pageNumbers'
import type { Book } from '../core/model'
import { mmToPt } from '../core/units'
import { buildPdf, fileNameFor, pagesForCopy, zipWriter, type ExportDeps } from '../core/pdf/export'
import { shownText } from '../core/pdf/text'
import { flipbookParts, type FlipbookSpread } from '../core/share/flipbook'
import { groupSpreads, qrLinks, spreadFileNames, type Spread } from '../core/share/spreads'
import { downloadBlob } from './download'
import type { TripFolder } from './folder'
import { loadPart, startWorker } from './latePart'
import pdfjsWorkerUrl from './pdfjsWorker.ts?worker&url'

export type ShareKind = 'flipbook' | 'spreads'

export interface ShareResult {
  name: string
  size: number
  target: 'folder' | 'download'
  /** A flipbook still over FLIPBOOK_LIMIT at the smallest encoding. */
  overSize: boolean
  missing: string[]
  missingStickers: string[]
  missingArt?: string[]
  /** Texts with letters that can't be printed (see ExportResult). */
  missingLetters: string[]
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
/**
 * The flipbook's encodings, best first: every spread is encoded at all of them in the one drawing pass, and the first
 * whose flipbook fits FLIPBOOK_LIMIT is kept. Spread images use only the first.
 */
const FLIPBOOK_SETTINGS = [
  { pagePx: PAGE_PX, quality: SHARE_JPEG_QUALITY },
  { pagePx: PAGE_PX, quality: 0.7 },
  { pagePx: 800, quality: 0.7 },
]

const abortError = () => new DOMException('Export cancelled', 'AbortError')

/** Opens the PDF with pdf.js, loaded on first use. Text is drawn as paths, so no fonts, CMaps or WASM are fetched. */
export async function openPdfRenderer(bytes: Uint8Array, book: Book, signal?: AbortSignal): Promise<PageRenderer> {
  // The legacy build runs in the older Firefox and Safari the app supports, given oldBrowsers.ts; the modern one needs
  // the newest JavaScript built-ins.
  const pdfjs = await loadPart(import('pdfjs-dist/legacy/build/pdf.mjs'), 'the PDF reader', signal)
  // A worker of our own, so that it too gets oldBrowsers.ts. pdf.js neither ends such a worker nor notices when it
  // cannot start, so both are done here; each renderer has its own.
  const port = await startWorker(() => new Worker(pdfjsWorkerUrl, { type: 'module', name: 'pdfjs' }), pdfjsWorkerUrl, 'The PDF reader', signal)
  let opened = false
  const broken = new Promise<never>((_, fail) => {
    port.addEventListener('error', (e) => {
      const what = opened ? 'The PDF reader stopped' : 'The PDF reader could not start'
      fail(new Error(e.message ? `${what}: ${e.message}` : what))
    }, { once: true })
    signal?.addEventListener('abort', () => fail(abortError()), { once: true })
  })
  broken.catch(() => {}) // it may break when nothing is waiting
  const orBroken = <T>(p: Promise<T>): Promise<T> => Promise.race([p, broken])
  let worker: InstanceType<typeof pdfjs.PDFWorker>
  let task: ReturnType<typeof pdfjs.getDocument>
  try {
    worker = new pdfjs.PDFWorker({ port: port as unknown as null }) // pdf.js's types wrongly allow only null
    task = pdfjs.getDocument({
      data: bytes, worker, useSystemFonts: false, useWorkerFetch: false, useWasm: false,
      stopAtErrors: true, verbosity: pdfjs.VerbosityLevel.ERRORS,
    })
  } catch (e) {
    port.terminate()
    throw e
  }
  /** pdf.js's own clean-up waits for an answer from the worker, which a broken one never gives. */
  const end = async () => {
    await orBroken(task.destroy()).catch(() => {})
    worker.destroy()
    port.terminate()
  }
  let doc: Awaited<typeof task.promise>
  try {
    doc = await orBroken(task.promise)
    opened = true
  } catch (e) {
    void end()
    throw e
  }
  const trimPt = mmToPt(book.trim.w), bleedPt = mmToPt(book.bleed)
  return {
    pageCount: doc.numPages,
    async render(index, trimPx) {
      const page = await orBroken(doc.getPage(index + 1))
      try {
        const scale = trimPx / trimPt
        const bleedPx = bleedPt * scale
        const canvas = document.createElement('canvas')
        canvas.width = trimPx
        canvas.height = Math.round((trimPx * book.trim.h) / book.trim.w)
        const viewport = page.getViewport({ scale, offsetX: -bleedPx, offsetY: -bleedPx })
        await orBroken(page.render({ canvas, viewport, background: '#ffffff' }).promise)
        return canvas
      } finally {
        page.cleanup()
      }
    },
    destroy() { void end() },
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
 * Each page is drawn by pdf.js once. Progress counts PDF pages drawn, then pages rendered (total 2 × page count);
 * after the last page only the last spread's encoding and the write remain. Cancel writes nothing.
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
  const missingArt = new Set<string>()
  const missingLetters = new Set<string>()
  const runDeps: ExportDeps = {
    ...deps,
    onMissing: (id) => { missingIds.add(id); deps.onMissing?.(id) },
    onMissingSticker: (id) => { missingStickers.add(id); deps.onMissingSticker?.(id) },
    onMissingArt: (name) => { missingArt.add(name); deps.onMissingArt?.(name) },
    onMissingLetters: (text) => { missingLetters.add(shownText(text, deps.fonts)); deps.onMissingLetters?.(text) },
  }
  const spreads = groupSpreads(pages)
  let out: { name: string; blob: Blob; overSize: boolean }

  onProgress({ done, total })
  try {
    const pdf = await buildPdf(book, { quality: 'screen', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }, runDeps, null,
      { pages, marks: pageMarks(book, pages), signal, onPage: tick })
    if (signal?.aborted) throw abortError()
    const renderer = await (opts.openRenderer ?? openPdfRenderer)(pdf, book, signal)
    try {
      // Each spread rendered, joined, encoded at every setting and freed in turn: only one spread's pixels are held
      // at a time (the JPEGs of every setting are kept until the pass ends).
      const settings = kind === 'spreads' ? FLIPBOOK_SETTINGS.slice(0, 1) : FLIPBOOK_SETTINGS
      const sets: Uint8Array[][] = settings.map(() => [])
      for (const s of spreads) {
        const pics: Canvas[] = []
        for (const i of s.pages) {
          if (signal?.aborted) throw abortError()
          pics.push(await renderer.render(i, PAGE_PX))
          if (signal?.aborted) throw abortError()
          tick()
        }
        const joined = join(pics, PAGE_PX)
        for (const [k, { pagePx, quality }] of settings.entries()) {
          const c = pagePx === PAGE_PX ? joined : scaled(joined, pagePx / PAGE_PX)
          sets[k].push(await encode(c, quality))
          if (c !== joined) free(c)
        }
        if (joined !== pics[0]) free(joined)
        pics.forEach(free)
      }
      if (signal?.aborted) throw abortError()
      if (kind === 'spreads') {
        const zip = zipWriter()
        spreadFileNames(spreads).forEach((n, i) => zip.add(n, sets[0][i]))
        out = { name: fileNameFor(book.title, null, 'zip', ' - spreads'), blob: zip.finish(), overSize: false }
      } else {
        const html = (jpegs: Uint8Array[]) => new Blob(flipbookParts(book.title, flipbookSpreads(book, pages, spreads, jpegs), pages.length, book.trim.w / book.trim.h), { type: 'text/html' })
        let blob = html(sets[0])
        for (let k = 1; k < sets.length && blob.size > FLIPBOOK_LIMIT; k++) blob = html(sets[k])
        sets.length = 0 // the unused sets are dropped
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
    missingArt: [...missingArt],
    missingLetters: [...missingLetters],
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

/** A smaller copy of a canvas, for the flipbook's smallest setting (no second pdf.js drawing). */
function scaled(c: Canvas, f: number): Canvas {
  const w = Math.round(c.width * f), h = Math.round(c.height * f)
  const out = newCanvas(w, h)
  const ctx = out.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
  if (!ctx) throw new Error('Could not draw a spread')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(c, 0, 0, w, h)
  return out
}

function flipbookSpreads(book: Book, pages: Book['pages'], spreads: Spread[], jpegs: Uint8Array[]): FlipbookSpread[] {
  return spreads.map((s, i) => ({ label: s.label, jpeg: jpegs[i], single: s.pages.length === 1, links: qrLinks(book, pages, s) }))
}
