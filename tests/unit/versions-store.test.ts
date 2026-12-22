// The browser store wrapper, with idb-keyval replaced by Maps: it must read only the open folder name's records, plus
// each version that is not in the index yet, once.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book } from '../../src/core/model'

type Db = Map<IDBValidKey, unknown>
const db: Db = new Map()
const index: Db = new Map()
const read: IDBValidKey[] = []
/**
 * What a store does wrong: `full` is how many versions fit; `puts` makes a transaction's deletes free nothing for its
 * own puts, as Chromium does; `index` breaks the index store; `hook` runs before each call.
 */
const fail: { full: number; puts: boolean; index: '' | 'all' | 'set'; hook: ((op: string, on: Db) => void) | null } = { full: Infinity, puts: false, index: '', hook: null }
const quota = () => new DOMException('full', 'QuotaExceededError')
interface Tx { error: unknown; oncomplete?(): void; onabort?(): void; abort(): void }
/** A store as idb-keyval's createStore gives it: calling it runs one transaction, all or nothing. */
const storeOf = (map: Db) => Object.assign(async (_mode: string, run: (s: unknown) => unknown) => {
  const next = new Map(map)
  let most = map.size, aborted = false
  const transaction: Tx = { error: null, abort: () => { aborted = true } }
  const done = run({
    transaction,
    delete: (k: IDBValidKey) => { fail.hook?.('tx-del', map); next.delete(k) },
    put: (v: unknown, k: IDBValidKey) => { fail.hook?.('tx-put', map); next.set(k, v); most++ },
  })
  queueMicrotask(() => {
    if (!aborted && (fail.puts ? most : next.size) > fail.full) { aborted = true; transaction.error = quota() }
    if (aborted) return transaction.onabort?.()
    map.clear()
    for (const [k, v] of next) map.set(k, v)
    transaction.oncomplete?.()
  })
  return done
}, { map })
type Store = ReturnType<typeof storeOf>
const use = (op: string, { map: on }: Store): Db => {
  fail.hook?.(op, on)
  if (on === index && (fail.index === 'all' || (fail.index === 'set' && op === 'set'))) throw new Error('index broken')
  return on
}
vi.mock('idb-keyval', () => ({
  createStore: (name: string) => storeOf(name === 'travel-book-versions-index' ? index : db),
  keys: async (s: Store) => [...use('keys', s).keys()],
  get: async (k: IDBValidKey, s: Store) => { if (s.map === db) read.push(k); return use('get', s).get(k) },
  getMany: async () => { throw new Error('reads many books at once') },
  set: async (k: IDBValidKey, v: unknown, s: Store) => {
    const on = use('set', s)
    if (on === db && !on.has(k) && on.size >= fail.full) throw quota()
    on.set(k, v)
  },
  del: async (k: IDBValidKey, s: Store) => { use('del', s).delete(k) },
  delMany: async (ks: IDBValidKey[], s: Store) => { const on = use('del', s); for (const k of ks) on.delete(k) },
  entries: async (s: Store) => { if (s.map === db) throw new Error('reads every trip'); return [...use('entries', s).entries()] },
  values: async () => { throw new Error('reads every trip') },
}))
const { VERSION_LIMITS, addVersion: addOnly, deleteAllVersions, deleteVersion, isVersionKeyOf, listVersions, versionKey } = await import('../../src/platform/versions')
const { newestStored } = await import('../../src/ui/useBook')

/** The tidying goes on after an add has answered. */
const tidied = () => new Promise((r) => setTimeout(r))
const addVersion: typeof addOnly = async (v) => { const r = await addOnly(v); await tidied(); return r }

const bookOf = (title: string): Book => ({ ...newBook(title, 'A'), pages: [] })
const put = (folderName: string, id: string, title = id) =>
  db.set(versionKey(folderName, id), { id, folderName, folderKey: `${folderName}|1|1`, savedAt: '2026-12-20T10:00:00.000Z', reason: 'auto', pages: 0, book: bookOf(title) })
const all = () => true

beforeEach(() => { db.clear(); index.clear(); read.length = 0; Object.assign(fail, { full: Infinity, puts: false, index: '', hook: null }) })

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

  it('answers once the version is stored; the tidying follows, and the next add waits for it', async () => {
    fill('T', 3, 0)
    const order: string[] = []
    fail.hook = (op, on) => { order.push(`${on === db ? 'v' : 'i'}-${op}`) }
    const first = addOnly({ folderKey: 'New|1|1', reason: 'auto', book: bookOf('1') }).then((r) => { order.push('answered'); return r })
    const second = addOnly({ folderKey: 'New|1|1', reason: 'auto', book: bookOf('2') })
    expect(await first).toEqual({ stored: true })
    expect(await second).toEqual({ stored: true })
    await tidied()
    const puts = order.flatMap((o, i) => (o === 'v-set' ? [i] : []))
    expect(puts).toHaveLength(2)
    expect(order.indexOf('answered')).toBeLessThan(order.indexOf('i-entries'))
    expect(order.lastIndexOf('i-set', puts[1])).toBeGreaterThan(order.indexOf('i-entries')) // T was indexed before the second
    expect(index.size).toBe(5)
  })
  it('a failed add does not hold up the next one', async () => {
    fail.hook = () => { throw new Error('broken') }
    expect(await add()).toEqual({ stored: false })
    fail.hook = null
    expect(await add()).toEqual({ stored: true })
  })

  describe('when storage is full', () => {
    it("drops only this trip's oldest unnamed version when that is enough", async () => {
      fill('Old', 9, 0); fill('New', 3, 100); fill('Kept', 1, 0, 'named')
      fail.full = 13
      expect(await add()).toEqual({ stored: true })
      expect(db.size).toBe(13)
      expect(ids()).not.toContain('New-0')
      expect(ids()).toEqual(expect.arrayContaining(['Old-0', 'New-1', 'New-2', 'Kept-0']))
      expect([...index.keys()].sort()).toEqual([...db.keys()].sort())
    })
    it('then the oldest of any trip, until it fits', async () => {
      fill('Mid', 7, 50); fill('Old', 6, 0); fill('New', 2, 100); fill('Kept', 1, 0, 'named')
      fail.full = 14
      expect(await add()).toEqual({ stored: true })
      expect(db.size).toBe(14)
      for (const gone of ['New-0', 'Old-0', 'Mid-0']) expect(ids()).not.toContain(gone)
      expect(ids()).toEqual(expect.arrayContaining(['New-1', 'Old-1', 'Mid-1', 'Kept-0']))
    })
    it("never drops another trip's named versions or its newest 5 unnamed, not even as a last resort", async () => {
      fill('Old', 5, 0); fill('Kept', 3, 0, 'named')
      const before = ids()
      fail.full = 8
      expect(await add()).toEqual({ stored: false, full: true })
      expect(ids()).toEqual(before)
    })
    it('a trip with no versions yet takes the oldest of any trip, also with a broken index', async () => {
      fill('Mid', 6, 50); fill('Old', 6, 0)
      fail.full = 12; fail.index = 'all'
      expect(await add()).toEqual({ stored: true })
      expect(ids()).not.toContain('Old-0')
      expect(ids()).toContain('Mid-0')
    })
    describe('and deleting frees nothing for the same transaction (Chromium)', () => {
      const full = () => { fail.full = db.size; fail.puts = true }
      it("this trip's oldest goes first, only as many as needed", async () => {
        fill('Old', 10, 0); fill('New', 9, 100); fill('Kept', 1, 0, 'named')
        full()
        fail.full -= 1 // two must go
        expect(await add()).toEqual({ stored: true })
        expect(ids().slice(0, -1)).toEqual([...Array.from({ length: 10 }, (_, i) => `Old-${i}`), ...[2, 3, 4, 5, 6, 7, 8].map((i) => `New-${i}`), 'Kept-0'])
        expect([...index.keys()].sort()).toEqual([...db.keys()].sort())
      })
      it('this trip keeps its newest 5 and its named ones, other trips all of theirs, and the answer says full', async () => {
        fill('Old', 10, 0); fill('New', 8, 100)
        put('New', 'mine-named'); (db.get(versionKey('New', 'mine-named')) as { reason: string }).reason = 'named'
        full()
        fail.full = 3 // nothing helps
        expect(await add()).toEqual({ stored: false, full: true })
        expect(ids()).toEqual([...Array.from({ length: 10 }, (_, i) => `Old-${i}`), ...[3, 4, 5, 6, 7].map((i) => `New-${i}`), 'mine-named'])
      })
      it('a trip with 5 or fewer loses none', async () => {
        fill('Old', 10, 0); fill('New', 5, 100)
        const before = ids()
        full()
        expect(await add()).toEqual({ stored: false, full: true })
        expect(ids()).toEqual(before)
      })
    })
    it('nothing is deleted for a failure that is not about space', async () => {
      fill('New', 9, 100)
      const before = ids()
      fail.hook = (op, on) => { if (on === db && op === 'set') throw new Error('broken') }
      expect(await add()).toEqual({ stored: false })
      expect(ids()).toEqual(before)
    })
    it('a write that throws halfway leaves every old version', async () => {
      fill('New', 2, 100)
      fail.full = 2
      fail.hook = (op) => { if (op === 'tx-put') throw new DOMException('no copy', 'DataCloneError') }
      expect(await add()).toEqual({ stored: false })
      expect(ids()).toEqual(['New-0', 'New-1'])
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
