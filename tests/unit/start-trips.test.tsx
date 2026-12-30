// @vitest-environment happy-dom
// The start screen: choosing photos, naming the trip, and the trips kept on the device.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook } from '../../src/core/model'
import { autosave, loadAutosave } from '../../src/platform/store'
import { createTrip, deviceKey, listTrips, updateTrip } from '../../src/platform/trips'
import { App } from '../../src/ui/App'
import { reset, trouble } from './idb-maps'

const KEPT = /Your browser may clear trips you haven't opened for a while\. Keep your own photos/
beforeEach(() => { reset(); vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => { cleanup(); document.querySelectorAll('input[type=file]').forEach((n) => n.remove()); Reflect.deleteProperty(window, 'showDirectoryPicker'); Reflect.deleteProperty(navigator, 'storage') })
const pointer = (coarse: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: coarse && q.includes('coarse'), addEventListener() {}, removeEventListener() {} }))
const folders = () => { (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = () => new Promise(() => {}) }
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const photo = (relPath: string, size: number) => ({ relPath, size, type: 'image/jpeg', lastModified: 0 })
/** Presses Choose photos and hands over files. */
async function choose(files: File[]) {
  fireEvent.click(button('Choose photos'))
  const input = document.querySelector<HTMLInputElement>('[data-testid="photos-input"]')!
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => { input.dispatchEvent(new Event('change')) })
}
const jpg = (name: string, n = 3) => new File([new Uint8Array(n).fill(name.length)], name, { type: 'image/jpeg' })

describe('Choose photos', () => {
  it('is the main button for a finger, and second to the folder elsewhere', () => {
    folders(); pointer(true); render(<App />)
    expect(button('Choose photos').className).toContain('tb-btn--primary')
    expect(button('Open trip folder').className).not.toContain('tb-btn--primary')
    cleanup(); pointer(false); render(<App />)
    expect(button('Choose photos').className).not.toContain('tb-btn--primary')
    expect(button('Open trip folder').className).toContain('tb-btn--primary')
  })
  it('is the only one where a browser opens no folders', () => {
    pointer(true)
    const real = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
      const e = real(tag, o)
      if (tag !== 'input') return e
      return new Proxy(e, { has: (t, k) => k !== 'webkitdirectory' && k in t })
    }) as typeof document.createElement)
    try { render(<App />) } finally { vi.restoreAllMocks() }
    expect(screen.queryByRole('button', { name: 'Open trip folder' })).toBeNull()
    expect(screen.queryByText(/opens folders read-only/)).toBeNull()
  })
  it('asks for a name, says how many and how large, and what a browser may do', async () => {
    render(<App />)
    await choose([jpg('a.jpg', 1_500_000), jpg('bb.jpg', 1_500_000)])
    const d = await screen.findByRole('dialog', { name: 'Name your trip' })
    expect((within(d).getByLabelText('Name') as HTMLInputElement).value).toBe('My trip')
    expect(d.textContent).toContain('2 photos, 3 MB')
    expect(d.textContent).toMatch(KEPT)
    fireEvent.click(within(d).getByRole('button', { name: 'Cancel' }))
    expect(await listTrips()).toEqual([])
  })
  it('says how much room is needed and free, and copies nothing, when they do not fit', async () => {
    Object.defineProperty(navigator, 'storage', { value: { estimate: async () => ({ quota: 2_000_000, usage: 500_000 }) }, configurable: true })
    render(<App />)
    await choose([jpg('a.jpg', 2_000_000)])
    const d = await screen.findByRole('dialog', { name: 'Name your trip' })
    await waitFor(() => expect(d.textContent).toContain('These photos need 5.2 MB, and this browser has room for 1.5 MB.'))
    expect(within(d).queryByRole('button', { name: 'Make this trip' })).toBeNull()
    expect(await listTrips()).toEqual([])
  })
  it('says so where nothing can be kept, and offers a folder', async () => {
    folders(); trouble.blocked = true
    render(<App />)
    await choose([jpg('a.jpg')])
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Name your trip' })).getByRole('button', { name: 'Make this trip' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/can't keep photos here.*private window.*Open the trip's folder instead/)
  })
  it('tells a full browser from a private window', async () => {
    render(<App />)
    await choose([jpg('a.jpg')]); trouble.bytes = -1
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Name your trip' })).getByRole('button', { name: 'Make this trip' }))
    expect((await screen.findByRole('alert')).textContent).toContain('no room left in this browser')
  })
  it('keeps a name typed before the browser has answered', async () => {
    await createTrip('My trip')
    render(<App />)
    await choose([jpg('a.jpg')])
    const name = () => screen.getByLabelText('Name') as HTMLInputElement
    fireEvent.change(name(), { target: { value: 'Goa' } })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(name().value).toBe('Goa')
  })
  it('makes no trip of files that are no photos', async () => {
    render(<App />)
    await choose([new File(['x'], 'notes.txt', { type: 'text/plain' })])
    expect((await screen.findByRole('alert')).textContent).toBe('There are no photos in it that the app can use (JPG, PNG, HEIC or DNG). 1 other file left out: notes.txt.')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await listTrips()).toEqual([])
  })
})

describe('photos without their places', () => {
  const agent = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true })
  afterEach(() => { Reflect.deleteProperty(navigator, 'userAgent') })
  it('on Android can be chosen as files instead, before anything is copied', async () => {
    agent('Mozilla/5.0 (Linux; Android 16) Chrome/145 Mobile')
    render(<App />)
    await choose([jpg('a.jpg')])
    const d = await screen.findByRole('dialog', { name: 'Name your trip' })
    fireEvent.click(await within(d).findByRole('button', { name: 'Choose them as files instead' }))
    const input = document.querySelector<HTMLInputElement>('[data-testid="photos-input"]')!
    expect(input.accept).toBe('image/*,application/octet-stream')
    Object.defineProperty(input, 'files', { value: [jpg('b.jpg'), jpg('cc.jpg')], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change')) })
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('2 photos'))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Choose them as files instead' })).toBeNull() // that was it
  })
  it('elsewhere there is no other way to offer', async () => {
    agent('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')
    render(<App />)
    await choose([jpg('a.jpg')]); await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(screen.queryByRole('button', { name: 'Choose them as files instead' })).toBeNull()
  })
})

describe('Trips on this device', () => {
  it('are not spoken of when there are none', async () => {
    render(<App />); await act(async () => {})
    expect(screen.queryByText('Trips on this device')).toBeNull()
  })
  it('say what they are', async () => {
    const goa = await createTrip('Goa')
    await updateTrip(goa.id, { photos: Array.from({ length: 112 }, (_, i) => photo(`${i}.jpg`, 11_000_000)) })
    await autosave(deviceKey(goa), newBook('Goa', ''))
    const half = await createTrip('Nepal')
    await updateTrip(half.id, { incomplete: { chosen: 9 }, photos: [photo('a.jpg', 2_000_000)] })
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Trips on this device' })
    const [nepal, first] = [within(list).getByRole('listitem', { name: 'Nepal' }), within(list).getByRole('listitem', { name: 'Goa' })]
    expect(first.textContent).toMatch(/112 photos · 1\.2 GB/); expect(first.textContent).toMatch(/Changed today at \d\d:\d\d/)
    expect(nepal.textContent).toMatch(/1 photo · 2 MB/); expect(nepal.textContent).toContain('Not all photos were copied')
    expect(first.textContent).not.toContain('Not all')
    expect(list.textContent).toMatch(KEPT)
  })
  it('that cannot be read are not taken for none', async () => {
    await createTrip('Goa'); trouble.unread = ['travel-book-trips', 'travel-book-trips']
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain('The trips kept on this device could not be read')
    trouble.unread = []
    fireEvent.click(button('Try again'))
    expect(await screen.findByRole('listitem', { name: 'Goa' })).toBeTruthy()
  })
  it('one whose book cannot be read is not opened as if it had none', async () => {
    const goa = await createTrip('Goa'), book = { ...newBook('Goa', ''), title: 'Two weeks of work', photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 3, takenAt: null }] }
    const { putPhoto } = await import('../../src/platform/trips')
    await putPhoto(goa.id, jpg('a.jpg'), photo('a.jpg', 3)); await autosave(deviceKey(goa), book)
    render(<App />)
    await screen.findByRole('listitem', { name: 'Goa' })
    trouble.unread = Array(9).fill('travel-book-autosave')
    fireEvent.click(button('Continue Goa'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/book of "Goa" could not be read just now.*Nothing is lost/)
    expect(((await loadAutosave(deviceKey(goa)).catch(() => null)) ?? { book: { title: '' } }).book.title).toMatch(/^(Two weeks of work)?$/)
    trouble.unread = []
    expect((await loadAutosave(deviceKey(goa)))!.book.title).toBe('Two weeks of work')
  })
  it('one is deleted after a question that says what goes', async () => {
    const goa = await createTrip('Goa'); await createTrip('Nepal')
    await updateTrip(goa.id, { photos: [photo('a.jpg', 5), photo('b.jpg', 5)] })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Goa' }))
    const q = screen.getByRole('alertdialog', { name: 'Delete "Goa"?' })
    for (const w of ['2 photos', 'book', 'stickers', 'earlier versions', 'cannot be undone', 'Your own photos stay']) expect(q.textContent).toContain(w)
    expect(document.activeElement).toBe(within(q).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(q).getByRole('button', { name: 'Delete trip' }))
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Goa' })).toBeNull())
    expect((await listTrips()).map((t) => t.name)).toEqual(['Nepal'])
  })
  it('after one is deleted the focus goes to the list, and with the last one to choosing photos', async () => {
    await createTrip('Goa'); await createTrip('Nepal')
    render(<App />)
    for (const [name, to] of [['Goa', 'Trips on this device'], ['Nepal', 'Choose photos']]) {
      fireEvent.click(await screen.findByRole('button', { name: `Delete ${name}` })); fireEvent.click(button('Delete trip'))
      await waitFor(() => expect(screen.queryByRole('listitem', { name })).toBeNull())
      await waitFor(() => expect(document.activeElement?.textContent).toBe(to))
    }
  })
  it('a deletion called off gives the focus back to its button', async () => {
    await createTrip('Goa'); render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Goa' })); fireEvent.click(button('Cancel'))
    expect(document.activeElement).toBe(button('Delete Goa'))
  })
})

describe('the focus while photos are copied', () => {
  /** A photo that is not handed over before the test says so. */
  function held(name: string) {
    const f = jpg(name), slice = f.slice.bind(f)
    let go!: () => void
    const wait = new Promise<void>((ok) => { go = ok })
    vi.spyOn(f, 'slice').mockImplementation((...a) => { const b = slice(...a), read = b.arrayBuffer.bind(b); b.arrayBuffer = async () => { await wait; return read() }; return b })
    return { f, go }
  }
  it('goes to the name of the trip, and back to Choose photos when that is cancelled', async () => {
    render(<App />)
    const { f, go } = held('a.jpg')
    await choose([f]); fireEvent.click(await screen.findByRole('button', { name: 'Make this trip' }))
    const title = await screen.findByRole('heading', { name: 'My trip' })
    await waitFor(() => expect(document.activeElement).toBe(title)) // not Cancel: a key still held down would press it
    fireEvent.click(button('Cancel')); await act(async () => go())
    await waitFor(() => expect(document.activeElement).toBe(button('Choose photos')))
  })
  it('goes back to Add photos when more were added', async () => {
    const goa = await createTrip('Goa'); await autosave(deviceKey(goa), newBook('Goa', ''))
    render(<App />); fireEvent.click(await screen.findByRole('button', { name: 'Continue Goa' }))
    const add = await screen.findByRole('button', { name: 'Add photos' }), { f, go } = held('a.jpg')
    add.focus(); fireEvent.click(add)
    const input = document.querySelector<HTMLInputElement>('[data-testid="photos-input"]')!
    Object.defineProperty(input, 'files', { value: [f], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change')) })
    const d = await screen.findByRole('dialog', { name: 'Adding photos' })
    expect(d.contains(document.activeElement)).toBe(true)
    await act(async () => go()); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(button('Add photos'))
  })
  it('on Android photos can be added as files, which the gallery there does not show', async () => {
    const goa = await createTrip('Goa'); await autosave(deviceKey(goa), newBook('Goa', ''))
    for (const [ua, there] of [['Mozilla/5.0 (Linux; Android 16) Chrome/145 Mobile', true], ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', false]] as const) {
      Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true })
      try {
        render(<App />); fireEvent.click(await screen.findByRole('button', { name: 'Continue Goa' })); await screen.findByRole('button', { name: 'Add photos' })
        const files = screen.queryByRole('button', { name: 'Add from files' }); expect(!!files).toBe(there)
        const accepts = (b: HTMLElement) => { fireEvent.click(b); const all = document.querySelectorAll<HTMLInputElement>('[data-testid="photos-input"]'), i = all[all.length - 1]; return [i.accept, i.multiple] }
        expect(accepts(button('Add photos'))).toEqual(['image/*', true])
        if (files) expect(accepts(files)).toEqual(['image/*,application/octet-stream', true])
      } finally { cleanup(); Reflect.deleteProperty(navigator, 'userAgent') }
    }
  })
})
