// @vitest-environment happy-dom
// A trip that is open here and deleted in another tab, which this one finds out by a message, by looking, or on saving.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
const download = vi.hoisted(() => vi.fn())
vi.mock('../../src/platform/download', () => ({ downloadBlob: download }))
import { newBook } from '../../src/core/model'
import { autosave, loadAutosave, putUserSticker } from '../../src/platform/store'
import { createTrip, deleteTrip, deviceKey, putPhoto, type DeviceTrip } from '../../src/platform/trips'
import { addVersion } from '../../src/platform/versions'
import { App } from '../../src/ui/App'
import { dbs, reset, trouble } from './idb-maps'

class Channel extends EventTarget {
  static all = new Set<Channel>()
  name: string
  constructor(name: string) { super(); this.name = name; Channel.all.add(this) }
  postMessage(data: unknown) { for (const c of Channel.all) if (c !== this && c.name === this.name) c.dispatchEvent(new MessageEvent('message', { data })) }
  close() { Channel.all.delete(this) }
}
let goa: DeviceTrip
const book = () => ({ ...newBook('Goa', ''), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 3, takenAt: null }] })
beforeEach(async () => {
  reset(); download.mockReset(); Channel.all.clear(); vi.stubGlobal('BroadcastChannel', undefined); vi.stubGlobal('fetch', async () => new Response('[]'))
  goa = await createTrip('Goa')
  await putPhoto(goa.id, new File([new Uint8Array(3)], 'a.jpg'), { relPath: 'a.jpg', size: 3, type: 'image/jpeg', lastModified: 0 })
  await autosave(deviceKey(goa), book())
})
afterEach(() => { cleanup(); vi.useRealTimers() })
/** What another tab does to the stores this one shares with it. */
const elsewhere = () => { for (const d of dbs.values()) for (const k of [...d.keys()]) if (String(k).includes(goa.id)) d.delete(k) }
const left = () => [...dbs.values()].flatMap((d) => [...d.keys()].map(String)).filter((k) => k.includes(goa.id))
const button = (name: string) => screen.getByRole('button', { name })
const gone = () => screen.queryByRole('dialog', { name: '"Goa" was deleted' })
async function open() {
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Continue Goa' }))
  await screen.findByRole('button', { name: 'Your trips' })
  await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
}
const edit = async () => {
  fireEvent.click(button('Crew')); fireEvent.change(screen.getByRole('textbox', { name: 'New person name' }), { target: { value: 'Asha' } })
  fireEvent.click(button('Add person'))
  await act(async () => { await new Promise((ok) => setTimeout(ok, 1200)) })
}

describe('what is kept', () => {
  it('no draft, sticker or version of a trip another tab deleted comes back', async () => {
    const k = deviceKey(goa)
    elsewhere()
    await expect(autosave(k, book())).rejects.toMatchObject({ name: 'TripGone' })
    expect(left()).toEqual([])
    reset(); goa = await createTrip('Goa'); elsewhere()
    await expect(putUserSticker(deviceKey(goa), 's', new Blob(['x']))).rejects.toMatchObject({ name: 'TripGone' })
    expect(left()).toEqual([])
    reset(); goa = await createTrip('Goa'); elsewhere()
    expect(await addVersion({ folderKey: deviceKey(goa), reason: 'named', book: book() })).toEqual({ stored: false })
    expect([...dbs.get('travel-book-versions')?.values() ?? []]).toEqual([])
  })
  it('nor one written in the midst of the deleting', async () => {
    const k = deviceKey(goa), trips = dbs.get('travel-book-trips')!, real = trips.delete.bind(trips)
    // The other tab writes, and finds the trip still there, just before its record goes.
    trips.delete = (id) => { dbs.get('travel-book-autosave')!.set(k, { savedAt: '', book: book() }); return real(id) }
    await deleteTrip(goa.id)
    expect(left()).toEqual([])
  })
  it('a trip that cannot be looked up is not taken for deleted, and a folder is not looked up', async () => {
    trouble.unread = Array(5).fill('travel-book-trips')
    await autosave(deviceKey(goa), book()); expect(await loadAutosave(deviceKey(goa))).not.toBeNull()
    expect(trouble.unread).toHaveLength(4)
    await autosave('Goa|1|3', book()); expect(trouble.unread).toHaveLength(4)
  })
})

describe('the open trip', () => {
  it('says so at once when the other tab tells, and offers the book', async () => {
    vi.stubGlobal('BroadcastChannel', Channel)
    await open(); expect(gone()).toBeNull()
    const c = new Channel('travel-book-trips')
    await act(async () => c.postMessage('another')); expect(gone()).toBeNull()
    elsewhere(); await act(async () => c.postMessage(goa.id))
    const d = gone()!
    expect(d.textContent).toMatch(/deleted in another tab or window.*photos.*no longer in this browser.*Nothing you change here is kept/)
    expect(d.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(d, { key: 'Escape' }); expect(gone()).toBe(d)
    expect(within(d).getByRole('button', { name: 'Leave without the book' })).toBeTruthy()
    fireEvent.click(within(d).getByRole('button', { name: 'Download the book' }))
    await waitFor(() => expect(d.textContent).toContain('was downloaded'))
    expect(download.mock.calls[0][0]).toBe('travelbook.json')
    fireEvent.click(within(d).getByRole('button', { name: 'Your trips' }))
    expect(await screen.findByRole('button', { name: 'Choose photos' })).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    expect(left()).toEqual([])
  })
  it('deleting tells the other tabs, once it is done', async () => {
    vi.stubGlobal('BroadcastChannel', Channel)
    const c = new Channel('travel-book-trips'), heard: unknown[] = []
    c.addEventListener('message', (e) => heard.push([(e as MessageEvent).data, dbs.get('travel-book-trips')!.size]))
    trouble.undeletable = ['travel-book-trips']; await expect(deleteTrip(goa.id)).rejects.toBeTruthy(); expect(heard).toEqual([])
    await deleteTrip(goa.id); expect(heard).toEqual([[goa.id, 0]])
  })
  it('without such messages finds out when it comes to the front', async () => {
    for (const come of [() => window.dispatchEvent(new Event('focus')), () => document.dispatchEvent(new Event('visibilitychange'))]) {
      await open()
      await act(async () => { come(); await new Promise((ok) => setTimeout(ok, 20)) }); expect(gone()).toBeNull()
      elsewhere()
      await act(async () => { come(); await new Promise((ok) => setTimeout(ok, 20)) }); expect(gone()).not.toBeNull()
      cleanup(); reset(); goa = await createTrip('Goa'); await autosave(deviceKey(goa), book())
    }
  })
  it('or else when it saves, and brings nothing back', async () => {
    await open(); elsewhere(); await edit()
    expect(gone()).not.toBeNull(); expect(left()).toEqual([])
    fireEvent.click(button('Download the book')); await waitFor(() => expect(download).toHaveBeenCalled())
    expect(await (download.mock.calls[0][1] as Blob).text()).toContain('Asha')
    expect(left()).toEqual([])
  })
  it('or when photos are added to it', async () => {
    await open(); elsewhere()
    fireEvent.click(button('Add photos'))
    const input = document.querySelector<HTMLInputElement>('[data-testid="photos-input"]')!
    Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(9)], 'b.jpg', { type: 'image/jpeg' })], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change')); await new Promise((ok) => setTimeout(ok, 50)) })
    expect(gone()).not.toBeNull(); expect(screen.queryByTestId('copy-notice')).toBeNull()
  })
  it('or while they are being copied into it', async () => {
    await open()
    const slow = new File([new Uint8Array(9)], 'b.jpg', { type: 'image/jpeg' }), read = slow.slice.bind(slow)
    vi.spyOn(slow, 'slice').mockImplementation((...a) => { elsewhere(); return read(...a) }) // deleted as it is read
    fireEvent.click(button('Add photos'))
    const input = document.querySelector<HTMLInputElement>('[data-testid="photos-input"]')!
    Object.defineProperty(input, 'files', { value: [slow], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change')); await new Promise((ok) => setTimeout(ok, 100)) })
    expect(gone()).not.toBeNull(); expect(screen.queryByRole('dialog', { name: 'Adding photos' })).toBeNull(); expect(left()).toEqual([])
  })
  it('one that is still there is kept as ever', async () => {
    await open(); await edit()
    expect(gone()).toBeNull(); expect((await loadAutosave(deviceKey(goa)))!.book.crew[0].name).toBe('Asha')
  })
  it('one deleted while the list was on screen is not opened as an empty book', async () => {
    render(<App />)
    const go = await screen.findByRole('button', { name: 'Continue Goa' })
    elsewhere(); fireEvent.click(go)
    expect((await screen.findByRole('alert')).textContent).toBe('"Goa" was deleted in another tab or window.')
    expect(screen.queryByRole('listitem', { name: 'Goa' })).toBeNull(); expect(left()).toEqual([])
  })
})

it('back from a reload, a trip deleted meanwhile is not passed over in silence', async () => {
  elsewhere(); sessionStorage.setItem('travel-book-back', JSON.stringify({ key: deviceKey(goa), trip: goa.id }))
  render(<App />)
  expect((await screen.findByRole('alert')).textContent).toBe('The trip that was open here was deleted in another tab or window.')
})
it('leaving with an edit that can go nowhere asks nothing under the dialog that says so', async () => {
  await open(); fireEvent.click(button('Crew'))
  fireEvent.change(screen.getByRole('textbox', { name: 'New person name' }), { target: { value: 'Asha' } }); fireEvent.click(button('Add person'))
  elsewhere(); fireEvent.click(button('Your trips'))
  await waitFor(() => expect(gone()).not.toBeNull()); await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
  expect(screen.queryByRole('alertdialog')).toBeNull(); expect(gone()!.contains(document.activeElement)).toBe(true)
})
