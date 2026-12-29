// The page's side of opening without internet (worker.ts is the other): registers the worker once the app has started,
// has it load the files bit by bit, and knows what to tell the person. Nothing here may keep the app from working:
// whatever fails, it goes on as if there were no worker, and it is tried again at the next visit.
import { useSyncExternalStore } from 'react'
import { whileKeeping } from '../platform/latePart'
import { appScope, noteFull, onGivenUp, onGivenUpElsewhere, wasFull } from './room'
import type { Ask, Status } from './worker'

export interface OfflineState {
  /** off: no part of this page. unknown: about to be found out. none: not kept, and nothing to say. ask: the person decides, because of the data saver. */
  kind: 'off' | 'unknown' | 'none' | 'getting' | 'ready' | 'ask'
  /** What there is to download. */
  bytes: number
  /** A newer version than this page's is kept, and is what opens from now on. */
  update: boolean
}

/** Coming back to the app after so long, it looks for a new version. */
export const LOOK_AGAIN_MS = 60 * 60 * 1000

export interface OfflineOptions {
  container: ServiceWorkerContainer | undefined
  /** The version of this page; null in development and tests. */
  version: string | null
  /** The app's own address. */
  scope: string
  saveData: boolean
  /** Resolves when the page has nothing better to do. */
  idle(): Promise<void>
  /** Before a file that did not come is tried again. */
  pause(): Promise<void>
  /** Whether the server answers at all when asked for the worker, whatever it says. */
  served(): Promise<boolean>
  now(): number
  /** How long the worker has for an answer: a browser may have stopped it. */
  answerMs: number
}

export type Offline = ReturnType<typeof createOffline>

export function createOffline({ container, version, scope, saveData, idle, pause, served, now, answerMs }: OfflineOptions) {
  const withdrawn = version === 'withdrawn'
  let state: OfflineState = { kind: container && version && !withdrawn ? 'unknown' : 'off', bytes: 0, update: false }
  const listeners = new Set<() => void>()
  const set = (next: Partial<OfflineState>) => { state = { ...state, ...next }; for (const f of listeners) f() }

  const say = (worker: ServiceWorker, type: Ask['type'], from = version!, ms = answerMs) => new Promise<Status | null>((ok) => {
    const { port1, port2 } = new MessageChannel()
    const done = (s: Status | null) => { clearTimeout(timer); port1.close(); ok(s) }
    const timer = setTimeout(() => done(null), ms)
    port1.onmessage = (e: MessageEvent<Status>) => done(e.data)
    worker.postMessage({ type, version: from } satisfies Ask, [port2])
  })

  /** The worker already here, if it is this app's: a site above this one may have its own. */
  const present = async () => {
    const reg = await container!.getRegistration(scope)
    return reg?.scope === scope ? reg : undefined
  }
  /** Has the browser look for a new worker, and waits until one that is found has taken over. */
  async function newest(reg: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
    try { await reg.update(); doubted = false } catch {
      // Without internet that is nothing. But a server that answers and has no good worker may have gone back to a
      // release from before there was one, and nobody may be held here by that: the next visit asks it for the page.
      if (reg.active && await served().catch(() => false)) { doubted = true; await say(reg.active, 'distrust') }
    }
    const next = reg.installing ?? reg.waiting
    if (next) {
      await new Promise<void>((ok) => {
        const look = () => { if (next.state === 'activated' || next.state === 'redundant') ok() }
        next.addEventListener('statechange', look)
        look()
        setTimeout(ok, 10_000)
      })
    }
    return reg.active
  }

  /** The worker was told not to trust what it has. */
  let doubted = false
  /** Asked for by a press. */
  let pressed = false
  let looked = -Infinity, looking = false, givenUp = false
  async function look() {
    if (looking) return
    looking = true
    looked = now()
    try {
      const worker = await newest(await container!.register(`${scope}sw.js`, { scope, updateViaCache: 'none' }))
      const rest = !pressed && wasFull(now()), allowed = pressed || (!saveData && !rest)
      givenUp = false
      let tries = 0, left = Infinity
      for (let ask: Ask['type'] = 'state'; worker; ask = 'keep') {
        const s = await (ask === 'keep' ? whileKeeping(say(worker, ask)) : say(worker, ask))
        if (givenUp) return // its room is for the person's own things
        if (s?.failed === 'full') noteFull(now())
        else if (s?.failed) {
          if (s.bytes < left) tries = 0
          left = s.bytes
          if (tries++ < 2 && navigator.onLine !== false) { await pause(); continue }
        }
        if (s?.withdrawn) { set({ kind: 'off', update: false }); return }
        if (!s || s.failed) { set({ kind: s?.kept ? 'ready' : 'none' }); return }
        if (s.ready) {
          set({ kind: 'ready', update: s.version !== version && !s.doubtful })
          // Also on the first visit, whose page came without the worker.
          if (s.version === version && !doubted) await say(worker, 'started')
          await say(worker, 'tidy')
          return
        }
        if (!allowed) { set(s.kept ? { kind: 'ready' } : rest ? { kind: 'none', update: false } : { kind: 'ask', bytes: s.bytes }); return }
        set({ kind: s.kept ? 'ready' : 'getting' })
        if (ask === 'keep') await idle()
      }
    } catch (e) {
      console.info('The app could not be made ready to work without internet', e)
      if (state.kind === 'getting') set({ kind: 'none' })
    } finally { looking = false }
  }

  /** In a build that takes it all back: has what earlier builds left removed, if there is any. */
  async function remove() {
    const reg = await present(), worker = reg && await newest(reg)
    if (worker) await say(worker, 'tidy', '')
  }

  onGivenUp(() => { givenUp = true; if (state.kind !== 'off') set({ kind: 'none', update: false }) })

  let started = false
  /** To be called when the app is on screen: that is what tells the worker that this version works. */
  function start() {
    if (started || !container || !version) return
    started = true
    if (withdrawn) { void remove().catch(() => {}); return }
    void present().then(async (reg) => {
      const s = reg?.active && await say(reg.active, 'started', version, Math.min(answerMs, 5000))
      if (state.kind === 'unknown') set({ kind: s?.kept ? 'ready' : 'none' })
    }).catch(() => {}).finally(() => idle().then(look))
    container.addEventListener('controllerchange', () => void look())
    window.addEventListener('online', () => { if (state.kind === 'none') void look() })
    onGivenUpElsewhere(() => void look())
    window.addEventListener('pageshow', (e) => { if (e.persisted) void look() })
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && now() - looked >= LOOK_AGAIN_MS) void look() })
  }

  return {
    start,
    /** The person wants it kept in spite of the data saver. Shown as begun at once. */
    allow() { pressed = true; set({ kind: 'getting' }); void look() },
    state: () => state,
    subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } },
  }
}

const idle = async () => {
  if (document.readyState !== 'complete') await new Promise((ok) => window.addEventListener('load', ok, { once: true }))
  await new Promise<void>((ok) => { if ('requestIdleCallback' in window) requestIdleCallback(() => ok(), { timeout: 5000 }); else setTimeout(ok, 500) })
}

export const offline: Offline = createOffline({
  container: typeof navigator === 'undefined' ? undefined : navigator.serviceWorker,
  version: (typeof document !== 'undefined' && document.querySelector<HTMLMetaElement>('meta[name="travel-book-version"]')?.content) || null,
  scope: typeof document === 'undefined' ? '' : appScope(),
  saveData: typeof navigator !== 'undefined' && !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData,
  idle, pause: () => new Promise((ok) => setTimeout(ok, 3000)),
  served: async () => { await fetch(`${appScope()}sw.js`, { cache: 'no-store' }); return true },
  now: () => Date.now(), answerMs: 90_000,
})

export const useOffline = (o: Offline = offline): OfflineState => useSyncExternalStore(o.subscribe, o.state)

const onOnline = (f: () => void) => {
  window.addEventListener('online', f); window.addEventListener('offline', f)
  return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) }
}
/** False when there is surely no connection. */
export const useOnline = (): boolean => useSyncExternalStore(onOnline, () => navigator.onLine !== false)
