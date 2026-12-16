// The band on each day's first page: heading, day line and small map, and sunrise/sunset on captions.
import { describe, expect, test } from 'vitest'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { pageSide } from '../../src/core/layout/spreads'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { fromJson, toJson } from '../../src/core/serialize'
import { safeBox } from '../../src/core/units'
import { fitWidth } from '../../src/core/layout/specialCommon'
import { sizeFactor } from '../../src/core/styles'

const p2 = (n: number) => String(n).padStart(2, '0')

interface Spec { day: number; hour: number; min?: number; gps?: [number, number]; alt?: number; utc?: number }
function itemsOf(specs: Spec[]): MediaItem[] {
  return specs.map((s, i) => ({
    id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const,
    takenAt: `2026-10-${p2(13 + s.day)}T${p2(s.hour)}:${p2(s.min ?? 0)}:00`,
    camera: 'cam', orientation: 1, width: 4000, height: 3000,
    ...(s.gps ? { gps: s.gps } : {}), ...(s.alt !== undefined ? { alt: s.alt } : {}), ...(s.utc !== undefined ? { utc: s.utc } : {}),
  }))
}
function bookOf(items: MediaItem[], places: Record<string, string> = {}): Book {
  return {
    ...newBook('Nepal', 'A'), picks: items.map((i) => i.id),
    photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, ...(places[i.id] ? { place: places[i.id] } : {}) })),
  }
}

type Text = Extract<Element, { type: 'text' }>
type Photo = Extract<Element, { type: 'photo' }>
const texts = (p: Page, role: string) => p.elements.filter((e): e is Text => e.type === 'text' && e.role === role)
const maps = (p: Page) => p.elements.filter((e) => e.type === 'doodle' && e.role === 'day-map')
const photosOn = (p: Page) => p.elements.filter((e): e is Photo => e.type === 'photo' && e.role === undefined)
/** Each content page with its index, safe box and whether it is its day's first page. */
function dayPages(b: Book) {
  const seen = new Set<number>()
  return b.pages.flatMap((p, i) => {
    if (p.kind !== 'content' || p.day === undefined) return []
    const first = !seen.has(p.day)
    seen.add(p.day)
    return [{ p, first, s: safeBox(b, pageSide(i)) }]
  })
}

// Lukla to Namche: a few km a few hours apart, so the route is usable. Day 1 has 4 photos (two pages).
const trek: Spec[] = [
  { day: 1, hour: 8, gps: [27.687, 86.731], alt: 2860 },
  { day: 1, hour: 10, gps: [27.70, 86.72], alt: 2700 },
  { day: 1, hour: 12, gps: [27.72, 86.71], alt: 2610 },
  { day: 1, hour: 14, gps: [27.74, 86.71], alt: 2650 },
  { day: 2, hour: 9, gps: [27.80, 86.71], alt: 3440 },
  { day: 2, hour: 13, gps: [27.82, 86.72], alt: 4384 },
]

describe('first-page band', () => {
  test('a GPS trip: day line with altitude and a small map on each day\'s first page only', () => {
    const its = itemsOf(trek)
    const out = autoLayout(bookOf(its), its)
    const pages = dayPages(out)
    expect(pages.filter((x) => x.first)).toHaveLength(2)
    expect(pages.filter((x) => !x.first).length).toBeGreaterThan(0)
    for (const { p, first, s } of pages) {
      if (!first) {
        expect(texts(p, 'day-line')).toHaveLength(0)
        expect(maps(p)).toHaveLength(0)
        expect(texts(p, 'day-heading')).toHaveLength(0)
        continue
      }
      const [line] = texts(p, 'day-line')
      expect(texts(p, 'day-line')).toHaveLength(1)
      expect(line.box).toEqual({ x: s.x, y: s.y + 12, w: s.w - 22, h: 6 })
      expect(maps(p)).toHaveLength(1)
      expect(maps(p)[0].box).toEqual({ x: s.x + s.w - 20, y: s.y, w: 20, h: 20 })
      const [h] = texts(p, 'day-heading')
      expect(h.box.w).toBeCloseTo(s.w - 22)
      for (const ph of photosOn(p)) expect(ph.box.y).toBeGreaterThanOrEqual(s.y + 22 - 1e-6)
    }
    const lines = pages.filter((x) => x.first).map((x) => texts(x.p, 'day-line')[0].text)
    expect(lines).toEqual(['Wed 14 Oct 2026 · up to 2,860 m', 'Thu 15 Oct 2026 · up to 4,380 m'])
  })

  test('no GPS: a date-only day line, no map, heading "Day N", photos 20 mm down', () => {
    const its = itemsOf(trek.map(({ day, hour }) => ({ day, hour })))
    const out = autoLayout(bookOf(its), its)
    const first = dayPages(out).filter((x) => x.first)
    expect(first.map((x) => texts(x.p, 'day-line').map((t) => t.text))).toEqual([['Wed 14 Oct 2026'], ['Thu 15 Oct 2026']])
    expect(first.map((x) => texts(x.p, 'day-heading')[0].text)).toEqual(['Day 1', 'Day 2'])
    for (const { p, s } of first) {
      expect(maps(p)).toHaveLength(0)
      expect(texts(p, 'day-heading')[0].box.w).toBeCloseTo(s.w)
      expect(texts(p, 'day-line')[0].box).toEqual({ x: s.x, y: s.y + 12, w: s.w, h: 6 })
      for (const ph of photosOn(p)) expect(ph.box.y).toBeGreaterThanOrEqual(s.y + 20 - 1e-6)
    }
  })

  test('a day with altitude but no route points: the line has the altitude, there is no map', () => {
    // Day 2's fixes are at 0,0 (bad), so the route has no day 2 points.
    const its = itemsOf([...trek.slice(0, 4), { day: 2, hour: 9, gps: [0, 0], alt: 3440 }, { day: 2, hour: 13, gps: [0, 0], alt: 4384 }])
    const first = dayPages(autoLayout(bookOf(its), its)).filter((x) => x.first)
    expect(maps(first[0].p)).toHaveLength(1)
    expect(maps(first[1].p)).toHaveLength(0)
    expect(texts(first[1].p, 'day-line')[0].text).toBe('Thu 15 Oct 2026 · up to 4,380 m')
    expect(texts(first[1].p, 'day-line')[0].box.w).toBeCloseTo(first[1].s.w)
  })

  test('altitude without any usable route: line with altitude, no map', () => {
    const its = itemsOf([{ day: 1, hour: 8, gps: [27.687, 86.731], alt: 2860 }, { day: 1, hour: 9 }])
    const [first] = dayPages(autoLayout(bookOf(its), its)).filter((x) => x.first)
    expect(maps(first.p)).toHaveLength(0)
    expect(texts(first.p, 'day-line')[0].text).toBe('Wed 14 Oct 2026 · up to 2,860 m')
  })

  test('a day with named photos keeps its place heading', () => {
    const its = itemsOf(trek)
    const out = autoLayout(bookOf(its, { p0: 'Namche Bazaar', p1: 'Namche Bazaar' }), its)
    expect(dayPages(out).filter((x) => x.first).map((x) => texts(x.p, 'day-heading')[0].text)).toEqual(['Day 1 · Namche Bazaar', 'Day 2'])
  })

  test('a very long place heading on A5 beside a map shrinks to fit its width on one line', () => {
    const its = itemsOf(trek)
    const long = 'Llanfairpwllgwyngyll Railway Station and the Gardens Visitor Centre'
    const b: Book = { ...bookOf(its, { p0: long, p1: long }), trim: { w: 148, h: 210, preset: 'A5' } }
    const first = dayPages(autoLayout(b, its)).filter((x) => x.first)
    const [h] = texts(first[0].p, 'day-heading')
    expect(maps(first[0].p)).toHaveLength(1)
    expect(h.text).toBe(`Day 1 · ${long}`)
    const diaryPt = h.sizePt / sizeFactor('day-heading', h.font)
    expect(diaryPt).toBeLessThan(26)
    expect(fitWidth(h.text, h.box.w, 0.55)).toBeGreaterThanOrEqual(diaryPt - 1e-9)
    // a short heading keeps its full size
    const [short] = texts(first[1].p, 'day-heading')
    expect(short.sizePt / sizeFactor('day-heading', short.font)).toBe(26)
  })

  test('a long real route\'s map survives save and load', () => {
    const specs: Spec[] = Array.from({ length: 300 }, (_, i) => ({
      day: 1 + Math.floor(i / 150), hour: 6 + Math.floor((i % 150) / 10), min: (i % 10) * 5,
      gps: [27.6 + i * 0.002, 86.7 + Math.sin(i / 10) * 0.02],
    }))
    const its = itemsOf(specs)
    const out = autoLayout(bookOf(its), its)
    const before = out.pages.flatMap(maps)
    expect(before).toHaveLength(2)
    const back = fromJson(toJson(out)).pages.flatMap(maps)
    expect(back).toEqual(before)
  })
})

describe('sunrise and sunset on captions', () => {
  // Kathmandu, 14 Oct 2026: the sun rises at about 00:15 UTC (06:00 local).
  const ktm: [number, number] = [27.7172, 85.324]
  test('a dawn photo with gps and utc gets "sunrise"; one without utc keeps the plain caption', () => {
    const its = itemsOf([
      { day: 1, hour: 6, min: 10, gps: ktm, utc: Date.UTC(2026, 9, 14, 0, 25) },
      { day: 1, hour: 6, min: 12, gps: ktm },
      { day: 1, hour: 12, gps: ktm, utc: Date.UTC(2026, 9, 14, 6, 15) },
    ])
    const out = autoLayout(bookOf(its), its)
    const caps = out.pages.flatMap((p) => photosOn(p)).map((e) => e.caption)
    expect(caps).toEqual(['Day 1 · sunrise', 'Day 1 · 14 Oct', 'Day 1 · 14 Oct'])
  })
  test('an evening photo gets "sunset"', () => {
    const its = itemsOf([{ day: 1, hour: 17, min: 40, gps: ktm, utc: Date.UTC(2026, 9, 14, 11, 55) }])
    const caps = autoLayout(bookOf(its), its).pages.flatMap((p) => photosOn(p)).map((e) => e.caption)
    expect(caps).toEqual(['Day 1 · sunset'])
  })
})
