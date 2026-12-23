// Diary theme drawing values shared by the on-screen renderers (src/ui/render) and the PDF export
// (src/core/pdf), so a printed page matches what the editor shows. All lengths in mm.
import type { Box, FrameId } from './model'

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
/** The paper label under a line an export adds to a cover where a photo or a picture is: its colours, its margin beside and above the words (em) and its corners (mm). */
export const LABEL = { paper: '#f8eed3', ink: DIARY_INK, padX: 0.5, padY: 0.08, radius: 1 } as const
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

/** White border width (mm) of the 'border' frame. */
export const BORDER_MM = 2.5
/**
 * Film strip: colour, hole colour, band height as a fraction of the box height, side inset (mm), and the
 * sprocket holes' corner radius as a fraction of the hole width.
 */
export const FILM = { color: '#1c1c1c', hole: '#efe9dd', band: 0.14, side: 1, holeRadius: 0.2 } as const

/** Corner radius (mm) of the 'rounded' frame. */
export function roundedRadius(w: number, h: number): number {
  return Math.min(0.08 * Math.min(w, h), 6)
}

/** Sprocket holes of a film strip (mm, box coordinates, top-left origin), top band then bottom band. */
export function filmHoles(w: number, h: number): Box[] {
  const band = FILM.band * h
  const hh = 0.5 * band, hw = 0.35 * band, gap = hw
  const usable = w - 2 * FILM.side
  if (hw <= 0 || usable < hw) return []
  const n = Math.floor((usable + gap) / (hw + gap))
  const span = n * hw + (n - 1) * gap
  const x0 = (w - span) / 2
  const out: Box[] = []
  for (const bandTop of [0, h - band]) {
    const y = bandTop + (band - hh) / 2
    for (let i = 0; i < n; i++) out.push({ x: x0 + i * (hw + gap), y, w: hw, h: hh })
  }
  return out
}

/** The picture window of a photo element (mm, relative to the box's top-left): card border, caption strip and film bands excluded. */
export function pictureWindowBox(el: { box: Box; frame: FrameId }): Box {
  const r = rawWindowBox(el)
  return el.frame === 'polaroid' || el.frame === 'border' || el.frame === 'film' ? { ...r, w: Math.max(1, r.w), h: Math.max(1, r.h) } : r
}

/**
 * False when the frame leaves the picture no room (a card smaller than its insets, or a zero-size box). Such a
 * photo shows no picture, nor the missing placeholder, on screen or in print, though its frame and caption still draw.
 */
export function pictureWindowHasRoom(el: { box: Box; frame: FrameId }): boolean {
  const r = rawWindowBox(el)
  return r.w > 0 && r.h > 0
}

/** The picture window before pictureWindowBox floors framed windows at 1 mm. */
function rawWindowBox(el: { box: Box; frame: FrameId }): Box {
  const { w, h } = el.box
  switch (el.frame) {
    case 'polaroid':
      return { x: POLAROID_INSET.side, y: POLAROID_INSET.top, w: w - 2 * POLAROID_INSET.side, h: h - POLAROID_INSET.top - POLAROID_INSET.bottom }
    case 'border':
      return { x: BORDER_MM, y: BORDER_MM, w: w - 2 * BORDER_MM, h: h - 2 * BORDER_MM }
    case 'film':
      return { x: FILM.side, y: FILM.band * h, w: w - 2 * FILM.side, h: h * (1 - 2 * FILM.band) }
    default:
      return { x: 0, y: 0, w, h }
  }
}

/** Size (mm) of the picture window of a photo element. */
export function pictureWindow(el: { box: Box; frame: FrameId }): { w: number; h: number } {
  const { w, h } = pictureWindowBox(el)
  return { w, h }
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
