import { describe, expect, it } from 'vitest'
import type { Book, Element, Page } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import {
  History, addElement, addPage, moveElement, removeElement, removePage,
  setCrew, setPicks, setTrim, updateElement,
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
  it('ops are immutable', () => {
    const b = deepFreeze(sample())
    const snap = structuredClone(b)
    const h = new History(b)
    h.apply(updateElement('p1', 'e1', { rotation: 5 }))
    h.apply(addElement('p2', tape('e3')))
    h.apply(removeElement('p1', 'e2'))
    h.apply(moveElement('p1', 'e1', 1, 2))
    h.apply(addPage(0, 'content'))
    h.apply(removePage('p3'))
    h.apply(setPicks(['a']))
    h.apply(setCrew([{ id: 'c', name: 'N' }]))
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
    expect(removePage('nope')(b)).toBe(b)
  })

  it('addPage inserts after index with right background', () => {
    const b = sample()
    const mid = addPage(0, 'content')(b)
    expect(mid.pages.length).toBe(4)
    expect(mid.pages[1]).toMatchObject({ kind: 'content', background: 'lined', elements: [] })
    expect(mid.pages[1].id).not.toBe('p2')
    expect(addPage(-1, 'cover')(b).pages[0]).toMatchObject({ kind: 'cover', background: 'kraft' })
    expect(addPage(-1, 'notes')(b).pages[0].background).toBe('lined')
    expect(addPage(2, 'back')(b).pages[3].kind).toBe('back')
  })

  it('removePage removes only that page', () => {
    const r = removePage('p2')(sample())
    expect(r.pages.map(p => p.id)).toEqual(['p1', 'p3'])
  })

  it('setPicks and setCrew', () => {
    const b = sample()
    expect(setPicks(['x', 'y'])(b).picks).toEqual(['x', 'y'])
    expect(setCrew([{ id: 'c', name: 'N' }])(b).crew).toEqual([{ id: 'c', name: 'N' }])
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
    h.apply(removePage('nope'))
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
