import { describe, expect, test } from 'vitest'
import { newBook, uid, type Book, type CoverDesign, type Element, type Page, type StyleId } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { PAGE_PRESETS } from '../../src/core/units'
import { layoutCover } from '../../src/core/layout/coverLayout'
import { pageSide } from '../../src/core/layout/spreads'
import { isPanoramaHalf } from '../../src/core/layout/panorama'
import { STYLES, roleDefault } from '../../src/core/styles'
import { maxVolumes, splitPoints, volumeLabel, volumePages } from '../../src/core/pdf/volumes'

type TextEl = Extract<Element, { type: 'text' }>

const page = (kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id: uid(), kind, background: 'lined', elements, ...(day !== undefined ? { day } : {}) })
const hero: MediaItem = { id: 'h', relPath: 'h.jpg', size: 1, kind: 'jpg', takenAt: '2024-11-05T09:00:00', camera: 'c', orientation: 1, width: 4000, height: 3000 }

/** cover, crew, dedication, `days` days of `per` content pages, back (total a multiple of 4 when days*per is). */
function pagesOf(days: number, per: number, withDays = true): Page[] {
  const body = Array.from({ length: days * per }, (_, i) => page('content', withDays ? Math.floor(i / per) + 1 : undefined))
  return [page('cover'), page('crew'), page('dedication'), ...body, page('back')]
}
const bookOf = (pages: Page[], design: CoverDesign = 'kraft', trim = 'A5'): Book => {
  const b = newBook('Goa 2024', 'Atish')
  const { w, h } = PAGE_PRESETS[trim]
  return { ...b, trim: { w, h, preset: trim }, cover: { design }, pages }
}

describe('splitPoints', () => {
  test('every point is odd', () => {
    const pages = [page('cover'), ...Array.from({ length: 38 }, (_, i) => page('content', Math.floor(i / 4) + 1)), page('back')]
    const pts = splitPoints(pages, 3)
    expect(pts).toHaveLength(2)
    for (const i of pts) expect(i % 2).toBe(1)
  })

  test('points land on day starts when one is near', () => {
    const pages = pagesOf(10, 4)
    const pts = splitPoints(pages, 3)
    expect(pts).toHaveLength(2)
    for (const i of pts) expect(pages[i].day).not.toBe(pages[i - 1].day)
  })

  test('without day numbers it splits near the middle at an odd index', () => {
    const pages = pagesOf(10, 4, false)
    const pts = splitPoints(pages, 2)
    expect(pts).toHaveLength(1)
    expect(pts[0] % 2).toBe(1)
    expect(Math.abs(pts[0] - pages.length / 2)).toBeLessThanOrEqual(2)
    expect(volumeLabel(2, pages)).toBe('Volume 2')
  })

  test('the count is clamped and no volume is left without body pages', () => {
    const pages = [page('cover'), ...Array.from({ length: 10 }, () => page('content')), page('back')]
    expect(maxVolumes(pages)).toBeLessThan(50)
    const pts = splitPoints(pages, 50)
    expect(pts).toHaveLength(maxVolumes(pages) - 1)
    const vols = volumePages(bookOf(pages), pages, 50)
    expect(vols).toHaveLength(maxVolumes(pages))
    for (const v of vols) expect(v.some(p => p.kind === 'content')).toBe(true)
  })

  test('a panorama pair is never split', () => {
    const half = (side: 'left' | 'right'): Element =>
      ({ id: uid(), type: 'photo', box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, photoId: 'p', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', panorama: { id: 'pan', half: side } } as Element)
    const pages = [page('cover'), ...Array.from({ length: 38 }, () => page('content')), page('back')]
    pages[19] = page('content', undefined, [half('left')])
    pages[20] = page('content', undefined, [half('right')])
    const pts = splitPoints(pages, 2)
    for (const i of pts) {
      expect(i).not.toBe(20)
      expect(pages[i].elements.some(e => isPanoramaHalf(e) && (e as { panorama: { half: string } }).panorama.half === 'right')).toBe(false)
    }
  })
})

describe('volumeLabel', () => {
  test('names the days a volume covers', () => {
    const pages = [page('cover'), ...[7, 8, 9, 10, 11, 12].map(d => page('content', d)), page('back')]
    expect(volumeLabel(2, pages)).toBe('Volume 2 · Days 7–12')
    expect(volumeLabel(3, [page('cover'), page('content', 7), page('content', 7), page('back')])).toBe('Volume 3 · Day 7')
  })
})

describe('volumePages', () => {
  const pages = pagesOf(10, 4)
  const book = bookOf(pages)
  const vols = volumePages(book, pages, 3)

  test('each volume is a cover to a back page, padded to a multiple of 4', () => {
    expect(vols).toHaveLength(3)
    for (const v of vols) {
      expect(v.length % 4).toBe(0)
      expect(v[0].kind).toBe('cover')
      expect(v[v.length - 1].kind).toBe('back')
    }
  })

  test('only volume 1 has the crew and dedication pages', () => {
    expect(vols[0].some(p => p.kind === 'crew')).toBe(true)
    expect(vols[0].some(p => p.kind === 'dedication')).toBe(true)
    for (const v of vols.slice(1)) expect(v.some(p => p.kind === 'crew' || p.kind === 'dedication')).toBe(false)
  })

  test('body pages keep their side', () => {
    for (const v of vols) v.forEach((p, i) => {
      if (p.kind !== 'content') return
      expect(pageSide(i)).toBe(pageSide(pages.findIndex(q => q.id === p.id)))
    })
  })

  test('every body page is in exactly one volume', () => {
    const ids = vols.flatMap(v => v.filter(p => p.kind === 'content').map(p => p.id))
    expect(ids.sort()).toEqual(pages.filter(p => p.kind === 'content').map(p => p.id).sort())
  })

  test('no split returns the pages unchanged', () => {
    expect(volumePages(book, pages, 1)).toEqual([pages])
  })
})

describe('the volume line on the cover', () => {
  const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

  for (const dates of [false, true]) for (const design of ['kraft', 'cloth', 'photo', 'illustrated'] as CoverDesign[]) {
    test(`${design}${dates ? ' with dates' : ''}: under the title or dates, overlapping nothing`, () => {
      const base = { ...bookOf([], design), dateRange: dates ? ['2024-11-05', '2024-11-20'] as [string, string] : null }
      const cover = layoutCover(base, { design }, [hero])
      const pages = [cover, page('crew'), page('dedication'), ...Array.from({ length: 36 }, (_, i) => page('content', Math.floor(i / 4) + 1)), page('back')]
      const vol = volumePages({ ...base, pages }, pages, 2)[1]
      const line = vol[0].elements.find((e): e is TextEl => e.type === 'text' && e.text.startsWith('Volume 2'))!
      expect(line).toBeDefined()
      expect(line.text.startsWith('Volume 2')).toBe(true)
      const anchor = vol[0].elements.find((e): e is TextEl => e.type === 'text' && e.role === (dates ? 'dates' : 'title'))!
      expect(line.box.y).toBeGreaterThanOrEqual(anchor.box.y + anchor.box.h - 1e-6)
      expect(line.sizePt).toBeGreaterThanOrEqual(7)
      expect(line.sizePt).toBeLessThanOrEqual(16)
      for (const e of vol[0].elements) if (e !== line) expect(overlaps(line.box, e.box), e.type).toBe(false)
    })
  }

  for (const theme of Object.keys(STYLES) as StyleId[]) for (const design of ['kraft', 'cloth', 'photo', 'illustrated'] as CoverDesign[]) {
    test(`${theme} ${design}: the volume line is in the cover title's colour`, () => {
      const base = { ...bookOf([], design), theme }
      const cover = layoutCover(base, { design }, [hero])
      const pages = [cover, page('crew'), ...Array.from({ length: 36 }, (_, i) => page('content', Math.floor(i / 4) + 1)), page('back')]
      const vol = volumePages({ ...base, pages }, pages, 2)[1]
      const line = vol[0].elements.find((e): e is TextEl => e.type === 'text' && e.text.startsWith('Volume 2'))!
      const title = vol[0].elements.find((e): e is TextEl => e.type === 'text' && e.role === 'title')!
      expect(line.color).toBe(title.color)
    })
  }

  test('a restyled title lends the line its colour; with no title, the style\'s cover title colour', () => {
    const base = { ...bookOf([], 'cloth') }
    const cover = layoutCover(base, { design: 'cloth' }, [hero])
    const body = Array.from({ length: 36 }, (_, i) => page('content', Math.floor(i / 4) + 1))
    const recoloured = { ...cover, elements: cover.elements.map(e => (e.type === 'text' && e.role === 'title' ? { ...e, color: '#ff0000' } : e)) }
    const lineOf = (c: Page) => {
      const pages = [c, ...body, page('back')]
      return volumePages({ ...base, pages }, pages, 2)[1][0].elements.find((e): e is TextEl => e.type === 'text' && e.text.startsWith('Volume 2'))!
    }
    expect(lineOf(recoloured).color).toBe('#ff0000')
    const untitled = { ...cover, elements: cover.elements.filter(e => !(e.type === 'text' && e.role === 'title')) }
    expect(lineOf(untitled).color).toBe(roleDefault(base.theme, 'cloth', 'title', 'cover').color)
  })
})
