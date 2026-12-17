import { describe, expect, it } from 'vitest'
import { FILTER_IDS } from '../../src/core/model'
import { BRIGHTEN_EXPONENT, BRIGHTEN_TABLE, FILTERS, FILTER_LABEL, applyBrighten, applyMatrix, matrixValues } from '../../src/core/filters'

const px = (r: number, g: number, b: number, a = 255) => new Uint8ClampedArray([r, g, b, a])

describe('filters', () => {
  it('bw maps (200,100,50) to its Rec. 709 grey', () => {
    const d = px(200, 100, 50)
    applyMatrix(d, FILTERS.bw)
    const g = Math.round(0.2126 * 200 + 0.7152 * 100 + 0.0722 * 50)
    for (let i = 0; i < 3; i++) expect(Math.abs(d[i] - g)).toBeLessThanOrEqual(1)
  })
  it('sepia matches the classic matrix on (100,150,200)', () => {
    const d = px(100, 150, 200)
    applyMatrix(d, FILTERS.sepia)
    const rows = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]
    rows.forEach((r, i) => {
      const e = Math.min(255, Math.round(r[0] * 100 + r[1] * 150 + r[2] * 200))
      expect(Math.abs(d[i] - e)).toBeLessThanOrEqual(1)
    })
  })
  it('every matrix keeps alpha', () => {
    for (const id of FILTER_IDS) {
      const d = px(30, 120, 220, 77)
      applyMatrix(d, FILTERS[id])
      expect(d[3]).toBe(77)
    }
  })
  it('applyMatrix clamps', () => {
    const d = px(250, 10, 10)
    applyMatrix(d, FILTERS.vivid)
    expect(d[0]).toBeLessThanOrEqual(255)
    expect(d[1]).toBeGreaterThanOrEqual(0)
    expect(d[0]).toBe(255)
    expect(d[1]).toBe(0)
  })
  it('matrixValues has 20 numbers', () => {
    for (const id of FILTER_IDS) {
      const v = matrixValues(FILTERS[id]).split(' ')
      expect(v).toHaveLength(20)
      expect(v.every((s) => Number.isFinite(Number(s)))).toBe(true)
    }
  })
  it('has a label for original and every filter', () => {
    expect(FILTER_LABEL.original).toBe('Original')
    expect(FILTER_LABEL.bw).toBe('Black & white')
    for (const id of FILTER_IDS) expect(FILTER_LABEL[id]).toBeTruthy()
  })
  it('faded lifts blacks and vivid keeps mid-grey', () => {
    const a = px(0, 0, 0)
    applyMatrix(a, FILTERS.faded)
    expect(a[0]).toBeGreaterThan(0)
    const b = px(128, 128, 128)
    applyMatrix(b, FILTERS.vivid)
    expect(Math.abs(b[0] - 128)).toBeLessThanOrEqual(2)
  })
})

describe('brighten', () => {
  it('keeps black and white, lifts the shadows, and only goes up', () => {
    expect(BRIGHTEN_EXPONENT).toBe(0.8)
    expect(BRIGHTEN_TABLE).toHaveLength(256)
    expect(BRIGHTEN_TABLE[0]).toBe(0)
    expect(BRIGHTEN_TABLE[255]).toBe(255)
    expect(BRIGHTEN_TABLE[56]).toBe(Math.round(255 * (56 / 255) ** 0.8))
    expect(BRIGHTEN_TABLE[56]).toBe(76)
    // Never goes down, and never lower than the input. Above the shadows the slope drops below 1, so rounding repeats
    // some values there; in the shadows (slope above 1) every step goes up.
    for (let i = 1; i < 256; i++) expect(BRIGHTEN_TABLE[i]).toBeGreaterThanOrEqual(BRIGHTEN_TABLE[i - 1])
    for (let i = 1; i < 64; i++) expect(BRIGHTEN_TABLE[i]).toBeGreaterThan(BRIGHTEN_TABLE[i - 1])
    for (let i = 0; i < 256; i++) expect(BRIGHTEN_TABLE[i]).toBeGreaterThanOrEqual(i)
  })

  it('applyBrighten changes the colour channels and leaves alpha alone', () => {
    const d = new Uint8ClampedArray([56, 56, 56, 128, 0, 255, 56, 56])
    applyBrighten(d)
    expect([...d]).toEqual([76, 76, 76, 128, 0, 255, 76, 56])
  })
})
