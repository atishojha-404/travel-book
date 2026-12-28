// Getting the parts of the app that are loaded when they are first needed. A request can stay without any answer, for
// good, so nobody waits for one without an end. The limits are on a part's coming only, never on what it then does; and
// where it can be seen to move, on the time without any movement, so that a slow download is left alone.
// The errors are worded as missingPart.ts knows them.
import { allKept } from '../offline/room'

/**
 * After so long without a sign of a file or a worker it is asked for once more. A request made in the moment in which one
 * version of the service worker takes over from another can be lost in Chrome; the next one is answered at once.
 */
export const LOST_MS = 10_000
/** After so long without anything more of a part, nothing more is expected. */
export const SILENT_MS = 30_000
/**
 * For import() when it may be on a slow way, as nothing can be seen of it until it is there. The largest part, with all
 * it needs, is 0.6 MB to download: this is less than 4 kB a second.
 */
export const UNSEEN_MS = 180_000

class NoAnswer extends Error {}
const cancelled = () => new DOMException('Cancelled', 'AbortError')

/** `p`, but no longer than `ms`, nor than until `signal`. */
export function inTime<T>(p: Promise<T>, what: string, signal?: AbortSignal, ms = UNSEEN_MS): Promise<T> {
  return new Promise<T>((ok, no) => {
    const stop = () => no(cancelled())
    const timer = ms === Infinity ? undefined : setTimeout(() => no(new NoAnswer(`Could not load ${what}: no answer`)), ms)
    p.then(ok, no).finally(() => { clearTimeout(timer); signal?.removeEventListener('abort', stop) })
    if (signal?.aborted) stop()
    else signal?.addEventListener('abort', stop, { once: true })
  })
}

/**
 * A script of the app, from import(). There is no second try: the browser joins it to the first for as long as that has
 * no answer. Where all files are in the browser none can be on a slow way, and it is given up sooner.
 */
export async function loadScript<T>(p: Promise<T>, what: string, signal?: AbortSignal): Promise<T> {
  try { return await inTime(p, what, signal, SILENT_MS) } catch (e) {
    if (!(e instanceof NoAnswer) || await inTime(allKept(), 'the store', signal, LOST_MS).catch(() => false)) throw e
    return inTime(p, what, signal, UNSEEN_MS - SILENT_MS)
  }
}

/** A file of the app, all of it here when this resolves; as fetch, also with an answer such as 404. */
export async function loadFile(url: string, signal?: AbortSignal): Promise<Response> {
  for (let again = false; ; again = true) {
    if (signal?.aborted) throw cancelled()
    const stop = new AbortController(), cancel = () => stop.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    let silent = false
    const quiet = (ms = SILENT_MS) => setTimeout(() => { silent = true; stop.abort() }, ms)
    let timer = quiet(again ? SILENT_MS : LOST_MS)
    try {
      const r = await fetch(url, { signal: stop.signal })
      if (!r.ok || !r.body) return r
      const parts: Uint8Array<ArrayBuffer>[] = [], reader = r.body.getReader()
      for (;;) {
        clearTimeout(timer); timer = quiet()
        const { done, value } = await reader.read()
        if (done) break
        parts.push(value)
      }
      return new Response(new Blob(parts), { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') ?? '' } })
    } catch (e) {
      if (signal?.aborted) throw cancelled()
      if (!silent) throw e
      if (again) throw new Error(`Could not load ${url}: no answer`)
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel) }
  }
}

/** A worker, and its first word: every worker of the app says something once its script has run. */
function begin(make: () => Worker, name: string) {
  const worker = make()
  const started = new Promise<Worker>((ok, no) => {
    worker.addEventListener('message', () => ok(worker), { once: true })
    worker.addEventListener('error', (e) => { e.preventDefault(); no(e.message ? new Broken(`${name} could not start: ${e.message}`) : new Error(`${name} could not start`)) }, { once: true })
  })
  started.catch(() => {}) // it may fail when nothing waits for it any more
  return { worker, started }
}
/** The script came, and does not run: no other try would change that. */
class Broken extends Error {}

/**
 * A worker that has started. When there is no sign of it, its script is fetched, which shows whether it can be had and
 * whether it moves; then a second one is made, as the request of the first may have been lost.
 */
export async function startWorker(make: () => Worker, url: string, name: string, signal?: AbortSignal): Promise<Worker> {
  if (signal?.aborted) throw cancelled()
  const first = begin(make, name)
  let second: ReturnType<typeof begin> | null = null
  const stop = new AbortController(), cancel = () => stop.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    try { return await inTime(first.started, name, signal, LOST_MS) } catch (e) { if (signal?.aborted || e instanceof Broken) throw e }
    const from = Date.now()
    const file = loadFile(url, stop.signal).then((r) => { if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`); return null })
    const late = await Promise.race([first.started.catch(() => file), file])
    if (late) return late
    first.worker.terminate()
    second = begin(make, name)
    // Where the browser keeps no files, it is downloaded again.
    return await inTime(second.started, name, signal, SILENT_MS + 3 * (Date.now() - from))
  } catch (e) {
    first.worker.terminate(); second?.worker.terminate()
    throw e
  } finally { signal?.removeEventListener('abort', cancel); stop.abort() }
}
