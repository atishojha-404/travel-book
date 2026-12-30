// Print-ready PDFs of the book: page = trim + bleed on every side, TrimBox and BleedBox set, the
// cover as page 1. One copy per crew member (their dedication page) and/or a plain copy, each whole or split into
// volumes, and each as one PDF or as an inside file plus a wide cover sheet for a print shop; written to
// <trip>/exports/ or downloaded (several files as one zip). Runs entirely in the browser.
import { Zip, ZipPassThrough } from 'fflate'
import { PDFDocument, type PDFPage } from 'pdf-lib'
import type { Book, CrewMember, ExportSettings, Page } from '../model'
import { pageMarks, type PageMark } from '../layout/pageNumbers'
import { mmToPt } from '../units'
import { downloadBlob } from '../../platform/download'
import type { TripFolder } from '../../platform/folder'
import { buildCoverPdf } from './coverSheet'
import { EXPORT_DPI, JPEG_QUALITY, drawBackground, drawElement, drawPageMark, newAssetCache, type AssetCache, type ExportDeps } from './draw'
import { shownText } from './text'
import { fileNameFor, pagesForCopy, pdfTitle, plannedFiles, type ExportProgress, type ExportResult } from './plan'

export type { ExportDeps, StickerSource, TraceEvent } from './draw'
export { fileNameFor, pagesForCopy, plannedCopies, plannedFiles, type PlannedCopy, type PlannedFile } from './plan'
export { EXPORT_DPI, JPEG_QUALITY } from './draw'
export type { ExportProgress, ExportResult } from './plan'

const abortError = () => new DOMException('Export cancelled', 'AbortError')

/** `pages`: what to draw (default: `dedicateTo`'s copy of the book), with the numbers `marks` has for them. */
interface RunOptions { cache?: AssetCache; signal?: AbortSignal; onPage?(): void; pages?: Page[]; marks?: ReadonlyMap<string, PageMark>; /** Run on each page once it is drawn. */ finish?(page: PDFPage, index: number): void }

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
  const pages = run.pages ?? pagesForCopy(book, dedicateTo)
  // Pages that are given may be a file with a printer's blanks in it: only who gives them knows their numbers.
  const marks = run.marks ?? (run.pages ? undefined : pageMarks(book, pages))
  for (const [i, p] of pages.entries()) {
    if (run.signal?.aborted) throw abortError()
    const page = doc.addPage([W, H])
    page.setMediaBox(0, 0, W, H)
    page.setBleedBox(0, 0, W, H)
    page.setTrimBox(trim.x, trim.y, trim.w, trim.h)
    const ctx = { doc, page, pageIndex: i, book, deps, dpi: EXPORT_DPI[s.quality], quality: JPEG_QUALITY[s.quality], cache, embedded }
    await drawBackground(ctx, p)
    for (const el of p.elements) await drawElement(ctx, el)
    const mark = marks?.get(p.id)
    if (mark) await drawPageMark(ctx, mark)
    run.finish?.(page, i)
    run.onPage?.()
  }
  if (run.signal?.aborted) throw abortError()
  return doc.save()
}

/** One file of an export run: `steps` are the pages drawn for it, `pages` the pages in it. */
export interface ExportJob { fileName: string; steps: number; pages: number; /** No use without the next file, so the two are written together or not at all. */ withNext?: true; build(deps: ExportDeps, run: { cache: AssetCache; signal?: AbortSignal; onPage(): void }): Promise<Uint8Array> }
export interface ExportOptions { signal?: AbortSignal; download?: (name: string, blob: Blob) => void }

/** Builds every planned file of the book. */
export async function exportAll(
  book: Book, s: ExportSettings, deps: ExportDeps, folder: TripFolder | null,
  onProgress: (p: ExportProgress) => void,
  opts: ExportOptions = {},
): Promise<ExportResult> {
  // plannedFiles puts each cover file right after its inside file, whose page count sets the spine.
  let insideCount = 0
  const jobs = plannedFiles(book, s).map((c): ExportJob => {
    if (c.part === 'inside') insideCount = c.pages.length
    const inside = insideCount
    return {
      // A cover file's two pages are its two panels.
      fileName: c.fileName, steps: c.pages.length, pages: c.part === 'cover' ? 1 : c.pages.length,
      build: (runDeps, run) => (c.part === 'cover'
        ? buildCoverPdf(book, s, runDeps, c.pages[0], c.pages[1], inside, c.volume, c.member, run)
        : buildPdf(book, s, runDeps, c.member, { ...run, pages: c.pages, marks: c.marks() })),
    }
  })
  return runJobs(book, jobs, fileNameFor(book.title, null, 'zip'), deps, folder, onProgress, opts)
}

/**
 * Builds the files one after another (each photo window encoded once and reused), writing each to `exports/` as soon
 * as it is done when the folder is writable; otherwise downloads them, several as one zip called `zipName`.
 */
export async function runJobs(
  book: Book, jobs: ExportJob[], zipName: string, deps: ExportDeps, folder: TripFolder | null,
  onProgress: (p: ExportProgress) => void,
  opts: ExportOptions = {},
): Promise<ExportResult> {
  const t0 = performance.now()
  const total = jobs.reduce((n, f) => n + f.steps, 0)
  const cache = newAssetCache()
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
  const toFolder = !!folder?.canWrite
  const download = opts.download ?? downloadBlob
  const files: ExportResult['files'] = []
  // Several downloaded PDFs become one zip, fed as each file finishes: only one PDF is held in memory at a time
  // besides the zip's own (Blob) parts.
  const zip = !toFolder && jobs.length > 1 ? zipWriter() : null
  let single: { name: string; blob: Blob } | null = null
  // Files for the folder that wait for the one they belong with.
  let waiting: { name: string; blob: Blob }[] = []
  let done = 0

  try {
  for (const [i, c] of jobs.entries()) {
    const report = () => onProgress({ done, total, copy: i, copies: jobs.length, fileName: c.fileName })
    report()
    const bytes = await c.build(runDeps, { cache, signal: opts.signal, onPage: () => { done++; report() } })
    if (opts.signal?.aborted) throw abortError()
    files.push({ name: c.fileName, size: bytes.byteLength, pages: c.pages })
    if (toFolder) {
      waiting.push({ name: c.fileName, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) })
      if (!c.withNext) { await writeTogether(folder!, waiting); waiting = [] }
    }
    else if (zip) zip.add(c.fileName, bytes)
    else single = { name: c.fileName, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) }
  }
  } finally {
    deps.dispose?.()
  }

  let downloadName: string | undefined
  if (zip) {
    downloadName = zipName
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
    missingArt: [...missingArt],
    missingLetters: [...missingLetters],
    target: toFolder ? 'folder' : 'download', downloadName, ms: performance.now() - t0 }
}

/** Writes files that belong together. A browser can't write two at once: when a later one fails, it is said which are already there. */
async function writeTogether(folder: TripFolder, files: { name: string; blob: Blob }[]) {
  const written: string[] = []
  for (const { name, blob } of files) {
    try { await folder.writeFile(`exports/${name}`, blob) } catch (e) {
      if (!written.length) throw e
      throw new Error(`“${written.join('”, “')}” is new, but “${name}” could not be written. Don't print them together: make them again. (${e instanceof Error ? e.message : String(e)})`)
    }
    written.push(name)
  }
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
