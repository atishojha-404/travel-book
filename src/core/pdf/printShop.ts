// Print-shop cover maths: spine width, spine fill and ink, and the one-line spine title.
import { contrast } from '../coverColour'
import { graphemes, wideEm } from '../graphemes'
import type { Book, Page, PrintShop } from '../model'
import { paperSpec } from '../paper'
import { LINE_HEIGHT, PT_TO_MM } from '../style'

export const DEFAULT_MAX_PAGES = 200
const HARDCOVER_WRAP_MM = 20

export function printShopOf(book: Book): { binding: PrintShop['binding']; spineMm?: number; wrapMm: number; maxPages: number } {
  const ps = book.printShop
  const binding = ps?.binding ?? 'softcover'
  return {
    binding, spineMm: ps?.spineMm,
    wrapMm: ps?.wrapMm ?? (binding === 'hardcover' ? HARDCOVER_WRAP_MM : book.bleed),
    maxPages: ps?.maxPages ?? DEFAULT_MAX_PAGES,
  }
}

// Upper page count of each hardcover band -> spine mm.
const HARDCOVER_BANDS: [number, number][] = [
  [84, 6], [140, 13], [168, 16], [194, 17], [222, 19], [250, 21], [278, 22], [306, 24], [334, 25],
]
const round1 = (n: number): number => Math.round(n * 10) / 10

export function spineWidthMm(insidePages: number, ps: PrintShop | undefined): { mm: number; estimate: boolean; typed: boolean } {
  if (ps?.spineMm !== undefined) return { mm: ps.spineMm, estimate: false, typed: true }
  if (ps?.binding === 'hardcover') {
    const band = HARDCOVER_BANDS.find(([max]) => insidePages <= max)
    if (band) return { mm: band[1], estimate: false, typed: false }
    return { mm: round1(25 + ((insidePages - 334) * 29) / 466), estimate: true, typed: false }
  }
  return { mm: round1(insidePages / 17.48 + 1.524), estimate: false, typed: false }
}

const DARK_SPINE = '#2b2b2b'
const INK_DARK = '#1f1f1f'
const INK_LIGHT = '#f6efe0'

export function spineColor(back: Page, cover: Page, book: Book): string {
  // The front's colour beside a photo chosen as the back's design; a photo put on the back by hand keeps today's.
  if (back.bgPhotoId) return book.backCover?.design === 'photo' && !cover.bgPhotoId ? paperSpec(cover, book).base : cover.paperColor ?? DARK_SPINE
  return paperSpec(back, book).base
}

export function spineInk(fill: string): '#1f1f1f' | '#f6efe0' {
  return contrast(fill, INK_DARK) >= contrast(fill, INK_LIGHT) ? INK_DARK : INK_LIGHT
}

export type SpineText = { text: string | null; sizePt: number; reason: 'ok' | 'cut' | 'thin-book' | 'narrow' }

// 0.7 em a character errs wide for every title font, so the screen's notes lean towards "cut"; the PDF still
// measures the real line and shortens it further if needed.
const MIN_PT = 6, MAX_PT = 14, CHAR_EM = 0.7, LINE_EXTRA = 0.15

/** What follows the title on a volume's spine: " · 2" (nothing without volumes). */
export const spineSuffix = (volume: number | null): string => (volume === null ? '' : ` · ${volume}`)

/** The title as the spine shows it: on one line, and "Travel Book" when the book has none. */
export const spineTitle = (title: string): string => title.replace(/\s+/g, ' ').trim() || 'Travel Book'

export function spineText(bookTitle: string, volume: number | null, spineMm: number, trimH: number, insidePages: number): SpineText {
  if (insidePages <= 80) return { text: null, sizePt: 0, reason: 'thin-book' }
  if (spineMm < 6) return { text: null, sizePt: 0, reason: 'narrow' }
  const title = spineTitle(bookTitle)
  const suffix = spineSuffix(volume)
  // By visible characters where the device draws wide letters of its own; by code points as ever where it draws none.
  const chars = graphemes(title), parts = chars.some((g) => wideEm(g) !== null) ? chars : [...title]
  const ems = (cs: string[]): number => cs.reduce((n, g) => n + (wideEm(g) ?? [...g].length * CHAR_EM), 0)
  const full = ems([...parts, ...suffix])
  const lengthMm = trimH - 20, thickMm = spineMm - 4
  const em = (pt: number): number => pt * PT_TO_MM
  const fits = (pt: number): boolean => em(pt) * (LINE_HEIGHT + LINE_EXTRA) <= thickMm
  for (let pt = MAX_PT; pt >= MIN_PT; pt -= 0.5) {
    if (fits(pt) && full * em(pt) <= lengthMm + 1e-9) return { text: title + suffix, sizePt: pt, reason: 'ok' }
  }
  if (!fits(MIN_PT)) return { text: null, sizePt: 0, reason: 'narrow' }
  const room = lengthMm / em(MIN_PT) - ems([...suffix, '…']) + 1e-9
  let n = 0
  for (let used = 0; n < parts.length && (used += ems([parts[n]])) <= room;) n++
  const kept = parts.slice(0, n).join('').trimEnd()
  return { text: `${kept}…${suffix}`, sizePt: MIN_PT, reason: 'cut' }
}
