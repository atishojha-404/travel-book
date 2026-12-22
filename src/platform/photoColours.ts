// The colours of a photo, read from its thumbnail (a data URL the app made) on this computer. The browser decodes the
// picture off the page's thread; counting its colours takes a few milliseconds, as it is made small first.
import { photoColours } from '../core/photoColours'

/** Longest side (px) the thumbnail is counted at. */
const READ_EDGE = 96

/** Up to five colours of the picture at `url`; rejects when it can't be read. */
export async function readPhotoColours(url: string): Promise<string[]> {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob())
  const canvas = document.createElement('canvas')
  try {
    const scale = Math.min(1, READ_EDGE / Math.max(bitmap.width, bitmap.height))
    const w = canvas.width = Math.max(1, Math.round(bitmap.width * scale)), h = canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('No canvas to read the photo with')
    ctx.drawImage(bitmap, 0, 0, w, h)
    return photoColours(ctx.getImageData(0, 0, w, h).data, w, h)
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}
