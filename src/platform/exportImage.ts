// One photo for the PDF: full-resolution decode → the window's part of it → JPEG at the export size.
// Runs inside export.worker.ts (and works on the main thread too).
import type { MediaItem } from '../core/media'
import { FILTERS, applyMatrix } from '../core/filters'
import type { Box, FilterId } from '../core/model'
import { planImage } from '../core/pdf/image'
import { decodeOriented } from './decode'

export interface ExportImageJob {
  jobId: number
  file: Blob
  kind: MediaItem['kind']
  crop: Box
  target: { w: number; h: number }
  quality: number
  /** Colour filter to apply to the pixels; absent for an unfiltered photo. */
  filter?: FilterId
}
export type ExportImageResult = { jobId: number; bytes: Uint8Array; error?: undefined } | { jobId: number; error: string; bytes?: undefined }

export async function encodeWindow(file: Blob, kind: MediaItem['kind'], crop: Box, target: { w: number; h: number }, quality: number, filter?: FilterId): Promise<Uint8Array> {
  const { bitmap } = await decodeOriented(file, kind)
  try {
    const { src, out } = planImage(crop, { w: bitmap.width, h: bitmap.height }, target)
    const canvas = new OffscreenCanvas(out.w, out.h)
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, src.x, src.y, src.w, src.h, 0, 0, out.w, out.h)
    bitmap.close()
    if (filter) {
      // The same matrix the screen's feColorMatrix applies (sRGB values), on the window's pixels before the JPEG.
      const img = ctx.getImageData(0, 0, out.w, out.h)
      applyMatrix(img.data, FILTERS[filter])
      ctx.putImageData(img, 0, 0)
    }
    return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer())
  } finally {
    bitmap.close() // a second close is harmless
  }
}
