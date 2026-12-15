import type { CSSProperties } from 'react'
import type { Box } from '../../core/model'

/** Absolute placement of an element box (mm) at `scale` px/mm, rotated about its centre. */
export const boxStyle = (box: Box, rotation: number, scale: number): CSSProperties => ({
  position: 'absolute',
  left: box.x * scale,
  top: box.y * scale,
  width: box.w * scale,
  height: box.h * scale,
  transform: rotation ? `rotate(${rotation}deg)` : undefined,
  transformOrigin: '50% 50%',
  boxSizing: 'border-box',
})

export const fill: CSSProperties = { position: 'absolute', inset: 0 }

/**
 * A CSS `polygon(...)` (px, in the element box's own unrotated, top-left frame) covering the part of the box that lies
 * on the page: the trim rectangle taken through the inverse of the element's rotation about its centre. Corners run
 * clockwise from the trim's top-left. `undefined` when the box's rotated bounds are inside the trim (nothing to cut).
 */
export function trimClipPath(box: Box, rotation: number, trim: { w: number; h: number }, scale: number): string | undefined {
  const a = (rotation * Math.PI) / 180
  const c = Math.cos(a), s = Math.sin(a)
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2
  // The box's corners on the page (rotation clockwise, y down); inside when all lie within the trim.
  const inside = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([sx, sy]) => {
    const lx = (sx * box.w) / 2, ly = (sy * box.h) / 2
    const x = cx + lx * c - ly * s, y = cy + lx * s + ly * c
    return x >= 0 && x <= trim.w && y >= 0 && y <= trim.h
  })
  if (inside) return undefined
  const pts = [[0, 0], [trim.w, 0], [trim.w, trim.h], [0, trim.h]].map(([x, y]) => {
    const dx = x - cx, dy = y - cy
    // Back into the element's own axes: rotate by -rotation.
    const lx = dx * c + dy * s, ly = -dx * s + dy * c
    return `${((box.w / 2 + lx) * scale).toFixed(3).replace(/\.?0+$/, '')}px ${((box.h / 2 + ly) * scale).toFixed(3).replace(/\.?0+$/, '')}px`
  })
  return `polygon(${pts.join(', ')})`
}
