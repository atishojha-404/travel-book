// The service worker: keeps every file of the app in the browser and answers with them, so that it opens without
// internet. It can strand people if it is wrong, so its rules are few:
//
//  1. The browser looks for a new sw.js by itself, past its cache, whatever the app's own code does. So sw.js is never
//     kept, and must stay at this address for good: a build that withdraws all this is also just another sw.js.
//  2. A version is used only when all of it is kept. Each file is fetched past the browser's cache and checked by its
//     hash; the record that it is complete is written last.
//  3. The page is answered from here at once only if it is the version this worker came with, complete, and its last
//     start went well. In every other case it comes from the internet as without a worker, and from here only if that
//     fails. So nobody stays on an old version that could not be replaced, or on one that does not start.
//  4. All other files have an address of their own per content (scripts/offline-release.ts), so a window finds the files
//     of its version by asking for them, whichever worker answers, until no window needs them. No list of who has which
//     version has to be right.
//  5. What is not a plain request for one of the app's own files is left to the browser untouched.
//
// It has no memory between events except to save work: the browser stops and starts it as it likes. Pages of any age may
// talk to it, so the messages (Ask, Status) only ever gain fields.

import { storePrefix, type Release, type ReleaseFile } from './release'

export type { Release, ReleaseFile } from './release'

/**
 * What a page asks, with its own version. keep: load some more of the files; state: only tell; started: the page works;
 * tidy: remove versions no window uses. Each gets a Status back.
 */
export interface Ask { type: 'keep' | 'state' | 'started' | 'tidy'; version: string }
export interface Status {
  /** The version this worker came with. */
  version: string
  /** All of it is kept. */
  ready: boolean
  /** All of the version of the page that asks is kept. */
  kept: boolean
  /** Still to download. */
  bytes: number
  /** Why this step got no further; it is worth trying again at another visit. */
  failed?: 'network' | 'mismatch' | 'full'
  withdrawn?: boolean
}

/** A step of loading starts no more files after this long: browsers stop a worker that is at one thing for minutes. */
export const STEP_MS = 3000
/** How long the internet has to answer with the page when there is one here. */
export const WAIT_MS = 4000
const FETCH_MS = 60_000
const LANES = 4
/** Left free for trips and their books, which matter more than opening without internet. */
const SPARE_BYTES = 50_000_000
/** After this long a window that was sent its page is there or gone. */
const ARRIVING_MS = 10_000

interface Waits { waitUntil(p: Promise<unknown>): void }
interface Fetching extends Waits { request: Request; resultingClientId?: string; respondWith(r: Promise<Response>): void }
interface Asked extends Waits { data: unknown; ports: readonly { postMessage(s: Status): void }[] }
/** What the worker needs of its surroundings. */
export interface WorkerWorld {
  addEventListener(type: 'install' | 'activate', f: (e: Waits) => void): void
  addEventListener(type: 'fetch', f: (e: Fetching) => void): void
  addEventListener(type: 'message', f: (e: Asked) => void): void
  skipWaiting(): Promise<void>
  registration: { scope: string; unregister(): Promise<boolean> }
  clients: { claim(): Promise<void>; matchAll(o: { type: 'window'; includeUncontrolled: true }): Promise<readonly { id: string; url: string }[]> }
  caches: CacheStorage
  fetch(input: string | Request, init?: RequestInit): Promise<Response>
  crypto: Crypto
  estimate(): Promise<{ quota?: number; usage?: number }>
  now(): number
  sleep(ms: number): Promise<void>
}

export function startWorker(sw: WorkerWorld, release: Release): void {
  const { caches } = sw, { scope } = sw.registration
  const prefix = storePrefix(scope)
  const own = prefix + release.version
  const at = (path: string) => scope + path
  // The two records of a version. No file has a query, so they cannot be taken for one.
  /** All files are kept; holds when that was. */
  const COMPLETE = at('?complete')
  /** Its last start went well. Taken away as a page is answered and put back when the page says it works. */
  const TRUSTED = at('?trusted')

  const ownPaths = new Set(release.files.map(([p]) => p).filter((p) => p !== ''))
  /** Where files have an address per content, in any version. */
  const PER_CONTENT = /^(assets|[a-z]+-[0-9a-f]{8})\//

  const versions = async () => (await caches.keys()).filter((n) => n.startsWith(prefix))
  /** Reads from a version without making it. */
  const look = async (name: string, url: string) => ((await caches.has(name)) ? (await caches.open(name)).match(url) : undefined)
  const complete = async (name: string) => !!(await look(name, COMPLETE))
  /** The other whole versions, the last one first. */
  async function others(): Promise<string[]> {
    const found = await Promise.all((await versions()).filter((n) => n !== own).map(async (name) => {
      const mark = await look(name, COMPLETE)
      return mark ? [{ name, at: Number(await mark.text()) }] : []
    }))
    return found.flat().sort((a, b) => b.at - a.at).map((v) => v.name)
  }

  const hash = async (bytes: ArrayBuffer) => Array.from(new Uint8Array(await sw.crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
  const copy = (bytes: ArrayBuffer, from: Response) => new Response(bytes, { headers: { 'Content-Type': from.headers.get('Content-Type') ?? 'application/octet-stream' } })

  // ---- Answering

  async function file(r: Request, url: string): Promise<Response> {
    try {
      for (const name of [own, ...(await versions()).filter((n) => n !== own)]) {
        const hit = await look(name, url)
        if (hit) return hit
      }
    } catch { /* a store that can't be read: as if there were none */ }
    return sw.fetch(r)
  }

  /** The page from the internet, asking the server whether the browser's copy is still good. */
  const fresh = (url: string) => sw.fetch(url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' })

  async function page(url: string): Promise<Response> {
    let mine = false, fallback: Response | undefined
    try {
      mine = await complete(own)
      if (mine && (await (await caches.open(own)).delete(TRUSTED))) {
        const hit = await look(own, at(''))
        if (hit) return hit
      }
      const [last] = mine ? [own] : await others()
      fallback = last ? await look(last, at('')) : undefined
    } catch { /* as above */ }
    // The last start of this version did not get far. What is kept may be damaged: that is found and thrown out now,
    // so that the page about to come gets those files from the internet.
    const checked = mine ? check().catch(() => {}) : undefined
    const answer = fresh(url)
    if (!fallback) return answer
    const got = await Promise.race([answer.catch(() => null), sw.sleep(WAIT_MS).then(() => null)])
    await checked
    return got?.ok ? got : fallback
  }

  /** Throws out files of this version that are not what they should be; it then is no longer complete. */
  async function check(): Promise<void> {
    const cache = await caches.open(own)
    await Promise.all(release.files.map(async ([path, , ...hashes]) => {
      const kept = await cache.match(at(path))
      if (kept && hashes.includes(await hash(await kept.arrayBuffer()))) return
      await cache.delete(COMPLETE)
      await cache.delete(at(path))
    }))
  }

  // ---- Keeping

  /** What of this version is not here, and how much of it has to come from the internet. */
  async function missing(): Promise<{ files: ReleaseFile[]; bytes: number }> {
    const here = async (name: string) => new Set((await (await caches.open(name)).keys()).map((r) => r.url))
    const have = (await caches.has(own)) ? await here(own) : new Set<string>()
    const files = release.files.filter(([p]) => !have.has(at(p)))
    const before = files.length ? await Promise.all((await versions()).filter((n) => n !== own).map(here)) : []
    const bytes = files.filter(([p]) => !(PER_CONTENT.test(p) && before.some((s) => s.has(at(p))))).reduce((n, f) => n + f[1], 0)
    return { files, bytes }
  }

  async function get([path, , ...hashes]: ReleaseFile): Promise<Response> {
    // Unchanged since another version: not loaded again.
    for (const name of (await versions()).filter((n) => n !== own)) {
      const old = await look(name, at(path))
      if (!old) continue
      const bytes = await old.clone().arrayBuffer()
      if (hashes.includes(await hash(bytes))) return copy(bytes, old)
    }
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), FETCH_MS)
    try {
      const res = await sw.fetch(at(path), { cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: stop.signal })
      if (!res.ok) throw new Error(String(res.status))
      const bytes = await res.arrayBuffer()
      if (!hashes.includes(await hash(bytes))) throw new Mismatch()
      return copy(bytes, res)
    } finally { clearTimeout(timer) }
  }

  /** Loads files for a few seconds. */
  async function step(): Promise<Status['failed']> {
    if (await complete(own)) return
    const { files, bytes } = await missing()
    const { quota, usage } = await sw.estimate().catch(() => ({ quota: undefined, usage: undefined }))
    if (quota !== undefined && quota - (usage ?? 0) < bytes + SPARE_BYTES) { await caches.delete(own); return 'full' }
    const cache = await caches.open(own), until = sw.now() + STEP_MS
    let failed: Status['failed']
    await Promise.all(Array.from({ length: LANES }, async () => {
      while (files.length && !failed && sw.now() < until) {
        const next = files.shift()!
        let res: Response
        try { res = await get(next) } catch (e) { failed ??= e instanceof Mismatch ? 'mismatch' : 'network'; return }
        try { await cache.put(at(next[0]), res) } catch { failed = 'full' }
      }
    }))
    if (!failed && !files.length) {
      try {
        await cache.put(TRUSTED, new Response(''))
        await cache.put(COMPLETE, new Response(String(sw.now())))
      } catch { failed = 'full' }
    }
    // Half a version is of no use where there is no room for the rest.
    if (failed === 'full') await caches.delete(own)
    return failed
  }
  /** One for all windows. */
  let stepping: ReturnType<typeof step> | null = null

  // ---- Removing

  /** The last window that was sent its page: it may not be among the windows yet. */
  let sent = { id: '', at: -Infinity }

  /** Removes the versions no window uses. `asking`: the version of the window that asks; null when none does. */
  async function tidy(asking: string | null): Promise<void> {
    const windows = (await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((w) => w.url.startsWith(scope))
    // What another window uses is not known, so then nothing goes; it will at a start with no other.
    if (windows.length > (asking === null ? 0 : 1)) return
    if (sw.now() - sent.at < ARRIVING_MS && sent.id && !windows.some((w) => w.id === sent.id)) return
    const stay = new Set(asking ? [prefix + asking] : [])
    if (!release.withdrawn) {
      stay.add(own)
      if (!(await complete(own))) for (const last of (await others()).slice(0, 1)) stay.add(last)
    }
    for (const name of await versions()) if (!stay.has(name)) await caches.delete(name)
    // The version of a page that has one may still be in use; else nothing is left to do here.
    if (release.withdrawn && !asking) await sw.registration.unregister()
  }

  // ---- Events

  // Nothing is loaded here: that waits until a page has started and asks for it. Taking over at once is safe because of
  // rules 3 and 4, and lets a repaired worker reach everyone without all windows being closed first.
  sw.addEventListener('install', (e) => e.waitUntil(sw.skipWaiting()))
  sw.addEventListener('activate', (e) => e.waitUntil((async () => {
    // The window of the first visit too, so that it works on when the connection goes.
    await sw.clients.claim()
    if (release.withdrawn) await tidy(null)
  })()))

  sw.addEventListener('fetch', (e) => {
    const r = e.request, url = new URL(r.url)
    if (r.method !== 'GET' || r.headers.has('range') || url.search) return
    const plain = url.origin + url.pathname
    if (!plain.startsWith(scope)) return
    const path = plain.slice(scope.length)
    if (path === '' || path === 'index.html') {
      if (r.mode !== 'navigate' || release.withdrawn) return
      sent = { id: e.resultingClientId ?? '', at: sw.now() }
      e.respondWith(page(plain))
    } else if (ownPaths.has(path) || PER_CONTENT.test(path)) e.respondWith(file(r, plain))
  })

  sw.addEventListener('message', (e) => {
    const { type, version } = (e.data ?? {}) as Partial<Ask>
    if (typeof version !== 'string' || !['keep', 'state', 'started', 'tidy'].includes(type ?? '')) return
    e.waitUntil((async () => {
      const status: Status = { version: release.version, ready: false, kept: false, bytes: 0, ...(release.withdrawn ? { withdrawn: true } : {}) }
      try {
        if (type === 'tidy') await tidy(version)
        if (!release.withdrawn) {
          if (type === 'keep') {
            const failed = await (stepping ??= step().finally(() => { stepping = null }))
            if (failed) status.failed = failed
          }
          status.ready = await complete(own)
          if (type === 'started' && version === release.version && status.ready) await (await caches.open(own)).put(TRUSTED, new Response(''))
          if (!status.ready) status.bytes = (await missing()).bytes
          status.kept = await complete(prefix + version)
        }
      } catch { status.failed ??= 'full' } // the store refuses: nothing can be kept here for now
      e.ports[0]?.postMessage(status)
    })())
  })
}

class Mismatch extends Error {}
