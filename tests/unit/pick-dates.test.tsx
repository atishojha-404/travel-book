// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import type { Features } from '../../src/core/score'
import type { AssetSource } from '../../src/ui/assets'
import { PhotoPicker } from '../../src/ui/Editor/PhotoPicker'
import { AssetContext } from '../../src/ui/assets'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'

beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => cleanup())

const item = (relPath: string, takenAt: string | null = null): MediaItem => ({
  id: relPath, relPath, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 400, height: 300,
})
const pad = (n: number, w = 3) => String(n).padStart(w, '0')
const trip = [item('a.jpg', '2024-11-05T09:00:00'), item('b.jpg', '2024-11-07T09:00:00')]
const none = (n: number) => Array.from({ length: n }, (_, i) => item(`x${pad(i)}.jpg`))
const guess = item('IMG-20241105-WA0001.jpg'), late = item('IMG-20241224-WA0001.jpg')
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }

function setup(items: MediaItem[], opts: { book?: Partial<Book>; autoPick?: boolean; features?: Map<string, Features>; phase?: 'thumbnails' | 'done' } = {}) {
  const book: Book = { ...newBook('Goa', 'A'), photos: items.map(({ id, relPath, size, takenAt }) => ({ id, relPath, size, takenAt })), ...opts.book }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const view = (phase: 'thumbnails' | 'done') => (
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={async () => ({ stored: true })} newestVersionAt={async () => null}>
      <Probe />
      <Workspace assets={assets} items={items} videos={[]} features={opts.features ?? new Map()} phase={phase} autoPick={!!opts.autoPick} onChangeFolder={() => {}} status={null} />
    </BookProvider>
  )
  const r = render(view(opts.phase ?? 'done'))
  return { r, book: () => api.book, api: () => api, start: book, rerender: (p: 'thumbnails' | 'done') => r.rerender(view(p)) }
}
const tile = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name.replace(/[.]/g, '\\.')}, no date`) })
const selectedCount = () => document.querySelector('[data-testid="date-bar"] [data-selected]')?.textContent
const day = () => screen.getByLabelText<HTMLSelectElement>('Put on')
const put = () => fireEvent.click(screen.getByRole('button', { name: 'Put on this day' }))
const said = () => screen.getByTestId('dates-said').textContent
const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)

describe('photos without a date on the Pick screen', () => {
  it('a photo dated by its name is on its day with a mark, can be picked, and one from outside the trip is only offered', () => {
    const { book } = setup([...trip, guess, late])
    expect(headings()[0]).toContain('Day 1 · 5 Nov 2024')
    expect(headings()[0]).toContain('0/2 picked')
    const t = screen.getByRole('button', { name: /^IMG-20241105-WA0001\.jpg, date from the file name, not picked/ })
    fireEvent.click(t)
    expect(book().picks).toEqual([guess.id])
    expect(screen.getByRole('button', { name: /^Change the date of IMG-20241105-WA0001\.jpg/ }).title).toContain('Date from the file name')
    expect(screen.getByTestId('dates').textContent).toContain('Date from the file name')
    const l = tile(late.id)
    expect(l.textContent).toContain('24 Dec 2024?')
    expect(l.getAttribute('aria-label')).toContain('its name says 24 Dec 2024')
    expect(headings().at(-1)).toContain('No date')
    expect(screen.getByTestId('pick-count').textContent).toMatch(/1 of 3/)
  })

  it('a trip whose photos all have a date shows none of this', () => {
    setup(trip)
    expect(screen.queryByTestId('dates')).toBeNull()
    expect(screen.queryByTestId('date-bar')).toBeNull()
  })

  it('photos put on a trip day are picked, in one undo step, and it is announced', () => {
    const { book, api, start } = setup([...trip, ...none(3)])
    expect(screen.getByTestId('dates').textContent).toContain('3 photos have no date')
    fireEvent.click(tile('x000.jpg')); fireEvent.click(tile('x001.jpg'))
    expect(tile('x001.jpg').getAttribute('aria-pressed')).toBe('true')
    expect(selectedCount()).toBe('2 selected')
    expect(said()).toBe('2 photos selected')
    expect(Array.from(day().options).map((o) => o.textContent)).toEqual(['Choose a day…', 'Day 1 · 5 Nov 2024', 'Day 2 · 7 Nov 2024', 'Another date…'])
    expect((screen.getByRole('button', { name: 'Put on this day' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(day(), { target: { value: '2024-11-07' } })
    put()
    expect(book().picks).toEqual(['x000.jpg', 'x001.jpg'])
    expect(book().photos.map((p) => p.setDay)).toEqual([undefined, undefined, '2024-11-07', '2024-11-07', undefined])
    expect(said()).toBe('2 photos put on Day 2 · 7 Nov 2024 and picked. 1 photo still has no date.')
    expect(screen.queryByTestId('date-bar')).toBeNull()
    expect(document.activeElement).toBe(tile('x002.jpg')) // ready for the next ones
    expect(screen.getByRole('button', { name: /^x000\.jpg, date set by you, picked/ })).toBeTruthy()
    act(() => api().undo())
    expect(book()).toBe(start)
    expect(screen.getByTestId('dates').textContent).toContain('3 photos have no date')
  })

  it('another date makes a new day, within bounds', () => {
    const { book } = setup([...trip, ...none(1)])
    fireEvent.click(tile('x000.jpg'))
    fireEvent.change(day(), { target: { value: 'other' } })
    const date = screen.getByLabelText<HTMLInputElement>('Date')
    const btn = () => screen.getByRole('button', { name: 'Put on this day' }) as HTMLButtonElement
    for (const bad of ['', '1066-10-14', '2999-01-01']) { fireEvent.change(date, { target: { value: bad } }); expect(btn().disabled, bad).toBe(true) }
    fireEvent.change(date, { target: { value: '2024-11-06' } })
    put()
    expect(book().photos[2].setDay).toBe('2024-11-06')
    expect(said()).toBe('1 photo put on Day 2 · 6 Nov 2024 and picked. Every photo has a day.')
    expect(headings().map((h) => h?.slice(0, 5))).toEqual(['Day 1', 'Day 2', 'Day 3'])
  })

  it('a guessed or hand-set date can be changed and taken away; a camera date has no such button', () => {
    const { book } = setup([...trip, guess])
    expect(screen.getAllByRole('button', { name: /^Change the date of/ })).toHaveLength(1)
    const mark = () => screen.getByRole('button', { name: /^Change the date of IMG-20241105/ })
    fireEvent.click(mark())
    expect(mark().getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(day(), { target: { value: '2024-11-07' } }); put()
    expect(book().photos[2].setDay).toBe('2024-11-07')
    expect(mark().title).toContain('Date set by you')
    fireEvent.click(mark())
    fireEvent.click(screen.getByRole('button', { name: 'Take the date away' }))
    expect(book().photos[2].setDay).toBeNull()
    expect(book().picks).toEqual([])
    expect(said()).toBe('Date taken away from 1 photo. 1 photo has no date.')
    // and back to what the name says
    fireEvent.click(tile(guess.id))
    fireEvent.click(screen.getByRole('button', { name: 'Use the date in the name' }))
    expect('setDay' in book().photos[2]).toBe(false)
    expect(book().picks).toEqual([guess.id])
    expect(mark().title).toContain('Date from the file name')
  })

  it('offered dates outside the trip can be taken for many photos at once, each on its own day', () => {
    const more = item('IMG-20241226-WA0002.jpg')
    const { book } = setup([...trip, late, more, ...none(1)])
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use the dates in the names' }))
    expect(book().photos.slice(2).map((p) => p.setDay)).toEqual(['2024-12-24', '2024-12-26', undefined])
    expect(book().picks).toEqual([late.id, more.id])
    expect(said()).toBe('2 photos put on the days in their names and picked. 1 photo still has no date.')
  })

  it('200 photos: select all, or a range with Shift, or by touch with Select a range', () => {
    const { book } = setup([...trip, ...none(200)])
    fireEvent.click(tile('x002.jpg'))
    fireEvent.click(tile('x010.jpg'), { shiftKey: true })
    expect(selectedCount()).toBe('9 selected')
    fireEvent.click(tile('x005.jpg'), { shiftKey: true }) // the range is taken back
    expect(selectedCount()).toBe('4 selected')
    fireEvent.click(tile('x007.jpg')) // starts another range, keeping the first
    fireEvent.click(screen.getByRole('button', { name: 'Select a range' }))
    fireEvent.click(tile('x009.jpg'))
    expect(selectedCount()).toBe('7 selected')
    expect(screen.getByRole('button', { name: 'Select a range' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Clear the selection' }))
    expect(screen.queryByTestId('date-bar')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
    expect(selectedCount()).toBe('200 selected')
    fireEvent.change(day(), { target: { value: '2024-11-05' } })
    const t = performance.now()
    put()
    expect(performance.now() - t).toBeLessThan(1000)
    expect(book().picks).toHaveLength(200)
  })

  it('by keyboard: one tab stop, arrows move, Shift extends, Ctrl+A takes all, Escape clears', async () => {
    const { book } = setup([...trip, ...none(200)])
    fireEvent.click(screen.getByRole('button', { name: 'Put them on a day' }))
    expect(document.activeElement).toBe(tile('x000.jpg'))
    const stops = Array.from(document.querySelectorAll<HTMLElement>('[data-date-tile]')).filter((e) => e.tabIndex === 0)
    expect(stops).toEqual([tile('x000.jpg')])
    const key = (k: string, o: object = {}) => fireEvent.keyDown(document.activeElement!, { key: k, ...o })
    key('ArrowRight')
    expect(document.activeElement).toBe(tile('x001.jpg'))
    key('ArrowDown', { shiftKey: true }) // 7 columns in the test's 960 px
    expect(document.activeElement).toBe(tile('x008.jpg'))
    expect(selectedCount()).toBe('8 selected')
    key('ArrowUp', { shiftKey: true })
    expect(selectedCount()).toBe('1 selected')
    key('End', { shiftKey: true }) // far outside the rendered window
    expect(document.activeElement).toBe(tile('x199.jpg'))
    expect(selectedCount()).toBe('199 selected')
    key('Escape')
    expect(screen.queryByTestId('date-bar')).toBeNull()
    expect(document.activeElement).toBe(tile('x199.jpg'))
    key('Home')
    expect(document.activeElement).toBe(tile('x000.jpg'))
    key(' ', { shiftKey: true })
    key('a', { ctrlKey: true })
    expect(selectedCount()).toBe('200 selected')
    fireEvent.change(day(), { target: { value: '2024-11-05' } }); put()
    expect(book().picks).toHaveLength(200)
    expect(document.activeElement).toBe(screen.getByTestId('dates-text')) // nothing left to select: not lost
  })

  it('undoing drops photos from the selection that can no longer be changed', () => {
    const { api } = setup([...trip, ...none(2)])
    fireEvent.click(tile('x000.jpg'))
    fireEvent.change(day(), { target: { value: '2024-11-05' } }); put()
    fireEvent.click(tile('x001.jpg'))
    act(() => api().undo())
    expect(selectedCount()).toBe('1 selected')
  })

  it('auto-picking a new book keeps the photos already put on a day', async () => {
    const feat: Features = { sharpness: 2000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: '0' }
    const features = new Map<string, Features>([['a.jpg', feat], ['x000.jpg', { ...feat, isScreenshot: true }]])
    const s = setup([...trip, ...none(1)], { autoPick: true, features, phase: 'thumbnails' })
    fireEvent.click(tile('x000.jpg'))
    fireEvent.change(day(), { target: { value: '2024-11-05' } }); put()
    s.rerender('done')
    await waitFor(() => expect(s.book().picks).toContain('a.jpg'))
    expect(s.book().picks).toContain('x000.jpg')
  })
})

describe('existing books', () => {
  it('opening one with sent photos changes nothing and leaves nothing to save', async () => {
    const page = { id: 'p', kind: 'content' as const, background: 'plain' as const, day: 1, elements: [] }
    const { book, api, start } = setup([...trip, guess, late], { book: { pages: [page], picks: ['a.jpg'], dateRange: ['2024-11-05', '2024-11-07'] } })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(book()).toBe(start)
    expect(api().canUndo).toBe(false)
    expect(api().saveState).toBe('saved')
  })
})

describe('the editor\'s photo picker', () => {
  it('shows photos on the day they count for, those without a time last', () => {
    const items: MediaItem[] = [{ ...guess, dated: { day: '2024-11-05', from: 'name' } }, ...trip, item('none.jpg')]
    const r = render(
      <AssetContext.Provider value={assets}>
        <PhotoPicker photos={items.map(({ id, relPath, size, takenAt }) => ({ id, relPath, size, takenAt }))} items={items} onPick={() => {}} onCancel={() => {}} />
      </AssetContext.Provider>)
    const g = within(r.container)
    expect(g.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['5 Nov 2024 (2)', '7 Nov 2024 (1)', 'No date (1)'])
    expect(Array.from(r.container.querySelectorAll('.tb-editor__picker-tile')).map((b) => b.getAttribute('title'))).toEqual(['a.jpg', guess.id, 'b.jpg', 'none.jpg'])
  })
})
