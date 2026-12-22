import { describe, expect, it } from 'vitest'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { haversineKm, homeTrimmed, routePoints, trimHome, type RoutePoint } from '../../src/core/layout/routeMap'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { setKeepHome } from '../../src/core/ops'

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
/** The same route with the home trim switched off. */
const runUntrimmed = (items: MediaItem[]) => routePoints(bookOf(items), items, false)
const homeKm = (ps: RoutePoint[], home: [number, number]) => ps.map((p) => haversineKm(p, { lat: home[0], lon: home[1] }))

/** Pune -> Goa by road over 6 days; home photos on day 1 morning and day 6 evening. */
const roadTrip = () => [
  item(at(1, 8), PUNE), item(at(1, 10), near(PUNE, 2)),
  item(at(2, 14), [16.5, 73.9]), item(at(3, 12), GOA), item(at(4, 12), near(GOA, 3)),
  item(at(4, 18), near(GOA, 6)), item(at(5, 8), [16.7, 73.9]), item(at(5, 12), [16.5, 73.9]),
  item(at(6, 16), near(PUNE, 1)), item(at(6, 18), PUNE),
]

describe('home trim', () => {
  it('leaves the road journey from and to home off, keeping each point\'s day', () => {
    const items = roadTrip()
    const pts = run(items)
    expect(pts.length).toBe(6)
    expect(Math.min(...homeKm(pts, PUNE))).toBeGreaterThan(30)
    expect(pts.map((p) => p.day)).toEqual([2, 3, 4, 4, 5, 5])
  })

  it('leaves a one-way trip untouched', () => {
    const items = [item(at(1, 8), PUNE), item(at(1, 10), near(PUNE, 2)), item(at(2, 14), [16.5, 73.9]), item(at(3, 12), GOA)]
    expect(run(items)).toEqual(runUntrimmed(items))
    expect(run(items).length).toBe(4)
  })

  it('leaves a flown round trip untouched', () => {
    const items = [
      item(at(1, 8), DELHI), item(at(1, 12), near(DELHI, 1)),
      item(at(1, 15), GOA), item(at(2, 12), near(GOA, 2)), item(at(3, 12), near(GOA, 4)),
      item(at(4, 12), near(GOA, 6)), item(at(4, 13), near(GOA, 8)),
      item(at(4, 16), near(DELHI, 2)), item(at(4, 17), DELHI),
    ]
    const pts = run(items)
    expect(pts).toEqual(runUntrimmed(items))
    expect(Math.min(...homeKm(pts, DELHI))).toBeGreaterThan(1000)
    expect(pts.length).toBe(5)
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

  it('leaves a stay with a day trip untouched: home is a place you mostly were not', () => {
    const items = [
      item(at(1, 8), GOA), item(at(1, 12), near(GOA, 1)), item(at(1, 18), near(GOA, 2)),
      item(at(2, 9), near(GOA, 3)), item(at(2, 15), near(GOA, 4)),
      item(at(3, 8), near(GOA, 5)), item(at(3, 12), [14.55, 74.32]), item(at(3, 13), [14.55, 74.325]), item(at(3, 19), near(GOA, 6)),
      item(at(4, 9), near(GOA, 7)), item(at(4, 16), near(GOA, 8)),
      item(at(5, 9), near(GOA, 9)), item(at(5, 12), near(GOA, 10)), item(at(5, 16), GOA),
    ]
    const pts = run(items)
    expect(pts).toEqual(runUntrimmed(items))
    expect(pts.length).toBe(14)
    expect(pts.filter((p) => haversineKm(p, { lat: GOA[0], lon: GOA[1] }) < 30).length).toBe(12)
  })

  it('keeps the destination of a home-heavy flown trip', () => {
    const hourly = (day: number, from: number, n: number, c: [number, number]) =>
      Array.from({ length: n }, (_, k) => item(at(day, from + k), near(c, k * 0.5)))
    const JAIPUR: [number, number] = [26.91, 75.79]
    const KOLKATA: [number, number] = [22.57, 88.36]
    const items = [
      ...hourly(1, 7, 12, DELHI), // 12 at home on day 1, 07:00-18:00
      ...hourly(1, 21, 1, GOA), ...hourly(2, 8, 6, near(GOA, 1)), // Goa, 7 points
      ...hourly(2, 16, 5, JAIPUR), // 5
      ...hourly(2, 23, 1, KOLKATA), ...hourly(3, 0, 4, near(KOLKATA, 1)), // 5
      ...hourly(3, 7, 2, DELHI), // flown home, 2 at home
    ]
    const goa = run(items)
    expect(goa.length).toBe(7)
    expect(Math.min(...homeKm(goa, GOA))).toBeLessThan(30)
    expect(Math.max(...homeKm(goa, GOA))).toBeLessThan(30)
    expect(run(items)).not.toEqual(runUntrimmed(items))
  })

  it('judges the 48 h edge by the camera-corrected time', () => {
    const mk = (offset: number) => {
      const odd = { ...item(at(5, 8), near(PUNE, 0.5)), camera: 'X' }
      const items = [
        item(at(1, 8), PUNE), item(at(2, 14), [16.5, 73.9]), item(at(3, 12), GOA), item(at(4, 12), near(GOA, 3)),
        item(at(4, 18), [16.6, 73.9]), odd, item(at(7, 8), PUNE),
      ]
      const book = { ...bookOf(items), cameraOffsetsMin: { X: offset } }
      return routePoints(book, items)
    }
    const homeKept = (pts: RoutePoint[]) => pts.some((p) => haversineKm(p, { lat: PUNE[0], lon: PUNE[1] }) < 1)
    expect(homeKept(mk(0))).toBe(false) // exactly 48 h before the end: trimmed
    expect(homeKept(mk(-1))).toBe(true) // shifted one minute earlier: outside the window, kept
    expect(homeKept(mk(1))).toBe(false) // shifted later: still in the window
  })

  it('trims home points at exactly 48 h and keeps them 1 ms later (start and end)', () => {
    const t0 = Date.parse(at(1, 8))
    const away = (t: number, lat: number): RoutePoint => ({ lat, lon: 73.9, t, day: 1 })
    const home = (t: number): RoutePoint => ({ lat: PUNE[0], lon: PUNE[1], t, day: 1 })
    const tN = Date.parse(at(8, 8))
    const H48 = 48 * 3_600_000
    const mid = [3, 3.5, 4, 4.5, 5, 5.5, 5.75].map((d, i) => away(t0 + d * 86_400_000, 16.5 + i * 0.1))
    const cleaned = [home(t0), home(t0 + H48), home(t0 + H48 + 1), ...mid, home(tN - H48 - 1), home(tN - H48), home(tN)]
    const out = trimHome(cleaned)
    expect(out.map((p) => p.t)).toEqual([t0 + H48 + 1, ...mid.map((p) => p.t), tN - H48 - 1])
  })

  it('falls back to the untrimmed route when trimming would leave too little', () => {
    // Home in a window, plus two far points within 100 m of each other: the trim leaves nothing usable.
    const items = [
      item(at(1, 8), PUNE), item(at(1, 9), GOA), item(at(1, 10), near(GOA, 0.05)),
      item(at(1, 11), near(GOA, 0.05)), item(at(2, 8), near(GOA, 0.02)), item(at(3, 8), PUNE),
    ]
    const pts = run(items)
    expect(pts).toEqual(runUntrimmed(items))
    expect(pts.length).toBeGreaterThanOrEqual(3)
  })

  it('trimHome returns its input when there is no home', () => {
    const t = (d: number) => Date.parse(at(d, 8))
    const p = (d: number, c: [number, number]): RoutePoint => ({ lat: c[0], lon: c[1], t: t(d), day: d })
    const cleaned = [p(1, PUNE), p(2, GOA)]
    expect(trimHome(cleaned)).toBe(cleaned)
  })
})

describe('keeping home on the maps', () => {
  const placed = (items: MediaItem[], place: (i: MediaItem) => string | undefined, over: Partial<Book> = {}): Book => ({
    ...bookOf(items), ...over,
    photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, ...(place(i) ? { place: place(i) } : {}) })),
  })
  const byLat = (i: MediaItem) => (i.gps![0] > 18 ? 'Pune' : 'Goa')

  it('keepHome keeps every point', () => {
    const items = roadTrip()
    expect(run(items)).toHaveLength(6)
    expect(routePoints({ ...bookOf(items), keepHome: true }, items)).toEqual(runUntrimmed(items))
    expect(runUntrimmed(items)).toHaveLength(10)
  })

  it('setKeepHome sets the flag, removes it, and leaves the book alone when nothing changes', () => {
    const b = newBook('T', 'A')
    const on = setKeepHome(true)(b)
    expect(on.keepHome).toBe(true)
    expect('keepHome' in setKeepHome(false)(on)).toBe(false)
    expect(setKeepHome(false)(b)).toBe(b)
    expect(setKeepHome(true)(on)).toBe(on)
  })

  it('homeTrimmed names the most common place of the photos left off, whatever keepHome says', () => {
    const items = roadTrip()
    expect(homeTrimmed(placed(items, byLat), items)).toEqual({ place: 'Pune' })
    expect(homeTrimmed(placed(items, byLat, { keepHome: true }), items)).toEqual({ place: 'Pune' })
    expect(homeTrimmed(placed(items, (i) => (byLat(i) === 'Goa' ? 'Goa' : undefined)), items)).toEqual({ place: null })
  })

  it('homeTrimmed is null when trimming changes nothing', () => {
    const oneWay = [item(at(1, 8), PUNE), item(at(2, 14), [16.5, 73.9]), item(at(3, 12), GOA)]
    expect(homeTrimmed(bookOf(oneWay), oneWay)).toBeNull()
    expect(homeTrimmed(bookOf([]), [])).toBeNull()
    // The photos at home are dropped, but the flights already left them off the drawn route.
    const flown = [
      item(at(1, 8), DELHI), item(at(1, 12), GOA), item(at(2, 12), near(GOA, 2)), item(at(3, 12), near(GOA, 4)), item(at(3, 16), DELHI),
    ]
    expect(run(flown)).toEqual(runUntrimmed(flown))
    expect(homeTrimmed(bookOf(flown), flown)).toBeNull()
    // Too little left to draw: the route falls back to the whole of it.
    const little = [
      item(at(1, 8), PUNE), item(at(1, 9), GOA), item(at(1, 10), near(GOA, 0.05)),
      item(at(1, 11), near(GOA, 0.05)), item(at(2, 8), near(GOA, 0.02)), item(at(3, 8), PUNE),
    ]
    expect(homeTrimmed(bookOf(little), little)).toBeNull()
  })

  it('a rebuild draws the maps with home on them', () => {
    const items = roadTrip()
    const book = bookOf(items)
    const mapDays = (b: Book) => autoLayout(b, items).pages.filter((p) => p.elements.some((e) => e.type === 'doodle' && e.role === 'day-map')).map((p) => p.day)
    expect(mapDays(book)).not.toContain(1)
    expect(mapDays({ ...book, keepHome: true })).toContain(1)
  })
})
