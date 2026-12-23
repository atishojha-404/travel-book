// With the browser's storage full, a book goes before the app's own files kept for opening without internet.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook } from '../../src/core/model'
import { copyPhotos, spaceFor } from '../../src/platform/copyPhotos'
import { deleteLook, listLooks, renameLook, saveLook } from '../../src/platform/looks'
import { autosave, clearAutosave, getUserSticker, loadAutosave, putUserSticker } from '../../src/platform/store'
import { createTrip, deleteTrip, deviceKey, listTrips } from '../../src/platform/trips'
import { addVersion, listVersions } from '../../src/platform/versions'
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
/** What the app's address answers when asked for its worker. */
const answers = (body: string | null, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => { if (body === null) throw new TypeError('Failed to fetch'); return { ok, text: async () => body } }))
const WORKER = 'const p=`travel-book-offline|${a}|`'
beforeEach(() => answers(WORKER))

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
it('are left alone as photos are chosen, and counted as room that can be had, but not without internet', async () => {
  let onLine = true
  const file = (n: number) => ({ blob: async () => ({ size: n }) })
  vi.stubGlobal('navigator', { get onLine() { return onLine }, storage: { estimate: async () => ({ quota: 14e6, usage: 12e6 }) } })
  vi.stubGlobal('caches', { keys: async () => names, delete: vi.fn(), open: async (n: string) => ({ keys: async () => ['a', 'b'], match: async () => file(n.endsWith('/travel-book/|A') ? 5e6 : 1e9) }) })
  expect(await spaceFor(5e6, 1)).toMatchObject({ fits: true, free: 12e6 })
  expect(await spaceFor(1e9, 1)).toMatchObject({ fits: false, free: 12e6 })
  onLine = false
  expect(await spaceFor(5e6, 1)).toMatchObject({ fits: false, free: 2e6 })
  expect(caches.delete).not.toHaveBeenCalled()
})
it('without internet are given up for the draft only: nobody could load them again', async () => {
  vi.stubGlobal('navigator', { onLine: false }); trouble.bytes = 4
  const kept = [...names], t = await createTrip('Goa')
  expect(await copyPhotos(t, [jpg('a.jpg'), jpg('bb.jpg')], { room: { perPhoto: 0, book: 0 } })).toMatchObject({ full: ['a.jpg', 'bb.jpg'] })
  trouble.bytes = -1
  await expect(createTrip('Hills')).rejects.toMatchObject({ name: 'QuotaExceededError' })
  expect(await addVersion({ folderKey: 'k', reason: 'before-build', book })).toMatchObject({ stored: false, full: true })
  await expect(putUserSticker('k', 's', new Blob(['x']))).rejects.toBeTruthy(); await expect(saveLook('Mine', lookOf(book, []))).rejects.toBeTruthy()
  expect(names).toEqual(kept)
  await autosave('k', book); expect(names).toHaveLength(2)
})
it('nor are they with a connection that has no internet behind it: a login page, an error or nothing', async () => {
  const kept = [...names]
  for (const [what, body, ok] of [['login page', '<h1>Welcome to the hotel</h1>', true], ['error', WORKER, false], ['nothing', null, true]] as const) {
    answers(body, ok); trouble.bytes = -1
    await expect(createTrip('Hills'), what).rejects.toMatchObject({ name: 'QuotaExceededError' }); expect(names, what).toEqual(kept)
  }
  vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota: 14e6, usage: 12e6 }) } })
  expect(await spaceFor(5e6, 1)).toMatchObject({ fits: false, free: 2e6 })
  await autosave('k', book); expect(names).toHaveLength(2) // the draft all the same
})
it('and an answer that never comes is not waited for long', async () => {
  vi.stubGlobal('fetch', (_: string, o: RequestInit) => new Promise((_ok, no) => o.signal!.addEventListener('abort', () => no(new DOMException('', 'AbortError')))))
  trouble.bytes = -1; const t0 = Date.now(), kept = [...names]
  await expect(createTrip('Hills')).rejects.toMatchObject({ name: 'QuotaExceededError' })
  expect(Date.now() - t0).toBeLessThan(6000); expect(names).toEqual(kept)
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

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
const titled = (title: string) => ({ ...book, title })
describe('a write that waits for room', () => {
  it('never puts an older draft over a newer one', async () => {
    late(); trouble.bytes = -1
    const old = autosave('k', titled('old')); await wait(700)
    await autosave('k', titled('new')); await old
    await wait(2200); expect((await loadAutosave('k'))!.book.title).toBe('new')
  })
  it('says of a draft that was overtaken what became of the newer one', async () => {
    trouble.bytes = -1; vi.stubGlobal('caches', { keys: async () => [], delete: async () => true })
    const said: string[] = [], tell = (n: string, p: Promise<void>) => p.then(() => said.push(`${n} kept`), () => said.push(`${n} not kept`))
    const a = tell('old', autosave('k', titled('old'))); await wait(300)
    const b = tell('new', autosave('k', titled('new'))); await Promise.all([a, b]); expect(said.sort()).toEqual(['new not kept', 'old not kept'])
  })
  it('leaves nothing of a trip that was deleted meanwhile', async () => {
    const t = await createTrip('Goa'), k = deviceKey(t); late(); trouble.bytes = -1
    const all = Promise.allSettled([autosave(k, book), addVersion({ folderKey: k, reason: 'before-build', book }), putUserSticker(k, 's', new Blob(['x']))])
    await wait(100); await deleteTrip(t.id); const [draft, version] = await all
    expect(draft.status).toBe('rejected'); expect(version).toMatchObject({ value: { stored: false } })
    expect(await loadAutosave(k)).toBeNull(); expect(await getUserSticker(k, 's')).toBeNull(); expect(await listVersions('Goa', () => true)).toEqual([])
  })
  it('does not bring back a draft that was cleared to start fresh', async () => {
    late(); trouble.bytes = -1
    const old = autosave('k', book).catch(() => 'given up'); await wait(100); await clearAutosave('k')
    expect(await old).toBe('given up'); expect(await loadAutosave('k')).toBeNull()
  })
  it('does not bring back a look that was deleted, nor an older name', async () => {
    const [a, b] = [await saveLook('A', lookOf(book, [])), await saveLook('B', lookOf(book, []))]; late(); trouble.bytes = -1
    const first = Promise.all([renameLook(a.id, 'A2'), renameLook(b.id, 'B2')]); await wait(700)
    await deleteLook(a.id); await renameLook(b.id, 'B3'); await first
    expect((await listLooks()).map((l) => l.name)).toEqual(['B3'])
  })
})
