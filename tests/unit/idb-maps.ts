// idb-keyval replaced by Maps, one per database, for tests of what is stored: vi.mock('idb-keyval', () => import('./idb-maps')).
type Db = Map<IDBValidKey, unknown>
export const dbs = new Map<string, Db>()
/** What a store does wrong: refuses Blobs as Safari has at times, or is full after so many bytes, or cannot be used at all. */
export const trouble: { noBlobs: boolean; bytes: number; blocked: boolean } = { noBlobs: false, bytes: Infinity, blocked: false }
/** Once it is full a real store takes nothing more, however small, until something is deleted. */
let stuck = false
const full = () => { stuck = true; return new DOMException('', 'QuotaExceededError') }
export function reset() { stuck = false; dbs.clear(); trouble.noBlobs = trouble.blocked = false; trouble.bytes = Infinity }
const sizeOf = (v: unknown): number => (v instanceof Blob ? v.size : v instanceof ArrayBuffer ? v.byteLength : v && typeof v === 'object' && 'bytes' in v ? sizeOf((v as { bytes: unknown }).bytes) : 0)
const used = () => [...dbs.values()].reduce((n, d) => n + [...d.values()].reduce<number>((m, v) => m + sizeOf(v), 0), 0)

export const createStore = (name: string) => name
const db = (name = 'keyval'): Db => {
  if (trouble.blocked) throw new DOMException('The operation is insecure.', 'SecurityError')
  let d = dbs.get(name)
  if (!d) dbs.set(name, (d = new Map()))
  return d
}
export const get = async (k: IDBValidKey, s?: string) => db(s).get(k)
export const set = async (k: IDBValidKey, v: unknown, s?: string) => {
  const d = db(s)
  if (trouble.noBlobs && v instanceof Blob) throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
  if (stuck || used() + sizeOf(v) > trouble.bytes) throw full()
  d.set(k, v)
}
export const update = async (k: IDBValidKey, f: (v: unknown) => unknown, s?: string) => { const d = db(s); if (stuck) throw full(); d.set(k, f(d.get(k))) }
export const del = async (k: IDBValidKey, s?: string) => { db(s).delete(k); stuck = false }
export const delMany = async (ks: IDBValidKey[], s?: string) => { for (const k of ks) db(s).delete(k); if (ks.length) stuck = false }
export const keys = async (s?: string) => [...db(s).keys()]
export const values = async (s?: string) => [...db(s).values()]
export const entries = async (s?: string) => [...db(s).entries()]
export const clear = async (s?: string) => { db(s).clear() }
