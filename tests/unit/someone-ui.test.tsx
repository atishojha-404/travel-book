// @vitest-environment happy-dom
// Adding a friend's photos to a trip folder, over a made-up drive: the dialog, what the book notes, and the row of people.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import type { Book } from '../../src/core/model'
import { parseProject, toJson } from '../../src/core/serialize'
import { App } from '../../src/ui/App'
import { Disk } from '../fixtures/disk'
import { dbs, reset } from './idb-maps'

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
    expect(document.activeElement).toBe(button("Add someone's photos"))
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
  it('stay when a book is started afresh, if they have photos', async () => {
    await reopen(was, await book(was, { folders: [{ path: 'Ravi/', name: 'Ravi' }, { path: 'Meera/', name: 'Meera' }] }), 'Start fresh')
    expect(people()).toEqual(['Everyone 3', 'Ravi 2', 'No name 1', 'Change names'])
  })
})
