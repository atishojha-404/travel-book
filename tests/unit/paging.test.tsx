// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Element, type Page, type PageKind } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { shownPages, stepPage } from '../../src/ui/Editor/paging'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

describe('which pages are shown', () => {
  it('page 1 and the last page alone, the others in pairs', () => {
    expect(shownPages(2, 8, 'both')).toEqual([1, 2])
    expect(shownPages(1, 8, 'both')).toEqual([1, 2])
    expect(shownPages(0, 8, 'both')).toEqual([0])
    expect(shownPages(7, 8, 'both')).toEqual([7])
    expect(shownPages(2, 8, 'one')).toEqual([2])
  })
  it('steps by a spread or by a page, and not past the ends', () => {
    expect(stepPage(2, 1, 8, 'both')).toBe(3)
    expect(stepPage(4, -1, 8, 'both')).toBe(1)
    expect(stepPage(1, -1, 8, 'both')).toBe(0)
    expect(stepPage(5, 1, 8, 'both')).toBe(7)
    expect(stepPage(7, 1, 8, 'both')).toBeNull()
    expect(stepPage(0, -1, 8, 'both')).toBeNull()
    expect(stepPage(1, 1, 8, 'one')).toBe(2)
    expect(stepPage(7, 1, 8, 'one')).toBeNull()
  })
})

const PHONE: Arrangement = { size: 'small', sideways: false }, SIDEWAYS: Arrangement = { size: 'small', sideways: true }
const TABLET: Arrangement = { size: 'medium', sideways: false }, LAPTOP: Arrangement = { size: 'wide', sideways: true }
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })
const half = (id: string, side: 'left' | 'right'): Element => ({ id, type: 'photo', box: { x: side === 'left' ? 0 : -200, y: 0, w: 400, h: 200 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', panorama: { id: 'pan', half: side } })
const KINDS: PageKind[] = ['cover', 'crew', 'dedication', 'content', 'content', 'content', 'notes', 'back']

function setup(at: Arrangement, props: Partial<Parameters<typeof Editor>[0]> = {}, elements: Record<number, Element[]> = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const book = { ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' }], pages: KINDS.map((k, i) => pg(`p${i + 1}`, k, elements[i + 1])) }
  const view = (a: Arrangement) => (
    <ArrangementContext.Provider value={a}>
      <BookProvider initial={book} folderKey="k" save={async () => {}}><Probe /><Editor assets={assets} scale={2} stickers={[]} {...props} /></BookProvider>
    </ArrangementContext.Provider>
  )
  const r = render(view(at))
  return { api: () => api, turn: (a: Arrangement) => r.rerender(view(a)) }
}
const shown = () => screen.getAllByTestId('page').map((p) => p.dataset.index)
const label = () => screen.getByTestId('spread-label').textContent!.trim()
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('the editor on a phone held upright', () => {
  it('shows one page and turns one at a time', () => {
    const onPageChange = vi.fn()
    setup(PHONE, { onPageChange })
    expect(shown()).toEqual(['0'])
    expect(label()).toBe('Page 1 of 8')
    press('Next page')
    expect(shown()).toEqual(['1'])
    press('Next page')
    expect(shown()).toEqual(['2'])
    expect(label()).toBe('Page 3 of 8')
    expect(onPageChange).toHaveBeenLastCalledWith(2)
    press('Previous page')
    expect(shown()).toEqual(['1'])
  })
  it('opens at the page it was left at, or that it is sent to', () => {
    setup(PHONE, { initialSpread: 1, initialPage: 1 })
    expect(shown()).toEqual(['1'])
    cleanup()
    setup(PHONE, { initialSpread: 2, initialSelection: { pageId: 'p5', elId: null } })
    expect(shown()).toEqual(['4'])
  })
  it('shows the neighbour of a page that is deleted or undone away', () => {
    const w = setup(PHONE, { initialSpread: 2, initialPage: 4 })
    act(() => w.api().apply((b) => ({ ...b, pages: b.pages.filter((p) => p.id !== 'p5') })))
    expect(shown()).toEqual(['4']) // the page that has taken its place
    act(() => w.api().apply((b) => ({ ...b, pages: b.pages.slice(0, 2) })))
    expect(shown()).toEqual(['1'])
  })
  it('deleting a left-hand page shows the one that takes its place, and undoing shows it again', () => {
    const w = setup(PHONE, { initialSpread: 2, initialPage: 3 })
    fireEvent.click(screen.getByRole('button', { name: 'Page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete page 4' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete page' }))
    expect(shown()).toEqual(['3'])
    act(() => w.api().undo())
    expect(shown()).toEqual(['3'])
    expect(screen.getByTestId('page').dataset.pageId).toBe('p4')
  })
  it('undoing Add page stays by where the page was', () => {
    const w = setup(PHONE, { initialSpread: 2, initialPage: 3 })
    fireEvent.click(screen.getByRole('button', { name: 'Page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }))
    const at = Number(shown()[0])
    act(() => w.api().undo())
    expect(shown()).toEqual([String(at)])
  })
  it('shows a half of a panorama by itself, without the fold', () => {
    setup(PHONE, { initialSpread: 2, initialPage: 3 }, { 4: [half('l', 'left')], 5: [half('r', 'right')] })
    expect(shown()).toEqual(['3'])
    expect(screen.queryByTestId('fold-line')).toBeNull()
    expect(within(screen.getByTestId('spread')).getAllByTestId('el')).toHaveLength(1)
  })
})

describe('turning the device', () => {
  it('sideways starts with both pages; upright again shows the page last used', () => {
    const w = setup(PHONE, { initialSpread: 2, initialPage: 3 })
    w.turn(SIDEWAYS)
    expect(shown()).toEqual(['3', '4'])
    expect(label()).toBe('Pages 4–5 · 3/5')
    fireEvent.pointerDown(screen.getAllByTestId('page')[1], { button: 0 })
    w.turn(PHONE)
    expect(shown()).toEqual(['4'])
  })
  it('tablets and laptops show both pages', () => {
    setup(TABLET, { initialSpread: 1 }); expect(shown()).toEqual(['1', '2'])
    cleanup()
    setup(LAPTOP, { initialSpread: 1 }); expect(shown()).toEqual(['1', '2'])
  })
})
