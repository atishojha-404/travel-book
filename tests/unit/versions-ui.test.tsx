// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { setBookInfo } from '../../src/core/crew'
import { toJson } from '../../src/core/serialize'
import type { TripFolder } from '../../src/platform/folder'
import { NAMED_FULL, type Belongs, type NewVersion, type Version } from '../../src/platform/versions'
import type { RelinkInfo } from '../../src/ui/RelinkSummary'
import { VersionsDialog, type VersionsDeps } from '../../src/ui/VersionsDialog'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

const KEY = 'Ladakh|2|300'
const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString()
const item = (id: string, relPath: string, size: number): MediaItem =>
  ({ id, relPath, size, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: 100, height: 100 })
const ITEMS = [item('i1', 'b/IMG_1.JPG', 100), item('i2', 'IMG_2.JPG', 200)]
const withPhotos = (title: string, photos: Book['photos']): Book => ({ ...newBook(title, 'A'), photos })
const HERE = [{ id: 'i2', relPath: 'IMG_2.JPG', size: 200, takenAt: null }]

let n = 0
function version(over: Partial<Version> & { book: Book }): Version {
  return { id: `v${++n}`, folderName: 'Ladakh', folderKey: KEY, savedAt: at(21, 9, 41), reason: 'auto', pages: 48, ...over }
}

/** An in-memory version store standing in for IndexedDB. */
function fakeStore(initial: Version[]) {
  let all = [...initial]
  const kept: NewVersion[] = []
  const sort = (vs: Version[]) => [...vs].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
  const deps: VersionsDeps = {
    listVersions: vi.fn(async (name: string, belongs: Belongs) => sort(all.filter((v) => v.folderName === name && belongs(v.book, v)))),
    deleteVersion: vi.fn(async (d: Version) => { all = all.filter((v) => v.id !== d.id) }),
    deleteAllVersions: vi.fn(async (name: string, belongs: Belongs) => { all = all.filter((v) => !(v.folderName === name && belongs(v.book, v))) }),
  }
  const keep = vi.fn(async (v: NewVersion): Promise<{ stored: boolean; refused?: string; full?: boolean }> => {
    kept.push(v)
    if (v.reason === 'named' && opts.refuse) return { stored: false, refused: NAMED_FULL }
    all.push(version({ folderKey: v.folderKey, reason: v.reason, ...(v.label ? { label: v.label } : {}), book: v.book, savedAt: new Date(2026, 11, 22).toISOString(), pages: v.book.pages.length }))
    return { stored: true }
  })
  const opts = { refuse: false }
  return { deps, keep, kept, opts, all: () => all }
}

function setup(store: ReturnType<typeof fakeStore>, o: { folder?: TripFolder | null; initial?: Book; items?: MediaItem[] } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onClose = vi.fn()
  const onRestored = vi.fn<(info: RelinkInfo | null) => void>()
  const initial = o.initial ?? withPhotos('Now', HERE)
  render(
    <BookProvider initial={initial} folderKey={KEY} save={async () => {}} keep={store.keep} newestVersionAt={async () => null}>
      <Probe />
      <VersionsDialog folder={o.folder ?? null} folderKey={KEY} items={o.items ?? ITEMS} onClose={onClose} onRestored={onRestored} deps={store.deps} />
    </BookProvider>,
  )
  return { api: () => api, onClose, onRestored, initial }
}

const rows = () => screen.getAllByTestId('version-row')

describe('Versions dialog', () => {
  it('lists browser versions newest first with time, reason and pages', async () => {
    const store = fakeStore([
      version({ savedAt: at(20, 18, 5), reason: 'before-build', pages: 1, book: withPhotos('a', HERE) }),
      version({ savedAt: at(21, 9, 41), reason: 'named', label: 'Before Ladakh edits', book: withPhotos('b', HERE) }),
      version({ savedAt: at(21, 8, 0), reason: 'named', book: withPhotos('c', HERE) }),
      // Another trip's folder of the same name: not listed.
      version({ folderKey: 'Ladakh|9|999', savedAt: at(21, 10, 0), book: withPhotos('other', [{ id: 'z', relPath: 'Z.JPG', size: 5, takenAt: null }]) }),
    ])
    setup(store)
    expect(screen.getByRole('dialog', { name: 'Earlier versions' })).toBeTruthy()
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(rows()[0].textContent).toContain('21 Dec, 09:41')
    expect(rows()[0].textContent).toContain('Before Ladakh edits')
    expect(rows()[0].textContent).toContain('48 pages')
    expect(rows()[1].textContent).toContain('Saved by you')
    expect(rows()[2].textContent).toContain('20 Dec, 18:05')
    expect(rows()[2].textContent).toContain('Before rebuilding the layout')
    expect(rows()[2].textContent).toContain('1 page')
  })

  it('lists the versions of a book with no photos when they are of this folder key', async () => {
    const store = fakeStore([version({ reason: 'before-fresh', book: newBook('Empty', 'A') })])
    setup(store, { initial: newBook('Empty', 'A'), items: [] })
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0].textContent).toContain('Before starting fresh')
  })

  it('lists the versions that count towards the limits, also when most of their photos are gone from the folder', async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, relPath: `m${i}.JPG`, size: 1000 + i, takenAt: null }))
    setup(fakeStore([version({ folderKey: 'Ladakh|41|9', book: withPhotos('Before', [...HERE, ...many]) })]))
    await waitFor(() => expect(rows()).toHaveLength(1))
  })

  it("Delete all versions does not reach another trip that has one of this book's two photos", async () => {
    const other = Array.from({ length: 40 }, (_, i) => ({ id: `z${i}`, relPath: `Z${i}.JPG`, size: 5000 + i, takenAt: null }))
    const store = fakeStore([
      version({ id: 'mine', book: withPhotos('Mine', HERE) }),
      version({ id: 'other', folderKey: 'Ladakh|41|9', book: withPhotos('Other', [...HERE, ...other]) }),
    ])
    setup(store, { initial: withPhotos('Now', ITEMS.map(({ id, relPath, size }) => ({ id, relPath, size, takenAt: null }))) })
    await waitFor(() => expect(rows()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Delete all versions' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete all' }))
    await waitFor(() => expect(store.all().map((v) => v.id)).toEqual(['other']))
  })

  it("says the browser's storage is full after an add failed for it, until a version is stored", async () => {
    const FULL = "The browser's storage is full, so new versions can't be kept. Delete some versions to make room."
    const store = fakeStore([version({ book: withPhotos('Old', HERE) })])
    let full = true
    store.keep.mockImplementation(async () => (full ? { stored: false, full: true } : { stored: true }))
    const { api } = setup(store)
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(screen.queryByText(FULL)).toBeNull()
    await act(async () => { await api().keepVersion('before-build') })
    expect(screen.getByText(FULL)).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save a version now' })) })
    expect(screen.getByText(FULL)).toBeTruthy()
    expect(screen.queryByText('The version could not be saved.')).toBeNull() // said once
    full = false
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save a version now' })) })
    expect(screen.queryByText(FULL)).toBeNull()
  })

  it('shows the empty text when there are none', async () => {
    setup(fakeStore([]))
    expect(await screen.findByText('No earlier versions yet. One is kept before big changes and every 10 minutes while you edit.')).toBeTruthy()
  })

  it('restores after asking: keeps the current book first, replaces it in one undo step, and closes', async () => {
    const old = withPhotos('Old', HERE)
    const store = fakeStore([version({ book: old })])
    const { api, onClose, onRestored, initial } = setup(store)
    await waitFor(() => expect(rows()).toHaveLength(1))
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Restore' }))
    const ask = screen.getByRole('alertdialog')
    expect(within(ask).getByText('Restore this version?')).toBeTruthy()
    expect(within(ask).getByText('Restore the version from 21 Dec, 09:41? Your current book is kept as a version first.')).toBeTruthy()
    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Restore' })) })
    await waitFor(() => expect(store.kept).toHaveLength(1))
    expect(store.kept[0]).toMatchObject({ reason: 'before-restore', folderKey: KEY })
    expect(store.kept[0].book).toBe(initial)
    expect(api().book.title).toBe('Old')
    expect(onClose).toHaveBeenCalled()
    expect(onRestored).toHaveBeenCalledWith(null)
    act(() => api().undo())
    expect(api().book).toBe(initial)
  })

  it('a hung version write does not hold up Restore', async () => {
    const store = fakeStore([version({ book: withPhotos('Old', HERE) })])
    store.keep.mockImplementation(() => new Promise(() => {}))
    const { api } = setup(store)
    await waitFor(() => expect(rows()).toHaveLength(1))
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Restore' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore' }))
    expect(api().book.title).toBe('Old')
  })

  it('relinks a restored version whose photos were renamed, and reports what moved or is missing', async () => {
    const old = withPhotos('Old', [
      { id: 'p1', relPath: 'a/IMG_1.JPG', size: 100, takenAt: null },
      { id: 'p9', relPath: 'x/IMG_9.JPG', size: 900, takenAt: null },
    ])
    const store = fakeStore([version({ book: { ...old, picks: ['p1', 'p9'] } })])
    const { api, onRestored } = setup(store)
    await waitFor(() => expect(rows()).toHaveLength(1))
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Restore' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore' }))
    const b = api().book
    expect(b.picks).toEqual(['i1', 'p9'])
    expect(b.photos.map((p) => p.id).sort()).toEqual(['i1', 'i2', 'p9'])
    const info = onRestored.mock.calls[0][0]!
    expect(info.relinked).toEqual([{ from: 'a/IMG_1.JPG', to: 'b/IMG_1.JPG' }])
    expect(info.missing).toEqual(['x/IMG_9.JPG'])
  })

  it('deletes one version, and all after asking', async () => {
    const store = fakeStore([
      version({ savedAt: at(21, 9, 41), book: withPhotos('a', HERE) }),
      version({ savedAt: at(21, 9, 0), book: withPhotos('b', HERE) }),
    ])
    setup(store)
    await waitFor(() => expect(rows()).toHaveLength(2))
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(store.all()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Delete all versions' }))
    const ask = screen.getByRole('alertdialog')
    expect(within(ask).getByText('Delete all versions?')).toBeTruthy()
    expect(within(ask).getByText("Delete all versions of this book? This can't be undone.")).toBeTruthy()
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete all' }))
    await screen.findByText(/No earlier versions yet/)
    expect(store.deps.deleteAllVersions).toHaveBeenCalledWith('Ladakh', expect.any(Function))
    expect(store.all()).toEqual([])
  })

  it('shows why a delete failed, for one version and for all', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = fakeStore([version({ book: withPhotos('a', HERE) })])
    store.deps.deleteVersion = vi.fn(async () => { throw new Error('disk gone') })
    store.deps.deleteAllVersions = vi.fn(async () => { throw new DOMException('store closed', 'InvalidStateError') })
    setup(store)
    await waitFor(() => expect(rows()).toHaveLength(1))
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Earlier versions' })
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toBe("Couldn't delete the version: disk gone"))
    fireEvent.click(screen.getByRole('button', { name: 'Delete all versions' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete all' }))
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toBe("Couldn't delete the version: store closed"))
    expect(rows()).toHaveLength(1)
    warn.mockRestore()
  })

  it('saves a named version with the trimmed name, and shows a refusal', async () => {
    const store = fakeStore([])
    const { api } = setup(store)
    act(() => api().apply(setBookInfo({ title: 'Edited' })))
    const field = screen.getByLabelText('Name (optional)') as HTMLInputElement
    expect(field.maxLength).toBe(60)
    fireEvent.change(field, { target: { value: '  Before Ladakh edits  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save a version now' }))
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(store.kept[0]).toMatchObject({ reason: 'named', label: 'Before Ladakh edits' })
    expect(store.kept[0].book.title).toBe('Edited')
    expect(rows()[0].textContent).toContain('Before Ladakh edits')
    expect(field.value).toBe('')

    store.opts.refuse = true
    fireEvent.click(screen.getByRole('button', { name: 'Save a version now' }))
    expect(await screen.findByText(NAMED_FULL)).toBeTruthy()
  })

  it('lists the trip folder copies of a writable folder; a damaged one cannot be restored', async () => {
    const good = toJson(withPhotos('From folder', HERE), { savedAt: at(19, 7, 30) })
    const texts: Record<string, string> = {
      'versions/travelbook 2026-12-20 101500.json': '{ not json',
      'versions/travelbook 2026-12-19 073000.json': good,
    }
    const folder = {
      name: 'Ladakh', canWrite: true,
      listVersionFiles: vi.fn(async () => ['travelbook 2026-12-20 101500.json', 'travelbook 2026-12-19 073000.json']),
      readText: vi.fn(async (rel: string) => texts[rel] ?? null),
    } as unknown as TripFolder
    const store = fakeStore([])
    const { api } = setup(store, { folder })
    const section = await screen.findByRole('region', { name: 'Saved in the trip folder' })
    await waitFor(() => expect(within(section).getAllByTestId('folder-version-row')).toHaveLength(2))
    const [bad, ok] = within(section).getAllByTestId('folder-version-row')
    expect(bad.textContent).toContain('20 Dec, 10:15')
    expect(bad.textContent).toContain("Can't be read")
    expect(within(bad).queryByRole('button', { name: 'Restore' })).toBeNull()
    expect(ok.textContent).toContain('19 Dec, 07:30')
    expect(ok.textContent).toContain('Saved copy')
    expect(ok.textContent).not.toContain('From folder')
    fireEvent.click(within(ok).getByRole('button', { name: 'Restore' }))
    expect(screen.getByText('Restore the version from 19 Dec, 07:30? Your current book is kept as a version first.')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore' }))
    expect(api().book.title).toBe('From folder')
  })

  it('a restored version keeps whose photos are whose as it is now, with each photo on its day', async () => {
    const items = [{ ...item('Ravi/1.jpg', 'Ravi/1.jpg', 100), camera: 'Pixel', takenAt: '2024-11-05T10:00:00' }, { ...item('Meera/2.jpg', 'Meera/2.jpg', 200), camera: 'Pixel', takenAt: '2024-11-05T11:00:00' }]
    const photos = items.map(({ id, relPath, size, takenAt }) => ({ id, relPath, size, takenAt }))
    // Kept before Ravi had a name, when both cameras were one; and Meera was called otherwise.
    const old: Book = { ...withPhotos('Old', photos), folders: [{ path: 'Meera/', name: 'M' }, { path: 'Zoe/', name: 'Zoe' }], cameraOffsetsMin: { Pixel: 60 } }
    const folders = [{ path: 'Ravi/', name: 'Ravi' }, { path: 'Meera/', name: 'Meera' }]
    const { api, onRestored } = setup(fakeStore([version({ book: old })]), { initial: { ...withPhotos('Now', photos), folders }, items })
    fireEvent.click(within((await screen.findAllByTestId('version-row'))[0]).getByRole('button', { name: 'Restore' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore' }))
    expect(api().book).toMatchObject({ title: 'Old', folders, cameraOffsetsMin: { Pixel: 60, 'Ravi/Pixel': 60 } })
    expect(onRestored).toHaveBeenCalledWith(null) // of Zoe, who has no name now, nothing is said
  })

  it('a read-only folder shows no folder section and is never listed', async () => {
    const folder = { name: 'Ladakh', canWrite: false, listVersionFiles: vi.fn(async () => []), readText: vi.fn() } as unknown as TripFolder
    setup(fakeStore([]), { folder })
    await screen.findByText(/No earlier versions yet/)
    expect(screen.queryByText('Saved in the trip folder')).toBeNull()
    expect(folder.listVersionFiles).not.toHaveBeenCalled()
  })
})
