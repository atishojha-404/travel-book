import { isFull } from '../platform/idbWrite'
import { STORES, storePrefix } from './release'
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
/** Told when another window did so, by the note it leaves. */
export const onGivenUpElsewhere = (f: () => void): void => window.addEventListener('storage', (e) => { if (e.key === key()) f() })

/** Whether this page gets its files from the browser and all of its version are there, by the worker's own record (worker.ts). */
export async function allKept(): Promise<boolean> {
  if (typeof document === 'undefined' || typeof caches === 'undefined' || !navigator.serviceWorker?.controller) return false
  const version = document.querySelector<HTMLMetaElement>('meta[name="travel-book-version"]')?.content
  const name = storePrefix(appScope()) + version
  return !!version && await caches.has(name) && !!(await (await caches.open(name)).match(`${appScope()}?complete`))
}

const keptNames = async () => (await caches.keys()).filter((n) => n.startsWith(storePrefix(appScope())))
/** A hotel's network can be slow to say anything. */
const REACH_MS = 4000
/**
 * Whether the app could be loaded anew right now. The browser's own word is not enough: it says so of any network, with
 * or without internet behind it, and a login page may answer for every address. So its worker is asked for, and known by
 * the name it gives its stores. Those who ask while one is asking share its answer.
 */
export function appInReach(): Promise<boolean> {
  if (navigator.onLine === false) return Promise.resolve(false)
  return (asking ??= ask().finally(() => { asking = null }))
}
let asking: Promise<boolean> | null = null
async function ask(): Promise<boolean> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), REACH_MS)
  try {
    const r = await fetch(`${appScope()}sw.js`, { cache: 'no-store', signal: stop.signal })
    return r.ok && (await r.text()).includes(STORES)
  } catch { return false } finally { clearTimeout(timer) }
}
/** Without internet nobody could load them again, so then they are not to be had. */
const canGiveUp = async () => typeof caches !== 'undefined' && await appInReach()

/** How much room giving them up would make. */
export async function keptBytes(): Promise<number> {
  if (!(await canGiveUp())) return 0
  let sum = 0
  for (const name of await keptNames()) {
    const store = await caches.open(name)
    for (const r of await store.keys()) sum += (await (await store.match(r))?.blob())?.size ?? 0
  }
  return sum
}

/** Removes the app's own files kept for opening without internet, to make room; whether there were any. They are loaded again another day. */
export async function giveUpKeptApp(): Promise<boolean> {
  if (typeof caches === 'undefined' || typeof document === 'undefined') return false
  for (const f of heard) f()
  let any = false
  for (const name of await keptNames()) any = await removeStore(caches, name) || any
  noteFull(Date.now()) // last: other windows then look again
  return any
}

/** Browsers give the room of removed files back a moment later. */
const WAITS_MS = [0, 250, 750, 1500]
const pause = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms) })

/**
 * Writes something of the person's. Where it does not fit, the app's own files go, and it is tried again for a moment;
 * without internet only for a `draft`, the one thing that matters more than that the app opens. By a later try the world
 * may have moved on: `write` has to look itself whether it is still wanted.
 */
export async function withRoom<T>(write: () => Promise<T>, draft = false): Promise<T> {
  let error: unknown
  try { return await write() } catch (e) { error = e }
  if (!isFull(error) || typeof caches === 'undefined' || !(draft || await canGiveUp())) throw error
  for (const ms of WAITS_MS) {
    await giveUpKeptApp().catch(() => {}) // each time, as the worker may just be adding to them
    await pause(ms)
    try { return await write() } catch (e) { if (!isFull(e)) throw e; error = e }
  }
  throw error
}
