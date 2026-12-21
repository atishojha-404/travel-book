import type { Book, Page } from '../model'
import { cleanQrLink } from '../qrCode'
import { rotatedBounds } from '../layout/diary'

/** One picture's worth of pages: the cover or a lone page, or a left and right page together. */
export interface Spread {
  pages: number[] // page indices, 1 or 2
  label: string // "Cover", "Pages 2–3", …
  fileLabel: string // "Cover", "Pages 2-3"
}

export interface QrLink { url: string; left: number; top: number; width: number; height: number }

/** Page 1 (index 0) alone; each odd index pairs with the next even index; a lone last odd index stands alone. */
export function groupSpreads(pages: Page[]): Spread[] {
  const out: Spread[] = []
  const make = (idx: number[]): Spread => {
    const first = idx[0], last = idx[idx.length - 1]
    if (idx.length === 1 && pages[first].kind === 'cover' && first === 0) return { pages: idx, label: 'Cover', fileLabel: 'Cover' }
    if (idx.length === 1 && pages[first].kind === 'back' && first === pages.length - 1) return { pages: idx, label: 'Back cover', fileLabel: 'Back cover' }
    if (idx.length === 1) return { pages: idx, label: `Page ${first + 1}`, fileLabel: `Page ${first + 1}` }
    return { pages: idx, label: `Pages ${first + 1}–${last + 1}`, fileLabel: `Pages ${first + 1}-${last + 1}` }
  }
  for (let i = 0; i < pages.length;) {
    if (i === 0 || i + 1 >= pages.length) { out.push(make([i])); i += 1 } else { out.push(make([i, i + 1])); i += 2 }
  }
  return out
}

/** `01 Cover.jpg`, `02 Pages 2-3.jpg`, … (three digits when there are 100 files or more). */
export function spreadFileNames(spreads: Spread[]): string[] {
  const width = Math.max(2, String(spreads.length).length)
  return spreads.map((s, i) => `${String(i + 1).padStart(width, '0')} ${s.fileLabel}.jpg`)
}

const pct = (v: number) => Math.round(v * 1e6) / 1e6

/** Each valid QR code on the spread: the axis-aligned bounds of its rotated box, clamped to its page, as percentages of the spread picture. */
export function qrLinks(book: Book, pages: Page[], spread: Spread): QrLink[] {
  const spreadW = book.trim.w * spread.pages.length, spreadH = book.trim.h
  const out: QrLink[] = []
  spread.pages.forEach((index, slot) => {
    const offset = slot * book.trim.w
    for (const el of pages[index]?.elements ?? []) {
      if (el.type !== 'qr') continue
      const url = cleanQrLink(el.url)
      if (!url) continue
      const b = rotatedBounds(el.box, el.rotation)
      const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y)
      const x1 = Math.min(book.trim.w, b.x + b.w), y1 = Math.min(book.trim.h, b.y + b.h)
      if (x1 <= x0 || y1 <= y0) continue
      out.push({
        url, left: pct(((offset + x0) / spreadW) * 100), top: pct((y0 / spreadH) * 100),
        width: pct(((x1 - x0) / spreadW) * 100), height: pct(((y1 - y0) / spreadH) * 100),
      })
    }
  })
  return out
}
