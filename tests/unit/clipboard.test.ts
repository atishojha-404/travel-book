// What a copy of each kind of thing is, and where it lands.
import { describe, expect, it } from 'vitest'
import { removeElements } from '../../src/core/arrange'
import { copyElements, pasted, pasteElements, type Clip } from '../../src/core/clipboard'
import { applyCrew } from '../../src/core/crew'
import { setLanguage } from '../../src/core/language'
import { makePanorama } from '../../src/core/layout/panorama'
import { pageSide } from '../../src/core/layout/spreads'
import { newBook, type Book, type Element, type Page, type PageKind } from '../../src/core/model'
import { pagesForCopy } from '../../src/core/pdf/plan'
import { LIMITS, fromJson, toJson } from '../../src/core/serialize'
import { safeBox } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>
type PhotoEl = Extract<Element, { type: 'photo' }>
const st = (id: string, x = 40, y = 40, stickerId = 'tw:1f3d4'): Element => ({ id, type: 'sticker', stickerId, box: { x, y, w: 20, h: 20 }, rotation: 0 })
const photo = (id: string, extra: Partial<PhotoEl> = {}): PhotoEl => ({ id, type: 'photo', photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 0.5 }, frame: 'polaroid', box: { x: 40, y: 60, w: 50, h: 50 }, rotation: 3, ...extra })
const words = (id: string, extra: Partial<TextEl> = {}): TextEl => ({ id, type: 'text', text: 'Hello', font: 'kalam', sizePt: 12, color: '#000000', align: 'left', box: { x: 40, y: 100, w: 60, h: 10 }, rotation: 0, ...extra })
const pg = (id: string, kind: PageKind, elements: Element[] = [], day?: number): Page => ({ id, kind, background: 'lined', elements, ...(day ? { day } : {}) })
/** Pages: cover crew ded c1 c2 (day 1) d1 (day 2) n back. */
const book = (on: Record<string, Element[]> = {}): Book => ({
  ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: null }],
  pages: [pg('cover', 'cover', on.cover), pg('crew', 'crew', on.crew), pg('ded', 'dedication', on.ded), pg('c1', 'content', on.c1, 1), pg('c2', 'content', on.c2, 1), pg('d1', 'content', on.d1, 2), pg('n', 'notes', on.n), pg('back', 'back', on.back)],
})
const els = (b: Book, id: string) => b.pages.find((p) => p.id === id)!.elements
const paste = (b: Book, clip: Clip | null, to: string): Book => {
  const made = pasted(b, clip!, to)
  if (typeof made === 'string') throw new Error(made)
  return pasteElements(to, made, clip!.stickers)(b)
}
const copyTo = (b: Book, ids: string[], from: string, to: string) => paste(b, copyElements(b, from, ids), to)
const last = (b: Book, id: string) => els(b, id).at(-1)!
const uniqueIds = (b: Book) => { const all = b.pages.flatMap((p) => p.elements.map((e) => e.id)); return new Set(all).size === all.length }

describe('where a paste lands', () => {
  it('beside what it would hide, further each time, in front', () => {
    let b = book({ c1: [st('a'), st('z', 100, 100)] })
    const clip = copyElements(b, 'c1', ['a'])
    b = paste(b, clip, 'c1'); b = paste(b, clip, 'c1')
    expect(els(b, 'c1').map((e) => e.box.x)).toEqual([40, 100, 45, 50])
    expect(els(b, 'c1').map((e) => e.box.y)).toEqual([40, 100, 45, 50])
    expect(uniqueIds(b)).toBe(true)
  })
  it('towards the inside at the edge of the safe area', () => {
    const b = book(), s = safeBox(b, pageSide(3)), corner = { ...st('a'), box: { x: s.x + s.w - 20, y: s.y + s.h - 20, w: 20, h: 20 } } as Element
    const out = last(copyTo(book({ c1: [corner] }), ['a'], 'c1', 'c1'), 'c1')
    expect(out.box.x).toBeCloseTo(corner.box.x - 5, 9); expect(out.box.y).toBeCloseTo(corner.box.y - 5, 9)
  })
  it('in the same place in the safe area on a page of the other side, and in the same place on the same side', () => {
    const b = book({ c1: [st('a'), words('w')] })
    const inside = (x: Book, id: string, i: number) => els(x, id)[i].box.x - safeBox(x, pageSide(x.pages.findIndex((p) => p.id === id))).x
    const other = copyTo(b, ['a', 'w'], 'c1', 'c2'), same = copyTo(b, ['a', 'w'], 'c1', 'd1')
    for (const i of [0, 1]) expect(inside(other, 'c2', i)).toBeCloseTo(inside(b, 'c1', i), 9)
    expect(els(same, 'd1').map((e) => e.box)).toEqual(els(b, 'c1').map((e) => e.box))
  })
  it('a photo that fills the page fills the other one too', () => {
    const b0 = book(), full = photo('p', { rotation: 0, frame: 'none', box: { x: -b0.bleed, y: -b0.bleed, w: b0.trim.w + 2 * b0.bleed, h: b0.trim.h + 2 * b0.bleed } })
    expect(last(copyTo(book({ c1: [full] }), ['p'], 'c1', 'c2'), 'c2').box).toEqual(full.box)
  })
  it('on the page when the page has become smaller', () => {
    const b = book({ c1: [st('a', 180, 180)] }), clip = copyElements(b, 'c1', ['a']), small = { ...b, trim: { ...b.trim, w: 120, h: 120 } }
    expect(last(paste(small, clip, 'd1'), 'd1').box).toMatchObject({ x: 100, y: 100 })
  })
  it('several keep their order and their distances', () => {
    const b = copyTo(book({ c1: [st('a', 40, 40), st('b', 60, 45), st('c', 70, 70)] }), ['c', 'a'], 'c1', 'c1')
    expect(els(b, 'c1').slice(3).map((e) => [e.box.x, e.box.y])).toEqual([[45, 45], [75, 75]])
  })
  it('not on a page that is full, and not what is gone', () => {
    const many = Array.from({ length: LIMITS.elementsPerPage }, (_, i) => st(`s${i}`))
    const b = book({ c1: many, c2: [photo('p')] })
    expect(pasted(b, copyElements(b, 'c1', ['s1'])!, 'c1')).toBe('full')
    const clip = copyElements(b, 'c2', ['p'])!
    expect(pasted({ ...b, photos: [] }, clip, 'd1')).toBe('nothing')
    expect(pasted(b, clip, 'gone')).toBe('nothing')
  })
})

describe('what a copy is', () => {
  it('keeps what one sees, without a role, and leaves the original', () => {
    const b = book({ cover: [words('t', { role: 'title', text: 'Peru' }), photo('h', { role: 'cover-hero', filter: 'warm', caption: 'Hi' })] })
    const out = copyTo(b, ['t', 'h'], 'cover', 'c1'), [t, h] = els(out, 'c1')
    expect(t).toMatchObject({ type: 'text', text: 'Peru' }); expect(t).not.toHaveProperty('role')
    expect(h).toMatchObject({ photoId: 'a.jpg', filter: 'warm', caption: 'Hi', frame: 'polaroid', rotation: 3 }); expect(h).not.toHaveProperty('role')
    expect(els(out, 'cover')).toEqual(els(b, 'cover'))
  })
  it('words the app wrote follow the language still; a note, a prompt and a part are only words', () => {
    const b = book({ c1: [words('w', { role: 'back-line', said: { key: 'madeWith' }, text: 'Made with Travel Book', part: 'made', noteBy: 'm1', block: 'k', align: 'center' })] })
    const out = copyTo(b, ['w'], 'c1', 'd1'), w = last(out, 'd1') as TextEl
    for (const key of ['role', 'part', 'noteBy', 'block']) expect(w).not.toHaveProperty(key)
    expect(w.said).toEqual({ key: 'madeWith' })
    const de = last(setLanguage('de')(out), 'd1') as TextEl
    expect(de.text).not.toBe(w.text)
  })
  it('leaves out words that are not there', () => {
    const b = book({ c1: [words('w', { text: ' ', role: 'prompt-answer', block: 'k' }), st('a')] })
    expect(copyElements(b, 'c1', ['w'])).toBeNull()
    expect(copyElements(b, 'c1', ['w', 'a'])!.elements).toHaveLength(1)
  })
  it('a crew face is a round photo, and survives a change of the crew', () => {
    const crew = [{ id: 'm', name: 'Asha', facePhotoId: 'a.jpg' }]
    const made = applyCrew(crew)({ ...book() }), face = els(made, 'crew').find((e) => e.type === 'photo')!
    const b = copyTo(made, [face.id], 'crew', 'crew'), copy = last(b, 'crew')
    expect(copy).toMatchObject({ frame: 'round' }); expect(copy).not.toHaveProperty('role')
    expect(els(applyCrew([])(b), 'crew').some((e) => e.id === copy.id)).toBe(true)
  })
  it('the crew stamp is replaced when the crew changes, its copy stays', () => {
    const made = applyCrew([{ id: 'm', name: 'Asha' }])(book()), stamp = els(made, 'crew').find((e) => e.type === 'stamp')!
    const b = copyTo(made, [stamp.id], 'crew', 'crew'), copy = last(b, 'crew').id
    const after = els(applyCrew([{ id: 'm', name: 'Bela' }])(b), 'crew').filter((e) => e.type === 'stamp')
    expect(after).toHaveLength(2); expect(after.map((e) => e.id)).toContain(copy); expect(after.map((e) => e.id)).not.toContain(stamp.id)
  })
  it('a half of a photo across both pages is the whole photo in the safe area', () => {
    const wide = makePanorama('c2')(book({ c2: [photo('p')] }))
    const page = wide.pages.find((p) => p.elements.some((e) => e.type === 'photo' && e.panorama))!, half = page.elements[0] as PhotoEl
    const b = copyTo(wide, [half.id], page.id, 'c1'), copy = last(b, 'c1') as PhotoEl, s = safeBox(b, pageSide(3))
    expect(copy).not.toHaveProperty('panorama')
    expect(copy.box.w / copy.box.h).toBeCloseTo(half.box.w / half.box.h, 6)
    expect(copy.box.w).toBeCloseTo(s.w, 6); expect(copy.box.x).toBeCloseTo(s.x, 6)
    expect(copy.crop).toEqual(half.crop)
    expect(copyElements(wide, page.id, [half.id], true)).toBeNull()
  })
  it('is in a friend\'s own copy too, and the book opens again', () => {
    const b = copyTo(book({ ded: [words('d', { role: 'dedication-name', text: 'For all' })] }), ['d'], 'ded', 'ded')
    const friend = pagesForCopy(b, { id: 'm', name: 'Asha' }), page = friend.find((p) => p.kind === 'dedication')!
    expect(page.elements.some((e) => e.id === last(b, 'ded').id)).toBe(true)
    expect(fromJson(toJson(b)).pages).toEqual(b.pages)
  })
})

describe('cut', () => {
  const cut = (b: Book, page: string, ids: string[]) => [copyElements(b, page, ids, true)!, removeElements(page, ids)(b)] as const
  it('put back it is the same again, and after that a copy', () => {
    const b = book({ c1: [words('h', { role: 'day-heading' }), st('a')] }), [clip, without] = cut(b, 'c1', ['h'])
    const back = paste(without, clip, 'c1')
    expect(last(back, 'c1')).toEqual(els(b, 'c1')[0])
    const twice = paste(back, clip, 'c1')
    expect(last(twice, 'c1')).not.toHaveProperty('role'); expect(uniqueIds(twice)).toBe(true)
  })
  it('on another page of the day too, on one of another day it is a copy', () => {
    const [clip, without] = cut(book({ c1: [words('h', { role: 'day-heading' })] }), 'c1', ['h'])
    expect(last(paste(without, clip, 'c2'), 'c2')).toMatchObject({ id: 'h', role: 'day-heading' })
    expect(last(paste(without, clip, 'd1'), 'd1')).not.toHaveProperty('role')
  })
  it('is a copy when Undo has brought it back, or the app has made it anew', () => {
    const b = book({ cover: [words('t', { role: 'title', text: 'Peru' })] }), [clip, without] = cut(b, 'cover', ['t'])
    expect(last(paste(b, clip, 'cover'), 'cover')).not.toHaveProperty('role')
    const anew = pasteElements('cover', [words('t2', { role: 'title', text: 'Peru' })])(without)
    expect(last(paste(anew, clip, 'cover'), 'cover')).not.toHaveProperty('role')
  })
  it('a prompt goes back to its page only', () => {
    const b = book({ c1: [words('q', { role: 'prompt', block: 'k' }), words('a', { role: 'prompt-answer', block: 'k' })] }), [clip, without] = cut(b, 'c1', ['q', 'a'])
    expect(els(paste(without, clip, 'c1'), 'c1')).toEqual(els(b, 'c1'))
    expect(els(paste(without, clip, 'c2'), 'c2').some((e) => 'block' in e)).toBe(false)
  })
})

describe('an uploaded sticker', () => {
  it('comes with its picture when that has gone from the book', () => {
    const b = { ...book({ c1: [st('a', 40, 40, 'user:u1')] }), userStickers: [{ id: 'u1', relPath: 'stickers/u1.png' }] }
    const clip = copyElements(b, 'c1', ['a'])!
    expect(paste({ ...b, userStickers: [] }, clip, 'd1').userStickers).toEqual(b.userStickers)
    expect(paste(b, clip, 'd1').userStickers).toBe(b.userStickers)
  })
})
