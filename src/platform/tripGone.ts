// Trips kept in the browser that are there no more: deleted in this window, or in another one while they are open here.
// The other tells by a BroadcastChannel; where browsers have none, this one looks when it comes to the front and after
// each write. Whatever a write brought back of such a trip is taken away again by whoever wrote it.
import { createStore, get, type UseStore } from 'idb-keyval'
import { isDeviceKey } from './folder'

let trips: UseStore | null = null
export const tripStore = () => (trips ??= createStore('travel-book-trips', 'trips'))
const idOf = (key: string) => key.slice(key.lastIndexOf('|') + 1)

/** The trip was deleted, in another tab, while it was open or being copied into. */
export class TripGone extends Error {
  constructor() { super('This trip was deleted in another tab.'); this.name = 'TripGone' }
}

/** The keys of those known to be gone: a write that waited for room must not bring any of one back. */
export const deleted = new Set<string>()
const watching = new Map<string, Set<() => void>>()
function found(key: string) { deleted.add(key); for (const f of watching.get(key) ?? []) f() }

/** Looks whether a trip is gone. A folder never is, nor a trip that cannot be looked up just now. */
export async function isGone(key: string): Promise<boolean> {
  if (!isDeviceKey(key)) return false
  if (deleted.has(key)) return true
  try { if (await get(idOf(key), tripStore()) !== undefined) return false } catch { return false }
  found(key)
  return true
}

/** After a write to a trip's stores: when the trip is gone, `undo` takes out what was written, and this throws. */
export async function onlyIfThere(key: string, undo: () => Promise<unknown>): Promise<void> {
  if (!isDeviceKey(key) || !await isGone(key)) return
  await undo().catch(() => {})
  throw new TripGone()
}

const CHANNEL = 'travel-book-trips'
const channel = (): BroadcastChannel | null => { try { return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL) } catch { return null } }

/** Tells the other windows that a trip was deleted. */
export function tellDeleted(id: string): void {
  const c = channel()
  try { c?.postMessage(id) } catch { /* then they look for themselves */ }
  c?.close()
}

/** Calls `gone` when the open trip turns out to be deleted. Returns what ends the watch. */
export function watchTrip(key: string, gone: () => void): () => void {
  const mine = watching.get(key) ?? new Set(), look = () => { if (document.visibilityState !== 'hidden') void isGone(key) }
  watching.set(key, mine.add(gone))
  const c = channel(), hear = (e: MessageEvent) => { if (e.data === idOf(key)) found(key) }
  c?.addEventListener('message', hear)
  document.addEventListener('visibilitychange', look)
  window.addEventListener('focus', look)
  window.addEventListener('pageshow', look)
  if (deleted.has(key)) gone()
  return () => {
    mine.delete(gone)
    c?.removeEventListener('message', hear); c?.close()
    document.removeEventListener('visibilitychange', look)
    window.removeEventListener('focus', look)
    window.removeEventListener('pageshow', look)
  }
}
