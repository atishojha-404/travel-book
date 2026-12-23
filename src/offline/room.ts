import { storePrefix } from './release'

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

/** Removes the app's own files kept for opening without internet, to make room. They are loaded again another day. */
export async function giveUpKeptApp(): Promise<void> {
  if (typeof caches === 'undefined' || typeof document === 'undefined') return
  const prefix = storePrefix(appScope())
  noteFull(Date.now())
  for (const f of heard) f()
  for (const name of await caches.keys()) if (name.startsWith(prefix)) await caches.delete(name)
}
