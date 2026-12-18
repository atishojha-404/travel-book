import { describe, expect, test } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import type { Features } from '../../src/core/score'
import { safeBox } from '../../src/core/units'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { containBox, pickHero } from '../../src/core/layout/hero'

const p2 = (n: number) => String(n).padStart(2, '0')
const SAFE = { w: 180, h: 260 }

const mk = (id: string, extra: Partial<MediaItem> = {}): MediaItem => ({
  id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt: '2024-11-05T09:00:00', camera: 'cam', orientation: 1, width: 4000, height: 3000, ...extra,
})
const feat = (sharpness: number, extra: Partial<Features> = {}): Features => ({ sharpness, meanLuma: 128, clipped: 0, dhash: '0'.repeat(16), isScreenshot: false, ...extra })

describe('pickHero', () => {
  const day = [mk('a'), mk('b'), mk('c')]
  test('highest quality wins; a tie goes to the earlier photo', () => {
    expect(pickHero(day, new Map([['a', feat(1000)], ['b', feat(3000)], ['c', feat(2000)]]), undefined, SAFE)?.id).toBe('b')
    expect(pickHero(day, new Map([['a', feat(3000)], ['b', feat(3000)], ['c', feat(1000)]]), undefined, SAFE)?.id).toBe('a')
  })
  test('skips no features, rejected, excluded, low-dpi and unknown size', () => {
    const items = [mk('nof'), mk('dark'), mk('cover'), mk('small', { width: 800, height: 600 }), mk('nosize', { width: 0, height: 0 }), mk('ok')]
    const f = new Map<string, Features>([
      ['dark', feat(6000, { meanLuma: 10 })], ['cover', feat(6000)], ['small', feat(6000)], ['nosize', feat(6000)], ['ok', feat(10)],
    ])
    expect(pickHero(items, f, 'cover', SAFE)?.id).toBe('ok')
    f.delete('ok')
    expect(pickHero(items, f, 'cover', SAFE)).toBeNull()
  })
  test('a portrait-orientation photo is judged on upright pixels', () => {
    // 4000x3000 with orientation 6 is 3000 wide x 4000 tall: fitted in 180x260 it is 180 wide, so 3000 px / 7.09 in = 423 dpi
    const p = mk('p', { orientation: 6 })
    expect(pickHero([p], new Map([['p', feat(1000)]]), undefined, SAFE)?.id).toBe('p')
    // 2000x1000 px upright-portrait is 1000x2000 after rotation: 130 mm wide in 180x260 -> ~195 dpi, under 200, rejected; unrotated 2000 wide -> 282 dpi
    expect(pickHero([mk('q', { orientation: 6, width: 2000, height: 1000 })], new Map([['q', feat(1000)]]), undefined, SAFE)).toBeNull()
    expect(pickHero([mk('q', { orientation: 1, width: 2000, height: 1000 })], new Map([['q', feat(1000)]]), undefined, SAFE)?.id).toBe('q')
  })
})

describe('containBox', () => {
  const s = { x: 10, y: 20, w: 180, h: 260 }
  test('landscape fills the width, centred vertically', () => {
    const b = containBox(mk('l'), s)
    expect(b.w).toBeCloseTo(180)
    expect(b.h).toBeCloseTo(180 * 3 / 4); expect(b.x).toBeCloseTo(10); expect(b.y).toBeCloseTo(20 + (260 - b.h) / 2)
  })
  test('3:2 landscape gives 180 x 120', () => {
    const b = containBox(mk('l', { width: 3000, height: 2000 }), s)
    expect(b.w).toBeCloseTo(180); expect(b.h).toBeCloseTo(120)
  })
  test('2:3 portrait fills the height; orientation 6 swaps', () => {
    const b = containBox(mk('p', { width: 2000, height: 3000 }), s)
    expect(b.h).toBeCloseTo(260); expect(b.w).toBeCloseTo(260 * 2 / 3); expect(b.x).toBeCloseTo(10 + (180 - b.w) / 2)
    const r = containBox(mk('r', { width: 3000, height: 2000, orientation: 6 }), s)
    expect(r.h).toBeCloseTo(260); expect(r.w).toBeCloseTo(260 * 2 / 3)
  })
})

function setup(counts: number[]) {
  const all: MediaItem[] = []
  counts.forEach((n, d) => { for (let i = 0; i < n; i++) all.push(mk(`d${d}p${i}`, { takenAt: `2024-11-${p2(5 + d)}T${p2(9 + i)}:00:00` })) })
  const b = newBook('Goa 2024', 'Atish')
  const book: Book = { ...b, photos: all.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: all.map((i) => i.id) }
  return { all, book }
}
const shape = (b: Book) => b.pages.map((p) => ({ kind: p.kind, els: p.elements.map((e) => [e.type, e.type === 'photo' ? e.photoId : ''] as const) }))
const contentPhotoIds = (pages: Page[]) => pages.filter((p) => p.kind === 'content').flatMap((p) => p.elements.filter((e): e is Extract<Element, { type: 'photo' }> => e.type === 'photo').map((e) => e.photoId))
const dayPages = (b: Book, day: number) => b.pages.filter((p) => p.kind === 'content' && p.day === day)

describe('autoLayout with heroes', () => {
  test('no features or an empty map gives today\'s output', () => {
    const { all, book } = setup([6, 5])
    const base = shape(autoLayout(book, all))
    expect(shape(autoLayout(book, all, new Map()))).toEqual(base)
    expect(shape(autoLayout(book, all, undefined))).toEqual(base)
  })
  test('a 6-photo day gets a full-page hero after its first page', () => {
    const { all, book } = setup([6, 6])
    const f = new Map<string, Features>(all.map((i) => [i.id, feat(1000)]))
    f.set('d1p4', feat(5000))
    const without = autoLayout(book, all)
    const out = autoLayout(book, all, f)
    expect(dayPages(out, 2).length).toBe(dayPages(without, 2).length + 1)
    const pages = dayPages(out, 2)
    expect(pages[1].elements.length).toBe(1)
    const el = pages[1].elements[0]
    expect(el.type).toBe('photo')
    if (el.type !== 'photo') return
    expect(el.photoId).toBe('d1p4')
    expect(el.frame).toBe('none'); expect(el.rotation).toBe(0); expect(el.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect(el.caption).toBeFalsy()
    expect(contentPhotoIds(out.pages).filter((id) => id === 'd1p4')).toHaveLength(1)
    // fits the safe box of the side its page lands on
    const idx = out.pages.indexOf(pages[1])
    const s = safeBox(out, idx % 2 === 0 ? 'right' : 'left')
    expect(el.box.x).toBeGreaterThanOrEqual(s.x - 1e-6); expect(el.box.x + el.box.w).toBeLessThanOrEqual(s.x + s.w + 1e-6)
    expect(el.box.y).toBeGreaterThanOrEqual(s.y - 1e-6); expect(el.box.y + el.box.h).toBeLessThanOrEqual(s.y + s.h + 1e-6)
  })
  test('a 3-photo day gets no hero; a 4-photo day is first page of 3 plus the hero', () => {
    const { all, book } = setup([3, 4])
    const f = new Map<string, Features>(all.map((i) => [i.id, feat(1000)]))
    f.set('d1p3', feat(5000))
    const out = autoLayout(book, all, f)
    expect(dayPages(out, 1).length).toBe(1)
    const d2 = dayPages(out, 2)
    expect(d2.length).toBe(2)
    expect(d2[0].elements.filter((e) => e.type === 'photo').length).toBe(3)
    expect(d2[1].elements.length).toBe(1)
  })
  test('the cover photo is never the hero and stays in the grid', () => {
    const { all, book } = setup([6])
    const f = new Map<string, Features>(all.map((i) => [i.id, feat(1000)]))
    f.set('d0p0', feat(6000)); f.set('d0p2', feat(3000))
    const out = autoLayout(book, all, f)
    const pages = dayPages(out, 1)
    const heroPage = pages[1]
    expect(heroPage.elements.length).toBe(1)
    expect(heroPage.elements[0].type === 'photo' && heroPage.elements[0].photoId).toBe('d0p2')
    expect(contentPhotoIds(out.pages)).toContain('d0p0')
  })
})
