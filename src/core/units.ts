import type { Book, Box, Mm } from './model'

export const PAGE_PRESETS: Record<string, { w: Mm; h: Mm; label: string }> = {
  A4: { w: 210, h: 297, label: 'A4 portrait' },
  'A4-landscape': { w: 297, h: 210, label: 'A4 landscape' },
  A5: { w: 148, h: 210, label: 'A5 portrait' },
  'A5-landscape': { w: 210, h: 148, label: 'A5 landscape' },
  '8in': { w: 203.2, h: 203.2, label: '8 in square' },
  '10in': { w: 254, h: 254, label: '10 in square' },
  '12in': { w: 304.8, h: 304.8, label: '12 in square' },
}

const MM_PER_INCH = 25.4

export const mmToPt = (mm: Mm): number => (mm * 72) / MM_PER_INCH

export const pxForMm = (mm: Mm, dpi: number): number => (mm * dpi) / MM_PER_INCH

/** Trim box extended by the bleed on every side (page coordinates, origin at trim top-left). */
export function bleedBox(book: Book): Box {
  const { bleed, trim } = book
  return { x: -bleed, y: -bleed, w: trim.w + 2 * bleed, h: trim.h + 2 * bleed }
}

/**
 * Safe area inside the trim box. The gutter (binding edge) margin is larger:
 * a left-hand page binds on its right edge, a right-hand page on its left edge.
 */
export function safeBox(book: Book, side: 'left' | 'right'): Box {
  const { safe, gutterSafe, trim } = book
  const x = side === 'right' ? gutterSafe : safe
  return { x, y: safe, w: trim.w - safe - gutterSafe, h: trim.h - 2 * safe }
}
