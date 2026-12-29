// @vitest-environment happy-dom
// The page's side of opening without internet: when it asks the worker for what, and what it makes of the answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOOK_AGAIN_MS, createOffline, type OfflineOptions } from '../../src/offline/page'
import * as latePart from '../../src/platform/latePart'
import { giveUpKeptApp, noteFull } from '../../src/offline/room'
import type { Ask, Status } from '../../src/offline/worker'

const SCOPE = 'http://localhost/travel-book/'
let said: Ask[], answers: (a: Ask) => Partial<Status> | null, idles: number, pauses: number, served: boolean, updates: number, registered: unknown[], clock: number
let reg: FakeReg | null
class FakeWorker extends EventTarget {
  state = 'activated'
  /** Of the test it was made in: what it is still told after that is not the next one's. */
  private told = said
  postMessage(a: Ask, ports: MessagePort[]) {
    this.told.push(a)
    const s = answers(a)
    if (s) ports[0].postMessage({ version: 'A', ready: false, kept: false, bytes: 0, ...s })
  }
}
class FakeReg { scope = SCOPE; active: FakeWorker | null = new FakeWorker(); installing: FakeWorker | null = null; waiting: FakeWorker | null = null; update = async () => { updates++; onUpdate() } }
let onUpdate: () => void
class FakeContainer extends EventTarget {
  register = async (url: string, o: unknown) => { registered.push([url, o]); return (reg ??= new FakeReg()) }
  getRegistration = async () => reg ?? undefined
}
let container: FakeContainer
const make = (o: Partial<OfflineOptions> = {}) => createOffline({ container: container as never, version: 'A', scope: SCOPE, saveData: false, idle: async () => { idles++ }, pause: async () => { pauses++ }, now: () => clock, answerMs: 5000, served: async () => served, ...o })
const until = (f: () => void) => vi.waitFor(f, { timeout: 2000, interval: 5 })
// The page does not look while it is still looking, so what makes it look is said until it does.
const saying = (say: () => void, f: () => void) => until(() => { say(); f() })
const types = () => said.map((a) => a.type)
const hidden = (v: boolean) => { Object.defineProperty(document, 'visibilityState', { value: v ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }
// Each test has its own page: what it listens to goes with it.
const heard: (() => void)[] = []
for (const t of [window, document]) {
  const add = t.addEventListener.bind(t)
  t.addEventListener = ((k: string, f: EventListener, o?: AddEventListenerOptions) => { heard.push(() => t.removeEventListener(k, f)); add(k, f, o) }) as typeof t.addEventListener
}
beforeEach(() => { said = []; answers = () => ({ ready: true, kept: true }); idles = updates = pauses = 0; served = false; localStorage.clear(); registered = []; clock = 0; reg = null; container = new FakeContainer(); onUpdate = () => {} })
afterEach(() => { for (const off of heard.splice(0)) off(); Reflect.deleteProperty(document, 'visibilityState') })

describe('the page and its worker', () => {
  it('does nothing in a build without one, or a browser without', () => {
    for (const o of [make({ version: null }), make({ container: undefined })]) { o.start(); expect(o.state().kind).toBe('off') }
    expect(registered).toEqual([])
  })
  it('asks for the files step by step once the page is idle, and then is ready', async () => {
    let left = 3
    answers = (a) => (a.type === 'keep' ? { ready: !--left, kept: !left } : {})
    let go = () => {}
    const o = make({ idle: () => new Promise<void>((ok) => { idles++; go = ok }) })
    expect(o.state()).toMatchObject({ kind: 'unknown', update: false })
    o.start(); await until(() => expect(idles).toBe(1)); expect(registered).toEqual([])
    go(); await until(() => expect(o.state().kind).toBe('getting'))
    expect(registered).toEqual([[`${SCOPE}sw.js`, { scope: SCOPE, updateViaCache: 'none' }]])
    await until(() => expect(idles).toBe(2)) // before it waits, `go` would let nothing on
    go(); await until(() => expect(idles).toBe(3)); go()
    expect(o.state().kind).toBe('getting') // from the first, long step on
    await until(() => expect(o.state().kind).toBe('ready'))
    await until(() => expect(types()).toEqual(['state', 'keep', 'keep', 'keep', 'started', 'tidy']))
    expect(said.every((a) => a.version === 'A')).toBe(true)
  })
  it('tells a worker that is there at once that the page works, and shows what it knows', async () => {
    reg = new FakeReg()
    const o = make({ idle: () => new Promise(() => {}) }); o.start()
    await until(() => expect(o.state().kind).toBe('ready'))
    expect(types()).toEqual(['started'])
  })
  it('waits for a press with the data saver on, and says how much it is', async () => {
    answers = (a) => (a.type === 'keep' ? { ready: true, kept: true } : { bytes: 6_400_000 })
    const o = make({ saveData: true }); o.start()
    await until(() => expect(o.state()).toMatchObject({ kind: 'ask', bytes: 6_400_000 }))
    expect(types()).not.toContain('keep')
    o.allow()
    await until(() => expect(o.state().kind).toBe('ready'))
  })
  it('says nothing of a failure, and tries again at the next look', async () => {
    answers = (a) => (a.type === 'keep' ? { failed: 'network' } : {})
    const o = make(); o.start()
    await until(() => expect(types()).toEqual(['state', 'keep', 'keep', 'keep'])); await until(() => expect(o.state().kind).toBe('none')); expect(pauses).toBe(2)
    answers = () => ({ ready: true, kept: true })
    clock = LOOK_AGAIN_MS - 1; hidden(true); hidden(false); await new Promise((r) => setTimeout(r, 20))
    expect(types()).toEqual(['state', 'keep', 'keep', 'keep'])
    clock = LOOK_AGAIN_MS; hidden(true); hidden(false)
    await until(() => expect(o.state().kind).toBe('ready'))
    expect(updates).toBe(2)
  })
  it('has parts that others wait for wait on while files are being kept: nothing can be seen of those', async () => {
    const keeping = vi.spyOn(latePart, 'whileKeeping')
    let left = 2; answers = (a) => (a.type === 'keep' ? { ready: !--left, kept: !left } : {})
    const o = make(); o.start(); await until(() => expect(o.state().kind).toBe('ready'))
    expect(keeping).toHaveBeenCalledTimes(2); keeping.mockRestore()
  })
  it('tries again when the connection is back', async () => {
    answers = (a) => (a.type === 'keep' ? { failed: 'network' } : {})
    const o = make(); o.start(); await until(() => expect(types()).toEqual(['state', 'keep', 'keep', 'keep']))
    answers = () => ({ ready: true, kept: true }); await until(() => expect(o.state().kind).toBe('none'))
    window.dispatchEvent(new Event('online'))
    await until(() => expect(o.state().kind).toBe('ready'))
  })
  it('gives up on a worker that does not answer, and on a browser that refuses one', async () => {
    answers = () => null
    const o = make({ answerMs: 50 }); o.start(); await until(() => expect(types()).toEqual(['state'])); await until(() => expect(o.state().kind).toBe('none'))
    container.register = async () => { throw new Error('refused') }
    const p = make({ answerMs: 50 }); p.start(); await until(() => expect(p.state().kind).toBe('none'))
  })
  it('tells of a new version only once all of it is kept', async () => {
    let ready = false
    answers = (a) => (a.type === 'keep' ? { version: 'B', ready, kept: true } : {})
    let go = () => {}
    const o = make({ idle: () => new Promise<void>((ok) => { go = ok }) }); o.start()
    await until(() => { go(); expect(types()).toContain('keep') })
    await until(() => expect(o.state()).toMatchObject({ kind: 'ready', update: false }))
    ready = true; await until(() => { go(); expect(o.state().update).toBe(true) })
  })
  it('waits until a worker that has just come has taken over', async () => {
    const next = new FakeWorker(); next.state = 'installing'
    onUpdate = () => { reg!.installing = next; setTimeout(() => { reg!.installing = null; reg!.active = next; next.state = 'activated'; answers = () => ({ version: 'B', ready: true, kept: true }); next.dispatchEvent(new Event('statechange')) }, 20) }
    const o = make(); o.start()
    await until(() => expect(o.state().update).toBe(true))
  })
  it('looks when another window brought a new worker', async () => {
    const o = make(); o.start(); await until(() => expect(types()).toContain('tidy'))
    answers = () => ({ version: 'B', ready: true, kept: true })
    await saying(() => container.dispatchEvent(new Event('controllerchange')), () => expect(o.state().update).toBe(true))
  })
  it('has the worker doubt itself when the server has no worker any more, and not when there is no internet', async () => {
    reg = new FakeReg(); onUpdate = () => { throw new TypeError('bad HTTP response code (404)') }
    make().start(); await until(() => expect(types()).toContain('tidy')); expect(types()).not.toContain('distrust')
    said.length = 0; served = true; reg = new FakeReg()
    const o = make(); o.start(); await until(() => expect(types()).toContain('tidy'))
    expect(types().filter((t) => t !== 'state')).toEqual(['started', 'distrust', 'tidy'])
    said.length = 0; onUpdate = () => {}; clock = LOOK_AGAIN_MS // and later it is there again
    await saying(() => { hidden(true); hidden(false) }, () => expect(types()).toContain('started'))
  })
  it('does not offer a version whose start has failed', async () => {
    answers = () => ({ version: 'X', ready: true, kept: true, doubtful: true })
    const o = make(); o.start(); await until(() => expect(types()).toContain('tidy')); expect(o.state()).toMatchObject({ kind: 'ready', update: false })
  })
  it('does not try again for a day where it does not fit, unless asked to', async () => {
    answers = (a) => (a.type === 'keep' ? { failed: 'full' } : {})
    make().start(); await until(() => expect(types()).toEqual(['state', 'keep'])); await until(() => expect(localStorage.length).toBe(1))
    said.length = 0; clock = 23 * 3_600_000
    const o = make(); o.start(); await until(() => expect(types()).toContain('state')); await until(() => expect(o.state().kind).toBe('none')); await new Promise((r) => setTimeout(r, 20)); expect(types()).not.toContain('keep'); expect(o.state().kind).toBe('none')
    o.allow(); await until(() => expect(types()).toContain('keep'))
    said.length = 0; clock = 48 * 3_600_000; make().start(); await until(() => expect(types()).toContain('keep'))
  })
  it('no longer says it is ready once the files were given up for a book', async () => {
    const o = make(); o.start(); await until(() => expect(types()).toContain('tidy')); expect(o.state().kind).toBe('ready')
    vi.stubGlobal('caches', { keys: async () => ['travel-book-offline|/|A'], delete: async () => true })
    await giveUpKeptApp(); expect(o.state()).toMatchObject({ kind: 'none', update: false })
  })
  it('asks again how it stands when another window gave the files up', async () => {
    const o = make(); o.start(); await until(() => expect(types()).toContain('tidy')); expect(o.state().kind).toBe('ready')
    answers = () => ({}); noteFull(0)
    await saying(() => window.dispatchEvent(new StorageEvent('storage', { key: localStorage.key(0) })), () => expect(o.state()).toMatchObject({ kind: 'none', update: false }))
  })
  it('stops loading once the files were given up', async () => {
    answers = (a) => { if (a.type === 'keep') void giveUpKeptApp(); return {} }
    vi.stubGlobal('caches', { keys: async () => [], delete: async () => true })
    const o = make(); o.start(); await until(() => expect(types()).toContain('keep')); await new Promise((r) => setTimeout(r, 30))
    expect(types()).toEqual(['state', 'keep']); expect(o.state().kind).toBe('none')
  })
  it('says nothing once it is all withdrawn', async () => {
    answers = () => ({ withdrawn: true })
    const o = make(); o.start(); await until(() => expect(o.state().kind).toBe('off'))
  })
  it('in a build that withdraws it registers nothing, and has what there is removed', async () => {
    const o = make({ version: 'withdrawn' }); o.start(); await new Promise((r) => setTimeout(r, 20))
    expect(registered).toEqual([]); expect(said).toEqual([]); expect(o.state().kind).toBe('off')
    reg = new FakeReg(); make({ version: 'withdrawn' }).start()
    await until(() => expect(said).toEqual([{ type: 'tidy', version: '' }]))
    expect(updates).toBe(1)
  })
  it('leaves a worker of the site above alone', async () => {
    reg = new FakeReg(); reg.scope = 'http://localhost/'
    make({ version: 'withdrawn' }).start(); await new Promise((r) => setTimeout(r, 20))
    expect(said).toEqual([])
  })
})
