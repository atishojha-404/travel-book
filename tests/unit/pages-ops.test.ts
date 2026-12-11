// I6: editing which photos and pages are in a built book.
import { describe, expect, it } from 'vitest'
import { photoForPage } from '../../src/core/layout/diary'
import { pageSide, repad } from '../../src/core/layout/spreads'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { History, addElement, canDeletePage, deletePage, insertPageAfter, setCrop, setPhoto } from '../../src/core/ops'
import { coverFit, cropFromView, cropView, pictureWindow, visibleRect } from '../../src/core/style'
import { safeBox } from '../../src/core/units'

const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: kind === 'cover' || kind === 'back' ? 'kraft' : 'lined', elements })
const photo = (id: string, photoId = 'a.jpg'): Element =>
  ({ id, type: 'photo', box: { x: 20, y: 20, w: 60, h: 72 }, rotation: 3, photoId, crop: { x: 0.2, y: 0, w: 0.6, h: 1 }, frame: 'polaroid', caption: 'Hi' })
const tape = (id: string): Element => ({ id, type: 'tape', box: { x: 0, y: 0, w: 10, h: 4 }, rotation: 0, color: '#fc0' })

/** cover, crew, dedication, 3 content, 1 empty notes, back = 8 pages. */
function sample(): Book {
  return {
    ...newBook('T', 'A'),
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'),
      pg('c1', 'content', [photo('e1')]), pg('c2', 'content', [tape('t2')]), pg('c3', 'content', [tape('t3')]),
      pg('n1', 'notes'), pg('back', 'back')],
  }
}

describe('setPhoto / setCrop', () => {
  it('replaces the photo and resets the crop to cover-fit the whole image, keeping frame, caption and place', () => {
    const b = setPhoto('c1', 'e1', 'b.jpg')(sample())
    expect(b.pages[3].elements[0]).toMatchObject({ photoId: 'b.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: 'Hi', rotation: 3, box: { x: 20, y: 20, w: 60, h: 72 } })
  })

  it('same photo and crop, or a non-photo element, is a no-op', () => {
    const b = setPhoto('c1', 'e1', 'b.jpg')(sample())
    expect(setPhoto('c1', 'e1', 'b.jpg')(b)).toBe(b)
    const s = sample()
    expect(setPhoto('c2', 't2', 'b.jpg')(s)).toBe(s)
    expect(setCrop('c2', 't2', { x: 0, y: 0, w: 1, h: 1 })(s)).toBe(s)
  })

  it('setCrop clamps the crop inside the image', () => {
    const b = setCrop('c1', 'e1', { x: -0.2, y: 0.9, w: 0.5, h: 0.5 })(sample())
    expect(b.pages[3].elements[0]).toMatchObject({ crop: { x: 0, y: 0.5, w: 0.5, h: 0.5 } })
  })
})

describe('crop view (zoom and pan as crop fractions)', () => {
  const nat = { w: 4000, h: 3000 }, win = { w: 84, h: 93 }

  it('zoom 1 at the centre is the cover-fit of the whole image', () => {
    const c = cropFromView({ cx: 0.5, cy: 0.5, zoom: 1 }, nat, win)
    const full = visibleRect({ x: 0, y: 0, w: 1, h: 1 }, nat, win)
    const vis = visibleRect(c, nat, win)
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(vis[k]).toBeCloseTo(full[k], 6)
  })

  it('round-trips: the view of a crop gives the same crop back', () => {
    const c = cropFromView({ cx: 0.3, cy: 0.6, zoom: 2.5 }, nat, win)
    const v = cropView(c, nat, win)
    expect(v.zoom).toBeCloseTo(2.5, 6)
    expect(v.cx).toBeCloseTo(0.3, 6)
    expect(v.cy).toBeCloseTo(0.6, 6)
  })

  it('panning past the edge stays inside the image; zoom below 1 is 1', () => {
    const c = cropFromView({ cx: 0, cy: 2, zoom: 0.2 }, nat, win)
    expect(c.x).toBeGreaterThanOrEqual(0)
    expect(c.y + c.h).toBeLessThanOrEqual(1 + 1e-9)
    expect(cropView(c, nat, win).zoom).toBeCloseTo(1, 6)
    const f = coverFit(c, nat, win)
    expect(f.left).toBeLessThanOrEqual(0)
    expect(f.top).toBeLessThanOrEqual(0)
  })

  it('the picture window of a polaroid excludes the card border and caption strip', () => {
    expect(pictureWindow({ box: { x: 0, y: 0, w: 90, h: 108 }, frame: 'polaroid' })).toEqual({ w: 84, h: 93 })
    expect(pictureWindow({ box: { x: 0, y: 0, w: 50, h: 40 }, frame: 'none' })).toEqual({ w: 50, h: 40 })
  })
})

describe('repad', () => {
  it('drops trailing empty notes pages first, then pads with new notes pages before the back', () => {
    const p = repad([pg('cover', 'cover'), pg('c1', 'content'), pg('n1', 'notes'), pg('n2', 'notes'), pg('c2', 'content'), pg('n3', 'notes'), pg('n4', 'notes'), pg('back', 'back')])
    expect(p.map((x) => x.id.startsWith('n') || x.id.length > 5 ? x.kind : x.id)).toEqual(['cover', 'c1', 'notes', 'notes', 'c2', 'notes', 'notes', 'back'])
    expect(p.length % 4).toBe(0)
    // n1/n2 are not trailing (a content page follows), so they stay; n3/n4 were reused or replaced by new ones.
    expect(p[2].id).toBe('n1')
  })

  it('keeps a notes page someone wrote on', () => {
    const written = pg('nw', 'notes', [tape('t')])
    const p = repad([pg('cover', 'cover'), pg('c1', 'content'), written, pg('back', 'back')])
    expect(p.map((x) => x.id)).toEqual(['cover', 'c1', 'nw', 'back'])
  })

  it('already a multiple of 4 with no trailing notes: the same array', () => {
    const pages = [pg('cover', 'cover'), pg('c1', 'content'), pg('c2', 'content'), pg('back', 'back')]
    expect(repad(pages)).toBe(pages)
  })
})

describe('insertPageAfter', () => {
  it('adds a blank lined content page after the given index and re-pads (the empty notes page goes)', () => {
    const b = insertPageAfter(5)(sample()) // after c3
    expect(b.pages.length).toBe(8)
    expect(b.pages[6]).toMatchObject({ kind: 'content', background: 'lined', elements: [] })
    expect(b.pages.map((p) => p.id).slice(0, 6)).toEqual(['cover', 'crew', 'ded', 'c1', 'c2', 'c3'])
    expect(b.pages.some((p) => p.id === 'n1')).toBe(false)
    expect(b.pages[7].id).toBe('back')
  })

  it('a second page needs a new sheet: 12 pages, new notes pages before the back', () => {
    const b = insertPageAfter(6)(insertPageAfter(5)(sample()))
    expect(b.pages.length).toBe(12)
    expect(b.pages.slice(8, 11).every((p) => p.kind === 'notes' && !p.elements.length)).toBe(true)
    expect(b.pages[11].id).toBe('back')
  })

  it('with no content page before it, the new page takes the style\'s content paper', () => {
    const minimal: Book = { ...sample(), theme: 'minimal' }
    const b = insertPageAfter(2)(minimal) // after the dedication
    expect(b.pages[3]).toMatchObject({ kind: 'content', background: 'plain', elements: [] })
    expect(b.pages[3].paperColor).toBeUndefined() // white is plain's default
    expect(insertPageAfter(2)(sample()).pages[3]).toMatchObject({ kind: 'content', background: 'lined' }) // Diary as before
  })

  it('never goes after the back page or before the cover', () => {
    const end = insertPageAfter(99)(sample())
    expect(end.pages.at(-1)!.id).toBe('back')
    const start = insertPageAfter(-5)(sample())
    expect(start.pages[0].id).toBe('cover')
  })
})

describe('deletePage', () => {
  it('removes a content page and re-pads to a multiple of 4', () => {
    const b = deletePage('c2')(sample())
    expect(b.pages.filter((p) => p.kind !== 'notes').map((p) => p.id)).toEqual(['cover', 'crew', 'ded', 'c1', 'c3', 'back'])
    expect(b.pages.length).toBe(8)
    expect(b.pages[6]).toMatchObject({ kind: 'notes', elements: [] })
  })

  it('refuses the cover, crew, dedication and back pages', () => {
    const s = sample()
    for (const id of ['cover', 'crew', 'ded', 'back']) expect(deletePage(id)(s)).toBe(s)
  })

  it('a blank notes page at the end is not deletable: re-padding would only put a blank one back (and no undo step)', () => {
    const s = sample()
    expect(canDeletePage(s, 'n1')).toBe(false)
    expect(deletePage('n1')(s)).toBe(s)
    const h = new History(s)
    h.apply(deletePage('n1'))
    expect(h.undo()).toBe(false)
  })

  it('a notes page with something on it, or one before other pages, can be deleted', () => {
    const s = sample()
    const written: Book = { ...s, pages: s.pages.map((p) => (p.id === 'n1' ? { ...p, elements: [tape('tn')] } : p)) }
    expect(canDeletePage(written, 'n1')).toBe(true)
    const early: Book = { ...s, pages: [...s.pages.slice(0, 3), pg('n0', 'notes'), ...s.pages.slice(3)] }
    expect(canDeletePage(early, 'n0')).toBe(true)
    expect(canDeletePage(s, 'c1')).toBe(true)
    for (const id of ['cover', 'crew', 'ded', 'back', 'nope']) expect(canDeletePage(s, id)).toBe(false)
  })

  it('is one undo step', () => {
    const h = new History(sample())
    h.apply(deletePage('c2'))
    h.apply(insertPageAfter(3))
    expect(h.undo()).toBe(true)
    expect(h.current.pages.some((p) => p.id === 'c2')).toBe(false)
    expect(h.undo()).toBe(true)
    expect(h.current).toEqual(sample())
  })
})

describe('pages keep their contents clear of the binding when they change side', () => {
  /** Each element's x inside its page's safe box, by element id. */
  const insideSafe = (b: Book) => new Map(b.pages.flatMap((p, i) => p.elements.map((e) => [e.id, e.box.x - safeBox(b, pageSide(i)).x] as const)))
  const shift = (b: Book) => b.gutterSafe - b.safe

  it('inserting a page: every later page that flips side moves by the gutter difference, so it looks the same', () => {
    const s = sample()
    const b = insertPageAfter(1)(s) // after crew: ded, c1, c2, c3 each move one page on
    expect(insideSafe(b)).toEqual(insideSafe(s))
    const at = (bk: Book, id: string) => bk.pages.find((p) => p.id === id)!
    expect(at(b, 'c1').elements[0].box.x).toBe(at(s, 'c1').elements[0].box.x + shift(s)) // left -> right
    expect(at(b, 'c2').elements[0].box.x).toBe(at(s, 'c2').elements[0].box.x - shift(s)) // right -> left
    expect(at(b, 'c1').elements[0].box.y).toBe(at(s, 'c1').elements[0].box.y)
    expect(at(b, 'crew')).toBe(at(s, 'crew')) // before the insert: untouched
  })

  it('deleting a page: the pages after it keep their place in the safe area too', () => {
    const s = sample()
    const b = deletePage('c1')(s)
    expect(insideSafe(b)).toEqual(new Map([...insideSafe(s)].filter(([id]) => id !== 'e1')))
  })

  it('a page that keeps its side is the same object', () => {
    const s = sample()
    const b = insertPageAfter(5)(s) // after c3: only notes pages shift
    for (const id of ['c1', 'c2', 'c3']) expect(b.pages.find((p) => p.id === id)).toBe(s.pages.find((p) => p.id === id))
  })
})

describe('addElement', () => {
  it('ignores an element whose id is already on the page', () => {
    const s = sample()
    expect(addElement('c1', photo('e1'))(s)).toBe(s)
  })
})

describe('photoForPage', () => {
  it('a polaroid of the photo, upright, cover-fit, inside the page\'s safe box', () => {
    const b = sample()
    for (const i of [3, 4]) {
      const el = photoForPage(b, i, 'z.jpg')
      const s = safeBox(b, i % 2 === 0 ? 'right' : 'left')
      expect(el).toMatchObject({ type: 'photo', photoId: 'z.jpg', frame: 'polaroid', crop: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0 })
      expect(el.box.x).toBeGreaterThanOrEqual(s.x)
      expect(el.box.y).toBeGreaterThanOrEqual(s.y)
      expect(el.box.x + el.box.w).toBeLessThanOrEqual(s.x + s.w + 1e-9)
      expect(el.box.y + el.box.h).toBeLessThanOrEqual(s.y + s.h + 1e-9)
    }
  })
})
