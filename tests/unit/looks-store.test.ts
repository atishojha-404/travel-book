import { beforeEach, describe, expect, it, vi } from 'vitest'
import { lookOf } from '../../src/core/bookLook'
import { newBook } from '../../src/core/model'
import { toJson } from '../../src/core/serialize'

const db = new Map<IDBValidKey, unknown>()
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  keys: async () => [...db.keys()],
  getMany: async (ks: IDBValidKey[]) => ks.map((k) => db.get(k)),
  set: async (k: IDBValidKey, v: unknown) => { db.set(k, v) },
  del: async (k: IDBValidKey) => { db.delete(k) },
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
