import { describe, expect, it } from 'vitest'
import { layoutCells, layoutsFor, scatterTilt, STRAIGHT, LAYOUT_LABEL, type LayoutId } from '../../src/core/layout/pageLayouts'
import { cellsFor } from '../../src/core/layout/diary'
import type { Box } from '../../src/core/model'

const AREAS: Box[] = [{ x: 10, y: 12, w: 120, h: 180 }, { x: 5, y: 8, w: 200, h: 120 }]
const ids = (n: number) => Array.from({ length: n }, (_, i) => `photo-${i}`)
const COUNTS: Record<LayoutId, number[]> = {
  full: [1], centre: [1], side: [2], stacked: [2], overlap: [2], big2: [3], row3: [3], grid4: [4], big3: [4], grid6: [5, 6], scatter: [1, 2, 3, 4, 5, 6, 7],
}

describe('layoutsFor', () => {
  it('matches the table', () => {
    expect(layoutsFor(0)).toEqual([])
    expect(layoutsFor(1)).toEqual(['full', 'centre', 'scatter'])
    expect(layoutsFor(2)).toEqual(['side', 'stacked', 'overlap', 'scatter'])
    expect(layoutsFor(3)).toEqual(['big2', 'row3', 'scatter'])
    expect(layoutsFor(4)).toEqual(['grid4', 'big3', 'scatter'])
    expect(layoutsFor(5)).toEqual(['grid6', 'scatter'])
    expect(layoutsFor(6)).toEqual(['grid6', 'scatter'])
    expect(layoutsFor(7)).toEqual(['scatter'])
  })
  it('has a label for every layout and marks the straight ones', () => {
    for (const id of Object.keys(COUNTS) as LayoutId[]) expect(LAYOUT_LABEL[id]).toBeTruthy()
    expect([...STRAIGHT].sort()).toEqual(['full', 'grid4', 'grid6'])
  })
})

describe('layoutCells', () => {
  for (const area of AREAS) for (const id of Object.keys(COUNTS) as LayoutId[]) for (const n of COUNTS[id]) {
    it(`${id} gives ${n} cells inside the area (${area.w}x${area.h})`, () => {
      const cells = layoutCells(id, area, n, ids(n))
      expect(cells).toHaveLength(n)
      const tol = id === 'scatter' ? 0.15 : 0
      const ox = area.w * tol + 1e-6, oy = area.h * tol + 1e-6
      for (const { box } of cells) {
        expect(box.x).toBeGreaterThanOrEqual(area.x - ox)
        expect(box.y).toBeGreaterThanOrEqual(area.y - oy)
        expect(box.x + box.w).toBeLessThanOrEqual(area.x + area.w + ox)
        expect(box.y + box.h).toBeLessThanOrEqual(area.y + area.h + oy)
      }
    })
  }
  it('rotates only overlap and scatter', () => {
    const a = AREAS[0]
    expect(layoutCells('overlap', a, 2, ids(2)).map(c => c.rotation)).toEqual([-4, 5])
    expect(layoutCells('scatter', a, 3, ids(3)).every(c => Math.abs(c.rotation ?? 0) >= 3)).toBe(true)
    expect(layoutCells('grid6', a, 6, ids(6)).every(c => c.rotation === undefined)).toBe(true)
  })
  it('big2 equals cellsFor(3)', () => {
    for (const a of AREAS) expect(layoutCells('big2', a, 3, ids(3)).map(c => c.box)).toEqual(cellsFor(3, a))
  })
  it('centre is 70% and centred; full is the area', () => {
    const a = AREAS[0]
    expect(layoutCells('full', a, 1, ids(1))[0].box).toEqual(a)
    const c = layoutCells('centre', a, 1, ids(1))[0].box
    expect(c.w).toBeCloseTo(a.w * 0.7); expect(c.h).toBeCloseTo(a.h * 0.7)
    expect(c.x + c.w / 2).toBeCloseTo(a.x + a.w / 2); expect(c.y + c.h / 2).toBeCloseTo(a.y + a.h / 2)
  })
  it('big3 is a 60% top cell over three equal cells', () => {
    const a = AREAS[0]
    const [top, ...rest] = layoutCells('big3', a, 4, ids(4)).map(c => c.box)
    expect(top.h).toBeCloseTo(a.h * 0.6)
    expect(rest.every(b => Math.abs(b.w - a.w / 3) < 1e-9 && Math.abs(b.y - (a.y + a.h * 0.6)) < 1e-9)).toBe(true)
  })
  it('grid6 is 2x3 on portrait and 3x2 on landscape; 5 uses the first 5 cells', () => {
    const xs = (a: Box) => new Set(layoutCells('grid6', a, 6, ids(6)).map(c => c.box.x)).size
    expect(xs(AREAS[0])).toBe(2)
    expect(xs(AREAS[1])).toBe(3)
    expect(layoutCells('grid6', AREAS[0], 5, ids(5)).map(c => c.box)).toEqual(layoutCells('grid6', AREAS[0], 6, ids(6)).slice(0, 5).map(c => c.box))
  })
  it('scatter is stable for the same ids', () => {
    const a = AREAS[0]
    expect(layoutCells('scatter', a, 5, ids(5))).toEqual(layoutCells('scatter', a, 5, ids(5)))
  })
})

describe('scatterTilt', () => {
  it('is stable, within 3..8 degrees, and has both signs', () => {
    const t = Array.from({ length: 20 }, (_, i) => scatterTilt(`id-${i}`))
    expect(t).toEqual(Array.from({ length: 20 }, (_, i) => scatterTilt(`id-${i}`)))
    for (const x of t) { expect(Math.abs(x)).toBeGreaterThanOrEqual(3); expect(Math.abs(x)).toBeLessThanOrEqual(8) }
    expect(t.some(x => x > 0)).toBe(true); expect(t.some(x => x < 0)).toBe(true)
  })
})
