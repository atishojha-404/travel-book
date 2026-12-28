// Lining up while dragging and resizing: what a thing catches on, and the lines that show it. All in page mm and by what
// is seen: boxes here are the bounds of things as they are turned. The rules are in
// docs/superpowers/specs/2026-12-28-arrange-items-design.md.
import { CORNER_SIGN, pinCorner, type Corner } from './corner'
import { rotatedBounds } from './layout/diary'
import { isPanoramaHalf } from './layout/panorama'
import { pageSide } from './layout/spreads'
import type { Book, Box, Mm } from './model'
import { safeBox } from './units'

type Axis = 'x' | 'y'
/** The catch in px of the screen, and the most it is on the page. */
export const CATCH_PX = 6
export const CATCH_MM = 3
export const catchMm = (scale: number): Mm => Math.min(CATCH_MM, CATCH_PX / scale)

/** What is drawn while something is caught. */
export interface Marks {
  /** A line across `axis` at `at`, from `from` to `to` along the other one. */
  lines: { axis: Axis; at: Mm; from: Mm; to: Mm }[]
  /** Equal distances along `axis`, each at `at` on the other one. */
  gaps: { axis: Axis; at: Mm; from: Mm; to: Mm }[]
}
export const NO_MARKS: Marks = { lines: [], gaps: [] }

/** The page as something to line up with. `bleed`: only for a photo, which may fill the page. */
export interface Paper { trim: { w: Mm; h: Mm }; safe: Box; bleed: Mm | null }

/** What there is on a page to line `ids` up with. A photo across both pages has its sides where the page has its own. */
export function besideOn(b: Book, pageId: string, ids: readonly string[], fills: boolean): { others: Box[]; paper: Paper } {
  const i = b.pages.findIndex((p) => p.id === pageId)
  return {
    others: (b.pages[i]?.elements ?? []).filter((e) => !ids.includes(e.id) && !isPanoramaHalf(e)).map((e) => rotatedBounds(e.box, e.rotation)),
    paper: { trim: b.trim, safe: safeBox(b, pageSide(Math.max(0, i))), bleed: fills ? b.bleed : null },
  }
}

interface Line { at: Mm; /** Which part of a moving thing it is for. */ of: 'edge' | 'middle' | 'any'; from: Mm; to: Mm; /** What it is a line of, for how far it is drawn. */ thing: boolean }
interface Span { lo: Mm; hi: Mm; from: Mm; to: Mm }

const span = (b: Box, axis: Axis): Span => (axis === 'x' ? { lo: b.x, hi: b.x + b.w, from: b.y, to: b.y + b.h } : { lo: b.y, hi: b.y + b.h, from: b.x, to: b.x + b.w })
const mid = (s: { lo: Mm; hi: Mm }) => (s.lo + s.hi) / 2

function linesOf(axis: Axis, paper: Paper, others: readonly Box[]): Line[] {
  const size = axis === 'x' ? paper.trim.w : paper.trim.h, across = axis === 'x' ? paper.trim.h : paper.trim.w
  const page = { from: 0, to: across, thing: false }, safe = span(paper.safe, axis), inSafe = { from: safe.from, to: safe.to, thing: false }
  const out: Line[] = [
    { at: 0, of: 'edge', ...page }, { at: size, of: 'edge', ...page }, { at: size / 2, of: 'any', ...page },
    { at: safe.lo, of: 'edge', ...inSafe }, { at: safe.hi, of: 'edge', ...inSafe }, { at: mid(safe), of: 'middle', ...inSafe },
  ]
  if (paper.bleed) out.push({ at: -paper.bleed, of: 'edge', ...page }, { at: size + paper.bleed, of: 'edge', ...page })
  for (const o of others) {
    const s = span(o, axis), drawn = { from: s.from, to: s.to, thing: true }
    // What is off the page isn't seen.
    for (const [at, of] of [[s.lo, 'edge'], [s.hi, 'edge'], [mid(s), 'middle']] as const) if (at >= 0 && at <= size) out.push({ at, of, ...drawn })
  }
  return out
}

const SAME = 1e-3

/** The places along one way that a movement is held at, each no wider than leaves room between it and the next. */
class Catches {
  private readonly at: Mm[]
  private readonly tol: Mm
  constructor(places: Mm[], tol: Mm) {
    this.at = places.sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > SAME)
    this.tol = tol
  }
  /** The place that holds `d`, or null. `fresh`: the drag has only just begun (see `hold`). */
  find(d: Mm, fresh: boolean): Mm | null {
    let lo = 0, hi = this.at.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.at[m] < d) lo = m + 1; else hi = m }
    const i = lo > 0 && (lo === this.at.length || d - this.at[lo - 1] <= this.at[lo] - d) ? lo - 1 : lo
    const o = this.at[i]
    if (o === undefined) return null
    const room = Math.min(i ? o - this.at[i - 1] : Infinity, i + 1 < this.at.length ? this.at[i + 1] - o : Infinity) / 3
    return Math.abs(d - o) <= hold(o, Math.min(this.tol, room), this.tol, fresh) ? o : null
  }
}
/** A place the thing was on or near as the drag began holds it from half that distance only: a small move stays possible. */
const hold = (o: Mm, radius: Mm, tol: Mm, fresh: boolean): Mm => (fresh && Math.abs(o) < tol ? Math.min(radius, Math.abs(o) / 2 - SAME) : radius)

/** The least distance between two things that counts as one. */
const LEAST_GAP = 1
/** Those beside `s` on the page: that share at least half of the narrower one's side. */
const beside = (s: Span, others: readonly Box[], axis: Axis): Span[] => others.map((o) => span(o, axis)).filter((o) =>
  Math.min(s.to, o.to) - Math.max(s.from, o.from) >= Math.min(s.to - s.from, o.to - o.from) / 2)
const before = (at: Span, all: Span[]): Span | undefined => all.filter((o) => o.hi <= at.lo + SAME).reduce<Span | undefined>((a, o) => (!a || o.hi > a.hi ? o : a), undefined)
const after = (at: Span, all: Span[]): Span | undefined => all.filter((o) => o.lo >= at.hi - SAME).reduce<Span | undefined>((a, o) => (!a || o.lo < a.lo ? o : a), undefined)
/** The neighbours of a thing that may lie over them a little. */
function neighbours(s: Span, all: Span[]): [Span | undefined, Span | undefined] {
  const l = all.filter((o) => mid(o) < mid(s)).reduce<Span | undefined>((a, o) => (!a || o.hi > a.hi ? o : a), undefined)
  const r = all.filter((o) => mid(o) > mid(s)).reduce<Span | undefined>((a, o) => (!a || o.lo < a.lo ? o : a), undefined)
  return [l, r]
}

/** Where the near side of a moving thing makes its distances equal. */
function gapPlaces(s: Span, all: Span[]): Mm[] {
  const [l, r] = neighbours(s, all), size = s.hi - s.lo, out: Mm[] = []
  if (l && r && r.lo - l.hi - size > 2 * LEAST_GAP) out.push(l.hi + (r.lo - l.hi - size) / 2)
  const ll = l && before(l, all), rr = r && after(r, all)
  if (l && ll && l.lo - ll.hi >= LEAST_GAP) out.push(l.hi + (l.lo - ll.hi))
  if (r && rr && rr.lo - r.hi >= LEAST_GAP) out.push(r.lo - (rr.lo - r.hi) - size)
  return out
}
/** Where the far side `hi` of a thing that grows makes them equal. */
function growPlaces(s: Span, all: Span[]): Mm[] {
  const [l, r] = neighbours(s, all)
  if (!r) return []
  const rr = after(r, all)
  return [l && s.lo - l.hi, rr && rr.lo - r.hi].flatMap((g) => (g !== undefined && g >= LEAST_GAP && r.lo - g > s.lo + LEAST_GAP ? [r.lo - g] : []))
}
const turned = (s: Span): Span => ({ ...s, lo: -s.hi, hi: -s.lo })

const nearest = (places: Mm[], to: Mm): Mm | null => places.reduce<Mm | null>((a, p) => (a === null || Math.abs(p - to) < Math.abs(a - to) ? p : a), null)

/** The lines and equal distances a thing at `b` is on. */
function marksAt(b: Box, lines: Record<Axis, Line[]>, others: readonly Box[]): Marks {
  const out: Marks = { lines: [], gaps: [] }
  for (const axis of ['x', 'y'] as const) {
    const s = span(b, axis), found = new Map<number, { axis: Axis; at: Mm; from: Mm; to: Mm }>()
    for (const l of lines[axis]) {
      const on = (l.of !== 'middle' && (Math.abs(l.at - s.lo) < SAME || Math.abs(l.at - s.hi) < SAME)) || (l.of !== 'edge' && Math.abs(l.at - mid(s)) < SAME)
      if (!on) continue
      const key = Math.round(l.at / SAME / 10), was = found.get(key)
      const from = Math.min(l.from, l.thing ? s.from : l.from, was?.from ?? Infinity), to = Math.max(l.to, l.thing ? s.to : l.to, was?.to ?? -Infinity)
      found.set(key, { axis, at: l.at, from, to })
    }
    out.lines.push(...found.values())
    const all = beside(s, others, axis), l = before(s, all), r = after(s, all)
    const gap = (a: Span | undefined, z: Span | undefined) => (a && z && z.lo - a.hi >= LEAST_GAP
      ? { axis, from: a.hi, to: z.lo, at: (Math.max(a.from, z.from) + Math.min(a.to, z.to)) / 2 } : null)
    const row = [l && gap(before(l, all), l), gap(l, s), gap(s, r), r && gap(r, after(r, all))]
    const same = (i: number, k: number) => { const a = row[i], z = row[k]; return !!a && !!z && Math.abs(a.to - a.from - (z.to - z.from)) < 10 * SAME }
    row.forEach((g, i) => { if (g && (same(i, i - 1) || same(i, i + 1))) out.gaps.push(g) })
  }
  return out
}

export interface Held { dx: Mm; dy: Mm; marks: Marks }

/** For one drag of what is seen at `start`: where it goes when the hand has moved it by (dx, dy). */
export function startMove(start: Box, others: readonly Box[], paper: Paper, tol: Mm): (dx: Mm, dy: Mm) => Held {
  const lines = { x: linesOf('x', paper, others), y: linesOf('y', paper, others) }
  const catches = (axis: Axis) => {
    const s = span(start, axis)
    return new Catches(lines[axis].flatMap((l) => [...(l.of === 'middle' ? [] : [l.at - s.lo, l.at - s.hi]), ...(l.of === 'edge' ? [] : [l.at - mid(s)])]), tol)
  }
  const on = { x: catches('x'), y: catches('y') }
  let fresh = true
  return (dx, dy) => {
    if (Math.hypot(dx, dy) > 2 * tol) fresh = false
    const at = { x: on.x.find(dx, fresh), y: on.y.find(dy, fresh) }
    const box = (): Box => ({ ...start, x: start.x + (at.x ?? dx), y: start.y + (at.y ?? dy) })
    for (const axis of ['x', 'y'] as const) {
      if (at[axis] !== null) continue
      const s = span(box(), axis), was = span(start, axis).lo
      const p = nearest(gapPlaces(s, beside(s, others, axis)), s.lo)
      if (p !== null && Math.abs(p - s.lo) <= hold(p - was, tol, tol, fresh)) at[axis] = p - was
    }
    return { dx: at.x ?? dx, dy: at.y ?? dy, marks: marksAt(box(), lines, others) }
  }
}

/** Height for width, for a thing that keeps its shape. */
export type Shape = (w: Mm) => { w: Mm; h: Mm }

/**
 * For one resize of `start` by `corner`: the box it gets when the hand has made it `raw` (the opposite corner stays where it is).
 * A line may be far along a flat or turned side: one that would take the corner further from the hand than `tol` does not hold it.
 * `least`: the smallest side. With `shape` it keeps its shape, and catches on one line at a time.
 */
export function startResize(start: Box, rotation: number, corner: Corner, others: readonly Box[], paper: Paper, tol: Mm, least: Mm): (raw: Box, shape: Shape | null) => { box: Box; marks: Marks } {
  const lines = { x: linesOf('x', paper, others), y: linesOf('y', paper, others) }
  const [sx, sy] = CORNER_SIGN[corner], r = (rotation * Math.PI) / 180
  // From the corner that stays, along the box's own sides: how far they reach on the page for each mm.
  const clean = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v)
  const u = { x: clean(sx * Math.cos(r)), y: clean(sx * Math.sin(r)) }, v = { x: clean(-sy * Math.sin(r)), y: clean(sy * Math.cos(r)) }
  const side = (axis: Axis) => {
    const dir = u[axis] * start.w + v[axis] * start.h >= 0 ? 1 : -1
    return { dir, a: Math.max(0, dir * u[axis]) * dir, b: Math.max(0, dir * v[axis]) * dir }
  }
  const sides = { x: side('x'), y: side('y') }
  const first = rotatedBounds(start, rotation)
  /** Where the side that moves is. */
  const edge = (b: Box, axis: Axis): Mm => { const s = span(b, axis); return sides[axis].dir > 0 ? s.hi : s.lo }
  const zero = { x: edge(first, 'x'), y: edge(first, 'y') }
  const catches = (axis: Axis) => new Catches(lines[axis].filter((l) => l.of !== 'middle').map((l) => l.at - zero[axis]), tol)
  const on = { x: catches('x'), y: catches('y') }
  let fresh = true

  return (raw, shape) => {
    if (Math.hypot(raw.w - start.w, raw.h - start.h) > 2 * tol) fresh = false
    const seen = rotatedBounds(raw, rotation)
    /** How far the moving side has to go to be caught. */
    const pull = (axis: Axis): number | null => {
      const now = edge(seen, axis), d = now - zero[axis], line = on[axis].find(d, fresh)
      if (line !== null) return line - d
      const s = span(seen, axis), all = beside(s, others, axis), forth = sides[axis].dir > 0
      const p = nearest(forth ? growPlaces(s, all) : growPlaces(turned(s), all.map(turned)).map((x) => -x), now)
      return p !== null && Math.abs(p - now) <= hold(p - zero[axis], tol, tol, fresh) ? p - now : null
    }
    const px = pull('x'), py = pull('y')
    const made = (w: Mm, h: Mm): Box | null => (w >= least && h >= least ? pinCorner(start, rotation, corner, w, h) : null)
    const { x: X, y: Y } = sides
    /** One side only: by the least change of the box. */
    const one = (axis: Axis, by: number): Box | null => {
      const { a, b } = sides[axis]
      if (!shape) { const n = a * a + b * b; return n < 1e-9 ? null : made(raw.w + (a * by) / n, raw.h + (b * by) / n) }
      const reach = (w: Mm) => a * w + b * shape(w).h, slope = reach(raw.w + 1) - reach(raw.w)
      if (Math.abs(slope) < 1e-9) return null
      const to = shape(raw.w + by / slope)
      return made(to.w, to.h)
    }
    const right = (b: Box | null, axis: Axis, by: number) => !!b && Math.abs(edge(rotatedBounds(b, rotation), axis) - edge(seen, axis) - by) < SAME
    /** How far the corner is from where the hand has it: the opposite one stays. */
    const off = (b: Box) => Math.hypot(b.w - raw.w, b.h - raw.h)
    let box: Box | null = null
    const det = X.a * Y.b - X.b * Y.a
    if (px !== null && py !== null && !shape && Math.abs(det) > 0.2) {
      box = made(raw.w + (px * Y.b - X.b * py) / det, raw.h + (X.a * py - px * Y.a) / det)
      if (!right(box, 'x', px) || !right(box, 'y', py) || off(box!) > tol) box = null
    }
    if (!box) {
      const tries = ([['x', px], ['y', py]] as const).flatMap(([axis, by]) => { const b = by === null ? null : one(axis, by); return b && right(b, axis, by!) && off(b) <= tol ? [b] : [] })
      box = tries.reduce<Box | null>((a, b) => (!a || off(b) < off(a) ? b : a), null)
    }
    box ??= raw
    return { box, marks: marksAt(rotatedBounds(box, rotation), lines, others) }
  }
}
