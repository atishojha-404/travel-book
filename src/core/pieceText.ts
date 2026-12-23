// Fits a piece's text slot: one function for screen and PDF, so both draw the same lines. It imports
// HarfBuzz, so only load it lazily (never from pieces.ts or anything the editor loads eagerly).
import type { FontId } from './model'
import type { Part } from './pieces'
import { layoutText, shapeToPath, type DevicePart, type TextFonts, type TextLayout } from './pdf/text'
import { mmToPt } from './units'

export type PieceFonts = Partial<Record<FontId, ArrayBuffer>>
type Slot = Extract<Part, { shape: 'slot' }>

/**
 * Glyph outlines are SVG path strings in pt, y down, with the origin at the left end of the line's
 * baseline (as `layoutText` returns them). To draw line i, translate by
 * `(slot.box.x * ptPerMm + line.x, (slot.box.y + top) * ptPerMm + baselinePt + i * lineHeightPt)`.
 * `x` and `width` are pt (x measured from the slot's left edge, already aligned); `top` is mm from the
 * slot's top edge to the first line box (lines are vertically centred in the box).
 */
export interface FittedText {
  /** `pics`: letters the device draws, from the line's own left end (pt), on its baseline. */
  lines: { d: string; x: number; width: number; pics?: DevicePart[] }[]
  sizePt: number
  lineHeightPt: number
  baselinePt: number
  top: number
}

const graphemes = (s: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
    : Array.from(s)

/** Sizes tried, in percent of the slot's size. */
const STEPS = [100, 95, 90, 85, 80, 75, 70]

/** Returns null when the slot's font isn't loaded. Pure and synchronous. `device`: the widths of the letters the fonts lack. */
export function fitSlot(slot: Slot, fonts: PieceFonts, device?: TextFonts['device']): FittedText | null {
  const primary = fonts[slot.font]
  if (!primary) return null
  const fallback = fonts.kalam
  if (slot.text === '') return { lines: [], sizePt: mmToPt(slot.sizeMm), lineHeightPt: 0, baselinePt: 0, top: 0 }
  const widthPt = mmToPt(slot.box.w)
  const heightPt = mmToPt(slot.box.h)
  const layout = (pct: number): TextLayout =>
    layoutText(slot.text, { primary, fallback, device }, (mmToPt(slot.sizeMm) * pct) / 100, widthPt, slot.align)
  const result = (l: TextLayout, sizePt: number, lines: FittedText['lines']): FittedText => ({
    lines, sizePt, lineHeightPt: l.lineHeight, baselinePt: l.baseline,
    top: lines.length ? (slot.box.h - (lines.length * l.lineHeight) / mmToPt(1)) / 2 : 0,
  })
  const plain = (l: TextLayout) => l.lines.map(({ d, x, width, pics }) => ({ d, x, width, ...(pics ? { pics } : {}) }))

  let l: TextLayout | undefined
  let pct = 100
  for (pct of STEPS) {
    l = layout(pct)
    if (l.lines.length <= slot.maxLines && l.lines.length * l.lineHeight <= heightPt + 1e-6) {
      return result(l, (mmToPt(slot.sizeMm) * pct) / 100, plain(l))
    }
  }
  // Nothing fits at 70%: keep what the box allows and cut the last kept line with an ellipsis.
  l = l!
  const sizePt = (mmToPt(slot.sizeMm) * pct) / 100
  const n = Math.max(1, Math.min(slot.maxLines, Math.floor((heightPt + 1e-6) / l.lineHeight)))
  const kept = l.lines.slice(0, n)
  // Nothing was dropped (a box shorter than one line, holding text that fits): no ellipsis.
  if (l.lines.length <= n) return result(l, sizePt, plain(l))
  const last = kept[kept.length - 1]
  let g = graphemes(last.text)
  let shaped = shapeToPath('…', primary, sizePt, fallback)
  while (g.length) {
    const text = g.join('').replace(/\s+$/, '') + '…'
    shaped = shapeToPath(text, primary, sizePt, fallback, device)
    if (shaped.width <= widthPt + 1e-6) break
    g = graphemes(g.join('').replace(/\s+$/, '')).slice(0, -1)
    shaped = shapeToPath('…', primary, sizePt, fallback)
  }
  const x = slot.align === 'left' ? 0 : slot.align === 'right' ? widthPt - shaped.width : (widthPt - shaped.width) / 2
  return result(l, sizePt, [...plain({ ...l, lines: kept.slice(0, -1) }), { d: shaped.d, x, width: shaped.width, ...(shaped.pics ? { pics: shaped.pics } : {}) }])
}
