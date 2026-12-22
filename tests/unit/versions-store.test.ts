// The browser store wrapper, with idb-keyval replaced by Maps: it must read only the open folder name's records, plus
// each version that is not in the index yet, once.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book } from '../../src/core/model'

type Db = Map<IDBValidKey, unknown>
const db: Db = new Map()
const index: Db = new Map()
const read: IDBValidKey[] = []
/** What a store does wrong: `full` is how many versions fit; `index` breaks the index store; `hook` runs before each call. */
const fail: { full: number; index: '' | 'all' | 'set'; hook: ((op: string, on: Db) => void) | null } = { full: Infinity, index: '', hook: null }
const use = (op: string, on: Db): Db => {
  fail.hook?.(op, on)
  if (on === index && (fail.index === 'all' || (fail.index === 'set' && op === 'set'))) throw new Error('index broken')
  return on
}
vi.mock('idb-keyval', () => ({
  createStore: (name: string) => (name === 'travel-book-versions-index' ? index : db),
  keys: async (s: Db) => [...use('keys', s).keys()],
  get: async (k: IDBValidKey, s: Db) => { if (s === db) read.push(k); return use('get', s).get(k) },
  getMany: async (ks: IDBValidKey[], s: Db) => { if (s === db) read.push(...ks); return ks.map((k) => use('get', s).get(k)) },
  set: async (k: IDBValidKey, v: unknown, s: Db) => {
    use('set', s)
    if (s === db && !s.has(k) && s.size >= fail.full) throw new DOMException('full', 'QuotaExceededError')
    s.set(k, v)
  },
  del: async (k: IDBValidKey, s: Db) => { use('del', s).delete(k) },
  delMany: async (ks: IDBValidKey[], s: Db) => { use('del', s); for (const k of ks) s.delete(k) },
  entries: async (s: Db) => { if (s === db) throw new Error('reads every trip'); return [...use('entries', s).entries()] },
  values: async () => { throw new Error('reads every trip') },
}))
const { VERSION_LIMITS, addVersion, deleteAllVersions, deleteVersion, isVersionKeyOf, listVersions, versionKey } = await import('../../src/platform/versions')
const { newestStored } = await import('../../src/ui/useBook')

const bookOf = (title: string): Book => ({ ...newBook(title, 'A'), pages: [] })
const put = (folderName: string, id: string, title = id) =>
  db.set(versionKey(folderName, id), { id, folderName, folderKey: `${folderName}|1|1`, savedAt: '2026-12-20T10:00:00.000Z', reason: 'auto', pages: 0, book: bookOf(title) })
const all = () => true

beforeEach(() => { db.clear(); index.clear(); read.length = 0; Object.assign(fail, { full: Infinity, index: '', hook: null }) })

describe('version keys', () => {
  it('match only their own folder name', () => {
    expect(versionKey('Ladakh', 'x')).toBe('Ladakh\u0000x')
    expect(isVersionKeyOf(versionKey('Ladakh', 'x'), 'Ladakh')).toBe(true)
    expect(isVersionKeyOf(versionKey('Ladakh 2', 'x'), 'Ladakh')).toBe(false)
    expect(isVersionKeyOf(versionKey('Ladakh', 'x'), 'Ladakh 2')).toBe(false)
    expect(isVersionKeyOf(versionKey('A|B', 'x'), 'A')).toBe(false)
    expect(isVersionKeyOf(versionKey('A', 'B|x'), 'A|B')).toBe(false)
    expect(isVersionKeyOf(versionKey('A|B', 'x'), 'A|B')).toBe(true)
    expect(isVersionKeyOf('Ladakh|x', 'Ladakh')).toBe(false)
    expect(isVersionKeyOf(42, 'Ladakh')).toBe(false)
  })
})

describe('the store reads only the open folder name', () => {
  beforeEach(() => { put('Ladakh', 'a'); put('Ladakh 2', 'b'); put('Spiti', 'c') })

  it('listVersions', async () => {
    expect((await listVersions('Ladakh', all)).map((v) => v.id)).toEqual(['a'])
    expect(read).toEqual([versionKey('Ladakh', 'a')])
  })
  it('addVersion stores under the folder key and reads no other trip once they are indexed', async () => {
    await addVersion({ folderKey: 'Goa|1|1', reason: 'auto', book: bookOf('goa') })
    read.length = 0
    expect(await addVersion({ folderKey: 'Ladakh|1|1', reason: 'auto', book: bookOf('new') })).toEqual({ stored: true })
    expect(read).toEqual([versionKey('Ladakh', 'a')])
    expect([...db.keys()].filter((k) => isVersionKeyOf(k, 'Ladakh'))).toHaveLength(2)
  })
  it('addVersion relabels the newest auto version instead of storing an identical before-* one', async () => {
    expect(await addVersion({ folderKey: 'Ladakh|1|1', reason: 'before-build', book: bookOf('a') })).toEqual({ stored: false })
    expect(db.size).toBe(3)
    expect((db.get(versionKey('Ladakh', 'a')) as { reason: string }).reason).toBe('before-build')
  })
  it('deleteVersion deletes by folder name and id', async () => {
    await deleteVersion({ folderName: 'Ladakh 2', id: 'b' })
    expect([...db.keys()]).toEqual([versionKey('Ladakh', 'a'), versionKey('Spiti', 'c')])
  })
  it('deleteAllVersions leaves other trips alone', async () => {
    await deleteAllVersions('Ladakh', all)
    expect(read).toEqual([versionKey('Ladakh', 'a')])
    expect([...db.keys()]).toEqual([versionKey('Ladakh 2', 'b'), versionKey('Spiti', 'c')])
  })
})

describe('the total across trips', () => {
  const at = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString()
  /** `n` versions of a trip, one a minute from `from`: ids `<folder>-0`, … */
  const fill = (folderName: string, n: number, from: number, reason = 'auto') => {
    for (let i = 0; i < n; i++) {
      const id = `${folderName}-${i}`
      db.set(versionKey(folderName, id), { id, folderName, folderKey: `${folderName}|1|1`, savedAt: at(from + i), reason, pages: 0, book: bookOf(id) })
    }
  }
  const ids = () => [...db.keys()].map((k) => String(k).split('\u0000')[1])
  const add = (folderName = 'New', title = 'new') => addVersion({ folderKey: `${folderName}|1|1`, reason: 'auto', book: bookOf(title) })

  it('indexes versions that are not indexed yet, one at a time, and then counts them', async () => {
    for (let t = 0; t < 8; t++) fill(`T${t}`, 25, t * 100)
    let together = 0
    fail.hook = (op, on) => { if (on === db && op === 'get') together++; if (on === index && op === 'set') together = 0; expect(together).toBeLessThan(2) }
    expect(await add()).toEqual({ stored: true })
    fail.hook = null
    expect(db.size).toBe(200)
    expect(ids()).not.toContain('T0-0')
    expect(ids()).toContain('T0-1')
    expect([...index.keys()].sort()).toEqual([...db.keys()].sort())
    expect(index.get(versionKey('T0', 'T0-1'))).toEqual({ savedAt: at(1), folderKey: 'T0|1|1', named: false })
    read.length = 0
    expect(await add('New', 'newer')).toEqual({ stored: true })
    expect(read).toEqual([...db.keys()].filter((k) => isVersionKeyOf(k, 'New')).slice(0, 1))
    expect(ids()).not.toContain('T0-1')
  })
  it('index entries without a version go, and do not count', async () => {
    fill('T', 25, 0)
    for (let i = 0; i < 300; i++) index.set(versionKey('Gone', `${i}`), { savedAt: at(i), folderKey: 'Gone|1|1', named: false })
    await add()
    expect(db.size).toBe(26)
    expect([...index.keys()].sort()).toEqual([...db.keys()].sort())
  })
  it('an index entry that makes no sense is read again', async () => {
    fill('T', 1, 0)
    index.set(versionKey('T', 'T-0'), { savedAt: 5 })
    await add()
    expect(index.get(versionKey('T', 'T-0'))).toEqual({ savedAt: at(0), folderKey: 'T|1|1', named: false })
  })
  it.each(['all', 'set'] as const)('a broken index (%s) still keeps the version, and drops nothing by the total', async (how) => {
    for (let t = 0; t < 9; t++) fill(`T${t}`, 25, t * 100)
    fail.index = how
    expect(await add()).toEqual({ stored: true })
    expect(db.size).toBe(226)
    // Not every other book is read again at each add.
    expect(read.length).toBeLessThan(2)
  })
  it('a version that cannot be read does not stop the others being capped', async () => {
    for (let t = 0; t < 9; t++) fill(`T${t}`, 25, t * 100)
    db.set(versionKey('Bad', 'x'), undefined)
    expect(await add()).toEqual({ stored: true })
    expect([...db.keys()].filter((k) => !isVersionKeyOf(k, 'Bad'))).toHaveLength(200)
  })
  it('a version kept or deleted in another tab meanwhile is not dropped or counted by mistake', async () => {
    for (let t = 0; t < 8; t++) fill(`T${t}`, 25, t * 100)
    let first = true
    fail.hook = (op, on) => {
      if (!first || on !== index || op !== 'entries') return
      first = false
      db.delete(versionKey('T3', 'T3-0'))
      fill('Tab', 1, 5000)
    }
    await add()
    expect(ids()).toContain('Tab-0')
    expect(ids().filter((i) => i.startsWith('T0-'))).toHaveLength(24)
    expect(db.size).toBe(200)
  })
  it('versions deleted while the others were being indexed are not counted', async () => {
    for (let t = 0; t < 8; t++) fill(`T${t}`, 25, t * 100)
    let n = 0
    fail.hook = (op, on) => { if (on === index && op === 'set' && ++n === 150) db.delete(versionKey('T0', 'T0-24')) }
    await add()
    expect(db.size).toBe(200)
    expect(ids()).toContain('T0-0')
  })
  it('a drop that fails after the version was stored still says stored', async () => {
    fill('New', VERSION_LIMITS.unnamed, 0)
    fail.hook = (op, on) => { if (on === db && op === 'del') throw new Error('locked') }
    expect(await add()).toEqual({ stored: true })
  })
  it('deleting versions drops their index entries, and a broken index does not stop a delete', async () => {
    fill('T', 3, 0)
    await add('T')
    await deleteVersion({ folderName: 'T', id: 'T-0' })
    expect(index.has(versionKey('T', 'T-0'))).toBe(false)
    expect(index.size).toBe(3)
    fail.index = 'all'
    await deleteVersion({ folderName: 'T', id: 'T-1' })
    expect(ids()).not.toContain('T-1')
    fail.index = ''
    await deleteAllVersions('T', all)
    expect(db.size).toBe(0)
    expect(index.has(versionKey('T', 'T-2'))).toBe(false)
  })

  describe('when storage is full', () => {
    it("drops only this trip's oldest unnamed version when that is enough", async () => {
      fill('Old', 3, 0); fill('New', 3, 100); fill('Kept', 1, 0, 'named')
      fail.full = 7
      expect(await add()).toEqual({ stored: true })
      expect(ids().slice(0, -1)).toEqual(['Old-0', 'Old-1', 'Old-2', 'New-1', 'New-2', 'Kept-0'])
      expect([...index.keys()].sort()).toEqual([...db.keys()].sort())
    })
    it('then the oldest of any trip, until it fits', async () => {
      fill('Mid', 2, 50); fill('Old', 2, 0); fill('New', 2, 100); fill('Kept', 1, 0, 'named')
      fail.full = 5
      expect(await add()).toEqual({ stored: true })
      expect(ids().slice(0, -1)).toEqual(['Mid-0', 'Mid-1', 'New-1', 'Kept-0'])
    })
    it('a trip with no versions yet takes the oldest of any trip, also with a broken index', async () => {
      fill('Mid', 2, 50); fill('Old', 2, 0)
      fail.full = 4; fail.index = 'all'
      expect(await add()).toEqual({ stored: true })
      expect(ids().slice(0, -1)).toEqual(['Mid-0', 'Mid-1', 'Old-1'])
    })
    it('when nothing helps, what was dropped is put back', async () => {
      fill('Old', 10, 0); fill('New', 2, 100)
      const before = ids().sort()
      // The new version never fits, whatever is dropped; the old ones do.
      const set = db.set.bind(db)
      const put: string[] = []
      db.set = (k, v) => {
        const id = String(k).split('\u0000')[1]
        if (!before.includes(id)) throw new DOMException('full', 'QuotaExceededError')
        put.push(id)
        return set(k, v)
      }
      expect(await add()).toEqual({ stored: false })
      delete (db as Partial<Db>).set
      expect(ids().sort()).toEqual(before)
      expect(put).toContain('New-0')
      expect(put.length).toBeLessThanOrEqual(5)
    })
  })
})

describe('two trips in folders of the same name', () => {
  it('each keep their own limits', async () => {
    const photos = (p: string) => Array.from({ length: 6 }, (_, i) => ({ id: `${p}${i}`, relPath: `${p}${i}.jpg`, size: 100 + i, takenAt: null }))
    const add = (p: string, i: number) => addVersion({ folderKey: `Photos|${p.length}|6`, reason: 'auto', book: { ...bookOf(`${p}${i}`), photos: photos(p) } })
    for (let i = 0; i < 32; i++) { await add('a', i); await add('bb', i) }
    const vs = await listVersions('Photos', all)
    expect(vs.filter((v) => v.folderKey === 'Photos|1|6')).toHaveLength(30)
    expect(vs.filter((v) => v.folderKey === 'Photos|2|6')).toHaveLength(30)
  })
  it('the newest stored version is the one of this trip', async () => {
    const shot = (p: string) => ({ ...bookOf(p), photos: [{ id: p, relPath: `${p}.jpg`, size: 100, takenAt: null }] })
    const at = (h: number) => `2026-12-20T${h}:00:00.000Z`
    const rec = (id: string, folderKey: string, h: number) =>
      db.set(versionKey('Photos', id), { id, folderName: 'Photos', folderKey, savedAt: at(h), reason: 'auto', pages: 0, book: shot(id) })
    rec('mine', 'Photos|1|100', 10)
    rec('other', 'Photos|9|900', 11)
    expect((await newestStored('Photos|2|200', shot('mine')))?.at).toBe(Date.parse(at(10)))
    expect(await newestStored('Photos|3|300', shot('third'))).toBeNull()
  })
})
