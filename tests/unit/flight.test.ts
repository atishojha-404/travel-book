// Which photos were taken in the air, and that their heights stay out of the day line and "The climb".
import { describe, expect, test } from 'vitest'
import { highestAlt } from '../../src/core/dayLine'
import { inTheAir } from '../../src/core/flight'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { haversineKm } from '../../src/core/layout/routeMap'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { dayPrompts } from '../../src/core/prompts'

type LatLon = [number, number]
const DELHI: LatLon = [28.556, 77.1]
const LEH: LatLon = [34.136, 77.546]
const MUMBAI: LatLon = [19.09, 72.866]

/** `min` is minutes after 08:00 on 5 Nov 2024. */
const shot = (id: string, min: number, gps: LatLon | null, alt?: number, extra: Partial<MediaItem> = {}): MediaItem => ({
  id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt: new Date(Date.UTC(2024, 10, 5, 8, 0, min * 60)).toISOString().slice(0, 19),
  camera: null, orientation: 1, width: 400, height: 300, ...(gps ? { gps } : {}), ...(alt !== undefined ? { alt } : {}), ...extra,
})
/** The point `f` of the way from `a` to `b`. */
const between = (a: LatLon, b: LatLon, f: number): LatLon => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
const air = (items: MediaItem[], offsets: Record<string, number> = {}) => [...inTheAir(items, offsets)].sort()

/** Delhi to Mumbai (about 1,140 km) in two hours, with a window photo half way. */
const flight = () => [shot('del', 0, DELHI, 230), shot('win', 60, between(DELHI, MUMBAI, 0.5), 7600), shot('bom', 120, MUMBAI, 12)]

describe('inTheAir', () => {
  test('a photo whose own speed is over 250 km/h, even alone and without a height', () => {
    expect(air([shot('a', 0, DELHI, undefined, { speedKmh: 300 })])).toEqual(['a'])
    expect(air([shot('a', 0, DELHI, 3000, { speedKmh: 250 })])).toEqual([])
  })

  test('a lone window photo between two airports, in whatever order the photos come', () => {
    expect(air(flight())).toEqual(['win'])
    expect(air(flight().reverse())).toEqual(['win'])
  })

  test('a run of three window photos two minutes apart', () => {
    const [del, , bom] = flight()
    const run = [58, 60, 62].map((m, i) => shot(`w${i}`, m, between(DELHI, MUMBAI, m / 120), 7600 + i * 40))
    expect(air([del, ...run, bom])).toEqual(['w0', 'w1', 'w2'])
  })

  test('a photo in the air by speed is not the lower neighbour', () => {
    // The climbing photo is lower and near in time, but slow to reach from the window photo; the airport decides.
    const climb = shot('climb', 58, between(DELHI, MUMBAI, 0.5), 5000, { speedKmh: 600 })
    const [del, win, bom] = flight()
    expect(air([del, climb, win, bom])).toEqual(['climb', 'win'])
    expect(air([del, { ...climb, speedKmh: undefined }, win, bom])).not.toContain('win')
  })

  test('Delhi to Leh is not in the air: nothing much lower follows at speed', () => {
    const items = [shot('del', 0, DELHI, 230), shot('leh1', 80, LEH, 3260), shot('leh2', 200, between(LEH, DELHI, 0.02), 3500)]
    expect(air(items)).toEqual([])
    // Flying home four days later does not change that: the leg down is far too slow.
    expect(air([...items, shot('home', 4 * 1440, DELHI, 230)])).toEqual([])
  })

  test('a mountain drive and a cable car are not in the air', () => {
    const drive = [shot('low', 0, [32.24, 77.19], 2050), shot('pass', 120, [32.37, 77.25], 3980), shot('down', 260, [32.57, 77.03], 2900)]
    expect(air(drive)).toEqual([])
    const cable = [shot('base', 0, [45.92, 6.87], 1035), shot('top', 20, [45.879, 6.887], 3777), shot('back', 60, [45.92, 6.87], 1035)]
    expect(air(cable)).toEqual([])
  })

  test('a leg under a minute says nothing', () => {
    const jump = [shot('a', 0, DELHI, 230), shot('b', 0.5, between(DELHI, MUMBAI, 0.1), 7600), shot('c', 1, DELHI, 230)]
    expect(air(jump)).toEqual([])
  })

  test('photos without a place, a height or a date, and a lone photo, are on the ground', () => {
    const [del, win, bom] = flight()
    expect(air([])).toEqual([])
    expect(air([win])).toEqual([])
    expect(air([del, shot('win', 60, null, 7600), bom])).toEqual([])
    expect(air([del, shot('win', 60, win.gps!), bom])).toEqual([])
    expect(air([del, { ...win, takenAt: null, speedKmh: 800 }, bom])).toEqual([])
    expect(air([shot('del', 0, null, 230), win, bom])).toEqual([])
    // 0, 0 is a camera with no fix, not a place in the Atlantic.
    expect(air([shot('x', 0, [0, 0], 0), shot('hill', 60, LEH, 3500), shot('y', 120, [0, 0], 0)])).toEqual([])
  })

  test('uses world time for a leg when both photos have it, so a time zone does not slow a flight down', () => {
    // Delhi to Tokyo (about 5,850 km) in seven and a half hours; the clock there is three and a half hours ahead.
    const TOKYO: LatLon = [35.55, 139.78]
    const t0 = Date.UTC(2024, 10, 5, 2, 30)
    const at = (id: string, min: number, zone: number, gps: LatLon, alt: number) => shot(id, min + zone, gps, alt, { utc: t0 + min * 60_000 })
    const items = [at('del', 0, 0, DELHI, 230), at('win', 390, 0, between(DELHI, TOKYO, 0.87), 10_000), at('hnd', 450, 210, TOKYO, 6)]
    expect(air(items)).toEqual(['win'])
    // Without it on one side only the clocks are left.
    expect(air([items[0], items[1], { ...items[2], utc: undefined }])).toEqual([])
  })

  test('a flight west, where the clock at the end is behind the window photo', () => {
    // New York 08:00, the window at 13:00 New York time, then Los Angeles at 11:15, 12:30 and 15:00 its own time.
    const at = (id: string, wall: string, zone: number, gps: LatLon, alt: number) => {
      const takenAt = `2024-11-05T${wall}:00`
      return shot(id, 0, gps, alt, { takenAt, camera: 'Cam', utc: Date.parse(`${takenAt}Z`) - zone * 3_600_000 })
    }
    const items = [at('jfk', '08:00', -4, [40.64, -73.78], 5), at('win', '13:00', -4, [36.5, -112], 8500),
      at('lax', '11:15', -7, [33.94, -118.4], 30), at('la2', '12:30', -7, [34.05, -118.25], 90), at('la3', '15:00', -7, [34, -118.49], 10)]
    expect(air(items)).toEqual(['win'])
    expect(air([...items].reverse())).toEqual(['win'])
    expect(air(items, { Cam: 0 })).toEqual(['win'])
  })

  test("one camera's clock offset keeps its photos out of world time, whatever the other has", () => {
    const [del, win, bom] = flight()
    const utc = (i: MediaItem) => ({ ...i, utc: Date.parse(`${i.takenAt}Z`) })
    // The window camera ran four hours fast, and wrote its world time four hours late.
    const late = utc({ ...win, camera: 'Cam', takenAt: '2024-11-05T13:00:00' })
    expect(air([utc(del), late, utc(bom)], { Cam: -240 })).toEqual(['win'])
  })

  test('finds what comparing every pair finds, and 2,000 photos quickly', () => {
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const zones = [undefined, 0, 330, 540, -420]
    const make = (n: number, days: number) => Array.from({ length: n }, (_, i) => {
      const min = rnd() * days * 1440, zone = zones[Math.floor(rnd() * zones.length)]
      const base = shot(`p${i}`, min, [rnd() * 60, rnd() * 100], Math.floor(rnd() * 9000))
      return zone === undefined ? base : { ...base, utc: Date.parse(`${base.takenAt}Z`) - zone * 60_000 }
    })
    const slow = (items: MediaItem[]) => {
      const wall = (i: MediaItem) => Date.parse(`${i.takenAt}Z`)
      const nearest = (p: MediaItem, side: number) => items.map((q) => ({ q, d: side * (p.utc !== undefined && q.utc !== undefined ? q.utc - p.utc : wall(q) - wall(p)) }))
        .filter(({ q, d }) => d >= 60_000 && p.alt! - q.alt! > 1000).sort((a, b) => a.d - b.d)[0]
      return items.filter((p) => [-1, 1].every((side) => {
        const n = nearest(p, side)
        return n && haversineKm({ lat: p.gps![0], lon: p.gps![1] }, { lat: n.q.gps![0], lon: n.q.gps![1] }) / (n.d / 3_600_000) > 300
      })).map((i) => i.id).sort()
    }
    for (let k = 0; k < 20; k++) { const items = make(60, 3); expect(air(items)).toEqual(slow(items)) }
    const many = make(2000, 14)
    const t0 = performance.now()
    air(many)
    expect(performance.now() - t0).toBeLessThan(500)
  })

  test('Kathmandu to Lukla, up to Everest base camp and back stays on the ground', () => {
    const KTM: LatLon = [27.6966, 85.3591], LUKLA: LatLon = [27.6869, 86.7298], DAY = 1440
    expect(air([
      shot('ktm', 0, KTM, 1338), shot('lukla', 40, LUKLA, 2846), shot('namche', DAY, [27.8069, 86.714], 3440),
      shot('ebc', 7 * DAY, [28.0043, 86.8571], 5364), shot('lukla2', 10 * DAY, LUKLA, 2846), shot('ktm2', 10 * DAY + 40, KTM, 1338),
    ])).toEqual([])
  })

  test('uses the corrected time of each camera', () => {
    const [del, win, bom] = flight()
    const late = { ...win, camera: 'Cam', takenAt: '2024-11-05T13:00:00' } // four hours fast
    expect(air([del, late, bom])).toEqual([])
    expect(air([del, late, bom], { Cam: -240 })).toEqual(['win'])
  })
})

describe('heights in the air', () => {
  /** Only the window photo and an 1,200 m viewpoint are picked; the airports are not. */
  const items = () => [...flight(), shot('hill', 400, [18.75, 73.4], 1200)]
  const book = (over: Partial<Book> = {}): Book => ({
    ...newBook('T', 'A'), picks: ['win', 'hill'],
    photos: items().map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), ...over,
  })

  test('highestAlt leaves them out', () => {
    expect(highestAlt(items(), new Set(['win']))).toBe(1200)
    expect(highestAlt(items())).toBe(7600)
    expect(highestAlt([items()[1]], new Set(['win']))).toBeNull()
  })

  test('the day line does, judging by the unpicked airport photos too', () => {
    const line = (its: MediaItem[]) => autoLayout(book(), its).pages.flatMap((p) => p.elements)
      .flatMap((e) => (e.type === 'text' && e.role === 'day-line' ? [e.text] : []))
    expect(line(items())).toEqual(['Tue 5 Nov 2024 · up to 1,200 m'])
    expect(line(items().filter((i) => i.id !== 'del'))).toEqual(['Tue 5 Nov 2024 · up to 7,600 m'])
  })

  test('"The climb" does, judging by the unpicked airport photos too', () => {
    expect(dayPrompts(book(), 1, items()).all).not.toContain('The climb')
    expect(dayPrompts(book(), 1, items().filter((i) => i.id !== 'del')).all).toContain('The climb')
  })
})
