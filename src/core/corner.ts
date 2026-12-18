// Resizing about a fixed corner: shared by the editor's resize handles and by rules that change a box's size.
import type { Box } from './model'

export type Corner = 'nw' | 'ne' | 'sw' | 'se'
export const CORNER_SIGN: Record<Corner, [number, number]> = { nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] }
const rad = (d: number) => (d * Math.PI) / 180

/** `box` made `w` x `h` with the corner opposite `corner` staying where it is on the page. */
export function pinCorner(box: Box, rotation: number, corner: Corner, w: number, h: number): Box {
  const [sx, sy] = CORNER_SIGN[corner]
  const c = Math.cos(rad(rotation)), s = Math.sin(rad(rotation))
  const dcx = (sx * (w - box.w)) / 2, dcy = (sy * (h - box.h)) / 2
  const cx = box.x + box.w / 2 + dcx * c - dcy * s
  const cy = box.y + box.h / 2 + dcx * s + dcy * c
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}
