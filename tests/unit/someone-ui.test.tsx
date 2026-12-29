// @vitest-environment happy-dom
// Adding a friend's photos to a trip folder, over a made-up drive, or to a trip kept in the browser: the dialog, what the book notes, and the row of people.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook, type Book } from '../../src/core/model'
import { parseProject, toJson } from '../../src/core/serialize'
import { copyPhotos } from '../../src/platform/copyPhotos'
import { createTrip, deleteTrip, getTrip, type DeviceTrip } from '../../src/platform/trips'
import * as trips from '../../src/platform/trips'
import { cacheThumb, thumbKey } from '../../src/platform/store'
import { App } from '../../src/ui/App'
import { Disk } from '../fixtures/disk'
import { dbs, del, reset, trouble } from './idb-maps'

let held = false
let next: (() => Promise<unknown>)[] = []
beforeEach(() => {
  reset(); held = false; next = []
  vi.stubGlobal('fetch', async () => new Response('[]'))
  ;(window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi.fn(() => next.shift()!())
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (_n: string, _o: object, run: (l: object | null) => unknown) => run(held ? null : {}) } })
})
afterEach(() => { cleanup(); Reflect.deleteProperty(window, 'showDirectoryPicker'); Reflect.deleteProperty(navigator, 'locks'); vi.restoreAllMocks() })

const day = (n: number, t = '101500') => `IMG_202411${String(n).padStart(2, '0')}_${t}.jpg`
const pick = (d: Disk, name: string) => next.push(async () => d.handle(name))
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
const dialog = () => screen.getByTestId('someone')
const drafts = () => [...dbs.values()].flatMap((d) => [...d.values()]).map((v) => (v as { book?: Book })?.book).filter((b): b is Book => !!b?.photos)
async function openTrip(trip: Disk) {
  pick(trip, 'Goa 2024')
  fireEvent.click(await screen.findByRole('button', { name: 'Open trip folder' }))
  await waitFor(() => expect(screen.getByTestId('status').dataset.phase).toBe('done'))
}
async function ask(name: string, friend?: Disk) {
  await waitFor(() => expect(button("Add someone's photos").disabled).toBe(false))
  fireEvent.click(button("Add someone's photos"))
  fireEvent.change(within(dialog()).getByLabelText('Whose photos are they?'), { target: { value: name } })
  if (friend) { pick(friend, 'phone'); fireEvent.click(within(dialog()).getByRole('button', { name: `Choose ${name}'s folder` })) }
}
const notice = async () => (await screen.findByTestId('someone-notice')).textContent!
const people = () => within(screen.getByTestId('people')).getAllByRole('button').map((b) => b.textContent)

describe('adding someone\'s photos', () => {
  it('says what is there, copies it, and shows it under the name', async () => {
    const trip = new Disk({ [day(5)]: 'mine 5', [day(6)]: 'mine 6' })
    const friend = new Disk({ [`DCIM/${day(5, '120000')}`]: 'his 5', [`DCIM/${day(20)}`]: 'his 20', 'beach.jpg': 'no day', 'same.jpg': 'mine 6' })
    render(<App />)
    await openTrip(trip)
    await ask('Ravi', friend)
    await within(dialog()).findByText(/Ravi's folder has 4 photos/)
    expect(dialog().textContent).toContain('1 is in your trip already. 1 is from the days of your trip (5 to 6 Nov, and a day before and after). 1 has no date.')
    expect(dialog().textContent).toContain('They are copied into "Goa 2024/Ravi" (0 KB)')
    expect(Object.keys(await trip.all())).toHaveLength(2)
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Also the 1 without a date' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Copy the 2' }))
    expect(await notice()).toContain('2 photos from Ravi. 1 was there already. None are picked yet.')
    expect(Object.keys(await trip.all()).sort()).toEqual([day(5), day(6), `Ravi/DCIM/${day(5, '120000')}`, 'Ravi/beach.jpg'])
    expect(people()).toEqual(['Everyone 4', 'Ravi 2', 'No name 2', 'Change names'])
    // The button is out of use while the new photos are read, so the words get the focus.
    expect(document.activeElement?.textContent).toContain('2 photos from Ravi.')
    fireEvent.click(button(/^Ravi 2$/))
    expect(screen.getByRole('button', { name: `Ravi/DCIM/${day(5, '120000')}, from Ravi, date from the file name, not picked` })).toBeTruthy()
    expect(screen.queryByRole('button', { name: new RegExp(`^${day(6)}`) })).toBeNull()
    await waitFor(() => expect(drafts().filter((b) => b.photos.length === 4 && b.folders?.[0].name === 'Ravi')).not.toEqual([]), { timeout: 3000 })
    await waitFor(() => expect(button('Pick the best again').disabled).toBe(false))
    fireEvent.click(button('Pick the best again'))
    expect(await notice()).toContain('Picked again')
  })
  it('the name is kept before the first photo, and goes again when nothing came', async () => {
    const trip = new Disk({ [day(5)]: 'mine' }), friend = new Disk({ [day(5, '1200')]: 'x', [day(5, '120000')]: 'his' })
    render(<App />)
    await openTrip(trip)
    let named: unknown = 'not asked'
    trip.before = (s) => { if (s === 'open') { named ??= 0; if (named === 'not asked') named = drafts().at(-1)?.folders; throw new DOMException('', 'QuotaExceededError') } }
    await ask('Ravi', friend)
    fireEvent.click(await within(dialog()).findByRole('button', { name: /^Copy the/ }))
    expect(await notice()).toContain('No photos of Ravi were added. Then there was no more room on the disk.')
    expect(named).toEqual([{ path: 'Ravi/', name: 'Ravi' }])
    expect(screen.queryByTestId('people')).toBeNull()
    expect(trip.dirs()).toEqual([])
    expect(screen.queryByRole('button', { name: 'Pick the best again' })).toBeNull()
  })
  it('stops when asked, keeps what came, and the same folder brings the rest', async () => {
    const trip = new Disk({ [day(5)]: 'mine' }), friend = new Disk(Object.fromEntries([1, 2, 3, 4].map((n) => [day(5, `12000${n}`), `his ${n}`])))
    render(<App />)
    await openTrip(trip)
    await ask('Ravi', friend)
    let closed = 0
    trip.before = async (s) => { if (s === 'close' && ++closed === 2) fireEvent.click(within(dialog()).getByRole('button', { name: 'Stop' })) }
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the 4' }))
    expect(await notice()).toContain('2 photos from Ravi before you stopped.')
    trip.before = () => {}
    await ask('ravi')
    expect(dialog().textContent).toContain("Add to Ravi's photos?")
    pick(friend, 'phone')
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Ravi's folder" }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the 2' }))
    expect(await notice()).toContain('2 photos from Ravi. 2 were there already.')
    expect(Object.keys(await trip.all()).filter((p) => p.startsWith('Ravi/'))).toHaveLength(4)
    await ask('Ravi', friend)
    expect((await within(dialog()).findByText(/All 4 photos of that folder are in your trip already/)).textContent).toContain('Nothing was added.')
  })
  it('another window is adding: said, and no name stays', async () => {
    render(<App />)
    await openTrip(new Disk({ [day(5)]: 'mine' }))
    await ask('Ravi', new Disk({ [day(5, '120000')]: 'his' }))
    const go = await within(dialog()).findByRole('button', { name: 'Copy the photo' })
    held = true
    fireEvent.click(go)
    await within(dialog()).findByText(/Photos are being added to a trip already, perhaps in another window/)
    expect(screen.queryByTestId('people')).toBeNull()
  })
  it('a folder of that name that came since is not written into', async () => {
    const trip = new Disk({ [day(5)]: 'mine' })
    render(<App />)
    await openTrip(trip)
    await ask('Ravi', new Disk({ [day(5, '120000')]: 'his' }))
    const go = await within(dialog()).findByRole('button', { name: 'Copy the photo' })
    trip.put('RAVI/notes.txt', 'theirs')
    fireEvent.click(go)
    await within(dialog()).findByText(/"Goa 2024\/Ravi 2"/)
    expect(Object.keys(await trip.all())).toHaveLength(2)
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Copy the photo' }))
    await notice()
    expect(Object.keys(await trip.all())).toContain(`Ravi 2/${day(5, '120000')}`)
  })
  it('what was found is what the heading that has the focus is described by', async () => {
    render(<App />)
    await openTrip(new Disk({ [day(5)]: 'mine' }))
    await ask('Ravi', new Disk({ [day(5, '120000')]: 'his', 'IMG_20210303_101500.jpg': 'old' }))
    await within(dialog()).findByText(/Ravi's folder has 2 photos/)
    // The focus moves just after the words are there.
    await waitFor(() => expect(document.activeElement!.textContent).toBe("Ravi's photos"))
    const by = document.getElementById(document.activeElement!.getAttribute('aria-describedby')!)!
    expect(by.textContent).toMatch(/Ravi's folder has 2 photos.*They are copied into "Goa 2024\/Ravi"/)
  })
  it('a second press of a quick double one does not stop the copying', async () => {
    const trip = new Disk({ [day(5)]: 'mine' }), friend = new Disk(Object.fromEntries([1, 2, 3].map((n) => [day(5, `12000${n}`), `his ${n}`])))
    render(<App />)
    await openTrip(trip)
    await ask('Ravi', friend)
    const go = await within(dialog()).findByRole('button', { name: 'Copy the 3' })
    let second: HTMLElement | null = null
    trip.before = async (s) => { if (s === 'close' && !second) { second = within(dialog()).getByRole('button', { name: 'Stop' }); const at = { detail: 2, clientX: 101, clientY: 100 }; fireEvent.mouseDown(second, at); fireEvent.mouseUp(second, at); fireEvent.click(second, at) } }
    fireEvent.click(go, { detail: 1, clientX: 100, clientY: 100 })
    expect(await notice()).toContain('3 photos from Ravi. None are picked yet.')
    expect(second).not.toBeNull()
  })
  it('a folder whose name the app cannot write to: said before anything is looked at', async () => {
    const trip = new Disk({ [day(5)]: 'mine', [`Ravi: phone/${day(6)}`]: 'his' })
    render(<App />)
    await openTrip(trip)
    await waitFor(() => expect(button("Add someone's photos").disabled).toBe(false))
    fireEvent.click(button("Add someone's photos"))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Say whose photos are in Ravi: phone' }))
    fireEvent.change(within(dialog()).getByLabelText(/^Whose photos are in/), { target: { value: 'Ravi' } })
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Use this name' }))
    fireEvent.change(within(dialog()).getByLabelText('Whose photos are they?'), { target: { value: 'Ravi' } })
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Ravi's folder" }))
    expect(within(dialog()).getByRole('alert').textContent).toBe('The app can\'t add photos to "Ravi: phone", as not every computer takes that name for a folder. Give the folder a plain name, such as "Ravi phone", and open the trip again. Its photos stay Ravi\'s.')
    expect(dialog().textContent).not.toContain('They go into the same folder')
    expect((window as unknown as { showDirectoryPicker: { mock: { calls: unknown[] } } }).showDirectoryPicker.mock.calls).toHaveLength(1)
  })
  it('on a drive that takes accents apart they are his, at once and the next day', async () => {
    const trip = new Disk({ [day(5)]: 'mine' }); trip.apart = true
    render(<App />)
    await openTrip(trip)
    await ask('Jos\u00e9', new Disk({ [day(5, '120000')]: 'his', [day(6)]: 'his too' }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the 2' }))
    expect(await notice()).toContain('2 photos from Jos\u00e9.')
    expect(people()).toEqual(['Everyone 3', 'Jos\u00e9 2', 'No name 1', 'Change names'])
    fireEvent.click(button('Change names'))
    expect(within(dialog()).getAllByTestId('trip-folder').map((r) => r.querySelector('span')!.textContent)).toEqual(['Jos\u00e9, 2 photos'])
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(drafts().filter((b) => b.photos.length === 3)).not.toEqual([]), { timeout: 3000 })
    cleanup()
    pick(trip, 'Goa 2024')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open trip folder' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue where you left off' }))
    await screen.findByTestId('people')
    expect(people()).toEqual(['Everyone 3', 'Jos\u00e9 2', 'No name 1', 'Change names'])
  })
  it('cut off in a trip without photos of its own, the name is there at the next opening', async () => {
    const trip = new Disk({ 'notes.txt': 'x' }), friend = new Disk({ [day(5, '110000')]: 'a', [day(5, '120000')]: 'bb', [day(5, '130000')]: 'ccc' })
    render(<App />)
    await openTrip(trip)
    let n = 0, free = () => {}
    trip.before = (s) => (s === 'open' && ++n === 3 ? new Promise((_r, no) => { free = () => no(new DOMException('', 'AbortError')) }) : undefined) // the computer stops here
    await ask('Ravi', friend)
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy all 3' }))
    await waitFor(() => expect(n).toBe(3))
    const files = await trip.all(), kept = new Map([...dbs].map(([k, m]) => [k, new Map(m)]))
    cleanup(); reset(); for (const [k, m] of kept) dbs.set(k, m)
    free()
    const again = new Disk(files)
    pick(again, 'Goa 2024')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open trip folder' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue where you left off' }))
    await screen.findByRole('navigation', { name: 'Book steps' }) // the photos can all be read before the book is there
    await waitFor(() => expect(screen.getByTestId('status').dataset.phase).toBe('done'))
    expect(people().slice(0, 2)).toEqual(['Everyone 2', 'Ravi 2'])
    await ask('Ravi', friend)
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the photo' }))
    await notice()
    expect(Object.keys(await again.all()).filter((p) => p.endsWith('.jpg')).every((p) => p.startsWith('Ravi/'))).toBe(true)
  })
  it('the first photos of a trip can be a friend\'s', async () => {
    const trip = new Disk({ 'notes.txt': 'x' })
    render(<App />)
    await openTrip(trip)
    await ask('Meera', new Disk({ [day(5)]: 'a', [day(25)]: 'b' }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy all 2' }))
    expect(await notice()).toContain('2 photos from Meera.')
  })
  it('asks for a name first, and offers the crew\'s', async () => {
    const book = { ...parseProject(toJson((await import('../../src/core/model')).newBook('Goa', 'A'))).book, crew: [{ id: 'c1', name: 'Meera' }] }
    const trip = new Disk({ [day(5)]: 'mine', 'travelbook.json': toJson(book) })
    render(<App />)
    pick(trip, 'Goa 2024')
    fireEvent.click(await screen.findByRole('button', { name: 'Open trip folder' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue where you left off' }))
    await screen.findByRole('navigation', { name: 'Book steps' }) // the photos can all be read before the book is there
    await waitFor(() => expect(screen.getByTestId('status').dataset.phase).toBe('done'))
    await ask('')
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Choose their folder' }))
    expect(within(dialog()).getByRole('alert').textContent).toBe('Say whose photos they are first.')
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Meera' }))
    expect(within(dialog()).getByRole('button', { name: "Choose Meera's folder" })).toBeTruthy()
  })
})

describe('folders that are in the trip already', () => {
  const trip = () => new Disk({ [day(5)]: 'mine', [`Ravi/${day(5, '120000')}`]: 'his', [`Ravi/${day(6)}`]: 'his too', [`DCIM/${day(6, '130000')}`]: 'x' })
  /** A folder of the trip itself, as the chooser gives it. */
  const inside = (d: Disk, name: string) => next.push(() => d.handle('Goa 2024').getDirectoryHandle(name))
  it('one that is chosen is offered as it is', async () => {
    const d = trip()
    render(<App />)
    await openTrip(d)
    await ask('Ravi')
    inside(d, 'Ravi')
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Ravi's folder" }))
    await within(dialog()).findByText(/Show its 2 photos as Ravi's\?/)
    fireEvent.click(within(dialog()).getByRole('button', { name: "Show as Ravi's" }))
    expect(await notice()).toContain("2 photos are shown as Ravi's.")
    expect(people()).toEqual(['Everyone 4', 'Ravi 2', 'No name 2', 'Change names'])
    await ask('Meera')
    inside(d, 'Ravi')
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Meera's folder" }))
    await within(dialog()).findByText("This folder is already in your trip, and its photos are shown as Ravi's.")
  })
  it('one inside the folder of the person whose name was typed', async () => {
    const d = new Disk({ [day(5)]: 'mine', [`Ravi/DCIM/${day(6)}`]: 'his' })
    render(<App />)
    await openTrip(d)
    await ask('Ravi')
    inside(d, 'Ravi')
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Ravi's folder" }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: "Show as Ravi's" }))
    await ask('Ravi')
    next.push(async () => (await d.handle('Goa 2024').getDirectoryHandle('Ravi')).getDirectoryHandle('DCIM'))
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Ravi's folder" }))
    await within(dialog()).findByText("This folder is already in your trip, and its photos are shown as Ravi's.")
  })
  it('"Change names" starts at the folders, and gets the focus back', async () => {
    render(<App />)
    await openTrip(trip())
    await waitFor(() => expect(button("Add someone's photos").disabled).toBe(false))
    fireEvent.click(button("Add someone's photos"))
    expect(document.activeElement).toBe(dialog())
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Say whose photos are in Ravi' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Use this name' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }))
    expect(document.activeElement).toBe(button("Add someone's photos"))
    fireEvent.click(button('Change names'))
    expect(document.activeElement).toBe(within(dialog()).getByRole('heading', { name: 'Folders in your trip' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.activeElement).toBe(button('Change names'))
    // With the last name the row goes, and that button with it.
    fireEvent.click(button('Change names'))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Change the name Ravi' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Take the name away' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }))
    expect(document.activeElement).toBe(button("Add someone's photos"))
  })
  it('says when a name moves photos to another day', async () => {
    // The chat photo has its day from between those of Ravi's camera, until they are known as his.
    render(<App />)
    await openTrip(new Disk({ [day(5)]: 'mine', 'IMG-20241107-WA0001.jpg': 'sent', [`Ravi/${day(8)}`]: 'his' }))
    await waitFor(() => expect(button("Add someone's photos").disabled).toBe(false))
    fireEvent.click(button("Add someone's photos"))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Say whose photos are in Ravi' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Use this name' }))
    expect(dialog().textContent).toContain('The photos in "Ravi" are shown as Ravi\'s. 1 photo is on another day now, or has none.')
  })
  it('taking a name away blames no clock where none was corrected', async () => {
    render(<App />)
    await openTrip(new Disk({ [day(5)]: 'mine', 'IMG-20241107-WA0001.jpg': 'sent', 'IMG-20241107-WA0002.jpg': 'sent too', [`Ravi/${day(8)}`]: 'his' }))
    await waitFor(() => expect(button("Add someone's photos").disabled).toBe(false))
    fireEvent.click(button("Add someone's photos"))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Say whose photos are in Ravi' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Use this name' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Change the name Ravi' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Take the name away' }))
    const asked = within(dialog()).getByRole('group', { name: /Take the name away\?/ })
    expect(asked.textContent).toContain('Without the name, 2 photos move to another day or get one. The photos stay. Take the name away?')
    fireEvent.click(within(asked).getByRole('button', { name: 'Take it away' }))
    expect(dialog().textContent).toContain("Ravi's name is taken away. The photos stay. 2 photos moved to another day or got one.")
  })
  it('the trip folder itself, and one that holds it', async () => {
    const d = new Disk({ [`Goa/${day(5)}`]: 'mine' })
    next.push(() => d.handle('Photos').getDirectoryHandle('Goa'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open trip folder' }))
    await waitFor(() => expect(screen.getByTestId('status').dataset.phase).toBe('done'))
    await ask('Ravi')
    next.push(() => d.handle('Photos').getDirectoryHandle('Goa'))
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Ravi's folder" }))
    await within(dialog()).findByText(/That is the folder of this trip itself/)
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Choose another folder' }))
    pick(d, 'Photos')
    fireEvent.click(within(dialog()).getByRole('button', { name: "Choose Ravi's folder" }))
    await within(dialog()).findByText(/The folder of this trip is inside that one/)
  })
  it('are listed, named, called otherwise, and lose the name again', async () => {
    render(<App />)
    await openTrip(trip())
    await waitFor(() => expect(button("Add someone's photos").disabled).toBe(false))
    fireEvent.click(button("Add someone's photos"))
    const rows = () => within(dialog()).getAllByTestId('trip-folder').map((r) => r.querySelector('span')!.textContent)
    expect(rows()).toEqual(['DCIM, 1 photo', 'Ravi, 2 photos'])
    const type = (v: string) => { fireEvent.change(within(dialog()).getByLabelText(/^Whose photos are in/), { target: { value: v } }); fireEvent.click(within(dialog()).getByRole('button', { name: 'Use this name' })) }
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Say whose photos are in Ravi' }))
    type('Ravi')
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Say whose photos are in DCIM' }))
    type('ravi')
    expect(within(dialog()).getByRole('alert').textContent).toBe('Ravi\'s photos are in "Ravi". Choose another name.')
    type('Meera')
    expect(rows()).toEqual(['Meera (DCIM), 1 photo', 'Ravi, 2 photos'])
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Change the name Meera' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Change the name Ravi' }))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Take the name away' }))
    expect(rows()).toEqual(['Meera (DCIM), 1 photo', 'Ravi, 2 photos'])
    expect(dialog().textContent).toContain("Ravi's name is taken away. The photos stay.")
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }))
    expect(people()).toEqual(['Everyone 4', 'Meera 1', 'No name 3', 'Change names'])
  })
  it('a trip that can only be read says how to do it by hand', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: "Can't choose your folder? Open it read-only" }))
    const input = document.querySelector<HTMLInputElement>('input[type=file][webkitdirectory]') ?? Array.from(document.querySelectorAll<HTMLInputElement>('input[type=file]')).at(-1)!
    const file = new File(['x'], day(5)); Object.defineProperty(file, 'webkitRelativePath', { value: `Goa 2024/Ravi/${day(5)}` })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change')) })
    await waitFor(() => expect(button("Add someone's photos").disabled).toBe(false))
    fireEvent.click(button("Add someone's photos"))
    expect(dialog().textContent).toContain('into "Goa 2024"')
    expect(within(dialog()).queryByLabelText('Whose photos are they?')).toBeNull()
    expect(within(dialog()).getByRole('button', { name: 'Say whose photos are in Ravi' })).toBeTruthy()
  })
})

describe('"Pick the best again" in a book from before decisions were noted', () => {
  const names = Array.from({ length: 12 }, (_, i) => day(5, `${10 + i}0000`)), files = Object.fromEntries(names.map((n, i) => [n, 'mine ' + 'x'.repeat(i)]))
  const hash = (i: number) => BigInt.asUintN(64, 0x9e3779b97f4a7c15n * BigInt(i + 1)).toString(16).padStart(16, '0')
  let disk: Disk
  async function old(picks: string[], friend: string, meanwhile = () => {}, press = true) {
    const his = `Ravi/${friend}`, all = { ...files, [his]: 'a' }
    for (const [i, n] of Object.keys(all).entries()) await cacheThumb(thumbKey('Goa 2024', { relPath: n, size: all[n].length }), { id: n, dataUrl: 'data:,t', width: 100, height: 75, features: { sharpness: 100 + i * 200, meanLuma: 110, clipped: 0, dhash: hash(i), isScreenshot: false } })
    const book: Book = { ...newBook('Goa', 'A'), photos: names.map((n) => ({ id: n, relPath: n, size: files[n].length, takenAt: null })), picks }
    disk = new Disk({ ...files, 'travelbook.json': toJson(book) })
    await openOld()
    expect(document.body.textContent).toContain('in an earlier version of the app')
    await ask('Ravi', new Disk({ [friend]: 'a' }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the photo' }))
    await notice()
    await waitFor(() => expect(button('Pick the best again').disabled).toBe(false))
    meanwhile()
    if (!press) return ''
    fireEvent.click(button('Pick the best again'))
    return (await notice()).replace(/\s+/g, ' ')
  }
  async function openOld() {
    pick(disk, 'Goa 2024')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open trip folder' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue where you left off' }))
    await screen.findByRole('navigation', { name: 'Book steps' }) // the photos can all be read before the book is there
    await waitFor(() => expect(screen.getByTestId('status').dataset.phase).toBe('done'))
  }
  /** The next day, with a photo of Meera's that is better than any. */
  async function nextDay(ready: (b: Book) => boolean) {
    await waitFor(() => expect(drafts().some(ready)).toBe(true), { timeout: 3000 })
    cleanup()
    await openOld()
    await cacheThumb(thumbKey('Goa 2024', { relPath: `Meera/${day(5, '093000')}`, size: 2 }), { id: 'm', dataUrl: 'data:,t', width: 100, height: 75, features: { sharpness: 9000, meanLuma: 110, clipped: 0, dhash: hash(40), isScreenshot: false } })
    await ask('Meera', new Disk({ [day(5, '093000')]: 'mm' }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the photo' }))
    await notice()
    await waitFor(() => expect(button('Pick the best again').disabled).toBe(false))
    fireEvent.click(button('Pick the best again'))
    return notice()
  }
  const picked = () => [...names, ...[5, 6].map((d) => `Ravi/${day(d, '090000')}`)].filter((n) => screen.queryByRole('button', { name: new RegExp(`^${n.replace('.', '\\.')}.*, picked$`) }))
  it('keeps the picks there are, and adds to them', async () => {
    const text = await old(names.slice(0, 3), day(6, '090000'))
    expect(picked()).toEqual([...names.slice(0, 3), `Ravi/${day(6, '090000')}`])
    expect(text).toContain('Picked again: all your picks stayed, and the best photos were added where a day has room.')
    expect(document.body.textContent).toContain('in an earlier version of the app')
  })
  it('says so when no day had room', async () => {
    expect(await old(names.slice(0, 3), day(5, '090000'))).toContain('No day has room for more, so your picks stayed as they are. To add a photo, press it.')
    expect(picked()).toEqual(names.slice(0, 3))
  })
  const slide = () => { fireEvent.change(screen.getByRole('slider', { name: /Photos per day/ }), { target: { value: '4' } }); expect(picked()).not.toEqual(expect.arrayContaining(names.slice(0, 3))) }
  it('also after the slider was moved and that was undone', async () => {
    await old(names.slice(0, 3), day(6, '090000'), () => { slide(); fireEvent.click(button('Undo')); expect(picked()).toEqual(names.slice(0, 3)) })
    expect(picked()).toEqual([...names.slice(0, 3), `Ravi/${day(6, '090000')}`])
  })
  it('and one that was pressed since stays with them', async () => {
    await old(names.slice(0, 3), day(6, '090000'), () => fireEvent.click(button(new RegExp(`^${names[5]}`))))
    expect(picked()).toEqual([...names.slice(0, 3), names[5], `Ravi/${day(6, '090000')}`])
  })
  const his = day(6, '090000')
  it('keeps them also when something was decided and the trip opened again', async () => {
    await old(names.slice(0, 3), his, () => fireEvent.click(button(new RegExp(`^Ravi/${his}`))), false)
    const text = await nextDay((b) => b.photos.some((p) => p.decided))
    expect(picked()).toEqual([...names.slice(0, 3), `Ravi/${his}`])
    expect(text).toContain('your picks stayed')
  })
  it('keeps them also when it was pressed, something decided, and the trip opened again', async () => {
    await old(names.slice(0, 3), his)
    fireEvent.click(button(new RegExp(`^${names[5]}`)))
    await nextDay((b) => b.photos.some((p) => p.decided))
    expect(picked()).toEqual(expect.arrayContaining([...names.slice(0, 3), names[5]]))
  })
  it('one Undo takes back the first decision and what was noted with it', async () => {
    let before: Book | undefined
    await old(names.slice(0, 3), his, () => {}, false)
    await waitFor(() => expect(drafts().some((b) => b.photos.length === 13)).toBe(true), { timeout: 3000 })
    before = drafts().find((b) => b.photos.length === 13)
    fireEvent.click(button(new RegExp(`^${names[5]}`)))
    await waitFor(() => expect(drafts().some((b) => b.photos.some((p) => p.unsure))).toBe(true), { timeout: 3000 })
    fireEvent.click(button('Undo'))
    expect(button('Undo').disabled).toBe(true)
    await waitFor(() => expect(drafts().some((b) => toJson(b) === toJson(before!))).toBe(true), { timeout: 3000 })
  })
  it('keeps those of such a version restored into a book that has none', async () => {
    const mine = names.slice(0, 3), all = { ...files, [`Ravi/${his}`]: 'a' }
    for (const [i, n] of Object.keys(all).entries()) await cacheThumb(thumbKey('Goa 2024', { relPath: n, size: all[n].length }), { id: n, dataUrl: 'data:,t', width: 100, height: 75, features: { sharpness: 100 + i * 200, meanLuma: 110, clipped: 0, dhash: hash(i), isScreenshot: false } })
    const now: Book = { ...newBook('Goa', 'A'), photos: names.map((n) => ({ id: n, relPath: n, size: files[n].length, takenAt: null })), picks: [names[11]] }
    disk = new Disk({ ...files, 'travelbook.json': toJson({ ...now, photos: now.photos.map((p, i) => (i === 11 ? { ...p, decided: true as const } : p)) }), 'versions/travelbook 2026-12-21 094100.json': toJson({ ...now, picks: mine }) })
    await openOld()
    expect(document.body.textContent).not.toContain('in an earlier version of the app')
    fireEvent.click(button('Versions'))
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(picked()).toEqual(mine))
    expect(document.body.textContent).toContain('in an earlier version of the app')
    await ask('Ravi', new Disk({ [his]: 'a' }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the photo' }))
    await notice()
    await waitFor(() => expect(button('Pick the best again').disabled).toBe(false))
    fireEvent.click(button('Pick the best again'))
    expect(await notice()).toContain('your picks stayed')
    expect(picked()).toEqual([...mine, `Ravi/${his}`])
  })
  it('once the slider has picked, its picks are the app\'s', async () => {
    expect(await old(names.slice(0, 3), day(6, '090000'), slide)).toContain('What you chose yourself stayed.')
  })
})

describe('names when a trip is opened again', () => {
  const book = async (files: Record<string, string>, over: Partial<Book> = {}) => {
    const { newBook } = await import('../../src/core/model')
    return toJson({ ...newBook('Goa', 'A'), folders: [{ path: 'Ravi/', name: 'Ravi' }], photos: Object.entries(files).map(([p, d]) => ({ id: p, relPath: p, size: d.length, takenAt: null })), ...over })
  }
  async function reopen(files: Record<string, string>, json: string, how = 'Continue where you left off') {
    pick(new Disk({ ...files, 'travelbook.json': json }), 'Goa 2024')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open trip folder' }))
    fireEvent.click(await screen.findByRole('button', { name: how }))
    if (how === 'Start fresh') fireEvent.click(screen.getByRole('button', { name: 'Discard and start fresh' }))
    await screen.findByRole('navigation', { name: 'Book steps' })
  }
  const was = { [day(5)]: 'mine', 'Ravi/one.jpg': 'his one', 'Ravi/two.jpg': 'his other one' }
  it('follow a folder that was renamed', async () => {
    await reopen({ [day(5)]: 'mine', 'Ravi phone/one.jpg': 'his one', 'Ravi phone/two.jpg': 'his other one' }, await book(was))
    expect(people().slice(0, 2)).toEqual(['Everyone 3', 'Ravi 2'])
  })
  it('say when none of theirs were found, and that an empty one is there', async () => {
    await reopen({ [day(5)]: 'mine', 'Ravi/one.jpg': '' }, await book(was))
    expect(screen.getByTestId('relink-summary').textContent).toContain('No photos of Ravi were found.')
    expect(screen.getByText('Ravi/one.jpg: It is empty.')).toBeTruthy()
  })
  it('taken away with a clock correction: said, but not of another\'s', async () => {
    const files = { [day(5)]: 'mine', 'IMG-20241107-WA0001.jpg': 'sent', [`Ravi/${day(8)}`]: 'his' }
    for (const [camera, words] of [['Ravi/Pixel 7', "The clock correction of Ravi's camera goes with the name, so 1 photo moves to another day."], ['Pixel 7', 'Without the name, 1 photo moves to another day or gets one.']]) {
      await reopen(files, await book(files, { cameraOffsetsMin: { [camera]: 60 } }))
      await waitFor(() => expect(button('Change names').disabled).toBe(false))
      fireEvent.click(button('Change names'))
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Change the name Ravi' }))
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Take the name away' }))
      expect(dialog().textContent).toContain(`${words} The photos stay. Take the name away?`)
      cleanup()
    }
  })
  it('stay when a book is started afresh, if they have photos', async () => {
    await reopen(was, await book(was, { folders: [{ path: 'Ravi/', name: 'Ravi' }, { path: 'Meera/', name: 'Meera' }] }), 'Start fresh')
    expect(people()).toEqual(['Everyone 3', 'Ravi 2', 'No name 1', 'Change names'])
  })
})

describe('a trip kept in the browser', () => {
  const jpg = (name: string, data: string) => new File([data], name, { type: 'image/jpeg' })
  const kept = async (t: DeviceTrip) => (await getTrip(t.id))!.photos.map((p) => p.relPath)
  async function openKept(...files: File[]): Promise<DeviceTrip> {
    // Its locks are asked for without options.
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (_n: string, a: unknown, b?: unknown) => ((b ?? a) as (l: object) => unknown)({}) } })
    const t = await createTrip('Goa 2024')
    await copyPhotos(t, files)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue Goa 2024' }))
    await waitFor(() => expect(screen.getByTestId('status').dataset.phase).toBe('done'))
    return t
  }
  async function choose(name: string, files: File[]) {
    fireEvent.click(within(dialog()).getByRole('button', { name }))
    const input = document.querySelector<HTMLInputElement>('[data-testid="photos-input"]')!
    Object.defineProperty(input, 'files', { value: files, configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change')) })
  }
  const folder = (friend: Disk, name = 'Ravi') => { pick(friend, 'phone'); fireEvent.click(within(dialog()).getByRole('button', { name: `Choose ${name}'s folder` })) }

  it('keeps chosen photos below a folder of theirs, and shows them under the name', async () => {
    const t = await openKept(jpg(day(5), 'mine'), jpg(day(6), 'mine 6'))
    await ask('Ravi')
    await choose("Choose Ravi's photos", [jpg(day(5), 'his'), jpg('again.jpg', 'mine 6'), new File(['v'], 'v.mp4', { type: 'video/mp4' })])
    expect(await notice()).toContain('1 photo from Ravi. 1 was there already. 1 video left out: v.mp4. It is not picked yet.')
    expect(await kept(t)).toEqual([day(5), day(6), `Ravi/${day(5)}`])
    expect(people()).toEqual(['Everyone 3', 'Ravi 1', 'No name 2', 'Change names'])
    await waitFor(() => expect(drafts().filter((b) => b.photos.length === 3 && b.folders?.[0].path === 'Ravi/')).not.toEqual([]), { timeout: 3000 })
    await ask('ravi')
    expect(dialog().textContent).toContain("Add to Ravi's photos?")
    await choose("Choose Ravi's photos", [jpg(day(5), 'his other')])
    await waitFor(async () => expect(await kept(t)).toContain(`Ravi/${day(5).replace('.jpg', ' (2).jpg')}`))
  })
  it('a folder is looked at first, and hidden files stay out', async () => {
    const t = await openKept(jpg(day(5), 'mine'))
    await ask('Ravi')
    folder(new Disk({ [`DCIM/${day(5, '120000')}`]: 'his', [`DCIM/${day(20)}`]: 'far', 'DCIM/.trashed-1.jpg': 'gone', 'same.jpg': 'mine' }))
    await within(dialog()).findByText(/Ravi's folder has 3 photos/)
    expect(dialog().textContent).toContain("They are copied into this browser (0 KB), beside the other photos of this trip. Ravi's own folder is not changed.")
    expect(await kept(t)).toHaveLength(1)
    fireEvent.click(within(dialog()).getByRole('button', { name: /^Copy all 2/ }))
    expect(await notice()).toContain('2 photos from Ravi. 1 was there already. None are picked yet.')
    expect((await kept(t)).sort()).toEqual([day(5), `Ravi/${day(20)}`, `Ravi/${day(5, '120000')}`].sort())
  })
  it('what Google wrote beside a photo of the folder comes along', async () => {
    const t = await openKept(jpg(day(5), 'mine'))
    await ask('Ravi')
    folder(new Disk({ 'sea.jpg': 'his', 'sea.jpg.supplemental-metadata.json': JSON.stringify({ title: 'sea.jpg', photoTakenTime: { timestamp: '1730790000' }, geoData: { latitude: 15.5, longitude: 73.8, altitude: 3 } }) }))
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Copy the photo' }))
    await notice()
    expect((await getTrip(t.id))!.photos.find((p) => p.relPath === 'Ravi/sea.jpg')?.google).toMatchObject({ utc: 1730790000000, gps: [15.5, 73.8] })
  })
  it('without room nothing is copied, and no name stays', async () => {
    const t = await openKept(jpg(day(5), 'mine'))
    Object.defineProperty(navigator, 'storage', { value: { estimate: async () => ({ quota: 10, usage: 9 }) }, configurable: true })
    await ask('Ravi')
    await choose("Choose Ravi's photos", [jpg('a.jpg', 'xyz')])
    await within(dialog()).findByText(/this browser has room for 0 KB\. Nothing was added\./)
    Reflect.deleteProperty(navigator, 'storage')
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Choose again' }))
    trouble.bytes = 0
    await choose("Choose Ravi's photos", [jpg('a.jpg', 'xyz')])
    await within(dialog()).findByText('There is no room left in this browser for more photos. Nothing was added.')
    trouble.bytes = Infinity; await del('x') // a full store takes nothing until something goes
    expect(await kept(t)).toEqual([day(5)])
    expect(screen.queryByTestId('people')).toBeNull()
    // The folder made for them was given up with the name, so it is free again.
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Choose again' }))
    await choose("Choose Ravi's photos", [jpg('a.jpg', 'xyz')])
    await notice()
    expect(await kept(t)).toEqual([day(5), 'Ravi/a.jpg'])
  })
  it('none that can be used: said', async () => {
    await openKept(jpg(day(5), 'mine'))
    await ask('Ravi')
    await choose("Choose Ravi's photos", [new File(['v'], 'v.mp4', { type: 'video/mp4' })])
    await within(dialog()).findByText(/no photos among them that the app can use.*1 video left out: v\.mp4\. Nothing was added\./)
  })
  it('an error after some came: they stay theirs', async () => {
    const t = await openKept(jpg(day(5), 'mine'))
    await ask('Ravi')
    const spy = vi.spyOn(trips, 'addStandIns').mockImplementation(async () => { throw new Error('The browser gave up') })
    await choose("Choose Ravi's photos", [jpg('a.jpg', 'xyz')])
    await within(dialog()).findByText('The browser gave up. 1 photo from Ravi was added before that. Open the trip again to see it.')
    spy.mockRestore()
    expect(await kept(t)).toEqual([day(5), 'Ravi/a.jpg'])
    expect(drafts().at(-1)?.folders).toEqual([{ path: 'Ravi/', name: 'Ravi' }])
  })
  it('deleted in another window meanwhile: the dialog goes, and that is said', async () => {
    const t = await openKept(jpg(day(5), 'mine'))
    await ask('Ravi')
    await deleteTrip(t.id)
    await choose("Choose Ravi's photos", [jpg('a.jpg', 'xyz')])
    await waitFor(() => expect(screen.queryByTestId('someone')).toBeNull())
    expect(screen.queryByTestId('someone-notice')).toBeNull()
  })
})
