import { describe, expect, it } from 'vitest'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { setBackDesign, setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Page } from '../../src/core/model'
import { setPrintShop } from '../../src/core/ops'
import { paperSpec } from '../../src/core/paper'
import { printShopOf, spineColor, spineInk, spineText, spineWidthMm } from '../../src/core/pdf/printShop'

const page = (o: Partial<Page> = {}): Page => ({ id: 'p', kind: 'back', background: 'plain', elements: [], ...o })

describe('spineWidthMm', () => {
  it('softcover from the page count', () => {
    expect(spineWidthMm(100, { binding: 'softcover' })).toMatchObject({ mm: 7.2, estimate: false })
    expect(spineWidthMm(100, undefined)).toMatchObject({ mm: 7.2 })
  })
  it('hardcover table', () => {
    const hc = { binding: 'hardcover' as const }
    expect([24, 84, 85, 334, 10].map((n) => spineWidthMm(n, hc).mm)).toEqual([6, 6, 13, 25, 6])
    expect(spineWidthMm(334, hc).estimate).toBe(false)
  })
  it('hardcover above the table is an estimate', () => {
    const r = spineWidthMm(335, { binding: 'hardcover' })
    expect(r.estimate).toBe(true)
    expect(r.mm).toBeGreaterThan(25)
    expect(r.mm).toBeLessThan(26)
    expect(spineWidthMm(800, { binding: 'hardcover' }).mm).toBe(54)
  })
  it('a typed width wins', () => {
    expect(spineWidthMm(100, { binding: 'softcover', spineMm: 9.5 })).toEqual({ mm: 9.5, estimate: false, typed: true })
    expect(spineWidthMm(300, { binding: 'hardcover', spineMm: 9.5 })).toMatchObject({ mm: 9.5, typed: true })
  })
})

describe('printShopOf', () => {
  it('defaults', () => {
    const b = newBook('T', 'A')
    expect(printShopOf(b)).toMatchObject({ binding: 'softcover', wrapMm: b.bleed, maxPages: 200 })
    expect(printShopOf({ ...b, printShop: { binding: 'hardcover' } }).wrapMm).toBe(20)
    expect(printShopOf({ ...b, printShop: { binding: 'hardcover', wrapMm: 12, maxPages: 90 } })).toMatchObject({ wrapMm: 12, maxPages: 90 })
  })
})

describe('spineText', () => {
  it('none for a thin book or a narrow spine', () => {
    expect(spineText('Goa', null, 10, 210, 80)).toMatchObject({ text: null, reason: 'thin-book' })
    expect(spineText('Goa', null, 5.9, 210, 84)).toMatchObject({ text: null, reason: 'narrow' })
  })
  it('fits a short title', () => {
    const r = spineText('Goa', null, 8, 210, 120)
    expect(r.reason).toBe('ok')
    expect(r.text).toBe('Goa')
    expect(r.sizePt).toBeLessThanOrEqual(14)
  })
  it('cuts a long title with an ellipsis', () => {
    const r = spineText('x'.repeat(200), null, 10, 210, 120)
    expect(r.reason).toBe('cut')
    expect(r.text!.endsWith('…')).toBe(true)
    expect(r.sizePt).toBeGreaterThanOrEqual(6)
  })
  it('keeps the volume number when cutting', () => {
    expect(spineText('Goa', 2, 10, 210, 120).text).toBe('Goa · 2')
    const r = spineText('x'.repeat(200), 2, 10, 210, 120)
    expect(r.reason).toBe('cut')
    expect(r.text!.endsWith('… · 2')).toBe(true)
  })
  it('estimates 0.7 em a character, erring towards cut', () => {
    // 190 mm of spine length at 6 pt (2.117 mm an em): 149 characters at 0.6 em, 128 at 0.7 em.
    const r = spineText('x'.repeat(140), null, 10, 210, 120)
    expect(r).toMatchObject({ reason: 'cut', sizePt: 6 })
    expect([...r.text!]).toHaveLength(128)
    expect(spineText('x'.repeat(128), null, 10, 210, 120).reason).toBe('ok')
  })
  it('a blank title is "Travel Book" on the spine, and a title is kept to one line', () => {
    expect(spineText('', 2, 10, 210, 120).text).toBe('Travel Book · 2')
    expect(spineText('   ', null, 10, 210, 120).text).toBe('Travel Book')
    expect(spineText('Goa\n2024', null, 10, 210, 120).text).toBe('Goa 2024')
  })
})

describe('spineInk / spineColor', () => {
  it('picks the more contrasting ink', () => {
    expect(spineInk('#2b2b2b')).toBe('#f6efe0')
    expect(spineInk('#f3ead8')).toBe('#1f1f1f')
  })
  it('fills from the back page, or the cover colour for a photo back', () => {
    const b = newBook('T', 'A')
    expect(spineColor(page({ bgPhotoId: 'x', background: 'photo' }), page({ kind: 'cover', paperColor: '#334455' }), b)).toBe('#334455')
    expect(spineColor(page({ bgPhotoId: 'x', background: 'photo' }), page({ kind: 'cover' }), b)).toBe('#2b2b2b')
    const back = page({ background: 'kraft' })
    expect(spineColor(back, page({ kind: 'cover' }), b)).toBe(paperSpec(back, b).base)
  })
})

describe('setPrintShop', () => {
  const b = newBook('T', 'A')
  it('merges, removes undefined keys and clears', () => {
    const h = setPrintShop({ binding: 'hardcover' })(b)
    expect(h.printShop).toEqual({ binding: 'hardcover' })
    const t = setPrintShop({ spineMm: 9 })(h)
    expect(t.printShop).toEqual({ binding: 'hardcover', spineMm: 9 })
    expect(setPrintShop({ spineMm: undefined })(t).printShop).toEqual({ binding: 'hardcover' })
    expect('printShop' in setPrintShop(null)(t)).toBe(false)
  })
})

describe('the spine between two different covers', () => {
  const its = Array.from({ length: 6 }, (_, i): MediaItem => ({ id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-05T0${i}:00:00`, camera: 'c', orientation: 1, width: 4000, height: 3000 }))
  const built = () => autoLayout({ ...newBook('T', 'A'), photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
  const spine = (b: Book) => spineColor(b.pages.find((p) => p.kind === 'back')!, b.pages.find((p) => p.kind === 'cover')!, b)
  it('is the back\'s colour whatever the front is', () => {
    for (const front of ['kraft', 'photo', 'collage', 'pattern'] as const) {
      const b = setCoverDesign(front, { items: its, color: '#a84f32' })(built())
      for (const back of ['plain', 'split', 'framed', 'window', 'collage', 'pattern'] as const) expect(spine(setBackDesign(back, its, { color: '#1f6b6b' })(b)), `${front} ${back}`).toBe('#1f6b6b')
      expect(spine(setBackDesign('cloth', its, { clothColor: '#6e2a35' })(b))).toBe('#6e2a35')
    }
  })
  it('is the front\'s when the back is a photo, and dark when both are', () => {
    const photoBack = (front: Parameters<typeof setCoverDesign>[0], opts = {}) => {
      const b = setBackDesign('photo', its)(setCoverDesign(front, { items: its, ...opts })(built()))
      return [spine(b), paperSpec(b.pages.find((p) => p.kind === 'cover')!, b).base]
    }
    for (const front of ['plain', 'split', 'framed', 'window', 'collage', 'pattern'] as const) expect(photoBack(front, { color: '#a84f32' }), front).toEqual(['#a84f32', '#a84f32'])
    expect(photoBack('cloth', { clothColor: '#6e2a35' })[0]).toBe('#6e2a35')
    for (const front of ['kraft', 'illustrated'] as const) { const [s, base] = photoBack(front); expect(s, front).toBe(base) }
    expect(photoBack('photo')[0]).toBe('#2b2b2b')
  })
})
