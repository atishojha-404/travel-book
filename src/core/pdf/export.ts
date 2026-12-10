// Print-ready PDFs of the book: page = trim + bleed on every side, TrimBox and BleedBox set, the
// cover as page 1. One copy per crew member (their dedication page) and/or a plain copy, written to
// <trip>/exports/ or downloaded (several files as one zip). Runs entirely in the browser.
import { Zip, ZipPassThrough } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import type { Book, CrewMember, ExportSettings } from '../model'
import { mmToPt } from '../units'
import { downloadBlob } from '../../platform/download'
import type { TripFolder } from '../../platform/folder'
import { drawBackground, drawElement, newAssetCache, type AssetCache, type ExportDeps } from './draw'
import { fileNameFor, pagesForCopy, plannedCopies, type ExportProgress, type ExportResult } from './plan'

export type { ExportDeps, StickerSource, TraceEvent } from './draw'
export { fileNameFor, pagesForCopy, plannedCopies, type PlannedCopy } from './plan'
export type { ExportProgress, ExportResult } from './plan'

export const EXPORT_DPI = { print: 300, screen: 150 } as const
export const JPEG_QUALITY = { print: 0.92, screen: 0.8 } as const

const abortError = () => new DOMException('Export cancelled', 'AbortError')

interface RunOptions { cache?: AssetCache; signal?: AbortSignal; onPage?(): void }

export async function buildPdf(book: Book, s: ExportSettings, deps: ExportDeps, dedicateTo: CrewMember | null, run: RunOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(dedicateTo ? `${book.title} - ${dedicateTo.name}` : book.title)
  if (book.author.trim()) doc.setAuthor(book.author.trim())
  doc.setCreator('Travel Book')
  doc.setProducer('Travel Book (pdf-lib)')
  const W = mmToPt(book.trim.w + 2 * book.bleed), H = mmToPt(book.trim.h + 2 * book.bleed)
  const trim = { x: mmToPt(book.bleed), y: mmToPt(book.bleed), w: mmToPt(book.trim.w), h: mmToPt(book.trim.h) }
  const cache = run.cache ?? newAssetCache()
  const embedded = new Map()
  for (const [i, p] of pagesForCopy(book, dedicateTo).entries()) {
    if (run.signal?.aborted) throw abortError()
    const page = doc.addPage([W, H])
    page.setMediaBox(0, 0, W, H)
    page.setBleedBox(0, 0, W, H)
    page.setTrimBox(trim.x, trim.y, trim.w, trim.h)
    drawBackground(page, book, p.background)
    const ctx = { doc, page, pageIndex: i, book, deps, dpi: EXPORT_DPI[s.quality], quality: JPEG_QUALITY[s.quality], cache, embedded }
    for (const el of p.elements) await drawElement(ctx, el)
    run.onPage?.()
  }
  if (run.signal?.aborted) throw abortError()
  return doc.save()
}

/**
 * Builds every planned copy one after another (each photo window encoded once and reused), writing
 * each to `exports/` as soon as it is done when the folder is writable; otherwise downloads them.
 */
export async function exportAll(
  book: Book, s: ExportSettings, deps: ExportDeps, folder: TripFolder | null,
  onProgress: (p: ExportProgress) => void,
  opts: { signal?: AbortSignal; download?: (name: string, blob: Blob) => void } = {},
): Promise<ExportResult> {
  const t0 = performance.now()
  const copies = plannedCopies(book, s)
  const pageCount = pagesForCopy(book, null).length
  const total = copies.length * pageCount
  const cache = newAssetCache()
  const missingIds = new Set<string>()
  const missingStickers = new Set<string>()
  const runDeps: ExportDeps = {
    ...deps,
    onMissing: (id) => { missingIds.add(id); deps.onMissing?.(id) },
    onMissingSticker: (id) => { missingStickers.add(id); deps.onMissingSticker?.(id) },
  }
  const toFolder = !!folder?.canWrite
  const download = opts.download ?? downloadBlob
  const files: ExportResult['files'] = []
  // Several downloaded PDFs become one zip, fed as each copy finishes: only one PDF is held in memory at a time
  // besides the zip's own (Blob) parts.
  const zip = !toFolder && copies.length > 1 ? zipWriter() : null
  let single: { name: string; blob: Blob } | null = null
  let done = 0

  try {
  for (const [i, c] of copies.entries()) {
    onProgress({ done, total, copy: i, copies: copies.length, fileName: c.fileName })
    const bytes = await buildPdf(book, s, runDeps, c.member, {
      cache, signal: opts.signal,
      onPage: () => { done++; onProgress({ done, total, copy: i, copies: copies.length, fileName: c.fileName }) },
    })
    if (opts.signal?.aborted) throw abortError()
    files.push({ name: c.fileName, size: bytes.byteLength, pages: pageCount })
    if (toFolder) await folder!.writeFile(`exports/${c.fileName}`, new Blob([bytes as BlobPart], { type: 'application/pdf' }))
    else if (zip) zip.add(c.fileName, bytes)
    else single = { name: c.fileName, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) }
  }
  } finally {
    deps.dispose?.()
  }

  let downloadName: string | undefined
  if (zip) {
    downloadName = fileNameFor(book.title, null, 'zip')
    download(downloadName, zip.finish())
  } else if (single) {
    downloadName = single.name
    download(downloadName, single.blob)
  }
  const byId = new Map(book.photos.map((p) => [p.id, p.relPath]))
  const stickerPath = new Map(book.userStickers.map((u) => [`user:${u.id}`, u.relPath]))
  return {
    files, missing: [...missingIds].map((id) => byId.get(id) ?? id),
    missingStickers: [...missingStickers].map((id) => stickerPath.get(id) ?? id),
    target: toFolder ? 'folder' : 'download', downloadName, ms: performance.now() - t0 }
}

/** Stored (not deflated) zip: the PDFs are mostly JPEG data already. Files are added one at a time. */
function zipWriter() {
  const parts: Blob[] = []
  let failed: unknown = null
  const zip = new Zip((err, chunk) => { if (err) failed = err; else parts.push(new Blob([chunk as BlobPart])) })
  return {
    add(name: string, bytes: Uint8Array) {
      const entry = new ZipPassThrough(name)
      zip.add(entry)
      entry.push(bytes, true)
      if (failed) throw failed
    },
    finish(): Blob {
      zip.end()
      if (failed) throw failed
      return new Blob(parts, { type: 'application/zip' })
    },
  }
}
