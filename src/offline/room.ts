import { isFull } from '../platform/idbWrite'
import { storePrefix } from './release'
import { removeStore } from './removeStore'

/** Where the app is served. */
export const appScope = (): string => new URL(import.meta.env.BASE_URL, document.baseURI).href

/** After finding no room for the app's files, it is not tried again for so long. */
const REST_MS = 24 * 60 * 60 * 1000
const key = () => `${storePrefix(appScope())}full`
export function noteFull(now: number): void { try { localStorage.setItem(key(), String(now)) } catch { /* then it is tried again */ } }
export function wasFull(now: number): boolean {
  try { const at = localStorage.getItem(key()); return at !== null && now - Number(at) < REST_MS } catch { return false }
}

const heard = new Set<() => void>()
/** Told when the kept files are given up. */
export const onGivenUp = (f: () => void): void => { heard.add(f) }

/** Removes the app's own files kept for opening without internet, to make room; whether there were any. They are loaded again another day. */
export async function giveUpKeptApp(): Promise<boolean> {
  if (typeof caches === 'undefined' || typeof document === 'undefined') return false
  const prefix = storePrefix(appScope())
  noteFull(Date.now())
  for (const f of heard) f()
  let any = false
  for (const name of await caches.keys()) if (name.startsWith(prefix)) any = await removeStore(caches, name) || any
  return any
}

/** Browsers give the room of removed files back a moment later. */
const WAITS_MS = [0, 250, 750, 1500]
const pause = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms) })

/** Writes something of the person's. Where it does not fit, the app's own files go, and it is tried again for a moment. */
export async function withRoom<T>(write: () => Promise<T>): Promise<T> {
  let error: unknown
  try { return await write() } catch (e) { error = e }
  if (!isFull(error) || typeof caches === 'undefined') throw error
  for (const ms of WAITS_MS) {
    await giveUpKeptApp().catch(() => {}) // each time, as the worker may just be adding to them
    await pause(ms)
    try { return await write() } catch (e) { if (!isFull(e)) throw e; error = e }
  }
  throw error
}

/** More than all that is ever kept of the app: what lacks more room than this does not fit without it either. */
const KEPT_MOST = 60_000_000
/** Makes `lacking()` bytes free by giving up the app's own files, if they can be enough; it is asked again as room comes back. */
export async function freeRoom(lacking: () => Promise<number>): Promise<void> {
  const first = await lacking()
  if (first <= 0 || first > KEPT_MOST || !await giveUpKeptApp().catch(() => false)) return
  for (const ms of WAITS_MS) { await pause(ms); if (await lacking() <= 0) return }
}
