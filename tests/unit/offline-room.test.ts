// With the browser's storage full, a book goes before the app's own files kept for opening without internet.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook } from '../../src/core/model'
import { copyPhotos, spaceFor } from '../../src/platform/copyPhotos'
import { listLooks, saveLook } from '../../src/platform/looks'
import { autosave, getUserSticker, loadAutosave, putUserSticker } from '../../src/platform/store'
import { createTrip, listTrips } from '../../src/platform/trips'
import { addVersion } from '../../src/platform/versions'
import { lookOf } from '../../src/core/bookLook'
import { del, reset, trouble } from './idb-maps'

let names: string[]
const book = newBook('Goa', 'A')
beforeEach(() => {
  reset(); names = ['travel-book-offline|/travel-book/|A', 'travel-book-offline|/|A', 'another site']
  vi.stubGlobal('document', { baseURI: 'https://owner.github.io/travel-book/', querySelector: () => null })
  vi.stubGlobal('navigator', {})
  vi.stubEnv('BASE_URL', '/travel-book/')
  vi.stubGlobal('caches', { keys: async () => names, delete: async (n: string) => { names = names.filter((x) => x !== n); trouble.bytes = Infinity; await del('any'); return true } })
})
afterEach(() => vi.unstubAllEnvs())

it('are given up for a draft that does not fit, and only this app\'s', async () => {
  trouble.bytes = -1
  await autosave('k', book)
  expect((await loadAutosave('k'))?.book.title).toBe('Goa')
  expect(names).toEqual(['travel-book-offline|/|A', 'another site'])
})
it('stay when it fits', async () => {
  await autosave('k', book); expect(names).toHaveLength(3)
})
it('and without any, the reason is still that it is full', async () => {
  trouble.bytes = -1; vi.stubGlobal('caches', undefined)
  await expect(autosave('k', book)).rejects.toMatchObject({ name: 'QuotaExceededError' })
})

/** As Chrome does: the room of what was removed is given back a moment later. */
const late = () => vi.stubGlobal('caches', { keys: async () => names, delete: async (n: string) => {
  names = names.filter((x) => x !== n); setTimeout(() => { trouble.bytes = Infinity; void del('any') }, 600); return true } })
const jpg = (n: string) => new File([new Uint8Array(3).fill(n.length)], n, { type: 'image/jpeg' })

it('are given up for a new trip and its photos, whose room comes back a moment later', async () => {
  late(); trouble.bytes = -1
  const t = await createTrip('Goa'); expect((await listTrips()).map((x) => x.name)).toEqual(['Goa'])
  names = ['travel-book-offline|/travel-book/|B']; trouble.bytes = 4
  expect(await copyPhotos(t, [jpg('a.jpg'), jpg('bb.jpg')])).toMatchObject({ added: ['a.jpg', 'bb.jpg'], full: [] })
  expect(names).toEqual([])
})
it('for a version, a sticker and a look too', async () => {
  const write: [string, () => Promise<unknown>][] = [
    ['version', async () => expect(await addVersion({ folderKey: 'k', reason: 'before-build', book })).toMatchObject({ stored: true })],
    ['sticker', async () => { await putUserSticker('k', 's', new Blob(['x'])); expect(await getUserSticker('k', 's')).not.toBeNull() }],
    ['look', async () => { await saveLook('Mine', lookOf(book, [])); expect(await listLooks()).toHaveLength(1) }],
  ]
  for (const [what, run] of write) { names = ['travel-book-offline|/travel-book/|A']; late(); trouble.bytes = -1; await run(); expect(names, what).toEqual([]) }
})
it('room that was given back late, with nothing left to give up, is waited for as well', async () => {
  names = []; trouble.bytes = -1; setTimeout(() => { trouble.bytes = Infinity; void del('any') }, 600)
  expect((await createTrip('Goa')).name).toBe('Goa')
})
it('do not count as used room when photos are chosen, unless it would not be enough anyway', async () => {
  let usage = 12e6
  vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota: 14e6, usage }) } })
  vi.stubGlobal('caches', { keys: async () => names, delete: async (n: string) => { names = names.filter((x) => x !== n); setTimeout(() => { usage = 0 }, 600); return true } })
  expect(await spaceFor(1e9, 1)).toMatchObject({ fits: false }); expect(names).toHaveLength(3)
  expect(await spaceFor(5e6, 1)).toMatchObject({ fits: true }); expect(names).toHaveLength(2)
})
it('a store that is really full still says so', async () => {
  trouble.bytes = -1; vi.stubGlobal('caches', { keys: async () => [], delete: async () => true })
  await expect(createTrip('Goa')).rejects.toMatchObject({ name: 'QuotaExceededError' })
})
it('are taken out of their store before it is removed, as it may still be open somewhere', async () => {
  const inside = new Set(['a', 'b']), left: number[] = []
  names = ['travel-book-offline|/travel-book/|A']; trouble.bytes = -1
  vi.stubGlobal('caches', { keys: async () => names, open: async () => ({ keys: async () => [...inside], delete: async (k: string) => inside.delete(k) }),
    delete: async () => { left.push(inside.size); names = []; trouble.bytes = Infinity; await del('any'); return true } })
  await createTrip('Goa'); expect(left).toEqual([0])
})
