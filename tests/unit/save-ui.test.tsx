// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book } from '../../src/core/model'
import { setPicks } from '../../src/core/ops'
import { bookKey } from '../../src/core/serialize'
import { SaveControls } from '../../src/ui/SaveControls'
import { AUTOSAVE_DELAY_MS, BookProvider, useBook, type PersistResult } from '../../src/ui/useBook'
import { ConfirmDialog } from '../../src/ui/ConfirmDialog'
import { UndoRedo } from '../../src/ui/UndoRedo'
import type { NewVersion } from '../../src/platform/versions'

afterEach(() => cleanup())

function setup(opts: { persist?: (b: Book) => Promise<PersistResult>; canWrite?: boolean; base?: Book | null } = {}) {
  const book = newBook('Goa', 'A')
  const persist = vi.fn(opts.persist ?? (async () => 'folder' as const))
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={book} folderKey="k" save={async () => {}} persist={persist} savedProject={opts.base === undefined ? null : opts.base}>
      <Probe />
      <SaveControls canWrite={opts.canWrite ?? true} />
    </BookProvider>,
  )
  return { persist, api: () => api, book }
}
const status = () => screen.getByTestId('project-status').textContent

describe('Save controls', () => {
  it('a sticker saved under a new file name updates the book in memory too, without an undo step', async () => {
    const withSticker: Book = { ...newBook('Goa', 'A'), userStickers: [{ id: 'u1', relPath: 'stickers/u1.png' }] }
    let api!: ReturnType<typeof useBook>
    function Probe() { api = useBook(); return null }
    render(
      <BookProvider initial={withSticker} folderKey="k" save={async () => {}}
        persist={async () => ({ target: 'folder', userStickers: [{ id: 'u1', relPath: 'stickers/u1-2.png' }] })}>
        <Probe />
        <SaveControls canWrite />
      </BookProvider>,
    )
    act(() => api.apply(setPicks(['a'])))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Saved to folder'))
    expect(api.book.userStickers).toEqual([{ id: 'u1', relPath: 'stickers/u1-2.png' }])
    expect(api.book.picks).toEqual(['a'])
    act(() => api.undo()) // back to before the pick: the sticker path stays the new one
    expect(api.book.picks).toEqual([])
    expect(api.book.userStickers).toEqual([{ id: 'u1', relPath: 'stickers/u1-2.png' }])
    expect(api.canUndo).toBe(false)
  })

  it('a setting that undo leaves alone is a change to save, without an undo step', async () => {
    const save = vi.fn(async (_k: string, _b: Book) => {}), book = newBook('Goa', 'A')
    let api!: ReturnType<typeof useBook>
    function Probe() { api = useBook(); return null }
    render(<BookProvider initial={book} folderKey="k" save={save} persist={async () => 'folder'} savedProject={book}><Probe /></BookProvider>)
    act(() => api.apply(setPicks(['a'])))
    act(() => api.applyThroughout((b) => ({ ...b, choosing: { goal: 60 } })))
    act(() => api.undo())
    expect(api.book).toMatchObject({ picks: [], choosing: { goal: 60 } })
    expect(api.canUndo).toBe(false)
    expect(api.projectState).toBe('unsaved')
    await act(async () => { await api.keepDraft() })
    expect(save.mock.lastCall![1].choosing).toEqual({ goal: 60 })
    const before = api.book
    act(() => api.applyThroughout((b) => b))
    expect(api.book).toBe(before)
  })

  it('Ctrl+Z does nothing while a question is open', () => {
    let api!: ReturnType<typeof useBook>
    function Probe() { api = useBook(); return null }
    render(
      <BookProvider initial={newBook('Goa', 'A')} folderKey="k" save={async () => {}}>
        <Probe />
        <UndoRedo />
        <ConfirmDialog title="Sure?" message="m" confirmLabel="Yes" onConfirm={() => {}} onCancel={() => {}} />
      </BookProvider>,
    )
    act(() => api.apply(setPicks(['a'])))
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(api.book.picks).toEqual(['a'])
  })

  it('shows Unsaved changes, saves the current book, then says Saved to folder', async () => {
    const { persist, api } = setup()
    expect(status()).toBe('Unsaved changes')
    act(() => api().apply(setPicks(['a'])))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Saved to folder'))
    expect(persist).toHaveBeenCalledTimes(1)
    expect(persist.mock.calls[0][0].picks).toEqual(['a'])
  })

  it('goes back to Unsaved changes after another edit, and to Saved when undone to the saved book', async () => {
    const { api } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Saved to folder'))
    act(() => api().apply(setPicks(['a'])))
    expect(status()).toBe('Unsaved changes')
    act(() => api().undo())
    expect(status()).toBe('Saved to folder')
  })

  it('a quiet rewrite after a save stays saved and adds no undo step', async () => {
    const { api } = setup()
    act(() => api().apply(setPicks(['a'])))
    await act(async () => { await api().saveProject() })
    expect(api().projectState).toBe('saved')
    const undoable = api().canUndo
    act(() => api().rewriteQuiet((b) => ({ ...b, title: 'Renamed' })))
    expect(api().book.title).toBe('Renamed')
    expect(api().projectState).toBe('saved')
    act(() => api().undo())
    expect(api().book.picks).toEqual([]) // the one undo step is still the pick
    expect(api().book.title).toBe('Renamed') // and the rewrite reached it too
    expect(undoable).toBe(true)
  })

  it('a quiet rewrite of an unsaved book leaves it unsaved', () => {
    const { api } = setup()
    act(() => api().apply(setPicks(['a'])))
    expect(api().projectState).toBe('unsaved')
    act(() => api().rewriteQuiet((b) => ({ ...b, title: 'Renamed' })))
    expect(api().projectState).toBe('unsaved')
  })

  describe('quiet rewrite and the autosave', () => {
    afterEach(() => vi.useRealTimers())
    function mount() {
      vi.useFakeTimers()
      const save = vi.fn(async () => {})
      let api!: ReturnType<typeof useBook>
      function Probe() { api = useBook(); return null }
      const base = newBook('Goa', 'A')
      render(<BookProvider initial={base} folderKey="k" save={save} savedProject={base}><Probe /></BookProvider>)
      return { save, api: () => api }
    }
    const pastDebounce = () => act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2) })

    it('does not autosave an unedited book', async () => {
      const { save, api } = mount()
      act(() => api().rewriteQuiet((b) => ({ ...b, title: 'Renamed' })))
      await pastDebounce()
      expect(save).not.toHaveBeenCalled()
    })

    it('still autosaves an edited book, once, with the rewrite in it', async () => {
      const { save, api } = mount()
      act(() => api().apply(setPicks(['a'])))
      act(() => api().rewriteQuiet((b) => ({ ...b, title: 'Renamed' })))
      await pastDebounce()
      expect(save).toHaveBeenCalledTimes(1)
      expect((save.mock.calls[0] as unknown as [string, Book])[1].title).toBe('Renamed')
    })
  })

  it('a book opened from travelbook.json starts as saved', () => {
    const base = newBook('Goa', 'A')
    // same object as `initial` is what App passes
    const persist = vi.fn(async () => 'folder' as const)
    render(<BookProvider initial={base} folderKey="k" save={async () => {}} persist={persist} savedProject={base}><SaveControls canWrite /></BookProvider>)
    expect(status()).toBe('Saved to folder')
  })

  it('Ctrl+S and Cmd+S save and stop the browser from opening its save dialog', async () => {
    const { persist } = setup()
    const ev = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true, bubbles: true })
    act(() => { window.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(status()).toBe('Saved to folder'))
    const mac = new KeyboardEvent('keydown', { key: 'S', metaKey: true, cancelable: true, bubbles: true })
    act(() => { window.dispatchEvent(mac) })
    expect(mac.defaultPrevented).toBe(true)
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(2))
  })

  it('ignores Ctrl+Shift+S and Ctrl+Alt+S, and plain s', () => {
    const { persist } = setup()
    for (const init of [{ key: 's', ctrlKey: true, shiftKey: true }, { key: 's', ctrlKey: true, altKey: true }, { key: 's' }]) {
      const ev = new KeyboardEvent('keydown', { ...init, cancelable: true, bubbles: true })
      act(() => { window.dispatchEvent(ev) })
      expect(ev.defaultPrevented).toBe(false)
    }
    expect(persist).not.toHaveBeenCalled()
  })

  it('does not save behind an open confirmation dialog', () => {
    const { persist } = setup()
    const d = document.createElement('div'); d.setAttribute('role', 'alertdialog'); document.body.append(d)
    const ev = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true, bubbles: true })
    act(() => { window.dispatchEvent(ev) })
    d.remove()
    expect(persist).not.toHaveBeenCalled()
  })

  it('shows a failed save and stays unsaved so it can be retried', async () => {
    let fail = true
    const { persist } = setup({ persist: async () => { if (fail) throw new Error('disk full'); return 'folder' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/disk full/))
    expect(status()).toMatch(/Save failed/)
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Saved to folder'))
    expect(persist).toHaveBeenCalledTimes(2)
  })

  it('clears a failed save once the book changes again', async () => {
    const { api } = setup({ persist: async () => { throw new Error('disk full') } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    act(() => api().apply(setPicks(['a'])))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(status()).toBe('Unsaved changes')
  })

  it('a declined overwrite question is not shown as a failure', async () => {
    const { persist } = setup({ persist: async () => { throw Object.assign(new Error('Save cancelled'), { name: 'SaveCancelled' }) } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(persist).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByRole('alert')).toBeNull()
    expect(status()).toBe('Unsaved changes')
  })

  it('in a read-only folder the save is a download and says so', async () => {
    setup({ canWrite: false, persist: async () => 'download' })
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('title')).toMatch(/download/i)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toMatch(/^Downloaded today at \d\d:\d\d$/))
  })

  it('does not start a second save while one is running', async () => {
    let release!: () => void
    const { persist } = setup({ persist: () => new Promise((r) => { release = () => r('folder') }) })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(persist).toHaveBeenCalledTimes(1)
    await act(async () => release())
  })

  it('shows a warning when the previous copy could not be kept, and clears it on the next save', async () => {
    let n = 0
    const { api } = setup({ persist: async () => (n++ === 0 ? { target: 'folder', versionWarning: 'disk full' } : { target: 'folder' }) })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Saved, but the previous copy could not be kept: disk full'))
    expect(api().projectWarning).toBe('disk full')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Saved to folder'))
    expect(api().projectWarning).toBeNull()
  })
})

describe('earlier versions kept by the provider', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })
  const MIN = 60_000
  type Newest = { at: number; json: string } | null
  function mount(opts: { newest?: () => Promise<Newest>; keep?: (v: NewVersion) => Promise<{ stored: boolean }>; folderKey?: string } = {}) {
    vi.useFakeTimers()
    const keep = vi.fn(opts.keep ?? (async () => ({ stored: true })))
    let api!: ReturnType<typeof useBook>
    function Probe() { api = useBook(); return null }
    render(
      <BookProvider initial={newBook('Goa', 'A')} folderKey={opts.folderKey ?? 'Goa|3|10'} save={async () => {}} keep={keep}
        newestVersionAt={opts.newest ?? (async () => null)}>
        <Probe />
      </BookProvider>,
    )
    return { keep, api: () => api }
  }
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const edit = async (api: () => ReturnType<typeof useBook>, picks: string[]) => {
    act(() => api().apply(setPicks(picks)))
    await wait(AUTOSAVE_DELAY_MS * 2)
  }
  const reasons = (keep: ReturnType<typeof vi.fn>) => keep.mock.calls.map((c) => (c[0] as NewVersion).reason)

  it('keeps an automatic version at the first autosave, then again only 10 minutes later', async () => {
    const { keep, api } = mount()
    await wait(0)
    await edit(api, ['a'])
    expect(reasons(keep)).toEqual(['auto'])
    expect((keep.mock.calls[0][0] as NewVersion).book.picks).toEqual(['a'])
    expect((keep.mock.calls[0][0] as NewVersion).folderKey).toBe('Goa|3|10')
    await wait(5 * MIN)
    await edit(api, ['b'])
    expect(reasons(keep)).toEqual(['auto'])
    await wait(5 * MIN)
    await edit(api, ['c'])
    expect(reasons(keep)).toEqual(['auto', 'auto'])
    expect((keep.mock.calls[1][0] as NewVersion).book.picks).toEqual(['c'])
  })

  it('opening alone keeps nothing', async () => {
    const { keep } = mount()
    await wait(20 * MIN)
    expect(keep).not.toHaveBeenCalled()
  })

  it('waits 10 minutes after the newest stored version', async () => {
    const { keep, api } = mount({ newest: async () => ({ at: Date.now() - 3 * MIN, json: '{}' }) })
    await wait(0)
    await edit(api, ['a'])
    expect(keep).not.toHaveBeenCalled()
    await wait(7 * MIN)
    await edit(api, ['b'])
    expect(reasons(keep)).toEqual(['auto'])
  })

  it('no automatic version when the newest stored version holds the same book (compared in canonical form)', async () => {
    const same = { ...newBook('Goa', 'A'), picks: ['a'] }
    const { keep, api } = mount({ newest: async () => ({ at: Date.now() - 20 * MIN, json: bookKey(same) }) })
    await wait(0)
    await edit(api, ['a'])
    expect(keep).not.toHaveBeenCalled()
  })

  it('no automatic version while the newest is still being read', async () => {
    const { keep, api } = mount({ newest: () => new Promise(() => {}) })
    await edit(api, ['a'])
    expect(keep).not.toHaveBeenCalled()
  })

  it('keepVersion keeps the book as it was at the call, even when an edit follows at once', async () => {
    const { keep, api } = mount()
    act(() => { void api().keepVersion('before-build'); api().apply(setPicks(['x'])) })
    await wait(0)
    expect(keep).toHaveBeenCalledTimes(1)
    expect((keep.mock.calls[0][0] as NewVersion).reason).toBe('before-build')
    expect((keep.mock.calls[0][0] as NewVersion).book.picks).toEqual([])
    expect(api().book.picks).toEqual(['x'])
  })

  it('two quick calls are both kept, one after the other, in order', async () => {
    const releases: (() => void)[] = []
    const { keep, api } = mount({ keep: () => new Promise((r) => { releases.push(() => r({ stored: true })) }) })
    act(() => { void api().keepVersion('before-build'); api().apply(setPicks(['x'])) })
    act(() => { void api().keepVersion('before-page-size'); api().apply(setPicks(['y'])) })
    await wait(0)
    expect(keep).toHaveBeenCalledTimes(1) // the second waits for the first
    await act(async () => releases[0]())
    await wait(0)
    expect(reasons(keep)).toEqual(['before-build', 'before-page-size'])
    expect((keep.mock.calls[1][0] as NewVersion).book.picks).toEqual(['x'])
    await act(async () => releases[1]())
  })

  it('a failed version resolves not stored, and the edit still applies', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { api } = mount({ keep: async () => { throw new Error('quota') } })
    let r: unknown
    await act(async () => { const p = api().keepVersion('before-style'); api().apply(setPicks(['x'])); r = await p })
    expect(r).toEqual({ stored: false })
    expect(api().book.picks).toEqual(['x'])
    expect(warn).toHaveBeenCalled()
  })

  it('a throttled reason is kept at most once per window, counted from the call it let through', async () => {
    const { keep, api } = mount()
    const style = () => api().keepVersion('before-style', undefined, { throttleMs: 2 * MIN })
    let r: unknown
    await act(async () => { await style(); r = await style() })
    expect(r).toEqual({ stored: false })
    await act(async () => { await api().keepVersion('before-build') }) // other reasons are not throttled
    await wait(MIN)
    await act(async () => { await style() })
    expect(reasons(keep)).toEqual(['before-style', 'before-build'])
    await wait(MIN)
    await act(async () => { await style() })
    expect(reasons(keep)).toEqual(['before-style', 'before-build', 'before-style'])
  })

  it('after an automatic version is not stored, waits 10 minutes before trying again', async () => {
    const { keep, api } = mount({ keep: async () => ({ stored: false }) })
    await wait(0)
    await edit(api, ['a'])
    expect(reasons(keep)).toEqual(['auto'])
    await wait(MIN)
    await edit(api, ['b'])
    expect(reasons(keep)).toEqual(['auto'])
    await wait(9 * MIN)
    await edit(api, ['c'])
    expect(reasons(keep)).toEqual(['auto', 'auto'])
  })

  it('with no folder, nothing is kept', async () => {
    const { keep, api } = mount({ folderKey: '' })
    let r: unknown
    await act(async () => { r = await api().keepVersion('before-build') })
    await edit(api, ['a'])
    expect(r).toEqual({ stored: false })
    expect(keep).not.toHaveBeenCalled()
  })
})
