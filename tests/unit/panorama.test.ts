import { describe, expect, it } from 'vitest'
import type { Book, Element, Page } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { layoutArea, layoutPhotos } from '../../src/core/layout/pageLayouts'
import { isPanoramaHalf, makePanorama, panoramaBoxes, panoramaFacing, panoramaPartner, unmakePanorama } from '../../src/core/layout/panorama'
import { FULL_CROP, removeElement, setAllPhotoFrames, setCrop, setPhoto, setPhotoFilter } from '../../src/core/ops'
import { fromJson, toJson } from '../../src/core/serialize'

type PhotoEl = Extract<Element, { type: 'photo' }>
const photo = (id: string, extra: Partial<PhotoEl> = {}): PhotoEl =>
  ({ id, type: 'photo', box: { x: 20, y: 20, w: 50, h: 50 }, rotation: 3, photoId: 'a.jpg', crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, frame: 'polaroid', ...extra })
const heading = (id: string, bottom: number): Element =>
  ({ id, type: 'text', box: { x: 10, y: bottom - 10, w: 80, h: 10 }, rotation: 0, text: 'Day', font: 'kalam', sizePt: 20, color: '#000', align: 'left', role: 'day-heading' })
const tape = (id: string): Element => ({ id, type: 'tape', box: { x: 5, y: 5, w: 10, h: 5 }, rotation: 0, color: '#fc0' })
// the tape on photo e1: at its rotated top-centre
const ownTape = (id: string): Element => ({ id, type: 'tape', box: { x: 40, y: 15, w: 10, h: 8 }, rotation: 0, color: '#fc0' })
const page = (id: string, elements: Element[] = [], kind: Page['kind'] = 'content'): Page => ({ id, kind, background: 'lined', elements })
// index 0 right, 1 left, 2 right, 3 left, 4 right (back)
function book(pages: Page[]): Book { return { ...newBook('T', 'A'), pages } }
const pages5 = (): Page[] => [page('cover', [], 'cover'), page('p1', [photo('e1', { filter: 'sepia', caption: 'Hi' }), ownTape('t1'), tape('t3')]), page('p2', [tape('t2')]), page('p3'), page('back', [], 'back')]
const el = (b: Book, pi: number, i = 0) => b.pages[pi].elements[i] as PhotoEl

describe('panoramaFacing', () => {
  it('left page faces the next page, right page the previous one', () => {
    const b = book(pages5())
    expect(panoramaFacing(b, 1)).toBe(2)
    const c = book([page('cover', [], 'cover'), page('p1'), page('p2', [photo('e')]), page('p3'), page('back', [], 'back')])
    expect(panoramaFacing(c, 2)).toBe(1)
  })
  it('is null for page 0, the back page, a busy or non-content facing page, and two photos', () => {
    const b = book(pages5())
    expect(panoramaFacing(b, 0)).toBeNull()
    expect(panoramaFacing(b, 4)).toBeNull()
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [photo('a')]), page('p2', [photo('b')])]), 1)).toBeNull()
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [photo('a')]), page('p2', [], 'notes')]), 1)).toBeNull()
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [photo('a'), photo('b')]), page('p2')]), 1)).toBeNull()
  })
  it('is null for a left page with no page after it', () => {
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [photo('a')])]), 1)).toBeNull()
  })
})

describe('makePanorama', () => {
  it('spans both pages from a left page', () => {
    const out = makePanorama('p1')(book(pages5()))
    const l = el(out, 1), r = el(out, 2)
    expect(l.box).toEqual({ x: -3, y: -3, w: 412.4, h: 209.2 })
    expect(r.box).toEqual({ x: -206.2, y: -3, w: 412.4, h: 209.2 })
    for (const h of [l, r]) {
      expect(h.photoId).toBe('a.jpg'); expect(h.filter).toBe('sepia'); expect(h.crop).toEqual(FULL_CROP)
      expect(h.frame).toBe('none'); expect(h.rotation).toBe(0)
    }
    expect(l.panorama!.id).toBe(r.panorama!.id)
    expect([l.panorama!.half, r.panorama!.half]).toEqual(['left', 'right'])
    expect(out.pages[1].elements.map(e => e.id)).toEqual(['e1', 't3'])
    expect(l.caption).toBe('Hi'); expect(r.caption).toBe('Hi')
    expect(out.pages[2].elements.slice(1)).toEqual(book(pages5()).pages[2].elements)
    expect(isPanoramaHalf(l)).toBe(true)
  })
  it('gives the same result from a right page', () => {
    const b = book([page('c', [], 'cover'), page('p1'), page('p2', [photo('e1')]), page('p3'), page('back', [], 'back')])
    const out = makePanorama('p2')(b)
    expect(el(out, 1).box.x).toBe(-3); expect(el(out, 1).panorama!.half).toBe('left')
    expect(el(out, 2).box.x).toBe(-206.2); expect(el(out, 2).id).toBe('e1')
  })
  it('does nothing when it is not offered', () => {
    const b = book(pages5())
    expect(makePanorama('p3')(b)).toBe(b)
  })
  it('puts the top 2 mm under a heading on one page', () => {
    const p = pages5(); p[2] = page('p2', [heading('h', 30)])
    const out = makePanorama('p1')(book(p))
    expect(el(out, 1).box.y).toBe(32); expect(el(out, 2).box.y).toBe(32)
  })
  it('uses the lower of two headings', () => {
    const p = pages5(); p[1] = page('p1', [photo('e1'), heading('h1', 30)]); p[2] = page('p2', [heading('h2', 40)])
    const b = book(p)
    expect(panoramaBoxes(b, 1).left.y).toBe(42)
    const out = makePanorama('p1')(b)
    expect(el(out, 1).box.y).toBe(42); expect(el(out, 2).box.y).toBe(42)
    expect(el(out, 1).box.h).toBe(203.2 + 3 - 42)
  })
})

describe('partner-aware ops', () => {
  const made = () => makePanorama('p1')(book(pages5()))
  it('setCrop on either half changes both', () => {
    const b = made(), crop = { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }
    for (const [pid, eid] of [['p1', 'e1'], ['p2', el(b, 2).id]] as const) {
      const out = setCrop(pid, eid, crop)(b)
      expect(el(out, 1).crop).toEqual(crop); expect(el(out, 2).crop).toEqual(crop)
    }
  })
  it('setPhoto changes both', () => {
    const out = setPhoto('p1', 'e1', 'b.jpg')(setCrop('p1', 'e1', { x: 0, y: 0, w: 0.5, h: 0.5 })(made()))
    expect(el(out, 1).photoId).toBe('b.jpg'); expect(el(out, 2).photoId).toBe('b.jpg')
    expect(el(out, 2).crop).toEqual(FULL_CROP)
  })
  it('setPhotoFilter changes both', () => {
    const b = made()
    const out = setPhotoFilter('p2', el(b, 2).id, 'bw')(b)
    expect(el(out, 1).filter).toBe('bw'); expect(el(out, 2).filter).toBe('bw')
    const none = setPhotoFilter('p1', 'e1', null)(out)
    expect('filter' in el(none, 1)).toBe(false); expect('filter' in el(none, 2)).toBe(false)
  })
  it('removeElement on either half removes both', () => {
    const b = made()
    for (const [pid, eid] of [['p1', 'e1'], ['p2', el(b, 2).id]] as const) {
      const out = removeElement(pid, eid)(b)
      expect(out.pages[1].elements.map(e => e.id)).toEqual(['t3']); expect(out.pages[2].elements.map(e => e.id)).toEqual(['t2'])
    }
  })
  it('setAllPhotoFrames leaves halves at none', () => {
    const out = setAllPhotoFrames('polaroid')(made())
    expect(el(out, 1).frame).toBe('none'); expect(el(out, 2).frame).toBe('none')
  })
  it('finds the partner', () => {
    const b = made()
    expect(panoramaPartner(b, 'p1', 'e1')).toEqual({ pageId: 'p2', elId: el(b, 2).id })
    expect(panoramaPartner(b, 'p1', 't1')).toBeNull()
  })
})

describe('unmakePanorama', () => {
  it('puts one ordinary photo on the left page', () => {
    const b = makePanorama('p1')(book(pages5()))
    const rid = el(b, 2).id
    const out = unmakePanorama('p2', rid)(b)
    expect(out.pages[2].elements).toEqual(book(pages5()).pages[2].elements)
    const p = el(out, 1)
    expect(out.pages[1].elements.map(e => e.id)).toEqual(['e1', 't3'])
    expect(p.caption).toBe('Hi')
    expect(p.crop).toEqual(FULL_CROP); expect(p.filter).toBe('sepia'); expect('panorama' in p).toBe(false)
    expect(p.frame).toBe('none'); expect(p.rotation).toBe(0)
    const a = layoutArea(out, { ...out.pages[1], elements: [] }, 1)
    expect(p.box).toEqual({ x: a.x + 2, y: a.y + 2, w: a.w - 4, h: a.h - 4 })
  })
})

describe('layoutPhotos', () => {
  it('skips panorama halves', () => {
    const half = photo('h', { panorama: { id: 'x', half: 'left' } })
    expect(layoutPhotos(page('p', [half, photo('o')])).map(e => e.id)).toEqual(['o'])
  })
})

describe('serialize', () => {
  it('round-trips a panorama pair', () => {
    const b = makePanorama('p1')(book(pages5()))
    expect(fromJson(toJson(b))).toEqual(b)
  })
  it('rejects a panorama with a bad half like other bad element fields', () => {
    const o = JSON.parse(toJson(makePanorama('p1')(book(pages5()))))
    o.pages[1].elements[0].panorama.half = 'middle'
    const back = fromJson(JSON.stringify(o))
    expect(back.pages[1].elements.some(e => e.id === 'e1')).toBe(false)
  })
})
