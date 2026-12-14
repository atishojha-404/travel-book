import { describe, expect, it } from 'vitest'
import {
  ROUTE_COLOURS, haversineKm, projectRoute, routePoints, routeUsable, scaleBar, type RoutePoint,
} from '../../src/core/layout/routeMap'
import { groupByDay, type MediaItem } from '../../src/core/media'
import { newBook, type Book, type Box } from '../../src/core/model'

const KM_LAT = 1 / 111.195 // degrees of latitude per km

let seq = 0
const item = (takenAt: string | null, gps?: [number, number], id = `p${seq++}`): MediaItem => ({
  id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 400, height: 300,
  ...(gps ? { gps } : {}),
})
const bookOf = (items: MediaItem[], extra: Partial<Book> = {}): Book =>
  ({ ...newBook('Trip', 'Me'), picks: items.map((i) => i.id), ...extra })
const at = (h: number, m = 0, day = 2) => `2024-11-0${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
const pt = (lat: number, lon: number): RoutePoint => ({ lat, lon, t: 0, day: 1 })
/** n points 1 km apart northwards from (lat, lon), an hour apart from hour h0. */
const walk = (n: number, lat: number, lon: number, h0: number, day = 2) =>
  Array.from({ length: n }, (_, i) => item(at(h0 + i, 0, day), [lat + i * KM_LAT, lon]))
const coords = (ps: RoutePoint[]) => ps.map((p) => [p.lat, p.lon])

describe('haversineKm', () => {
  it('Kathmandu to Pokhara is about 142 km', () => {
    const d = haversineKm({ lat: 27.7172, lon: 85.3240 }, { lat: 28.2096, lon: 83.9856 })
    expect(Math.abs(d - 142)).toBeLessThanOrEqual(2)
  })
})

describe('routePoints', () => {
  it('uses only picks with gps and a time, in time order, with groupByDay day numbers', () => {
    const day1 = item(at(9, 0, 1), [27.7, 85.3])
    const day2NoGps = item(at(9, 0, 2))
    const day3Late = item(at(15, 0, 3), [27.7 + 2 * KM_LAT, 85.3])
    const day3Early = item(at(10, 0, 3), [27.7 + KM_LAT, 85.3])
    const noTime = item(null, [27.75, 85.3])
    const notPicked = item(at(12, 0, 3), [27.72, 85.3])
    const picked = [day3Late, day1, noTime, day2NoGps, day3Early]
    const b = bookOf(picked)
    const pts = routePoints(b, [...picked, notPicked])
    expect(coords(pts)).toEqual([day1.gps, day3Early.gps, day3Late.gps])
    expect(pts.map((p) => p.day)).toEqual([1, 3, 3])
    const days = groupByDay(picked.filter((i) => i.takenAt), {})
    expect(days.find((d) => d.items.includes(day3Late))!.day).toBe(3)
    expect(pts[1].t).toBe(Date.UTC(2024, 10, 3, 10))
  })

  it('applies camera offsets to times', () => {
    const a = { ...item(at(10), [27.7, 85.3]), camera: 'Cam' }
    const c = item(at(11), [27.7 + KM_LAT, 85.3])
    const pts = routePoints(bookOf([a, c], { cameraOffsetsMin: { Cam: 120 } }), [a, c])
    expect(coords(pts)).toEqual([c.gps, a.gps])
    expect(pts[1].t).toBe(Date.UTC(2024, 10, 2, 12))
  })

  it('drops (0,0) and out-of-range points', () => {
    const good = walk(2, 27.7, 85.3, 8)
    const bad = [item(at(8, 10), [0, 0]), item(at(8, 20), [91, 85.3]), item(at(8, 30), [27.7, 181]), item(at(8, 40), [-90.5, -180.5])]
    const all = [...good, ...bad]
    expect(coords(routePoints(bookOf(all), all))).toEqual(good.map((i) => i.gps))
  })

  it('merges points closer than 10 m', () => {
    const a = item(at(8), [27.7, 85.3])
    const near = item(at(8, 1), [27.7 + 0.005 * KM_LAT, 85.3]) // 5 m
    const near2 = item(at(8, 2), [27.7 + 0.009 * KM_LAT, 85.3]) // 9 m from a
    const far = item(at(9), [27.7 + KM_LAT, 85.3])
    const all = [a, near, near2, far]
    expect(coords(routePoints(bookOf(all), all))).toEqual([a.gps, far.gps])
  })

  it('drops a single wrong-city spike mid-trip', () => {
    const a = item(at(8), [27.7, 85.3])
    const spike = item(at(9), [27.7 + 200 * KM_LAT, 85.3])
    const c = item(at(10), [27.7 + KM_LAT, 85.3])
    const all = [a, spike, c]
    expect(coords(routePoints(bookOf(all), all))).toEqual([a.gps, c.gps])
  })

  it('home, a flight, then a trek: only the trek is kept', () => {
    const home = walk(3, 51.5, -0.1, 2)
    // thousands of km from home, 12 hours after the last home photo
    const trek = walk(6, 27.7, 85.3, 16)
    expect(haversineKm({ lat: 51.5, lon: -0.1 }, { lat: 27.7, lon: 85.3 })).toBeGreaterThan(7000)
    const all = [...home, ...trek]
    const pts = routePoints(bookOf(all), all)
    expect(pts).toHaveLength(6)
    expect(coords(pts)).toEqual(trek.map((i) => i.gps))
  })

  it('a lone wrong first point is dropped', () => {
    const wrong = item(at(7, 50), [27.7 + 500 * KM_LAT, 85.3])
    const rest = walk(4, 27.7, 85.3, 8)
    const all = [wrong, ...rest]
    expect(coords(routePoints(bookOf(all), all))).toEqual(rest.map((i) => i.gps))
  })

  it('a road trip under 300 km/h stays whole', () => {
    const trip = Array.from({ length: 5 }, (_, i) => item(at(8 + i), [27.7 + i * 100 * KM_LAT, 85.3]))
    expect(coords(routePoints(bookOf(trip), trip))).toEqual(trip.map((i) => i.gps))
  })

  it('a tie between segments keeps the later one', () => {
    const first = walk(3, 51.5, -0.1, 6)
    const later = walk(3, 27.7, 85.3, 12)
    const all = [...first, ...later]
    expect(coords(routePoints(bookOf(all), all))).toEqual(later.map((i) => i.gps))
  })

  it('is empty with no picks', () => {
    expect(routePoints(newBook('T', 'A'), walk(3, 27.7, 85.3, 8))).toEqual([])
  })
})

describe('routeUsable', () => {
  it('is false for one point', () => {
    expect(routeUsable([pt(27.7, 85.3)])).toBe(false)
    expect(routeUsable([])).toBe(false)
  })
  it('is false when all points are within 100 m', () => {
    expect(routeUsable([pt(27.7, 85.3), pt(27.7 + 0.05 * KM_LAT, 85.3), pt(27.7 + 0.09 * KM_LAT, 85.3)])).toBe(false)
  })
  it('is true otherwise', () => {
    expect(routeUsable([pt(27.7, 85.3), pt(27.7 + 0.05 * KM_LAT, 85.3), pt(27.7 + 0.2 * KM_LAT, 85.3)])).toBe(true)
  })
})

describe('projectRoute', () => {
  const square = [pt(-0.5, -0.5), pt(0.5, 0.5), pt(0.5, -0.5), pt(-0.5, 0.5)]
  const extent = (xy: { x: number; y: number }[]) => {
    const xs = xy.map((p) => p.x)
    const ys = xy.map((p) => p.y)
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  }

  it('keeps aspect', () => {
    for (const area of [{ x: 10, y: 20, w: 200, h: 100 }, { x: 10, y: 20, w: 100, h: 200 }] as Box[]) {
      const e = extent(projectRoute(square, area, 6))
      expect(e.x1 - e.x0).toBeCloseTo(e.y1 - e.y0, 6)
      expect(e.x1 - e.x0).toBeCloseTo(Math.min(area.w, area.h) - 12, 6)
    }
  })

  it('keeps aspect away from the equator (x shrinks by cos of mean latitude)', () => {
    const lat = 60
    const route = [pt(lat - 0.5, 10), pt(lat + 0.5, 10 + 2)] // 1° lat tall, 2° lon ≈ 1° lat wide at 60°N
    const e = extent(projectRoute(route, { x: 0, y: 0, w: 300, h: 300 }, 6))
    expect((e.x1 - e.x0) / (e.y1 - e.y0)).toBeCloseTo(2 * Math.cos((lat * Math.PI) / 180), 6)
  })

  it('fits inside the area less the margin and is centred', () => {
    const route = [pt(27.7, 85.3), pt(27.9, 85.6), pt(28.2, 85.4), pt(27.8, 85.9)]
    for (const area of [{ x: 15, y: 30, w: 180, h: 120 }, { x: 15, y: 30, w: 90, h: 220 }] as Box[]) {
      const xy = projectRoute(route, area, 6)
      expect(xy).toHaveLength(route.length)
      const e = extent(xy)
      expect(e.x0).toBeGreaterThanOrEqual(area.x + 6 - 1e-9)
      expect(e.x1).toBeLessThanOrEqual(area.x + area.w - 6 + 1e-9)
      expect(e.y0).toBeGreaterThanOrEqual(area.y + 6 - 1e-9)
      expect(e.y1).toBeLessThanOrEqual(area.y + area.h - 6 + 1e-9)
      expect((e.x0 + e.x1) / 2).toBeCloseTo(area.x + area.w / 2, 6)
      expect((e.y0 + e.y1) / 2).toBeCloseTo(area.y + area.h / 2, 6)
      // one axis touches the margin
      const fillsW = Math.abs(e.x1 - e.x0 - (area.w - 12)) < 1e-6
      const fillsH = Math.abs(e.y1 - e.y0 - (area.h - 12)) < 1e-6
      expect(fillsW || fillsH).toBe(true)
    }
  })

  it('north is up', () => {
    const [south, north] = projectRoute([pt(27.7, 85.3), pt(27.9, 85.3)], { x: 0, y: 0, w: 100, h: 100 }, 6)
    expect(north.y).toBeLessThan(south.y)
  })

  it('centres an axis with no extent instead of dividing by zero', () => {
    const area = { x: 0, y: 0, w: 100, h: 80 }
    const xy = projectRoute([pt(27.7, 85.3), pt(27.7, 85.6)], area, 6)
    for (const p of xy) expect(p.y).toBeCloseTo(40, 6)
    expect(xy[0].x).toBeCloseTo(6, 6)
    expect(xy[1].x).toBeCloseTo(94, 6)
    const same = projectRoute([pt(27.7, 85.3), pt(27.7, 85.3)], area, 6)
    for (const p of same) expect(p).toEqual({ x: 50, y: 40 })
  })
})

describe('scaleBar', () => {
  it('picks the largest 1/2/5 × 10ⁿ km at most a quarter of the width', () => {
    expect(scaleBar(10)).toEqual({ km: 2, label: '2 km' })
    expect(scaleBar(3)).toEqual({ km: 0.5, label: '500 m' })
    expect(scaleBar(41)).toEqual({ km: 10, label: '10 km' })
    expect(scaleBar(0.5)).toEqual({ km: 0.1, label: '100 m' })
    expect(scaleBar(4000)).toEqual({ km: 1000, label: '1000 km' })
    expect(scaleBar(0.8)).toEqual({ km: 0.2, label: '200 m' })
  })
})

describe('ROUTE_COLOURS', () => {
  it('is the five fixed day colours', () => {
    expect(ROUTE_COLOURS).toEqual(['#c0392b', '#2f6fd6', '#2e8b57', '#e0a100', '#222222'])
  })
})
