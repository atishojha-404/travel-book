import { describe, expect, it } from 'vitest'
import { newBook } from '../../src/core/model'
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
