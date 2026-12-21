// The browser store wrapper, with idb-keyval replaced by a Map: it must read only the open folder name's records.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book } from '../../src/core/model'

const db = new Map<IDBValidKey, unknown>()
const read: IDBValidKey[] = []
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  keys: async () => [...db.keys()],
  getMany: async (ks: IDBValidKey[]) => { read.push(...ks); return ks.map((k) => db.get(k)) },
  set: async (k: IDBValidKey, v: unknown) => { db.set(k, v) },
  del: async (k: IDBValidKey) => { db.delete(k) },
  delMany: async (ks: IDBValidKey[]) => { for (const k of ks) db.delete(k) },
  entries: async () => { throw new Error('reads every trip') },
  values: async () => { throw new Error('reads every trip') },
}))
const { addVersion, deleteAllVersions, deleteVersion, isVersionKeyOf, listVersions, versionKey } = await import('../../src/platform/versions')

const bookOf = (title: string): Book => ({ ...newBook(title, 'A'), pages: [] })
const put = (folderName: string, id: string, title = id) =>
  db.set(versionKey(folderName, id), { id, folderName, folderKey: `${folderName}|1|1`, savedAt: '2026-12-20T10:00:00.000Z', reason: 'auto', pages: 0, book: bookOf(title) })
const all = () => true

beforeEach(() => { db.clear(); read.length = 0 })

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
  it('addVersion stores under the folder key and reads no other trip', async () => {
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
