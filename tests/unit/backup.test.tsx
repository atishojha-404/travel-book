// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanBackup, copyWhen, digest, lastCopy, reminderDue, type Backup } from '../../src/core/backup'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { setPicks } from '../../src/core/ops'
import { bookKey, toJson } from '../../src/core/serialize'
import type { AssetSource } from '../../src/ui/assets'
import { SaveControls } from '../../src/ui/SaveControls'
import { AUTOSAVE_DELAY_MS, BookProvider, useBook, type PersistResult } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'

const ask = vi.hoisted(() => vi.fn(async () => false))
vi.mock('../../src/platform/keepStorage', () => ({ askToKeepStorage: ask }))

beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')); ask.mockClear() })
afterEach(() => { cleanup(); vi.useRealTimers() })

const at = (y: number, m: number, d: number, h = 14, mi = 5) => new Date(y, m - 1, d, h, mi)
const NOW = at(2026, 12, 23, 18, 0)
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()

describe('what is known of the last copy', () => {
  it('says when in words that stay true', () => {
    expect(copyWhen(at(2026, 12, 23).toISOString(), NOW)).toBe('today at 14:05')
    expect(copyWhen(at(2026, 12, 23, 9, 3).toISOString(), at(2026, 12, 24, 0, 1))).toBe('yesterday at 09:03')
    expect(copyWhen(at(2026, 11, 5).toISOString(), NOW)).toBe('5 Nov at 14:05')
    expect(copyWhen(at(2025, 11, 5).toISOString(), NOW)).toBe('5 Nov 2025')
    expect(copyWhen(at(2026, 12, 31).toISOString(), NOW)).toBe('31 Dec at 14:05') // the clock was wrong then or is now
    expect(copyWhen(at(2026, 12, 31).toISOString(), at(2027, 1, 1))).toBe('yesterday at 14:05')
  })
  it('the reminder is due without a copy, and again only when changed and the copy is over three days old', () => {
    const copy = (days: number): Backup => ({ copy: { at: ago(days), key: 'old', by: 'download' } })
    expect(reminderDue({}, 'k', NOW)).toBe(true)
    expect(reminderDue(copy(9), 'old', NOW)).toBe(false)
    expect(reminderDue(copy(2.9), 'new', NOW)).toBe(false)
    expect(reminderDue(copy(3.1), 'new', NOW)).toBe(true)
    expect(reminderDue(copy(-9), 'new', NOW)).toBe(true) // dated in the future: one of the clocks was wrong
    expect(reminderDue({ copy: { at: null, key: 'old', by: 'file' } }, 'new', NOW)).toBe(true)
    expect(reminderDue({ closedKey: 'k' }, 'k', NOW)).toBe(false) // closed, and nothing has changed since
    expect(reminderDue({ closedKey: 'k' }, 'new', NOW)).toBe(true)
  })
  it('the copy known for a continued book is the later one, and the one it was opened from', () => {
    const download = { at: ago(1), key: 'd', by: 'download' as const }, file = { at: ago(2), key: 'f', by: 'file' as const }
    expect(lastCopy('autosave', { copy: download }, file)).toBe(download)
    expect(lastCopy('autosave', { copy: { ...download, at: ago(5) } }, file)).toBe(file)
    const future = { at: '2999-01-01T00:00:00.000Z', key: 'x', by: 'download' as const }
    expect(lastCopy('autosave', { copy: future }, file)).toBe(file)
    expect(lastCopy('autosave', {}, null)).toBeUndefined()
    expect(lastCopy('file', { copy: download }, file)).toBe(file)
    expect(lastCopy('file', { copy: { ...download, key: 'f' } }, file)).toMatchObject({ by: 'download' })
  })
  it('a damaged record says nothing', () => {
    const good: Backup = { copy: { at: ago(1), key: 'a', by: 'download' }, closedKey: 'b' }
    expect(cleanBackup(good)).toEqual(good)
    for (const v of [null, 5, [], { copy: { at: 'never', key: 'a', by: 'download' } }, { copy: { at: ago(1), key: 1, by: 'download' } }, { copy: { at: ago(1), key: 'a', by: 'x' }, closedKey: 7 }]) expect(cleanBackup(v)).toEqual({})
  })
  it('the digest tells books apart', () => {
    const b = newBook('Goa', 'A')
    expect(digest(b)).toBe(digest({ ...b }))
    expect(digest({ ...b, title: 'Gob' })).not.toBe(digest(b))
  })
})

function controls(opts: { canWrite?: boolean; backup?: Backup; savedProject?: (b: Book) => Book | null; persist?: () => Promise<PersistResult> } = {}) {
  const book = newBook('Goa', 'A')
  const save = vi.fn(async (_k: string, _b: Book, _x?: Backup) => {})
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={book} folderKey="k" save={save} persist={opts.persist ?? (async () => (opts.canWrite ? 'folder' : 'download'))} backup={opts.backup}
      savedProject={opts.savedProject?.(book) ?? null} keep={async () => ({ stored: true })} newestVersionAt={async () => null}>
      <Probe /><SaveControls canWrite={!!opts.canWrite} />
    </BookProvider>)
  return { api: () => api, save, book }
}
const status = () => screen.getByTestId('project-status').textContent

describe('the state beside Save when it downloads', () => {
  it('not backed up, then when it was downloaded, then changed since; undoing the change goes back', async () => {
    const { api, save } = controls()
    expect(status()).toBe('Not backed up')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toMatch(/^Downloaded today at \d\d:\d\d$/))
    // Remembered with the autosave at once, though the book did not change.
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][2]).toMatchObject({ copy: { by: 'download', key: digest(api().book) } })
    act(() => api().apply(setPicks(['a'])))
    expect(status()).toBe('Changed since your download')
    act(() => api().undo())
    expect(status()).toMatch(/^Downloaded today/)
  })
  it('the time stays true past midnight', async () => {
    vi.useFakeTimers({ now: at(2026, 12, 23, 23, 58) })
    controls()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(status()).toBe('Downloaded today at 23:58')
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * 60_000) })
    expect(status()).toBe('Downloaded yesterday at 23:58')
  })
  it('a book opened from its file says so, also once changed', () => {
    const { api } = controls({ savedProject: (b) => b, backup: { copy: { at: ago(1), key: 'x', by: 'file' } } })
    expect(status()).toBe('Matches travelbook.json')
    act(() => api().apply(setPicks(['a'])))
    expect(status()).toBe('Changed since travelbook.json')
  })
  it('later autosaves carry what is known on', async () => {
    vi.useFakeTimers()
    const backup: Backup = { copy: { at: ago(1), key: 'x', by: 'download' } }
    const { api, save } = controls({ backup })
    expect(status()).toBe('Changed since your download')
    act(() => api().apply(setPicks(['a'])))
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 10) })
    expect(save.mock.calls.at(-1)![2]).toEqual(backup)
  })
  it('undoing back to the book already kept is not "saving" for ever', async () => {
    vi.useFakeTimers()
    const { api, save } = controls()
    act(() => api().apply(setPicks(['a'])))
    expect(api().saveState).toBe('pending')
    act(() => api().undo())
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 10) })
    expect(api().saveState).toBe('saved')
    expect(save).not.toHaveBeenCalled()
  })
  it('a failed or declined save is no copy', async () => {
    const { save } = controls({ persist: async () => { throw new Error('no') } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Save failed'))
    expect(save).not.toHaveBeenCalled()
  })
  it('a folder it can write to is as it was, and remembers nothing', async () => {
    const { api, save } = controls({ canWrite: true })
    expect(status()).toBe('Unsaved changes')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toBe('Saved to folder'))
    expect(save).not.toHaveBeenCalled()
    act(() => api().apply(setPicks(['a'])))
    expect(status()).toBe('Unsaved changes')
  })
  it('never goes into the book', async () => {
    const { api } = controls()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(status()).toMatch(/^Downloaded/))
    expect(toJson(api().book)).not.toMatch(/backup|closedKey|download/i)
    expect(bookKey(api().book)).toBe(bookKey(newBook('Goa', 'A')))
  })
})

const items: MediaItem[] = ['a', 'b', 'c'].map((n, i) => ({ id: `${n}.jpg`, relPath: `${n}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-0${5 + i}T10:00:00`, camera: null, orientation: 1, width: 400, height: 300 }))
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
function workspace(opts: { canWrite?: boolean; continued?: boolean; backup?: Backup; failing?: boolean; picks?: string[] } = {}) {
  const book: Book = { ...newBook('Goa', 'A'), photos: items.map(({ id, relPath, size, takenAt }) => ({ id, relPath, size, takenAt })), picks: opts.picks ?? items.map((i) => i.id) }
  const save = vi.fn(async (_k: string, _b: Book, _x?: Backup) => { if (opts.failing) throw new Error('full') })
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={book} folderKey="k" save={save} persist={async () => (opts.canWrite ? 'folder' : 'download')} backup={opts.backup}
      keep={async () => ({ stored: true })} newestVersionAt={async () => null}>
      <Probe />
      <Workspace assets={assets} items={items} videos={[]} features={new Map()} phase="done" autoPick={false} onChangeFolder={() => {}} status={null}
        continued={!!opts.continued} folder={{ name: 'Goa', canWrite: !!opts.canWrite, listVersionFiles: async () => [] } as never} />
    </BookProvider>)
  return { api: () => api, save, book }
}
const LINE = "This book is kept in your browser, which can clear it if you don't come back for a while. Press Save to download a copy."
const line = () => screen.queryByTestId('backup-line')
const build = async (name = 'Build book') => { fireEvent.click(screen.getByRole('button', { name })); await screen.findByTestId('editor') }

describe('the line about the browser\'s copy', () => {
  it('comes with the first build, saves, and then says what happened without leaving', async () => {
    workspace()
    expect(line()).toBeNull()
    expect(ask).not.toHaveBeenCalled()
    await build()
    expect(ask).toHaveBeenCalled()
    expect(line()?.querySelector('p')?.textContent).toBe(LINE)
    fireEvent.click(screen.getByRole('button', { name: 'Save a copy of this book' }))
    await waitFor(() => expect(line()?.querySelector('p')?.textContent).toMatch(/^A copy was downloaded at \d\d:\d\d\./))
    expect(status()).toMatch(/^Downloaded today/)
    fireEvent.click(screen.getByRole('button', { name: 'Crew' })) // gone with the screen it was on
    expect(line()).toBeNull()
  })
  it('can be closed, which is remembered, and stays closed while the book is open', async () => {
    const { api, save } = workspace()
    await build()
    fireEvent.click(screen.getByRole('button', { name: 'Close this message' }))
    expect(line()).toBeNull()
    expect(save.mock.calls.at(-1)![2]).toEqual({ closedKey: digest(api().book) })
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }))
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild layout' }))
    fireEvent.click(screen.getByRole('button', { name: 'Replace my layout' }))
    await screen.findByTestId('editor')
    expect(line()).toBeNull()
  })
  it('on continuing the browser\'s copy: there without a download, not with a fresh one or once closed', () => {
    workspace({ continued: true }); expect(line()).toBeTruthy(); cleanup()
    workspace({ continued: false }); expect(line()).toBeNull(); cleanup()
    const recent: Backup = { copy: { at: new Date(Date.now() - 86_400_000).toISOString(), key: 'other', by: 'download' } }
    workspace({ continued: true, backup: recent }); expect(line()).toBeNull(); cleanup()
    const old: Backup = { copy: { at: new Date(Date.now() - 4 * 86_400_000).toISOString(), key: 'other', by: 'download' } }
    const { book } = workspace({ continued: true, backup: old }); expect(line()).toBeTruthy(); cleanup()
    workspace({ continued: true, backup: { copy: { ...old.copy!, key: digest(book) } } }); expect(line()).toBeNull(); cleanup()
    workspace({ continued: true, backup: { closedKey: digest(book) } }); expect(line()).toBeNull()
  })
  it('does not come or go while someone edits', async () => {
    const { api } = workspace({ continued: true, backup: { copy: { at: new Date(Date.now() - 86_400_000).toISOString(), key: 'other', by: 'download' } } })
    act(() => api().apply(setPicks(['a.jpg'])))
    expect(line()).toBeNull()
    cleanup()
    const second = workspace({ continued: true })
    act(() => second.api().apply(setPicks(['a.jpg'])))
    expect(line()).toBeTruthy()
  })
  it('does not say the browser keeps the book when it could not', async () => {
    vi.useFakeTimers()
    const { api } = workspace({ continued: true, failing: true })
    act(() => api().apply(setPicks(['a.jpg'])))
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 10) })
    expect(line()?.querySelector('p')?.textContent).toBe("This book couldn't be kept in your browser. Press Save to download a copy.")
  })
  it('is never there where Save writes into the folder; only the browser is asked', async () => {
    workspace({ canWrite: true, continued: true })
    expect(line()).toBeNull()
    await build()
    expect(line()).toBeNull()
    expect(ask).toHaveBeenCalled()
  })
})
