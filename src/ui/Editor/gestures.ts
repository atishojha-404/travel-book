// What a finger's movements mean, in numbers. Lengths are CSS px.
import type { Box } from '../../core/model'

/** A finger that moves less than this has tapped. */
export const TAP_SLOP = 10
/** A drag that starts this near the side of the window is the browser's own way back. */
export const EDGE = 24
export const ZOOM_MAX = 4
/** Two fingers that leave less than this have only rested there: the page stays fitted. */
export const ZOOM_LEAST = 1.1
/** A tap's click comes within this (ms). */
export const CLICK_MS = 500
/** A handle as a finger feels it, and as it looks. */
export const HANDLE_HIT = 44
export const HANDLE_LOOK = 16

/** A window event: whatever is being dragged or drawn ends here, and is not recorded. */
export const CANCEL = 'tb-cancel-gesture'

/** The page a sideways movement turns to: 1 the next (the finger went left), -1 the one before; null for no swipe. */
export function swipeOf(dx: number, dy: number, ms: number): 1 | -1 | null {
  const along = Math.abs(dx)
  if (along <= 1.5 * Math.abs(dy)) return null
  if (along < 60 && !(along >= 30 && along / Math.max(1, ms) >= 0.5)) return null
  return dx < 0 ? 1 : -1
}

const NEAR_DEG = 3
/** An angle (-180..180) near a quarter turn becomes it: a finger cannot be held that still. */
export function settle(angle: number): number {
  const quarter = Math.round(angle / 90) * 90
  if (Math.abs(angle - quarter) > NEAR_DEG) return angle
  return quarter === -180 ? 180 : quarter || 0
}

/** How far outward a corner's handle goes along a side of this length, so that 44 px of its middle stay free if they can. */
export const handleOut = (sidePx: number): number => Math.min(HANDLE_HIT / 2, Math.max(0, (2 * HANDLE_HIT - sidePx) / 2))

/** Which end of a thing the rotate handle is at: the top, unless `away` px beyond it is off the page and beyond the bottom is not. */
export function rotateSide(box: Box, rotation: number, scale: number, trim: { w: number; h: number }, away: number): 'top' | 'bottom' {
  const a = (rotation * Math.PI) / 180, reach = (box.h * scale) / 2 + away
  const cx = (box.x + box.w / 2) * scale, cy = (box.y + box.h / 2) * scale
  const onPage = (dir: 1 | -1) => {
    const x = cx - dir * reach * Math.sin(a), y = cy + dir * reach * Math.cos(a)
    return x >= 0 && y >= 0 && x <= trim.w * scale && y <= trim.h * scale
  }
  return !onPage(-1) && onPage(1) ? 'bottom' : 'top'
}

export const clampZoom = (z: number): number => Math.min(ZOOM_MAX, Math.max(1, z))
