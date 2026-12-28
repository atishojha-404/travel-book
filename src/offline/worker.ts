// The service worker: keeps every file of the app in the browser and answers with them, so that it opens without
// internet. It can strand people if it is wrong, so its rules are few:
//
//  1. The browser looks for a new sw.js by itself, past its cache, whatever the app's own code does. So sw.js is never
//     kept, and must stay at this address for good: a build that withdraws all this is also just another sw.js.
//  2. A version is used only when all of it is kept. Each file is fetched past the browser's cache and checked by its
//     hash; the record that it is complete is written last.
//  3. The page is answered from here at once only if it is the version this worker came with, complete, and its last
//     start went well. In every other case it comes from the internet as without a worker, and from here only if that
//     fails: this version if it ever started, else the last that has. So nobody stays on an old version that could not be
//     replaced, or on one that does not start.
//  4. All other files have an address of their own per content (scripts/offline-release.ts), so a window finds the files
//     of its version by asking for them, whichever worker answers, until no window needs them. No list of who has which
//     version has to be right.
//  5. What is not a plain request for one of the app's own files is left to the browser untouched.
//
// It has no memory between events except to save work: the browser stops and starts it as it likes. Pages of any age may
// talk to it, so the messages (Ask, Status) only ever gain fields.

import { storePrefix, type Release, type ReleaseFile } from './release'
import { removeStore } from './removeStore'

export type { Release, ReleaseFile } from './release'

/**
 * What a page asks, with its own version; it gets a Status back.
 * - keep: load some more of the files
 * - state: only tell
 * - started: the page works
 * - distrust: the server seems to have no worker any more; ask the internet for the next page
 * - tidy: remove versions no window uses
 */
export interface Ask { type: 'keep' | 'state' | 'started' | 'distrust' | 'tidy'; version: string }
export interface Status {
  /** The version this worker came with. */
  version: string
  /** All of it is kept. */
  ready: boolean
  /** All of the version of the page that asks is kept. */
  kept: boolean
  /** Kept, but its last start failed and none ever worked. */
  doubtful?: boolean
  /** Still to download. */
  bytes: number
  /** Why this step got no further; it is worth trying again at another visit. */
  failed?: 'network' | 'mismatch' | 'full'
  withdrawn?: boolean
}

/** A step of loading starts no more files after this long: browsers stop a worker that is at one thing for minutes. */
export const STEP_MS = 3000
/** How long the internet has to answer with the page when a good one is here, and the store with anything. */
export const WAIT_MS = 4000
/** And the store once more, when the server has the file no more. */
const LATE_MS = 20_000
const FETCH_MS = 60_000
const LANES = 4
/** What only this app's page has, in releases with a worker or without: a login page put in its place has not. */
const OUR_PAGE = /<title>Travel Book<\/title>|name="travel-book-version"/
/** Left free for trips and their books, which matter more than opening without internet. */
const SPARE_BYTES = 50_000_000
/** After this long a window that was sent its page is there or gone. */
const ARRIVING_MS = 10_000

interface Waits { waitUntil(p: Promise<unknown>): void }
interface Fetching extends Waits { request: Request; resultingClientId?: string; respondWith(r: Promise<Response>): void }
interface Asked extends Waits { data: unknown; source?: { id: string } | null; ports: readonly { postMessage(s: Status): void }[] }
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

  /** It has started at least once. */
  const STARTED = at('?started')

  const ownPaths = new Set(release.files.map(([p]) => p).filter((p) => p !== ''))
  /** Where files have an address per content, in any version. */
  const PER_CONTENT = /^(assets|[a-z]+-[0-9a-f]{8})\//

  const names = async () => (await caches.keys()).filter((n) => n.startsWith(prefix))
  /** Reads from a version without making it. */
  const look = async (name: string, url: string) => ((await caches.has(name)) ? (await caches.open(name)).match(url) : undefined)
  const complete = async (name: string) => !!(await look(name, COMPLETE))
  /** All versions, the last one first; `at`, when it was complete, is 0 for a part of one. */
  const versions = async () => (await Promise.all((await names()).map(async (name) =>
    ({ name, at: Number(await (await look(name, COMPLETE))?.text() ?? 0), started: !!(await look(name, STARTED)) })))).sort((a, b) => b.at - a.at)
  /** Of a store that does not answer, a few seconds are enough. */
  const limited = <T,>(p: Promise<T>) => Promise.race([p, sw.sleep(WAIT_MS).then((): T => { throw new Error('The store does not answer') })])

  const hash = async (bytes: ArrayBuffer) => Array.from(new Uint8Array(await sw.crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
  const copy = (bytes: ArrayBuffer, from: Response) => new Response(bytes, { headers: { 'Content-Type': from.headers.get('Content-Type') ?? 'application/octet-stream' } })

  // ---- Answering

  async function file(r: Request, url: string): Promise<Response> {
    const kept = async () => {
      for (const name of [own, ...(await names()).filter((n) => n !== own)]) {
        const hit = await look(name, url)
        if (hit) return hit
      }
    }
    // A store that can't be read: as if there were none. One that is only slow is all there is without internet.
    const hit = kept().catch(() => undefined)
    return await limited(hit).catch(() => undefined) ?? sw.fetch(r).then(async (answer) => {
      // The file of an older version, which the server has no more: then too the store is all there is.
      if (answer.status !== 404) return answer
      return await Promise.race([hit, sw.sleep(LATE_MS).then(() => undefined)]) ?? answer
    }, async (e) => {
      const late = await hit
      if (late) return late
      throw e
    })
  }

  async function page(url: string): Promise<Response> {
    let mine = false
    const trusted = async () => {
      mine = await complete(own)
      return mine && (await (await caches.open(own)).delete(TRUSTED)) ? look(own, at('')) : undefined
    }
    const hit = await limited(trusted()).catch(() => undefined)
    if (hit) return hit
    const late = sw.sleep(WAIT_MS).then(() => null)
    // Asks the server whether the browser's copy is still good.
    const stop = new AbortController()
    const answer = sw.fetch(url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual', signal: stop.signal })
    const ours = answer.then(async (r) => (r.ok && OUR_PAGE.test(await r.clone().text()) ? r : null)).catch(() => null)
    // The last start of this version did not get far. What is kept may be damaged: that is found and thrown out now,
    // so that the page about to come gets those files from the internet.
    if (mine) await Promise.race([check().catch(() => {}), late])
    const fallback = async () => {
      const whole = (await versions()).filter((v) => v.at), started = whole.filter((v) => v.started)
      // This one if it ever worked: its last start may only have been cut short.
      const last = started.find((v) => v.name === own) ?? started[0] ?? whole.find((v) => v.name !== own) ?? whole[0]
      return last && { page: await look(last.name, at('')), started: last.started }
    }
    const last = await limited(fallback()).catch(() => undefined)
    if (!last?.page) return answer
    // One that was never seen to start may be a blank page: the internet then has all the time it needs.
    const got = await (last.started ? Promise.race([ours, late]) : ours)
    if (!got) stop.abort() // the browser would have the next request for the page wait for this one
    return got ?? last.page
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
    const before = files.length ? await Promise.all((await names()).filter((n) => n !== own).map(here)) : []
    const bytes = files.filter(([p]) => !(PER_CONTENT.test(p) && before.some((s) => s.has(at(p))))).reduce((n, f) => n + f[1], 0)
    return { files, bytes }
  }

  async function get([path, , ...hashes]: ReleaseFile): Promise<Response> {
    // Unchanged since another version: not loaded again.
    for (const name of (await names()).filter((n) => n !== own)) {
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
    if (quota !== undefined && quota - (usage ?? 0) < bytes + SPARE_BYTES) { await removeStore(caches, own); return 'full' }
    const until = sw.now() + STEP_MS
    // Opened for each, as it may be removed meanwhile to make room for a book.
    const put = async (url: string, res: Response) => (await caches.open(own)).put(url, res)
    let failed: Status['failed']
    await Promise.all(Array.from({ length: LANES }, async () => {
      while (files.length && failed !== 'full' && sw.now() < until) {
        const next = files.shift()!
        let res: Response
        try { res = await get(next) } catch (e) { failed ??= e instanceof Mismatch ? 'mismatch' : 'network'; continue }
        try { await put(at(next[0]), res) } catch { failed = 'full' }
      }
    }))
    if (!failed && !files.length) {
      try {
        await put(TRUSTED, new Response(''))
        await put(COMPLETE, new Response(String(sw.now())))
      } catch { failed = 'full' }
    }
    // Half a version is of no use where there is no room for the rest.
    if (failed === 'full') await removeStore(caches, own)
    return failed
  }
  /** One for all windows. */
  let stepping: ReturnType<typeof step> | null = null

  // ---- Removing

  /** The last window that was sent its page: it may not be among the windows yet. */
  let sent = { id: '', at: -Infinity }

  /** Removes the versions no window uses. `asking`: the version of the window that asks, null when none does; `asker`: which it is. */
  async function tidy(asking: string | null, asker?: string): Promise<void> {
    const windows = (await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((w) => w.url.startsWith(scope))
    const arriving = sw.now() - sent.at < ARRIVING_MS && !!sent.id && !windows.some((w) => w.id === sent.id)
    // The one that asks may have closed since: another that is left has its own version.
    const alone = !arriving && windows.every((w) => asking !== null && w.id === asker)
    if (release.withdrawn && !alone) return
    const stay = new Set(asking ? [prefix + asking] : [])
    if (!release.withdrawn) {
      stay.add(own)
      const rest = (await versions()).filter((v) => v.name !== own), last = rest.find((v) => v.started) ?? rest.find((v) => v.at)
      // Until this version has started, the last one that did is what opens if it can't.
      if (last && !(alone && await look(own, STARTED))) stay.add(last.name)
      // Which versions other windows use is not known; two more stay for them, so that it does not go on growing.
      const most = stay.size + (last && stay.has(last.name) && last.name !== prefix + asking ? 1 : 2)
      if (!alone) for (const v of rest) if (stay.size < most) stay.add(v.name)
    }
    for (const name of await names()) if (!stay.has(name)) await removeStore(caches, name)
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
    if (r.method !== 'GET' || r.headers.has('range')) return
    const plain = url.origin + url.pathname
    if (!plain.startsWith(scope)) return
    const path = plain.slice(scope.length)
    if (path === '' || path === 'index.html') {
      if (r.mode !== 'navigate' || release.withdrawn) return
      sent = { id: e.resultingClientId ?? '', at: sw.now() }
      e.respondWith(page(plain + url.search)) // links from elsewhere add things such as ?fbclid=
    } else if (url.search) return
    else if (ownPaths.has(path) || PER_CONTENT.test(path)) e.respondWith(file(r, plain))
  })

  sw.addEventListener('message', (e) => {
    const { type, version } = (e.data ?? {}) as Partial<Ask>
    if (typeof version !== 'string' || !['keep', 'state', 'started', 'distrust', 'tidy'].includes(type ?? '')) return
    e.waitUntil((async () => {
      const status: Status = { version: release.version, ready: false, kept: false, bytes: 0, ...(release.withdrawn ? { withdrawn: true } : {}) }
      try {
        if (type === 'tidy') await tidy(version, e.source?.id)
        if (!release.withdrawn) {
          if (type === 'keep') {
            const failed = await (stepping ??= step().finally(() => { stepping = null }))
            if (failed) status.failed = failed
          }
          const { files, bytes } = await missing()
          status.ready = await complete(own)
          // The browser may have thrown some away.
          if (status.ready && files.length) { await (await caches.open(own)).delete(COMPLETE); status.ready = false }
          if (!status.ready) status.bytes = bytes
          status.kept = await complete(prefix + version)
          const mark = async (name: string, m: string) => (await caches.open(name)).put(m, new Response('')).catch(() => {}) // no room
          if (type === 'started' && status.kept) await mark(prefix + version, STARTED)
          if (type === 'started' && status.kept && version === release.version) await mark(own, TRUSTED)
          if (type === 'distrust' && status.ready) await (await caches.open(own)).delete(TRUSTED)
          status.doubtful = status.ready && !(await look(own, TRUSTED)) && !(await look(own, STARTED))
        }
      } catch { if (type === 'keep') status.failed ??= 'full' } // the store refuses: nothing can be kept here for now
      e.ports[0]?.postMessage(status)
    })())
  })
}

class Mismatch extends Error {}
