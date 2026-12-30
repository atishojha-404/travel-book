// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decidePhotos, hasUnsure, rePick, setGoal } from '../../src/core/choose'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import type { Features } from '../../src/core/score'
import { parseProject, toJson } from '../../src/core/serialize'
import type { AssetSource } from '../../src/ui/assets'
import type { NewVersion } from '../../src/platform/versions'
import { BookProvider, useBook } from '../../src/ui/useBook'
import { Workspace } from '../../src/ui/Workspace'

// The editor loads the sticker manifest over HTTP; give it an empty one instead of a refused connection.
// Stubbed per test: vitest restores globals after each one (unstubGlobals), so nothing leaks into other files.
beforeEach(() => { vi.stubGlobal('fetch', async () => new Response('[]')) })
afterEach(() => cleanup())

const p2 = (n: number) => String(n).padStart(2, '0')
// 2 days x 16 photos; every photo scores fine and the hashes are far apart (no near-duplicates).
const items: MediaItem[] = Array.from({ length: 32 }, (_, i) => ({
  id: `p${i}.jpg`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-${p2(5 + Math.floor(i / 16))}T${p2(6 + (i % 16))}:00:00`,
  camera: 'c', orientation: 1, width: 400, height: 300,
}))
const features = new Map<string, Features>(items.map((it, i) => [it.id, {
  sharpness: 2000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: BigInt.asUintN(64, BigInt(i + 1) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0'),
}]))
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }

function setup(opts: { book?: Book; phase?: 'thumbnails' | 'done'; autoPick?: boolean; status?: ReactNode; folder?: { name: string; canWrite: boolean } } = {}) {
  const book = opts.book ?? { ...newBook('Goa', 'Anita'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })) }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onChangeFolder = vi.fn()
  const keep = vi.fn(async (_v: NewVersion) => ({ stored: true }))
  const view = (phase: 'thumbnails' | 'done') => (
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={keep} newestVersionAt={async () => null}>
      <Probe />
      <Workspace assets={assets} items={items} videos={[]} features={features} phase={phase} autoPick={opts.autoPick ?? false} onChangeFolder={onChangeFolder}
        status={opts.status ?? null} folder={opts.folder as never} />
    </BookProvider>
  )
  const r = render(view(opts.phase ?? 'done'))
  return { r, api: () => api, rerender: (phase: 'thumbnails' | 'done') => r.rerender(view(phase)), onChangeFolder, keep }
}
const tab = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement

describe('Workspace', () => {
  it('a pasted diary and its choices are kept while other steps are looked at', () => {
    const page = (id: string, kind: 'cover' | 'content' | 'notes' | 'back', day?: number) => ({ id, kind, background: 'plain' as const, elements: [], ...(day ? { day } : {}) })
    setup({ book: { ...newBook('Goa', 'Anita'), pages: [page('c', 'cover'), page('d', 'content', 1), page('n', 'notes'), page('b', 'back')] } })
    const open = () => { fireEvent.click(screen.getByRole('button', { name: 'Write' })); fireEvent.click(screen.getByRole('menuitem', { name: 'Paste in a diary…' })) }
    const goes = () => screen.getByRole('combobox', { name: 'Goes to' }) as HTMLSelectElement
    fireEvent.click(tab('Edit'))
    open()
    fireEvent.change(screen.getByRole('textbox', { name: 'Your diary' }), { target: { value: 'We walked all day.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.change(goes(), { target: { value: '1' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    for (const step of ['Pick', 'Crew', 'Export']) {
      fireEvent.click(tab(step)); fireEvent.click(tab('Edit'))
      open()
      expect(goes().value).toBe('1')
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    }
  })

  it('starts on Pick with Edit disabled until a book is built', () => {
    setup()
    expect(screen.getByTestId('pick-screen')).toBeTruthy()
    expect(tab('Edit').disabled).toBe(true)
    expect(tab('Pick').getAttribute('aria-current')).toBe('step')
  })

  it('header uses a stepper', () => {
    setup()
    fireEvent.click(tab('Crew'))
    expect(tab('Crew').getAttribute('aria-current')).toBe('step')
    expect(tab('Edit').disabled).toBe(true)
    expect(tab('Export').disabled).toBe(true)
    expect(screen.getByRole('navigation', { name: 'Book steps' })).toBeTruthy()
  })

  it('shows the trip folder name and exactly one status node in the header', () => {
    setup({ status: <div data-testid="status">3 photos</div>, folder: { name: 'Goa trip', canWrite: false } })
    const header = screen.getByRole('banner')
    expect(header.textContent).toContain('Goa trip')
    expect(screen.getAllByTestId('status')).toHaveLength(1)
    expect(header.contains(screen.getByTestId('status'))).toBe(true)
  })

  it('keeps the full trip name in the text, not only in a hover title', () => {
    setup({ folder: { name: 'A very long trip folder name that gets cut off', canWrite: false } })
    const full = screen.getByRole('banner').querySelector('.tb-header__brand .tb-sr-only')
    expect(full?.textContent).toBe('A very long trip folder name that gets cut off')
    expect(screen.getByRole('banner').querySelector('.tb-header__trip')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('auto-picks once the thumbnails are done (not while they are still arriving)', async () => {
    const w = setup({ phase: 'thumbnails', autoPick: true })
    expect(w.api().book.picks).toEqual([])
    w.rerender('done')
    await waitFor(() => expect(w.api().book.picks.length).toBeGreaterThan(0))
    // 16 good photos a day, target 8: min(16, 8, round(25%) = 4) = 4 per day, 2 days
    expect(w.api().book.picks.length).toBe(8)
  })

  it('does not auto-pick over a continued book', () => {
    const w = setup({ autoPick: false })
    expect(w.api().book.picks).toEqual([])
  })

  it('per-day slider re-runs pickPhotos with the new target', async () => {
    const w = setup({ autoPick: true })
    await waitFor(() => expect(w.api().book.picks.length).toBe(8))
    fireEvent.change(screen.getByRole('slider', { name: /per day/i }), { target: { value: '2' } })
    expect(w.api().book.picks.length).toBe(4) // 2 per day
    fireEvent.change(screen.getByRole('slider', { name: /per day/i }), { target: { value: '15' } })
    expect(w.api().book.picks.length).toBe(8) // capped by the 25% rule
  })

  describe('decisions', () => {
    const slide = (n: number) => fireEvent.change(screen.getByRole('slider', { name: /per day/i }), { target: { value: String(n) } })
    const tile = (id: string) => screen.getByRole('button', { name: new RegExp(`^${id}, (not )?picked$`) })
    const decided = (b: Book) => b.photos.filter((p) => p.decided).map((p) => p.id)
    it('a tap in the grid decides a photo, and the slider leaves it alone', async () => {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      const out = w.api().book.picks[0], into = items.find((i) => !w.api().book.picks.includes(i.id))!.id
      fireEvent.click(tile(out)); fireEvent.click(tile(into))
      expect(decided(w.api().book).sort()).toEqual([out, into].sort())
      for (const n of [2, 15, 3]) {
        slide(n)
        expect(w.api().book.picks).toContain(into)
        expect(w.api().book.picks).not.toContain(out)
      }
      expect(screen.getByText(/Moving the slider re-picks/).textContent).toBe('Moving the slider re-picks the best photos of each day. Photos you kept, skipped or tapped yourself stay as they are.')
      // Each its own step back.
      for (let i = 0; i < 2 + 3; i++) act(() => w.api().undo())
      expect(decided(w.api().book)).toEqual([])
    })
    it('photos added while a folder is open are known to every step back, and change neither the slider nor its hint', async () => {
      const book = { ...rePick(items, features, 3)({ ...newBook('Goa', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })) }), folders: [{ path: 'Ravi/', name: 'Ravi' }] }
      const his = items.map((i, k) => ({ ...i, id: `Ravi/${i.id}`, relPath: `Ravi/${i.id}`, takenAt: i.takenAt!.replace(':00:00', ':30:00'), f: { ...features.get(i.id)!, sharpness: 9000, dhash: BigInt.asUintN(64, BigInt(k + 99) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0') } }))
      const feats = new Map(features)
      let api!: ReturnType<typeof useBook>
      function Probe() { api = useBook(); return null }
      const view = (all: MediaItem[], phase: 'thumbnails' | 'done') => (
        <BookProvider initial={book} folderKey="k" save={async () => {}} newestVersionAt={async () => null}>
          <Probe />
          <Workspace assets={assets} items={all} videos={[]} features={feats} phase={phase} autoPick={false} onChangeFolder={() => {}} status={null} folder={{ name: 'Goa', canWrite: true } as never} />
        </BookProvider>
      )
      const r = render(view(items, 'done'))
      const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: /per day/i }).value
      expect([slider(), api.book.photos.length]).toEqual(['3', 32])
      act(() => api.apply((b) => ({ ...b, title: 'Other' })))
      for (const h of his) feats.set(h.id, h.f)
      const all = [...his.map(({ f: _f, ...i }) => i), ...items]
      r.rerender(view(all, 'thumbnails')); r.rerender(view(all, 'done'))
      expect([slider(), api.book.photos.length, api.book.picks]).toEqual(['3', 64, book.picks])
      expect(screen.queryByText(/in an earlier version of the app/)).toBeNull()
      act(() => api.undo())
      expect([api.book.title, api.book.photos.length, api.canUndo]).toEqual(['Goa', 64, false])
      // And the next time the book is opened.
      const kept = api.book
      cleanup()
      render(
        <BookProvider initial={kept} folderKey="k" save={async () => {}} newestVersionAt={async () => null}>
          <Workspace assets={assets} items={all} videos={[]} features={feats} phase="done" autoPick={false} onChangeFolder={() => {}} status={null} />
        </BookProvider>)
      expect(slider()).toBe('3')
      expect(screen.queryByText(/in an earlier version of the app/)).toBeNull()
    })
    it('photos tapped while the thumbnails still arrive stay as they are when the app picks', async () => {
      const w = setup({ phase: 'thumbnails', autoPick: true })
      fireEvent.click(tile('p3.jpg')); fireEvent.click(tile('p5.jpg')); fireEvent.click(tile('p5.jpg'))
      w.rerender('done')
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      expect(w.api().book.picks).toContain('p3.jpg')
      expect(w.api().book.picks).not.toContain('p5.jpg')
    })
    it('a book from before says that picks changed by hand in it are replaced, and opening it changes nothing', async () => {
      const book: Book = { ...newBook('Goa', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: ['p1.jpg', 'p2.jpg', 'p3.jpg'] }
      const w = setup({ book })
      await act(async () => {})
      expect(w.api().book).toBe(book)
      expect(w.api().canUndo).toBe(false)
      expect(screen.getByText(/Moving the slider re-picks/).textContent).toContain("Picks changed by hand in an earlier version of the app can't be told from the app's own, and may be replaced.")
      slide(4)
      expect(screen.getByText(/Moving the slider re-picks/).textContent).not.toContain('earlier version')
      act(() => w.api().undo())
      expect(w.api().book.picks).toEqual(book.picks)
    })
    it('opened again, the slider is where it was, however many were kept on one day, and nothing is said of earlier versions', async () => {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      act(() => w.api().apply(decidePhotos(new Map(items.slice(0, 14).map((i) => [i.id, true]))), { choice: true }))
      const book = parseProject(toJson(w.api().book)).book, day2 = (b: Book) => b.picks.filter((id) => Number(id.slice(1, -4)) >= 16).sort()
      cleanup()
      const again = setup({ book })
      const slider = screen.getByRole<HTMLInputElement>('slider', { name: /per day/i }), was = Number(slider.value)
      expect(was).toBe(4) // as many as the app picked a day
      expect(screen.getByText(/Moving the slider re-picks/).textContent).not.toContain('earlier version')
      for (const n of [was + 1, was - 1, was]) slide(n)
      expect(day2(again.api().book)).toEqual(day2(book))
      expect(again.api().book.picks).toEqual(expect.arrayContaining(items.slice(0, 14).map((i) => i.id)))
    })
    it('the slider is told by the app\'s picks on days where some were decided too, once the photos are read', async () => {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      slide(3)
      const first = [0, 1].map((d) => w.api().book.picks.find((id) => Math.floor(Number(id.slice(1, -4)) / 16) === d)!)
      act(() => w.api().apply(decidePhotos(new Map(first.map((id) => [id, true]))), { choice: true }))
      const { book } = w.api()
      cleanup()
      const again = setup({ book, phase: 'thumbnails' })
      again.rerender('done')
      expect(screen.getByRole<HTMLInputElement>('slider', { name: /per day/i }).value).toBe('3')
      expect(again.api().book).toBe(book)
    })
    it('what is said of earlier versions goes as soon as something is decided or a goal set', async () => {
      const book: Book = { ...newBook('Goa', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: ['p1.jpg', 'p2.jpg', 'p3.jpg'] }
      const w = setup({ book }), said = () => screen.getByText(/Moving the slider re-picks/).textContent
      expect(said()).toContain('earlier version')
      act(() => w.api().applyThroughout(setGoal(20)))
      expect(said()).not.toContain('earlier version')
    })
    it('a photo tapped in such a book before the others were read: the picks there were are noted all the same', async () => {
      const book: Book = { ...newBook('Goa', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: ['p1.jpg', 'p2.jpg', 'p3.jpg'] }
      const w = setup({ book, phase: 'thumbnails' })
      fireEvent.click(tile('p9.jpg'))
      expect(hasUnsure(w.api().book)).toBe(false)
      w.rerender('done')
      await act(async () => {})
      expect(w.api().book.photos.filter((p) => p.unsure).map((p) => p.id)).toEqual(book.picks)
      expect(w.api().book.picks).toEqual([...book.picks, 'p9.jpg'])
      cleanup()
      // Of the app's own picks nothing is noted.
      const own = setup({ book: rePick(items, features, 4)({ ...book, picks: [] }), phase: 'thumbnails' })
      fireEvent.click(tile('p9.jpg'))
      own.rerender('done')
      await act(async () => {})
      expect(hasUnsure(own.api().book)).toBe(false)
    })
    it('such a book opened again, the slider is where it was, however many of its picks were kept on each day', async () => {
      const empty: Book = { ...newBook('Goa', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })) }
      const auto = rePick(items, features, 4)(empty).picks, other = items.find((i) => !auto.includes(i.id))!.id
      const picks = [...auto.slice(1), other], slider = () => screen.getByRole<HTMLInputElement>('slider', { name: /per day/i }).value
      for (const kept of [1, 2, 3]) {
        const w = setup({ book: { ...empty, picks } })
        expect(slider()).toBe('4')
        for (const day of [items.slice(0, 16), items.slice(16)]) for (const { id } of day.filter((i) => picks.includes(i.id)).slice(0, kept)) {
          fireEvent.click(tile(id)) // out, and in again: kept
          fireEvent.click(tile(id))
        }
        const saved = w.api().book
        expect([saved.photos.filter((p) => p.decided).length, saved.picks.length, hasUnsure(saved)]).toEqual([2 * kept, 8, true])
        cleanup()
        setup({ book: saved })
        await act(async () => {})
        expect(slider()).toBe('4')
        cleanup()
      }
    })
    it('a goal, too, notes them, and moving the slider replaces them as ever', async () => {
      const book: Book = { ...newBook('Goa', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: ['p1.jpg', 'p2.jpg', 'p3.jpg'] }
      const w = setup({ book })
      fireEvent.click(screen.getByRole('button', { name: 'Go through photos one by one' }))
      await act(async () => { await new Promise((r) => setTimeout(r, 400)) })
      fireEvent.click(screen.getByRole('button', { name: 'Start' }))
      expect(w.api().book.choosing).toBeTruthy()
      expect(w.api().book.photos.filter((p) => p.unsure).map((p) => p.id)).toEqual(book.picks)
      act(() => w.api().apply(decidePhotos(new Map([['p9.jpg', true]]))))
      cleanup()
      const again = setup({ book: w.api().book })
      slide(4)
      expect([hasUnsure(again.api().book), again.api().book.picks.length]).toEqual([false, 8])
      act(() => again.api().undo())
      expect(hasUnsure(again.api().book)).toBe(true)
    })
  })

  it('Build book lays out the pages and opens the editor; Crew changes reach the crew page without a rebuild', async () => {
    const w = setup({ autoPick: true })
    await waitFor(() => expect(w.api().book.picks.length).toBe(8))
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    expect(w.api().book.pages.length).toBeGreaterThan(4)
    expect(await screen.findByTestId('editor')).toBeTruthy()
    const contentBefore = w.api().book.pages.filter((p) => p.kind === 'content')

    fireEvent.click(tab('Crew'))
    fireEvent.change(screen.getByRole('textbox', { name: 'New person name' }), { target: { value: 'Asha' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add person' }))
    expect(w.api().book.pages.filter((p) => p.kind === 'content')).toEqual(contentBefore)
    fireEvent.click(tab('Edit'))
    const crewPage = await screen.findAllByTestId('page')
    expect(crewPage.length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /Next/ }))
    expect(screen.getAllByTestId('page').some((p) => p.textContent?.includes('Asha'))).toBe(true)
  })

  it('Rebuild layout asks first, and only a confirm replaces the pages', async () => {
    const w = setup({ autoPick: true })
    await waitFor(() => expect(w.api().book.picks.length).toBe(8))
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    const built = w.api().book
    fireEvent.click(tab('Pick'))
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild layout' }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.textContent).toContain('This replaces your page layout')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(w.api().book).toBe(built)

    fireEvent.click(screen.getByRole('button', { name: 'Rebuild layout' }))
    fireEvent.click(screen.getByRole('button', { name: 'Replace my layout' }))
    expect(w.api().book).not.toBe(built)
    expect(w.api().book.pages[0].id).not.toBe(built.pages[0].id)
    expect(screen.getByTestId('editor')).toBeTruthy()
  })

  describe('earlier versions', () => {
    const kept = (keep: ReturnType<typeof vi.fn>, reason: string) => keep.mock.calls.map((c) => c[0] as NewVersion).filter((v) => v.reason === reason)

    it('the first build keeps no version; confirming Rebuild keeps the book from before it', async () => {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      expect(kept(w.keep, 'before-build')).toHaveLength(0)
      const built = w.api().book
      fireEvent.click(tab('Pick'))
      fireEvent.click(screen.getByRole('button', { name: 'Rebuild layout' }))
      fireEvent.click(screen.getByRole('button', { name: 'Replace my layout' }))
      await waitFor(() => expect(kept(w.keep, 'before-build')).toHaveLength(1))
      expect(kept(w.keep, 'before-build')[0].book).toBe(built)
      expect(w.api().book).not.toBe(built)
    })

    it('changing the page size of a built book keeps a version first', async () => {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      const built = w.api().book
      fireEvent.click(tab('Pick'))
      fireEvent.change(screen.getByRole('combobox', { name: /page size/i }), { target: { value: 'A4' } })
      fireEvent.click(screen.getByRole('button', { name: 'Change size and replace my layout' }))
      await waitFor(() => expect(kept(w.keep, 'before-page-size')).toHaveLength(1))
      expect(kept(w.keep, 'before-page-size')[0].book).toBe(built)
    })
  })

  describe("friends' notes warning in the rebuild dialogs", () => {
    const WARN = "Friends' notes are removed too; bring their files in again afterwards."
    const note = { id: 'fn', type: 'text', role: 'friend-note', text: 'hi\n— A', noteBy: 'a', box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, font: 'kalam', sizePt: 12, color: '#000', align: 'left' } as never
    async function built(withNote: boolean) {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      if (withNote) act(() => w.api().apply((b) => ({ ...b, pages: b.pages.map((p, i) => (i === 3 ? { ...p, elements: [...p.elements, note] } : p)) })))
      fireEvent.click(tab('Pick'))
      return w
    }
    it.each([true, false])('Rebuild layout dialog, friend notes %s', async (withNote) => {
      await built(withNote)
      fireEvent.click(screen.getByRole('button', { name: 'Rebuild layout' }))
      expect(screen.getByRole('alertdialog').textContent?.includes(WARN)).toBe(withNote)
    })
    it.each([true, false])('page size dialog, friend notes %s', async (withNote) => {
      await built(withNote)
      fireEvent.change(screen.getByRole('combobox', { name: 'Page size' }), { target: { value: 'A5-landscape' } })
      expect(screen.getByRole('alertdialog').textContent?.includes(WARN)).toBe(withNote)
    })
  })

  describe('writing warning in the rebuild dialogs', () => {
    const WARN = 'Your writing on the days is removed too; Earlier versions keeps a copy of the book from before.'
    const el = (text: string) => ({ id: 'a1', type: 'text', role: 'prompt-answer', block: 'k', text, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, font: 'kalam', sizePt: 12, color: '#000', align: 'left' }) as never
    async function built(text: string) {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      act(() => w.api().apply((b) => ({ ...b, pages: b.pages.map((p, i) => (i === 3 ? { ...p, elements: [...p.elements, el(text)] } : p)) })))
      fireEvent.click(tab('Pick'))
    }
    it.each([['Momos', true], ['', false]])('Rebuild layout dialog, answer %j', async (text, shown) => {
      await built(text)
      fireEvent.click(screen.getByRole('button', { name: 'Rebuild layout' }))
      expect(screen.getByRole('alertdialog').textContent?.includes(WARN)).toBe(shown)
    })
    it.each([['Momos', true], ['', false]])('page size dialog, answer %j', async (text, shown) => {
      await built(text)
      fireEvent.change(screen.getByRole('combobox', { name: 'Page size' }), { target: { value: 'A5-landscape' } })
      expect(screen.getByRole('alertdialog').textContent?.includes(WARN)).toBe(shown)
    })
  })

  it('keeps the crew when the layout is rebuilt', async () => {
    const book = { ...newBook('Goa', 'Anita'), photos: [], crew: [{ id: '1', name: 'Asha' }] }
    const w = setup({ book, autoPick: true })
    await waitFor(() => expect(w.api().book.picks.length).toBe(8))
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    const crew = w.api().book.pages.find((p) => p.kind === 'crew')!
    expect(crew.elements.some((e) => e.type === 'text' && e.text === 'Asha')).toBe(true)
  })

  it('the Change folder button is forwarded', () => {
    const w = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Change folder' }))
    expect(w.onChangeFolder).toHaveBeenCalled()
  })

  it('undoing the build from the editor falls back to Pick instead of a blank screen', async () => {
    const w = setup({ autoPick: true })
    await waitFor(() => expect(w.api().book.picks.length).toBe(8))
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    expect(await screen.findByTestId('editor')).toBeTruthy()
    act(() => w.api().undo())
    expect(w.api().book.pages.length).toBe(0)
    expect(screen.getByTestId('pick-screen')).toBeTruthy()
    expect(tab('Edit').disabled).toBe(true)
  })

  it('Undo on the Pick screen restores manual picks after the slider re-picked', () => {
    const w = setup({ book: { ...newBook('Goa', 'Anita'), picks: ['p0.jpg'] } })
    fireEvent.change(screen.getByRole('slider', { name: /per day/i }), { target: { value: '5' } })
    expect(w.api().book.picks).not.toEqual(['p0.jpg'])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(w.api().book.picks).toEqual(['p0.jpg'])
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    expect(w.api().book.picks).not.toEqual(['p0.jpg'])
  })

  it('the slider re-pick is its own undo step, not merged into the initial auto-pick', async () => {
    const w = setup({ autoPick: true })
    await waitFor(() => expect(w.api().book.picks.length).toBe(8))
    fireEvent.change(screen.getByRole('slider', { name: /per day/i }), { target: { value: '2' } })
    expect(w.api().book.picks.length).toBe(4)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(w.api().book.picks.length).toBe(8)
  })

  it('removing a crew member is undone with Ctrl+Z on the Crew screen', () => {
    const w = setup({ book: { ...newBook('Goa', 'Anita'), crew: [{ id: '1', name: 'Asha' }, { id: '2', name: 'Ben' }] } })
    fireEvent.click(tab('Crew'))
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0])
    expect(w.api().book.crew.map((c) => c.name)).toEqual(['Ben'])
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(w.api().book.crew.map((c) => c.name)).toEqual(['Asha', 'Ben'])
  })

  it('Ctrl+Z typed in a text field is left to the field', () => {
    const w = setup({ book: { ...newBook('Goa', 'Anita'), picks: ['p0.jpg'] } })
    fireEvent.change(screen.getByRole('slider', { name: /per day/i }), { target: { value: '5' } })
    fireEvent.click(tab('Crew'))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Title' }), { key: 'z', ctrlKey: true })
    expect(w.api().book.picks).not.toEqual(['p0.jpg'])
  })

  it('the slider starts at the saved picks per day instead of 8', () => {
    setup({ book: { ...newBook('Goa', 'Anita'), picks: ['p0.jpg', 'p1.jpg', 'p2.jpg', 'p16.jpg'] } })
    expect((screen.getByRole('slider', { name: /per day/i }) as HTMLInputElement).value).toBe('3')
  })

  it('Export is a tab once the book is built, and stays mounted while another tab is shown', async () => {
    const w = setup({ autoPick: true })
    expect(tab('Export').disabled).toBe(true)
    await waitFor(() => expect(w.api().book.picks.length).toBe(8))
    fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
    await waitFor(() => expect(screen.getByTestId('editor')).toBeTruthy())
    fireEvent.click(tab('Export'))
    expect(screen.getByTestId('export-plan').textContent).toMatch(/^1 PDF, \d+ pages each, 8 in square \+ 3 mm bleed$/)
    fireEvent.click(tab('Edit'))
    expect(screen.getByTestId('export-screen')).toBeTruthy() // hidden, not unmounted
    expect(screen.getByTestId('editor')).toBeTruthy()
  })

  describe('page size', () => {
    const size = () => screen.getByRole('combobox', { name: 'Page size' }) as HTMLSelectElement

    it('is a setting on the Pick screen, 8 in square by default, that just sets the trim before the first build', () => {
      const w = setup()
      expect(size().value).toBe('8in')
      fireEvent.change(size(), { target: { value: 'A5-landscape' } })
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(w.api().book.trim).toEqual({ w: 210, h: 148, preset: 'A5-landscape' })
      expect(size().value).toBe('A5-landscape')
    })

    it('custom width and height in mm', () => {
      const w = setup()
      fireEvent.change(size(), { target: { value: 'custom' } })
      expect(w.api().book.trim).toEqual({ w: 203.2, h: 203.2, preset: 'custom' })
      const wInput = screen.getByRole('spinbutton', { name: 'Width (mm)' })
      fireEvent.change(wInput, { target: { value: '180' } })
      fireEvent.blur(wInput)
      const hInput = screen.getByRole('spinbutton', { name: 'Height (mm)' })
      fireEvent.change(hInput, { target: { value: '250.5' } })
      fireEvent.keyDown(hInput, { key: 'Enter' })
      expect(w.api().book.trim).toEqual({ w: 180, h: 250.5, preset: 'custom' })
    })

    it('rejects a custom size that is too small or too large', () => {
      const w = setup()
      fireEvent.change(size(), { target: { value: 'custom' } })
      const wInput = screen.getByRole('spinbutton', { name: 'Width (mm)' })
      fireEvent.change(wInput, { target: { value: '5' } })
      fireEvent.blur(wInput)
      expect(screen.getByRole('alert').textContent).toMatch(/between 60 and 600/)
      expect(w.api().book.trim.w).toBe(203.2)
    })

    it('after a build, changing it asks first; cancel keeps the size and the pages', async () => {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      const built = w.api().book
      fireEvent.click(tab('Pick'))
      fireEvent.change(size(), { target: { value: 'A4' } })
      expect(screen.getByRole('alertdialog').textContent).toMatch(/page size/i)
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(w.api().book).toBe(built)
      expect(size().value).toBe('8in')
    })

    it('after a build, confirming re-lays the book out at the new size in one undo step', async () => {
      const w = setup({ autoPick: true })
      await waitFor(() => expect(w.api().book.picks.length).toBe(8))
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      const built = w.api().book
      fireEvent.click(tab('Pick'))
      fireEvent.change(size(), { target: { value: 'A4' } })
      fireEvent.click(screen.getByRole('button', { name: 'Change size and replace my layout' }))
      const b = w.api().book
      expect(b.trim).toEqual({ w: 210, h: 297, preset: 'A4' })
      expect(b.pages[0].id).not.toBe(built.pages[0].id)
      expect(screen.getByTestId('editor')).toBeTruthy()
      act(() => w.api().undo())
      expect(w.api().book).toBe(built)
    })
  })

  describe('hero pages', () => {
    // One day of 6 big photos; the scores arrive after the first render, into the same Map (as App's ref does).
    const big: MediaItem[] = Array.from({ length: 6 }, (_, i) => ({
      id: `h${i}.jpg`, relPath: `h${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-05T${p2(8 + i)}:00:00`,
      camera: 'c', orientation: 1, width: 4000, height: 3000,
    }))
    const bigBook = (): Book => ({ ...newBook('Goa', 'Anita'), photos: big.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: big.map((i) => i.id) })
    const heroPages = (b: Book) => b.pages.filter((p) => p.kind === 'content' && p.elements.length === 1 && p.elements[0].type === 'photo' && p.elements[0].frame === 'none')

    function mount() {
      const scores = new Map<string, Features>()
      let api!: ReturnType<typeof useBook>
      function Probe() { api = useBook(); return null }
      render(
        <BookProvider initial={bigBook()} folderKey="k" save={async () => {}}>
          <Probe />
          <Workspace assets={assets} items={big} videos={[]} features={scores} phase="done" autoPick={false} onChangeFolder={vi.fn()} status={null} />
        </BookProvider>,
      )
      big.forEach((it, i) => scores.set(it.id, { sharpness: 3000, meanLuma: 128, clipped: 0, isScreenshot: false, dhash: BigInt.asUintN(64, BigInt(i + 1) * 0x9e3779b97f4a7c15n).toString(16).padStart(16, '0') }))
      return () => api
    }

    it('Build uses the scores that arrived after the first render and makes a hero page', async () => {
      const api = mount()
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      await screen.findByTestId('editor')
      expect(heroPages(api().book)).toHaveLength(1)
    })

    it('re-laying out at a new page size keeps the hero page', async () => {
      const api = mount()
      fireEvent.click(screen.getByRole('button', { name: 'Build book' }))
      await screen.findByTestId('editor')
      fireEvent.click(tab('Pick'))
      fireEvent.change(screen.getByRole('combobox', { name: 'Page size' }), { target: { value: 'A4' } })
      fireEvent.click(screen.getByRole('button', { name: 'Change size and replace my layout' }))
      expect(api().book.trim.preset).toBe('A4')
      expect(heroPages(api().book)).toHaveLength(1)
    })
  })
})

