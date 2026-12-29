// @vitest-environment happy-dom
// The button that loads the page anew where the words of a failed export say to: only once the book is kept, and back
// to the Export screen of the same trip.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book } from '../../src/core/model'
import type { TripFolder } from '../../src/platform/folder'
import { forgetBack, readBack } from '../../src/ui/comeBack'
import { ExportScreen } from '../../src/ui/ExportScreen'
import { restart } from '../../src/ui/restart'
import { BookProvider, useBook } from '../../src/ui/useBook'
vi.mock('../../src/ui/restart', () => ({ restart: vi.fn() }))

const LOST = 'Failed to fetch dynamically imported module: https://x/a.js'
const base: TripFolder = { name: 'Goa 2024', canWrite: true, listVersionFiles: async () => [], removeVersionFile: async () => {}, async *list() {}, readText: async () => null, writeFile: async () => {}, getFile: async () => null }
const FOLDERS = { writable: base, readOnly: { ...base, canWrite: false }, device: { ...base, canWrite: false, device: 'id1' } }
const button = () => screen.queryByRole('button', { name: 'Reload the page' }) as HTMLButtonElement | null
const titled = (t: string) => (b: Book) => ({ ...b, title: t })

function setup(o: { folder?: TripFolder; why?: string; save?: (k: string, b: Book) => Promise<void>; saveFirst?: () => Promise<void>; byHand?: boolean; persist?: () => Promise<'folder' | 'download'> } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const fails = async () => { throw new TypeError(o.why ?? LOST) }
  const book = newBook('Goa', 'Asha')
  book.pages = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, kind: i ? 'content' as const : 'cover' as const, background: 'lined' as const, elements: [] }))
  render(
    <BookProvider initial={book} folderKey="key1" save={o.save ?? (async () => {})} saveFirst={o.saveFirst} byHand={o.byHand} persist={o.persist ?? (async () => 'folder')} keep={async () => ({ stored: true })} newestVersionAt={async () => null}>
      <Probe /><ExportScreen items={[]} folder={o.folder ?? base} folderKey="key1" run={fails} share={fails} booklet={fails} />
    </BookProvider>)
  return () => api
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const reach = (ours: boolean) => vi.stubGlobal('fetch', async () => new Response(ours ? 'travel-book-offline|' : '<h1>Hotel</h1>'))
beforeEach(() => { reach(true); vi.mocked(restart).mockClear(); sessionStorage.clear() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('the button to reload', () => {
  it('stands beside the words that say so, for every kind of export', async () => {
    setup()
    for (const name of ['Export PDFs', 'Make flipbook', 'Make spread images', 'Make booklet', 'Make test sheet']) {
      press(name); await waitFor(() => expect(screen.getAllByText(/reload the page, then export again/).length, name).toBeGreaterThan(0)); expect(button(), name).not.toBeNull()
      cleanup(); setup()
    }
  })
  it('is not there where a reload is no help', async () => {
    reach(false); setup(); press('Export PDFs'); await screen.findByText(/needs internet/); expect(button()).toBeNull()
    cleanup(); setup({ why: 'out of memory' }); press('Export PDFs'); await screen.findByText(/out of memory/); expect(button()).toBeNull()
  })
  it('reloads only once the last change is kept', async () => {
    const kept: string[] = []; let done = () => {}
    const api = setup({ save: (_k, b) => { kept.push(b.title); return new Promise((ok) => { done = ok }) } })
    press('Export PDFs'); await waitFor(() => expect(button()).not.toBeNull())
    act(() => api().apply(titled('Goa and back')))
    fireEvent.click(button()!); await waitFor(() => expect(kept).toEqual(['Goa and back']))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 20)) }); expect(restart).not.toHaveBeenCalled(); expect(button()!.disabled).toBe(true)
    await act(async () => { done() }); await waitFor(() => expect(restart).toHaveBeenCalledOnce())
  })
  it('does not reload a book that could not be kept, and says so; once it is saved it does', async () => {
    const api = setup({ save: async () => { throw new Error('full') } })
    press('Export PDFs'); await waitFor(() => expect(button()).not.toBeNull())
    act(() => api().apply(titled('Goa and back'))); button()!.focus(); fireEvent.click(button()!)
    expect((await screen.findByText(/could not be kept in this browser/)).textContent).toBe('The last changes could not be kept in this browser. Press Save first, then reload the page.')
    expect(restart).not.toHaveBeenCalled(); expect(readBack()).toBeNull(); expect(document.activeElement).toBe(button())
    await act(async () => { await api().saveProject() }); fireEvent.click(button()!); await waitFor(() => expect(restart).toHaveBeenCalledOnce())
  })
  it('waits while something else runs', async () => {
    const api = setup({ persist: () => new Promise(() => {}) })
    press('Export PDFs'); await waitFor(() => expect(button()).not.toBeNull())
    act(() => { void api().saveProject() }); expect(button()!.disabled).toBe(true)
  })
  it('keeps a book from a file chosen by hand, which is nowhere else, though it was not changed', async () => {
    const save = vi.fn(async () => {}), saveFirst = vi.fn(async () => {})
    setup({ folder: FOLDERS.readOnly, save, saveFirst, byHand: true }); press('Export PDFs'); await waitFor(() => expect(button()).not.toBeNull()); fireEvent.click(button()!)
    await waitFor(() => expect(restart).toHaveBeenCalledOnce()); expect(saveFirst).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled()
  })
  it('writes no other book that was not changed here: another window may have kept a newer one', async () => {
    const save = vi.fn(async () => {}), saveFirst = vi.fn(async () => {})
    setup({ folder: FOLDERS.device, save, saveFirst }); press('Export PDFs'); await waitFor(() => expect(button()).not.toBeNull()); fireEvent.click(button()!)
    await waitFor(() => expect(restart).toHaveBeenCalledOnce()); expect(save).not.toHaveBeenCalled(); expect(saveFirst).not.toHaveBeenCalled()
  })
  it.each([['device', /opens again by itself/, 'id1'], ['writable', /open “Goa 2024” again and press Continue/, undefined], ['readOnly', /open “Goa 2024” again and press Continue/, undefined]] as const)('says what comes then, and leaves a note for it: %s', async (kind, words, trip) => {
    setup({ folder: FOLDERS[kind] }); press('Export PDFs'); await screen.findByText(words)
    fireEvent.click(button()!); await waitFor(() => expect(restart).toHaveBeenCalledOnce())
    expect(readBack()).toEqual({ key: 'key1', ...(trip ? { trip } : {}) })
    forgetBack(); expect(readBack()).toBeNull()
  })
})
