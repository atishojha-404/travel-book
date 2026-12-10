import { expect, test } from 'vitest'
import { PAGE_PRESETS, bleedBox, mmToPt, pxForMm, safeBox } from '../../src/core/units'
import { newBook } from '../../src/core/model'

test('mmToPt', () => expect(mmToPt(25.4)).toBeCloseTo(72))
test('pxForMm at 300dpi', () => expect(pxForMm(25.4, 300)).toBe(300))
test('presets', () => {
  expect(PAGE_PRESETS['A4']).toMatchObject({ w: 210, h: 297 })
  expect(PAGE_PRESETS['A4-landscape']).toMatchObject({ w: 297, h: 210 })
  expect(PAGE_PRESETS['A5']).toMatchObject({ w: 148, h: 210 })
  expect(PAGE_PRESETS['A5-landscape']).toMatchObject({ w: 210, h: 148 })
  expect(PAGE_PRESETS['8in'].w).toBeCloseTo(203.2)
  expect(PAGE_PRESETS['10in'].w).toBeCloseTo(254)
  expect(PAGE_PRESETS['12in'].w).toBeCloseTo(304.8)
})
test('bleedBox extends trim by bleed', () => {
  const b = newBook('T', 'A')
  expect(bleedBox(b)).toEqual({ x: -3, y: -3, w: b.trim.w + 6, h: b.trim.h + 6 })
})
test('gutter on right page is left edge', () => {
  const b = newBook('T', 'A')
  expect(safeBox(b, 'right')).toEqual({ x: 15, y: 5, w: b.trim.w - 20, h: b.trim.h - 10 })
})
test('gutter on left page is right edge', () => {
  const b = newBook('T', 'A')
  expect(safeBox(b, 'left')).toEqual({ x: 5, y: 5, w: b.trim.w - 20, h: b.trim.h - 10 })
})
