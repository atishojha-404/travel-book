import { describe, expect, it } from 'vitest'
import type { Book, Element, Page } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { applyLayout, edgeArea, layoutArea, layoutPhotos } from '../../src/core/layout/pageLayouts'
import { fillForPanoramas, isPanoramaHalf, makePanorama, panoramaBoxes, panoramaFacing, panoramaPartner, repairPanoramas, unmakePanorama } from '../../src/core/layout/panorama'
import { FULL_CROP, canDeletePage, deletePage, keepSides, insertPageAfter, insertPagesAfter, removeElement, addElement, brightenPhotos, History, moveElement, setAllPhotoFilters, setPagePaper, setPaperForKind, setPrintMargins, setTrim, setAllPhotoFrames, setCrop, setPhoto, setPhotoFilter } from '../../src/core/ops'
import { commitStroke, recolourDoodle } from '../../src/core/doodle'
import { applyStyle } from '../../src/core/look'
import { fromJson, toJson } from '../../src/core/serialize'
import { setLanguage } from '../../src/core/language'
import { say } from '../../src/core/lang'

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
  it('is null when the free facing page is a chapter opener', () => {
    const opener: Element = { id: 'ct', type: 'text', box: { x: 10, y: 10, w: 80, h: 10 }, rotation: 0, text: 'Paris', font: 'kalam', sizePt: 30, color: '#000', align: 'center', role: 'chapter-title' }
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [photo('a')]), page('p2', [opener])]), 1)).toBeNull()
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [photo('a')]), page('p2', [])]), 1)).toBe(2)
  })
  it('is null when the page itself is a chapter opener, even with an empty facing page', () => {
    const opener: Element = { id: 'ct', type: 'text', box: { x: 10, y: 10, w: 80, h: 10 }, rotation: 0, text: 'Paris', font: 'kalam', sizePt: 30, color: '#000', align: 'center', role: 'chapter-title' }
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [opener, photo('a')]), page('p2', [])]), 1)).toBeNull()
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', []), page('p2', [opener, photo('a')])]), 2)).toBeNull()
  })
  it('is null for a left page with no page after it', () => {
    expect(panoramaFacing(book([page('c', [], 'cover'), page('p1', [photo('a')])]), 1)).toBeNull()
  })
})

describe('makePanorama', () => {
  it('keeps Brighten for print on both halves, and on the way back', () => {
    const pages = pages5()
    pages[1] = page('p1', [photo('e1', { brighten: true })])
    const out = makePanorama('p1')(book(pages))
    expect(el(out, 1).brighten).toBe(true)
    expect(el(out, 2).brighten).toBe(true)
    const back = unmakePanorama('p1', el(out, 1).id)(out)
    expect(el(back, 1).brighten).toBe(true)
  })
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

// cover, then pages at indexes 1..n, then back; 8 pages
const eight = (): Book => book([page('cover', [], 'cover'), page('p1', [photo('e1', { filter: 'sepia' })]), page('p2'), page('p3'), page('p4'), page('p5'), page('p6'), page('back', [], 'back')])
const pairAt = (b: Book, i: number) => {
  const l = b.pages[i]?.elements.find(e => e.type === 'photo' && e.panorama?.half === 'left') as PhotoEl | undefined
  const r = b.pages[i + 1]?.elements.find(e => e.type === 'photo' && e.panorama?.half === 'right') as PhotoEl | undefined
  return !!l && !!r && l.panorama!.id === r.panorama!.id && i % 2 === 1
}
const panoIndex = (b: Book) => b.pages.findIndex(p => p.elements.some(e => e.type === 'photo' && e.panorama?.half === 'left'))

describe('keeping panoramas whole', () => {
  it('insert before a panorama: still a pair on one spread, a blank page before it, multiple of 4', () => {
    const out = insertPageAfter(0)(makePanorama('p1')(eight()))
    const i = panoIndex(out)
    expect(pairAt(out, i)).toBe(true)
    expect(out.pages[i - 1]).toMatchObject({ kind: 'content', elements: [] })
    expect(out.pages.length % 4).toBe(0)
  })
  it('fillForPanoramas marks the pages it makes as filler', () => {
    const b = makePanorama('p1')(eight()) // pair on 1/2: a left page
    const out = fillForPanoramas([b.pages[0], page('x'), ...b.pages.slice(1)], { background: 'lined' }) // one page earlier pushes it onto a right page
    expect(out.filter(p => p.filler)).toHaveLength(1)
    expect(out.filter(p => p.filler)[0]).toMatchObject({ kind: 'content', elements: [] })
  })
  it('an empty filler before a pair goes, but an empty page from insertPageAfter stays', () => {
    const s = insertPageAfter(0)(makePanorama('p1')(eight()))
    const fillId = s.pages[panoIndex(s) - 1].id
    expect(s.pages.find(p => p.id === fillId)!.filler).toBe(true)
    expect(insertPageAfter(0)(s).pages.some(p => p.id === fillId)).toBe(false)
    const asMine: Book = { ...s, pages: s.pages.map(p => (p.id === fillId ? { ...p, filler: undefined } : p)) }
    expect(insertPageAfter(0)(asMine).pages.some(p => p.id === fillId)).toBe(true)
  })
  it('a filler with an element on it is kept', () => {
    const s = insertPageAfter(0)(makePanorama('p1')(eight()))
    const fillId = s.pages[panoIndex(s) - 1].id
    const used: Book = { ...s, pages: s.pages.map(p => (p.id === fillId ? { ...p, elements: [tape('tf')] } : p)) }
    expect(insertPageAfter(0)(used).pages.some(p => p.id === fillId)).toBe(true)
  })
  it('fromJson keeps filler: true, drops other values, and old files load unchanged', () => {
    const b = book([page('cover', [], 'cover'), { ...page('a'), filler: true }, page('b'), page('back', [], 'back')])
    const read = fromJson(toJson(b))
    expect(read.pages[1].filler).toBe(true)
    expect('filler' in read.pages[2]).toBe(false)
    const bad = JSON.parse(toJson(b)); bad.pages[2].filler = 'x'; bad.pages[1].filler = false
    const r2 = fromJson(JSON.stringify(bad))
    expect('filler' in r2.pages[1]).toBe(false)
    expect('filler' in r2.pages[2]).toBe(false)
  })
  it('two panoramas later in the book, one page inserted early: both valid, multiple of 4', () => {
    const b0 = eight()
    const pages = [...b0.pages.slice(0, 3), page('q1', [photo('f1')]), page('q2'), ...b0.pages.slice(3)]
    pages[1] = { ...pages[1], elements: [photo('e1')] }
    let b = { ...b0, pages }
    b = makePanorama('q1')(makePanorama('p1')(b))
    const out = insertPageAfter(0)(b)
    const idx = out.pages.map((p, i) => (p.elements.some(e => e.type === 'photo' && e.panorama?.half === 'left') ? i : -1)).filter(i => i >= 0)
    expect(idx).toHaveLength(2)
    for (const i of idx) expect(pairAt(out, i)).toBe(true)
    expect(out.pages.length % 4).toBe(0)
  })
  it('delete a page before a panorama: valid pair, blank page before it, multiple of 4', () => {
    const b0 = eight()
    const b = makePanorama('p3')({ ...b0, pages: b0.pages.map(p => (p.id === 'p3' ? { ...p, elements: [photo('e3')] } : p.id === 'p2' ? { ...p, elements: [photo('e2')] } : p)) })
    const out = deletePage('p1')(b)
    const i = panoIndex(out)
    expect(pairAt(out, i)).toBe(true)
    expect(out.pages[i - 1]).toMatchObject({ kind: 'content', elements: [] })
    expect(out.pages.length % 4).toBe(0)
  })
  it('pages before a panorama can be removed: the filler is consumed by the next delete', () => {
    const b0 = eight()
    const b = makePanorama('p3')({ ...b0, pages: b0.pages.map(p => (p.id === 'p3' ? { ...p, elements: [photo('e3')] } : p.id === 'p2' ? { ...p, elements: [photo('e2')] } : p)) })
    const one = deletePage('p1')(b)
    const i = panoIndex(one)
    const filler = one.pages[i - 1]
    expect(filler.elements).toEqual([])
    expect(canDeletePage(one, filler.id)).toBe(false)
    const two = deletePage(one.pages[i - 2].id)(one)
    expect(pairAt(two, panoIndex(two))).toBe(true)
    expect(two.pages.some(p => p.id === filler.id)).toBe(false)
    // two content pages went (the filler and the page), none came back; re-padding only adds blank notes pages
    const content = (x: Book) => x.pages.filter(p => p.kind === 'content').length
    expect(content(two)).toBe(content(one) - 2)
    expect(two.pages.length % 4).toBe(0)
    expect(two.pages[two.pages.length - 1].kind).toBe('back')
  })
  it('insertPageAfter / insertPagesAfter the left half page land after the right half page', () => {
    const b = makePanorama('p1')(eight())
    const a = insertPageAfter(1)(b)
    expect(a.pages[3].elements).toHaveLength(0); expect(a.pages[3].kind).toBe('content')
    expect(pairAt(a, 1)).toBe(true)
    const np = page('new', [])
    const c = insertPagesAfter(1, [np])(b)
    expect(c.pages[3].id).toBe('new'); expect(pairAt(c, 1)).toBe(true)
  })
  it('deleting the page holding the right half leaves an ordinary edge-to-edge photo', () => {
    const b = makePanorama('p1')(eight())
    const out = deletePage(b.pages[2].id)(b)
    const p = out.pages[1].elements[0] as PhotoEl
    expect('panorama' in p).toBe(false)
    expect(p.box).toEqual(edgeArea(out, out.pages[1], 1))
    expect(p.crop).toEqual(FULL_CROP); expect(p.filter).toBe('sepia'); expect(p.rotation).toBe(0)
  })
  it('keepSides does not shift halves that change side, but shifts other contents', () => {
    const b = makePanorama('p1')(eight())
    const other = page('o', [photo('z')])
    const before = [b.pages[0], b.pages[1], b.pages[2], other]
    const after = [b.pages[0], b.pages[1], other, b.pages[2]] // the halves' page 2 and `other` swap sides
    const out = keepSides(b, before, after)
    expect((out[3].elements[0] as PhotoEl).box.x).toBe(-b.trim.w - 3) // right half moved 2 -> 3
    expect((out[2].elements[0] as PhotoEl).box.x).not.toBe(20) // ordinary photo moved 3 -> 2
  })
  it('page insert and load keep a moved heading from re-fitting the panorama', () => {
    const b0 = makePanorama('p1')(eight())
    const withHead = { ...b0, pages: b0.pages.map((p, i) => (i === 1 ? { ...p, elements: [...p.elements, heading('h', 20)] } : p)) }
    // fitted for no heading; now the heading sits on the page, a re-fit would move the top
    expect(panoramaBoxes(withHead, 1).left.y).not.toBe(el(withHead, 1).box.y)
    const ins = insertPageAfter(5)(withHead)
    expect(el(ins, 1).box).toEqual(el(withHead, 1).box); expect(el(ins, 2).box).toEqual(el(withHead, 2).box)
    const back = fromJson(toJson(withHead))
    expect(el(back, 1).box).toEqual(el(withHead, 1).box)
    const rm = removeElement('p3', 'none')(withHead)
    expect(el(rm, 1).box).toEqual(el(withHead, 1).box)
  })
  it('a filler page gets the paper Add page would give it at its own position', () => {
    const e0 = eight()
    const b0 = makePanorama('p3')({ ...e0, pages: e0.pages.map(p => (p.id === 'p3' ? { ...p, elements: [photo('e3')] } : p)) }) // pair on pages 3/4
    // p2 holds a photo, so it is not an empty page the insert could use up as the filler
    const pages = b0.pages.map(p => (p.id === 'p2' ? { ...p, background: 'dots' as Page['background'], elements: [photo('e2')] } : p))
    const b = { ...b0, pages }
    const out = insertPageAfter(0)(b)
    const i = panoIndex(out)
    expect(out.pages[i - 1].elements).toHaveLength(0)
    expect(out.pages[i - 1].background).toBe(out.pages[i - 2].background)
    expect(out.pages[i - 1].background).toBe('dots')
  })
  it('setTrim and setPrintMargins re-fit both halves', () => {
    const b = makePanorama('p1')(eight())
    const t = setTrim({ w: 210, h: 297, preset: 'a4' })(b)
    expect(el(t, 1).box).toEqual(panoramaBoxes(t, 1).left); expect(el(t, 2).box).toEqual(panoramaBoxes(t, 1).right)
    expect(el(t, 1).box.w).toBe(2 * 210 + 6)
    const m = setPrintMargins({ bleed: 5 })(b)
    expect(el(m, 1).box).toEqual(panoramaBoxes(m, 1).left); expect(el(m, 2).box.x).toBe(-b.trim.w - 5)
  })
  it('repairPanoramas turns a lone half into a photo and leaves a valid book alone', () => {
    const lone = { ...eight(), pages: eight().pages.map(p => (p.id === 'p1' ? { ...p, elements: [photo('e1', { panorama: { id: 'x', half: 'left' } })] } : p)) }
    const out = repairPanoramas(lone)
    expect('panorama' in (el(out, 1))).toBe(false)
    const ok = makePanorama('p1')(eight())
    expect(repairPanoramas(ok)).toBe(ok)
  })
  it('fillForPanoramas adds a blank before a left half on a right page', () => {
    const b = makePanorama('p1')(eight())
    const shifted = [b.pages[0], page('x'), ...b.pages.slice(1)]
    const out = fillForPanoramas(shifted, { background: 'lined' })
    expect(out).toHaveLength(shifted.length + 1)
    expect(out[2]).toMatchObject({ kind: 'content', elements: [] })
  })
  it('opening a saved book with a lone half gives an ordinary photo', () => {
    const o = JSON.parse(toJson(makePanorama('p1')(eight())))
    o.pages[2].elements = []
    const back = fromJson(JSON.stringify(o))
    expect('panorama' in (back.pages[1].elements[0] as PhotoEl)).toBe(false)
  })
})

describe('Edge to edge beside a panorama half', () => {
  it('keeps the half first and puts the photo right after it', () => {
    const b0 = makePanorama('p1')(eight())
    const withPhoto = { ...b0, pages: b0.pages.map((p, i) => (i === 1 ? { ...p, elements: [...p.elements, photo('extra')] } : p)) }
    const out = applyLayout(withPhoto.pages[1].id, 'edge')(withPhoto)
    expect(out.pages[1].elements.map(e => e.id)[0]).toBe(withPhoto.pages[1].elements[0].id)
    expect(isPanoramaHalf(out.pages[1].elements[0])).toBe(true)
    expect(out.pages[1].elements[1].id).toBe('extra')
  })
})

describe('an empty page before a pair pushed onto a right page', () => {
  it('is used up as the filler instead of a second blank page going in', () => {
    const e0 = eight()
    const b = makePanorama('p3')({ ...e0, pages: e0.pages.map(p => (p.id === 'p3' ? { ...p, elements: [photo('e3')] } : p.id === 'p2' ? { ...p, filler: true } : p)) }) // p2 an empty filler, pair on 3/4
    const out = insertPageAfter(0)(b)
    const i = panoIndex(out)
    expect(pairAt(out, i)).toBe(true)
    expect(out.pages.some(p => p.id === 'p2')).toBe(false)
    expect(out.pages.slice(0, i).filter(p => p.kind === 'content' && !p.elements.length).map(p => p.id)).toHaveLength(1) // the new page only
  })
})

describe('canDeletePage for a blank page before a pair', () => {
  it('is refused for the marked filler holding the pair on its left page: deleting it would only bring a fresh blank back', () => {
    const e0 = eight()
    const b = makePanorama('p3')({ ...e0, pages: e0.pages.map(p => (p.id === 'p3' ? { ...p, elements: [photo('e3')] } : p.id === 'p2' ? { ...p, filler: true as const } : p)) }) // cover, p1, p2*, pair p3/p4
    expect(canDeletePage(b, 'p2')).toBe(false)
    expect(deletePage('p2')(b)).toBe(b)
  })
  it('is refused for a marked filler after an old unmarked blank (that one is not dropped instead)', () => {
    const e0 = eight()
    const pages = [page('cover', [], 'cover'), page('a', [photo('e1')]), page('x', [photo('e2')]), page('f'), { ...page('f2'), filler: true as const }, page('p3', [photo('e3')]), page('p4'), page('p5'), page('back', [], 'back')]
    const b = makePanorama('p3')({ ...e0, pages }) // cover, a, x, f, f2*, pair p5/p6
    expect(canDeletePage(b, 'f2')).toBe(false)
    expect(deletePage('f2')(b)).toBe(b)
  })
  it('is allowed when a marked blank before it would be dropped instead', () => {
    const e0 = eight()
    const pages = [page('cover', [], 'cover'), page('a', [photo('e1')]), page('x', [photo('e2')]), { ...page('f'), filler: true as const }, page('f2'), page('p3', [photo('e3')]), page('p4'), page('p5'), page('back', [], 'back')]
    const b = makePanorama('p3')({ ...e0, pages })
    expect(canDeletePage(b, 'f2')).toBe(true)
    expect(deletePage('f2')(b).pages.map(p => p.id)).not.toContain('f2')
  })
})

describe('a page whose only content is its background photo', () => {
  it('is not used up as a filler before a pair', () => {
    const e0 = eight()
    const b = makePanorama('p3')({ ...e0, pages: e0.pages.map(p => (p.id === 'p3' ? { ...p, elements: [photo('e3')] }
      : p.id === 'p2' ? { ...p, background: 'photo' as Page['background'], bgPhotoId: 'ph' } : p)) }) // pair on 3/4
    const out = insertPageAfter(0)(b)
    const i = panoIndex(out)
    expect(pairAt(out, i)).toBe(true)
    expect(out.pages.some(p => p.id === 'p2')).toBe(true)
    expect(out.pages[i - 1]).toMatchObject({ kind: 'content', elements: [] })
    expect(out.pages[i - 1].id).not.toBe('p2')
  })
})

describe('panorama caption record', () => {
  it('both halves keep what the app wrote as the caption, so a language change still rewrites it', () => {
    const said = { key: 'caption' as const, args: [2, '2024-11-14'] }
    const pages = pages5()
    pages[1] = { ...pages[1], elements: [photo('e1', { caption: say('en', said), captionSaid: said }), ...pages[1].elements.slice(1)] }
    const out = makePanorama('p1')(book(pages))
    const l = el(out, 1), r = el(out, 2)
    expect(l.captionSaid).toEqual(said); expect(r.captionSaid).toEqual(said)
    const fr = setLanguage('fr')(out)
    expect(el(fr, 1).caption).toBe(say('fr', said))
    const back = unmakePanorama('p1', el(fr, 1).id)(fr)
    expect(el(back, 1).captionSaid).toEqual(said)
  })
})

describe('the filler mark goes once the page is used', () => {
  // cover, a, filler, then the pair
  const made = () => {
    const b = insertPageAfter(0)(makePanorama('p1')(eight()))
    return { b, id: b.pages[panoIndex(b) - 1].id }
  }
  const at = (b: Book, id: string) => b.pages.find(p => p.id === id)!
  const marked = (b: Book, id: string) => 'filler' in at(b, id)

  it('adding an element removes it; emptied again, the page stays unmarked and is kept on the next insert', () => {
    const { b, id } = made()
    expect(marked(b, id)).toBe(true)
    const used = addElement(id, tape('tf'))(b)
    expect(marked(used, id)).toBe(false)
    const emptied = removeElement(id, 'tf')(used)
    expect(at(emptied, id).elements).toEqual([])
    expect(marked(emptied, id)).toBe(false)
    expect(insertPageAfter(0)(emptied).pages.some(p => p.id === id)).toBe(true)
    expect(insertPageAfter(0)(b).pages.some(p => p.id === id)).toBe(false) // an untouched one still goes
  })
  it('its own paper removes it; the paper it already has changes nothing', () => {
    const { b, id } = made()
    expect(marked(setPagePaper(id, { background: 'grid' })(b), id)).toBe(false)
    expect(setPagePaper(id, { background: at(b, id).background })(b)).toBe(b)
  })
  it('a drawn stroke, a recolour and a page layout remove it', () => {
    const { b, id } = made()
    const drawn = commitStroke(b, id, null, 'd1', { color: '#000000', widthMm: 1, pts: [10, 10, 40, 40] }).book
    expect(marked(drawn, id)).toBe(false)
    const again = { ...drawn, pages: drawn.pages.map(p => (p.id === id ? { ...p, filler: true as const } : p)) } // as an older version saved it
    expect(marked(recolourDoodle(id, 'd1', '#ff0000')(again), id)).toBe(false)
    expect(recolourDoodle(id, 'd1', '#000000')(again)).toBe(again)
    const withPhoto = { ...b, pages: b.pages.map(p => (p.id === id ? { ...p, elements: [photo('ef')] } : p)) }
    expect(marked(applyLayout(id, 'full')(withPhoto), id)).toBe(false)
  })
  it('becoming either side of a panorama removes it, and so does going back to one page', () => {
    for (const [on, filler] of [['p1', 'p2'], ['p2', 'p1'], ['p1', 'p1']]) {
      const e = eight()
      const b = { ...e, pages: e.pages.map(p => ({ ...p, elements: p.id === on ? [photo('e1')] : [], ...(p.id === filler ? { filler: true as const } : {}) })) }
      const pano = makePanorama(on)(b)
      expect(pano).not.toBe(b)
      expect(marked(pano, filler)).toBe(false)
      const old = { ...pano, pages: pano.pages.map(p => (p.id === filler ? { ...p, filler: true as const } : p)) }
      expect(marked(unmakePanorama('p1', at(old, 'p1').elements[0].id)(old), filler)).toBe(false)
    }
  })
  it('book-wide changes keep it', () => {
    const { b, id } = made()
    expect(marked(setPaperForKind('content', { background: 'grid' })(b), id)).toBe(true)
    expect(marked(applyStyle('vintage')(b), id)).toBe(true)
    expect(marked(setLanguage('fr')(b), id)).toBe(true)
    const withPhoto = { ...b, pages: b.pages.map(p => (p.id === id ? { ...p, elements: [photo('ef')] } : p)) } // as an older version saved it
    expect(marked(brightenPhotos([{ pageId: id, elId: 'ef' }])(withPhoto), id)).toBe(true)
    expect(marked(setAllPhotoFilters('sepia')(withPhoto), id)).toBe(true)
  })
  it('an edit that changes nothing returns the same book, and undo brings the mark back', () => {
    const { b, id } = made()
    expect(moveElement(id, 'none', 1, 1)(b)).toBe(b)
    expect(removeElement(id, 'none')(b)).toBe(b)
    const h = new History(b)
    h.apply(addElement(id, tape('tf')))
    expect(marked(h.current, id)).toBe(false)
    h.undo()
    expect(marked(h.current, id)).toBe(true)
  })
})
