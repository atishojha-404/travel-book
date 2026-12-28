// Moving, ordering, lining up, spacing and removing several things of a page.
import { describe, expect, it } from 'vitest'
import { alignElements, around, meets, moveElements, orderElements, removeElements, seenBox, spaceElements } from '../../src/core/arrange'
import { makePanorama } from '../../src/core/layout/panorama'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'

type PhotoEl = Extract<Element, { type: 'photo' }>
const box = (x: number, y: number, w = 20, h = 10) => ({ x, y, w, h })
const st = (id: string, x = 0, y = 0, w = 20, h = 10, rotation = 0): Element => ({ id, type: 'sticker', stickerId: 'tw:1f3d4', box: box(x, y, w, h), rotation })
const photo = (id: string, x = 0, y = 0, w = 50, h = 50): PhotoEl => ({ id, type: 'photo', photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', box: box(x, y, w, h), rotation: 0 })
/** A photo's tape is over the middle of its top. */
const tapeOnPhoto = (id: string, p: Element): Element => ({ id, type: 'tape', color: '#ffffff', rotation: 0, box: { x: p.box.x + p.box.w / 2 - 10, y: p.box.y - 3, w: 20, h: 6 } })
const book = (...elements: Element[]): Book => ({ ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: null }],
  pages: ['c', 'n', 'l', 'r', 'x', 'y', 'z', 'b'].map((id): Page => ({ id, kind: id === 'c' ? 'cover' : 'content', background: 'lined', elements: id === 'x' ? elements : [] })) })
const on = (b: Book) => b.pages.find((p) => p.id === 'x')!.elements
const order = (b: Book) => on(b).map((e) => e.id).join('')
const at = (b: Book, id: string) => on(b).find((e) => e.id === id)!

describe('what is seen', () => {
  it('goes by the turned thing', () => {
    expect(seenBox(st('a', 10, 10, 20, 10, 90))).toEqual({ x: 15, y: 5, w: expect.closeTo(10, 9), h: expect.closeTo(20, 9) })
    expect(around([box(5, 5), box(40, 1, 10, 50)])).toEqual({ x: 5, y: 1, w: 45, h: 50 })
  })
  it('two turned things meet only where they lie over each other', () => {
    expect(meets(st('a', 0, 0), st('b', 19, 9))).toBe(true)
    expect(meets(st('a', 0, 0), st('b', 20, 0))).toBe(false)
    // Their bounds overlap, they do not.
    expect(meets(st('a', 0, 0, 40, 2, 45), st('b', 22, -8, 40, 2, 45))).toBe(false)
  })
})

describe('moveElements and removeElements', () => {
  it('moves them all by the same', () => {
    const b = moveElements('x', ['a', 'c'], 3, -2)(book(st('a', 1, 5), st('b', 2, 5), st('c', 3, 5)))
    expect(on(b).map((e) => [e.box.x, e.box.y])).toEqual([[4, 3], [2, 5], [6, 3]])
  })
  it('gives the same book when nothing changes', () => {
    const b = book(st('a'))
    for (const op of [moveElements('x', ['a'], 0, 0), moveElements('x', ['q'], 1, 1), moveElements('q', ['a'], 1, 1), removeElements('x', ['q']), removeElements('q', ['a']), orderElements('x', ['a'], 'front'), orderElements('x', [], 'back'),
      alignElements('x', ['a'], 'left'), spaceElements('x', ['a'], 'across')]) expect(op(b)).toBe(b)
  })
  it('removes them', () => { expect(order(removeElements('x', ['a', 'c'])(book(st('a'), st('b'), st('c'))))).toBe('b') })
  it('marks the page as used', () => {
    const b = book(st('a')), filler = { ...b, pages: b.pages.map((p) => (p.id === 'x' ? { ...p, filler: true as const } : p)) }
    expect(moveElements('x', ['a'], 1, 0)(filler).pages[4].filler).toBeUndefined()
  })
})

describe('a photo across both pages', () => {
  const wide = () => {
    const b = book(photo('p', 40, 40), st('a')), made = makePanorama('x')(b)
    expect(made).not.toBe(b)
    return made
  }
  it('neither moves nor changes its order, and nothing goes behind it', () => {
    const b = wide(), half = on(b)[0].id
    expect(on(b)[0]).toMatchObject({ panorama: expect.anything() })
    expect(moveElements('x', [half], 5, 5)(b)).toBe(b)
    expect(orderElements('x', [half], 'front')(b)).toBe(b)
    expect(orderElements('x', ['a'], 'back')(b)).toBe(b)
    expect(on(moveElements('x', [half, 'a'], 5, 5)(b))[0]).toBe(on(b)[0])
  })
  it('goes as a whole when it is among those removed', () => {
    const b = wide()
    expect(removeElements('x', [on(b)[0].id, 'a'])(b).pages.flatMap((p) => p.elements)).toEqual([])
  })
})

describe('orderElements', () => {
  const four = () => book(st('a'), st('b'), st('c'), st('d'))
  it('to front and to back keep their own order', () => {
    expect(order(orderElements('x', ['c', 'a'], 'front')(four()))).toBe('bdac')
    expect(order(orderElements('x', ['d', 'b'], 'back')(four()))).toBe('bdac')
  })
  it('one step, for one and for several', () => {
    expect(order(orderElements('x', ['b'], 'forward')(four()))).toBe('acbd')
    expect(order(orderElements('x', ['c'], 'backward')(four()))).toBe('acbd')
    expect(order(orderElements('x', ['a', 'c'], 'forward')(four()))).toBe('bacd')
    const top = four(); expect(orderElements('x', ['d'], 'forward')(top)).toBe(top)
    expect(orderElements('x', ['c', 'd'], 'forward')(top)).toBe(top)
  })
  it('a step passes the next thing it lies over, not one elsewhere', () => {
    const b = book(st('a', 0, 0), st('b', 100, 100), st('c', 5, 5), st('d', 100, 50))
    expect(order(orderElements('x', ['a'], 'forward')(b))).toBe('bcad')
    expect(order(orderElements('x', ['c'], 'backward')(b))).toBe('cabd')
    expect(order(orderElements('x', ['b'], 'forward')(b))).toBe('acbd')
  })
  it('takes the tape of a photo along', () => {
    const b = book(photo('p', 40, 40), tapeOnPhoto('t', photo('p', 40, 40)), st('a', 45, 45))
    expect(order(orderElements('x', ['p'], 'front')(b))).toBe('apt')
    expect(order(orderElements('x', ['p'], 'forward')(b))).toBe('apt')
    expect(order(orderElements('x', ['t'], 'front')(b))).toBe('pat')
  })
})

describe('alignElements', () => {
  const b = () => book(st('a', 10, 10), st('b', 50, 40, 30, 10), st('c', 25, 80, 20, 10, 90))
  it.each([['left', [10, 10, 5]], ['right', [60, 50, 65 - 0]], ['middle', [35, 30, 35]]] as const)('%s', (to, xs) => {
    const out = alignElements('x', ['a', 'b', 'c'], to)(b())
    const seen = on(out).map((e) => seenBox(e))
    if (to === 'left') expect(seen.map((s) => s.x)).toEqual([10, 10, 10].map((v) => expect.closeTo(v, 9)))
    if (to === 'right') expect(seen.map((s) => s.x + s.w)).toEqual([80, 80, 80].map((v) => expect.closeTo(v, 9)))
    if (to === 'middle') expect(seen.map((s) => s.x + s.w / 2)).toEqual([45, 45, 45].map((v) => expect.closeTo(v, 9)))
    expect(on(out).map((e) => e.box.x)).toEqual(xs.map((v) => expect.closeTo(v, 9)))
    expect(on(out).map((e) => e.box.y)).toEqual([10, 40, 80])
    expect(alignElements('x', ['a', 'b', 'c'], to)(out)).toBe(out)
  })
  it.each([['top', (s: { y: number }) => s.y, 10], ['bottom', (s: { y: number; h: number }) => s.y + s.h, 95], ['centre', (s: { y: number; h: number }) => s.y + s.h / 2, 52.5]] as const)('%s', (to, of, want) => {
    expect(on(alignElements('x', ['a', 'b', 'c'], to)(b())).map((e) => of(seenBox(e)))).toEqual([want, want, want].map((v) => expect.closeTo(v, 9)))
  })
  it('leaves the others', () => { expect(at(alignElements('x', ['a', 'b'], 'left')(b()), 'c').box.x).toBe(25) })
})

describe('spaceElements', () => {
  it('makes the distances equal, by where they are and not by their order', () => {
    const b = spaceElements('x', ['a', 'b', 'c'], 'across')(book(st('b', 100, 0), st('c', 20, 9), st('a', 0, 0, 10, 10)))
    expect(at(b, 'a').box.x).toBe(0); expect(at(b, 'b').box.x).toBe(100)
    expect(at(b, 'c').box.x).toBe(45)
    expect(spaceElements('x', ['a', 'b', 'c'], 'across')(b)).toBe(b)
  })
  it('down, also when they overlap', () => {
    const b = spaceElements('x', ['a', 'b', 'c'], 'down')(book(st('a', 0, 0, 10, 40), st('b', 0, 10, 10, 40), st('c', 0, 40, 10, 40)))
    expect(at(b, 'b').box.y).toBe(20)
  })
  it('needs three', () => { const b = book(st('a'), st('b', 50)); expect(spaceElements('x', ['a', 'b'], 'across')(b)).toBe(b) })
})
