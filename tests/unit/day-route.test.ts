import { describe, expect, it } from 'vitest'
import { dayLeg, dayLegKm, dayMap, distanceLabel } from '../../src/core/layout/dayRoute'
import { ROUTE_COLOURS, haversineKm, type RoutePoint } from '../../src/core/layout/routeMap'

const KM_LAT = 1 / 111.195 // degrees of latitude per km
const p = (day: number, km: number, t: number): RoutePoint => ({ lat: 27 + km * KM_LAT, lon: 86, t, day })
// Days 1, 2 and 4 have points; day 3 has none.
const pts: RoutePoint[] = [p(1, 0, 1), p(1, 1, 2), p(2, 2, 3), p(2, 4, 4), p(4, 5, 5), p(4, 7, 6)]
const box = { x: 100, y: 10, w: 20, h: 20 }

describe('dayLeg', () => {
  it('is the first day\'s points alone', () => {
    expect(dayLeg(pts, 1)).toEqual(pts.slice(0, 2))
  })
  it('starts from the last point of the nearest earlier day with points', () => {
    expect(dayLeg(pts, 2)).toEqual(pts.slice(1, 4))
    expect(dayLeg(pts, 4)).toEqual([pts[3], pts[4], pts[5]])
  })
  it('is empty for a day without points', () => {
    expect(dayLeg(pts, 3)).toEqual([])
  })
})

describe('dayLegKm', () => {
  it('sums the leg, joined from the previous day', () => {
    expect(dayLegKm(pts, 4)).toBeCloseTo(haversineKm(pts[3], pts[4]) + haversineKm(pts[4], pts[5]), 9)
    expect(dayLegKm(pts, 4)).toBeCloseTo(3, 2)
  })
  it('is null for a day without points', () => {
    expect(dayLegKm(pts, 3)).toBeNull()
  })
})

describe('distanceLabel', () => {
  it('is whole km from 10 km, one decimal below, none under 0.1 km', () => {
    expect(distanceLabel(12.4)).toBe('12 km')
    expect(distanceLabel(3.44)).toBe('3.4 km')
    expect(distanceLabel(0.05)).toBeNull()
    expect(distanceLabel(null)).toBeNull()
  })
})

describe('dayMap', () => {
  it('draws the frame, the whole route, the day\'s part and its dot inside the square', () => {
    const el = dayMap(pts, 2, box)!
    expect(el).not.toBeNull()
    expect(el.role).toBe('day-map')
    expect(el.box.x).toBeGreaterThanOrEqual(box.x)
    expect(el.box.y).toBeGreaterThanOrEqual(box.y)
    expect(el.box.x + el.box.w).toBeLessThanOrEqual(box.x + box.w + 1e-9)
    expect(el.box.y + el.box.h).toBeLessThanOrEqual(box.y + box.h + 1e-9)
    const colours = el.strokes.map((s) => s.color)
    expect(colours.slice(0, 2)).toEqual(['#b5b5b5', '#b5b5b5'])
    expect(colours.slice(-2)).toEqual([ROUTE_COLOURS[1], ROUTE_COLOURS[1]])
    expect(colours).toEqual(['#b5b5b5', '#b5b5b5', ROUTE_COLOURS[1], ROUTE_COLOURS[1]])
    const widths = el.strokes.map((s) => s.width * Math.max(el.box.w, el.box.h))
    widths.forEach((w, i) => expect(w).toBeCloseTo([0.3, 0.4, 0.9, 1.6][i], 4))
    for (const s of el.strokes) {
      for (let i = 0; i < s.pts.length; i += 2) {
        const x = el.box.x + s.pts[i] * el.box.w, y = el.box.y + s.pts[i + 1] * el.box.h
        expect(x).toBeGreaterThanOrEqual(box.x - 1e-6); expect(x).toBeLessThanOrEqual(box.x + box.w + 1e-6)
        expect(y).toBeGreaterThanOrEqual(box.y - 1e-6); expect(y).toBeLessThanOrEqual(box.y + box.h + 1e-6)
      }
    }
    // The whole route (a straight line here) is simplified to its ends; the day's part is day 2 joined from day 1's
    // last, every point kept; the dot is day 2's first.
    expect(el.strokes[1].pts).toHaveLength(2 * 2)
    expect(el.strokes[2].pts).toHaveLength(3 * 2)
    expect(el.strokes[3].pts).toHaveLength(2)
    expect(el.strokes[3].pts).toEqual(el.strokes[2].pts.slice(2, 4))
  })

  it('simplifies the faint whole route at 0.05 mm but keeps every point of the day\'s part', () => {
    // An L: 100 points north (day 1) then 100 east (day 2), each with a wiggle far under 0.05 mm on the map.
    const KM_LON = KM_LAT / Math.cos(27 * Math.PI / 180)
    const wig = (i: number) => (i % 2 ? 1 : -1) * 0.0005 // km; the L is about 10 km across 17 mm
    const L: RoutePoint[] = [
      ...Array.from({ length: 100 }, (_, i) => ({ lat: 27 + (i * 0.1) * KM_LAT, lon: 86 + wig(i) * KM_LON, t: i, day: 1 })),
      ...Array.from({ length: 100 }, (_, i) => ({ lat: 27 + (9.9 + wig(i)) * KM_LAT, lon: 86 + ((i + 1) * 0.1) * KM_LON, t: 100 + i, day: 2 })),
    ]
    const el = dayMap(L, 2, box)!
    const whole = el.strokes[1].pts.length / 2
    expect(whole).toBeGreaterThanOrEqual(3) // the corner stays
    expect(whole).toBeLessThanOrEqual(6)
    expect(el.strokes[2].pts).toHaveLength(101 * 2)
  })

  it('skips the usable-route check when the caller says the route is usable', () => {
    const near = [p(1, 0, 1), p(1, 0.05, 2), p(2, 0.08, 3)]
    expect(dayMap(near, 1, box, true)).not.toBeNull()
    expect(dayMap(near, 1, box, false)).toBeNull()
  })

  it('is null for a day without points or an unusable route', () => {
    expect(dayMap(pts, 3, box)).toBeNull()
    const near = [p(1, 0, 1), p(1, 0.05, 2), p(2, 0.08, 3)]
    expect(dayMap(near, 1, box)).toBeNull()
  })
})
