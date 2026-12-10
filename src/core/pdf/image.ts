// Which pixels of a photo to put in the PDF, and at what size.
import type { Box } from '../model'
import { visibleRect } from '../style'

const z = (v: number) => v + 0 // normalise -0

/**
 * Source rectangle (image pixels) that the window shows, cover-fit by `crop` exactly as on screen,
 * and the output size: the target pixels for the export dpi, but never more than the source has.
 */
export function planImage(crop: Box, nat: { w: number; h: number }, target: { w: number; h: number }): { src: Box; out: { w: number; h: number } } {
  const r = visibleRect(crop, nat, target)
  const src = { x: z(r.x), y: z(r.y), w: r.w, h: r.h }
  const s = Math.min(1, src.w / target.w, src.h / target.h)
  return { src, out: { w: Math.max(1, Math.round(target.w * s)), h: Math.max(1, Math.round(target.h * s)) } }
}
