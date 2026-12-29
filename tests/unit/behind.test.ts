// What a person put behind the app's own things stays behind them wherever the app makes its things anew.
import { describe, expect, it } from 'vitest'
import { orderElements } from '../../src/core/arrange'
import { applyCrew, setBookInfo } from '../../src/core/crew'
import { setLanguage } from '../../src/core/language'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { fillBackCover } from '../../src/core/layout/backCover'
import { setBackDesign, setBackPhoto, setCoverDesign, setCoverPhoto, setTitlePlace } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type CrewMember, type Element, type PageKind } from '../../src/core/model'
import { addElement, removeElement, updateElement } from '../../src/core/ops'
import { copyPages } from '../../src/core/pdf/plan'
import { fromJson, toJson } from '../../src/core/serialize'
import { renewed } from '../../src/core/stack'

const items: MediaItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 3)}T1${i}:00:00`, camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
const m = (id: string, name: string, extra: Partial<CrewMember> = {}): CrewMember => ({ id, name, ...extra })
const built = (crew: CrewMember[] = [m('1', 'Asha'), m('2', 'Ben')]): Book =>
  autoLayout({ ...newBook('Goa', 'Anita'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id), crew }, items)
const page = (b: Book, kind: PageKind) => b.pages.find((p) => p.kind === kind)!
const mine = (id = 'mine'): Element => ({ id, type: 'sticker', stickerId: 'tw:1f3d4', rotation: 0, box: { x: -3, y: -3, w: 216, h: 216 } })
/** `b` with a thing as large as the page put behind everything on it. */
const behind = (b: Book, kind: PageKind) => orderElements(page(b, kind).id, ['mine'], 'back')(addElement(page(b, kind).id, mine())(b))
const name = (e: Element) => (e.id === 'mine' ? 'MINE' : e.type === 'text' ? e.role ?? 'text' : e.type === 'photo' ? e.role ?? 'photo' : e.type)
const names = (els: Element[]) => els.map(name)

describe('one shared rule', () => {
  const el = (id: string, text?: string): Element => (text === undefined ? mine(id) : { id, type: 'text', text, role: 'crew-name', font: 'kalam', sizePt: 12, color: '#000000', align: 'left', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0 })
  const isApps = (e: Element) => e.type === 'text'
  const run = (old: string, now: string) => renewed([...old].map((c) => el(c, /[A-Z]/.test(c) ? c : undefined)), isApps, [...now].map((c) => el(`${c}2`, c))).map((e) => e.id[0]).join('')
  it('keeps what is on top on top, and the app\'s order', () => { expect(run('ABxy', 'BAC')).toBe('BACxy') })
  it('keeps a thing behind what it was behind, and before what it was on', () => {
    expect(run('xAB', 'AB')).toBe('xAB'); expect(run('AxB', 'AB')).toBe('AxB'); expect(run('AxByC', 'ABC')).toBe('AxByC')
  })
  it('knows a thing by its words, else by its place among its kind', () => {
    expect(run('AxBC', 'BC')).toBe('xBC'); expect(run('AxB', 'AZ')).toBe('AxZ')
  })
  it('stays behind what is new when all it was behind has gone', () => { expect(run('xA', '')).toBe('x'); expect(run('xAB', 'NOP')).toBe('xNOP') })
})

describe('what was put behind the app\'s things', () => {
  it('is behind the dedication in every friend\'s copy', () => {
    const b = behind(built(), 'dedication'), els = page({ ...b, pages: copyPages(b, b.crew[0]) }, 'dedication').elements
    expect(els[0].id).toBe('mine'); expect(els).toHaveLength(4)
  })
  it('is behind the back cover filled again, whatever its design', () => {
    for (const b0 of [built(), setBackDesign('cloth', items)(built()), setBackDesign('collage', items)(built())]) {
      const b = behind(b0, 'back'), els = page(fillBackCover(items)(b), 'back').elements
      expect(els.length).toBeGreaterThan(4); expect(els[0].id).toBe('mine')
    }
  })
  it('is behind the one it was behind on the crew page, and still before the others', () => {
    let b = built([m('1', 'Asha', { facePhotoId: 'p1' }), m('2', 'Ben')])
    const crew = page(b, 'crew'), at = crew.elements.findIndex((e) => name(e) === 'crew-face')
    b = { ...b, pages: b.pages.map((p) => (p === crew ? { ...p, elements: [...p.elements.slice(0, at), mine(), ...p.elements.slice(at)] } : p)) }
    const before = names(page(b, 'crew').elements)
    const after = applyCrew([m('1', 'Zoe', { facePhotoId: 'p1' }), m('2', 'Ben')])(b)
    expect(names(page(after, 'crew').elements)).toEqual(before)
  })
  it('is behind the dedication after a change of the author', () => {
    expect(name(page(setBookInfo({ author: 'Mira' })(behind(built(), 'dedication')), 'dedication').elements[0])).toBe('MINE')
  })
  it('is between the photos of a collage where it was, when the title moves or the design changes', () => {
    let b = setCoverDesign('collage', { items })(built())
    const cover = page(b, 'cover'), at = cover.elements.findIndex((e) => name(e) === 'cover-extra')
    b = { ...b, pages: b.pages.map((p) => (p === cover ? { ...p, elements: [...p.elements.slice(0, at), mine(), ...p.elements.slice(at)] } : p)) }
    const was = names(page(b, 'cover').elements)
    expect(was.indexOf('MINE')).toBeLessThan(was.lastIndexOf('cover-extra'))
    expect(names(page(setTitlePlace('bottom')(b), 'cover').elements)).toEqual(was)
    expect(names(page(setCoverDesign('kraft', { items })(b), 'cover').elements).slice(2, 5)).toEqual(['cover-hero', 'MINE', 'tape'])
    expect(names(page(setCoverDesign('split', { items })(setCoverPhoto('p4')(b)), 'cover').elements).slice(2)).toEqual(['cover-hero', 'MINE'])
  })
})

describe('what was put behind the photos, through a design without any', () => {
  const put = (b: Book, k: PageKind, before: string, id = 'mine') => { const p = page(b, k), at = names(p.elements).findIndex((n) => n === before); return { ...b, pages: b.pages.map((x) => (x === p ? { ...p, elements: [...p.elements.slice(0, at), mine(id), ...p.elements.slice(at)] } : x)) } }
  const order = (b: Book, k: PageKind) => names(page(b, k).elements)
  it('is behind them again on the front', () => {
    for (const first of ['kraft', 'split', 'collage', 'window', 'framed'] as const) for (const through of ['plain', 'pattern', 'photo'] as const) {
      const b = put(setCoverDesign(first, { items })(built()), 'cover', 'cover-hero'), none = setCoverDesign(through, { items })(b)
      const els = order(none, 'cover')
      expect(els.indexOf('title'), `${first} ${through}`).toBeLessThan(els.indexOf('MINE')) // still on the title
      const back = order(setCoverDesign(first, { items })(none), 'cover')
      expect(back.indexOf('MINE'), `${first} ${through}`).toBeLessThan(back.indexOf('cover-hero'))
    }
  })
  it('leaves what is on them on top, and a cover nobody reordered as it was', () => {
    const b0 = setCoverDesign('kraft', { items })(built()), id = page(b0, 'cover').id, b = addElement(id, mine())(b0)
    const none = setCoverDesign('plain', { items })(b)
    expect(order(none, 'cover')).toEqual(['title', 'dates', 'MINE'])
    expect(order(setCoverDesign('kraft', { items })(none), 'cover').at(-1)).toBe('MINE')
  })
  it('is between them again, however many designs without photos came between', () => {
    const own = (b: Book, d: string) => { const els = order(b, 'cover'); return d === 'kraft' ? [els.indexOf('cover-hero'), els.indexOf('MINE'), els.indexOf('tape')] : [els.indexOf('cover-extra'), els.indexOf('MINE'), els.lastIndexOf('cover-extra')] }
    for (const design of ['kraft', 'collage'] as const) for (const through of [['plain'], ['photo'], ['pattern', 'plain', 'photo']] as const) {
      const b0 = setCoverDesign(design, { items })(built()), p = page(b0, 'cover'), at = p.elements.length - names(p.elements).reverse().findIndex((n) => n === (design === 'kraft' ? 'tape' : 'cover-extra')) - 1
      const b = { ...b0, pages: b0.pages.map((x) => (x === p ? { ...p, elements: [...p.elements.slice(0, at), mine(), ...p.elements.slice(at), mine('top')] } : x)) }
      const [under, me, over] = own(b, design)
      expect(under).toBeLessThan(me); expect(me).toBeLessThan(over)
      let none: Book = b
      for (const d of through) none = fromJson(toJson(setCoverDesign(d, { items })(none)))
      if (through.length === 1) none = setTitlePlace('bottom')(none)
      const back = setCoverDesign(design, { items })(none), [u, m1, o] = own(back, design), where = `${design} ${through}`
      expect(u, where).toBeLessThan(m1); expect(m1, where).toBeLessThan(o)
      expect(page(back, 'cover').elements.findIndex((e) => e.id === 'top'), where).toBeGreaterThan(o)
      expect(back.cover, where).not.toHaveProperty('between')
      // Brought to the front meanwhile, it stays there.
      const front = setCoverDesign(design, { items })(orderElements(page(none, 'cover').id, ['mine'], 'front')(none)), ids = page(front, 'cover').elements.map((e) => e.id)
      expect(ids.at(-1), where).toBe('mine')
    }
  })
  it('is behind them again on a cover without words', () => {
    const b0 = setCoverDesign('collage', { items })(built()), p = page(b0, 'cover')
    const b = put({ ...b0, pages: b0.pages.map((x) => (x === p ? { ...p, elements: p.elements.filter((e) => e.type !== 'text') } : x)) }, 'cover', 'cover-hero')
    expect(order(setCoverDesign('collage', { items })(setCoverDesign('plain', { items })(b)), 'cover')).toEqual(order(b, 'cover'))
  })
  it('is behind them when the back first gets some', () => {
    for (const design of ['split', 'collage', 'framed'] as const) {
      const b = behind(built(), 'back'), els = order(setBackDesign(design, items)(b), 'back')
      expect(els[0], design).toBe('MINE'); expect(els[1], design).toBe('back-hero')
      const plain = order(setBackDesign(design, items)(setBackDesign('plain', items)(setBackDesign(design, items)(b))), 'back')
      expect(plain[0], design).toBe('MINE')
    }
    const split = setBackDesign('split', items)(behind(built(), 'back')), hero = page(split, 'back').elements.find((e) => name(e) === 'back-hero')!
    expect(order(setBackPhoto('p5')(removeElement(page(split, 'back').id, hero.id)(split)), 'back').slice(0, 2)).toEqual(['MINE', 'back-hero'])
    // The tape of a strip photo deleted by itself is still the app's.
    const strip = built(), p = page(strip, 'back'), first = p.elements.find((e) => name(e) === 'back-photo')!
    const left = { ...strip, pages: strip.pages.map((x) => (x === p ? { ...p, elements: p.elements.filter((e) => e !== first).sort((x, y) => Number(y.id === `${first.id}.tape`) - Number(x.id === `${first.id}.tape`)) } : x)) }
    expect(page(left, 'back').elements[0].type).toBe('tape')
    expect(order(setBackDesign('split', items)(left), 'back')[0]).toBe('back-hero')
    const b = built(), els = order(setBackDesign('split', items)(addElement(page(b, 'back').id, mine())(b)), 'back')
    expect(els[0]).toBe('back-hero'); expect(els.at(-1)).toBe('MINE')
  })
})

describe('the crew stamp', () => {
  const stamp = (b: Book) => page(b, 'crew').elements.filter((e) => e.type === 'stamp')
  it('reworded lies over the new one, as it always did, unless it was put behind the title', () => {
    const b0 = built(), id = page(b0, 'crew').id, own = stamp(b0)[0]
    const b1 = updateElement(id, own.id, { lines: ['US TWO'] })(b0), title = page(b1, 'crew').elements[0]
    for (const b of [b1, removeElement(id, title.id)(b1)]) {
      const els = page(applyCrew([m('1', 'Zoe')])(b), 'crew').elements
      expect(els.at(-1)!.id).toBe(own.id); expect(els.filter((e) => e.type === 'stamp')).toHaveLength(2)
    }
    expect(page(applyCrew([m('1', 'Zoe')])(orderElements(id, [own.id], 'back')(b1)), 'crew').elements[0].id).toBe(own.id)
  })
  it('reworded lies over the new one too when it was moved and has no record', () => {
    const b0 = built(), id = page(b0, 'crew').id, own = stamp(b0)[0]
    const b = updateElement(id, own.id, { lines: ['US TWO'], said: undefined, box: { ...own.box, x: own.box.x - 1 } })(b0)
    expect(page(applyCrew([m('1', 'Zoe')])(b), 'crew').elements.at(-1)!.id).toBe(own.id)
    const gone = updateElement(id, own.id, { lines: ['US TWO'], box: { ...own.box, x: own.box.x - 1 } })(b0)
    expect(page(applyCrew([m('1', 'Zoe')])(setLanguage('de')(gone)), 'crew').elements.at(-1)!.id).toBe(own.id)
  })
  it('another stamp put behind it stays there', () => {
    const b0 = built(), p = page(b0, 'crew'), other = { ...stamp(b0)[0], id: 'mine', said: undefined, lines: ['HI'], box: { x: 20, y: 200, w: 30, h: 15 } } as Element
    const b = { ...b0, pages: b0.pages.map((x) => (x === p ? { ...p, elements: [p.elements[0], other, ...p.elements.slice(1)] } : x)) }
    expect(page(applyCrew([m('1', 'Zoe')])(b), 'crew').elements[1].id).toBe('mine')
  })
})
