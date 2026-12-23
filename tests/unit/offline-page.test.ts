// @vitest-environment happy-dom
// The page's side of opening without internet: when it asks the worker for what, and what it makes of the answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOOK_AGAIN_MS, createOffline, type OfflineOptions } from '../../src/offline/page'
import type { Ask, Status } from '../../src/offline/worker'

const SCOPE = 'http://localhost/travel-book/'
let said: Ask[], answers: (a: Ask) => Partial<Status> | null, idles: number, updates: number, registered: unknown[], clock: number
let reg: FakeReg | null
class FakeWorker extends EventTarget {
  state = 'activated'
  postMessage(a: Ask, ports: MessagePort[]) {
    said.push(a)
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
const make = (o: Partial<OfflineOptions> = {}) => createOffline({ container: container as never, version: 'A', scope: SCOPE, saveData: false, idle: async () => { idles++ }, now: () => clock, answerMs: 50, ...o })
const until = (f: () => void) => vi.waitFor(f, { timeout: 2000, interval: 5 })
const types = () => said.map((a) => a.type)
const hidden = (v: boolean) => { Object.defineProperty(document, 'visibilityState', { value: v ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }
// Each test has its own page: what it listens to goes with it.
const heard: (() => void)[] = []
for (const t of [window, document]) {
  const add = t.addEventListener.bind(t)
  t.addEventListener = ((k: string, f: EventListener, o?: AddEventListenerOptions) => { heard.push(() => t.removeEventListener(k, f)); add(k, f, o) }) as typeof t.addEventListener
}
beforeEach(() => { said = []; answers = () => ({ ready: true, kept: true }); idles = updates = 0; registered = []; clock = 0; reg = null; container = new FakeContainer(); onUpdate = () => {} })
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
    go(); await until(() => expect(idles).toBe(3)); go()
    expect(o.state().kind).toBe('getting') // from the first, long step on
    await until(() => expect(o.state().kind).toBe('ready'))
    await until(() => expect(types()).toEqual(['state', 'keep', 'keep', 'keep', 'tidy']))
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
    await until(() => expect(types()).toEqual(['state', 'keep'])); await until(() => expect(o.state().kind).toBe('none'))
    answers = () => ({ ready: true, kept: true })
    clock = LOOK_AGAIN_MS - 1; hidden(true); hidden(false); await new Promise((r) => setTimeout(r, 20))
    expect(types()).toEqual(['state', 'keep'])
    clock = LOOK_AGAIN_MS; hidden(true); hidden(false)
    await until(() => expect(o.state().kind).toBe('ready'))
    expect(updates).toBe(2)
  })
  it('tries again when the connection is back', async () => {
    answers = (a) => (a.type === 'keep' ? { failed: 'network' } : {})
    const o = make(); o.start(); await until(() => expect(types()).toEqual(['state', 'keep']))
    answers = () => ({ ready: true, kept: true }); await until(() => expect(o.state().kind).toBe('none'))
    window.dispatchEvent(new Event('online'))
    await until(() => expect(o.state().kind).toBe('ready'))
  })
  it('gives up on a worker that does not answer, and on a browser that refuses one', async () => {
    answers = () => null
    const o = make(); o.start(); await until(() => expect(types()).toEqual(['state'])); await until(() => expect(o.state().kind).toBe('none'))
    container.register = async () => { throw new Error('refused') }
    const p = make(); p.start(); await until(() => expect(p.state().kind).toBe('none'))
  })
  it('tells of a new version only once all of it is kept', async () => {
    let ready = false
    answers = (a) => (a.type === 'keep' ? { version: 'B', ready, kept: true } : {})
    let go = () => {}
    const o = make({ idle: () => new Promise<void>((ok) => { go = ok }) }); o.start()
    await until(() => { go(); expect(types()).toContain('keep') })
    expect(o.state()).toMatchObject({ kind: 'ready', update: false })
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
    container.dispatchEvent(new Event('controllerchange'))
    await until(() => expect(o.state().update).toBe(true))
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
