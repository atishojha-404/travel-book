// A day's hero page: its best printable photo, whole, alone on a page. Chosen from the photo features (quality
// score) and kept only when it prints sharp at the size it would get.
import type { MediaItem } from '../media'
import { uid, type Book, type Box, type Page } from '../model'
import { FULL_CROP } from '../ops'
import { dpiOf, uprightPx } from '../printCheck'
import { isRejectedPhoto, qualityScore, type Features } from '../score'
import { generatedPage } from './diary'

/** A day needs this many picked photos to get a hero page. */
export const HERO_MIN_PHOTOS = 4
/** A hero must print at least this sharp (dpi) with the whole photo fitted in the safe box. */
export const HERO_MIN_DPI = 200

/**
 * The largest box with the photo's upright aspect ratio inside `safe`, centred. Never a crop. The fallback aspect for
 * an unknown size is never reached by heroes (pickHero excludes unsized photos); it serves applyLayout.
 */
export function containBox(item: MediaItem, safe: Box): Box {
  const { w: pw, h: ph } = uprightPx(item)
  const aspect = pw > 0 && ph > 0 ? pw / ph : safe.w / safe.h
  const w = Math.min(safe.w, safe.h * aspect)
  const h = w / aspect
  return { x: safe.x + (safe.w - w) / 2, y: safe.y + (safe.h - h) / 2, w, h }
}

/**
 * The best photo of a day for a full page: highest quality score, ties to the earliest. Photos without features,
 * rejected ones, `exclude` (the cover's photo) and those under 200 dpi (or of unknown size) are not candidates.
 */
export function pickHero(day: MediaItem[], features: Map<string, Features>, exclude: string | undefined, safe: { w: number; h: number }): MediaItem | null {
  let best: MediaItem | null = null
  let bestScore = -Infinity
  for (const item of day) {
    const f = features.get(item.id)
    if (!f || item.id === exclude || isRejectedPhoto(item, f)) continue
    const dpi = dpiOf(item, FULL_CROP, containBox(item, { x: 0, y: 0, ...safe }))
    if (dpi === null || dpi < HERO_MIN_DPI) continue
    const score = qualityScore(f)
    if (score > bestScore) { best = item; bestScore = score }
  }
  return best
}

/** The hero page of a day: the photo alone, no frame, tilt, caption or tape, fitted whole in `safe`. */
export function heroPage(book: Book, item: MediaItem, safe: Box, day: number): Page {
  return generatedPage(book, 'content', [{
    id: uid(), type: 'photo', box: containBox(item, safe), rotation: 0, photoId: item.id, crop: FULL_CROP, frame: 'none',
  }], day)
}
