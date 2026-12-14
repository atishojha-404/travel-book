import { describe, expect, it } from 'vitest'
import {
  ROUTE_COLOURS, haversineKm, mapArea, projectRoute, routeMapPage, routePoints, routeUsable, scaleBar, type RoutePoint,
} from '../../src/core/layout/routeMap'
import { rotatedBounds } from '../../src/core/layout/diary'
import { groupByDay, type MediaItem } from '../../src/core/media'
import { newBook, type Book, type Box, type DoodleEl, type Element } from '../../src/core/model'
import { STYLES } from '../../src/core/styles'
import { strokePath } from '../../src/core/doodle'
import { HEAD_H } from '../../src/core/layout/specialCommon'
import { PAGE_PRESETS, safeBox } from '../../src/core/units'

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
    expect(ROUTE_COLOURS).toEqual(['#c0392b', '#2f6fd6', '#2e8b57', '#e0a100', '#333333'])
  })

  it('no day colour equals any style\'s ink, so a restyle never recolours a day line', () => {
    for (const st of Object.values(STYLES)) expect(ROUTE_COLOURS.map((c) => c.toLowerCase())).not.toContain(st.ink.toLowerCase())
  })
})

describe('routeMapPage', () => {
  // Day 1 walks north, day 2 has a photo with no gps, day 3 walks north from 3 km east.
  const day1 = walk(3, 27.7123456, 85.3123456, 9, 1)
  const day2 = [item(at(9, 0, 2))]
  const day3 = Array.from({ length: 3 }, (_, i) => item(at(9 + i, 0, 3), [27.7123456 + (2 + i) * KM_LAT, 85.3123456 + 3 / 98.5]))
  const all = [...day1, ...day2, ...day3]
  const b = bookOf(all)
  const side = 'right' as const
  const page = routeMapPage(b, all, side)
  const pts = routePoints(b, all)
  const xy = projectRoute(pts, mapArea(safeBox(b, side)), 6)
  const doodles = page.elements.filter((e): e is DoodleEl => e.type === 'doodle')
  const lines = doodles.filter((d) => d.strokes[0].pts.length > 2 && Math.abs(d.strokes[0].width * Math.max(d.box.w, d.box.h) - 1.2) < 1e-3)
  const dots = doodles.filter((d) => d.strokes.length === 1 && d.strokes[0].pts.length === 2)
  const pageMm = (d: DoodleEl, i: number) => ({ x: d.box.x + d.strokes[0].pts[2 * i] * d.box.w, y: d.box.y + d.strokes[0].pts[2 * i + 1] * d.box.h })
  const near = (a: { x: number; y: number }, c: { x: number; y: number }) => {
    expect(Math.abs(a.x - c.x)).toBeLessThanOrEqual(0.2)
    expect(Math.abs(a.y - c.y)).toBeLessThanOrEqual(0.2)
  }

  it('is a content page with no day, titled "Our route"', () => {
    expect(page.kind).toBe('content')
    expect(page.day).toBeUndefined()
    const first = page.elements[0]
    expect(first.type === 'text' && first.text).toBe('Our route')
  })

  it('one doodle per drawn day in ROUTE_COLOURS by day number', () => {
    expect(pts.map((p) => p.day)).toEqual([1, 1, 1, 3, 3, 3])
    expect(lines.map((d) => d.strokes[0].color)).toEqual(['#c0392b', '#2e8b57'])
    expect(lines.map((d) => d.strokes.length)).toEqual([1, 1])
    expect(dots.map((d) => d.strokes[0].color)).toEqual(['#c0392b', '#2e8b57'])
  })

  it("day 3's line starts at day 1's last point", () => {
    near(pageMm(lines[1], 0), xy[2])
    near(pageMm(lines[0], 0), xy[0])
    const n = lines[1].strokes[0].pts.length / 2
    near(pageMm(lines[1], n - 1), xy[5])
  })

  it("each day's dot sits at its own first point", () => {
    near(pageMm(dots[0], 0), xy[0])
    near(pageMm(dots[1], 0), xy[3])
    for (const d of dots) expect(d.strokes[0].width * Math.max(d.box.w, d.box.h)).toBeCloseTo(3, 3)
  })

  it('day numbers sit next to their dots, 11 pt in a 7 × 6 mm box', () => {
    const nums = page.elements.filter((e) => e.type === 'text' && /^\d+$/.test(e.text))
    expect(nums.map((e) => e.type === 'text' && e.text)).toEqual(['1', '3'])
    for (const [i, e] of nums.entries()) {
      expect([e.box.w, e.box.h]).toEqual([7, 6])
      expect(e.type === 'text' && e.sizePt).toBe(11)
      const p = xy[i === 0 ? 0 : 3]
      const area = mapArea(safeBox(b, side))
      // right of the dot, or pushed back from the map's right edge (or, for day 1, down-left of it)
      const xs = i === 0 ? [p.x + 1.5, p.x - 1.5 - 7] : [p.x + 1.5]
      expect(xs.some((x) => Math.abs(e.box.x - x) < 1e-9) || Math.abs(e.box.x + 7 - (area.x + area.w)) < 1e-9).toBe(true)
      // day 1 (the pin's point) goes down; others up-right, or down-right at the map's top
      if (i === 0) expect(e.box.y).toBeGreaterThanOrEqual(p.y - 1e-9)
      else expect(Math.abs(e.box.y - (p.y - 7)) < 1e-9 || Math.abs(e.box.y - (p.y + 1)) < 1e-9).toBe(true)
    }
  })

  it("day 1's number sits down from its first point, clear of the pin", () => {
    // a route walking west: day 1 starts at the map's right edge, so down-right would leave the area
    const west = Array.from({ length: 3 }, (_, i) => item(at(9 + i, 0, 1), [27.7, 85.3 - i * 0.05]))
    const east = Array.from({ length: 3 }, (_, i) => item(at(9 + i, 0, 1), [27.7 + (i === 1 ? 0.04 : 0), 85.3 + i * 0.05]))
    for (const [route, dx] of [[east, 1.5], [west, -1.5 - 7]] as const) {
      const bk = bookOf([...route])
      const area = mapArea(safeBox(bk, side))
      const p = projectRoute(routePoints(bk, [...route]), area, 6)[0]
      const num = routeMapPage(bk, [...route], side).elements.find((e) => e.type === 'text' && e.text === '1')!
      expect(num.box.x).toBeCloseTo(p.x + dx, 9)
      expect(num.box.y).toBeGreaterThanOrEqual(p.y - 1e-9) // never up, where the pin is
      const pin = routeMapPage(bk, [...route], side).elements.find((e) => e.type === 'sticker' && e.stickerId === 'tw:1f4cd')!
      const overlapX = Math.min(pin.box.x + pin.box.w, num.box.x + num.box.w) - Math.max(pin.box.x, num.box.x)
      const overlapY = Math.min(pin.box.y + pin.box.h, num.box.y + num.box.h) - Math.max(pin.box.y, num.box.y)
      expect(overlapX <= 0 || overlapY <= 0.5).toBe(true)
    }
  })

  it("a single-point last day's number sits down from the flag's point", () => {
    const route = [...walk(3, 27.7, 85.3, 9, 1), item(at(9, 0, 2), [27.7 + 4 * KM_LAT, 85.3 + 2 / 98.5])]
    const bk = bookOf(route)
    const area = mapArea(safeBox(bk, side))
    const xy2 = projectRoute(routePoints(bk, route), area, 6)
    const num = routeMapPage(bk, route, side).elements.find((e) => e.type === 'text' && e.text === '2')!
    const p = xy2[3]
    expect(num.box.y).toBeGreaterThanOrEqual(p.y - 1e-9)
  })

  it('stickers 1f4cd and 1f3c1 sit at the first and last points', () => {
    const st = page.elements.filter((e) => e.type === 'sticker')
    expect(st.map((e) => e.type === 'sticker' && e.stickerId)).toEqual(['tw:1f4cd', 'tw:1f3c1'])
    for (const e of st) expect([e.box.w, e.box.h]).toEqual([10, 10])
    // the pin's tip is its bottom centre; the flag pole's foot is near its bottom-left
    near({ x: st[0].box.x + 5, y: st[0].box.y + 10 * 35 / 36 }, xy[0])
    near({ x: st[1].box.x + 10 * 5 / 36, y: st[1].box.y + 10 }, xy[5])
  })

  it('distance text is "About N km between photo spots"', () => {
    let km = 0
    for (let i = 1; i < pts.length; i++) km += haversineKm(pts[i - 1], pts[i])
    const n = km < 10 ? Math.round(km * 10) / 10 : Math.round(km)
    const last = page.elements.at(-1)!
    expect(last.type === 'text' && last.text).toBe(`About ${n} km between photo spots`)
    expect(last.type === 'text' && last.role).toBe('body')
  })

  it('elements come in order: title, [line, dot, number] per day, pin, flag, arrow, N, scale bar, label, distance', () => {
    const kind = (e: Element) => {
      if (e.type === 'text') return /^\d+$/.test(e.text) ? 'num' : `text:${e.text.replace(/^\d+(\.\d+)? (km|m)$/, 'SCALE').replace(/^About .*/, 'DIST')}`
      if (e.type === 'sticker') return e.stickerId
      if (lines.includes(e as DoodleEl)) return 'line'
      if (dots.includes(e as DoodleEl)) return 'dot'
      return 'doodle'
    }
    expect(page.elements.map(kind)).toEqual([
      'text:Our route', 'line', 'dot', 'num', 'line', 'dot', 'num', 'tw:1f4cd', 'tw:1f3c1',
      'doodle', 'text:N', 'doodle', 'text:SCALE', 'text:DIST',
    ])
  })

  it('north arrow and scale bar are Ink, 0.8 mm wide; "N" is 12 pt and the scale label 10 pt', () => {
    const [arrow, n, bar, label] = page.elements.slice(-5, -1)
    for (const d of [arrow, bar] as DoodleEl[]) {
      expect(d.strokes.every((s) => s.color === STYLES[b.theme].ink)).toBe(true)
      for (const s of d.strokes) expect(s.width * Math.max(d.box.w, d.box.h)).toBeCloseTo(0.8, 3)
    }
    expect(n.type === 'text' && n.sizePt).toBe(12)
    expect(label.type === 'text' && label.sizePt).toBe(10)
    // the shaft is 12 mm
    const a = arrow as DoodleEl
    const ys = a.strokes[0].pts.filter((_, i) => i % 2).map((v) => a.box.y + v * a.box.h)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(12, 3)
  })

  it('the north arrow and "N" sit at the right end of the title row, out of the map area', () => {
    const s = safeBox(b, side)
    const area = mapArea(s)
    const [arrow, n] = page.elements.slice(-5, -3)
    expect(page.elements[0].box.w).toBe(s.w - 14)
    for (const e of [arrow, n]) {
      const r = rotatedBounds(e.box, e.rotation)
      expect(r.x).toBeGreaterThanOrEqual(s.x + s.w - 14 - 1e-9)
      expect(r.y).toBeGreaterThanOrEqual(s.y - 1e-9)
      expect(r.y + r.h).toBeLessThanOrEqual(area.y + 1e-9)
      expect(r.y + r.h).toBeLessThanOrEqual(s.y + HEAD_H + 2 + 1e-9)
    }
  })

  it('the drawn line passes through every kept point, each day\'s first point included', () => {
    // Sample the curve strokePath draws (M, then Q segments, then L), in page mm.
    const curve = (d: DoodleEl) => {
      const out: { x: number; y: number }[] = []
      for (const st of d.strokes) {
        const nums = strokePath(st.pts, d.box.w, d.box.h).match(/[MQL][^MQL]*/g)!
        let cur = { x: 0, y: 0 }
        for (const seg of nums) {
          const v = seg.slice(1).trim().split(/\s+/).map(Number)
          if (seg[0] === 'M') { cur = { x: v[0], y: v[1] }; out.push(cur); continue }
          const end = seg[0] === 'Q' ? { x: v[2], y: v[3] } : { x: v[0], y: v[1] }
          const c = seg[0] === 'Q' ? { x: v[0], y: v[1] } : { x: (cur.x + end.x) / 2, y: (cur.y + end.y) / 2 }
          for (let k = 1; k <= 200; k++) {
            const t = k / 200
            out.push({ x: (1 - t) ** 2 * cur.x + 2 * (1 - t) * t * c.x + t * t * end.x, y: (1 - t) ** 2 * cur.y + 2 * (1 - t) * t * c.y + t * t * end.y })
          }
          cur = end
        }
      }
      return out.map((p) => ({ x: p.x + d.box.x, y: p.y + d.box.y }))
    }
    // a zig-zag so the corners are sharp
    const zig = Array.from({ length: 6 }, (_, i) => item(at(9 + i, 0, 1 + Math.floor(i / 3)), [27.7 + i * KM_LAT, 85.3 + (i % 2) * 2 / 98.5]))
    for (const [route, bk] of [[all, b], [zig, bookOf(zig)]] as const) {
      const pg = routeMapPage(bk, route, side)
      const kept = projectRoute(routePoints(bk, route), mapArea(safeBox(bk, side)), 6)
      const drawn = pg.elements.filter((e): e is DoodleEl => e.type === 'doodle' && e.strokes[0].pts.length > 2 &&
        Math.abs(e.strokes[0].width * Math.max(e.box.w, e.box.h) - 1.2) < 1e-3).flatMap(curve)
      for (const p of kept) {
        const miss = Math.min(...drawn.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))
        expect(miss).toBeLessThanOrEqual(0.3)
      }
    }
  })

  it('a single-point first day draws its dot but no line', () => {
    const route = [item(at(18, 0, 1), [27.7, 85.3]), ...walk(3, 27.7 + KM_LAT, 85.3, 9, 2)]
    const bk = bookOf(route)
    const pg = routeMapPage(bk, route, side)
    const ds = pg.elements.filter((e): e is DoodleEl => e.type === 'doodle')
    const ls = ds.filter((d) => d.strokes[0].pts.length > 2 && Math.abs(d.strokes[0].width * Math.max(d.box.w, d.box.h) - 1.2) < 1e-3)
    expect(ls.map((d) => d.strokes[0].color)).toEqual([ROUTE_COLOURS[1]])
    const dotColours = ds.filter((d) => d.strokes.length === 1 && d.strokes[0].pts.length === 2).map((d) => d.strokes[0].color)
    expect(dotColours).toEqual([ROUTE_COLOURS[0], ROUTE_COLOURS[1]])
    // no 1.2 mm doodle with a single point
    expect(ds.filter((d) => d.strokes[0].pts.length === 2 && Math.abs(d.strokes[0].width * Math.max(d.box.w, d.box.h) - 1.2) < 1e-3)).toEqual([])
  })

  it('every element lies inside the safe box', () => {
    // a tall narrow route and a wide flat one, on portrait, landscape and square pages
    const tall = Array.from({ length: 4 }, (_, i) => item(at(9 + i, 0, 1), [27.7 + i * 10 * KM_LAT, 85.3]))
    const wide = Array.from({ length: 4 }, (_, i) => item(at(9 + i, 0, 1), [27.7, 85.3 + i * 0.1]))
    for (const preset of ['A5', 'A4-landscape', '8in']) {
      const { w, h } = PAGE_PRESETS[preset]
      for (const route of [all, tall, wide]) for (const sd of ['left', 'right'] as const) {
        const bk = bookOf(route, { trim: { w, h, preset } })
        const s = safeBox(bk, sd)
        for (const e of routeMapPage(bk, route, sd).elements) {
          const r = rotatedBounds(e.box, e.rotation)
          const what = `${preset} ${sd} ${e.type}`
          expect(r.x, what).toBeGreaterThanOrEqual(s.x - 1e-6)
          expect(r.y, what).toBeGreaterThanOrEqual(s.y - 1e-6)
          expect(r.x + r.w, what).toBeLessThanOrEqual(s.x + s.w + 1e-6)
          expect(r.y + r.h, what).toBeLessThanOrEqual(s.y + s.h + 1e-6)
        }
      }
    }
  })

  it('no coordinate leaks', () => {
    const json = JSON.stringify(page)
    for (const i of all) for (const v of i.gps ?? []) {
      expect(json).not.toContain(v.toFixed(4))
      expect(json).not.toContain(String(v))
    }
  })

  it('every element is an ordinary element with a unique id', () => {
    const kinds = new Set<Element['type']>(page.elements.map((e) => e.type))
    expect([...kinds].sort()).toEqual(['doodle', 'sticker', 'text'])
    expect(new Set(page.elements.map((e) => e.id)).size).toBe(page.elements.length)
  })
})
