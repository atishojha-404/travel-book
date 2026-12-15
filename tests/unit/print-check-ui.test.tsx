// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { PrintIssue } from '../../src/core/printCheck'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { PrintCheck } from '../../src/ui/PrintCheck'
import type { DecodePixels } from '../../src/ui/printCheckAsync'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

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
  return { assets, photoUrl, over, hold: (id: string) => held.set(id, () => {}), release: (id: string) => held.get(id)?.() }
}
const decodeAt = (luma: Record<string, number> = {}): DecodePixels => async (url) => {
  const v = Math.round((luma[url.slice(4)] ?? 0.5) * 255)
  return new Uint8ClampedArray([v, v, v, 255])
}

function setup(b: Book, opts: { assets?: AssetSource; decode?: DecodePixels; copies?: boolean; onShow?: (i: PrintIssue) => void; items?: MediaItem[] } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const onShow = opts.onShow ?? vi.fn()
  render(
    <AssetContext.Provider value={opts.assets ?? source().assets}>
      <BookProvider initial={b} folderKey="k" save={async () => {}}>
        <Probe />
        <PrintCheck items={opts.items ?? ITEMS} copies={opts.copies ?? false} onShow={onShow} decode={opts.decode ?? decodeAt()} />
      </BookProvider>
    </AssetContext.Provider>,
  )
  return { api: () => api, onShow }
}

const status = () => screen.getByTestId('print-check-status').textContent
const rows = () => screen.queryAllByTestId('print-issue')
const settled = (text: string) => waitFor(() => expect(status()).toBe(text))

describe('PrintCheck', () => {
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
    expect(rows().map((r) => r.textContent?.replace(/^(Fix before printing|Worth a look)/, '').replace(/Show me$/, ''))).toEqual([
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
})
