// Freehand doodles: a doodle element holds strokes whose points are fractions of its box and whose widths are
// fractions of the box's longer side, so a doodle resized keeping its shape scales evenly. Drawing works in
// page millimetres; commitStroke re-expresses everything in the doodle's (new) box.
import type { Book, Box, DoodleEl, Page, Stroke, StyleId } from './model'
import { markUsed } from './model'
import type { Op } from './ops'
import { STYLES } from './styles'

export const DOODLE_MAX_STROKES = 500
/** Numbers (x and y, so 2000 points) per stroke. */
export const DOODLE_MAX_NUMBERS = 4000
/** A doodle's box is at least this big each way. */
export const DOODLE_MIN_MM = 2
/** Ramer–Douglas–Peucker tolerance, page mm. */
export const SIMPLIFY_MM = 0.15
/** Points read from a file are clamped to [−margin, 1 + margin] of the box. */
export const DOODLE_PT_MARGIN = 0.05

export const PEN_WIDTHS = [
  { id: 'fine', label: 'Fine', mm: 0.6 },
  { id: 'medium', label: 'Medium', mm: 1.2 },
  { id: 'bold', label: 'Bold', mm: 2.4 },
] as const

const PEN_COLOURS = [
  { name: 'Black', hex: '#222222' },
  { name: 'White', hex: '#ffffff' },
  { name: 'Red', hex: '#c0392b' },
  { name: 'Blue', hex: '#2f6fd6' },
  { name: 'Green', hex: '#2e8b57' },
  { name: 'Yellow', hex: '#e0a100' },
]

/** The style's ink first, then the fixed pens, leaving out any pen equal to the ink. */
export function doodleColours(theme: StyleId): { name: string; hex: string }[] {
  const ink = STYLES[theme].ink
  return [{ name: 'Ink', hex: ink }, ...PEN_COLOURS.filter((c) => c.hex.toLowerCase() !== ink.toLowerCase())]
}

export const strokeWidthMm = (el: DoodleEl, s: Stroke) => s.width * Math.max(el.box.w, el.box.h)

/** Distance from (px,py) to the segment (ax,ay)–(bx,by). */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Ramer–Douglas–Peucker on a flat x,y list; keeps the first and last point. Iterative (long strokes). */
export function simplify(pts: number[], tol: number): number[] {
  const n = pts.length >> 1
  if (n <= 2) return pts.slice(0, n * 2)
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  const stack: [number, number][] = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let worst = -1, at = -1
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[2 * i], pts[2 * i + 1], pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1])
      if (d > worst) { worst = d; at = i }
    }
    if (at >= 0 && worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]) }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1])
  return out
}

const fmt = (v: number): string => String(Math.round(v * 1000) / 1000)

/**
 * An SVG path in box mm for points given as box fractions: quadratic curves through the midpoints, starting at
 * the first point and ending at the last. One point is a zero-length line, drawn as a dot by a round cap.
 */
export function strokePath(pts: number[], w: number, h: number): string {
  const n = pts.length >> 1
  if (!n) return ''
  const x = (i: number) => pts[2 * i] * w, y = (i: number) => pts[2 * i + 1] * h
  const p = (i: number) => `${fmt(x(i))} ${fmt(y(i))}`
  if (n === 1) return `M${p(0)}l0 0`
  let d = `M${p(0)}`
  for (let i = 1; i < n - 1; i++) d += `Q${p(i)} ${fmt((x(i) + x(i + 1)) / 2)} ${fmt((y(i) + y(i + 1)) / 2)}`
  return d + `L${p(n - 1)}`
}

/** A stroke as drawn, in page mm. */
export interface StrokeMm { color: string; widthMm: number; pts: number[] /* page mm */ }

/** Fractions are stored to 5 decimals (well under 0.01 mm on any page) to keep saved files small. */
const round = (v: number, places: number) => { const k = 10 ** places; return Math.round(v * k) / k }

/** Bounds of all points, padded by half the widest stroke, at least DOODLE_MIN_MM each way (grown about the centre). */
function doodleBox(strokes: StrokeMm[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, wide = 0
  for (const s of strokes) {
    wide = Math.max(wide, s.widthMm)
    for (let i = 0; i < s.pts.length; i += 2) {
      x0 = Math.min(x0, s.pts[i]); x1 = Math.max(x1, s.pts[i])
      y0 = Math.min(y0, s.pts[i + 1]); y1 = Math.max(y1, s.pts[i + 1])
    }
  }
  const pad = wide / 2
  const side = (lo: number, hi: number): [number, number] => {
    const len = hi - lo + 2 * pad
    const extra = Math.max(0, DOODLE_MIN_MM - len) / 2
    return [lo - pad - extra, Math.max(len, DOODLE_MIN_MM)]
  }
  const [x, w] = side(x0, x1), [y, h] = side(y0, y1)
  return { x, y, w, h }
}

const toMm = (el: DoodleEl, s: Stroke): StrokeMm => ({
  color: s.color,
  widthMm: strokeWidthMm(el, s),
  pts: s.pts.map((v, i) => (i % 2 ? el.box.y + v * el.box.h : el.box.x + v * el.box.w)),
})
const toFractions = (box: Box, s: StrokeMm): Stroke => ({
  color: s.color,
  width: Math.min(1, Math.max(1e-6, round(s.widthMm / Math.max(box.w, box.h), 6))),
  pts: s.pts.map((v, i) => round(i % 2 ? (v - box.y) / box.h : (v - box.x) / box.w, 5)),
})
const sameBox = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

/** Consecutive pieces of at most DOODLE_MAX_NUMBERS numbers; each piece after the first starts with the previous one's last point. */
function split(pts: number[]): number[][] {
  if (pts.length <= DOODLE_MAX_NUMBERS) return [pts]
  const out: number[][] = []
  for (let start = 0; ; start += DOODLE_MAX_NUMBERS - 2) {
    out.push(pts.slice(start, start + DOODLE_MAX_NUMBERS))
    if (start + DOODLE_MAX_NUMBERS >= pts.length) return out
  }
}

/**
 * A new doodle from strokes given in page mm (generated, not hand-drawn): each stroke is simplified (unless
 * `simplify: false`, for points that must all be kept) and split as commitStroke does, and the box padded the same
 * way, so a generated doodle edits like a drawn one. `box`, when given, is used as is instead (it should hold every
 * stroke).
 */
export function doodleFromStrokes(id: string, strokes: StrokeMm[], opts: { simplify?: boolean; box?: Box } = {}): DoodleEl {
  const tidy = (pts: number[]) => (opts.simplify === false ? pts : simplify(pts, SIMPLIFY_MM))
  const pieces = strokes.flatMap((s) =>
    split(tidy(s.pts.slice(0, (s.pts.length >> 1) * 2))).map((pts) => ({ color: s.color, widthMm: s.widthMm, pts })))
  const box = opts.box ?? doodleBox(pieces)
  return { id, type: 'doodle', box, rotation: 0, strokes: pieces.map((s) => toFractions(box, s)) }
}

/** The person's edit of page `i`, which then loses its filler mark. */
function replacePage(b: Book, i: number, p: Page): Book {
  const pages = b.pages.slice()
  pages[i] = markUsed(p)
  return { ...b, pages }
}

/**
 * Adds a drawn stroke to a page as one edit. Points are clamped to the trim and simplified; a stroke longer than
 * DOODLE_MAX_NUMBERS is split into pieces sharing their joins. The stroke joins doodle `doodleId` when it is on
 * the page, unrotated and has room for every piece; otherwise a new doodle `newId` is added on top. The box is
 * recomputed over all strokes and every stroke re-expressed in it, so nothing already drawn moves on the page.
 * Returns the id of the doodle used. A stroke with no points, or a missing page, returns the same book and the
 * id that would have been used (`doodleId`, or `newId` when null).
 */
export function commitStroke(b: Book, pageId: string, doodleId: string | null, newId: string, s: StrokeMm): { book: Book; doodleId: string } {
  const pi = b.pages.findIndex((p) => p.id === pageId)
  const n = s.pts.length >> 1
  if (pi < 0 || !n) return { book: b, doodleId: doodleId ?? newId }
  const { w: tw, h: th } = b.trim
  const clamped = s.pts.slice(0, n * 2).map((v, i) => Math.min(i % 2 ? th : tw, Math.max(0, v)))
  const pieces: StrokeMm[] = split(simplify(clamped, SIMPLIFY_MM)).map((pts) => ({ color: s.color, widthMm: s.widthMm, pts }))

  const page = b.pages[pi]
  const ei = page.elements.findIndex((e) => e.id === doodleId)
  const found = page.elements[ei]
  const target = found && found.type === 'doodle' && found.rotation === 0 && found.strokes.length + pieces.length <= DOODLE_MAX_STROKES
    ? found : null

  const old = target ? target.strokes.map((st) => toMm(target, st)) : []
  const box = doodleBox([...old, ...pieces])
  const kept = target && sameBox(box, target.box) ? target.strokes : old.map((st) => toFractions(box, st))
  const strokes = [...kept, ...pieces.map((st) => toFractions(box, st))]

  const elements = page.elements.slice()
  if (target) elements[ei] = { ...target, box, strokes }
  else elements.push({ id: newId, type: 'doodle', box, rotation: 0, strokes })
  return { book: replacePage(b, pi, { ...page, elements }), doodleId: target ? target.id : newId }
}

/** Sets every stroke of a doodle to one colour; the same book when nothing changes. */
export const recolourDoodle = (pageId: string, elId: string, color: string): Op => (b) => {
  const pi = b.pages.findIndex((p) => p.id === pageId)
  if (pi < 0) return b
  const page = b.pages[pi]
  const ei = page.elements.findIndex((e) => e.id === elId)
  const el = page.elements[ei]
  if (!el || el.type !== 'doodle' || el.strokes.every((st) => st.color === color)) return b
  const elements = page.elements.slice()
  elements[ei] = { ...el, strokes: el.strokes.map((st) => (st.color === color ? st : { ...st, color })) }
  return replacePage(b, pi, { ...page, elements })
}
