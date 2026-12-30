// How the book on the landing page opens and turns, from one number.
import { describe, expect, it } from 'vitest'
import { LAST, LEAVES, bookShift, facesNear, leafLift, leafTurn, piles } from '../../src/ui/landing/turning'

const leaves = Array.from({ length: LEAVES }, (_, n) => n)
const places = Array.from({ length: 1201 }, (_, i) => (i / 1200) * LAST)
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 9)

describe('the turning of the leaves', () => {
  it('begins closed with the front up and ends closed with the back up', () => {
    for (const n of leaves) { near(leafTurn(0, n), 0); near(leafTurn(LAST, n), -180) }
  })
  it('lies open at every step, with the two pages of that step up', () => {
    for (let at = 0; at <= LAST; at++) {
      const turned = leaves.map((n) => leafTurn(at, n))
      expect(turned.map((t) => Math.round(t))).toEqual(leaves.map((n) => (n < at ? -180 : 0)).map((t) => t + 0))
      const tops = (side: number) => leaves.filter((n) => Math.round(turned[n]) === side).sort((a, b) => leafLift(at, b) - leafLift(at, a))[0]
      if (at > 0 && at < LAST) expect([tops(-180) * 2 + 1, tops(0) * 2]).toEqual([2 * at - 1, 2 * at])
    }
  })
  it('never goes back on the way', () => {
    for (const n of leaves) for (let i = 1; i < places.length; i++) expect(leafTurn(places[i], n)).toBeLessThanOrEqual(leafTurn(places[i - 1], n))
  })
  it('turns one leaf at a time', () => {
    for (const at of places) expect(leaves.filter((n) => leafTurn(at, n) < 0 && leafTurn(at, n) > -180).length).toBeLessThanOrEqual(1)
  })
  it('never puts two leaves of one side at one height', () => {
    for (const at of places) for (const side of [0, -180]) {
      const lifts = leaves.filter((n) => leafTurn(at, n) === side).map((n) => leafLift(at, n))
      expect(new Set(lifts).size).toBe(lifts.length)
    }
  })
  it('draws every leaf that is on its way or on top', () => {
    for (const at of places) {
      const drawn = facesNear(at)
      for (const n of leaves) if (leafTurn(at, n) < 0 && leafTurn(at, n) > -180) expect(drawn).toContain(n)
      for (const side of [0, -180]) {
        const top = leaves.filter((n) => leafTurn(at, n) === side).sort((a, b) => leafLift(at, b) - leafLift(at, a))[0]
        if (top !== undefined) expect(drawn).toContain(top)
      }
    }
  })
  it('is as thick as the leaves that lie on each side', () => { expect([0, 2, LAST].map(piles)).toEqual([{ right: 6, left: 0 }, { right: 4, left: 2 }, { right: 0, left: 6 }]) })
  it('keeps the book in the middle', () => { near(bookShift(0), -0.5); near(bookShift(1), 0); near(bookShift(3.4), 0); near(bookShift(LAST), 0.5) })
  it('stays at an end outside of its way', () => {
    for (const [odd, end] of [[-3, 0], [99, LAST], [NaN, 0]]) {
      expect(leaves.map((n) => leafTurn(odd, n))).toEqual(leaves.map((n) => leafTurn(end, n)))
      expect([bookShift(odd), facesNear(odd)]).toEqual([bookShift(end), facesNear(end)])
    }
  })
})
