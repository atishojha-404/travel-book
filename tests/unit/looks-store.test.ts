import { beforeEach, describe, expect, it, vi } from 'vitest'
import { lookOf } from '../../src/core/bookLook'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { setBackPart } from '../../src/core/layout/backCover'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element } from '../../src/core/model'
import { cleanLook, toJson } from '../../src/core/serialize'

const db = new Map<IDBValidKey, unknown>()
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  keys: async () => [...db.keys()],
  getMany: async (ks: IDBValidKey[]) => ks.map((k) => db.get(k)),
  set: async (k: IDBValidKey, v: unknown) => { db.set(k, v) },
  del: async (k: IDBValidKey) => { db.delete(k) },
  delMany: async (ks: IDBValidKey[]) => { for (const k of ks) db.delete(k) },
}))
const { LOOKS_FULL, defaultLookName, deleteLook, listLooks, lookFromFile, renameLook, saveLook } = await import('../../src/platform/looks')
const { reasonText } = await import('../../src/platform/versions')

const book = (title = 'Ladakh') => ({ ...newBook(title, 'A'), pages: [] })
const look = () => lookOf(book())
beforeEach(() => { db.clear(); vi.useRealTimers() })

describe('saved looks', () => {
  it('saveLook stores a trimmed name and listLooks returns newest first', async () => {
    vi.useFakeTimers(); vi.setSystemTime(1000)
    const a = await saveLook('  First  ', look())
    vi.setSystemTime(2000)
    await saveLook('Second', look())
    expect(a.name).toBe('First')
    expect((await listLooks()).map((l) => l.name)).toEqual(['Second', 'First'])
    await expect(saveLook('   ', look())).rejects.toThrow()
  })
  it('the 21st save throws LOOKS_FULL and the store keeps 20', async () => {
    for (let i = 0; i < 20; i++) await saveLook(`L${i}`, look())
    await expect(saveLook('one more', look())).rejects.toThrow(LOOKS_FULL)
    expect(db.size).toBe(20)
  })
  it('rename and delete', async () => {
    const a = await saveLook('A', look())
    await renameLook(a.id, ' B ')
    expect((await listLooks())[0].name).toBe('B')
    await expect(renameLook(a.id, ' ')).rejects.toThrow()
    await renameLook('nope', 'X'); await deleteLook('nope')
    expect(await listLooks()).toHaveLength(1)
    await deleteLook(a.id)
    expect(await listLooks()).toEqual([])
  })
  it('leaves out damaged records', async () => {
    await saveLook('Good', look())
    db.set('x', { id: 'x', name: 'Bad', savedAt: 1, look: { theme: 'nope' } })
    db.set('y', 'junk')
    db.set('z', { id: 'z', name: 'Bad2', savedAt: 1, look: { ...look(), cover: { design: 'cloth', clothColor: 'red' } } })
    expect((await listLooks()).map((l) => l.name)).toEqual(['Good'])
  })
  it('damaged records are cleared before the cap is counted', async () => {
    for (let i = 0; i < 15; i++) await saveLook(`L${i}`, look())
    for (let i = 0; i < 5; i++) db.set(`bad${i}`, { junk: i })
    await saveLook('fits', look())
    expect(db.size).toBe(16)
    expect([...db.keys()].some((k) => String(k).startsWith('bad'))).toBe(false)
  })
  it('a record with an empty name is left out; a long name is cut to 60', async () => {
    db.set('a', { id: 'a', name: '   ', savedAt: 1, look: look() })
    db.set('b', { id: 'b', name: ' ' + 'x'.repeat(90), savedAt: 2, look: look() })
    const l = await listLooks()
    expect(l.map((x) => x.id)).toEqual(['b'])
    expect(l[0].name).toHaveLength(60)
  })
  it('cleanLook keeps a fully populated look and caps a long trim preset', () => {
    const full = {
      theme: 'vintage', cover: { design: 'cloth', illustration: 'beach', clothColor: '#aabbcc' },
      trim: { w: 148, h: 210, preset: 'A5' }, bleed: 3, safe: 5, gutterSafe: 15,
      papers: { content: { background: 'grid', paperColor: '#ffeecc', bgFade: 0.5 }, notes: { background: 'plain' } },
      frame: 'polaroid', filter: null, printShop: { binding: 'hardcover', wrapMm: 15, maxPages: 80 }, copyNameOnCover: true,
    }
    expect(cleanLook(full)).toEqual(full)
    expect(cleanLook({ ...full, trim: { ...full.trim, preset: 'y'.repeat(41) } })?.trim.preset).toBe('custom')
  })
  it('cleanLook reads both covers, drops what is damaged one by one and never keeps a photo', () => {
    const cover = { design: 'collage', color: '#5c6638', titleAt: 'top', photoCount: 4 }, back = { design: 'pattern', color: '#b9c8ab', pattern: 'dots', off: ['blurb', 'made'], strip: true }
    const read = (c: object, b: unknown) => cleanLook({ ...look(), cover: c, back: b })!
    expect(read(cover, back)).toMatchObject({ cover, back })
    const photos = { photoIds: ['p1'], placedIds: ['p1'], placedOn: { w: 200, h: 200, bleed: 3, count: 3 }, keptPhotoId: 'p1', photoLooks: { p1: { crop: { x: 0, y: 0, w: 1, h: 1 }, filter: 'bw' } }, stickersOff: true, fitted: { title: 20 }, taken: ['made'], keptStrip: [], laidOn: { w: 200, h: 200, bleed: 3, safe: 5, gutterSafe: 15 } }
    const l = read({ ...cover, ...photos }, { ...back, ...photos })
    expect(l.cover).toEqual(cover)
    expect(l.back).toEqual(back)
    expect(read({ ...cover, color: 'red', titleAt: 'left', photoCount: 7 }, { ...back, color: 7, pattern: 'spots', off: ['blurb', 'x'], strip: 'yes' })).toMatchObject({ cover: { design: 'collage' }, back: { design: 'pattern', off: ['blurb'] } })
    expect(read({ ...cover, color: 'red', titleAt: 'left', photoCount: 7 }, {}).cover).toEqual({ design: 'collage' })
    expect(read(cover, {}).back).toEqual({})
    // A back that can't be read, and none, leave the book's back alone.
    for (const bad of [undefined, null, 7, [], 'same', { design: 'velvet' }]) expect('back' in read(cover, bad), String(bad)).toBe(false)
  })
  it('cleanLook drops a stored spine width and a photo paper', () => {
    const l = cleanLook({ ...look(), printShop: { binding: 'hardcover', spineMm: 4, wrapMm: 15 }, papers: { content: { background: 'photo' }, notes: { background: 'grid' } } })
    expect(l?.printShop).toEqual({ binding: 'hardcover', wrapMm: 15 })
    expect(l?.papers).toEqual({ notes: { background: 'grid' } })
  })
  it('cleanLook keeps a known lang, English included, and drops an unknown one', () => {
    expect(look().lang).toBe('en')
    expect(cleanLook({ ...look(), lang: 'ne' })?.lang).toBe('ne')
    expect(cleanLook({ ...look(), lang: 'en' })?.lang).toBe('en')
    expect('lang' in cleanLook({ ...look(), lang: 'xx' })!).toBe(false)
    const { lang: _, ...older } = look()
    expect('lang' in cleanLook(older)!).toBe(false)
  })
  it('a saved English look reads back with lang en', async () => {
    await saveLook('Plain', look())
    expect((await listLooks())[0].look.lang).toBe('en')
  })
  it('clamps a stored look the way a book is', async () => {
    db.set('x', { id: 'x', name: 'Big', savedAt: 1, look: { ...look(), trim: { w: 1e9, h: 1e9, preset: 'p' }, bleed: 1e6 } })
    const [l] = await listLooks()
    expect(l.look.trim.w).toBeLessThan(1e4)
    expect(l.look.bleed).toBeLessThan(1e3)
  })
})

describe('defaultLookName', () => {
  it('uses the title, else My look, cut to 60', () => {
    expect(defaultLookName(book('  Ladakh '))).toBe('Ladakh')
    expect(defaultLookName(book('  '))).toBe('My look')
    expect(defaultLookName(book('x'.repeat(80)))).toHaveLength(60)
  })
})

describe('lookFromFile', () => {
  it('gives the title and lookOf for a real project', () => {
    const b = book('Spiti')
    expect(lookFromFile(toJson(b))).toEqual({ ok: true, name: 'Spiti', look: lookOf(b) })
  })
  it('carries what is not on the back just as a look saved in the app, the small photos included', () => {
    const its = Array.from({ length: 6 }, (_, i): MediaItem => ({ id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg', takenAt: i < 5 ? `2024-11-05T0${i}:00:00` : null, camera: 'c', orientation: 1, width: 4000, height: 3000 }))
    const b0 = autoLayout({ ...book('Spiti'), photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
    const isStrip = (e: Element) => e.type === 'photo' && e.role === 'back-photo'
    const gone: Book = { ...b0, pages: b0.pages.map((p) => ({ ...p, elements: p.elements.filter((e) => !isStrip(e)) })) }
    expect(b0.pages.at(-1)!.elements.some(isStrip)).toBe(true)
    for (const b of [b0, gone, setBackPart('photos', false, its)(b0), setBackPart('until', false, its)(gone)]) {
      const r = lookFromFile(toJson(b))
      expect(r.ok && r.look).toEqual(lookOf(b, its))
    }
    const r = lookFromFile(toJson(gone))
    expect(r.ok && r.look.back).toEqual({ off: ['photos'] })
  })
  it("says This isn't a Travel Book file. for junk, damaged or too-new text", () => {
    const msg = { ok: false, message: "This isn't a Travel Book file." }
    expect(lookFromFile('not json')).toEqual(msg)
    expect(lookFromFile('{"version":1}')).toEqual(msg)
    expect(lookFromFile(toJson(book()).replace('"version": 1', '"version": 99'))).toEqual(msg)
  })
})

it('before-look has the text Before using a saved look', () => {
  expect(reasonText({ reason: 'before-look' })).toBe('Before using a saved look')
})
