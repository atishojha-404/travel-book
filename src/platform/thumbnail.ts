// One photo -> 512 px JPEG thumbnail + score features. Runs inside thumbs.worker.ts.
import type { MediaItem } from '../core/media'
import { computeFeatures, type Features } from '../core/score'
import { decodeOriented } from './decode'

export interface Thumb {
  id: string
  dataUrl: string // 512 px long-edge JPEG
  features: Features
  width: number // full-resolution upright size (EXIF can be 0 or wrong for HEIC/DNG)
  height: number
}

export const THUMB_EDGE = 512
export const FEATURE_EDGE = 256 // grey image size the score.ts thresholds were measured at
const THUMB_QUALITY = 0.85

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

export async function makeThumb(item: MediaItem, file: Blob): Promise<Thumb> {
  const { bitmap, width, height } = await decodeOriented(file, item.kind, THUMB_EDGE)
  try {
    const c = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff' // JPEG has no alpha: transparent PNG areas become white, not black
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(bitmap, 0, 0)
    const dataUrl = await blobToDataUrl(await c.convertToBlob({ type: 'image/jpeg', quality: THUMB_QUALITY }))

    const s = Math.min(1, FEATURE_EDGE / Math.max(bitmap.width, bitmap.height))
    const gw = Math.max(1, Math.round(bitmap.width * s))
    const gh = Math.max(1, Math.round(bitmap.height * s))
    const g = new OffscreenCanvas(gw, gh)
    const gctx = g.getContext('2d', { willReadFrequently: true })!
    gctx.imageSmoothingQuality = 'high'
    gctx.fillStyle = '#fff'
    gctx.fillRect(0, 0, gw, gh)
    gctx.drawImage(bitmap, 0, 0, gw, gh)
    const rgba = gctx.getImageData(0, 0, gw, gh).data
    const grey = new Uint8ClampedArray(gw * gh)
    // Rec. 709 luma, matching sharp's greyscale() used to calibrate score.ts.
    for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]
    const features = computeFeatures(grey, gw, gh, { ...item, width, height })
    return { id: item.id, dataUrl, features, width, height }
  } finally {
    bitmap.close()
  }
}
