// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { PrintIssue } from '../../src/core/printCheck'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { PrintCheck } from '../../src/ui/PrintCheck'
import { clearLumaCache, type DecodePixels } from '../../src/ui/printCheckAsync'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => { cleanup(); vi.useRealTimers() })

type PhotoEl = Extract<Element, { type: 'photo' }>
const FULL = { x: 0, y: 0, w: 1, h: 1 }
const photo = (id: string, photoId: string, extra: Partial<PhotoEl> = {}): PhotoEl =>
  ({ id, type: 'photo', box: { x: 50, y: 50, w: 100, h: 100 }, rotation: 0, photoId, crop: FULL, frame: 'none', ...extra })
const text = (id: string, t: string): Element =>
  ({ id, type: 'text', box: { x: 50, y: 50, w: 60, h: 10 }, rotation: 0, text: t, font: 'caveat', sizePt: 12, color: '#000', align: 'left' })
const page = (id: string, kind: Page['kind'], elements: Element[] = []): Page => ({ id, kind, background: 'plain', elements })
const media = (id: string, w: number): MediaItem =>
  ({ id, relPath: `trip/${id}.jpg`, size: 1, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: w, height: w })

function book(pages: Page[], extra: Partial<Book> = {}): Book {
  return {
    ...newBook('T', 'A'), trim: { w: 203.2, h: 203.2, preset: '8in' }, safe: 5, gutterSafe: 15,
    photos: ['a', 'b', 'q'].map((id) => ({ id, relPath: `trip/${id}.jpg`, size: 1, takenAt: null })), pages, ...extra,
  }
}
const ITEMS = [media('a', 9999), media('b', 9999), media('q', 300), media('low', 300)]
const clean = () => book([page('c', 'cover'), page('p', 'content', [text('t', 'Hello')])])

/** Photo urls are `url:<id>`; `held` ids wait until released. */
function source(over: Record<string, string | null> = {}) {
  const held = new Map<string, () => void>()
  const photoUrl = vi.fn(async (id: string) => {
    if (held.has(id)) await new Promise<void>((r) => held.set(id, r))
    return id in over ? over[id] : `url:${id}`
  })
  const assets = { photoUrl, userStickerUrl: vi.fn(async () => 's'), saveUserSticker: vi.fn() } as unknown as AssetSource
  return { assets, photoUrl, over, hold: (id: string) => held.set(id, () => {}), release: (id: string) => { held.get(id)?.(); held.delete(id) } }
}
const decodeAt = (luma: Record<string, number> = {}): DecodePixels => async (url) => {
  const v = Math.round((luma[url.slice(4)] ?? 0.5) * 255)
  return new Uint8ClampedArray([v, v, v, 255])
}

type Opts = { assets?: AssetSource; decode?: DecodePixels; copies?: boolean; onShow?: (i: PrintIssue) => void; items?: MediaItem[]; active?: boolean }
function setup(b: Book, opts: Opts = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onShow = opts.onShow ?? vi.fn()
  const assets = opts.assets ?? source().assets
  const decode = opts.decode ?? decodeAt()
  const view = (active: boolean) => (
    <AssetContext.Provider value={assets}>
      <BookProvider initial={b} folderKey="k" save={async () => {}}>
        <Probe />
        <PrintCheck active={active} items={opts.items ?? ITEMS} copies={opts.copies ?? false} onShow={onShow} decode={decode} />
      </BookProvider>
    </AssetContext.Provider>
  )
  const { rerender } = render(view(opts.active ?? true))
  return { api: () => api, onShow, setActive: (a: boolean) => rerender(view(a)) }
}

const status = () => screen.getByTestId('print-check-status').textContent
const rows = () => screen.queryAllByTestId('print-issue')
const settled = (text: string) => waitFor(() => expect(status()).toBe(text))

describe('PrintCheck', () => {
  beforeEach(clearLumaCache)
  it('shows all clear for a clean book', async () => {
    setup(clean())
    expect(screen.getByRole('heading', { name: 'Check before printing' })).toBeTruthy()
    await settled('All clear: nothing should surprise you in print')
    expect(rows()).toHaveLength(0)
  })

  it('lists a blurry photo and an empty page, with severity, label and message', async () => {
    setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'low')]), page('x', 'content')], {
      photos: [{ id: 'low', relPath: 'trip/IMG_9.jpg', size: 1, takenAt: null }],
    }))
    await settled('2 things to look at')
    expect(rows().map((r) => r.textContent)).toEqual([
      'Fix before printingPage 2IMG_9.jpg will print blurry (76 dpi)Show me',
      'Worth a lookPage 3This page is emptyShow me',
    ])
    expect(screen.getByRole('list', { name: 'Print issues' })).toBeTruthy()
  })

  it('says "1 thing to look at" for one issue', async () => {
    setup(book([page('c', 'cover'), page('x', 'content')]))
    await settled('1 thing to look at')
  })

  it('"Show me" calls onShow with the issue', async () => {
    const { onShow } = setup(book([page('c', 'cover'), page('x', 'content')]))
    await settled('1 thing to look at')
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Show me' }))
    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ check: 'empty', pageId: 'x', elId: null, label: 'Page 2' }))
  })

  it('a personal-copy cover row has no "Show me"', async () => {
    const cover = page('c', 'cover', [photo('hero', 'a', { role: 'cover-hero', box: { x: 40, y: 40, w: 100, h: 100 } })])
    setup(book([cover, page('p', 'content', [text('t', 'x')])], { crew: [{ id: 'm', name: 'Maya', coverPhotoId: 'q' }] }), { copies: true })
    await settled('1 thing to look at')
    expect(rows()[0].textContent).toBe("Fix before printingMaya's coverq.jpg will print blurry (76 dpi)")
    expect(within(rows()[0]).queryByRole('button', { name: 'Show me' })).toBeNull()
  })

  it('merges the async results in page order', async () => {
    const s = source({ b: null })
    setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a'), photo('f', 'low')]), page('x', 'content'), page('q', 'content', [photo('g', 'b')])], {
      photos: [{ id: 'a', relPath: 'a.jpg', size: 1, takenAt: null }, { id: 'b', relPath: 'b.jpg', size: 1, takenAt: null }, { id: 'low', relPath: 'low.jpg', size: 1, takenAt: null }],
    }), { assets: s.assets, decode: decodeAt({ a: 0.1 }) })
    await settled('4 things to look at')
    expect(rows().map((r) => r.textContent?.replace(/^(Fix before printing|Worth a look)/, '').replace(/(Brighten)?Show me$/, ''))).toEqual([
      'Page 2a.jpg may print very dark',
      'Page 2low.jpg will print blurry (76 dpi)',
      'Page 3This page is empty',
      'Page 4b.jpg is missing and will print as a grey box',
    ])
  })

  it('shows progress while the slow part runs', async () => {
    const s = source()
    s.hold('b')
    setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a'), photo('f', 'b')])]), { assets: s.assets })
    expect(status()).toBe('Checking…')
    await settled('Checking… (1 of 2)')
    await act(async () => s.release('b'))
    await settled('All clear: nothing should surprise you in print')
  })

  it('changing the book mid-run shows only the new run\'s results', async () => {
    const s = source()
    s.hold('a')
    const { api } = setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')])]), { assets: s.assets, decode: decodeAt({ a: 0.1 }) })
    await waitFor(() => expect(s.photoUrl).toHaveBeenCalledWith('a'))
    act(() => api().apply((b) => ({ ...b, pages: [b.pages[0], page('p', 'content', [text('t', 'Hi')]), page('x', 'content')] })))
    expect(status()).toBe('Checking…')
    await act(async () => s.release('a'))
    await settled('1 thing to look at')
    expect(rows()[0].textContent).toContain('This page is empty')
    // Nothing from the cancelled run turns up later.
    await new Promise((r) => setTimeout(r, 50))
    expect(rows()).toHaveLength(1)
  })

  it('a failing asset source still shows the quick results', async () => {
    const assets = { photoUrl: vi.fn(async () => { throw new Error('boom') }), userStickerUrl: vi.fn(), saveUserSticker: vi.fn() } as unknown as AssetSource
    setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')]), page('x', 'content')]), { assets })
    await settled('1 thing to look at')
  })

  it('"Check again" re-runs the check', async () => {
    const s = source()
    setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')])]), { assets: s.assets })
    await settled('All clear: nothing should surprise you in print')
    expect(s.photoUrl).toHaveBeenCalledTimes(1)
    s.over.a = null
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await settled('1 thing to look at')
    expect(s.photoUrl).toHaveBeenCalledTimes(2)
    expect(rows()[0].textContent).toContain('a.jpg is missing and will print as a grey box')
  })

  it('keeps the rows while a re-run after a book change is checking', async () => {
    const s = source()
    const { api } = setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')]), page('x', 'content')]), { assets: s.assets, decode: decodeAt({ a: 0.1 }) })
    await settled('2 things to look at')
    s.hold('a')
    // A margin edit: the quick rows are current at once, the last run's dark row stays until the new run is in.
    act(() => api().apply((b) => ({ ...b, safe: 6 })))
    expect(status()).toBe('Checking…')
    expect(rows().map((r) => r.textContent)).toEqual([
      'Fix before printingPage 2a.jpg may print very darkBrightenShow me',
      'Worth a lookPage 3This page is emptyShow me',
    ])
    // A second change while that run is held: still no collapse, and a row for a new empty page shows at once.
    act(() => api().apply((b) => ({ ...b, pages: [...b.pages, page('y', 'content')] })))
    expect(status()).toBe('Checking…')
    expect(rows()).toHaveLength(3)
    await act(async () => s.release('a'))
    await settled('3 things to look at')
  })

  it('runs nothing while hidden, then once when Export opens', async () => {
    const s = source()
    const { api, setActive } = setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')])]), { assets: s.assets, active: false })
    act(() => api().apply((b) => ({ ...b, safe: 6 })))
    act(() => api().apply((b) => ({ ...b, safe: 7 })))
    await new Promise((r) => setTimeout(r, 400))
    expect(s.photoUrl).not.toHaveBeenCalled()
    setActive(true)
    await settled('All clear: nothing should surprise you in print')
    await new Promise((r) => setTimeout(r, 400))
    expect(s.photoUrl).toHaveBeenCalledTimes(1)
  })

  it('stops a run in progress when Export is hidden', async () => {
    const s = source()
    s.hold('a')
    const { setActive } = setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a'), photo('f', 'b')])]), { assets: s.assets })
    await waitFor(() => expect(s.photoUrl).toHaveBeenCalledWith('a'))
    setActive(false)
    await act(async () => s.release('a'))
    await new Promise((r) => setTimeout(r, 50))
    expect(s.photoUrl).not.toHaveBeenCalledWith('b')
  })

  it('two edits 100 ms apart make one slow run', async () => {
    vi.useFakeTimers()
    const s = source()
    const { api } = setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')])]), { assets: s.assets })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(s.photoUrl).toHaveBeenCalledTimes(1)
    act(() => api().apply((b) => ({ ...b, safe: 6 })))
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    act(() => api().apply((b) => ({ ...b, safe: 7 })))
    await act(async () => { await vi.advanceTimersByTimeAsync(299) })
    expect(s.photoUrl).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(s.photoUrl).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(s.photoUrl).toHaveBeenCalledTimes(2)
    expect(status()).toBe('All clear: nothing should surprise you in print')
  })
})

describe('Brighten from the print check', () => {
  beforeEach(clearLumaCache)
  const brightenButtons = () => screen.queryAllByRole('button', { name: 'Brighten' })
  const allButton = () => screen.queryByRole('button', { name: /^Brighten all dark photos/ })
  const findEl = (b: Book, pageId: string, elId: string) => b.pages.find((p) => p.id === pageId)!.elements.find((e) => e.id === elId) as PhotoEl

  it('a dark book-page photo row has "Brighten"; one click brightens it in one undo step', async () => {
    const { api } = setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')])]), { decode: decodeAt({ a: 0.1 }) })
    await settled('1 thing to look at')
    expect(rows()[0].textContent).toBe('Fix before printingPage 2a.jpg may print very darkBrightenShow me')
    expect(allButton()).toBeNull()
    const before = api().book
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Brighten' }))
    expect(findEl(api().book, 'p', 'e').brighten).toBe(true)
    // At 0.1 the brightened photo is still dark after the re-run, but its row has no button now.
    await waitFor(() => expect(brightenButtons()).toHaveLength(0))
    expect(rows()).toHaveLength(1)
    act(() => api().undo())
    expect(api().book).toBe(before)
  })

  it('a fixed photo leaves the list after the re-run', async () => {
    // Grey 59 (0.23) is a note; brightened it reads 0.31.
    const grey = (v: number): DecodePixels => async () => new Uint8ClampedArray([v, v, v, 255])
    setup(book([page('c', 'cover'), page('p', 'content', [photo('e', 'a')])]), { decode: grey(59) })
    await settled('1 thing to look at')
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Brighten' }))
    await settled('All clear: nothing should surprise you in print')
  })

  it('no button for a crew face, a personal-copy cover or an already brightened photo', async () => {
    const cover = page('c', 'cover', [photo('hero', 'a', { role: 'cover-hero', box: { x: 40, y: 40, w: 100, h: 100 } })])
    const b = book([cover, page('p', 'content', [photo('f', 'b', { role: 'crew-face' }), photo('g', 'b', { brighten: true })])], {
      crew: [{ id: 'm', name: 'Maya', coverPhotoId: 'b' }],
    })
    setup(b, { copies: true, decode: decodeAt({ a: 0.5, b: 0.05 }) })
    await settled('3 things to look at')
    expect(rows().map((r) => r.textContent?.includes('may print very dark'))).toEqual([true, true, true])
    expect(rows()[2].textContent).toContain("Maya's cover")
    expect(brightenButtons()).toHaveLength(0)
    expect(allButton()).toBeNull()
  })

  it('"Brighten all dark photos" counts a panorama once and brightens every row in one undo step', async () => {
    // Cover at 0, so p1 is a left page and p2 its facing right page.
    const b = book([
      page('c', 'cover'),
      page('p1', 'content', [photo('e', 'a'), photo('l', 'b', { box: { x: 100, y: 50, w: 103.2, h: 100 }, panorama: { id: 'x', half: 'left' } })]),
      page('p2', 'content', [photo('r', 'b', { box: { x: 0, y: 50, w: 103.2, h: 100 }, panorama: { id: 'x', half: 'right' } })]),
    ])
    const { api } = setup(b, { decode: decodeAt({ a: 0.1, b: 0.1 }) })
    await waitFor(() => expect(rows().filter((r) => r.textContent?.includes('may print very dark'))).toHaveLength(3))
    expect(brightenButtons()).toHaveLength(3)
    const all = allButton()!
    expect(all.textContent).toBe('Brighten all dark photos (2)')
    const before = api().book
    fireEvent.click(all)
    for (const [pid, id] of [['p1', 'e'], ['p1', 'l'], ['p2', 'r']]) expect(findEl(api().book, pid, id).brighten).toBe(true)
    act(() => api().undo())
    expect(api().book).toBe(before)
  })
})
