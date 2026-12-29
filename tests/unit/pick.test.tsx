// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { PickScreen } from '../../src/ui/PickScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

const p2 = (n: number) => String(n).padStart(2, '0')
const item = (i: number, extra: Partial<MediaItem> = {}): MediaItem => ({
  id: `p${i}.jpg`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-${p2(5 + Math.floor(i / 4))}T1${i % 4}:00:00`,
  camera: 'Canon X', orientation: 1, width: 400, height: 300, ...extra,
})
const assets = (url: string | null = 'data:image/png;base64,AAAA'): AssetSource => ({
  photoUrl: async () => url, userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }),
})

function setup(items: MediaItem[], opts: { videos?: string[]; picks?: string[]; url?: string | null; pages?: boolean; busy?: boolean; at?: Arrangement; onAddPhotos?(): void; folders?: Book['folders'] } = {}) {
  const book: Book = { ...newBook('T', 'A'), picks: opts.picks ?? [], ...(opts.folders ? { folders: opts.folders } : {}), pages: opts.pages ? [{ id: 'pg', kind: 'cover', background: 'kraft', elements: [] }] : [] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onPerDay = vi.fn(), onBuild = vi.fn()
  const r = render(
    <ArrangementContext.Provider value={opts.at ?? { size: 'wide', sideways: true }}>
    <AssetContext.Provider value={assets(opts.url)}>
      <BookProvider initial={book} folderKey="k" save={async () => {}}>
        <Probe />
        <PickScreen items={items} videos={opts.videos ?? []} perDay={8} onPerDay={onPerDay} onBuild={onBuild} onTrim={() => {}} hasPages={!!opts.pages} busy={!!opts.busy} onAddPhotos={opts.onAddPhotos} />
      </BookProvider>
    </AssetContext.Provider>
    </ArrangementContext.Provider>,
  )
  return { r, api: () => api, onPerDay, onBuild }
}

describe('Add photos', () => {
  it('is there only for a trip whose photos were chosen', () => {
    const { r } = setup([item(0)])
    expect(within(r.container).queryByRole('button', { name: 'Add photos' })).toBeNull()
    r.unmount()
    const onAddPhotos = vi.fn()
    const with_ = setup([item(0)], { onAddPhotos })
    fireEvent.click(within(with_.r.container).getByRole('button', { name: 'Add photos' }))
    expect(onAddPhotos).toHaveBeenCalled()
  })
})

describe('photos of several people', () => {
  const folders = [{ path: 'Ravi/', name: 'Ravi' }, { path: 'Meera/', name: 'Meera' }]
  const at = (path: string, i: number, extra: Partial<MediaItem> = {}) => item(i, { id: path, relPath: path, ...(path.startsWith('Ravi/') ? { from: 'Ravi/', camera: 'Ravi/Pixel 7' } : { camera: 'Pixel 7' }), ...extra })
  const trip = [at('a.jpg', 0), at('Ravi/b.jpg', 4), at('Ravi/u.jpg', 1, { takenAt: null }), at('v.jpg', 2, { takenAt: null })]
  const tiles = (c: HTMLElement) => Array.from(c.querySelectorAll('.tb-pick__tile')).map((t) => t.getAttribute('aria-label'))
  it('shows one person\'s, with the days called as before, and counts all', () => {
    const { r } = setup(trip, { videos: ['Ravi/c.mp4', 'd.mp4'], folders })
    const w = within(r.container), row = within(w.getByRole('group', { name: 'Whose photos to show' }))
    expect(row.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Everyone 4', 'true'], ['Ravi 2', 'false'], ['Meera 0', 'false'], ['No name 2', 'false']])
    fireEvent.click(row.getByRole('button', { name: 'Ravi 2' }))
    expect(tiles(r.container)).toEqual(['Ravi/b.jpg, from Ravi, not picked', 'Ravi/u.jpg, from Ravi, no date', 'Ravi/c.mp4, from Ravi (video)'])
    expect(r.container.textContent).toContain('Day 2 · 6 Nov 2024')
    expect(w.getByTestId('pick-count').textContent).toBe('0 of 2 photos picked')
    // Only what is seen is selected.
    fireEvent.click(w.getByRole('button', { name: 'Select all' }))
    expect(w.getByTestId('date-bar').textContent).toContain('1 selected')
    fireEvent.click(row.getByRole('button', { name: 'No name 2' }))
    expect(tiles(r.container)).toEqual(['a.jpg, not picked', 'v.jpg, no date', 'd.mp4 (video)'])
  })
  it('lists a camera once for each person, and corrects only theirs', () => {
    const { r, api } = setup(trip, { folders })
    const w = within(r.container)
    expect(w.getByLabelText('Clock offset for Pixel 7')).toBeTruthy()
    const his = w.getByLabelText('Clock offset for Pixel 7 (Ravi)')
    fireEvent.change(his, { target: { value: '+1:00' } }); fireEvent.blur(his)
    expect(api().book.cameraOffsetsMin).toEqual({ 'Ravi/Pixel 7': 60 })
  })
  it('a camera whose date was wrong is corrected by saying when one of its photos was taken', () => {
    const { r, api } = setup([item(0, { takenAt: '2024-11-05T10:00:00' }), item(1, { takenAt: '2021-11-06T22:00:00', camera: 'Old' }), item(2, { takenAt: '2021-11-04T09:00:00', camera: 'Old' })])
    const w = within(r.container)
    fireEvent.click(w.getByRole('button', { name: 'Wrong date? Old' }))
    const field = w.getByLabelText('Its photo "p2.jpg" says 4 Nov 2021. When was it taken?')
    expect(document.activeElement).toBe(field)
    fireEvent.click(w.getByRole('button', { name: 'Use this date' }))
    expect(w.getByRole('alert').textContent).toBe('Choose a date first.')
    fireEvent.change(field, { target: { value: '2024-11-04' } })
    fireEvent.click(w.getByRole('button', { name: 'Use this date' }))
    expect(api().book.cameraOffsetsMin).toEqual({ Old: 1096 * 24 * 60 })
    expect((w.getByLabelText('Clock offset for Old') as HTMLInputElement).value).toBe('+26304:00')
    expect(document.activeElement).toBe(w.getByRole('button', { name: 'Wrong date? Old' }))
    expect(w.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([expect.stringContaining('4 Nov 2024'), expect.stringContaining('5 Nov 2024'), expect.stringContaining('6 Nov 2024')])
    // Once more, from where it stands: the hours that were set stay.
    fireEvent.change(w.getByLabelText('Clock offset for Old'), { target: { value: '+26304:30' } }); fireEvent.blur(w.getByLabelText('Clock offset for Old'))
    fireEvent.click(w.getByRole('button', { name: 'Wrong date? Old' }))
    fireEvent.change(w.getByLabelText(/says 4 Nov 2024/), { target: { value: '2024-11-05' } })
    fireEvent.click(w.getByRole('button', { name: 'Use this date' }))
    expect(api().book.cameraOffsetsMin).toEqual({ Old: 1097 * 24 * 60 + 30 })
  })
  it('has no such row while nobody has a name', () => {
    expect(within(setup(trip).r.container).queryByTestId('people')).toBeNull()
  })
})

describe('PickScreen on a phone', () => {
  const PHONE: Arrangement = { size: 'small', sideways: false }
  it('has the settings folded, and Build book in a bar of its own', () => {
    const { r, onBuild } = setup([item(0)], { at: PHONE, picks: ['p0.jpg'] })
    expect(Array.from(r.container.querySelectorAll('details')).map((d) => d.open)).toEqual([false, false])
    const build = within(r.container.querySelector<HTMLElement>('.tb-pick__foot')!).getByRole('button', { name: 'Build book' })
    expect(within(r.container).getAllByRole('button', { name: 'Build book' })).toHaveLength(1)
    fireEvent.click(build)
    expect(onBuild).toHaveBeenCalled()
  })
  it('gives that bar up to the dates while photos are selected for a day', () => {
    const { r } = setup([item(0), item(1, { id: 'u.jpg', relPath: 'u.jpg', takenAt: null })], { at: PHONE })
    fireEvent.click(within(r.container).getByRole('button', { name: /^u\.jpg, no date/ }))
    expect(r.container.querySelector('.tb-pick__foot')).toBeNull()
    expect(within(r.container).getByTestId('date-bar')).toBeTruthy()
  })
  it('keeps the settings open on a laptop', () => {
    const { r } = setup([item(0)])
    expect(r.container.querySelector('details')!.open).toBe(true)
    expect(r.container.querySelector('.tb-pick__foot')).toBeNull()
  })
})

describe('PickScreen', () => {
  it('disables the page size while the folder is still loading, and enables it when done', () => {
    const busy = setup([item(0)], { busy: true })
    expect(within(busy.r.container).getByLabelText<HTMLSelectElement>('Page size').disabled).toBe(true)
    busy.r.unmount()
    const done = setup([item(0)])
    expect(within(done.r.container).getByLabelText<HTMLSelectElement>('Page size').disabled).toBe(false)
  })

  it('virtualises: a 2,000-photo trip renders far fewer than 200 <img>', async () => {
    const items = Array.from({ length: 2000 }, (_, i) => item(i, { takenAt: `2024-11-${p2(1 + Math.floor(i / 70))}T10:${p2(i % 60)}:00` }))
    const { r } = setup(items)
    // Wait until every rendered cell has its thumbnail, so the count below is final.
    const cells = () => r.container.querySelectorAll('button[aria-pressed]').length
    await waitFor(() => expect(r.container.querySelectorAll('img').length).toBe(cells()))
    await waitFor(() => expect(cells()).toBeGreaterThan(0))
    const imgs = r.container.querySelectorAll('img').length
    expect(imgs).toBeGreaterThan(0)
    expect(imgs).toBeLessThan(200)
    expect(r.container.querySelectorAll('button[aria-pressed]').length).toBeLessThan(200)
  })

  it('groups by day with UTC dates and shows picked counts', () => {
    const { r } = setup([item(0), item(1), item(4)], { picks: ['p0.jpg'] })
    const heads = within(r.container).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(heads[0]).toContain('Day 1 · 5 Nov 2024')
    expect(heads[0]).toContain('1/2 picked')
    expect(heads[1]).toContain('Day 2 · 6 Nov 2024')
    expect(screen.getByTestId('pick-count').textContent).toMatch(/1 of 3/)
  })

  it('clicking a photo toggles its pick and is undoable', () => {
    const { api } = setup([item(0), item(1)], { picks: ['p0.jpg'] })
    const b = screen.getByRole('button', { name: /p1\.jpg/ })
    expect(b.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(b)
    expect(api().book.picks.sort()).toEqual(['p0.jpg', 'p1.jpg'])
    expect(screen.getByRole('button', { name: /p1\.jpg/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /p1\.jpg/ }).classList.contains('is-picked')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /p0\.jpg/ }))
    expect(api().book.picks).toEqual(['p1.jpg'])
    act(() => api().undo())
    expect(api().book.picks.sort()).toEqual(['p0.jpg', 'p1.jpg'])
  })

  it('a photo without a date is not picked but selected, and videos are dimmed with a reason', () => {
    const { api } = setup([item(0), item(1, { id: 'nodate.jpg', relPath: 'nodate.jpg', takenAt: null })], { videos: ['clip.MOV'] })
    const undated = screen.getByRole('button', { name: /nodate\.jpg/ }) as HTMLButtonElement
    expect(undated.disabled).toBe(false)
    expect(undated.title).toMatch(/no date/i)
    expect(undated.textContent).toMatch(/no date/i) // labelled on the tile, not only in the tooltip
    fireEvent.click(undated)
    expect(api().book.picks).toEqual([])
    expect(undated.getAttribute('aria-pressed')).toBe('true')
    const video = screen.getByRole('button', { name: /clip\.MOV/ }) as HTMLButtonElement
    expect(video.disabled).toBe(true)
    expect(video.title).toMatch(/video/i)
    expect(video.title).toBe('Video: not used in the book — add a QR code to link to it instead')
    expect(video.classList.contains('is-unusable')).toBe(true)
    expect(screen.getByTestId('pick-count').textContent).toMatch(/0 of 1/) // only dated photos are pickable
  })

  it('shows "Photo missing" for a photo without a thumbnail (DNG with no preview)', async () => {
    setup([item(0, { kind: 'dng' })], { url: null })
    expect(await screen.findByText('Photo missing')).toBeTruthy()
  })

  it('per-day slider is 2-15 and reports changes', () => {
    const { onPerDay } = setup([item(0)])
    const s = screen.getByRole('slider', { name: /per day/i }) as HTMLInputElement
    expect([s.min, s.max, s.value]).toEqual(['2', '15', '8'])
    fireEvent.change(s, { target: { value: '12' } })
    expect(onPerDay).toHaveBeenCalledWith(12)
  })

  it('build button asks to build, then to rebuild once pages exist', () => {
    const a = setup([item(0)], { picks: ['p0.jpg'] })
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    expect(a.onBuild).toHaveBeenCalled()
    cleanup()
    setup([item(0)], { picks: ['p0.jpg'], pages: true })
    expect(screen.getByRole('button', { name: 'Rebuild layout' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Build book' })).toBeNull()
  })

  it('collapsible settings panels show a chevron in their summary', () => {
    const { r } = setup([item(0)])
    const sums = r.container.querySelectorAll('details.tb-pick__panel > summary')
    expect(sums.length).toBe(2)
    sums.forEach((s) => expect(s.querySelector('svg.tb-pick__chevron[aria-hidden="true"]')).toBeTruthy())
  })

  it('build is disabled with nothing picked', () => {
    setup([item(0)])
    expect((screen.getByRole('button', { name: 'Build book' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('camera clock offsets: valid input is stored, regrouping the days; invalid is rejected', () => {
    const { api } = setup([item(0, { takenAt: '2024-11-05T23:30:00' })])
    const input = screen.getByRole('textbox', { name: /clock offset.*Canon X/i }) as HTMLInputElement
    fireEvent.change(input, { target: { value: '+1:00' } })
    fireEvent.blur(input)
    expect(api().book.cameraOffsetsMin).toEqual({ 'Canon X': 60 })
    expect(screen.getAllByRole('heading', { level: 3 })[0].textContent).toContain('6 Nov 2024')
    fireEvent.change(input, { target: { value: 'soon' } })
    fireEvent.blur(input)
    expect(api().book.cameraOffsetsMin).toEqual({ 'Canon X': 60 })
    expect(screen.getByRole('alert').textContent).toMatch(/\+1:30/)
  })
})

describe('home left off the maps', () => {
  const PUNE: [number, number] = [18.52, 73.86]
  const GOA: [number, number] = [15.5, 73.83]
  const at = (i: number, day: number, gps: [number, number]) => item(i, { takenAt: `2024-11-0${day}T12:00:00`, gps })
  /** Pune to Goa by road and back. */
  const roundTrip = () => [at(0, 1, PUNE), at(1, 2, [16.5, 73.9]), at(2, 3, GOA), at(3, 4, [15.6, 73.9]), at(4, 5, [16.7, 73.9]), at(5, 6, PUNE)]
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}.jpg`)
  const box = (name: RegExp | string = /off the maps/) => screen.queryByRole('checkbox', { name }) as HTMLInputElement | null
  const place = (api: ReturnType<typeof setup>['api'], name: string) => act(() => api().apply((b) => ({
    ...b, photos: roundTrip().map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, ...(i.gps![0] === PUNE[0] ? { place: name } : {}) })),
  })))

  it('is offered only when it changes the route, with the place name or "home"', () => {
    const { api } = setup(roundTrip(), { picks: ids(6) })
    expect(box('Leave home off the maps at the start and end')!.checked).toBe(true)
    expect(screen.getByText('For when home is where you live. Untick it if you stayed there on the trip.')).toBeTruthy()
    place(api, 'Pune')
    expect(box('Leave Pune off the maps at the start and end')!.checked).toBe(true)
    expect(screen.getByText('For when Pune is where you live. Untick it if you stayed there on the trip.')).toBeTruthy()
    cleanup()
    setup(roundTrip(), { picks: ids(3) }) // one way
    expect(box()).toBeNull()
  })

  it('stays while unticked, and each change is one undo step', () => {
    const { api } = setup(roundTrip(), { picks: ids(6) })
    fireEvent.click(box()!)
    expect(api().book.keepHome).toBe(true)
    expect(box()!.checked).toBe(false)
    fireEvent.click(box()!)
    expect('keepHome' in api().book).toBe(false)
    act(() => api().undo())
    expect(api().book.keepHome).toBe(true)
    act(() => api().undo())
    expect('keepHome' in api().book).toBe(false)
    expect(api().book.picks).toEqual(ids(6))
  })

  it('says maps already in the book wait for a rebuild, once there are pages', () => {
    const note = 'Maps already in the book change when you rebuild the layout.'
    setup(roundTrip(), { picks: ids(6) })
    expect(screen.queryByText(note)).toBeNull()
    cleanup()
    setup(roundTrip(), { picks: ids(6), pages: true })
    expect(screen.getByText(note)).toBeTruthy()
  })
})
