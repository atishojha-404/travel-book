import { describe, expect, it } from 'vitest'
import { bookAt, coversWords } from '../../src/ui/landing/useBookScroll'

const middles = [400, 1100, 1700, 2600, 3300, 4000, 4800]
describe('where the book stands for a place on the page', () => {
  it('is at a step where that step is in the middle', () => { expect(middles.map((m) => bookAt(m, middles))).toEqual([0, 1, 2, 3, 4, 5, 6]) })
  it('goes evenly from one to the next, however tall they are', () => { expect([bookAt(750, middles), bookAt(2150, middles), bookAt(2825, middles)]).toEqual([0.5, 2.5, 3 + 225 / 700]) })
  it('stays at its ends', () => { expect([bookAt(-50, middles), bookAt(9999, middles)]).toEqual([0, 6]) })
  it('does without steps', () => { expect([bookAt(10, []), bookAt(10, [5]), bookAt(NaN, middles)]).toEqual([0, 0, 0]) })
})
describe('a book above the words', () => {
  it('stays there only where it leaves them room', () => {
    expect(coversWords({ w: 390, h: 844, header: 57, rem: 16 })).toBe(false)
    expect(coversWords({ w: 320, h: 568, header: 57, rem: 16 })).toBe(false)
    expect(coversWords({ w: 390, h: 520, header: 57, rem: 16 })).toBe(true)
    expect(coversWords({ w: 390, h: 844, header: 100, rem: 32 })).toBe(true)
  })
})
