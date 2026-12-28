import { describe, expect, it } from 'vitest'
import { gapAt, gapBefore, gridFor, mostCols, pagesInRows, placeOf, rowOf, stepIn, usualCols } from '../../src/ui/pagesLayout'

const square = { w: 203, h: 203 }, phone = { width: 374, height: 600 }
const grid = (count = 24, cols = 2) => gridFor(count, square, phone, cols, 44)

describe('the grid of small pages', () => {
  it('has the cover alone on the right, then pairs that touch', () => {
    const g = grid(), at = (i: number) => placeOf(g, i)
    expect(at(0).x).toBe(g.left + g.w)
    expect(at(2).x - at(1).x).toBe(g.w)
    expect(at(1).y).toBe(at(0).y)
    expect(at(3).y).toBe(at(0).y + g.rowH)
    expect(at(23).x).toBe(g.left)
    expect(g.rows).toBe(7)
  })
  it('fits the width, in as many columns as leave a tick room', () => {
    for (const width of [304, 374, 700, 1400]) for (let c = 1; c <= mostCols(width); c++) {
      const g = gridFor(40, square, { width, height: 5000 }, c, 44)
      expect(g.w).toBeGreaterThanOrEqual(44)
      expect(placeOf(g, 2 * c - 2).x + g.w).toBeLessThanOrEqual(width)
    }
  })
  it('begins with the largest pages that show the whole book, or with usual ones when it is long', () => {
    expect(usualCols(200, square, { width: 304, height: 380 }, 44)).toBe(2)
    expect(usualCols(200, square, phone, 44)).toBe(2)
    expect(usualCols(200, square, { width: 1400, height: 700 }, 30)).toBeGreaterThan(4)
    const wide = { width: 1400, height: 700 }, cols = usualCols(12, square, wide, 30), g = gridFor(12, square, wide, cols, 30)
    expect(cols).toBeLessThan(6)
    expect(g.height).toBeLessThanOrEqual(700)
    expect(g.w).toBeGreaterThan(110)
  })
  it('a spread is never higher than the room', () => {
    const g = gridFor(8, { w: 210, h: 297 }, { width: 1400, height: 400 }, 1, 30)
    expect(g.h + 30).toBeLessThanOrEqual(400)
  })
  it('tells which pages are in some rows', () => {
    const g = grid()
    expect(pagesInRows(g, 0, 0, 24)).toEqual([0, 3])
    expect(pagesInRows(g, 1, 2, 24)).toEqual([3, 11])
    expect(pagesInRows(g, -3, 99, 24)).toEqual([0, 24])
    for (let i = 0; i < 24; i++) { const r = rowOf(g, i), [a, b] = pagesInRows(g, r, r, 24); expect(i >= a && i < b).toBe(true) }
  })
})

describe('where a drag is', () => {
  it('is at the nearest side of a page', () => {
    const g = grid()
    for (let i = 1; i < 24; i++) {
      const p = placeOf(g, i), y = p.y + g.h / 2
      expect(gapAt(g, 24, p.x + 3, y).index).toBe(i)
      expect(gapAt(g, 24, p.x + g.w - 3, y).index).toBe(i + 1)
    }
  })
  it('keeps to the row the finger is in: after its last page, not before the next row', () => {
    const g = grid(), last = placeOf(g, 2)
    const gap = gapAt(g, 24, last.x + g.w + 5, last.y + 5)
    expect(gap.index).toBe(3)
    expect(gap.y).toBe(last.y)
    expect(gap.x).toBeGreaterThan(last.x + g.w)
    expect(gapBefore(g, 3).y).toBe(placeOf(g, 3).y)
  })
  it('anywhere outside is the nearest there is', () => {
    const g = grid()
    expect(gapAt(g, 24, -50, -50).index).toBe(0)
    expect(gapAt(g, 24, 9999, 9999).index).toBe(24)
  })
})

it('arrow keys go by page and by row, and stop at the ends', () => {
  const g = grid()
  expect(stepIn(g, 5, 'ArrowLeft', 24, 3)).toBe(4)
  expect(stepIn(g, 5, 'ArrowDown', 24, 3)).toBe(9)
  expect(stepIn(g, 1, 'ArrowUp', 24, 3)).toBe(0)
  expect(stepIn(g, 5, 'End', 24, 3)).toBe(23)
  expect(stepIn(g, 5, 'PageDown', 24, 3)).toBe(17)
  expect(stepIn(g, 5, 'x', 24, 3)).toBeNull()
})
