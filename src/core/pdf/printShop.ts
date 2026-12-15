// Print-shop cover maths: spine width, spine fill and ink, and the one-line spine title.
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
  if (back.bgPhotoId) return cover.paperColor ?? DARK_SPINE
  return paperSpec(back, book).base
}

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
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
  const full = [...title + suffix]
  const lengthMm = trimH - 20, thickMm = spineMm - 4
  const em = (pt: number): number => pt * PT_TO_MM
  const fits = (pt: number): boolean => em(pt) * (LINE_HEIGHT + LINE_EXTRA) <= thickMm
  for (let pt = MAX_PT; pt >= MIN_PT; pt -= 0.5) {
    if (fits(pt) && full.length * CHAR_EM * em(pt) <= lengthMm) return { text: title + suffix, sizePt: pt, reason: 'ok' }
  }
  if (!fits(MIN_PT)) return { text: null, sizePt: 0, reason: 'narrow' }
  const room = Math.floor(lengthMm / (CHAR_EM * em(MIN_PT))) - [...suffix].length - 1
  const kept = [...title].slice(0, Math.max(0, room)).join('').trimEnd()
  return { text: `${kept}…${suffix}`, sizePt: MIN_PT, reason: 'cut' }
}
