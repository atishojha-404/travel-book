import { describe, expect, it } from 'vitest'
import { newBook, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import type { Features } from '../../src/core/score'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { pageSide } from '../../src/core/layout/spreads'
import { setTrim } from '../../src/core/ops'
import { fromJson, toJson } from '../../src/core/serialize'
import { roleDefault, STYLES } from '../../src/core/styles'
import { safeBox } from '../../src/core/units'
import { chapterDates, chapterOpener, findChapters } from '../../src/core/layout/chapters'
import { chapterMap } from '../../src/core/layout/dayRoute'
import { ROUTE_COLOURS, type RoutePoint } from '../../src/core/layout/routeMap'

const d = (day: number, date: string, place: string | null) => ({ day, date, place })
const nums = (cs: { days: number[] }[]) => cs.map((c) => c.days)

describe('findChapters', () => {
  it('makes one chapter of consecutive days in one place, with its first and last dates', () => {
    const cs = findChapters([d(1, '2026-11-03', 'Paris'), d(2, '2026-11-04', 'Paris'), d(3, '2026-11-05', 'Paris'), d(4, '2026-11-06', 'Rome')])
    expect(cs).toEqual([{ place: 'Paris', days: [1, 2, 3], first: '2026-11-03', last: '2026-11-05' }])
  })
  it('does not join days that are not on consecutive calendar dates', () => {
    expect(findChapters([d(1, '2026-11-03', 'Paris'), d(2, '2026-11-06', 'Paris'), d(3, '2026-11-07', 'Rome')])).toEqual([])
  })
  it('does not join across a day with no place', () => {
    expect(findChapters([d(1, '2026-11-03', 'Paris'), d(2, '2026-11-04', null), d(3, '2026-11-05', 'Paris'), d(4, '2026-11-06', 'Rome')])).toEqual([])
  })
  it('finds several chapters and skips one-day stays', () => {
    const cs = findChapters([
      d(1, '2026-11-01', 'Paris'), d(2, '2026-11-02', 'Paris'), d(3, '2026-11-03', 'Lyon'),
      d(4, '2026-11-04', 'Rome'), d(5, '2026-11-05', 'Rome'), d(6, '2026-11-06', 'Rome'),
    ])
    expect(nums(cs)).toEqual([[1, 2], [4, 5, 6]])
    expect(cs.map((c) => c.place)).toEqual(['Paris', 'Rome'])
  })
  it('is adjacent across a month end and a year end', () => {
    expect(nums(findChapters([d(1, '2026-10-31', 'Nice'), d(2, '2026-11-01', 'Nice'), d(3, '2026-11-02', 'Rome')]))).toEqual([[1, 2]])
    expect(nums(findChapters([d(1, '2026-12-31', 'Nice'), d(2, '2027-01-01', 'Nice'), d(3, '2027-01-02', 'Rome')]))).toEqual([[1, 2]])
  })
  it('is adjacent across a clock change (UTC, not local time)', () => {
    expect(nums(findChapters([d(1, '2026-10-24', 'Nice'), d(2, '2026-10-25', 'Nice'), d(3, '2026-10-26', 'Nice'), d(4, '2026-10-27', 'Rome')]))).toEqual([[1, 2, 3]])
  })
  it('makes none when one chapter covers every book day', () => {
    expect(findChapters([d(1, '2026-11-03', 'Paris'), d(2, '2026-11-04', 'Paris'), d(3, '2026-11-05', 'Paris')])).toEqual([])
  })
  it('keeps a chapter when a no-place day is the only other day', () => {
    expect(nums(findChapters([d(1, '2026-11-03', 'Paris'), d(2, '2026-11-04', 'Paris'), d(3, '2026-11-05', null)]))).toEqual([[1, 2]])
  })
})

describe('chapterDates', () => {
  it('writes a same-month range', () => expect(chapterDates('2026-11-03', '2026-11-05', 3)).toBe('3–5 Nov · 3 days'))
  it('writes a range across months', () => expect(chapterDates('2026-10-30', '2026-11-02', 4)).toBe('30 Oct – 2 Nov · 4 days'))
  it('writes a range across years', () => expect(chapterDates('2026-12-30', '2027-01-02', 4)).toBe('30 Dec 2026 – 2 Jan 2027 · 4 days'))
  it('prints the count as given', () => expect(chapterDates('2026-11-03', '2026-11-05', 2)).toBe('3–5 Nov · 2 days'))
})

const KM = 1 / 111.195
const pt = (day: number, km: number, t: number): RoutePoint => ({ lat: 48 + km * KM, lon: 2, t, day })
const route = [pt(1, 0, 1), pt(1, 1, 2), pt(2, 2, 3), pt(2, 4, 4), pt(3, 5, 5), pt(3, 7, 6)]
const box = { x: 10, y: 10, w: 100, h: 100 }

describe('chapterMap', () => {
  it('is null when the route is unusable or the chapter days have no points', () => {
    expect(chapterMap(route, [1, 2], box, false)).toBeNull()
    expect(chapterMap(route, [5, 6], box)).toBeNull()
  })
  it('draws frame, whole route, one leg per day in its colour, and a dot at the first point', () => {
    const el = chapterMap(route, [2, 3], box)!
    expect(el.role).toBe('chapter-map')
    expect(el.strokes.map((s) => s.color)).toEqual(['#b5b5b5', '#b5b5b5', ROUTE_COLOURS[1], ROUTE_COLOURS[2], ROUTE_COLOURS[1]])
    const widths = el.strokes.map((s) => s.width * Math.max(el.box.w, el.box.h))
    widths.forEach((w, i) => expect(w).toBeCloseTo([0.3, 0.4, 0.9, 0.9, 1.6][i], 4))
  })
})

describe('chapterOpener', () => {
  const book = newBook('T', 'A')
  const safe = safeBox(book, 'right')
  const chapter = { place: 'Paris', days: [1, 2, 3], first: '2026-11-03', last: '2026-11-05' }
  const inside = (b: { x: number; y: number; w: number; h: number }) =>
    b.x >= safe.x - 1e-9 && b.y >= safe.y - 1e-9 && b.x + b.w <= safe.x + safe.w + 1e-9 && b.y + b.h <= safe.y + safe.h + 1e-9

  it('has a centred title, the dates and a map, all inside the safe box', () => {
    const page = chapterOpener(book, chapter, safe, route, true)
    expect(page.kind).toBe('content')
    expect(page.day).toBe(1)
    const roles = page.elements.map((e) => (e as { role?: string }).role)
    expect(roles).toEqual(['chapter-title', 'chapter-dates', 'chapter-map'])
    const title = page.elements[0] as { text: string; sizePt: number; align: string }
    expect(title.text).toBe('Paris')
    expect(title.sizePt).toBeLessThanOrEqual(36)
    expect(title.align).toBe('center')
    expect((page.elements[1] as { text: string }).text).toBe('3–5 Nov · 3 days')
    page.elements.forEach((e) => expect(inside(e.box)).toBe(true))
    const map = page.elements[2].box
    // min(safe.w, safe.h) - 20, held to the room left under the texts (a square page has less than that)
    expect(map.w).toBeCloseTo(Math.min(Math.min(safe.w, safe.h) - 20, safe.h - 34), 6)
  })
  it('shrinks a 60-character place to stay on one line', () => {
    const long = 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch Ab'.slice(0, 60)
    const page = chapterOpener(book, { ...chapter, place: long }, safe, route, true)
    const title = page.elements[0] as { sizePt: number; box: { w: number } }
    expect(title.sizePt).toBeLessThan(36)
    expect(long.length * title.sizePt * (25.4 / 72) * 0.55).toBeLessThanOrEqual(title.box.w)
    page.elements.forEach((e) => expect(inside(e.box)).toBe(true))
  })
  it('without a usable route has only the two texts, centred vertically', () => {
    const page = chapterOpener(book, chapter, safe, route, false)
    expect(page.elements.map((e) => (e as { role?: string }).role)).toEqual(['chapter-title', 'chapter-dates'])
    const top = page.elements[0].box.y - safe.y
    const bottom = safe.y + safe.h - (page.elements[1].box.y + page.elements[1].box.h)
    expect(top).toBeCloseTo(bottom, 6)
  })
  it('draws no map when its side would be under 20 mm, and still centres the texts', () => {
    const narrow = { x: 10, y: 10, w: 30, h: 100 } // side = 30 - 20 = 10
    const page = chapterOpener(book, chapter, narrow, route, true)
    expect(page.elements.map((e) => (e as { role?: string }).role)).toEqual(['chapter-title', 'chapter-dates'])
    const top = page.elements[0].box.y - narrow.y
    const bottom = narrow.y + narrow.h - (page.elements[1].box.y + page.elements[1].box.h)
    expect(top).toBeCloseTo(bottom, 6)
    const exact = chapterOpener(book, chapter, { ...narrow, w: 40 }, route, true) // side = 20
    expect(exact.elements.map((e) => (e as { role?: string }).role)).toContain('chapter-map')
  })
  it('round-trips through the saved format', () => {
    const b = { ...book, pages: [chapterOpener(book, chapter, safe, route, true)] }
    const out = fromJson(toJson(b))
    expect(out.pages[0].elements.map((e) => (e as { role?: string }).role)).toEqual(['chapter-title', 'chapter-dates', 'chapter-map'])
    expect(out).toEqual(b)
  })
})

describe('roles by style', () => {
  it('give the title the heading font and the dates the body font', () => {
    for (const style of ['diary', 'minimal', 'vintage', 'scrapbook'] as const) {
      expect(roleDefault(style, 'kraft', 'chapter-title', 'inside').font).toBe(STYLES[style].headingFont)
      expect(roleDefault(style, 'kraft', 'chapter-dates', 'inside').font).toBe(STYLES[style].bodyFont)
    }
  })
})

describe('chapterOpener on other trims', () => {
  const chapter = { place: 'Paris', days: [1, 2, 3], first: '2026-11-03', last: '2026-11-05' }
  const route: RoutePoint[] = [{ day: 1, x: 0, y: 0 }, { day: 2, x: 5, y: 5 }, { day: 3, x: 9, y: 2 }] as unknown as RoutePoint[]
  for (const [name, w, h] of [['square', 200, 200], ['landscape', 280, 200]] as const) {
    it(`keeps every element inside the safe box on a ${name} trim`, () => {
      const book = setTrim({ w, h, preset: 'custom' })(newBook('T', 'A'))
      for (const side of ['left', 'right'] as const) {
        const safe = safeBox(book, side)
        const page = chapterOpener(book, chapter, safe, route, true)
        expect(page.elements.length).toBeGreaterThanOrEqual(2)
        page.elements.forEach((e) => {
          expect(e.box.x).toBeGreaterThanOrEqual(safe.x - 1e-6)
          expect(e.box.y).toBeGreaterThanOrEqual(safe.y - 1e-6)
          expect(e.box.x + e.box.w).toBeLessThanOrEqual(safe.x + safe.w + 1e-6)
          expect(e.box.y + e.box.h).toBeLessThanOrEqual(safe.y + safe.h + 1e-6)
        })
      }
    })
  }
})

describe('autoLayout with chapters', () => {
  const p2 = (n: number) => String(n).padStart(2, '0')
  // one entry per day: [date, place, photo count]
  const trip = (spec: [string, string | null, number][]) => {
    const all: MediaItem[] = []
    const photos: { id: string; relPath: string; size: number; takenAt: string; place?: string }[] = []
    spec.forEach(([date, place, n], d) => {
      for (let i = 0; i < n; i++) {
        const id = `d${d}p${i}`
        const takenAt = `${date}T${p2(9 + i)}:00:00`
        all.push({ id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt, camera: 'cam', orientation: 1, width: 4000, height: 3000 })
        photos.push({ id, relPath: `${id}.jpg`, size: 1, takenAt, ...(place ? { place } : {}) })
      }
    })
    return { all, book: { ...newBook('T', 'A'), photos, picks: all.map((i) => i.id) } }
  }
  const roleOf = (p: Page) => p.elements.map((e) => (e as { role?: string }).role)
  const isOpener = (p: Page) => roleOf(p).includes('chapter-title')
  const textOf = (p: Page, role: string) => (p.elements.find((e) => (e as { role?: string }).role === role) as { text: string } | undefined)?.text
  const feat = (sharpness: number): Features => ({ sharpness, meanLuma: 128, clipped: 0, dhash: '0'.repeat(16), isScreenshot: false })

  it('puts an opener before each stay of two or more days, none before a one-day stay', () => {
    const { all, book } = trip([['2026-11-03', 'Paris', 2], ['2026-11-04', 'Paris', 2], ['2026-11-05', 'Paris', 2], ['2026-11-06', 'Lyon', 2], ['2026-11-07', 'Rome', 2], ['2026-11-08', 'Rome', 2]])
    const out = autoLayout(book, all)
    const openers = out.pages.map((p, i) => [p, i] as const).filter(([p]) => isOpener(p))
    expect(openers.map(([p]) => textOf(p, 'chapter-title'))).toEqual(['Paris', 'Rome'])
    expect(openers.map(([p]) => textOf(p, 'chapter-dates'))).toEqual(['3–5 Nov · 3 days', '7–8 Nov · 2 days'])
    const firstPageOfDay = (d: number) => out.pages.findIndex((p) => p.kind === 'content' && p.day === d && !isOpener(p))
    expect(openers[0][1]).toBe(firstPageOfDay(1) - 1)
    expect(openers[1][1]).toBe(firstPageOfDay(5) - 1)
    expect(isOpener(out.pages[firstPageOfDay(4) - 1])).toBe(false)
  })
  it('puts none in a trip with one place, and leaves the pages as before', () => {
    const { all, book } = trip([['2026-11-03', 'Paris', 2], ['2026-11-04', 'Paris', 2]])
    const out = autoLayout(book, all)
    expect(out.pages.some(isOpener)).toBe(false)
    // the same trip with no places at all lays out the same pages
    const bare = trip([['2026-11-03', null, 2], ['2026-11-04', null, 2]])
    const ref = autoLayout(bare.book, bare.all)
    const shape = (pages: Page[]) => pages.map((p) => ({ kind: p.kind, els: p.elements.map((e) => [e.type, e.type === 'photo' ? e.photoId : null]) }))
    expect(shape(out.pages)).toEqual(shape(ref.pages))
  })
  it('lays a hero on a chapter first day inside the safe box of the side it lands on', () => {
    const { all, book } = trip([['2026-11-03', 'Paris', 6], ['2026-11-04', 'Paris', 2], ['2026-11-05', 'Lyon', 2]])
    const f = new Map<string, Features>(all.map((i) => [i.id, feat(1000)]))
    f.set('d0p4', feat(5000))
    const out = autoLayout(book, all, f)
    const hi = out.pages.findIndex((p) => p.kind === 'content' && p.day === 1 && p.elements.length === 1 && p.elements[0].type === 'photo')
    expect(hi).toBeGreaterThan(0)
    expect(isOpener(out.pages[hi - 2])).toBe(true)
    const s = safeBox(out, pageSide(hi))
    const b = out.pages[hi].elements[0].box
    expect(b.x).toBeGreaterThanOrEqual(s.x - 1e-6); expect(b.x + b.w).toBeLessThanOrEqual(s.x + s.w + 1e-6)
    expect(b.y).toBeGreaterThanOrEqual(s.y - 1e-6); expect(b.y + b.h).toBeLessThanOrEqual(s.y + s.h + 1e-6)
  })
})
