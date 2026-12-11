import { describe, expect, it } from 'vitest'
import type { FrameId } from '../../src/core/model'
import { filmHoles, pictureWindow, pictureWindowBox, pictureWindowHasRoom, roundedRadius } from '../../src/core/style'

const box = { x: 5, y: 6, w: 60, h: 80 }
const win = (frame: FrameId) => pictureWindowBox({ box, frame })

describe('frame geometry', () => {
  it('window boxes for a 60x80 photo', () => {
    for (const f of ['none', 'rounded', 'round'] as const) expect(win(f)).toEqual({ x: 0, y: 0, w: 60, h: 80 })
    expect(win('border')).toEqual({ x: 2.5, y: 2.5, w: 55, h: 75 })
    expect(win('polaroid')).toEqual({ x: 3, y: 3, w: 54, h: 65 })
    const f = win('film')
    expect(f.x).toBeCloseTo(1); expect(f.y).toBeCloseTo(11.2); expect(f.w).toBeCloseTo(58); expect(f.h).toBeCloseTo(57.6)
  })
  it('pictureWindow is the size of the window box', () => {
    for (const f of ['none', 'polaroid', 'border', 'rounded', 'round', 'film'] as const) {
      const w = win(f)
      expect(pictureWindow({ box, frame: f })).toEqual({ w: w.w, h: w.h })
    }
  })
  it('floors tiny framed windows at 1mm', () => {
    const tiny = { x: 0, y: 0, w: 2, h: 2 }
    for (const f of ['polaroid', 'border', 'film'] as const) {
      const w = pictureWindowBox({ box: tiny, frame: f })
      expect(w.w).toBeGreaterThanOrEqual(1); expect(w.h).toBeGreaterThanOrEqual(1)
    }
  })
  it('a window squeezed to nothing by its frame has no room', () => {
    const room = (frame: FrameId, w: number, h: number) => pictureWindowHasRoom({ box: { x: 0, y: 0, w, h }, frame })
    expect(room('polaroid', 60, 80)).toBe(true)
    expect(room('polaroid', 5, 30)).toBe(false) // 5 - 2×3 side
    expect(room('polaroid', 30, 15)).toBe(false) // 15 - 3 top - 12 bottom
    expect(room('polaroid', 6.1, 15.1)).toBe(true)
    expect(room('border', 5, 20)).toBe(false)
    expect(room('border', 5.1, 5.1)).toBe(true)
    expect(room('film', 2, 20)).toBe(false)
    expect(room('film', 3, 3)).toBe(true)
    for (const f of ['none', 'rounded', 'round'] as const) {
      expect(room(f, 3, 3)).toBe(true)
      expect(room(f, 0, 3)).toBe(false)
    }
  })
  it('rounded radius', () => {
    expect(roundedRadius(60, 80)).toBeCloseTo(4.8)
    expect(roundedRadius(200, 200)).toBe(6)
  })
  it('film holes: equal per band, inside bands, not overlapping', () => {
    const w = 60, h = 80, band = 0.14 * h
    const holes = filmHoles(w, h)
    const top = holes.filter((r) => r.y + r.h <= band + 1e-9)
    const bottom = holes.filter((r) => r.y >= h - band - 1e-9)
    expect(top.length).toBeGreaterThan(0)
    expect(top.length).toBe(bottom.length)
    expect(top.length + bottom.length).toBe(holes.length)
    for (const r of holes) {
      expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.w).toBeLessThanOrEqual(w + 1e-9)
    }
    for (const g of [top, bottom]) {
      const s = [...g].sort((a, b) => a.x - b.x)
      for (let i = 1; i < s.length; i++) expect(s[i].x).toBeGreaterThanOrEqual(s[i - 1].x + s[i - 1].w - 1e-9)
    }
  })
  it('film holes are empty when too narrow', () => {
    expect(filmHoles(1, 80)).toEqual([])
  })
})
