// @vitest-environment happy-dom
// Who gets the landing page, and who the start screen at once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook } from '../../src/core/model'
import { hasAutosaves, hasTrips } from '../../src/platform/kept'
import { autosave } from '../../src/platform/store'
import { createTrip } from '../../src/platform/trips'
import { noteBack, forgetBack } from '../../src/ui/comeBack'
import { firstScreen, noteStarted } from '../../src/ui/firstScreen'
import { reset, trouble } from './idb-maps'

const noted = () => localStorage.getItem('travel-book-started')
beforeEach(() => { reset(); localStorage.clear(); forgetBack(); location.hash = '' })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'serviceWorker') })
const worker = (scope: string) => Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ scope }) } })

describe('the first screen', () => {
  it('is the landing page for someone new', async () => {
    expect(await firstScreen()).toBe('landing')
    expect(noted()).toBeNull()
  })
  it.each([
    ['the address says so', () => { location.hash = '#start' }],
    ['Make your book was pressed before', () => noteStarted()],
    ['an export had the page reloaded', () => noteBack({ key: 'Goa|1|1' })],
  ])('is the start screen, with nothing to wait for, when %s', (_, given) => {
    given()
    expect(firstScreen()).toBe('start')
  })
  it('is the start screen in the app\'s own window', () => { expect(firstScreen({ ownWindow: true })).toBe('start') })

  it('is the start screen where a trip is kept, and that is noted', async () => {
    await createTrip('Goa')
    expect(await hasTrips()).toBe(true)
    expect(await firstScreen()).toBe('start')
    expect(noted()).toBe('1')
    expect(firstScreen()).toBe('start')
  })
  it('is the start screen where only the book of a folder is kept', async () => {
    await autosave('Goa|1|1', newBook('Goa', ''))
    expect([await hasAutosaves(), await hasTrips()]).toEqual([true, false])
    expect(await firstScreen()).toBe('start')
  })
  it('is the start screen where the app is kept for use without internet, but another site\'s worker is not ours', async () => {
    worker(new URL('other/', document.baseURI).href)
    expect(await firstScreen()).toBe('landing')
    worker(new URL(import.meta.env.BASE_URL, document.baseURI).href)
    expect(await firstScreen()).toBe('start')
  })
  it('is the start screen when it cannot be known, for this time', async () => {
    trouble.blocked = true
    expect(await firstScreen()).toBe('start')
    expect(noted()).toBeNull()
  })
  it('does not wait for a store that never answers', async () => {
    vi.useFakeTimers()
    const first = Promise.resolve(firstScreen({ hasBook: () => new Promise(() => {}) }))
    let said: string | null = null
    void first.then((f) => { said = f })
    await vi.advanceTimersByTimeAsync(999); expect(said).toBeNull()
    await vi.advanceTimersByTimeAsync(1); expect(said).toBe('start')
    expect(noted()).toBeNull()
  })
  it('works where nothing can be noted', async () => {
    // As a browser that keeps nothing.
    vi.stubGlobal('localStorage', new Proxy({} as Storage, { get() { throw new DOMException('', 'SecurityError') } }))
    expect(() => noteStarted()).not.toThrow()
    expect(await firstScreen()).toBe('landing')
  })
})
