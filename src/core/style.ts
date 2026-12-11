// Diary theme drawing values shared by the on-screen renderers (src/ui/render) and the PDF export
// (src/core/pdf), so a printed page matches what the editor shows. All lengths in mm.
import type { Box } from './model'

// ---- Ink and paper -------------------------------------------------------------------------------
export const INK_BLUE = '#2b3a67'
export const STAMP_RED = '#b5452f'
export const PAPER = '#f3ead8'
export const KRAFT = '#6b4a2b'
export const PLAIN_PAPER = '#fffdf8'
/** Generated diary text (titles, day headings, crew names): a soft black. */
export const DIARY_INK = '#3b3a36'
/** Cover title and dates on the kraft cover. */
export const CREAM = '#fdf6e3'
/** The CREW stamp on the crew page (a little darker than STAMP_RED). */
export const CREW_STAMP_RED = '#a23b2a'
/** Washi tape on polaroids and from the toolbar. */
export const TAPE_YELLOW = '#f4d03f'

/** Ruled lines of the lined background: one line per pitch, its bottom edge on each multiple of the pitch. */
export const LINE_PITCH_MM = 8
export const LINE_WIDTH_MM = 0.25
export const LINE_RGB = [70, 100, 150] as const
export const LINE_ALPHA = 0.16

/** CSS line-height of text and stamp lines, as a multiple of the font size. */
export const LINE_HEIGHT = 1.15
export const PT_TO_MM = 25.4 / 72

// ---- Photos --------------------------------------------------------------------------------------
/** Polaroid geometry: picture inset from the white card, caption strip at the bottom. */
export const POLAROID_INSET = { side: 3, top: 3, bottom: 12 } as const
export const POLAROID_CARD = '#fffefa'
/** Caption font size (Caveat, INK_BLUE), centred in the bottom strip. */
export const POLAROID_CAPTION_MM = Math.min(7, POLAROID_INSET.bottom * 0.55)
/** White ring around a round crew face. */
export const CREW_FACE_RING_MM = 1
export const PHOTO_MISSING_BG = '#d9d4cc'
export const PHOTO_MISSING_INK = '#6d675e'

/** Image window (any unit) placed so the `crop` region (fractions of the image) cover-fills it. */
export function coverFit(crop: Box, nat: { w: number; h: number }, win: { w: number; h: number }) {
  const cw = Math.max(1e-6, crop.w) * nat.w, ch = Math.max(1e-6, crop.h) * nat.h
  const s = Math.max(win.w / cw, win.h / ch)
  const iw = nat.w * s, ih = nat.h * s
  const left = win.w / 2 - (crop.x + crop.w / 2) * iw
  const top = win.h / 2 - (crop.y + crop.h / 2) * ih
  // Never leave a gap: keep the image covering the window.
  return { width: iw, height: ih, left: Math.min(0, Math.max(win.w - iw, left)), top: Math.min(0, Math.max(win.h - ih, top)) }
}

/** The part of the image (in image pixels) that coverFit shows in a window of the given size. */
export function visibleRect(crop: Box, nat: { w: number; h: number }, win: { w: number; h: number }): Box {
  const f = coverFit(crop, nat, win)
  const s = f.width / nat.w
  return { x: -f.left / s, y: -f.top / s, w: win.w / s, h: win.h / s }
}

const FULL: Box = { x: 0, y: 0, w: 1, h: 1 }

/** Size (mm) of the picture window of a photo element: a polaroid's card border and caption strip excluded. */
export function pictureWindow(el: { box: Box; frame: 'none' | 'polaroid' }): { w: number; h: number } {
  if (el.frame !== 'polaroid') return { w: el.box.w, h: el.box.h }
  return { w: Math.max(1, el.box.w - 2 * POLAROID_INSET.side), h: Math.max(1, el.box.h - POLAROID_INSET.top - POLAROID_INSET.bottom) }
}

/** A crop as the editor's crop tool sees it: centre (fractions of the image) and zoom (1 = cover-fit of the whole image). */
export interface CropView { cx: number; cy: number; zoom: number }

export function cropView(crop: Box, nat: { w: number; h: number }, win: { w: number; h: number }): CropView {
  const full = visibleRect(FULL, nat, win), v = visibleRect(crop, nat, win)
  return { cx: (v.x + v.w / 2) / nat.w, cy: (v.y + v.h / 2) / nat.h, zoom: full.w / v.w }
}

/** The crop (fractions) showing `view` in a window: the window's aspect, kept inside the image, zoom at least 1. */
export function cropFromView(view: CropView, nat: { w: number; h: number }, win: { w: number; h: number }): Box {
  const full = visibleRect(FULL, nat, win)
  const z = Math.max(1, view.zoom)
  const w = Math.min(1, full.w / z / nat.w), h = Math.min(1, full.h / z / nat.h)
  const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, v))
  return { x: clamp(view.cx - w / 2, 1 - w), y: clamp(view.cy - h / 2, 1 - h), w, h }
}

// ---- Tape and stamps -----------------------------------------------------------------------------
export const TAPE_OPACITY = 0.6
/** Torn, zig-zag ends on the short sides: polygon points as fractions of the box (x, y). */
export const TAPE_TORN: readonly (readonly [number, number])[] = [
  [0, 0], [1, 0], [0.98, 0.18], [1, 0.36], [0.98, 0.54], [1, 0.72], [0.98, 0.88], [1, 1],
  [0, 1], [0.02, 0.84], [0, 0.66], [0.02, 0.48], [0, 0.30], [0.02, 0.14],
]
export const TAPE_CLIP_PATH = `polygon(${TAPE_TORN.map(([x, y]) => `${+(x * 100).toFixed(2)}% ${+(y * 100).toFixed(2)}%`).join(', ')})`

export const STAMP = { border: 0.6, radius: 1.5, opacity: 0.88, pad: 2 } as const

/** Stamp font size (mm) so every line fits: Special Elite is roughly 0.6 em per glyph. */
export function stampFontMm(el: { box: Box; lines: string[] }): number {
  const n = Math.max(1, el.lines.length)
  const longest = Math.max(1, ...el.lines.map((l) => l.length))
  return Math.max(1, Math.min((el.box.h - STAMP.pad) / (n * LINE_HEIGHT), (el.box.w - STAMP.pad) / (longest * 0.62)))
}

/** Colour of `rgb` drawn at `alpha` over `under` (both '#rrggbb'), as an opaque '#rrggbb'. */
export function blend(rgb: readonly [number, number, number], alpha: number, under: string): string {
  const u = [1, 3, 5].map((i) => parseInt(under.slice(i, i + 2), 16))
  return '#' + rgb.map((c, i) => Math.round(alpha * c + (1 - alpha) * u[i]).toString(16).padStart(2, '0')).join('')
}

// ---- Paper tints and cloth colours ---------------------------------------------------------------
/** Tints for lined, dotted, grid and plain paper (name → '#rrggbb'). */
export const PAPER_TINTS: Record<string, string> = {
  cream: '#f3ead8', white: '#fffdf8', blue: '#e6edf5', green: '#e8f0e3', blush: '#f6e6e1', grey: '#ececea',
}
/** Cloth colours (name → '#rrggbb'). */
export const CLOTH_COLOURS: Record<string, string> = {
  navy: '#2c3e5c', forest: '#2f4f3a', burgundy: '#6e2a35', mustard: '#8a6d29', charcoal: '#3a3a3c', taupe: '#7a6f59',
}
