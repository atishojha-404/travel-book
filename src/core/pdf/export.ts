// Print-ready PDFs of the book: page = trim + bleed on every side, TrimBox and BleedBox set, the
// cover as page 1. One copy per crew member (their dedication page) and/or a plain copy, each whole or split into
// volumes, and each as one PDF or as an inside file plus a wide cover sheet for a print shop; written to
// <trip>/exports/ or downloaded (several files as one zip). Runs entirely in the browser.
import { Zip, ZipPassThrough } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import type { Book, CrewMember, ExportSettings, Page } from '../model'
import { mmToPt } from '../units'
import { downloadBlob } from '../../platform/download'
import type { TripFolder } from '../../platform/folder'
import { buildCoverPdf } from './coverSheet'
import { EXPORT_DPI, JPEG_QUALITY, drawBackground, drawElement, newAssetCache, type AssetCache, type ExportDeps } from './draw'
import { shownText } from './text'
import { fileNameFor, pagesForCopy, pdfTitle, plannedFiles, type ExportProgress, type ExportResult } from './plan'

export type { ExportDeps, StickerSource, TraceEvent } from './draw'
export { fileNameFor, pagesForCopy, plannedCopies, plannedFiles, type PlannedCopy, type PlannedFile } from './plan'
export { EXPORT_DPI, JPEG_QUALITY } from './draw'
export type { ExportProgress, ExportResult } from './plan'

const abortError = () => new DOMException('Export cancelled', 'AbortError')

/** `pages`: what to draw (default: `dedicateTo`'s copy of the book). */
interface RunOptions { cache?: AssetCache; signal?: AbortSignal; onPage?(): void; pages?: Page[] }

export async function buildPdf(book: Book, s: ExportSettings, deps: ExportDeps, dedicateTo: CrewMember | null, run: RunOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(pdfTitle(book, dedicateTo))
  if (book.author.trim()) doc.setAuthor(book.author.trim())
  doc.setCreator('Travel Book')
  doc.setProducer('Travel Book (pdf-lib)')
  const W = mmToPt(book.trim.w + 2 * book.bleed), H = mmToPt(book.trim.h + 2 * book.bleed)
  const trim = { x: mmToPt(book.bleed), y: mmToPt(book.bleed), w: mmToPt(book.trim.w), h: mmToPt(book.trim.h) }
  const cache = run.cache ?? newAssetCache()
  const embedded = new Map()
  for (const [i, p] of (run.pages ?? pagesForCopy(book, dedicateTo)).entries()) {
    if (run.signal?.aborted) throw abortError()
    const page = doc.addPage([W, H])
    page.setMediaBox(0, 0, W, H)
    page.setBleedBox(0, 0, W, H)
    page.setTrimBox(trim.x, trim.y, trim.w, trim.h)
    const ctx = { doc, page, pageIndex: i, book, deps, dpi: EXPORT_DPI[s.quality], quality: JPEG_QUALITY[s.quality], cache, embedded }
    await drawBackground(ctx, p)
    for (const el of p.elements) await drawElement(ctx, el)
    run.onPage?.()
  }
  if (run.signal?.aborted) throw abortError()
  return doc.save()
}

/**
 * Builds every planned file one after another (each photo window encoded once and reused), writing
 * each to `exports/` as soon as it is done when the folder is writable; otherwise downloads them.
 */
export async function exportAll(
  book: Book, s: ExportSettings, deps: ExportDeps, folder: TripFolder | null,
  onProgress: (p: ExportProgress) => void,
  opts: { signal?: AbortSignal; download?: (name: string, blob: Blob) => void } = {},
): Promise<ExportResult> {
  const t0 = performance.now()
  const planned = plannedFiles(book, s)
  // A cover file's two pages are its two panels.
  const total = planned.reduce((n, f) => n + f.pages.length, 0)
  const cache = newAssetCache()
  const missingIds = new Set<string>()
  const missingStickers = new Set<string>()
  const missingLetters = new Set<string>()
  const runDeps: ExportDeps = {
    ...deps,
    onMissing: (id) => { missingIds.add(id); deps.onMissing?.(id) },
    onMissingSticker: (id) => { missingStickers.add(id); deps.onMissingSticker?.(id) },
    onMissingLetters: (text) => { missingLetters.add(shownText(text, deps.fonts)); deps.onMissingLetters?.(text) },
  }
  const toFolder = !!folder?.canWrite
  const download = opts.download ?? downloadBlob
  const files: ExportResult['files'] = []
  // Several downloaded PDFs become one zip, fed as each file finishes: only one PDF is held in memory at a time
  // besides the zip's own (Blob) parts.
  const zip = !toFolder && planned.length > 1 ? zipWriter() : null
  let single: { name: string; blob: Blob } | null = null
  let done = 0

  try {
  // plannedFiles puts each cover file right after its inside file, whose page count sets the spine.
  let insideCount = 0
  for (const [i, c] of planned.entries()) {
    onProgress({ done, total, copy: i, copies: planned.length, fileName: c.fileName })
    const run = {
      cache, signal: opts.signal,
      onPage: () => { done++; onProgress({ done, total, copy: i, copies: planned.length, fileName: c.fileName }) },
    }
    if (c.part === 'inside') insideCount = c.pages.length
    const bytes = c.part === 'cover'
      ? await buildCoverPdf(book, s, runDeps, c.pages[0], c.pages[1], insideCount, c.volume, c.member, run)
      : await buildPdf(book, s, runDeps, c.member, { ...run, pages: c.pages })
    if (opts.signal?.aborted) throw abortError()
    files.push({ name: c.fileName, size: bytes.byteLength, pages: c.part === 'cover' ? 1 : c.pages.length })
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
    missingLetters: [...missingLetters],
    target: toFolder ? 'folder' : 'download', downloadName, ms: performance.now() - t0 }
}

/** Stored (not deflated) zip: the PDFs are mostly JPEG data already. Files are added one at a time. */
export function zipWriter() {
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
