import { describe, expect, it } from 'vitest'
import { clampZoom, handleOut, rotateSide, settle, swipeOf } from '../../src/ui/Editor/gestures'

describe('gestures', () => {
  it('a swipe is long, or short and quick, and more along than down', () => {
    expect(swipeOf(-80, 10, 300)).toBe(1)
    expect(swipeOf(80, 10, 300)).toBe(-1)
    expect(swipeOf(-35, 5, 60)).toBe(1)
    expect(swipeOf(-35, 5, 400)).toBeNull()
    expect(swipeOf(-20, 0, 10)).toBeNull()
    expect(swipeOf(-80, 60, 300)).toBeNull()
  })
  it('a turn settles on the quarters when it is near one', () => {
    expect([2, -2.5, 87, 92.9, 178, -178].map(settle)).toEqual([0, 0, 90, 90, 180, 180])
    expect([4, 86, -94].map(settle)).toEqual([4, 86, -94])
  })
  it('handles move out of a small thing, to leave its middle to be dragged', () => {
    expect([200, 88, 60, 20].map(handleOut)).toEqual([0, 0, 14, 22])
  })
  it('zoom stays between Fit and four times', () => {
    expect([0.4, 1, 2.5, 9].map(clampZoom)).toEqual([1, 1, 2.5, 4])
  })
  it('the rotate handle goes under what is at the top of the page, whichever way up it is', () => {
    const trim = { w: 200, h: 200 }
    expect(rotateSide({ x: 80, y: 80, w: 40, h: 40 }, 0, 2, trim, 40)).toBe('top')
    expect(rotateSide({ x: 80, y: 2, w: 40, h: 40 }, 0, 2, trim, 40)).toBe('bottom')
    expect(rotateSide({ x: 80, y: 158, w: 40, h: 40 }, 180, 2, trim, 40)).toBe('bottom')
    expect(rotateSide({ x: 0, y: 0, w: 200, h: 200 }, 0, 2, trim, 40)).toBe('top') // off the page on both sides
  })
})
