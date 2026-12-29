// @vitest-environment happy-dom
// The way in for photos from Google Photos: the guide, choosing and dropping zips, and how their dates are shown.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { datedItems } from '../../src/core/photoDates'
import { createTrip, listTrips, updateTrip } from '../../src/platform/trips'
import { App } from '../../src/ui/App'
import { PartNote } from '../../src/ui/PartNote'
import { PickScreen } from '../../src/ui/PickScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'
import { reset } from './idb-maps'
import { sidecar, takeout } from '../fixtures/takeout'
import { zipFile } from '../fixtures/zip'

beforeEach(() => { reset(); (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = () => new Promise(() => {}); vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => { cleanup(); document.querySelectorAll('input[type=file]').forEach((n) => n.remove()); Reflect.deleteProperty(window, 'showDirectoryPicker') })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const parts = () => { const { one, two } = takeout(); return [zipFile('takeout-1-001.zip', one), zipFile('takeout-1-002.zip', two)] }
async function chosen(files: File[]) {
  const input = document.querySelector<HTMLInputElement>('[data-testid="zip-input"]')!
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => { input.dispatchEvent(new Event('change')) })
}
const openGuide = () => { fireEvent.click(button('Photos in Google Photos?')); return screen.getByRole('dialog', { name: 'Photos in Google Photos?' }) }
async function drop(files: File[], folders: string[] = []) {
  const e = new Event('drop', { cancelable: true }) as Event & { dataTransfer: unknown }
  e.dataTransfer = { types: ['Files'], files, items: files.map((f) => ({ kind: 'file', webkitGetAsEntry: () => ({ name: f.name, isDirectory: folders.includes(f.name) }) })) }
  await act(async () => { window.dispatchEvent(e) })
  return e
}

describe('the guide', () => {
  it('tells both ways, with plain links, and gives the focus back', () => {
    render(<App />)
    const d = openGuide()
    expect(within(d).getAllByRole('link').map((a) => [a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')])).toEqual([
      ['https://photos.google.com/', '_blank', 'noreferrer'], ['https://takeout.google.com/', '_blank', 'noreferrer'],
    ])
    expect(within(d).getByRole('button', { name: 'Open trip folder' })).toBeTruthy()
    fireEvent.click(within(d).getByRole('button', { name: 'Close' }))
    expect(document.activeElement).toBe(button('Photos in Google Photos?'))
  })
})

describe('choosing zips', () => {
  it('offers the album under its name with the year left out, and makes the trip', async () => {
    render(<App />)
    fireEvent.click(within(openGuide()).getByRole('button', { name: 'Choose the zip' }))
    await chosen(parts())
    const d = await screen.findByRole('dialog', { name: 'Name your trip' })
    expect((within(d).getByLabelText('Name') as HTMLInputElement).value).toBe('Nepal 2024')
    const boxes = within(d).getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes.map((b) => b.checked)).toEqual([true, false])
    expect(d.textContent).toContain('5 photos')
    fireEvent.click(boxes[0])
    expect(d.textContent).toContain('Choose at least one folder.')
    expect((within(d).getByRole('button', { name: 'Make this trip' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(boxes[0])
    fireEvent.click(within(d).getByRole('button', { name: 'Make this trip' }))
    await waitFor(async () => { const t = (await listTrips())[0]; expect(t.photos.length).toBe(5); expect(t.incomplete).toBeUndefined() })
    expect((await listTrips())[0].name).toBe('Nepal 2024')
    expect((await screen.findByTestId('copy-notice')).textContent).toContain('Of 1 photo edited in Google Photos the edited copy is used.')
    expect(button('Add from a zip')).toBeTruthy()
  })
  it('says why nothing came of it', async () => {
    render(<App />)
    fireEvent.click(within(openGuide()).getByRole('button', { name: 'Choose the zip' }))
    await chosen([zipFile('locked.zip', [{ name: 'a.jpg', data: 'a', says: { flags: 1 } }])])
    expect((await screen.findByRole('alert')).textContent).toContain('locked.zip was left out: it is locked with a password.')
    await drop([zipFile('docs.zip', [{ name: 'a.pdf', data: 'a' }])])
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('There are no photos in it'))
    expect(await listTrips()).toEqual([])
  })
  it('a part with only JSON files is no error, and says what to do', async () => {
    render(<App />)
    await drop([zipFile('a.zip', [{ name: 'a.jpg.json', data: '{}' }])])
    const said = await screen.findByRole('alert')
    expect(said.textContent).toContain('Choose it together with the other parts.'); expect(said.className).toContain('--info')
    await drop([zipFile('docs.zip', [{ name: 'a.pdf', data: 'a' }])])
    await waitFor(() => expect(screen.getByRole('alert').className).toContain('--error'))
  })
  it('names what is wrong with one of several before going on', async () => {
    render(<App />)
    await drop([zipFile('Goa-001.zip', [{ name: 'a.jpg', data: 'a' }]), zipFile('Goa-003.zip', [{ name: 'b.jpg', data: 'b' }])])
    expect((await screen.findByRole('dialog', { name: 'Name your trip' })).textContent).toContain('Of "Goa" part 2 seems to be missing.')
  })
})

describe('dropping on the start screen', () => {
  it('takes photos and zips, tells what to do with a folder, and never leaves the app', async () => {
    render(<App />)
    const folder = new File([], 'Goa')
    expect((await drop([folder], ['Goa'])).defaultPrevented).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('press Open trip folder')
    await drop([new File(['x'], 'notes.txt')])
    expect(screen.getByRole('alert').textContent).toContain('Drop photos here, or a zip')
    await drop([new File(['x'], 'a.jpg', { type: 'image/jpeg' })])
    expect((await screen.findByRole('dialog', { name: 'Name your trip' })).textContent).toContain('1 photo')
  })
})

describe('what is dropped with other things', () => {
  const jpg = (name: string) => new File([name], name, { type: 'image/jpeg' }), naming = () => screen.findByRole('dialog', { name: 'Name your trip' })
  it('a folder is named as left out, in the dialog and after', async () => {
    render(<App />)
    await drop([jpg('a.jpg'), new File([], 'My trip')], ['My trip'])
    const said = 'The folder "My trip" was left out: open it with Open trip folder, or drop the photos in it.', d = await naming()
    expect(d.textContent).toContain(said); expect(d.textContent).toContain('1 photo,')
    fireEvent.click(within(d).getByRole('button', { name: 'Make this trip' }))
    expect((await screen.findByTestId('copy-notice')).textContent).toContain(said)
  })
  it('also beside a zip that has nothing for us', async () => {
    render(<App />)
    await drop([zipFile('docs.zip', [{ name: 'a.pdf', data: 'a' }]), new File([], 'My trip')], ['My trip'])
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/no photos in it.*The folder "My trip" was left out/))
  })
  it('only photos are counted, and the rest is named', async () => {
    render(<App />)
    await drop([jpg('a.jpg'), new File(['x'], 'ticket.pdf'), new File(['x'], 'film.mp4', { type: 'video/mp4' })])
    const d = await naming()
    expect(d.textContent).toContain('1 photo,'); expect(d.textContent).toContain('1 video left out: film.mp4. 1 other file left out: ticket.pdf.')
    fireEvent.click(within(d).getByRole('button', { name: 'Make this trip' }))
    expect((await screen.findByTestId('copy-notice')).textContent).toContain('1 other file left out: ticket.pdf.')
  })
  it('speaks of a zip only when there was one', async () => {
    render(<App />)
    await drop([jpg('a.jpg'), new File(['{}'], 'a.jpg.json')])
    expect((await naming()).textContent).toContain('They are copied into this browser')
  })
  it('on the open dialog joins what was chosen, once, and keeps the name typed', async () => {
    render(<App />)
    const [one, two] = parts().map((f, i) => new File([f], `takeout-20250110T101500Z-1-00${i + 1}.zip`))
    await drop([two])
    const d = await naming()
    expect(d.textContent).toContain('part 1 seems to be missing'); expect(d.textContent).toContain('You can also add it later')
    fireEvent.change(within(d).getByLabelText('Name'), { target: { value: 'Everest' } })
    await drop([one, two])
    await waitFor(async () => { const now = await naming(); expect(now.textContent).not.toContain('missing'); expect(now.textContent).toContain('5 photos') })
    expect((within(await naming()).getByLabelText('Name') as HTMLInputElement).value).toBe('Everest')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })
  it('on another dialog does nothing', async () => {
    const t = await createTrip('Goa')
    await updateTrip(t.id, { photos: [{ relPath: 'a.jpg', size: 1, type: 'image/jpeg', lastModified: 0 }] })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /^Delete/ }))
    await screen.findByRole('alertdialog')
    const over = new Event('dragover', { cancelable: true }) as Event & { dataTransfer: unknown }
    over.dataTransfer = { types: ['Files'] }
    act(() => { window.dispatchEvent(over) })
    expect(over.defaultPrevented).toBe(true); expect(screen.queryByText('Drop the zip or the photos here')).toBeNull()
    await drop([jpg('a.jpg')])
    expect(screen.queryByRole('dialog', { name: 'Name your trip' })).toBeNull()
  })
})

describe('a part that only says when photos of the trip were taken', () => {
  const G = 'Takeout/Google Photos/', NOV = '2024-11-05T04:15:00'
  const incoming = async () => import('../../src/platform/incoming')
  async function dialog(first: Parameters<typeof zipFile>[1], second: Parameters<typeof zipFile>[1]) {
    const { readZips } = await incoming(), { copyPhotos } = await import('../../src/platform/copyPhotos'), { getTrip } = await import('../../src/platform/trips'), { NewTripDialog } = await import('../../src/ui/NewTripDialog')
    const t = await createTrip('Goa'), a = (await readZips([zipFile('takeout-20250110T101500Z-1-001.zip', first)])), took = a.take(a.folders.map((f) => f.key))
    await copyPhotos(t, took.photos, { left: took.left, taken: took })
    const kept = (await getTrip(t.id))!, onMake = vi.fn()
    render(<NewTripDialog adding files={await readZips([zipFile('takeout-20250110T101500Z-1-002.zip', second)], { trip: kept })} here={kept.photos} onMake={onMake} onCancel={() => {}} />)
    return { d: screen.getByRole('dialog', { name: 'Add from a zip' }), onMake }
  }
  const use = 'Use the dates and places'
  it('can be used when its only photo has its edited copy here', async () => {
    const { d, onMake } = await dialog([{ name: `${G}Goa/lake-edited.jpg`, data: 'edited' }], [{ name: `${G}Goa/lake.jpg`, data: 'lake' }, { name: `${G}Goa/lake.jpg.json`, data: sidecar('lake.jpg', NOV) }])
    expect(d.textContent).toContain('There are no new photos to add, but the zip says when or where 1 photo of this trip was taken.')
    expect(d.textContent).not.toContain('Choose at least one folder')
    fireEvent.click(within(d).getByRole('button', { name: use }))
    expect(onMake).toHaveBeenCalledOnce(); expect(onMake.mock.calls[0][1]).toEqual([]); expect(onMake.mock.calls[0][2].tells).toHaveLength(1)
  })
  it('can be used without a photo of its other albums', async () => {
    const { d, onMake } = await dialog(['a', 'b'].map((n) => ({ name: `${G}Goa/${n}.jpg`, data: n.repeat(3) })), [
      ...['a', 'b'].map((n) => ({ name: `${G}Goa/${n}.jpg.json`, data: sidecar(`${n}.jpg`, NOV) })), ...['Rome', 'Oslo'].map((n) => ({ name: `${G}${n}/${n}.jpg`, data: n })),
    ])
    expect((within(d).getByRole('button', { name: 'Add these photos' }) as HTMLButtonElement).disabled).toBe(false)
    expect(d.textContent).toContain('The zip also says when or where 2 photos of this trip were taken.')
    for (const b of within(d).getAllByRole('checkbox')) fireEvent.click(b)
    expect(d.textContent).toContain('No folder is chosen, but the zip says when or where 2 photos of this trip were taken. You can use just that.')
    fireEvent.click(within(d).getByRole('button', { name: use }))
    expect(onMake.mock.calls[0][1]).toEqual([])
  })
  it('can be used without the photos of its one other album', async () => {
    const { d, onMake } = await dialog([{ name: `${G}Goa/a.jpg`, data: 'aaa' }], [{ name: `${G}Goa/a.jpg.json`, data: sidecar('a.jpg', NOV) }, { name: `${G}Rome/r.jpg`, data: 'r' }])
    const box = within(d).getByRole('checkbox') as HTMLInputElement
    fireEvent.click(box); expect(box.checked).toBe(false)
    fireEvent.click(within(d).getByRole('button', { name: use }))
    expect(onMake.mock.calls[0][1]).toEqual([]); expect(onMake.mock.calls[0][2].tells).toHaveLength(1)
  })
  it('and one with nothing new says so', async () => {
    const same = [{ name: `${G}Goa/lake.jpg`, data: 'lake' }, { name: `${G}Goa/lake.jpg.json`, data: sidecar('lake.jpg', NOV) }]
    const { d } = await dialog([...same, { name: `${G}Goa/lake-edited.jpg`, data: 'edited' }], same)
    expect(d.textContent).toContain('There is nothing in it that this trip has not got.')
    expect((within(d).getByRole('button', { name: 'Add these photos' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('on Pick', () => {
  let book: Book
  function Probe() { book = useBook().book; return null }
  const item = (id: string, extra: Partial<MediaItem> = {}): MediaItem => ({ id, relPath: id, size: 9, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: 4, height: 3, ...extra })
  function pick(items: MediaItem[], others: MediaItem[] = []) {
    const b = { ...newBook('T', ''), photos: [...items, ...others].map((i) => ({ id: i.id, relPath: i.relPath, size: 9, takenAt: i.takenAt })) }
    function Screen() { const { book } = useBook(); return <PickScreen items={datedItems(items, book)} others={others} videos={[]} perDay={8} onPerDay={() => {}} onBuild={() => {}} onTrim={() => {}} hasPages={false} busy={false} /> }
    render(<BookProvider initial={b} folderKey=""><Screen /><Probe /></BookProvider>)
  }
  const google = { utc: Date.parse('2024-11-05T04:15:00Z') }, gps: [number, number] = [27.7, 85.3]
  it('a date from Google Photos says so, and can be taken away and used again', async () => {
    pick([item('a.jpg', { google, gps })])
    expect(screen.getByTestId('dates').textContent).toContain('Date from Google Photos (1)')
    fireEvent.click(button('Change the date of a.jpg (date from google photos)'))
    fireEvent.click(button('Take the date away'))
    expect(book.photos[0].setDay).toBeNull()
    const tile = button('a.jpg, no date, Google Photos says 5 Nov 2024')
    fireEvent.click(tile)
    fireEvent.click(button('Use the date from Google Photos'))
    expect('setDay' in book.photos[0]).toBe(false)
    expect(book.picks).toEqual(['a.jpg'])
    expect(screen.getByTestId('dates-text').textContent).toBe('1 photo put on the day Google Photos has and picked. Every photo has a day.')
  })
  it('the app itself picks the edited copy, never its original as well', async () => {
    const items = [item('a-edited.jpg', { takenAt: '2024-11-05T09:00:00' }), item('a.jpg', { takenAt: '2024-11-05T16:00:00', standIn: 'a-edited.jpg' }), item('b.jpg', { takenAt: '2024-11-05T12:00:00' })]
    const b = { ...newBook('T', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 9, takenAt: i.takenAt })) }
    const assets = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
    const features = new Map(items.map((i, n) => [i.id, { sharpness: 500, meanLuma: 120, clipped: 0, dhash: ['0000000000000000', 'ffffffffffffffff', '0f0f0f0f0f0f0f0f'][n], isScreenshot: false }]))
    render(<BookProvider initial={b} folderKey="k" save={async () => {}} keep={async () => ({ stored: true })} newestVersionAt={async () => null}>
      <Workspace assets={assets} items={items} videos={[]} features={features} phase="done" autoPick onChangeFolder={() => {}} status={null} /><Probe />
    </BookProvider>)
    await waitFor(() => expect(book.picks).toEqual(['a-edited.jpg', 'b.jpg']))
    fireEvent.change(screen.getByRole('slider'), { target: { value: '12' } })
    expect(book.picks).toEqual(['a-edited.jpg', 'b.jpg'])
  })
  it('an original is offered apart, and pressing it uses it too', () => {
    pick([item('a-edited.jpg', { google, gps })], [item('a.jpg', { google, gps, standIn: 'a-edited.jpg' })])
    expect(screen.getByRole('heading', { name: /Other versions/ })).toBeTruthy()
    expect(screen.getByTestId('pick-count').textContent).toContain('of 1 photos')
    fireEvent.click(button('a.jpg, not picked'))
    expect(book.picks).toEqual(['a.jpg'])
  })
})

describe('what else is said', () => {
  it('a trip cut short names the button its photos came by', async () => {
    const t = await createTrip('Goa')
    await updateTrip(t.id, { incomplete: { chosen: 5, zip: true } })
    render(<PartNote tripId={t.id} photos={2} />)
    expect((await screen.findByText(/Not all photos/)).textContent).toContain('Press Add from a zip and choose it again: those')
    cleanup()
    await updateTrip(t.id, { incomplete: { chosen: 5 } })
    render(<PartNote tripId={t.id} photos={2} />)
    expect((await screen.findByText(/Not all photos/)).textContent).toContain('Press Add photos and choose them again: those')
    const folders = [{ path: 'Ravi/', name: 'Ravi K' }]
    const said = async (into: string[]) => {
      cleanup()
      await updateTrip(t.id, { incomplete: { chosen: 5, into } })
      render(<PartNote tripId={t.id} photos={2} folders={folders} />)
      return (await screen.findByText(/Not all photos/)).textContent
    }
    expect(await said(['Ravi/'])).toContain("Press Add someone's photos, choose the name Ravi K and then the photos again: those")
    for (const into of [['Ravi/', ''], ['Meera/']]) expect(await said(into)).toContain('Choose them again the way you added them: those')
  })
})
