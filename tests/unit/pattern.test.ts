import { describe, expect, it } from 'vitest'
import { PATTERN_IDS } from '../../src/core/model'
import { patternShapes, patternSvg, type PatternShape } from '../../src/core/pattern'
import { MAX_TRIM_MM, MIN_TRIM_MM, PAGE_PRESETS } from '../../src/core/units'

type Line = Extract<PatternShape, { kind: 'line' }>
const BLEED = 3.175
const SIZES = [['8in', PAGE_PRESETS['8in']], ['A4', PAGE_PRESETS.A4], ['A4-landscape', PAGE_PRESETS['A4-landscape']]] as const
const isClosed = (l: Line) => l.pts[0] === l.pts[l.pts.length - 2] && l.pts[1] === l.pts[l.pts.length - 1]

/** The sharpest turn (degrees) at any point of a line, the joint of a closed one included. */
function sharpestTurn(l: Line): number {
  const n = l.pts.length / 2, closed = isClosed(l)
  const at = (i: number): [number, number] => [l.pts[2 * i], l.pts[2 * i + 1]]
  let worst = 0
  for (let i = closed ? 0 : 1; i < n - 1; i++) {
    const [ax, ay] = at(i === 0 ? n - 2 : i - 1), [bx, by] = at(i), [cx, cy] = at(i + 1)
    const d = Math.atan2(cy - by, cx - bx) - Math.atan2(by - ay, bx - ax)
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI)
  }
  return worst
}

/** What a shape spans, line widths left out. */
function bounds(shapes: readonly PatternShape[]) {
  const xs: number[] = [], ys: number[] = []
  for (const s of shapes) {
    if (s.kind === 'line') s.pts.forEach((v, i) => (i % 2 ? ys : xs).push(v))
    else if (s.kind === 'rect') { xs.push(s.box.x, s.box.x + s.box.w); ys.push(s.box.y, s.box.y + s.box.h) }
    else { xs.push(s.x - s.r, s.x + s.r); ys.push(s.y - s.r, s.y + s.r) }
  }
  const span = (v: number[]) => [v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]
  return { x: span(xs), y: span(ys) }
}

describe.each(SIZES)('cover patterns on %s', (_name, trim) => {
  it('reach across the bleed box, and are the same every time', () => {
    for (const id of PATTERN_IDS) {
      const shapes = patternShapes(id, trim, BLEED)
      const b = bounds(shapes)
      // Stripes and dots leave at most one gap of the pattern free at an edge; contours run off all four edges.
      const slack = id === 'contours' ? 0.01 : id === 'stripes' ? 12 : 9
      expect(b.x[0], id).toBeLessThanOrEqual(-BLEED + slack)
      expect(b.y[0], id).toBeLessThanOrEqual(-BLEED + slack)
      expect(b.x[1], id).toBeGreaterThanOrEqual(trim.w + BLEED - slack)
      expect(b.y[1], id).toBeGreaterThanOrEqual(trim.h + BLEED - slack)
      patternShapes('dots', { w: 100, h: 100 }, 1) // another size in between changes nothing
      expect(patternShapes(id, { ...trim }, BLEED)).toEqual(shapes)
    }
  })

  it('stripes are 12 mm bands, 12 mm apart, over the full bleed width', () => {
    const bands = patternShapes('stripes', trim, BLEED).map((s) => { if (s.kind !== 'rect') throw new Error(s.kind); return s.box })
    expect(bands.length).toBeGreaterThan(7)
    bands.forEach((b, i) => {
      expect([b.x, b.w]).toEqual([-BLEED, trim.w + 2 * BLEED])
      expect(b.y).toBeGreaterThanOrEqual(-BLEED)
      expect(b.y + b.h).toBeLessThanOrEqual(trim.h + BLEED + 1e-9)
      if (i > 0 && i < bands.length - 1) expect(b.h).toBeCloseTo(12, 2)
      if (i > 1) expect(b.y - bands[i - 1].y).toBeCloseTo(24, 2)
      // No band's edge lies on the trim, where the smallest cutting error would show.
      for (const edge of [b.y, b.y + b.h]) for (const cut of [0, trim.h]) expect(Math.abs(edge - cut)).toBeGreaterThan(2)
    })
  })

  it('dots are 3 mm across on a 12 mm grid, every other row moved by half', () => {
    const dots = patternShapes('dots', trim, BLEED).map((s) => { if (s.kind !== 'dot') throw new Error(s.kind); return s })
    const rows = [...new Set(dots.map((d) => d.y))].sort((a, b) => a - b)
    rows.forEach((y, j) => {
      if (j) expect(y - rows[j - 1]).toBeCloseTo(12, 2)
      const xs = dots.filter((d) => d.y === y).map((d) => d.x)
      xs.forEach((x, i) => { if (i) expect(x - xs[i - 1]).toBeCloseTo(12, 2) })
      if (j) expect(Math.abs(xs[0] - dots.find((d) => d.y === rows[j - 1])!.x)).toBeCloseTo(6, 2)
    })
    expect(new Set(dots.map((d) => d.r))).toEqual(new Set([1.5]))
  })

  it('contours are smooth lines that close or run off the page', () => {
    const lines = patternShapes('contours', trim, BLEED) as Line[]
    expect(lines.every((l) => l.kind === 'line')).toBe(true)
    expect(lines.length).toBeGreaterThan(20)
    expect(lines.length).toBeLessThan(400)
    expect(lines.reduce((n, l) => n + l.pts.length / 2, 0)).toBeLessThan(40_000)
    expect(lines.filter(isClosed).length).toBeGreaterThan(5)
    const near = (v: number, edge: number) => Math.abs(v - edge) < 0.011
    const onEdge = (x: number, y: number) => near(x, -BLEED) || near(x, trim.w + BLEED) || near(y, -BLEED) || near(y, trim.h + BLEED)
    for (const l of lines) {
      expect(sharpestTurn(l)).toBeLessThan(40)
      for (const v of l.pts) expect(Math.abs(v * 100 - Math.round(v * 100))).toBeLessThan(1e-6)
      if (!isClosed(l)) {
        expect(onEdge(l.pts[0], l.pts[1])).toBe(true)
        expect(onEdge(l.pts[l.pts.length - 2], l.pts[l.pts.length - 1])).toBe(true)
      }
    }
    const b = bounds(lines)
    expect(b.x[0]).toBeGreaterThanOrEqual(-BLEED - 0.01)
    expect(b.y[1]).toBeLessThanOrEqual(trim.h + BLEED + 0.01)
  })
})

describe('cover patterns', () => {
  it('contours take under 100 ms and stay within bounds on the smallest, largest and narrowest pages', () => {
    for (const [w, h] of [[MIN_TRIM_MM, MIN_TRIM_MM], [MAX_TRIM_MM, MAX_TRIM_MM], [MIN_TRIM_MM, MAX_TRIM_MM], [MAX_TRIM_MM, MIN_TRIM_MM], [209, 297]]) {
      const t = performance.now()
      const lines = patternShapes('contours', { w, h }, 3) as Line[]
      expect(performance.now() - t, `${w} x ${h}`).toBeLessThan(100)
      expect(lines.length).toBeGreaterThan(10)
      expect(lines.length).toBeLessThan(400)
      expect(lines.reduce((n, l) => n + l.pts.length / 2, 0)).toBeLessThan(40_000)
      for (const l of lines) expect(sharpestTurn(l), `${w} x ${h}`).toBeLessThan(40)
    }
  })

  it('the bleed adds to the contours without moving the hills', () => {
    const trim = { w: 210, h: 297 }
    const peak = (bleed: number) => {
      const closed = (patternShapes('contours', trim, bleed) as Line[]).filter(isClosed)
      return closed.map((l) => bounds([l])).sort((a, b) => (a.x[1] - a.x[0]) - (b.x[1] - b.x[0]))[0]
    }
    const a = peak(0), b = peak(5)
    expect((a.x[0] + a.x[1]) / 2).toBeCloseTo((b.x[0] + b.x[1]) / 2, 0)
    expect((a.y[0] + a.y[1]) / 2).toBeCloseTo((b.y[0] + b.y[1]) / 2, 0)
  })

  it('the SVG shows the bleed box in the ink; a least line width thickens only the thinner lines', () => {
    const trim = { w: 100, h: 150 }
    const svg = patternSvg('contours', trim, 3, '#123456')
    expect(svg).toContain('viewBox="-3 -3 106 156"')
    expect(svg).toContain('stroke="#123456"')
    expect(new Set([...patternSvg('contours', trim, 3, '#123456', 5).matchAll(/stroke-width="([\d.]+)"/g)].map((m) => m[1]))).toEqual(new Set(['5']))
  })
})
