// Parts of the app that are loaded when first needed, and do not come: nobody waits for one without an end.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type FontId } from '../../src/core/model'
import type { TripFolder } from '../../src/platform/folder'
import { isMissingPart, missingPart } from '../../src/platform/missingPart'
import { ThumbnailQueue } from '../../src/platform/thumbs'
import { withDeps } from '../../src/ui/exportParts'
import { FakeWorker } from './fakeWorker'

const never = new Promise<never>(() => {})
const fonts = {} as Record<FontId, ArrayBuffer>
const item = (id: string): MediaItem => ({ id, relPath: id, size: 3, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: 4000, height: 3000 })
const file = new File(['abc'], 'a.jpg')
const folder = { name: 'T', canWrite: false, getFile: async () => file } as unknown as TripFolder
const crop = { x: 0, y: 0, w: 1, h: 1 }, target = { w: 30, h: 20 }
const JPEG = new Uint8Array([0xff, 0xd8, 1])

/** Anew for each test, as fonts that came are kept. */
let loadPart: typeof import('../../src/platform/latePart').loadPart
let createExportDeps: typeof import('../../src/platform/exportDeps').createExportDeps, loadFont: typeof import('../../src/platform/exportDeps').loadFont, loadFonts: typeof import('../../src/platform/exportDeps').loadFonts
let workers: Fake[], starts: (n: number) => boolean, asked: string[]
let answer: (url: string, signal?: AbortSignal) => Promise<Response>
class Fake extends FakeWorker {
  runs: boolean
  constructor() { const runs = starts(workers.length); super(runs); this.runs = runs; workers.push(this) }
  postMessage(m: { jobId: number }) { if (this.runs) queueMicrotask(() => this.say({ jobId: m.jobId, bytes: JPEG, made: new Blob() })) }
}
/** As fetch: what is given up rejects at once. */
const given = <T,>(p: Promise<T>, signal?: AbortSignal) => new Promise<T>((ok, no) => { p.then(ok, no); signal?.addEventListener('abort', () => no(new DOMException('', 'AbortError'))) })
beforeEach(async () => {
  vi.resetModules(); ({ createExportDeps, loadFont, loadFonts } = await import('../../src/platform/exportDeps')); ({ loadPart } = await import('../../src/platform/latePart'))
  vi.useFakeTimers()
  workers = []; asked = []; starts = () => true; answer = async () => new Response('script')
  vi.stubGlobal('Worker', Fake); vi.stubGlobal('BroadcastChannel', undefined)
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { asked.push(url); return given(answer(url), init?.signal ?? undefined) })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60_000)
/** What became of it so far. */
const watch = <T,>(p: Promise<T>) => { const o: { done?: T; error?: Error } = {}; p.then((v) => { o.done = v }, (e) => { o.error = e }); return o }

describe('the export worker', () => {
  const deps = (o: { signal?: AbortSignal; onLacking?(e: Error): void } = {}) => createExportDeps({ book: newBook('T', ''), items: [item('a.jpg')], folder, folderKey: 'k', fonts, ...o })
  test('whose request was lost is made once more, and the photo is drawn', async () => {
    starts = (n) => n > 0
    const photo = watch((await deps()).loadImage('a.jpg', crop, target, 0.9))
    await minutes(1)
    expect(photo.done).toEqual(JPEG)
    expect(workers.map((w) => w.terminated)).toEqual([true, false])
  })
  test('that never starts is a lacking part', async () => {
    starts = () => false
    const lacking: Error[] = [], photo = watch((await deps({ onLacking: (e) => lacking.push(e) })).loadImage('a.jpg', crop, target, 0.9))
    await minutes(2)
    expect(photo.done).toBeNull(); expect(lacking).toHaveLength(1); expect(isMissingPart(lacking[0].message)).toBe(true)
    expect(workers).toHaveLength(2); expect(workers.every((w) => w.terminated)).toBe(true)
  })
  test('that a server never sends is a lacking part', async () => {
    starts = () => false; answer = () => never
    const lacking: Error[] = [], photo = watch((await deps({ onLacking: (e) => lacking.push(e) })).loadImage('a.jpg', crop, target, 0.9))
    await minutes(4)
    expect(photo.done).toBeNull(); expect(lacking).toHaveLength(1)
  })
  test('is waited for as long as its script is moving', async () => {
    starts = () => false
    let n = 0
    answer = async () => new Response(new ReadableStream({ async pull(c) { await new Promise((ok) => setTimeout(ok, 20_000)); if (++n > 30) c.close(); else c.enqueue(new Uint8Array(1000)) } }))
    const lacking: Error[] = [], photo = watch((await deps({ onLacking: (e) => lacking.push(e) })).loadImage('a.jpg', crop, target, 0.9))
    await minutes(9); expect(lacking).toEqual([]); expect(workers[0].terminated).toBe(false)
    workers[0].runs = true; workers[0].say('started'); await minutes(0.1); expect(photo.done).toEqual(JPEG); expect(workers).toHaveLength(1)
  })
  test('that has started may take as long as it likes', async () => {
    vi.spyOn(Fake.prototype, 'postMessage').mockImplementation(function (this: Fake, m) { setTimeout(() => this.say({ jobId: (m as { jobId: number }).jobId, bytes: JPEG }), 30 * 60_000) })
    const photo = watch((await deps()).loadImage('a.jpg', crop, target, 0.9))
    await minutes(29); expect(photo).toEqual({})
    await minutes(2); expect(photo.done).toEqual(JPEG)
    vi.restoreAllMocks()
  })
  test('is not waited for after Cancel', async () => {
    starts = () => false
    const ac = new AbortController(), photo = watch((await deps({ signal: ac.signal })).loadImage('a.jpg', crop, target, 0.9))
    await minutes(0.05); ac.abort(); await vi.advanceTimersByTimeAsync(0)
    expect(photo.done).toBeNull(); expect(workers[0].terminated).toBe(true)
  })
})

describe('files', () => {
  test('that a slow line brings one after another all come, however long the last ones wait', async () => {
    let line: Promise<unknown> = Promise.resolve()
    answer = () => { const mine = line.then(() => new Promise((ok) => setTimeout(ok, 20_000))); line = mine; return mine.then(() => new Response('font')) }
    const fonts = watch(loadFonts())
    await minutes(3); expect(fonts.error).toBeUndefined(); expect(Object.keys(fonts.done!)).toHaveLength(8)
  })
  /** A connection that goes in the middle, in the words of Chrome's reader. */
  const broken = () => { let n = 0; return new Response(new ReadableStream({ pull(c) { if (n++) c.error(new TypeError('network error')); else c.enqueue(new Uint8Array(10)) } })) }
  test('a font whose connection breaks in the middle is a lacking part', async () => {
    answer = async () => broken()
    const font = watch(loadFont('kalam')); await minutes(0.1)
    expect(isMissingPart(font.error!.message)).toBe(true)
  })
  test('so is the HEIC decoder: no book is made with holes', async () => {
    answer = async () => broken(); vi.stubGlobal('Worker', undefined)
    const lacking: Error[] = [], deps = await createExportDeps({ book: newBook('T', ''), items: [{ ...item('a.heic'), kind: 'heic' }], folder, folderKey: 'k', fonts, onLacking: (e) => lacking.push(e) })
    vi.useRealTimers()
    expect(await deps.loadImage('a.heic', crop, target, 0.9)).toBeNull()
    expect(asked.some((u) => u.includes('libheif'))).toBe(true); expect(lacking.map((e) => e.message)).toEqual([expect.stringContaining('network error')])
  })
  test('a font whose request was lost is asked for once more, and comes', async () => {
    answer = () => (asked.length === 1 ? never : Promise.resolve(new Response('font')))
    const font = watch(loadFont('nunito'))
    await minutes(0.25); expect(font.done?.byteLength).toBe(4)
  })
  test('a font that never comes is asked for once more, and then is a lacking part', async () => {
    answer = () => never
    const font = watch(loadFont('kalam'))
    await minutes(3.5)
    expect(isMissingPart(font.error!.message)).toBe(true); expect(asked).toHaveLength(2)
  })
  test('one that is slow but moves is left alone, and comes whole', async () => {
    let n = 0
    answer = async () => new Response(new ReadableStream({ async pull(c) { await new Promise((ok) => setTimeout(ok, 25_000)); if (++n > 20) c.close(); else c.enqueue(new Uint8Array([n])) } }))
    const font = watch(loadFont('amatic'))
    await minutes(10)
    expect([...new Uint8Array(font.done!)]).toEqual(Array.from({ length: 20 }, (_, i) => i + 1)); expect(asked).toHaveLength(1)
  })
})

describe('on a poor line', () => {
  /** Two fonts: the first gets a little every 50 s for `n` times, the second nothing until the first is all there. */
  const oneByOne = (n: number) => {
    let first = () => {}
    const done = new Promise<void>((ok) => { first = ok })
    answer = async (url) => {
      if (url.includes('Nunito')) return done.then(() => new Response('font'))
      let i = 0
      return new Response(new ReadableStream({ async pull(c) { await new Promise((ok) => setTimeout(ok, 50_000)); if (i++ < n) c.enqueue(new Uint8Array(10)); else { c.close(); first() } } }))
    }
  }
  test('a file that gets nothing waits on while another one still comes, however long', async () => {
    oneByOne(20)
    const slow = watch(loadFont('kalam')), waits = watch(loadFont('nunito'))
    await minutes(16); expect(slow).toEqual({}); expect(waits).toEqual({})
    await minutes(3); expect(slow.done?.byteLength).toBe(200); expect(waits.done?.byteLength).toBe(4)
  })
  test('it is given up when nothing at all comes any more', async () => {
    let i = 0
    answer = async (url) => (url.includes('Nunito') ? never : new Response(new ReadableStream({ async pull(c) { await new Promise((ok) => setTimeout(ok, i < 10 ? 50_000 : 1e9)); i++; c.enqueue(new Uint8Array(10)) } })))
    const slow = watch(loadFont('kalam')), waits = watch(loadFont('nunito'))
    await minutes(8.4 + 2.9); expect(waits).toEqual({}) // the last came after 8.3
    await minutes(0.2); expect(isMissingPart(waits.error!.message)).toBe(true); expect(isMissingPart(slow.error!.message)).toBe(true)
  })
  test('a script waits on in the same way', async () => {
    oneByOne(10)
    const part = watch(loadPart(never, 'the PDF writer')); void loadFont('kalam')
    await minutes(8.5); expect(part).toEqual({})
    await minutes(4); expect(isMissingPart(part.error!.message)).toBe(true)
  })
  test('files wait while the app is being kept for use without internet, and a while more for their turn', async () => {
    const { whileKeeping } = await import('../../src/platform/latePart')
    answer = () => never
    void whileKeeping(new Promise((ok) => setTimeout(ok, 8 * 60_000)))
    const font = watch(loadFont('kalam'))
    await minutes(9.4); expect(font).toEqual({})
    await minutes(0.3); expect(isMissingPart(font.error!.message)).toBe(true)
  })
  test('workers and other windows hear that it moves', async () => {
    const all = new Set<Channel>()
    class Channel { onmessage: ((e: { data: unknown }) => void) | null = null; readonly name: string; constructor(name: string) { this.name = name; all.add(this) } postMessage(data: unknown) { for (const c of all) if (c !== this && c.name === this.name) c.onmessage?.({ data }) } }
    vi.stubGlobal('BroadcastChannel', Channel)
    vi.resetModules(); const here = await import('../../src/platform/latePart')
    vi.resetModules(); const worker = await import('../../src/platform/latePart')
    oneByOne(10)
    const decoder = watch(worker.loadPart(never, 'the HEIC reader')); void here.loadFile('Kalam.ttf')
    await minutes(8.5); expect(decoder).toEqual({})
    await minutes(4); expect(isMissingPart(decoder.error!.message)).toBe(true)
  })
})

/** What is told of a part that gave no answer. */
describe('the words', () => {
  const kept = (all: boolean) => {
    vi.stubEnv('BASE_URL', '/travel-book/')
    vi.stubGlobal('document', { baseURI: 'https://example.org/travel-book/', querySelector: () => ({ content: 'A' }) })
    vi.stubGlobal('navigator', { onLine: false, serviceWorker: { controller: {} } })
    vi.stubGlobal('caches', { has: async () => all, open: async () => ({ match: async () => (all ? new Response('1') : undefined) }) })
  }
  afterEach(() => { vi.unstubAllEnvs() })
  test('are to reload, also offline, when all files are in the browser', async () => {
    kept(true); expect(await missingPart('Could not load the PDF writer: no answer')).toBe('A part of the app did not load. Your book is safe: reload the page, then export again.')
    expect(await missingPart('Failed to fetch')).toContain('needs internet')
  })
  test('are never to reload offline when they are not', async () => {
    kept(false); expect(await missingPart('Could not load the PDF writer: no answer')).toContain('keep this window open')
  })
})

describe('scripts', () => {
  /** All of version A is in the browser, or nothing. */
  const browser = (kept: boolean) => {
    vi.stubEnv('BASE_URL', '/travel-book/')
    vi.stubGlobal('document', { baseURI: 'https://example.org/travel-book/', querySelector: () => ({ content: 'A' }) })
    vi.stubGlobal('navigator', { serviceWorker: { controller: {} } })
    const at = 'travel-book-offline|/travel-book/|A'
    vi.stubGlobal('caches', { has: async (n: string) => kept && n === at, open: async () => ({ match: async (u: string) => (u === 'https://example.org/travel-book/?complete' ? new Response('1') : undefined) }) })
  }
  afterEach(() => { vi.unstubAllEnvs() })
  test('that do not come though all files are in the browser are given up soon', async () => {
    browser(true); const part = watch(loadPart(never, 'the PDF writer'))
    await minutes(0.4); expect(part).toEqual({})
    await minutes(0.2); expect(isMissingPart(part.error!.message)).toBe(true)
  })
  test('that may be on a slow way get minutes, but not for ever', async () => {
    browser(false); const part = watch(loadPart(never, 'the PDF writer')), slow = watch(loadPart(new Promise((ok) => setTimeout(() => ok('here'), 150_000)), 'the PDF writer'))
    await minutes(2.6); expect(slow.done).toBe('here'); expect(part).toEqual({})
    await minutes(0.5); expect(isMissingPart(part.error!.message)).toBe(true)
  })
  test('are not waited for after Cancel', async () => {
    const ac = new AbortController(), part = watch(loadPart(never, 'the PDF writer', ac.signal))
    ac.abort(); await vi.advanceTimersByTimeAsync(0); expect(part.error?.name).toBe('AbortError')
  })
})

test('Cancel ends an export whose parts are still loading', async () => {
  answer = () => never
  const ac = new AbortController(), made = watch(withDeps({ book: newBook('T', ''), items: [], folder, folderKey: 'k' }, ac.signal, async () => 'made'))
  await minutes(0.1); expect(made).toEqual({})
  ac.abort(); await vi.advanceTimersByTimeAsync(0)
  expect(made.error?.name).toBe('AbortError')
})

test.each([['refused late', 'Error', 2], ['never answered', 'NoAnswer', 12]])('photos after one whose HEIC decoder was %s', async (_, name, fail) => {
  let jobs = 0
  vi.spyOn(Fake.prototype, 'postMessage').mockImplementation(function (this: Fake, m) {
    const { jobId } = m as { jobId: number }
    if (jobs++ < 2) setTimeout(() => this.say({ jobId, error: { name, message: 'Could not load libheif.wasm: no answer' } }), 7000)
    else queueMicrotask(() => this.say({ jobId, made: new Blob() }))
  })
  const q = new ThumbnailQueue(2), all = Array.from({ length: 12 }, (_, i) => watch(q.enqueue({ ...item(`${i}.heic`), kind: 'heic' }, async () => file)))
  await minutes(0.5)
  expect(all.filter((o) => o.error)).toHaveLength(fail)
  q.dispose(); vi.restoreAllMocks()
})

test('photos whose worker never starts fail together, not one after another', async () => {
  starts = () => false
  const q = new ThumbnailQueue(2), all = Array.from({ length: 40 }, (_, i) => watch(q.enqueue(item(`${i}.jpg`), async () => file)))
  await minutes(2)
  expect(all.every((o) => o.error && isMissingPart(o.error.message))).toBe(true)
  starts = () => true; await minutes(1) // and later ones are tried again
  const next = watch(q.enqueue(item('x.jpg'), async () => file)); await minutes(0.1); expect(next.done).toBeTruthy()
  q.dispose()
})
