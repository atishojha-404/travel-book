// Decodes any supported photo to an upright ImageBitmap. Works on the main thread and in workers.
import type { MediaItem } from '../core/media'
import { findDngPreview } from './dng'

export class UnsupportedImage extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsupportedImage'
  }
}

export interface Decoded {
  bitmap: ImageBitmap // upright, at most maxEdgePx on its long edge
  width: number // full-resolution upright size
  height: number
}

/** Draws `src` upright according to a TIFF/EXIF orientation value (1..8). */
function orient(src: ImageBitmap, o: number): ImageBitmap {
  if (o < 2 || o > 8) return src
  const w = src.width
  const h = src.height
  const swap = o >= 5
  const c = new OffscreenCanvas(swap ? h : w, swap ? w : h)
  const ctx = c.getContext('2d')!
  const t: Record<number, [number, number, number, number, number, number]> = {
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, h, 0],
    7: [0, -1, -1, 0, h, w],
    8: [0, -1, 1, 0, 0, w],
  }
  try {
    ctx.setTransform(...t[o])
    ctx.drawImage(src, 0, 0)
  } finally {
    src.close()
  }
  return c.transferToImageBitmap()
}

function fit(w: number, h: number, maxEdge?: number): [number, number] | null {
  if (!maxEdge || Math.max(w, h) <= maxEdge) return null
  const s = maxEdge / Math.max(w, h)
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))]
}

async function shrink(full: ImageBitmap, maxEdge?: number): Promise<ImageBitmap> {
  const size = fit(full.width, full.height, maxEdge)
  if (!size) return full
  try {
    return await createImageBitmap(full, { resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'high' })
  } finally {
    full.close()
  }
}

export async function decodeOriented(file: Blob, kind: MediaItem['kind'], maxEdgePx?: number): Promise<Decoded> {
  if (kind === 'jpg' || kind === 'png') {
    const full = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const { width, height } = full
    return { bitmap: await shrink(full, maxEdgePx), width, height }
  }
  if (kind === 'heic') {
    const { decodeHeic } = await import('./heic') // lazy: pulls in the libheif WASM only when needed
    const img = await decodeHeic(await file.arrayBuffer()) // libheif applies irot/imir itself
    const size = fit(img.width, img.height, maxEdgePx)
    const bitmap = await createImageBitmap(img, size ? { resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'high' } : {})
    return { bitmap, width: img.width, height: img.height }
  }
  if (kind === 'dng') {
    const p = findDngPreview(await file.arrayBuffer())
    if (!p) throw new UnsupportedImage('DNG has no embedded JPEG preview')
    // The preview has no EXIF of its own; the DNG's IFD0 orientation applies.
    const raw = await createImageBitmap(file.slice(p.offset, p.offset + p.length, 'image/jpeg'), { imageOrientation: 'none' })
    const full = orient(raw, p.orientation)
    const { width, height } = full
    return { bitmap: await shrink(full, maxEdgePx), width, height }
  }
  throw new UnsupportedImage(`unsupported kind ${String(kind)}`)
}

export async function decodeImage(file: File, kind: MediaItem['kind'], maxEdgePx?: number): Promise<ImageBitmap> {
  return (await decodeOriented(file, kind, maxEdgePx)).bitmap
}
