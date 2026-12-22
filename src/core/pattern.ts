// The cover patterns as plain shapes in trim mm (y down), made once for both renderers: the screen shows them as an
// SVG (patternSvg), the PDF draws them as paths (pdf/draw.ts). The same page size always gets the same shapes.
import type { Box, PatternId } from './model'

export type PatternShape =
  | { kind: 'line'; pts: number[] /* x, y, x, y…; a closed line ends where it starts */; width: number }
  | { kind: 'rect'; box: Box }
  | { kind: 'dot'; x: number; y: number; r: number }

type Size = { w: number; h: number }

const STRIPE_MM = 12
/** A stripe's edge this close to the trim would show any cutting error, so the stripes move by half. */
const STRIPE_CLEAR_MM = 3
const DOT_PITCH_MM = 12
const DOT_RADIUS_MM = 1.5

const round2 = (v: number): number => Math.round(v * 100) / 100 + 0

/** Shapes of the last few page sizes: a page is drawn again on every change in the editor. */
const made = new Map<string, readonly PatternShape[]>()
const MADE_MAX = 12

/** A pattern's shapes over the bleed box. Dots at its edges may reach past it; the page cuts them off. */
export function patternShapes(id: PatternId, trim: Size, bleed: number): readonly PatternShape[] {
  const key = `${id} ${trim.w} ${trim.h} ${bleed}`
  let shapes = made.get(key)
  if (!shapes) {
    shapes = id === 'stripes' ? stripes(trim, bleed) : id === 'dots' ? dots(trim, bleed) : contours(trim, bleed)
    if (made.size >= MADE_MAX) made.clear()
    made.set(key, shapes)
  }
  return shapes
}

/** The pattern as an SVG of the bleed box. Lines are at least `minWidth` mm wide, so a small preview still shows them. */
export function patternSvg(id: PatternId, trim: Size, bleed: number, ink: string, minWidth = 0): string {
  const byWidth = new Map<number, string>()
  let body = ''
  for (const s of patternShapes(id, trim, bleed)) {
    if (s.kind === 'rect') body += `<rect x="${s.box.x}" y="${s.box.y}" width="${s.box.w}" height="${s.box.h}"/>`
    else if (s.kind === 'dot') body += `<circle cx="${s.x}" cy="${s.y}" r="${s.r}"/>`
    else {
      const width = Math.max(minWidth, s.width)
      byWidth.set(width, `${byWidth.get(width) ?? ''}M${s.pts.join(',')}`)
    }
  }
  for (const [width, d] of byWidth) body += `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${width}" stroke-linejoin="round"/>`
  const w = trim.w + 2 * bleed, h = trim.h + 2 * bleed
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-bleed} ${-bleed} ${w} ${h}" width="${w}" height="${h}" fill="${ink}">${body}</svg>`
}

// ---- Stripes and dots ----------------------------------------------------------------------------

function stripes(trim: Size, bleed: number): PatternShape[] {
  // An edge in the middle of the page, unless that puts one near the trim.
  const off = (trim.h / 2) % STRIPE_MM
  const near = Math.min(off, STRIPE_MM - off) < STRIPE_CLEAR_MM
  const start = trim.h / 2 + (near ? STRIPE_MM / 2 : 0)
  const top = -bleed, bottom = trim.h + bleed
  const out: PatternShape[] = []
  for (let k = Math.floor((top - start) / (2 * STRIPE_MM)); start + k * 2 * STRIPE_MM < bottom; k++) {
    const y0 = Math.max(top, round2(start + k * 2 * STRIPE_MM)), y1 = Math.min(bottom, round2(start + (k * 2 + 1) * STRIPE_MM))
    if (y1 > y0) out.push({ kind: 'rect', box: { x: -bleed, y: y0, w: trim.w + 2 * bleed, h: y1 - y0 } })
  }
  return out
}

function dots(trim: Size, bleed: number): PatternShape[] {
  const out: PatternShape[] = []
  // From the middle of the page outwards, as far as a dot still touches the bleed box.
  const reach = (half: number) => half + bleed + DOT_RADIUS_MM
  const rows = Math.floor(reach(trim.h / 2) / DOT_PITCH_MM)
  for (let j = -rows; j <= rows; j++) {
    const shift = j % 2 ? DOT_PITCH_MM / 2 : 0
    const from = Math.ceil((-reach(trim.w / 2) - shift) / DOT_PITCH_MM), to = Math.floor((reach(trim.w / 2) - shift) / DOT_PITCH_MM)
    for (let i = from; i <= to; i++)
      out.push({ kind: 'dot', x: round2(trim.w / 2 + i * DOT_PITCH_MM + shift), y: round2(trim.h / 2 + j * DOT_PITCH_MM), r: DOT_RADIUS_MM })
  }
  return out
}

// ---- Contours ------------------------------------------------------------------------------------
// A made-up landscape of round hills and hollows, cut at even heights. Everything scales with the page, so a large
// page has the same map drawn larger, not more lines.

const SEED = 20
/** Hills across and down, one in each cell of this grid, so none of the page is left flat. */
const HILLS = 3
const LEVELS = 17
/** Every fifth line is heavier, as on a printed map. */
const HEAVY_EVERY = 5
const THIN_MM = 0.5
const HEAVY_MM = 0.9
/** Lengths as fractions of the page's size (the side of a square of its area). */
const CELL = 1 / 90
const POINT_STEP = 1 / 140
const SHORTEST_LOOP = 1 / 7
/** Times each point is moved towards its neighbours, which rounds the sharp bends where two hills meet. */
const SMOOTHING = 8

/** A small seeded random generator (mulberry32), 0 to 1. */
function randomFrom(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The height of the land at a point of the page (trim mm). */
function landscape(trim: Size, size: number): (x: number, y: number) => number {
  const random = randomFrom(SEED)
  const hills = Array.from({ length: HILLS * HILLS }, (_, i) => {
    const angle = random() * Math.PI, radius = (0.13 + 0.09 * random()) * size, stretch = 1 + 0.6 * random()
    return {
      x: ((i % HILLS) + 0.15 + 0.7 * random()) / HILLS * trim.w, y: (Math.floor(i / HILLS) + 0.15 + 0.7 * random()) / HILLS * trim.h,
      cos: Math.cos(angle), sin: Math.sin(angle), along: radius * stretch, across: radius,
      height: (i % 3 === 1 ? -0.6 : 1) * (0.6 + 0.6 * random()),
    }
  })
  const wave = (2 * Math.PI) / size
  return (x, y) => {
    // The point is moved a little back and forth first, which bends the ovals into natural shapes.
    const px = x + 0.025 * size * Math.sin(2.3 * wave * y + 1) + 0.012 * size * Math.sin(4.1 * wave * y + 0.6 * wave * x)
    const py = y + 0.025 * size * Math.sin(2.1 * wave * x + 2) + 0.012 * size * Math.sin(3.7 * wave * x - 0.8 * wave * y)
    let sum = 0
    for (const h of hills) {
      const dx = px - h.x, dy = py - h.y
      const u = (dx * h.cos + dy * h.sin) / h.along, v = (dy * h.cos - dx * h.sin) / h.across
      sum += h.height * Math.exp(-(u * u + v * v) / 2)
    }
    return sum
  }
}

function contours(trim: Size, bleed: number): PatternShape[] {
  const size = Math.sqrt(trim.w * trim.h)
  const height = landscape(trim, size)
  // Heights on a grid that spans exactly the bleed box, so lines that leave it end on its edge.
  const W = trim.w + 2 * bleed, H = trim.h + 2 * bleed
  const nx = Math.ceil(W / (CELL * size)), ny = Math.ceil(H / (CELL * size))
  const gx = (i: number) => -bleed + (i / nx) * W, gy = (j: number) => -bleed + (j / ny) * H
  const grid = new Float64Array((nx + 1) * (ny + 1))
  let low = Infinity, high = -Infinity
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const v = height(gx(i), gy(j))
    grid[j * (nx + 1) + i] = v
    low = Math.min(low, v); high = Math.max(high, v)
  }
  const out: PatternShape[] = []
  for (let k = 0; k < LEVELS; k++) {
    const level = low + ((k + 0.5) / LEVELS) * (high - low)
    for (const line of linesAt(level, grid, nx, ny, gx, gy, height)) {
      const pts = evenly(line, POINT_STEP * size, SHORTEST_LOOP * size)
      if (pts) out.push({ kind: 'line', pts, width: k % HEAVY_EVERY === 2 ? HEAVY_MM : THIN_MM })
    }
  }
  return out
}

/**
 * The lines where the land is at `level`, as x, y pairs (marching squares). In each grid cell the line joins the
 * edges it crosses; the crossings are then followed from cell to cell.
 */
function linesAt(level: number, grid: Float64Array, nx: number, ny: number, gx: (i: number) => number, gy: (j: number) => number, height: (x: number, y: number) => number): number[][] {
  const row = nx + 1
  // An edge is named by its left or top grid point: even numbers run across, odd ones down.
  const joined = new Map<number, number[]>()
  const join = (a: number, b: number) => {
    for (const [from, to] of [[a, b], [b, a]]) {
      const list = joined.get(from)
      if (list) list.push(to)
      else joined.set(from, [to])
    }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const at = j * row + i
    const a = grid[at] > level, b = grid[at + 1] > level, c = grid[at + row + 1] > level, d = grid[at + row] > level
    if (a === b && b === c && c === d) continue
    const top = 2 * at, bottom = 2 * (at + row), left = 2 * at + 1, right = 2 * (at + 1) + 1
    const crossed = [...(a !== b ? [top] : []), ...(b !== c ? [right] : []), ...(c !== d ? [bottom] : []), ...(d !== a ? [left] : [])]
    if (crossed.length === 2) join(crossed[0], crossed[1])
    else {
      // A saddle: the middle of the cell says which corners belong together.
      const middle = height((gx(i) + gx(i + 1)) / 2, (gy(j) + gy(j + 1)) / 2) > level
      if (middle === a) { join(top, right); join(bottom, left) } else { join(top, left); join(bottom, right) }
    }
  }
  /** Where the level crosses an edge: a straight-line guess, corrected once by the real height there. */
  const crossing = (edge: number): [number, number] => {
    const at = edge >> 1, i = at % row, j = Math.floor(at / row), across = edge % 2 === 0
    const h0 = grid[at] - level, h1 = grid[across ? at + 1 : at + row] - level
    const point = (t: number): [number, number] => [gx(across ? i + t : i), gy(across ? j : j + t)]
    const t = h0 / (h0 - h1)
    const h = height(...point(t)) - level
    if (h === 0) return point(t)
    return point(h > 0 === h0 > 0 ? t + (1 - t) * (h / (h - h1)) : t * (h0 / (h0 - h)))
  }
  const seen = new Set<number>()
  const follow = (start: number): number[] => {
    const pts: number[] = []
    let edge: number | undefined = start
    while (edge !== undefined) {
      seen.add(edge)
      pts.push(...crossing(edge))
      edge = joined.get(edge)!.find((e) => !seen.has(e))
    }
    return pts
  }
  const lines: number[][] = []
  for (const [edge, to] of joined) if (to.length === 1 && !seen.has(edge)) lines.push(follow(edge))
  for (const edge of joined.keys()) if (!seen.has(edge)) {
    const loop = follow(edge)
    lines.push([...loop, loop[0], loop[1]])
  }
  return lines
}

/** The line through points an even step apart, smoothed and rounded to 0.01 mm; null for a loop too small to look like one. */
function evenly(line: number[], step: number, shortestLoop: number): number[] | null {
  const n = line.length / 2
  const along = [0]
  for (let i = 1; i < n; i++) along.push(along[i - 1] + Math.hypot(line[2 * i] - line[2 * i - 2], line[2 * i + 1] - line[2 * i - 1]))
  const total = along[n - 1]
  const closed = line[0] === line[2 * n - 2] && line[1] === line[2 * n - 1]
  if (total < (closed ? shortestLoop : step)) return null
  const parts = Math.max(1, Math.round(total / step))
  let out: number[] = []
  for (let k = 0, i = 1; k <= parts; k++) {
    const d = (k / parts) * total
    while (i < n - 1 && along[i] < d) i++
    const t = along[i] > along[i - 1] ? (d - along[i - 1]) / (along[i] - along[i - 1]) : 0
    for (const axis of [0, 1]) out.push(line[2 * i - 2 + axis] + t * (line[2 * i + axis] - line[2 * i - 2 + axis]))
  }
  for (let pass = 0; pass < SMOOTHING; pass++) {
    const from = out, last = 2 * parts
    out = from.map((v, i) => {
      if (i >= 2 && i < last) return (from[i - 2] + 2 * v + from[i + 2]) / 4
      // The ends of an open line stay on the page's edge; a closed line's ends are one point.
      return closed ? (from[last - 2 + (i % 2)] + 2 * v + from[2 + (i % 2)]) / 4 : v
    })
  }
  return out.map(round2)
}
