import { describe, expect, it } from 'vitest'
import { bookAt, coversWords, layoutOf, placeAt } from '../../src/ui/landing/useBookScroll'

const middles = [400, 1100, 1700, 2600, 3300, 4000, 4800]
describe('where the book stands for a place on the page', () => {
  it('is at a step where that step is in the middle', () => { expect(middles.map((m) => bookAt(m, middles))).toEqual([0, 1, 2, 3, 4, 5, 6]) })
  it('goes evenly from one to the next, however tall they are', () => { expect([bookAt(750, middles), bookAt(2150, middles), bookAt(2825, middles)]).toEqual([0.5, 2.5, 3 + 225 / 700]) })
  it('stays at its ends', () => { expect([bookAt(-50, middles), bookAt(9999, middles)]).toEqual([0, 6]) })
  it('does without steps', () => { expect([bookAt(10, []), bookAt(10, [5]), bookAt(NaN, middles)]).toEqual([0, 0, 0]) })
})
describe('the place on the page for where the book stands', () => {
  it('is the way back', () => { for (const c of [400, 750, 2150, 4800]) expect(placeAt(bookAt(c, middles), middles)).toBeCloseTo(c, 6) })
})
describe('where the book has its place', () => {
  const at = (w: number, h: number, rem = 16) => layoutOf({ w, h, header: rem === 16 ? 57 : 100, rem }) // large words wrap the bar
  it('is beside the words, or above them where they would get too narrow', () => {
    expect([at(1280, 800), at(768, 1024), at(844, 390), at(568, 320)]).toEqual(['beside', 'beside', 'beside', 'beside'])
    expect([at(390, 844), at(320, 568)]).toEqual(['above', 'above'])
  })
  it('is above each step where the window is narrow and low, as when much enlarged', () => { expect([at(320, 180), at(427, 240), at(390, 844, 32)]).toEqual(['apart', 'apart', 'apart']) })
})
describe('a book above the words', () => {
  it('stays there only where it leaves them room', () => {
    expect(coversWords({ w: 390, h: 844, header: 57, rem: 16 })).toBe(false)
    expect(coversWords({ w: 320, h: 568, header: 57, rem: 16 })).toBe(false)
    expect(coversWords({ w: 390, h: 520, header: 57, rem: 16 })).toBe(true)
    expect(coversWords({ w: 390, h: 844, header: 100, rem: 32 })).toBe(true)
  })
})
