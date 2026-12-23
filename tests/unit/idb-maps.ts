// idb-keyval replaced by Maps, one per database, for tests of what is stored: vi.mock('idb-keyval', () => import('./idb-maps')).
/** Taken before a test makes time stand still. */
const later = globalThis.setTimeout
type Db = Map<IDBValidKey, unknown>
export const dbs = new Map<string, Db>()
/**
 * What a store does wrong: refuses Blobs as Safari has at times, is full after so many bytes, cannot be used at all, or
 * cannot be read, or not deleted from (the names of those databases, failing once per mention).
 */
export const trouble: { noBlobs: boolean; bytes: number; blocked: boolean; unread: string[]; undeletable: string[] } = { noBlobs: false, bytes: Infinity, blocked: false, unread: [], undeletable: [] }
/** Once it is full a real store takes nothing more, however small, until something is deleted. */
let stuck = false
const full = () => { stuck = true; return new DOMException('', 'QuotaExceededError') }
export function reset() { stuck = false; dbs.clear(); trouble.noBlobs = trouble.blocked = false; trouble.bytes = Infinity; trouble.unread = []; trouble.undeletable = [] }
const sizeOf = (v: unknown): number => (v instanceof Blob ? v.size : v instanceof ArrayBuffer ? v.byteLength : v && typeof v === 'object' && 'bytes' in v ? sizeOf((v as { bytes: unknown }).bytes) : 0)
const used = () => [...dbs.values()].reduce((n, d) => n + [...d.values()].reduce<number>((m, v) => m + sizeOf(v), 0), 0)
const refusal = (v: unknown): DOMException | null =>
  trouble.noBlobs && v instanceof Blob ? new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
    : stuck || used() + sizeOf(v) > trouble.bytes ? full() : null

interface Tx { error: DOMException | null; oncomplete?(): void; onabort?(): void }
interface Req { result?: unknown; error: DOMException | null; onsuccess?(): void; onerror?(): void }
type Store = ((mode: string, run: (s: unknown) => unknown) => Promise<unknown>) & { db: string }
type S = Store | string
const nameOf = (s?: S) => (typeof s === 'string' ? s : s?.db ?? 'keyval')
const db = (s?: S): Db => {
  if (trouble.blocked) throw new DOMException('The operation is insecure.', 'SecurityError')
  const name = nameOf(s)
  let d = dbs.get(name)
  if (!d) dbs.set(name, (d = new Map()))
  return d
}
const once = (names: string[], s?: S) => {
  const i = names.indexOf(nameOf(s))
  if (i >= 0) { names.splice(i, 1); throw new DOMException('Connection to Indexed Database server lost', 'UnknownError') }
}

const readable = (s?: S) => once(trouble.unread, s)

/** Calling a store runs one transaction. One that fails does as Firefox: its request first, without a reason; the reason comes when it has aborted. */
export const createStore = (name: string): Store => Object.assign(async (_mode: string, run: (s: unknown) => unknown) => {
  const d = db(name), t: Tx = { error: null }
  let left = 0, failed: DOMException | null = null
  const step = (r: Req, f: () => void) => {
    left++
    later(() => {
      f()
      if (failed) { r.onerror?.(); if (!t.error) later(() => { t.error = failed; t.onabort?.() }) } else r.onsuccess?.()
      if (--left === 0 && !failed) later(() => { if (left === 0) t.oncomplete?.() })
    })
    return r
  }
  return run({
    transaction: t,
    get: (k: IDBValidKey) => { const r: Req = { error: null }; return step(r, () => { r.result = d.get(k) }) },
    put: (v: unknown, k: IDBValidKey) => step({ error: null }, () => { failed ??= refusal(v); if (!failed) d.set(k, v) }),
  })
}, { db: name })

export const get = async (k: IDBValidKey, s?: S) => { readable(s); return db(s).get(k) }
export const getMany = async (ks: IDBValidKey[], s?: S) => ks.map((k) => db(s).get(k))
export const set = async (k: IDBValidKey, v: unknown, s?: S) => {
  const d = db(s), no = refusal(v)
  if (no) throw no
  d.set(k, v)
}
export const update = async (k: IDBValidKey, f: (v: unknown) => unknown, s?: S) => { const d = db(s); if (stuck) throw full(); d.set(k, f(d.get(k))) }
export const del = async (k: IDBValidKey, s?: S) => { once(trouble.undeletable, s); db(s).delete(k); stuck = false }
export const delMany = async (ks: IDBValidKey[], s?: S) => { once(trouble.undeletable, s); for (const k of ks) db(s).delete(k); if (ks.length) stuck = false }
export const keys = async (s?: S) => [...db(s).keys()]
export const values = async (s?: S) => { readable(s); return [...db(s).values()] }
export const entries = async (s?: S) => { readable(s); return [...db(s).entries()] }
export const clear = async (s?: S) => { db(s).clear() }
