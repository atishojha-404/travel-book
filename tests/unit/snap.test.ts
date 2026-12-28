import { describe, expect, it } from 'vitest'
import { pinCorner, type Corner } from '../../src/core/corner'
import { rotatedBounds } from '../../src/core/layout/diary'
import type { Box } from '../../src/core/model'
import { CATCH_MM, catchMm, startMove, startResize, type Paper } from '../../src/core/snap'

const PAPER: Paper = { trim: { w: 200, h: 200 }, safe: { x: 15, y: 5, w: 180, h: 190 }, bleed: null }
const box = (x: number, y: number, w = 40, h = 30): Box => ({ x, y, w, h })
const TOL = 2

describe('the catch', () => {
  it('is the same on the screen at any zoom, and never wide on the page', () => {
    expect(catchMm(6)).toBe(1); expect(catchMm(12)).toBe(0.5); expect(catchMm(1)).toBe(CATCH_MM)
  })
})

describe('moving', () => {
  const move = (start: Box, others: Box[], dx: number, dy: number, paper = PAPER) => startMove(start, others, paper, TOL)(dx, dy)

  it('catches an edge on the edge of another thing, and draws a line along both', () => {
    const r = move(box(100, 100), [box(60, 20)], -38.7, 0)
    expect(100 + r.dx).toBeCloseTo(60, 6)
    expect(r.dy).toBe(0)
    expect(r.marks.lines).toContainEqual({ axis: 'x', at: 60, from: 20, to: 130 })
  })
  it('catches edges on edges only, and middles on middles', () => {
    expect(100 + move(box(100, 100), [box(60, 20, 20, 30)], -28.8, 0).dx).toBeCloseTo(71.2, 6) // its edge near the middle at 70
    expect(120 + move(box(100, 100), [box(31, 20, 60, 30)], -58, 0).dx).toBeCloseTo(61, 6)
  })
  it('catches on the page and its safe area, the middle of the page by an edge too', () => {
    const at = (dx: number) => 53 + move(box(53, 100), [], dx, 0).dx
    expect(at(-52)).toBeCloseTo(0, 6); expect(at(-39)).toBeCloseTo(15, 6)
    expect(at(26)).toBeCloseTo(80, 6) // its middle on the page's
    expect(at(48.5)).toBeCloseTo(100, 6) // its edge on the page's middle
    expect(at(33)).toBeCloseTo(85, 6) // its middle on the safe area's
    expect(at(20)).toBe(73)
  })
  it('catches on the bleed line only what may fill the page', () => {
    expect(move(box(10, 100), [], -12.6, 0).dx).toBe(-12.6)
    expect(10 + move(box(10, 100), [], -12.6, 0, { ...PAPER, bleed: 3 }).dx).toBeCloseTo(-3, 6)
  })
  it('lets something that is on a line be moved by a little, and holds it there once it has been away', () => {
    const m = startMove(box(60, 100), [box(60, 20)], PAPER, TOL)
    for (const d of [0.2, 0.5, 1, 1.9]) expect(m(d, 0).dx).toBe(d)
    expect(m(0.4, 30).dx).toBe(0) // pulled straight down by a shaky hand: still in the column
    expect(m(0.4, 0).dx).toBe(0)
  })
  it('a thing nearly on a line is caught when it comes nearer, not when it goes away', () => {
    expect(move(box(61, 100), [box(60, 20)], -0.7, 0).dx).toBeCloseTo(-1, 6)
    expect(move(box(61, 100), [box(60, 20)], -0.3, 0).dx).toBe(-0.3)
    expect(move(box(61, 100), [box(60, 20)], 0.4, 0).dx).toBe(0.4)
  })
  it('leaves free places between lines, however many there are', () => {
    const others = Array.from({ length: 60 }, (_, i) => box(20 + i * 2.1, 10 + i, 7, 7))
    const m = startMove(box(30, 150), others, PAPER, TOL)
    let free = 0
    for (let d = 10; d < 100; d += 0.1) if (m(d, 0).dx === d) free++
    expect(free / 900).toBeGreaterThan(0.25)
  })
  it('ignores the sides of things that are off the page', () => {
    expect(move(box(30, 100), [box(-20, 20, 50)], -49.2, 0).dx).toBe(-49.2)
  })
  it('stands in the middle between two neighbours, and shows both distances', () => {
    const others = [box(20, 101, 30, 28), box(153, 99, 30, 33)]
    const r = move(box(60, 100, 20, 30), others, 32, 0)
    expect(60 + r.dx).toBeCloseTo(91.5, 6)
    expect(r.marks.gaps.map((g) => [g.from, g.to])).toEqual([[50, 91.5], [111.5, 153]])
  })
  it('repeats the distance of the two beside it, on either side', () => {
    const row = [box(17, 100, 30, 30), box(54, 100, 30, 30)] // 7 apart
    const right = move(box(120, 101, 33, 30), row, -28, 0)
    expect(120 + right.dx).toBeCloseTo(91, 6)
    expect(right.marks.gaps).toHaveLength(2)
    const left = move(box(20, 101, 20, 30), [box(67, 100, 30, 30), box(104, 100, 30, 30)], 19, 0)
    expect(20 + left.dx).toBeCloseTo(40, 6)
  })
  it('takes no distance from things that are not beside it', () => {
    expect(move(box(60, 10, 20, 30), [box(20, 101, 30, 28), box(153, 99, 30, 33)], 32, 0).dx).toBe(32)
  })
  it('works the same down the page', () => {
    const r = move(box(100, 100), [box(20, 40)], 0, -58.9)
    expect(100 + r.dy).toBeCloseTo(40, 6)
    expect(r.marks.lines).toContainEqual({ axis: 'y', at: 40, from: 20, to: 140 })
  })
})

describe('resizing', () => {
  const drag = (start: Box, rotation: number, corner: Corner, others: Box[], w: number, h: number, shape: ((w: number) => { w: number; h: number }) | null = null) => {
    const raw = pinCorner(start, rotation, corner, w, h)
    return startResize(start, rotation, corner, others, PAPER, TOL, 3)(raw, shape)
  }
  it('catches each moving side by itself, and leaves the far corner', () => {
    const r = drag(box(40, 40), 0, 'se', [box(121, 20, 30, 10), box(150, 111, 30, 20)], 80, 72.1)
    expect(r.box).toEqual({ x: 40, y: 40, w: 81, h: 71 })
    expect(r.marks.lines.map((l) => [l.axis, l.at])).toEqual([['x', 121], ['y', 111]])
    const nw = drag(box(100, 100), 0, 'nw', [box(61, 20, 30, 10)], 80, 50.5)
    expect(nw.box.x).toBeCloseTo(61, 6); expect(nw.box.x + nw.box.w).toBeCloseTo(140, 6); expect(nw.box.y).toBeCloseTo(79.5, 6)
  })
  it('keeps the shape when it has to, on the nearer line', () => {
    const start = box(40, 45, 40, 30), r = drag(start, 0, 'se', [box(121, 20, 30, 10)], 80, 60, (w) => ({ w, h: w * 0.75 }))
    expect(r.box.w).toBeCloseTo(81, 6); expect(r.box.h).toBeCloseTo(60.75, 6)
  })
  it.each([90, -90, 180])('by what is seen when it is turned by %i', (turn) => {
    for (const corner of ['nw', 'ne', 'sw', 'se'] as const) {
      const start = box(80, 80, 40, 30), raw = pinCorner(start, turn, corner, 60, 50), seen = rotatedBounds(raw, turn)
      const moved = rotatedBounds(start, turn)
      const forth = seen.x + seen.w / 2 > moved.x + moved.w / 2, side = forth ? seen.x + seen.w : seen.x
      const line = side + 0.8
      const r = startResize(start, turn, corner, [box(forth ? line - 30 : line, 5, 30, 3)], PAPER, TOL, 3)(raw, null)
      const got = rotatedBounds(r.box, turn)
      expect(forth ? got.x + got.w : got.x).toBeCloseTo(line, 6)
    }
  })
  it('a thing turned a little meets the line with the corner that is furthest out', () => {
    for (const turn of [8, -8, 30, -160]) for (const corner of ['nw', 'ne', 'sw', 'se'] as const) for (const shape of [null, (w: number) => ({ w, h: w * 0.75 })]) {
      const start = box(80, 80, 40, 30), raw = pinCorner(start, turn, corner, 60, 45), seen = rotatedBounds(raw, turn), was = rotatedBounds(start, turn)
      const forth = seen.x + seen.w - was.x - was.w > was.x - seen.x, line = forth ? seen.x + seen.w + 0.7 : seen.x - 0.7
      const r = startResize(start, turn, corner, [box(forth ? line : line - 4, 2, 4, 1)], PAPER, TOL, 3)(raw, shape)
      const got = rotatedBounds(r.box, turn)
      expect(forth ? got.x + got.w : got.x, `${turn} ${corner}`).toBeCloseTo(line, 3)
      if (shape) expect(r.box.h / r.box.w).toBeCloseTo(0.75, 6)
    }
  })
  it('can be made a little larger or smaller from a line it is on', () => {
    const start = box(40, 40, 60, 30) // its right side on the page's middle
    expect(drag(start, 0, 'se', [], 60.4, 30.3).box).toEqual({ x: 40, y: 40, w: 60.4, h: 30.3 })
  })
  it('makes the distance to the next thing that on its other side', () => {
    const r = drag(box(57, 100, 30, 30), 0, 'se', [box(17, 100, 30, 30), box(140, 100, 30, 30)], 72, 44)
    expect(57 + r.box.w).toBeCloseTo(130, 6)
    expect(r.marks.gaps).toHaveLength(2)
  })
  it('never takes the corner further from where the hand has it than the catch, for flat and for turned things', () => {
    // From a fixed seed: things of every shape, turned or not, beside others.
    let seed = 7
    const rnd = (lo: number, hi: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return lo + (seed / 2 ** 32) * (hi - lo) }
    let held = 0
    for (let n = 0; n < 20000; n++) {
      const start = box(rnd(20, 120), rnd(20, 120), rnd(20, 110), rnd(3, n % 2 ? 9 : 60)), turn = n % 3 ? rnd(-180, 180) : 0
      const corner = (['nw', 'ne', 'sw', 'se'] as const)[n % 4], shape = n % 5 < 3 ? (w: number) => ({ w, h: (w * start.h) / start.w }) : null
      const w = start.w * rnd(0.6, 1.5), raw = pinCorner(start, turn, corner, w, shape ? shape(w).h : start.h * rnd(0.6, 1.5))
      const others = [box(rnd(0, 150), rnd(0, 190), 50, 8), box(rnd(0, 150), rnd(0, 150), 20, 40)]
      const { box: got } = startResize(start, turn, corner, others, PAPER, TOL, 3)(raw, shape)
      // The other corner stays, so the corner goes as far as the two sides change.
      expect(Math.hypot(got.w - raw.w, got.h - raw.h), `${n}`).toBeLessThanOrEqual(TOL + 1e-9)
      if (got !== raw) held++
    }
    expect(held).toBeGreaterThan(1000)
  })
  it('a flat thing that keeps its shape grows with the hand beside a line along it', () => {
    const start = box(20, 60, 100, 6), shape = (w: number) => ({ w, h: w * 0.06 }), resize = startResize(start, 0, 'se', [box(20, 69, 120, 60)], PAPER, TOL, 3)
    const widths = Array.from({ length: 56 }, (_, i) => resize({ ...start, ...shape(100 + i) }, shape).box.w)
    widths.forEach((w, i) => expect(Math.abs(w - 100 - i), `${i}`).toBeLessThanOrEqual(TOL))
    expect(new Set(widths).size).toBeGreaterThan(45)
  })
  it('never makes a thing smaller than it may be', () => {
    const r = drag(box(40, 40), 0, 'se', [box(42, 20, 30, 10)], 3, 30)
    expect(r.box.w).toBeGreaterThanOrEqual(3)
  })
})
