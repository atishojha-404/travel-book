// @vitest-environment happy-dom
// What the Pick screen knows of a book's picks goes by the book that is there, also after a version was restored.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decidePhotos, hasUnsure, rePick } from '../../src/core/choose'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import type { Features } from '../../src/core/score'
import type { Version } from '../../src/platform/versions'
import type { AssetSource } from '../../src/ui/assets'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'

let version: Book
vi.mock('../../src/platform/versions', async (original) => ({
  ...await original<typeof import('../../src/platform/versions')>(),
  listVersions: async (): Promise<Version[]> => [{ id: 'v', folderName: 'k', folderKey: 'k', savedAt: new Date(2026, 11, 21, 9, 41).toISOString(), reason: 'auto', pages: 0, book: version }],
}))
beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => cleanup())

const p2 = (n: number) => String(n).padStart(2, '0')
// 2 days of 16 photos, all fine and unlike one another.
const items: MediaItem[] = Array.from({ length: 32 }, (_, i) => ({
  id: `p${p2(i)}.jpg`, relPath: `p${p2(i)}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-${p2(5 + Math.floor(i / 16))}T${p2(6 + (i % 16))}:00:00`,
  camera: 'c', orientation: 1, width: 400, height: 300,
}))
const features = new Map<string, Features>(items.map((it, i) => [it.id, {
  sharpness: 2000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: BigInt.asUintN(64, BigInt(i + 1) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0'),
}]))
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
const empty: Book = { ...newBook('Goa', 'Anita'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })) }
const auto = (n: number): Book => rePick(items, features, n)(empty)
/** Picks at `n` a day of which one was swapped by hand, before that was noted. */
const old = (n: number): Book => { const b = auto(n); return { ...b, picks: [...b.picks.slice(1), items.find((i) => !b.picks.includes(i.id))!.id] } }

function setup(book: Book, { phase = 'done', autoPick = false }: { phase?: 'thumbnails' | 'done'; autoPick?: boolean } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const view = (p: 'thumbnails' | 'done') => (
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={async () => ({ stored: true })} newestVersionAt={async () => null}>
      <Probe />
      <Workspace assets={assets} items={items} videos={[]} features={features} phase={p} autoPick={autoPick} onChangeFolder={() => {}} status={null} folderKey="k" />
    </BookProvider>
  )
  const r = render(view(phase))
  return { api: () => api, read: async () => { r.rerender(view('done')); await act(async () => {}) } }
}
async function restore(b: Book) {
  version = b
  fireEvent.click(screen.getByRole('button', { name: 'Versions' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore' })) })
}
const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: /per day/i })
const slide = (n: number) => fireEvent.change(slider(), { target: { value: String(n) } })
const said = () => !!document.body.textContent?.includes('in an earlier version of the app')
const noted = (b: Book) => b.photos.filter((p) => p.unsure).map((p) => p.id).sort()

const undo = (w: ReturnType<typeof setup>) => act(() => w.api().undo())
const redo = (w: ReturnType<typeof setup>) => act(() => w.api().redo())
/** Skips one photo that is not picked, as a tap or two on it would. */
const skip = () => { const t = screen.getByRole('button', { name: /^p31\.jpg/ }); fireEvent.click(t); fireEvent.click(t) }

describe('picks of a restored version', () => {
  it('changed by hand before that was noted: it is said, the slider is where it was, and the first decision notes them', async () => {
    const w = setup(auto(2)), v = old(4)
    expect([slider().value, said()]).toEqual(['2', false])
    await restore(v)
    expect(w.api().book.picks).toEqual(v.picks)
    expect([slider().value, said(), noted(w.api().book)]).toEqual(['4', true, []])
    skip()
    expect(noted(w.api().book)).toEqual([...v.picks].sort())
    expect(slider().value).toBe('4')
  })
  it('Undo and Redo bring back what is known of each', async () => {
    const b = auto(2), v = old(4), w = setup(b)
    await restore(v)
    undo(w)
    expect(w.api().book).toEqual(b)
    expect([slider().value, said()]).toEqual(['2', false])
    skip()
    expect(hasUnsure(w.api().book)).toBe(false)
    undo(w); undo(w); expect(w.api().canUndo).toBe(false)
    await restore(v)
    undo(w); redo(w)
    expect([slider().value, said()]).toEqual(['4', true])
    skip()
    expect(noted(w.api().book)).toEqual([...v.picks].sort())
  })
  it('the app\'s own in a book from before: nothing is said of them, and the others are known again after Undo', async () => {
    const mine = old(4), w = setup(mine)
    expect(said()).toBe(true)
    await restore(auto(2))
    expect([slider().value, said()]).toEqual(['2', false])
    skip()
    expect(hasUnsure(w.api().book)).toBe(false)
    undo(w); undo(w); undo(w)
    expect(w.api().book.picks).toEqual(mine.picks)
    expect([slider().value, said()]).toEqual(['4', true])
  })
  it('a goal set in one notes only the picks of the one from before', async () => {
    const mine = old(4), w = setup(mine)
    await restore(auto(2))
    fireEvent.click(screen.getByRole('button', { name: 'Go through photos one by one' }))
    await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect([!!w.api().book.choosing, hasUnsure(w.api().book)]).toEqual([true, false])
    undo(w)
    expect(noted(w.api().book)).toEqual([...mine.picks].sort())
  })
  it('the slider replaces them as ever, also after it was moved in the other', async () => {
    const w = setup(auto(2))
    slide(3)
    await restore(old(4))
    expect([slider().value, said()]).toEqual(['4', true])
    slide(3)
    expect([w.api().book.picks.length, said()]).toEqual([6, false])
    undo(w); undo(w)
    expect([w.api().book.picks.length, slider().value]).toEqual([6, '3'])
  })
  it('with decisions noted: the slider is where it was', async () => {
    const b = auto(4), v = decidePhotos(new Map([0, 1, 2, 4, 5, 6].map((i) => [b.picks[i], true])))(b), w = setup(auto(2))
    await restore(v)
    expect([hasUnsure(w.api().book), slider().value, said()]).toEqual([false, '4', false])
  })
})

describe('a version restored while the photos are still being read', () => {
  it('is judged when they have been, and the app does not pick over it', async () => {
    for (const autoPick of [false, true]) for (const [v, isOld] of [[old(4), true], [auto(4), false]] as const) {
      const w = setup(autoPick ? empty : auto(2), { phase: 'thumbnails', autoPick })
      await restore(v)
      await w.read()
      expect(w.api().book.picks).toEqual(v.picks)
      expect([slider().value, said(), hasUnsure(w.api().book)]).toEqual(['4', isOld, false])
      cleanup()
    }
  })
  it('undone, before that or after, a new book gets the app\'s picks', async () => {
    for (const before of [true, false]) {
      const w = setup(empty, { phase: 'thumbnails', autoPick: true })
      await restore(old(4))
      if (before) undo(w)
      await w.read()
      if (!before) undo(w)
      await waitFor(() => expect(w.api().book.picks).toEqual(rePick(items, features, Number(slider().value))(empty).picks))
      expect([w.api().book.picks.length > 0, said()]).toEqual([true, false])
      cleanup()
    }
  })
  it('undone after that in a new book, Redo still has the version and what was done since', async () => {
    const w = setup(empty, { phase: 'thumbnails', autoPick: true })
    await restore(old(4))
    await w.read()
    skip()
    const { book } = w.api()
    while (w.api().canUndo) undo(w)
    await act(async () => {})
    expect(w.api().book.picks.length).toBeGreaterThan(0)
    while (w.api().canRedo) redo(w)
    expect(w.api().book).toEqual(book)
  })
  it('undone after that, the picks changed by hand in the opened book are still known', async () => {
    const mine = old(4)
    for (const v of [empty, auto(2), decidePhotos(new Map([[mine.picks[2], true]]))(auto(4))]) {
      const w = setup(mine, { phase: 'thumbnails' })
      await restore(v)
      await w.read()
      expect(hasUnsure(w.api().book)).toBe(false)
      undo(w)
      expect([w.api().book.picks, slider().value, said()]).toEqual([mine.picks, '4', true])
      cleanup()
    }
  })
  it('without picks in a new book: the app still picks', async () => {
    const w = setup(empty, { phase: 'thumbnails', autoPick: true })
    await restore(empty)
    await w.read()
    await waitFor(() => expect(w.api().book.picks.length).toBeGreaterThan(0))
  })
})
