import { describe, expect, it } from 'vitest'
import {
  DOODLE_MAX_NUMBERS, DOODLE_MAX_STROKES, SIMPLIFY_MM, commitStroke, doodleFromStrokes, doodleColours, recolourDoodle, simplify, strokePath, strokeWidthMm,
  type StrokeMm,
} from '../../src/core/doodle'
import { newBook, type Book, type DoodleEl, type Element, type Page, type Stroke } from '../../src/core/model'
import { STYLES } from '../../src/core/styles'

const page = (id: string, elements: Element[] = []): Page => ({ id, kind: 'content', background: 'lined', elements })
const tape = (id: string): Element => ({ id, type: 'tape', box: { x: 10, y: 20, w: 30, h: 8 }, rotation: 0, color: '#ffcc00' })
function sample(): Book {
  return { ...newBook('T', 'A'), pages: [page('p1', [tape('t1')]), page('p2')] }
}
const stroke = (pts: number[], widthMm = 1.2, color = '#222222'): StrokeMm => ({ color, widthMm, pts })
const doodleOf = (b: Book, id: string, pageId = 'p1') =>
  b.pages.find((p) => p.id === pageId)!.elements.find((e) => e.id === id) as DoodleEl
/** A stroke's points back in page mm. */
const toMm = (el: DoodleEl, s: Stroke): number[] =>
  s.pts.map((v, i) => (i % 2 ? el.box.y + v * el.box.h : el.box.x + v * el.box.w))

describe('simplify', () => {
  it('keeps ends and drops collinear points', () => {
    expect(simplify([0, 0, 1, 0, 2, 0, 3, 0], 0.15)).toEqual([0, 0, 3, 0])
    expect(simplify([0, 0, 5, 0, 5, 5], 0.15)).toEqual([0, 0, 5, 0, 5, 5])
    expect(simplify([4, 4], 0.15)).toEqual([4, 4])
  })
})

describe('strokePath', () => {
  it('of one point is a dot', () => {
    expect(strokePath([0.5, 0.5], 10, 20)).toBe('M5 10l0 0')
  })
  it('starts at the first point and ends at the last', () => {
    const d = strokePath([0, 0, 0.5, 1, 1, 0.5, 0.2, 0.2], 10, 20)
    expect(d.startsWith('M0 0')).toBe(true)
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    expect(nums.slice(-2)).toEqual([2, 4])
  })
})

describe('doodleColours', () => {
  it('drops a duplicate of the ink', () => {
    const minimal = doodleColours('minimal')
    expect(minimal[0]).toEqual({ name: 'Ink', hex: STYLES.minimal.ink })
    expect(minimal.some((c) => c.name === 'Black')).toBe(false)
    expect(minimal).toHaveLength(6)
    const diary = doodleColours('diary')
    expect(diary).toHaveLength(7)
    expect(diary.map((c) => c.name)).toEqual(['Ink', 'Black', 'White', 'Red', 'Blue', 'Green', 'Yellow'])
  })
})

describe('commitStroke', () => {
  it('with null id appends a new doodle on top', () => {
    const b = sample()
    const r = commitStroke(b, 'p1', null, 'd1', stroke([50, 50]))
    expect(r.doodleId).toBe('d1')
    const els = r.book.pages[0].elements
    expect(els.map((e) => e.id)).toEqual(['t1', 'd1'])
    const el = els[1] as DoodleEl
    expect(el.type).toBe('doodle')
    expect(el.rotation).toBe(0)
    expect(el.box.w).toBeGreaterThanOrEqual(2)
    expect(el.box.h).toBeGreaterThanOrEqual(2)
    expect(el.strokes).toHaveLength(1)
    expect(toMm(el, el.strokes[0])[0]).toBeCloseTo(50, 2)
    expect(b.pages[0].elements).toHaveLength(1) // input untouched
  })

  it('a stroke with no points returns the same book', () => {
    const b = sample()
    expect(commitStroke(b, 'p1', null, 'd1', stroke([])).book).toBe(b)
  })

  it('second stroke joins the doodle and earlier strokes keep their page positions', () => {
    const r1 = commitStroke(sample(), 'p1', null, 'd1', stroke([40, 40, 60, 45, 70, 70]))
    const before = toMm(doodleOf(r1.book, 'd1'), doodleOf(r1.book, 'd1').strokes[0])
    const widthBefore = strokeWidthMm(doodleOf(r1.book, 'd1'), doodleOf(r1.book, 'd1').strokes[0])
    const r2 = commitStroke(r1.book, 'p1', r1.doodleId, 'd2', stroke([100, 120, 150, 10], 2.4, '#c0392b'))
    expect(r2.doodleId).toBe('d1')
    const el = doodleOf(r2.book, 'd1')
    expect(el.strokes).toHaveLength(2)
    expect(el.box.w).toBeGreaterThan(doodleOf(r1.book, 'd1').box.w)
    const after = toMm(el, el.strokes[0])
    after.forEach((v, i) => expect(Math.abs(v - before[i])).toBeLessThan(0.01))
    expect(Math.abs(strokeWidthMm(el, el.strokes[0]) - widthBefore)).toBeLessThan(0.01)
    expect(strokeWidthMm(el, el.strokes[1])).toBeCloseTo(2.4, 3)
    expect(el.strokes[1].color).toBe('#c0392b')
  })

  it('points are clamped to the trim', () => {
    const b = sample()
    const { w, h } = b.trim
    const r = commitStroke(b, 'p1', null, 'd1', stroke([-10, -10, w + 10, 5]))
    const el = doodleOf(r.book, 'd1')
    const pts = toMm(el, el.strokes[0])
    for (let i = 0; i < pts.length; i += 2) {
      expect(pts[i]).toBeGreaterThanOrEqual(-1e-3)
      expect(pts[i]).toBeLessThanOrEqual(w + 1e-3)
      expect(pts[i + 1]).toBeGreaterThanOrEqual(-1e-3)
      expect(pts[i + 1]).toBeLessThanOrEqual(h + 1e-3)
    }
  })

  it('a dot and a vertical line have width ≤ 1', () => {
    for (const mm of [0.6, 1.2, 2.4]) {
      const dot = doodleOf(commitStroke(sample(), 'p1', null, 'd1', stroke([50, 50], mm)).book, 'd1')
      expect(dot.strokes[0].width).toBeGreaterThan(0)
      expect(dot.strokes[0].width).toBeLessThanOrEqual(1)
      const line = doodleOf(commitStroke(sample(), 'p1', null, 'd1', stroke([50, 50, 50, 90], mm)).book, 'd1')
      expect(line.strokes[0].width).toBeGreaterThan(0)
      expect(line.strokes[0].width).toBeLessThanOrEqual(1)
      expect(line.box.w).toBeGreaterThanOrEqual(2)
    }
  })

  it('a 2500-point stroke is split and nothing is lost', () => {
    const pts: number[] = []
    for (let i = 0; i < 2500; i++) pts.push(10 + i * 0.05, i % 2 ? 20 : 21)
    const simplified = simplify(pts, SIMPLIFY_MM)
    expect(simplified.length).toBeGreaterThan(DOODLE_MAX_NUMBERS) // the zig-zag survives simplification, so it must split
    const r = commitStroke(sample(), 'p1', null, 'd1', stroke(pts))
    const el = doodleOf(r.book, 'd1')
    expect(el.strokes.length).toBeGreaterThanOrEqual(2)
    for (const s of el.strokes) expect(s.pts.length).toBeLessThanOrEqual(DOODLE_MAX_NUMBERS)
    const pieces = el.strokes.map((s) => toMm(el, s))
    for (let k = 1; k < pieces.length; k++) {
      const prev = pieces[k - 1]
      expect(pieces[k][0]).toBeCloseTo(prev[prev.length - 2], 6)
      expect(pieces[k][1]).toBeCloseTo(prev[prev.length - 1], 6)
    }
    const joined = pieces.flatMap((p, k) => (k ? p.slice(2) : p))
    expect(joined.length).toBe(simplified.length)
    joined.forEach((v, i) => expect(Math.abs(v - simplified[i])).toBeLessThan(0.01))
  })

  it('the 501st stroke starts a new doodle', () => {
    const full: DoodleEl = {
      id: 'd1', type: 'doodle', box: { x: 10, y: 10, w: 50, h: 50 }, rotation: 0,
      strokes: Array.from({ length: DOODLE_MAX_STROKES }, () => ({ color: '#222222', width: 0.02, pts: [0.5, 0.5] })),
    }
    const b = { ...sample(), pages: [page('p1', [full])] }
    const r = commitStroke(b, 'p1', 'd1', 'd2', stroke([30, 30, 40, 40]))
    expect(r.doodleId).toBe('d2')
    expect(doodleOf(r.book, 'd1').strokes).toHaveLength(DOODLE_MAX_STROKES)
    expect(doodleOf(r.book, 'd2').strokes).toHaveLength(1)
    expect(r.book.pages[0].elements.map((e) => e.id)).toEqual(['d1', 'd2'])
  })

  it('a target with rotation ≠ 0 or missing starts a new doodle', () => {
    const r1 = commitStroke(sample(), 'p1', null, 'd1', stroke([30, 30, 40, 40]))
    const rotated = {
      ...r1.book,
      pages: r1.book.pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.id === 'd1' ? { ...e, rotation: 5 } : e)) })),
    }
    const r2 = commitStroke(rotated, 'p1', 'd1', 'd2', stroke([50, 50]))
    expect(r2.doodleId).toBe('d2')
    expect(doodleOf(r2.book, 'd1').strokes).toHaveLength(1)
    const r3 = commitStroke(sample(), 'p1', 'gone', 'd3', stroke([50, 50]))
    expect(r3.doodleId).toBe('d3')
    expect(doodleOf(r3.book, 'd3').strokes).toHaveLength(1)
  })

  it('a 2000-point scribble saves under 40 KB', () => {
    const pts: number[] = []
    let seed = 7
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 2000; i++) pts.push(10 + 180 * rand(), 10 + 180 * rand()) // a wild scribble: no point is dropped
    const r = commitStroke(sample(), 'p1', null, 'd1', stroke(pts))
    const el = doodleOf(r.book, 'd1')
    expect(el.strokes.reduce((n, s) => n + s.pts.length, 0)).toBeGreaterThan(3900) // nearly every point survives
    expect(JSON.stringify(el).length).toBeLessThan(40_000)
  })
})

describe('recolourDoodle', () => {
  it('sets every stroke and returns the same book when nothing changes', () => {
    const r1 = commitStroke(sample(), 'p1', null, 'd1', stroke([30, 30, 40, 40]))
    const r2 = commitStroke(r1.book, 'p1', 'd1', 'd2', stroke([50, 50], 1.2, '#2f6fd6'))
    const b = recolourDoodle('p1', 'd1', '#c0392b')(r2.book)
    expect(doodleOf(b, 'd1').strokes.map((s) => s.color)).toEqual(['#c0392b', '#c0392b'])
    expect(recolourDoodle('p1', 'd1', '#c0392b')(b)).toBe(b)
    expect(recolourDoodle('p1', 't1', '#c0392b')(b)).toBe(b)
    expect(recolourDoodle('p9', 'd1', '#c0392b')(b)).toBe(b)
  })
})

describe('doodleFromStrokes', () => {
  // three collinear points: simplify drops the middle one unless told not to
  const strokes: StrokeMm[] = [{ color: '#c0392b', widthMm: 1.2, pts: [10, 10, 20, 10, 30, 10] }]
  it('simplifies by default', () => {
    expect(doodleFromStrokes('d', strokes).strokes[0].pts).toHaveLength(4)
  })
  it('keeps every point with simplify: false', () => {
    expect(doodleFromStrokes('d', strokes, { simplify: false }).strokes[0].pts).toHaveLength(6)
  })
})
