// The print check's slow half: dark photos and missing photos or stickers. It reads the cached 512 px thumbnails
// through the asset source, so it always agrees with the editor's own "Photo missing" box.
import { BRIGHTEN_TABLE } from '../core/filters'
import type { Book } from '../core/model'
import { fileName, issue, pageLabel as labelOf, photoUses, type PrintIssue, type Where } from '../core/printCheck'
import type { AssetSource } from './assets'

const DARK_WARN = 0.22
const DARK_NOTE = 0.30
const SAMPLE_PX = 64

/** Mean Rec. 709 luma (0 to 1) of RGBA pixels, ignoring alpha. */
export const meanLuma = (rgba: Uint8ClampedArray): number => meanLumas(rgba).plain

/**
 * Mean Rec. 709 luma (0 to 1) of RGBA pixels, plain and with the "Brighten for print" curve applied to each pixel,
 * read in one pass.
 */
export function meanLumas(rgba: Uint8ClampedArray): { plain: number; bright: number } {
  const n = Math.floor(rgba.length / 4)
  if (n === 0) return { plain: 0, bright: 0 }
  const t = BRIGHTEN_TABLE
  let plain = 0, bright = 0
  for (let i = 0; i < n * 4; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
    plain += 0.2126 * r + 0.7152 * g + 0.0722 * b
    bright += 0.2126 * t[r] + 0.7152 * t[g] + 0.0722 * t[b]
  }
  return { plain: plain / n / 255, bright: bright / n / 255 }
}

/** The pixels of the image at `url`, or null if it cannot be decoded. */
export type DecodePixels = (url: string) => Promise<Uint8ClampedArray | null>

let canvas: HTMLCanvasElement | null = null

/** Draws the image into one reused canvas of at most 64 px on the long side. */
export const canvasDecode: DecodePixels = (url) => new Promise((resolve) => {
  const img = new Image()
  img.onload = () => {
    try {
      const scale = Math.min(1, SAMPLE_PX / Math.max(img.naturalWidth, img.naturalHeight, 1))
      const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale))
      canvas ??= document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return resolve(null)
      ctx.drawImage(img, 0, 0, w, h)
      resolve(ctx.getImageData(0, 0, w, h).data)
    } catch {
      resolve(null)
    }
  }
  img.onerror = () => resolve(null)
  img.src = url
})

type Lumas = { plain: number; bright: number }

/** Plain and brightened mean luma by photo id, kept for the session so a re-run does not decode an unchanged photo again. */
const lumaCache = new Map<string, Lumas | null>()

/** Forgets every cached luma (tests, and a book whose photo files were replaced). */
export const clearLumaCache = () => lumaCache.clear()

const abortError = () => new DOMException('The print check was cancelled', 'AbortError')

export async function asyncChecks(
  book: Book,
  assets: AssetSource,
  opts: { copies: boolean; decode?: DecodePixels; signal?: AbortSignal; onProgress?(done: number, total: number): void },
): Promise<PrintIssue[]> {
  const decode = opts.decode ?? canvasDecode
  const uses = photoUses(book, { copies: opts.copies })
  const userStickers: { pageId: string; elId: string; label: string; id: string }[] = []
  book.pages.forEach((page, index) => {
    for (const el of page.elements) {
      if (el.type === 'sticker' && el.stickerId.startsWith('user:')) userStickers.push({ pageId: page.id, elId: el.id, label: labelOf(book, index), id: el.stickerId.slice(5) })
    }
  })
  const photoIds = [...new Set(uses.map((u) => u.photoId))]
  const stickerIds = [...new Set(userStickers.map((s) => s.id))]
  const total = photoIds.length + stickerIds.length
  let done = 0
  const step = () => {
    if (opts.signal?.aborted) throw abortError()
    opts.onProgress?.(++done, total)
  }
  const live = () => { if (opts.signal?.aborted) throw abortError() }

  const luma = new Map<string, Lumas | 'missing' | null>() // null: could not be decoded, so no verdict
  for (const id of photoIds) {
    live()
    const url = await assets.photoUrl(id)
    live()
    if (url === null) luma.set(id, 'missing')
    else {
      if (!lumaCache.has(id)) {
        const px = await decode(url)
        lumaCache.set(id, px ? meanLumas(px) : null)
      }
      luma.set(id, lumaCache.get(id) ?? null)
    }
    step()
  }
  const stickerMissing = new Set<string>()
  for (const id of stickerIds) {
    live()
    const rel = book.userStickers.find((u) => u.id === id)?.relPath
    const url = rel ? await assets.userStickerUrl(id, rel) : null
    if (url === null) stickerMissing.add(id)
    step()
  }

  const found: { pageId: string | null; elId: string | null; issue: PrintIssue }[] = []
  for (const u of uses) {
    const at: Where = u.copyId ? { pageId: null, label: u.label, copyId: u.copyId } : { pageId: u.pageId, label: u.label }
    const m = luma.get(u.photoId)
    // A brightened photo prints with the curve, so it is judged by the brightened value.
    const v = m && m !== 'missing' ? (u.brighten ? m.bright : m.plain) : m
    const already = u.brighten ? ' (already brightened)' : ''
    let i: PrintIssue | null = null
    if (v === 'missing') i = issue(at, 'missing', 'warn', u.elId, `${fileName(book, u.photoId)} is missing and will print as a grey box`, u.stable)
    else if (typeof v === 'number' && v < DARK_WARN) i = issue(at, 'dark', 'warn', u.elId, `${fileName(book, u.photoId)} may print very dark${already}`, u.stable)
    else if (typeof v === 'number' && v < DARK_NOTE) i = issue(at, 'dark', 'note', u.elId, `${fileName(book, u.photoId)} may print darker than on screen${already}`, u.stable)
    if (i) found.push({ pageId: u.copyId ? null : u.pageId, elId: u.elId, issue: i })
  }
  for (const s of userStickers) {
    if (!stickerMissing.has(s.id)) continue
    found.push({ pageId: s.pageId, elId: s.elId, issue: issue({ pageId: s.pageId, label: s.label }, 'missing', 'warn', s.elId, 'A sticker image is missing and will be left out') })
  }

  // Page order, then element order (a background first); personal-copy covers, which have no page, come last.
  const pageRank = new Map(book.pages.map((p, i) => [p.id, i]))
  const elRank = (pageId: string | null, elId: string | null) => {
    if (elId === null) return -1
    return book.pages.find((p) => p.id === pageId)?.elements.findIndex((e) => e.id === elId) ?? -1
  }
  const rank = (f: (typeof found)[number]) => (f.pageId === null ? Infinity : pageRank.get(f.pageId) ?? Infinity)
  return found
    .map((f, n) => ({ f, n }))
    .sort((a, b) => rank(a.f) - rank(b.f) || (a.f.pageId === null ? 0 : elRank(a.f.pageId, a.f.elId) - elRank(b.f.pageId, b.f.elId)) || a.n - b.n)
    .map((x) => x.f.issue)
}
