import { describe, expect, it } from 'vitest'
import type { Book, Element, Page } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { autoLayout } from '../../src/core/layout/autoLayout'
import {
  History, addElement, brightenPhotos, deletePage, insertPageAfter, insertPagesAfter, moveElement, removeElement,
  setAllPhotoFilters, setAllPhotoFrames, setPagePaper, setPaperForKind, setPhoto, setPhotoBrighten, setPhotoFilter, setPhotoFrame, setPicks, setPieceField, setTrim, updateElement,
} from '../../src/core/ops'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

const tape = (id: string, x = 10, y = 20): Element => ({ id, type: 'tape', box: { x, y, w: 30, h: 8 }, rotation: 0, color: '#fc0' })
const page = (id: string, elements: Element[] = []): Page => ({ id, kind: 'content', background: 'lined', elements })
function sample(): Book {
  const b = newBook('T', 'A')
  return { ...b, pages: [page('p1', [tape('e1'), tape('e2')]), page('p2'), page('p3')] }
}

describe('ops', () => {
  it('tells which book the current one was made from, the opened one or a restored version, whatever is undone', () => {
    const title = (t: string) => (b: Book): Book => ({ ...b, title: t }), h = new History(sample()), at: number[] = []
    h.apply(title('a'))
    h.apply(title('b'), { restored: true })
    h.apply(title('c'))
    h.apply(title('d'), { restored: true })
    expect(h.origin).toBe(2)
    while (h.undo()) at.push(h.origin)
    while (h.redo()) at.push(h.origin)
    expect(at).toEqual([1, 1, 0, 0, 0, 1, 1, 2])
    h.undo()
    h.apply(title('e'), { restored: true })
    expect(h.origin).toBe(3) // not the number of the one it takes the place of
    const seen: [string, number][] = []
    h.rewrite((b, origin) => { seen.push([b.title, origin]); return b })
    expect(seen).toEqual([['e', 3], [sample().title, 0], ['a', 0], ['b', 1], ['c', 1], ['d', 2]])
  })
  it('ops are immutable', () => {
    const b = deepFreeze(sample())
    const snap = structuredClone(b)
    const h = new History(b)
    h.apply(updateElement('p1', 'e1', { rotation: 5 }))
    h.apply(addElement('p2', tape('e3')))
    h.apply(removeElement('p1', 'e2'))
    h.apply(moveElement('p1', 'e1', 1, 2))
    h.apply(insertPageAfter(0))
    h.apply(deletePage('p3'))
    h.apply(setPicks(['a']))
    expect(b).toEqual(snap)
    expect(h.current).not.toBe(b)
  })

  it('updateElement patches and shares untouched pages', () => {
    const b = sample()
    const r = updateElement('p1', 'e1', { rotation: 9 })(b)
    expect(r.pages[0].elements[0].rotation).toBe(9)
    expect(r.pages[0].elements[1]).toBe(b.pages[0].elements[1])
    expect(r.pages[1]).toBe(b.pages[1])
  })

  it('addElement / removeElement / moveElement', () => {
    const b = sample()
    expect(addElement('p2', tape('e3'))(b).pages[1].elements.map(e => e.id)).toEqual(['e3'])
    expect(removeElement('p1', 'e1')(b).pages[0].elements.map(e => e.id)).toEqual(['e2'])
    const m = moveElement('p1', 'e1', 5, -3)(b).pages[0].elements[0]
    expect(m.box).toEqual({ x: 15, y: 17, w: 30, h: 8 })
  })

  it('unknown ids return the book unchanged', () => {
    const b = sample()
    expect(updateElement('nope', 'e1', { rotation: 1 })(b)).toBe(b)
    expect(updateElement('p1', 'nope', { rotation: 1 })(b)).toBe(b)
    expect(addElement('nope', tape('x'))(b)).toBe(b)
    expect(removeElement('nope', 'e1')(b)).toBe(b)
    expect(removeElement('p1', 'nope')(b)).toBe(b)
    expect(moveElement('nope', 'e1', 1, 1)(b)).toBe(b)
    expect(moveElement('p1', 'nope', 1, 1)(b)).toBe(b)
    expect(deletePage('nope')(b)).toBe(b)
  })

  it('setPicks', () => {
    expect(setPicks(['x', 'y'])(sample()).picks).toEqual(['x', 'y'])
  })
})

describe('History', () => {
  it('undo restores previous', () => {
    const b = sample()
    const h = new History(b)
    expect(h.canUndo).toBe(false)
    h.apply(setPicks(['a']))
    expect(h.canUndo).toBe(true)
    expect(h.undo()).toBe(true)
    expect(h.current).toBe(b)
    expect(h.undo()).toBe(false)
  })

  it('redo after undo', () => {
    const h = new History(sample())
    h.apply(setPicks(['a']))
    const after = h.current
    h.undo()
    expect(h.canRedo).toBe(true)
    expect(h.redo()).toBe(true)
    expect(h.current).toBe(after)
    expect(h.redo()).toBe(false)
  })

  it('new op clears redo stack', () => {
    const h = new History(sample())
    h.apply(setPicks(['a']))
    h.undo()
    h.apply(setPicks(['b']))
    expect(h.canRedo).toBe(false)
    expect(h.redo()).toBe(false)
    expect(h.current.picks).toEqual(['b'])
  })

  it('no-op (unchanged) apply does not add history', () => {
    const h = new History(sample())
    h.apply(deletePage('nope'))
    expect(h.canUndo).toBe(false)
  })

  it('history caps at 200', () => {
    const h = new History(sample())
    for (let i = 0; i < 250; i++) h.apply(setPicks([String(i)]))
    let n = 0
    while (h.undo()) n++
    expect(n).toBe(200)
    expect(h.current.picks).toEqual(['49'])
  })

  it('merges applies with the same mergeKey within the window into one undo step', () => {
    let t = 1000
    const h = new History(sample(), () => t)
    h.apply(moveElement('p1', 'e1', 1, 0), { mergeKey: 'nudge:e1' })
    t += 200
    h.apply(moveElement('p1', 'e1', 1, 0), { mergeKey: 'nudge:e1' })
    t += 400 // within 500 ms of the previous nudge
    h.apply(moveElement('p1', 'e1', 0, 5), { mergeKey: 'nudge:e1' })
    expect(h.current.pages[0].elements[0].box).toMatchObject({ x: 12, y: 25 })
    expect(h.undo()).toBe(true)
    expect(h.current.pages[0].elements[0].box).toMatchObject({ x: 10, y: 20 })
    expect(h.canUndo).toBe(false)
  })

  it('does not merge across a different key, a pause, a plain apply or an undo', () => {
    let t = 0
    const h = new History(sample(), () => t)
    const nudge = (k: string) => h.apply(moveElement('p1', 'e1', 1, 0), { mergeKey: k })
    nudge('a'); t += 100; nudge('b') // different key
    t += 600; nudge('b') // pause beyond the window
    t += 100; h.apply(updateElement('p1', 'e1', { rotation: 2 })); t += 100; nudge('b') // plain apply between
    t += 100; h.undo(); t += 100; nudge('b') // undo between
    let n = 0
    while (h.undo()) n++
    expect(n).toBe(5)
  })

  it('merges a whole gesture however slow it is, when the key is the gesture', () => {
    let t = 0
    const h = new History(sample(), () => t)
    const drag = (k: string) => h.apply(moveElement('p1', 'e1', 1, 0), { mergeKey: k, gesture: true })
    drag('fade:1'); t += 2000; drag('fade:1'); t += 5000; drag('fade:1') // one slow drag
    drag('fade:2') // the next drag is its own step
    expect(h.current.pages[0].elements[0].box).toMatchObject({ x: 14 })
    expect(h.undo()).toBe(true)
    expect(h.current.pages[0].elements[0].box).toMatchObject({ x: 13 })
    expect(h.undo()).toBe(true)
    expect(h.current.pages[0].elements[0].box).toMatchObject({ x: 10 })
    expect(h.canUndo).toBe(false)
  })

  it('a gesture that goes back to where it began leaves no step, and one that goes on after that is one step', () => {
    const start = sample()
    const h = new History(start)
    const to = (b: Book) => h.apply(() => b, { mergeKey: 'colour:1', gesture: true })
    const one = { ...start, title: 'One' }, two = { ...start, title: 'Two' }
    to(one); to(start)
    expect(h.current).toBe(start)
    expect(h.canUndo).toBe(false)
    to(one); to(two)
    expect(h.current).toBe(two)
    expect(h.undo()).toBe(true)
    expect(h.current).toBe(start)
    expect(h.canUndo).toBe(false)
  })

  it('a gesture that goes back to where it began gives Redo back, and one that stays takes it away', () => {
    const start = sample()
    const redone = { ...start, title: 'Redone' }, later = { ...start, title: 'Later' }
    const g = new History(start)
    g.apply(() => redone); g.apply(() => later); g.undo(); g.undo()
    const drag = (b: Book) => g.apply(() => b, { mergeKey: 'colour:1', gesture: true })
    drag({ ...start, title: 'One' }); drag({ ...start, title: 'Two' }); drag(start)
    expect(g.current).toBe(start)
    expect(g.canUndo).toBe(false)
    drag({ ...start, title: 'Three' }); drag(start) // out and back again in the same visit
    expect(g.redo()).toBe(true)
    expect(g.current).toBe(redone)
    expect(g.redo()).toBe(true)
    expect(g.current).toBe(later)
    expect(g.canRedo).toBe(false)
    g.undo(); g.undo()
    drag({ ...start, title: 'Kept' })
    expect(g.canRedo).toBe(false)
  })

  it('a fact put into every step meanwhile is in the steps that Redo gives back too', () => {
    const start = sample()
    const h = new History(start)
    h.apply((b) => ({ ...b, title: 'Redone' })); h.undo()
    const to = (op: (b: Book) => Book) => h.apply(op, { mergeKey: 'colour:1', gesture: true })
    to((b) => ({ ...b, title: 'One' }))
    let began = start
    h.rewrite((b) => { const next = { ...b, author: 'Renamed' }; if (b === start) began = next; return next })
    to(() => began)
    expect(h.redo()).toBe(true)
    expect(h.current).toMatchObject({ title: 'Redone', author: 'Renamed' })
  })
})

describe('setTrim', () => {
  it('sets the page size and its preset id, leaving the rest alone', () => {
    const b = newBook('T', 'A')
    const n = setTrim({ w: 210, h: 297, preset: 'A4' })(b)
    expect(n.trim).toEqual({ w: 210, h: 297, preset: 'A4' })
    expect(n.bleed).toBe(b.bleed)
    expect(b.trim.preset).toBe('8in')
  })

  it('returns the same book when nothing changes', () => {
    const b = newBook('T', 'A')
    expect(setTrim({ ...b.trim })(b)).toBe(b)
  })
})

describe('paper ops', () => {
  it('setPagePaper replaces the paper fields of one page', () => {
    const b = deepFreeze({ ...sample(), pages: [
      { ...page('p1'), background: 'photo' as const, paperColor: '#aabbcc', bgPhotoId: 'a', bgFade: 0.3, illustration: 'beach' as const },
      page('p2'),
    ] })
    const n = setPagePaper('p1', { background: 'grid', paperColor: '#112233' })(b)
    expect(n.pages[0]).toEqual({ id: 'p1', kind: 'content', background: 'grid', paperColor: '#112233', elements: [], illustration: 'beach' })
    expect('bgPhotoId' in n.pages[0]).toBe(false)
    expect('bgFade' in n.pages[0]).toBe(false)
    expect(n.pages[1]).toBe(b.pages[1])
  })

  it('setPaperForKind changes only pages of that kind, as one new Book', () => {
    const notes: Page = { id: 'n1', kind: 'notes', background: 'lined', elements: [] }
    const b = deepFreeze({ ...sample(), pages: [page('p1'), notes, page('p2')] })
    const n = setPaperForKind('content', { background: 'dotted' })(b)
    expect(n).not.toBe(b)
    expect(n.pages.map(p => p.background)).toEqual(['dotted', 'lined', 'dotted'])
    expect(n.pages[1]).toBe(notes)
  })

  it('insertPageAfter copies the paper of the nearest content page before it, else lined', () => {
    const cover: Page = { id: 'c', kind: 'cover', background: 'kraft', elements: [] }
    const b = { ...newBook('T', 'A'), pages: [cover, { ...page('p1'), background: 'grid' as const, paperColor: '#eeeeee' }, page('p2')] }
    const n = insertPageAfter(1)(b)
    expect(n.pages[2]).toMatchObject({ kind: 'content', background: 'grid', paperColor: '#eeeeee' })
    const m = insertPageAfter(0)({ ...b, pages: [cover] })
    expect(m.pages.find(p => p.kind === 'content')).toMatchObject({ background: 'lined' })
  })

  it('insertPagesAfter places pages like insertPageAfter, with its paper, and re-pads', () => {
    const cover: Page = { id: 'c', kind: 'cover', background: 'kraft', elements: [] }
    const back: Page = { id: 'b', kind: 'back', background: 'kraft', elements: [] }
    const b = { ...newBook('T', 'A'), pages: [cover, { ...page('p1'), background: 'grid' as const, paperColor: '#eeeeee' }, page('p2'), back] }
    const built: Page[] = [
      { id: 'x1', kind: 'content', background: 'photo', bgPhotoId: 'ph', bgFade: 0.5, elements: [tape('t1')] },
      { id: 'x2', kind: 'content', background: 'lined', elements: [] },
    ]
    for (const after of [-1, 0, 1, 2, 3, 9]) {
      const one = insertPageAfter(after)(b)
      const at = one.pages.findIndex(p => !b.pages.some(o => o.id === p.id))
      const n = insertPagesAfter(after, built)(b)
      expect(n.pages.slice(at, at + 2).map(p => p.id)).toEqual(['x1', 'x2'])
      const { id: _i, elements: _e, kind: _k, ...paper } = one.pages[at]
      for (const p of n.pages.slice(at, at + 2)) {
        const { id: _pi, elements: _pe, kind: _pk, ...got } = p
        expect(got).toEqual(paper)
      }
      expect(n.pages[at].elements).toEqual(built[0].elements)
      expect(n.pages.length % 4).toBe(0)
      expect(n.pages.at(-1)!.id).toBe('b')
    }
    expect(insertPagesAfter(1, [])(b)).toBe(b)
  })
})


describe('photo frame and filter ops', () => {
  type PhotoEl = Extract<Element, { type: 'photo' }>
  const photo = (id: string, extra: Partial<PhotoEl> = {}): PhotoEl =>
    ({ id, type: 'photo', box: { x: 10, y: 10, w: 40, h: 30 }, rotation: 0, photoId: 'ph', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: 'Day 1', ...extra })
  const pb = (): Book => ({ ...newBook('T', 'A'), pages: [page('p1', [photo('a'), photo('b', { frame: 'none' })]), page('p2')] })
  const el = (b: Book, pid: string, id: string) => b.pages.find(p => p.id === pid)!.elements.find(e => e.id === id) as PhotoEl

  it('setPhotoFrame keeps the caption', () => {
    const b = pb()
    const r = setPhotoFrame('p1', 'a', 'round')(b)
    expect(el(r, 'p1', 'a').frame).toBe('round')
    const back = setPhotoFrame('p1', 'a', 'polaroid')(r)
    expect(el(back, 'p1', 'a').caption).toBe('Day 1')
    expect(el(r, 'p1', 'a').caption).toBe('Day 1')
  })

  it('setPhotoFilter(null) removes the key', () => {
    const b = setPhotoFilter('p1', 'a', 'sepia')(pb())
    expect(el(b, 'p1', 'a').filter).toBe('sepia')
    const c = setPhotoFilter('p1', 'a', null)(b)
    expect('filter' in el(c, 'p1', 'a')).toBe(false)
  })

  it('same value returns the same book', () => {
    const b = pb()
    expect(setPhotoFrame('p1', 'a', 'polaroid')(b)).toBe(b)
    expect(setPhotoFilter('p1', 'a', null)(b)).toBe(b)
    const f = setAllPhotoFrames('border')(b)
    expect(setAllPhotoFrames('border')(f)).toBe(f)
    const g = setAllPhotoFilters('warm')(b)
    expect(setAllPhotoFilters('warm')(g)).toBe(g)
    expect(setAllPhotoFilters(null)(b)).toBe(b)
    expect(setPhotoFilter('p1', 'a', 'warm')(g)).toBe(g)
  })

  it('setPhotoFrame/Filter leave a crew face alone', () => {
    const face = photo('f', { role: 'crew-face', frame: 'none', caption: undefined })
    const b = { ...pb(), pages: [page('p1', [face])] }
    expect(setPhotoFrame('p1', 'f', 'round')(b)).toBe(b)
    expect(setPhotoFilter('p1', 'f', 'bw')(b)).toBe(b)
  })

  it('setPhotoBrighten sets and removes the key; the same book when nothing changes', () => {
    const b = pb()
    expect(setPhotoBrighten('p1', 'a', false)(b)).toBe(b)
    const on = setPhotoBrighten('p1', 'a', true)(b)
    expect(el(on, 'p1', 'a').brighten).toBe(true)
    expect('brighten' in el(on, 'p1', 'b')).toBe(false)
    expect(setPhotoBrighten('p1', 'a', true)(on)).toBe(on)
    const off = setPhotoBrighten('p1', 'a', false)(on)
    expect('brighten' in el(off, 'p1', 'a')).toBe(false)
    expect(el(off, 'p1', 'a')).toEqual(el(b, 'p1', 'a'))
  })

  it('setPhotoBrighten leaves a crew face alone', () => {
    const face = photo('f', { role: 'crew-face', frame: 'none', caption: undefined })
    const b = { ...pb(), pages: [page('p1', [face])] }
    expect(setPhotoBrighten('p1', 'f', true)(b)).toBe(b)
  })

  // Cover at 0, so p1 (index 1) is a left page and p2 its facing right page.
  const panoBook = (): Book => ({ ...newBook('T', 'A'), pages: [
    { ...page('cv'), kind: 'cover' },
    page('p1', [photo('a'), photo('l', { frame: 'none', panorama: { id: 'x', half: 'left' } })]),
    page('p2', [photo('r', { frame: 'none', panorama: { id: 'x', half: 'right' } }), photo('b')]),
  ] })

  it('setPhoto drops brighten when the photo changes, keeps the filter, and keeps brighten for the same photo', () => {
    const b = { ...pb(), pages: [page('p1', [photo('a', { photoId: 'x', brighten: true, filter: 'warm' })])] }
    const out = setPhoto('p1', 'a', 'y')(b)
    expect(el(out, 'p1', 'a').photoId).toBe('y')
    expect('brighten' in el(out, 'p1', 'a')).toBe(false)
    expect(el(out, 'p1', 'a').filter).toBe('warm')
    expect(setPhoto('p1', 'a', 'x')(b)).toBe(b)
  })

  it('setPhoto on a panorama half drops brighten from both halves', () => {
    const b = setPhotoBrighten('p1', 'l', true)(panoBook())
    const out = setPhoto('p2', 'r', 'z')(b)
    for (const [pid, id] of [['p1', 'l'], ['p2', 'r']]) {
      expect(el(out, pid, id).photoId).toBe('z')
      expect('brighten' in el(out, pid, id)).toBe(false)
    }
  })

  it('setPhotoBrighten on a panorama half sets both halves', () => {
    const out = setPhotoBrighten('p2', 'r', true)(panoBook())
    expect(el(out, 'p1', 'l').brighten).toBe(true)
    expect(el(out, 'p2', 'r').brighten).toBe(true)
    const off = setPhotoBrighten('p1', 'l', false)(out)
    expect('brighten' in el(off, 'p1', 'l')).toBe(false)
    expect('brighten' in el(off, 'p2', 'r')).toBe(false)
  })

  it('brightenPhotos brightens every named photo and both panorama halves in one step', () => {
    const b = panoBook()
    const h = new History(b)
    h.apply(brightenPhotos([{ pageId: 'p1', elId: 'a' }, { pageId: 'p2', elId: 'b' }, { pageId: 'p1', elId: 'l' }, { pageId: 'p9', elId: 'zz' }, { pageId: 'p1', elId: 'zz' }]))
    const out = h.current
    for (const [pid, id] of [['p1', 'a'], ['p2', 'b'], ['p1', 'l'], ['p2', 'r']]) expect(el(out, pid, id).brighten).toBe(true)
    h.undo()
    expect(h.current).toBe(b)
    expect(brightenPhotos([{ pageId: 'p9', elId: 'zz' }])(b)).toBe(b)
    expect(brightenPhotos([])(b)).toBe(b)
    expect(brightenPhotos([{ pageId: 'p1', elId: 'a' }])(out)).toBe(out)
  })

  it('brightenPhotos skips crew faces', () => {
    const face = photo('f', { role: 'crew-face', frame: 'none', caption: undefined })
    const b = { ...pb(), pages: [page('p1', [face, photo('a')])] }
    const out = brightenPhotos([{ pageId: 'p1', elId: 'f' }, { pageId: 'p1', elId: 'a' }])(b)
    expect('brighten' in el(out, 'p1', 'f')).toBe(false)
    expect(el(out, 'p1', 'a').brighten).toBe(true)
  })

  it('setAllPhotoFrames skips crew faces and includes the cover hero', () => {
    const its: MediaItem[] = Array.from({ length: 8 }, (_, i) => ({
      id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-05T${String(9 + i).padStart(2, '0')}:00:00`,
      camera: 'cam', orientation: 1, width: 4000, height: 3000,
    }))
    const b0 = newBook('Goa', 'A')
    const b = autoLayout({ ...b0, crew: [{ id: 'c1', name: 'Sam', facePhotoId: 'p0' }], photos: its.map(i => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map(i => i.id) }, its)
    const photos = (bk: Book) => bk.pages.flatMap(p => p.elements).filter((e): e is PhotoEl => e.type === 'photo')
    expect(photos(b).some(e => e.role === 'crew-face')).toBe(true)
    expect(photos(b).some(e => e.role === 'cover-hero')).toBe(true)
    const r = setAllPhotoFrames('film')(b)
    for (const e of photos(r)) expect(e.frame).toBe(e.role === 'crew-face' ? 'none' : 'film')
    const f = setAllPhotoFilters('sepia')(b)
    for (const e of photos(f)) expect(e.filter).toBe(e.role === 'crew-face' ? undefined : 'sepia')
    // untouched pages keep identity
    const crew = b.pages.find(p => p.kind === 'crew')!
    expect(f.pages.find(p => p.kind === 'crew')).toBe(crew)
  })

  it('setAllPhotoFilters is one undo step', () => {
    const b = pb()
    const h = new History(b)
    h.apply(setAllPhotoFilters('vivid'))
    expect(el(h.current, 'p1', 'a').filter).toBe('vivid')
    expect(el(h.current, 'p1', 'b').filter).toBe('vivid')
    h.undo()
    expect(h.current).toEqual(b)
  })
})

describe('setPieceField', () => {
  const piece: Element = { id: 'pc', type: 'piece', box: { x: 0, y: 0, w: 70, h: 32 }, rotation: 0, kind: 'ticket', fields: { title: 'Train', place: 'Oslo' }, color: '#c0392b' }
  const book = (): Book => ({ ...newBook('T', 'A'), pages: [{ id: 'p1', kind: 'content', background: 'plain', elements: [piece] }] })
  const fieldsOf = (b: Book) => (b.pages[0].elements[0] as Extract<Element, { type: 'piece' }>).fields

  it('sets a field', () => {
    expect(fieldsOf(setPieceField('p1', 'pc', 'number', '042')(book()))).toEqual({ title: 'Train', place: 'Oslo', number: '042' })
  })
  it("removes the key on ''", () => {
    expect(fieldsOf(setPieceField('p1', 'pc', 'place', '')(book()))).toEqual({ title: 'Train' })
  })
  it('ignores a key the kind does not have', () => {
    const b = book()
    expect(setPieceField('p1', 'pc', 'seat', '12A')(b)).toBe(b)
  })
  it('returns the same book when nothing changes', () => {
    const b = book()
    expect(setPieceField('p1', 'pc', 'title', 'Train')(b)).toBe(b)
    expect(setPieceField('p1', 'pc', 'number', '')(b)).toBe(b)
    expect(setPieceField('p1', 'nope', 'title', 'x')(b)).toBe(b)
  })
})
