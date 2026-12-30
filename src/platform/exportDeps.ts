// Browser side of the PDF export: full-resolution photo decode → crop → JPEG at the export size,
// sticker files (bundled Twemoji, or the user's from <trip>/stickers/ with IndexedDB as fallback),
// the bundled paper textures and cover illustrations,
// the diary fonts, and the device's own for letters those lack. Everything stays on this machine.
import type { MediaItem } from '../core/media'
import type { Book, Box, FilterId, FontId } from '../core/model'
import type { ExportDeps, StickerSource } from '../core/pdf/draw'
import { encodeWindow, type ExportImageJob, type ExportImageResult } from './exportImage'
import type { TripFolder } from './folder'
import { deviceLetters } from './letters'
import { inTime, loadFile, startWorker } from './latePart'
import { isMissingPart } from './missingPart'
import { publicUrl } from './publicUrl'
import { illustrationUrl, paperUrl } from '../ui/render/paperAssets'
import { getUserSticker } from './store'
import exportWorkerUrl from './export.worker.ts?worker&url'

export const FONT_FILES: Record<FontId, string> = {
  caveat: 'Caveat-VariableFont_wght.ttf',
  kalam: 'Kalam-Regular.ttf',
  'special-elite': 'SpecialElite-Regular.ttf',
  'patrick-hand': 'PatrickHand-Regular.ttf',
  shadows: 'ShadowsIntoLight-Regular.ttf',
  amatic: 'AmaticSC-Bold.ttf',
  playfair: 'PlayfairDisplay-VariableFont_wght.ttf',
  nunito: 'Nunito-VariableFont_wght.ttf',
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const r = await loadFile(url)
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`)
  return r.arrayBuffer()
}

const fontCache = new Map<FontId, Promise<ArrayBuffer>>()

/** One font file, fetched once per session and shared by the export and the editor's travel pieces. */
export function loadFont(id: FontId): Promise<ArrayBuffer> {
  let p = fontCache.get(id)
  if (!p) {
    p = fetchBytes(publicUrl(`fonts/${FONT_FILES[id]}`))
    p.catch(() => fontCache.delete(id)) // a failed fetch is tried again next time
    fontCache.set(id, p)
  }
  return p
}

let kalamBold: Promise<ArrayBuffer> | null = null
/** The bold Kalam, for bold texts in it and for the letters it lends other bold fonts. */
function loadKalamBold(): Promise<ArrayBuffer> {
  if (!kalamBold) {
    kalamBold = fetchBytes(publicUrl('fonts/Kalam-Bold.ttf'))
    kalamBold.catch(() => { kalamBold = null })
  }
  return kalamBold
}

export async function loadFonts(): Promise<Record<FontId, ArrayBuffer>> {
  const ids = Object.keys(FONT_FILES) as FontId[]
  const entries = await Promise.all(ids.map(async (id) => [id, await loadFont(id)] as const))
  return Object.fromEntries(entries) as Record<FontId, ArrayBuffer>
}

export interface ExportDepsOptions {
  book: Book
  items: MediaItem[]
  folder: TripFolder | null
  folderKey: string
  getSticker?: (folderKey: string, id: string) => Promise<Blob | null>
  fonts?: Record<FontId, ArrayBuffer>
  /** Ends the wait for a part that is still loading, and for the photo in work. */
  signal?: AbortSignal
  /** Told when a part of the app could not be loaded, such as the HEIC decoder: not the fault of a photo. */
  onLacking?(e: Error): void
}

const blobBytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())

export async function createExportDeps(o: ExportDepsOptions): Promise<ExportDeps> {
  const [fonts, kalamBold] = o.fonts ? [o.fonts] : await inTime(Promise.all([loadFonts(), loadKalamBold()]), 'the fonts', o.signal, Infinity)
  const byId = new Map(o.items.map((i) => [i.id, i]))
  const fileAt = async (relPath: string): Promise<File | null> => (o.folder ? o.folder.getFile(relPath) : null)
  const letters = deviceLetters()
  const lacking = (e: unknown) => { if (e instanceof Error && isMissingPart(e.message)) o.onLacking?.(e) }
  /** A file of the app itself. */
  const part = (url: string) => loadFile(url, o.signal).catch((e) => { lacking(e); throw e })
  const worker = typeof Worker === 'undefined' ? null : exportWorker(o.signal)

  return {
    fonts, kalamBold,
    letters: { ...letters, ready: (...a) => inTime(letters.ready(...a), 'the fonts', o.signal) },
    // One photo at a time, decoded in a worker: the full-resolution bitmap is closed before the next one.
    async loadImage(photoId: string, crop: Box, target: { w: number; h: number }, quality: number, filter?: FilterId, brighten?: boolean) {
      const item = byId.get(photoId)
      const relPath = item?.relPath ?? o.book.photos.find((p) => p.id === photoId)?.relPath
      if (!item || !relPath) return null
      try {
        const file = await fileAt(relPath)
        if (!file) return null
        // `filter` and `brighten` only when set, so a plain job is the same message as before.
        const job = { file, kind: item.kind, crop, target, quality, ...(filter ? { filter } : {}), ...(brighten ? { brighten: true } : {}) }
        return await (worker ? worker.run(job) : encodeWindow(file, item.kind, crop, target, quality, filter, brighten))
      } catch (e) {
        lacking(e)
        return null // missing or undecodable (e.g. a DNG without a preview): drawn as "Photo missing"
      }
    },
    dispose() { worker?.dispose(); letters.dispose() },
    async loadSticker(id: string): Promise<StickerSource | null> {
      const tw = /^tw:([0-9a-f]+(?:-[0-9a-f]+)*)$/.exec(id)
      if (tw) {
        const r = await part(publicUrl(`stickers/${tw[1]}.svg`))
        return r.ok ? { kind: 'svg', text: await r.text() } : null
      }
      if (!id.startsWith('user:')) return null
      const userId = id.slice(5)
      const rel = o.book.userStickers.find((u) => u.id === userId)?.relPath
      // The trip folder's copy first; read-only folders keep uploads only in IndexedDB.
      let blob: Blob | null = null
      if (rel) blob = await fileAt(rel).catch(() => null)
      blob ??= await (o.getSticker ?? getUserSticker)(o.folderKey, userId).catch(() => null)
      if (!blob) return null
      const isSvg = blob.type === 'image/svg+xml' || (!blob.type && !!rel?.toLowerCase().endsWith('.svg'))
      return isSvg ? { kind: 'svg', text: await blob.text() } : { kind: 'png', bytes: await blobBytes(blob) }
    },
    rasterizeSvg,
    async loadPaper(name) {
      const r = await part(paperUrl(name))
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null
    },
    async loadIllustration(id) {
      const r = await part(illustrationUrl(id))
      return r.ok ? r.text() : null
    },
    // Test hook: with `window.__tbTrace = []` set beforehand (the e2e does), every text and sticker
    // drawn into a PDF is recorded there. Nothing is recorded or sent otherwise.
    trace: (e) => { (globalThis as { __tbTrace?: unknown[] }).__tbTrace?.push(e) },
  }
}

/** The export worker, created on first use; jobs are answered by id. */
function exportWorker(signal?: AbortSignal) {
  let w: Promise<Worker> | null = null
  let next = 1
  const stop = new AbortController()
  const pending = new Map<number, { resolve(b: Uint8Array): void; reject(e: Error): void }>()
  const failAll = (e: Error) => { for (const p of pending.values()) p.reject(e); pending.clear() }
  const start = async () => {
    const worker = await startWorker(() => new Worker(exportWorkerUrl, { type: 'module', name: 'export' }), exportWorkerUrl, 'The export worker', stop.signal)
    worker.onmessage = (e: MessageEvent<ExportImageResult>) => {
      const p = pending.get(e.data.jobId)
      if (!p) return
      pending.delete(e.data.jobId)
      if (e.data.error !== undefined) p.reject(new Error(e.data.error))
      else p.resolve(e.data.bytes)
    }
    worker.onerror = (e) => { e.preventDefault?.(); w = null; worker.terminate(); failAll(new Error(e.message ? `export worker failed: ${e.message}` : 'Could not load the export worker')) }
    const end = () => { worker.terminate(); failAll(new Error('export finished')) }
    if (stop.signal.aborted) end()
    else stop.signal.addEventListener('abort', end, { once: true })
    return worker
  }
  const dispose = () => { signal?.removeEventListener('abort', dispose); stop.abort() }
  if (signal?.aborted) stop.abort()
  else signal?.addEventListener('abort', dispose, { once: true })
  return {
    async run(job: Omit<ExportImageJob, 'jobId'>): Promise<Uint8Array> {
      const worker = await (w ??= start().catch((e) => { w = null; throw e }))
      if (stop.signal.aborted) throw new Error('export finished')
      const jobId = next++
      return new Promise((resolve, reject) => {
        pending.set(jobId, { resolve, reject })
        worker.postMessage({ jobId, ...job } satisfies ExportImageJob)
      })
    },
    dispose,
  }
}

/** Draws an SVG at `target` pixels (aspect kept) through an <img> and returns PNG bytes. */
export async function rasterizeSvg(svg: string, target: { w: number; h: number }): Promise<Uint8Array | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const nw = img.naturalWidth || target.w, nh = img.naturalHeight || target.h
    const s = Math.min(target.w / nw, target.h / nh)
    const w = Math.max(1, Math.round(nw * s)), h = Math.max(1, Math.round(nh * s))
    const canvas = new OffscreenCanvas(w, h)
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
    return blobBytes(await canvas.convertToBlob({ type: 'image/png' }))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
