// The worker that lets the app open without internet, with a fake browser around it: a store that can fill up or lose
// things, a server whose files change, and windows of several versions.
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { STEP_MS, WAIT_MS, startWorker, type Release, type Status } from '../../src/offline/worker'

const SCOPE = 'https://owner.github.io/travel-book/'
const NAME = (v: string) => `travel-book-offline|/travel-book/|${v}`
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

/** The site as deployed: path → text. */
type Site = Record<string, string>
/** By this the worker knows the app's page from a login page. */
const TAG = '<title>Travel Book</title>'
const siteOf = (v: string, more: Site = {}): Site => ({ '': `${TAG}page ${v}`, 'favicon.svg': `mark ${v}`, [`assets/index-${v}.js`]: `app ${v}`, 'fonts-0000aaaa/a.ttf': 'font', ...more })
const releaseOf = (version: string, site: Site): Release => ({ version, files: Object.entries(site).map(([p, s]) => [p, s.length, sha(s)]) })

const boxes = new Map<string, Map<string, Response>>()
let room = Infinity, held = 0
const fakeCache = (m: Map<string, Response>) => ({
  match: async (k: string) => m.get(k)?.clone(),
  put: async (k: string, r: Response) => { if (m.size >= room) throw new DOMException('', 'QuotaExceededError'); m.set(k, r.clone()) },
  delete: async (k: string | Request) => m.delete(typeof k === 'string' ? k : k.url),
  keys: async () => [...m.keys()].map((url) => new Request(url)),
})
const caches = {
  open: async (n: string) => { if (!boxes.has(n)) boxes.set(n, new Map()); return fakeCache(boxes.get(n)!) },
  has: async (n: string) => boxes.has(n),
  // As Chrome does: what is in a store that is removed takes up room for as long as anyone has it open.
  delete: async (n: string) => { held += boxes.get(n)?.size ?? 0; return boxes.delete(n) },
  keys: async () => [...boxes.keys()],
}

let site: Site, offline: boolean, asked: { path: string; cache?: string }[], windows: { id: string; url: string }[]
let clock = 0, hang = false, late: Promise<void> | null = null, dead = false, free = Infinity
beforeEach(() => { boxes.clear(); held = 0; room = Infinity; free = Infinity; site = siteOf('A'); offline = hang = dead = false; late = null; asked = []; windows = [{ id: 'w1', url: SCOPE }]; clock = 1_000_000 })

async function fakeFetch(input: string | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input.url), path = url.pathname.replace('/travel-book/', '')
  asked.push({ path, cache: init?.cache })
  if (late) await late
  if (hang) return new Promise(() => {})
  if (offline) throw new TypeError('Failed to fetch')
  const text = site[path]
  return text === undefined ? new Response('not found', { status: 404 }) : new Response(text, { headers: { 'Content-Type': 'text/plain', 'Content-Encoding': 'none' } })
}

function worker(release: Release) {
  const on: Record<string, (e: never) => void> = {}, calls = { skipped: 0, claimed: 0, unregistered: 0 }
  startWorker({
    addEventListener: (k: string, f: (e: never) => void) => { on[k] = f },
    skipWaiting: async () => { calls.skipped++ },
    registration: { scope: SCOPE, unregister: async () => { calls.unregistered++; return true } },
    clients: { claim: async () => { calls.claimed++ }, matchAll: async () => windows },
    caches, fetch: fakeFetch, crypto: globalThis.crypto,
    estimate: async () => ({ quota: free, usage: 0 }),
    now: () => clock, sleep: (ms: number) => new Promise((ok) => { if (hang || late || dead) setTimeout(ok, ms > WAIT_MS ? 300 : 30) }),
  } as never, release)
  const life = async (k: 'install' | 'activate') => { let p: Promise<unknown> = Promise.resolve(); on[k]?.({ waitUntil: (q: Promise<unknown>) => { p = q } } as never); await p }
  /** `from`: the window that says it. */
  const send = async (type: string, version: string, from = windows.length === 1 ? windows[0].id : 'w1'): Promise<Status> => {
    let out: Status | null = null, p: Promise<unknown> = Promise.resolve()
    on.message({ data: { type, version }, source: { id: from }, ports: [{ postMessage: (s: Status) => { out = s } }], waitUntil: (q: Promise<unknown>) => { p = q } } as never)
    await p
    return out as unknown as Status
  }
  /** What a request gets; null when the worker leaves it to the browser. */
  const get = async (path: string, o: { mode?: string; method?: string; headers?: Record<string, string>; id?: string } = {}): Promise<string | null> => {
    let p: Promise<Response> | null = null
    const url = new URL(path, SCOPE).href
    const request = { url, method: o.method ?? 'GET', mode: o.mode ?? 'no-cors', headers: new Headers(o.headers), cache: 'default' }
    on.fetch({ request, resultingClientId: o.id ?? '', respondWith: (q: Promise<Response>) => { p = q }, waitUntil() {} } as never)
    return p && (await (await p as Response).text()).replace(TAG, '')
  }
  const open = (path = '', id = '') => get(path, { mode: 'navigate', id })
  const keep = async (version = release.version) => { let s = await send('keep', version); for (let i = 0; i < 50 && !s.ready && !s.failed; i++) s = await send('keep', version); return s }
  return { life, send, get, open, keep, calls }
}
const A = () => releaseOf('A', siteOf('A')), B = () => releaseOf('B', siteOf('B'))
async function keptA() { const a = worker(A()); await a.keep(); asked = []; return a }

describe('keeping a version', () => {
  it('installs without loading anything, and takes over at once', async () => {
    const a = worker(A())
    await a.life('install'); await a.life('activate')
    expect(asked).toEqual([]); expect(boxes.size).toBe(0)
    expect(a.calls).toMatchObject({ skipped: 1, claimed: 1 })
  })
  it('fetches every file past the browser\'s cache, and then answers without internet', async () => {
    const a = worker(A()), s = await a.keep()
    expect(s).toMatchObject({ version: 'A', ready: true, kept: true, bytes: 0 })
    expect(asked.map((x) => x.path).sort()).toEqual(Object.keys(siteOf('A')).sort())
    expect(asked.every((x) => x.cache === 'no-store')).toBe(true)
    offline = true
    expect(await a.open()).toBe('page A'); expect(await a.open('index.html')).toBe('page A')
    expect(await a.get('assets/index-A.js')).toBe('app A')
    expect(await a.get('fonts-0000aaaa/a.ttf')).toBe('font')
  })
  it('says how much there is to load, and loads nothing, when only asked', async () => {
    const a = worker(A()), s = await a.send('state', 'A')
    expect(s).toMatchObject({ ready: false, kept: false })
    expect(s.bytes).toBe(Object.values(siteOf('A')).reduce((n, t) => n + t.length, 0))
    expect(asked).toEqual([]); expect(boxes.size).toBe(0)
  })
  it('does not use a version with a file that does not match, and goes on once it does', async () => {
    const a = worker(A())
    site['assets/index-A.js'] = 'cut sho'
    expect(await a.keep()).toMatchObject({ ready: false, failed: 'mismatch' })
    offline = true
    await expect(a.open()).rejects.toThrow()
    offline = false; site = siteOf('A'); asked = []
    expect(await a.keep()).toMatchObject({ ready: true })
    expect(asked.map((x) => x.path)).toEqual(['assets/index-A.js']) // the rest was kept
  })
  it('goes on with the others when one file fails', async () => {
    site = siteOf('A', Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`assets/f${i}.js`, `f${i}`])))
    const a = worker(releaseOf('A', site)); delete site['assets/index-A.js']
    expect(await a.send('keep', 'A')).toMatchObject({ failed: 'network', bytes: 'app A'.length })
  })
  it('stops when the connection goes or a file is missing, and continues later', async () => {
    const a = worker(A())
    delete site['favicon.svg']
    expect(await a.keep()).toMatchObject({ ready: false, failed: 'network' })
    offline = true
    expect(await a.keep()).toMatchObject({ failed: 'network' })
    offline = false; site = siteOf('A')
    expect(await a.keep()).toMatchObject({ ready: true })
  })
  it('works in steps, so that no single one is long', async () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`assets/f${i}.js`, `f${i}`]))
    site = siteOf('A', many)
    const a = worker(releaseOf('A', site)), was = clock
    clock = was
    const tick = setInterval(() => { clock += STEP_MS }, 0)
    const s = await a.send('keep', 'A'); clearInterval(tick)
    expect(s.failed).toBeUndefined()
    expect(await a.keep()).toMatchObject({ ready: true })
  })
  it('takes what has not changed from the version before', async () => {
    await keptA(); site = siteOf('B')
    const b = worker(B())
    expect((await b.send('state', 'A')).bytes).toBe(`${TAG}page B`.length + 'mark B'.length + 'app B'.length)
    await b.keep()
    expect(asked.map((x) => x.path)).not.toContain('fonts-0000aaaa/a.ttf')
    expect(await b.get('fonts-0000aaaa/a.ttf')).toBe('font')
  })
  it('accepts a packed file that the server unpacks on the way', async () => {
    site = { ...siteOf('A'), 'places-0000aaaa/p.gz': 'unpacked' }
    const r = releaseOf('A', siteOf('A')); r.files.push(['places-0000aaaa/p.gz', 5, sha('packed'), sha('unpacked')])
    expect(await worker(r).keep()).toMatchObject({ ready: true })
  })
  it('gives its room back when the store is full, and leaves other names alone', async () => {
    boxes.set('someone else', new Map()); boxes.set('travel-book-offline|/|A', new Map())
    room = 2
    expect(await worker(A()).keep()).toMatchObject({ ready: false, failed: 'full' })
    expect([...boxes.keys()]).toEqual(['someone else', 'travel-book-offline|/|A']); expect(held).toBe(0)
  })
  it('does not start where it would take the last room from the trips', async () => {
    free = 20_000_000
    expect(await worker(A()).keep()).toMatchObject({ failed: 'full' })
    expect(asked).toEqual([])
  })
})

describe('answering', () => {
  it('leaves everything else to the browser', async () => {
    const a = await keptA()
    for (const [path, o] of [['', { mode: 'navigate', method: 'POST' }], ['assets/index-A.js', { method: 'HEAD' }], ['assets/index-A.js', { headers: { Range: 'bytes=0-1' } }],
      ['assets/index-A.js?x=1', {}], ['?from=mail', { mode: 'cors' }], ['sw.js', {}], ['other.html', { mode: 'navigate' }], ['/other-site/', { mode: 'navigate' }],
      ['/assets/index-A.js', {}], ['https://elsewhere.org/travel-book/', { mode: 'navigate' }], ['', { mode: 'cors' }]] as const) expect(await a.get(path, o), path).toBeNull()
  })
  it('answers from what is kept without asking the internet, once the last start went well', async () => {
    const a = await keptA()
    expect(await a.open()).toBe('page A'); await a.send('started', 'A')
    expect(await a.open()).toBe('page A')
    expect(asked).toEqual([])
  })
  it('fetches the page fresh after a start that did not work', async () => {
    const a = await keptA()
    await a.open() // and never a word that it started
    site[''] = `${TAG}page repaired`
    expect(await a.open()).toBe('page repaired')
    expect(asked[0]).toEqual({ path: '', cache: 'no-cache' })
    offline = true
    expect(await a.open()).toBe('page A') // better than nothing
    await a.send('started', 'A'); offline = false
    expect(await a.open()).toBe('page A')
  })
  it('and then throws out what was damaged where it is kept', async () => {
    const a = await keptA()
    boxes.get(NAME('A'))!.set(`${SCOPE}assets/index-A.js`, new Response('damaged'))
    await a.open(); await a.open()
    expect(await a.get('assets/index-A.js')).toBe('app A') // from the internet
    expect(await a.send('state', 'A')).toMatchObject({ ready: false })
    expect(await a.keep()).toMatchObject({ ready: true })
    offline = true
    expect(await a.get('assets/index-A.js')).toBe('app A')
  })
  it('does not wait forever for a connection that does not answer', async () => {
    const a = await keptA(); await a.open(); await a.send('started', 'A'); await a.open(); hang = true
    expect(await a.open()).toBe('page A')
    expect(WAIT_MS).toBeLessThanOrEqual(5000)
  })
  it('passes on what the server says when nothing is kept', async () => {
    const a = worker(A())
    expect(await a.open()).toBe('page A')
    site = {}
    expect(await a.open()).toBe('not found')
    offline = true
    await expect(a.open()).rejects.toThrow()
  })
  it('goes to the internet when the store cannot be read', async () => {
    const a = await keptA(), has = caches.has, keys = caches.keys
    caches.has = caches.keys = async () => { throw new DOMException('', 'UnknownError') }
    try {
      expect(await a.open()).toBe('page A'); expect(await a.get('assets/index-A.js')).toBe('app A')
      expect(asked).toHaveLength(2)
      expect(await a.keep()).toMatchObject({ ready: false })
    } finally { caches.has = has; caches.keys = keys }
  })
})

/** A works; X is all kept, and its start has just failed. */
async function badRelease() {
  const a = await keptA(); await a.open(); await a.send('started', 'A'); clock += 10
  site = siteOf('X'); const x = worker(releaseOf('X', siteOf('X'))); await x.keep('A')
  expect(await x.open()).toBe('page X')
  return x
}
const promised = () => { let ok = () => {}; const p = new Promise<void>((r) => { ok = r }); return { p, ok } }

describe('a release that does not start', () => {
  it('is not used again where there is no internet, or a slow one', async () => {
    const x = await badRelease()
    offline = true
    for (let i = 0; i < 3; i++) { expect(await x.open()).toBe('page A'); await x.send('started', 'A') }
    offline = false; hang = true; expect(await x.open()).toBe('page A')
    hang = false; expect(await x.open()).toBe('page X') // the internet has the last word
    expect(await x.send('state', 'A')).toMatchObject({ ready: true, doubtful: true })
  })
  it('does not cost the version before it, though that has the only window', async () => {
    const x = await badRelease(); windows = []
    await x.send('tidy', 'X'); expect(boxes.has(NAME('A'))).toBe(true)
    await x.send('started', 'X'); await x.send('tidy', 'X'); expect(boxes.has(NAME('A'))).toBe(false)
  })
  it('is passed over for the one before it, also when the next is on its way', async () => {
    await badRelease(); clock += 10; site = siteOf('C'); const c = worker(releaseOf('C', siteOf('C'))); offline = true
    expect(await c.open()).toBe('page A')
  })
  it('waits for the internet as long as it takes when nothing else is known to work', async () => {
    const a = await keptA(); await a.open()
    const { p, ok } = promised(); late = p; site[''] = `${TAG}page repaired`
    const got = a.open(); await new Promise((r) => setTimeout(r, 80)); ok()
    expect(await got).toBe('page repaired')
    late = null; offline = true; expect(await a.open()).toBe('page A') // it may only have been closed early
  })
  it('when it did start before, and no other is left, it is still what opens without internet', async () => {
    const a = await keptA(); await a.open(); await a.send('started', 'A'); await a.open(); offline = true
    expect(await a.open()).toBe('page A')
  })
})

describe('doubt', () => {
  it('has the next page load ask the internet first, once', async () => {
    const a = await keptA(); await a.open(); await a.send('started', 'A'); await a.send('distrust', 'A')
    site[''] = `${TAG}page from before all this`
    expect(await a.open()).toBe('page from before all this')
    await a.send('started', 'A'); asked = []; expect(await a.open()).toBe('page A'); expect(asked).toEqual([])
  })
  it('does not take a login page for the app, except with nothing else to show', async () => {
    const a = await keptA(); await a.open(); await a.send('started', 'A'); await a.send('distrust', 'A')
    site[''] = 'Welcome to the hotel'; expect(await a.open()).toBe('page A')
    boxes.clear(); expect(await a.open()).toBe('Welcome to the hotel')
  })
  it('goes to the internet when the store does not answer', async () => {
    const a = await keptA(), has = caches.has, keys = caches.keys; dead = true
    caches.has = caches.keys = () => new Promise<never>(() => {})
    try { expect(await a.open()).toBe('page A'); expect(await a.get('assets/index-A.js')).toBe('app A'); expect(asked).toHaveLength(2) } finally { caches.has = has; caches.keys = keys }
  })
  it('waits for a slow store after all when there is no internet', async () => {
    const a = await keptA(), has = caches.has, { p, ok } = promised(); dead = true; offline = true
    caches.has = async (n) => { await p; return has(n) }
    try {
      const got = a.get('assets/index-A.js'); await new Promise((r) => setTimeout(r, 80)); ok()
      expect(await got).toBe('app A')
    } finally { caches.has = has }
  })
  it('waits for a slow store after all when the server has the file no more', async () => {
    const a = await keptA(), has = caches.has, { p, ok } = promised(); dead = true; site = siteOf('B')
    caches.has = async (n) => { await p; return has(n) }
    try {
      const got = a.get('assets/index-A.js'); await new Promise((r) => setTimeout(r, 80)); ok()
      expect(await got).toBe('app A')
    } finally { caches.has = has }
  })
  it('passes on that the server has a file no more when the store never answers', async () => {
    const a = await keptA(), has = caches.has; dead = true; site = siteOf('B')
    caches.has = () => new Promise<never>(() => {})
    try { expect(await a.get('assets/index-A.js')).toBe('not found') } finally { caches.has = has }
  })
  it('does not take a store that fails for one that is full, unless it was to keep something', async () => {
    const a = await keptA(), has = caches.has; caches.has = async () => { throw new DOMException('', 'UnknownError') }
    try { for (const t of ['state', 'started', 'distrust', 'tidy']) expect((await a.send(t, 'A')).failed, t).toBeUndefined() } finally { caches.has = has }
  })
  it('notices files that are gone, and loads them again', async () => {
    const a = await keptA(); boxes.get(NAME('A'))!.delete(`${SCOPE}favicon.svg`)
    expect(await a.send('state', 'A')).toMatchObject({ ready: false, kept: false, bytes: 'mark A'.length })
    expect(await a.keep()).toMatchObject({ ready: true }); expect(asked.map((x) => x.path)).toEqual(['favicon.svg'])
  })
  it('opens an address with a query as the page itself', async () => {
    const a = await keptA(); offline = true
    expect(await a.open('?fbclid=1')).toBe('page A')
  })
})

describe('a new version', () => {
  it('leaves no more than two old ones behind when there is always another window', async () => {
    windows = [{ id: 'w1', url: SCOPE }, { id: 'w2', url: SCOPE }]
    const a = await keptA(); await a.open(); await a.send('started', 'A')
    let last = a
    for (const v of ['B', 'C', 'D', 'E']) { clock += 10; site = siteOf(v); last = worker(releaseOf(v, siteOf(v))); await last.keep('A'); await last.send('tidy', v) }
    expect([...boxes.keys()].sort()).toEqual(['A', 'D', 'E'].map(NAME)) // A is the only one that ever started
    await last.send('tidy', 'D'); expect(boxes.has(NAME('D'))).toBe(true)
  })
  it('leaves the open window its own files, and is used from the next page load', async () => {
    const a = await keptA(); await a.open(); await a.send('started', 'A')
    site = siteOf('B') // the server has A no more
    const b = worker(B())
    expect(await b.get('assets/index-A.js')).toBe('app A') // before B is kept
    expect(await b.keep('A')).toMatchObject({ version: 'B', ready: true, kept: true })
    windows = [{ id: 'w1', url: SCOPE }, { id: 'w2', url: SCOPE }]
    expect(await b.open('', 'w2')).toBe('page B'); await b.send('started', 'B')
    await b.send('tidy', 'B')
    expect(await b.get('assets/index-A.js')).toBe('app A')
    windows = [{ id: 'w2', url: SCOPE }]
    await b.send('tidy', 'B')
    expect([...boxes.keys()]).toEqual([NAME('B')])
  })
  it('keeps the files of the window that asks, though it is the only one', async () => {
    await keptA(); site = siteOf('B')
    const b = worker(B()); await b.keep('A'); await b.send('tidy', 'A')
    expect([...boxes.keys()]).toEqual([NAME('A'), NAME('B')])
  })
  it('keeps the files of the only window left, when the one that asked has closed since', async () => {
    await keptA(); site = siteOf('B')
    const b = worker(B()); await b.keep('A'); await b.send('started', 'B', 'w2')
    await b.send('tidy', 'B', 'w2') // and only w1, on A, is among the windows
    expect(boxes.has(NAME('A'))).toBe(true)
    windows = [{ id: 'w3', url: SCOPE }]; await b.send('tidy', 'B', 'w3') // A's window is gone too
    expect([...boxes.keys()]).toEqual([NAME('B')])
  })
  it('removes nothing while a page is on its way', async () => {
    await keptA(); site = siteOf('B')
    const b = worker(B()); await b.keep('A'); await b.send('started', 'B')
    await b.open('', 'w9') // answered, and not yet among the windows
    await b.send('tidy', 'B')
    expect(boxes.has(NAME('A'))).toBe(true)
    clock += 60_000
    await b.send('tidy', 'B')
    expect(boxes.has(NAME('A'))).toBe(false)
  })
  it('that cannot be kept never holds anyone to the old one', async () => {
    const a = await keptA(); await a.open(); await a.send('started', 'A')
    site = siteOf('B'); room = 0
    const b = worker(B()); expect(await b.keep('A')).toMatchObject({ failed: 'full', kept: true })
    expect(await b.open()).toBe('page B') // from the internet
    await b.send('started', 'B')
    expect(await b.open()).toBe('page B')
    offline = true
    expect(await b.open()).toBe('page A')
    await b.send('tidy', 'A'); expect(boxes.has(NAME('A'))).toBe(true)
  })
  it('that works is what opens offline, also when its last start was cut short and an older one is still kept', async () => {
    windows = [{ id: 'w1', url: SCOPE }, { id: 'w2', url: SCOPE }]
    const a = await keptA(); await a.open(); await a.send('started', 'A'); clock += 10
    site = siteOf('B'); const b = worker(B()); await b.keep('A'); await b.open(); await b.send('started', 'B'); await b.send('tidy', 'B')
    await b.open(); offline = true // and closed at once
    expect(boxes.has(NAME('A'))).toBe(true); expect(await b.open()).toBe('page B')
    await b.send('started', 'B'); await b.send('distrust', 'B'); expect(await b.open()).toBe('page B')
  })
  it('falls back on the last whole version, however many there were', async () => {
    await keptA(); clock += 10
    site = siteOf('B'); await worker(B()).keep(); clock += 10
    site = siteOf('C'); const c = worker(releaseOf('C', siteOf('C'))); site['favicon.svg'] = 'cut'; await c.keep()
    offline = true
    expect(await c.open()).toBe('page B')
  })
  it('gets the mark and other names that stay the same from its own files first', async () => {
    await keptA(); site = siteOf('B'); const b = worker(B()); await b.keep()
    expect(await b.get('favicon.svg')).toBe('mark B')
  })
})

describe('withdrawing it all', () => {
  const W = (): Release => ({ version: '', withdrawn: true, files: [] })
  it('leaves every page load to the internet, and an open window its files', async () => {
    await keptA(); site = siteOf('B'); boxes.set('someone else', new Map())
    const w = worker(W()); await w.life('install'); await w.life('activate')
    expect(await w.open()).toBeNull()
    expect(await w.get('assets/index-A.js')).toBe('app A')
    expect(await w.keep('A')).toMatchObject({ withdrawn: true, ready: false })
    await w.send('tidy', 'A')
    expect(await w.get('assets/index-A.js')).toBe('app A'); expect(w.calls.unregistered).toBe(0)
    await w.send('tidy', '') // the page without a worker, alone
    expect([...boxes.keys()]).toEqual(['someone else']); expect(w.calls.unregistered).toBe(1)
  })
  it('leaves the only window left its files, when the one that asked has closed since', async () => {
    await keptA(); const w = worker(W()); await w.life('activate')
    await w.send('tidy', '', 'w2')
    expect(boxes.has(NAME('A'))).toBe(true); expect(w.calls.unregistered).toBe(0)
    windows = [{ id: 'w3', url: SCOPE }]; await w.send('tidy', '', 'w3')
    expect(boxes.size).toBe(0); expect(w.calls.unregistered).toBe(1)
  })
  it('goes at once where no window is open', async () => {
    await keptA(); windows = []
    const w = worker(W()); await w.life('activate')
    expect(boxes.size).toBe(0); expect(w.calls.unregistered).toBe(1)
  })
})
