// The browser store wrapper, with idb-keyval replaced by Maps: it must read only the open folder name's records, plus
// each version that is not in the index yet, once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book } from '../../src/core/model'

type Db = Map<IDBValidKey, unknown>
const db: Db = new Map()
const index: Db = new Map()
const read: IDBValidKey[] = []
/**
 * What a store does wrong: `full` is how many versions fit; `index` breaks the index store, or never answers; `hook`
 * runs before each call.
 */
const fail: { full: number; index: '' | 'all' | 'set' | 'hang'; hook: ((op: string, on: Db) => void) | null } = { full: Infinity, index: '', hook: null }
const quota = () => new DOMException('full', 'QuotaExceededError')
interface Req { error: unknown; onerror?(): void }
interface Tx { error: unknown; oncomplete?(): void; onabort?(): void; onerror?(): void }
/** Set while a transaction that ran out of space has not finished aborting: Firefox then refuses the next one. */
let aborting = false
/** After running out of space, Firefox lets the next writing transaction only delete, whenever it comes. */
let deleteOnly = false
/**
 * A store as idb-keyval's createStore gives it: calling it runs one transaction. Out of space it does as Firefox: the
 * request fails first, while the transaction has no error yet, and the abort brings it.
 */
const storeOf = (map: Db) => Object.assign(async (_mode: string, run: (s: unknown) => unknown) => {
  if (aborting) throw new DOMException('aborting', 'InvalidStateError')
  const onlyDeletes = map === db && deleteOnly
  if (onlyDeletes) deleteOnly = false
  const transaction: Tx = { error: null }
  const writes: (() => void)[] = []
  const req: Req = { error: null }
  let size = map.size
  const done = run({
    transaction,
    delete: () => { throw new Error('a delete in the transaction that writes frees nothing') },
    put: (v: unknown, k: IDBValidKey) => { fail.hook?.('put', map); if (onlyDeletes) throw new DOMException('did not allow mutations', 'InvalidStateError'); if (!map.has(k)) size++; writes.push(() => { map.set(k, v) }); return req },
  })
  queueMicrotask(() => {
    if (size <= fail.full) { writes.forEach((w) => w()); return transaction.oncomplete?.() }
    aborting = true; deleteOnly = true
    req.onerror?.(); transaction.onerror?.()
    setTimeout(() => { aborting = false; transaction.error = quota(); transaction.onabort?.() })
  })
  return done
}, { map })
type Store = ReturnType<typeof storeOf>
const use = (op: string, { map: on }: Store): Db | Promise<never> => {
  fail.hook?.(op, on)
  if (aborting && on === db) throw new DOMException('aborting', 'InvalidStateError')
  if (op === 'del' && on === db) deleteOnly = false
  if (on === index && fail.index === 'hang') return new Promise(() => {})
  if (on === index && (fail.index === 'all' || (fail.index === 'set' && op === 'set'))) throw new Error('index broken')
  return on
}
vi.mock('idb-keyval', () => ({
  createStore: (name: string) => storeOf(name === 'travel-book-versions-index' ? index : db),
  keys: async (s: Store) => [...(await use('keys', s)).keys()],
  get: async (k: IDBValidKey, s: Store) => { if (s.map === db) read.push(k); return (await use('get', s)).get(k) },
  getMany: async () => { throw new Error('reads many books at once') },
  set: async (k: IDBValidKey, v: unknown, s: Store) => {
    if (s.map === db) throw new Error('loses the reason of a failed write in Firefox')
    ;(await use('set', s)).set(k, v)
  },
  del: async (k: IDBValidKey, s: Store) => { (await use('del', s)).delete(k) },
  delMany: async (ks: IDBValidKey[], s: Store) => { const on = await use('del', s); for (const k of ks) on.delete(k) },
  entries: async (s: Store) => { if (s.map === db) throw new Error('reads every trip'); return [...(await use('entries', s)).entries()] },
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

beforeEach(() => { db.clear(); index.clear(); read.length = 0; Object.assign(fail, { full: Infinity, index: '', hook: null }); aborting = false; deleteOnly = false })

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
    await tidied()
    expect(index.has(versionKey('T', 'T-0'))).toBe(false)
    expect(index.size).toBe(3)
    fail.index = 'all'
    await deleteVersion({ folderName: 'T', id: 'T-1' })
    expect(ids()).not.toContain('T-1')
    fail.index = ''
    await deleteAllVersions('T', all)
    await tidied()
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
    const puts = order.flatMap((o, i) => (o === 'v-put' ? [i] : []))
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

  describe('when the index never answers', () => {
    beforeEach(() => { vi.useFakeTimers(); fail.index = 'hang' })
    // The last add's wait has to end before the next test, which shares the queue.
    afterEach(async () => { await vi.advanceTimersByTimeAsync(30_000); vi.useRealTimers() })
    const add = (title: string) => addOnly({ folderKey: 'New|1|1', reason: 'auto', book: bookOf(title) })

    it('an add answers at once, and the next one after 10 seconds at most', async () => {
      expect(await add('1')).toEqual({ stored: true })
      let second: unknown
      void add('2').then((r) => { second = r })
      await vi.advanceTimersByTimeAsync(9_900)
      expect(second).toBeUndefined()
      await vi.advanceTimersByTimeAsync(200)
      expect(second).toEqual({ stored: true })
      expect(db.size).toBe(2)
    })
    it("the trip's own limit is still kept", async () => {
      fill('New', VERSION_LIMITS.unnamed, 0)
      await add('1')
      await vi.advanceTimersByTimeAsync(0)
      expect(db.size).toBe(VERSION_LIMITS.unnamed)
    })
    it('deletes answer at once', async () => {
      fill('T', 3, 0)
      await deleteVersion({ folderName: 'T', id: 'T-0' })
      await deleteAllVersions('T', all)
      expect(db.size).toBe(0)
    })
    it('a full store answers too', async () => {
      fill('New', 7, 0)
      fail.full = 1
      let r: unknown
      void add('1').then((x) => { r = x })
      await vi.advanceTimersByTimeAsync(100)
      expect(r).toEqual({ stored: false, full: true })
    })
    it('no timer is left behind once the tidying is done', async () => {
      fail.index = ''
      await add('1')
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('when storage is full', () => {
    const range = (name: string, from: number, to: number) => Array.from({ length: to - from }, (_, i) => `${name}-${from + i}`)

    it("drops this trip's oldest unnamed versions, only as many as needed", async () => {
      fill('Old', 10, 0); fill('New', 9, 100); fill('Kept', 1, 0, 'named')
      fail.full = db.size - 1 // two must go
      expect(await add()).toEqual({ stored: true })
      expect(ids().slice(0, -1)).toEqual([...range('Old', 0, 10), ...range('New', 2, 9), 'Kept-0'])
      expect([...index.keys()].sort()).toEqual([...db.keys()].sort())
    })
    it('several adds in a row are kept', async () => {
      fill('Old', 8, 0); fill('New', 8, 100)
      fail.full = db.size
      for (let i = 0; i < 4; i++) expect(await add('New', `n${i}`)).toEqual({ stored: true })
      expect(ids().slice(0, 12)).toEqual([...range('Old', 0, 8), ...range('New', 4, 8)])
    })
    it('at most 5 go for one add, and the answer says full', async () => {
      fill('Old', 10, 0); fill('New', 20, 100)
      fail.full = 3 // nothing helps
      expect(await add()).toEqual({ stored: false, full: true })
      expect(ids()).toEqual([...range('Old', 0, 10), ...range('New', 5, 20)])
    })
    it('this trip keeps its newest 5 and its named ones, other trips all of theirs', async () => {
      fill('Old', 10, 0); fill('New', 8, 100)
      put('New', 'mine-named'); (db.get(versionKey('New', 'mine-named')) as { reason: string }).reason = 'named'
      fail.full = 3
      expect(await add()).toEqual({ stored: false, full: true })
      expect(ids()).toEqual([...range('Old', 0, 10), ...range('New', 3, 8), 'mine-named'])
    })
    it.each([0, 1, 5])('a trip with %i versions loses none, and no other trip does', async (n) => {
      fill('Old', 10, 0); fill('New', n, 100)
      const before = ids()
      fail.full = db.size
      expect(await add()).toEqual({ stored: false, full: true })
      expect(ids()).toEqual(before)
    })
    it('says full each time, and keeps the next one once there is room', async () => {
      fill('Old', 8, 0); fill('New', 2, 100)
      fail.full = db.size
      for (let i = 0; i < 3; i++) expect(await add()).toEqual({ stored: false, full: true })
      fail.full++
      expect(await add()).toEqual({ stored: true })
    })
    it('makes room again right after an add that never fitted', async () => {
      fill('New', 20, 100)
      fail.full = 3
      expect(await add()).toEqual({ stored: false, full: true })
      fail.full = db.size
      expect(await add()).toEqual({ stored: true })
      expect(ids()).toContain('New-6')
      expect(ids()).not.toContain('New-5')
    })
    it.each([['broken', () => new Error('broken')], ['no copy', () => new DOMException('no copy', 'DataCloneError')]])(
      'nothing is deleted for a failure that is not about space (%s)', async (_what, error) => {
        fill('New', 9, 100)
        const before = ids()
        fail.hook = (op, on) => { if (on === db && op === 'put') throw error() }
        expect(await add()).toEqual({ stored: false })
        expect(ids()).toEqual(before)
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
