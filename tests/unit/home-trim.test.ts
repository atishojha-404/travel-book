import { describe, expect, it } from 'vitest'
import { haversineKm, routePoints, trimHome, type RoutePoint } from '../../src/core/layout/routeMap'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'

const PUNE: [number, number] = [18.52, 73.86]
const GOA: [number, number] = [15.5, 73.83]
const DELHI: [number, number] = [28.61, 77.21]
const KM_LAT = 1 / 111.195

let seq = 0
const item = (takenAt: string, gps: [number, number]): MediaItem => {
  const id = `h${seq++}`
  return { id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 400, height: 300, gps }
}
const bookOf = (items: MediaItem[]): Book => ({ ...newBook('Trip', 'Me'), picks: items.map((i) => i.id) })
/** Local time on a November 2024 day. */
const at = (day: number, h: number, m = 0) =>
  `2024-11-${String(day).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
const near = (c: [number, number], km: number): [number, number] => [c[0] + km * KM_LAT, c[1]]
const run = (items: MediaItem[]) => routePoints(bookOf(items), items)
const homeKm = (ps: RoutePoint[], home: [number, number]) => ps.map((p) => haversineKm(p, { lat: home[0], lon: home[1] }))

/** Pune -> Goa by road over 6 days; home photos on day 1 morning and day 6 evening. */
const roadTrip = () => [
  item(at(1, 8), PUNE), item(at(1, 10), near(PUNE, 2)),
  item(at(2, 14), [16.5, 73.9]), item(at(3, 12), GOA), item(at(4, 12), near(GOA, 3)),
  item(at(5, 12), [16.5, 73.9]),
  item(at(6, 16), near(PUNE, 1)), item(at(6, 18), PUNE),
]

describe('home trim', () => {
  it('leaves the road journey from and to home off, keeping each point\'s day', () => {
    const items = roadTrip()
    const pts = run(items)
    expect(pts.length).toBe(4)
    expect(Math.min(...homeKm(pts, PUNE))).toBeGreaterThan(30)
    expect(pts.map((p) => p.day)).toEqual([2, 3, 4, 5])
  })

  it('leaves a one-way trip untouched', () => {
    const items = [item(at(1, 8), PUNE), item(at(1, 10), near(PUNE, 2)), item(at(2, 14), [16.5, 73.9]), item(at(3, 12), GOA)]
    expect(run(items).length).toBe(4)
  })

  it('leaves a flown round trip untouched', () => {
    const items = [
      item(at(1, 8), DELHI), item(at(1, 12), near(DELHI, 1)),
      item(at(2, 12), GOA), item(at(3, 12), near(GOA, 2)), item(at(4, 12), near(GOA, 4)),
      item(at(5, 12), near(DELHI, 2)), item(at(5, 13), DELHI),
    ]
    const pts = run(items)
    expect(Math.max(...homeKm(pts, DELHI))).toBeGreaterThan(1000)
    expect(Math.min(...homeKm(pts, DELHI))).toBeGreaterThan(1000)
    expect(pts.length).toBe(3)
  })

  it('leaves a loop trek that never reaches 100 km untouched', () => {
    const items = [item(at(1, 8), PUNE), item(at(2, 8), near(PUNE, 20)), item(at(3, 8), near(PUNE, 40)), item(at(4, 8), near(PUNE, 25)), item(at(5, 8), PUNE)]
    expect(run(items).length).toBe(5)
  })

  it('keeps a home photo on a middle day of a long trip', () => {
    const items = [
      item(at(1, 8), PUNE), item(at(2, 14), [16.5, 73.9]), item(at(3, 12), GOA), item(at(4, 12), [16.2, 73.9]),
      item(at(5, 12), PUNE),
      item(at(6, 12), [17, 74]), item(at(7, 12), GOA), item(at(8, 12), [16.5, 73.9]),
      item(at(9, 12), near(PUNE, 1)), item(at(10, 16), PUNE),
    ]
    const pts = run(items)
    expect(pts.some((p) => p.day === 5 && haversineKm(p, { lat: PUNE[0], lon: PUNE[1] }) < 1)).toBe(true)
    expect(pts.length).toBe(7)
  })

  it('trims home points at exactly 48 h and keeps them 1 ms later (start and end)', () => {
    const t0 = Date.parse(at(1, 8))
    const away = (t: number, lat: number): RoutePoint => ({ lat, lon: 73.9, t, day: 1 })
    const home = (t: number): RoutePoint => ({ lat: PUNE[0], lon: PUNE[1], t, day: 1 })
    const tN = Date.parse(at(8, 8))
    const H48 = 48 * 3_600_000
    const cleaned = [home(t0), home(t0 + H48), home(t0 + H48 + 1), away(t0 + 4 * 86_400_000, 16.5), home(tN - H48 - 1), home(tN - H48), home(tN)]
    const out = trimHome(cleaned, cleaned)
    expect(out.map((p) => p.t)).toEqual([t0 + H48 + 1, t0 + 4 * 86_400_000, tN - H48 - 1])
  })

  it('returns the untrimmed segment when trimming would leave too little', () => {
    const t = (d: number) => Date.parse(at(d, 8))
    const p = (d: number, c: [number, number]): RoutePoint => ({ lat: c[0], lon: c[1], t: t(d), day: d })
    const cleaned = [p(1, PUNE), p(2, GOA), p(3, PUNE)]
    // A kept segment made only of home points inside the window: trimming would leave nothing.
    const kept = [p(1, PUNE), p(1, near(PUNE, 0.05))]
    expect(trimHome(cleaned, kept)).toBe(kept)
  })
})
