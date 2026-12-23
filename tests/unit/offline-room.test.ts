// With the browser's storage full, a book goes before the app's own files kept for opening without internet.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook } from '../../src/core/model'
import { autosave, loadAutosave } from '../../src/platform/store'
import { del, reset, trouble } from './idb-maps'

let names: string[]
const book = newBook('Goa', 'A')
beforeEach(() => {
  reset(); names = ['travel-book-offline|/travel-book/|A', 'travel-book-offline|/|A', 'another site']
  vi.stubGlobal('document', { baseURI: 'https://owner.github.io/travel-book/', querySelector: () => null })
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
