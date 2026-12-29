// Writing to IndexedDB where it matters why a write failed. Not idb-keyval's `set`: when the storage is full, Firefox
// gives the reason only once the transaction has aborted, after `set` has already failed without one.
import type { UseStore } from 'idb-keyval'

export const isFull = (e: unknown): boolean => e instanceof DOMException && e.name === 'QuotaExceededError'

const once = <T>(store: UseStore, run: (s: IDBObjectStore) => () => T): Promise<T> =>
  store('readwrite', (s) => new Promise<T>((resolve, reject) => {
    const t = s.transaction
    t.onabort = () => reject(t.error ?? new DOMException('The browser gave up on it.', 'AbortError'))
    const result = run(s) // a throw here (something that cannot be copied) rejects too
    t.oncomplete = () => resolve(result())
  }))
/** After a write that did not fit, Firefox refuses the next one whatever it is, unless a delete came between: ask twice. */
async function twice<T>(f: () => Promise<T>): Promise<T> {
  try { return await f() } catch (e) {
    if (e instanceof DOMException && e.name === 'InvalidStateError') return f()
    throw e
  }
}

export const putSafely = (store: UseStore, key: string, value: unknown): Promise<void> => twice(() => once(store, (s) => { s.put(value, key); return () => undefined }))

/** Puts `value` under `key` only where there is nothing yet, in one transaction. */
export const putIfNone = (store: UseStore, key: string, value: unknown): Promise<void> =>
  twice(() => once(store, (s) => {
    const r = s.count(key)
    r.onsuccess = () => { if (!r.result) s.put(value, key) }
    return () => undefined
  }))

/** Changes what is under `key` as it is at that moment, in one transaction; false, and nothing written, when there is nothing. */
export const changeSafely = <V>(store: UseStore, key: string, change: (v: V) => V): Promise<boolean> =>
  twice(() => once(store, (s) => {
    let found = false
    const r = s.get(key) as IDBRequest<V | undefined>
    r.onsuccess = () => { if (r.result !== undefined) { found = true; s.put(change(r.result), key) } }
    return () => found
  }))
