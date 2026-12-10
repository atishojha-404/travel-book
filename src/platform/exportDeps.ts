// Browser side of the PDF export: full-resolution photo decode → crop → JPEG at the export size,
// sticker files (bundled Twemoji, or the user's from <trip>/stickers/ with IndexedDB as fallback)
// and the diary fonts. Everything stays on this machine.
import type { MediaItem } from '../core/media'
import type { Book, Box, FontId } from '../core/model'
import type { ExportDeps, StickerSource } from '../core/pdf/draw'
import { planImage } from '../core/pdf/image'
import { decodeOriented } from './decode'
import type { TripFile, TripFolder } from './folder'
import { getUserSticker } from './store'

const FONT_FILES: Record<FontId, string> = {
  caveat: 'Caveat-VariableFont_wght.ttf',
  kalam: 'Kalam-Regular.ttf',
  'special-elite': 'SpecialElite-Regular.ttf',
}

const base = (): string => import.meta.env.BASE_URL ?? './'

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`)
  return r.arrayBuffer()
}

export async function loadFonts(): Promise<Record<FontId, ArrayBuffer>> {
  const entries = await Promise.all(Object.entries(FONT_FILES).map(async ([id, f]) => [id, await fetchBytes(`${base()}fonts/${f}`)] as const))
  return Object.fromEntries(entries) as Record<FontId, ArrayBuffer>
}

export interface ExportDepsOptions {
  book: Book
  items: MediaItem[]
  folder: TripFolder | null
  folderKey: string
  getSticker?: (folderKey: string, id: string) => Promise<Blob | null>
  fonts?: Record<FontId, ArrayBuffer>
}

const blobBytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())

export async function createExportDeps(o: ExportDepsOptions): Promise<ExportDeps> {
  const fonts = o.fonts ?? await loadFonts()
  const byId = new Map(o.items.map((i) => [i.id, i]))
  let files: Promise<Map<string, TripFile>> | null = null
  const fileAt = async (relPath: string): Promise<TripFile | null> => {
    files ??= (async () => {
      const m = new Map<string, TripFile>()
      if (o.folder) for await (const f of o.folder.list()) m.set(f.relPath, f)
      return m
    })()
    return (await files).get(relPath) ?? null
  }

  return {
    fonts,
    // One photo at a time: the full-resolution bitmap is closed before the next one is decoded.
    async loadImage(photoId: string, crop: Box, target: { w: number; h: number }, quality: number) {
      const item = byId.get(photoId)
      const relPath = item?.relPath ?? o.book.photos.find((p) => p.id === photoId)?.relPath
      if (!item || !relPath) return null
      const tf = await fileAt(relPath)
      if (!tf) return null
      let bitmap: ImageBitmap | null = null
      try {
        const dec = await decodeOriented(await tf.file(), item.kind)
        bitmap = dec.bitmap
        const { src, out } = planImage(crop, { w: bitmap.width, h: bitmap.height }, target)
        const canvas = new OffscreenCanvas(out.w, out.h)
        const ctx = canvas.getContext('2d')!
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(bitmap, src.x, src.y, src.w, src.h, 0, 0, out.w, out.h)
        bitmap.close()
        bitmap = null
        return blobBytes(await canvas.convertToBlob({ type: 'image/jpeg', quality }))
      } catch {
        return null // missing or undecodable (e.g. a DNG without a preview): drawn as "Photo missing"
      } finally {
        bitmap?.close()
      }
    },
    async loadSticker(id: string): Promise<StickerSource | null> {
      const tw = /^tw:([0-9a-f]+(?:-[0-9a-f]+)*)$/.exec(id)
      if (tw) {
        const r = await fetch(`${base()}stickers/${tw[1]}.svg`)
        return r.ok ? { kind: 'svg', text: await r.text() } : null
      }
      if (!id.startsWith('user:')) return null
      const userId = id.slice(5)
      const rel = o.book.userStickers.find((u) => u.id === userId)?.relPath
      // The trip folder's copy first; read-only folders keep uploads only in IndexedDB.
      let blob: Blob | null = null
      if (rel) { const f = await fileAt(rel).catch(() => null); blob = f ? await f.file().catch(() => null) : null }
      blob ??= await (o.getSticker ?? getUserSticker)(o.folderKey, userId).catch(() => null)
      if (!blob) return null
      const isSvg = blob.type === 'image/svg+xml' || (!blob.type && !!rel?.toLowerCase().endsWith('.svg'))
      return isSvg ? { kind: 'svg', text: await blob.text() } : { kind: 'png', bytes: await blobBytes(blob) }
    },
    rasterizeSvg,
    // Test hook: with `window.__tbTrace = []` set beforehand (the e2e does), every text and sticker
    // drawn into a PDF is recorded there. Nothing is recorded or sent otherwise.
    trace: (e) => { (globalThis as { __tbTrace?: unknown[] }).__tbTrace?.push(e) },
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
