// @vitest-environment happy-dom
// What a person sees of opening without internet: the start screen's line, and the new version offered in an open trip.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { setPicks } from '../../src/core/ops'
import type { OfflineState } from '../../src/offline/page'

const now = vi.hoisted(() => ({ state: { kind: 'none', bytes: 0, update: false } as OfflineState, online: true, allow: vi.fn(), tell: new Set<() => void>() }))
vi.mock('../../src/offline/page', async () => {
  const { useSyncExternalStore } = await import('react')
  const sub = (f: () => void) => { now.tell.add(f); return () => { now.tell.delete(f) } }
  return { useOffline: () => useSyncExternalStore(sub, () => now.state), useOnline: () => useSyncExternalStore(sub, () => now.online), offline: { allow: now.allow, start() {} } }
})
import type { AssetSource } from '../../src/ui/assets'
import { OfflineLine } from '../../src/ui/OfflineLine'
import { restart } from '../../src/ui/restart'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'
vi.mock('../../src/ui/restart', () => ({ restart: vi.fn() }))

const state = (s: Partial<OfflineState>, online = true) => act(() => { now.state = { ...now.state, ...s }; now.online = online; for (const f of now.tell) f() })
beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')); now.state = { kind: 'none', bytes: 0, update: false }; now.online = true; vi.mocked(restart).mockClear(); now.allow.mockClear() })
afterEach(() => { cleanup(); Reflect.deleteProperty(document, 'visibilityState') })
const line = () => screen.getByTestId('offline-line')

describe('the line on the start screen', () => {
  it('says how it stands, in one place that is there from the start', () => {
    render(<OfflineLine />)
    expect(line().textContent).toBe('')
    state({ kind: 'getting' }); expect(line().textContent).toBe('Getting ready to work without internet…')
    state({ kind: 'ready' }); expect(line().textContent).toBe('Ready to use without internet')
    state({}, false); expect(line().textContent).toBe('No internet. Everything still works.')
    state({ kind: 'unknown' }, false); expect(line().textContent).toBe('')
    state({ kind: 'none' }, false); expect(line().textContent).toBe('No internet. Some parts may not work until it is back.')
  })
  it('is not there where the browser or the build has no part in it', () => {
    now.state = { kind: 'off', bytes: 0, update: false }
    render(<OfflineLine />)
    expect(screen.queryByTestId('offline-line')).toBeNull()
  })
  it('asks with the data saver on, and offers a new version', () => {
    render(<OfflineLine />)
    state({ kind: 'ask', bytes: 6_365_802 })
    fireEvent.click(screen.getByRole('button', { name: 'Keep the app on this device (6.4 MB)' }))
    expect(now.allow).toHaveBeenCalledOnce()
    state({ kind: 'ready', update: true })
    expect(line().textContent).toContain('A new version is ready')
    fireEvent.click(screen.getByRole('button', { name: 'Use it now' }))
    expect(restart).toHaveBeenCalledOnce()
  })
  it('is read out for news only, not at every visit', () => {
    render(<OfflineLine />)
    const live = () => line().getAttribute('aria-live')
    state({ kind: 'ready' }); expect(live()).toBe('off')
    state({ kind: 'getting' }); expect(live()).toBe('off')
    state({ kind: 'ready' }); expect(live()).toBe('polite')
    state({}, false); expect(live()).toBe('polite')
  })
})

const items: MediaItem[] = ['a', 'b'].map((n, i) => ({ id: `${n}.jpg`, relPath: `${n}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-05T0${i + 6}:00:00`, camera: 'c', orientation: 1, width: 400, height: 300 }))
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
function trip(save: (k: string, b: Book) => Promise<void> = async () => {}, keep: () => Promise<{ stored: boolean }> = async () => ({ stored: true }), continued = false) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={{ ...newBook('Goa', 'A'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })) }} folderKey="k" save={save} keep={keep} newestVersionAt={async () => null}
      persist={async () => 'download'}>
      <Probe /><Workspace assets={assets} items={items} videos={[]} features={new Map()} phase="done" autoPick={false} onChangeFolder={() => {}} continued={continued} status={null} />
    </BookProvider>)
  return () => api
}
const offered = () => screen.queryByTestId('update-line')
const use = () => screen.getByRole('button', { name: 'Use it now' }) as HTMLButtonElement

describe('a new version while a trip is open', () => {
  it('is there as a trip opens, and can be closed', () => {
    now.state = { kind: 'ready', bytes: 0, update: true }
    trip()
    expect(offered()!.textContent).toContain('A new version is ready')
    fireEvent.click(screen.getByRole('button', { name: 'Close this message' }))
    expect(offered()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Crew' })); expect(offered()).toBeNull()
  })
  it('never stands under the line about the only copy: that one goes first', () => {
    now.state = { kind: 'ready', bytes: 0, update: true }
    trip(undefined, undefined, true)
    expect(screen.queryByTestId('backup-line')).not.toBeNull(); expect(offered()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close this message' }))
    expect(screen.queryByTestId('backup-line')).toBeNull(); expect(offered()).not.toBeNull()
  })
  it('goes away when the new version was given up', () => {
    now.state = { kind: 'ready', bytes: 0, update: true }
    trip(); state({ kind: 'none', update: false }); expect(offered()).toBeNull()
  })
  it('moves nothing under someone\'s hands: it waits for another step, or until they look elsewhere', () => {
    trip(); state({ kind: 'ready', update: true })
    expect(offered()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Crew' })); expect(offered()).not.toBeNull()
    cleanup(); now.state = { kind: 'ready', bytes: 0, update: false }
    trip(); state({ update: true }); expect(offered()).toBeNull()
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(offered()).not.toBeNull()
  })
  it('keeps the last edits first, however fresh', async () => {
    now.state = { kind: 'ready', bytes: 0, update: true }
    const kept: string[][] = []; let done = () => {}
    const api = trip((_k, b) => { kept.push(b.picks); return new Promise((ok) => { done = ok }) })
    act(() => api().apply(setPicks(['a.jpg'])))
    fireEvent.click(use())
    await waitFor(() => expect(kept).toEqual([['a.jpg']]))
    act(() => api().apply(setPicks(['b.jpg']))) // while that was being written
    done(); await waitFor(() => expect(kept).toEqual([['a.jpg'], ['b.jpg']]))
    expect(restart).not.toHaveBeenCalled()
    await act(async () => { done() })
    await waitFor(() => expect(restart).toHaveBeenCalledOnce())
  })
  it('says that the book is kept though the write before the last one ended after it', async () => {
    const done: (() => void)[] = []
    const api = trip(() => new Promise((ok) => { done.push(ok) }))
    act(() => api().apply(setPicks(['a.jpg']))); act(() => { void api().keepDraft() })
    act(() => api().apply(setPicks(['b.jpg']))); act(() => { void api().keepDraft() })
    await act(async () => { done[1]() }); expect(api().saveState).toBe('saved')
    await act(async () => { done[0]() }); expect(api().saveState).toBe('saved')
  })
  it('waits for an earlier version that is still being kept', async () => {
    now.state = { kind: 'ready', bytes: 0, update: true }
    let done = (_: { stored: boolean }) => {}
    const api = trip(undefined, () => new Promise((ok) => { done = ok }))
    act(() => { void api().keepVersion('before-build') })
    fireEvent.click(use()); await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(restart).not.toHaveBeenCalled()
    await act(async () => { done({ stored: true }) }); await waitFor(() => expect(restart).toHaveBeenCalledOnce())
  })
  it('commits what is being typed', async () => {
    now.state = { kind: 'ready', bytes: 0, update: true }
    const kept: Book[] = []
    trip(async (_k, b) => { kept.push(b) })
    fireEvent.click(screen.getByRole('button', { name: 'Crew' }))
    const name = screen.getByRole('textbox', { name: 'New person name' }) as HTMLInputElement
    fireEvent.change(name, { target: { value: 'Asha' } })
    fireEvent.click(use())
    // A name that was not added is in no book: that is for the person to finish.
    await waitFor(() => expect(screen.getByTestId('update-line').textContent).toContain('Add or clear the name you typed first'))
    expect(document.activeElement).toBe(name); expect(restart).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Add person' })); fireEvent.click(use())
    await waitFor(() => expect(restart).toHaveBeenCalledOnce())
    expect(kept.at(-1)!.crew.map((m) => m.name)).toEqual(['Asha'])
  })
  it('does not lose what the browser cannot keep', async () => {
    now.state = { kind: 'ready', bytes: 0, update: true }
    const api = trip(async () => { throw new Error('full') })
    act(() => api().apply(setPicks(['a.jpg'])))
    fireEvent.click(use())
    await waitFor(() => expect(screen.getByTestId('update-line').textContent).toContain('could not be kept in this browser'))
    expect(restart).not.toHaveBeenCalled()
    await act(async () => { await api().saveProject() }) // a copy was downloaded
    fireEvent.click(use()); await waitFor(() => expect(restart).toHaveBeenCalledOnce())
  })
})
