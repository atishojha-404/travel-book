// @vitest-environment happy-dom
// The editor's bars and drawers on phones and tablets.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Element, type Page, type PageKind } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import type { StickerDef } from '../../src/ui/stickers'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

const PHONE: Arrangement = { size: 'small', sideways: false }, TABLET: Arrangement = { size: 'medium', sideways: false }, LAPTOP: Arrangement = { size: 'wide', sideways: true }
const pg = (id: string, kind: PageKind, elements: Element[] = [], day?: number): Page => ({ id, kind, background: 'lined', elements, ...(day ? { day } : {}) })
const stickers: StickerDef[] = [{ id: 'tw:1f3d4', label: 'Snow-capped mountain', category: 'Outdoors' } as StickerDef]
const sticker: Element = { id: 's1', type: 'sticker', stickerId: 'tw:1f3d4', rotation: 0, box: { x: 10, y: 10, w: 20, h: 20 } }

function setup(at: Arrangement = PHONE, page = 3, save = async () => {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const book = { ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' }], picks: ['a.jpg'],
    pages: [pg('p1', 'cover'), pg('p2', 'crew'), pg('p3', 'dedication'), pg('p4', 'content', [sticker], 1), pg('p5', 'content', [], 1), pg('p6', 'content', [], 1), pg('p7', 'notes'), pg('p8', 'back')] }
  const view = (a: Arrangement) => (
    <ArrangementContext.Provider value={a}>
      <BookProvider initial={book} folderKey="k" save={save}><Probe /><Editor assets={assets} scale={2} stickers={stickers} initialSpread={Math.floor((page + 1) / 2)} initialPage={page} /></BookProvider>
    </ArrangementContext.Provider>
  )
  const r = render(view(at))
  return { api: () => api, turn: (a: Arrangement) => r.rerender(view(a)), els: () => api.book.pages[page].elements }
}
const bar = () => screen.getByRole('toolbar', { name: 'Editor' })
const inBar = (name: string) => within(bar()).getByRole('button', { name })
const drawer = (name: string | RegExp) => screen.queryByRole('region', { name })
const inDrawer = (title: string | RegExp, name: string | RegExp) => within(drawer(title)!).getByRole('button', { name })
const pressPage = () => fireEvent.pointerDown(screen.getAllByTestId('page')[0], { button: 0 })

describe('the bar on a phone', () => {
  it('has five buttons, and each opens its drawer in place of the last', () => {
    setup()
    expect(within(bar()).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Add', 'Stickers', 'Page', 'Book style', 'More'])
    fireEvent.click(inBar('Add'))
    expect(drawer('Add to page 4')).not.toBeNull()
    expect(inBar('Add').getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(inBar('Stickers'))
    expect(drawer('Add to page 4')).toBeNull()
    expect(drawer('Stickers')).not.toBeNull()
    fireEvent.click(inBar('Stickers'))
    expect(drawer('Stickers')).toBeNull()
  })
  it('a press on the book closes the drawer', () => {
    setup()
    fireEvent.click(inBar('More'))
    pressPage()
    expect(drawer('More')).toBeNull()
  })
  it('Book style opens the panel', () => {
    setup()
    fireEvent.click(inBar('Book style'))
    expect(screen.getByRole('dialog', { name: 'Book style' })).toBeTruthy()
  })
})

describe('Add', () => {
  it('offers everything the toolbar does', () => {
    setup()
    fireEvent.click(inBar('Add'))
    const names = within(drawer('Add to page 4')!).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
    for (const n of ['Photo', 'Text', 'Stamp', 'Tape', 'QR code', 'Draw', 'Ticket', 'Boarding pass', 'Postcard', 'More prompts…']) expect(names).toContain(n)
  })
  it('says why there is nothing to write about', () => {
    setup(PHONE, 1)
    fireEvent.click(inBar('Add'))
    expect(drawer('Add to page 2')!.textContent).toContain("Go to a day's pages to write about it")
  })
  it('adding text closes the drawer and selects it', () => {
    const w = setup()
    fireEvent.click(inBar('Add'))
    fireEvent.click(inDrawer('Add to page 4', 'Text'))
    expect(w.els().at(-1)!.type).toBe('text')
    expect(drawer('Add to page 4')).toBeNull()
    expect(document.querySelector('[data-selected]')?.getAttribute('data-id')).toBe(w.els().at(-1)!.id)
  })
  it('a photo is chosen in the picker', () => {
    const w = setup()
    fireEvent.click(inBar('Add'))
    fireEvent.click(inDrawer('Add to page 4', 'Photo'))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'a.jpg' }))
    expect(w.els().at(-1)).toMatchObject({ type: 'photo', photoId: 'a.jpg' })
  })
  it('a QR code form and the prompt list open', () => {
    setup()
    fireEvent.click(inBar('Add')); fireEvent.click(inDrawer('Add to page 4', 'QR code'))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(document.activeElement).toBe(inBar('Add'))
    fireEvent.click(inBar('Add')); fireEvent.click(inDrawer('Add to page 4', 'More prompts…'))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
  it('drawing puts the Drawing bar in place of the bar, until Done', () => {
    setup()
    fireEvent.click(inBar('Add')); fireEvent.click(inDrawer('Add to page 4', 'Draw'))
    expect(screen.queryByRole('toolbar', { name: 'Editor' })).toBeNull()
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Drawing' })).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('toolbar', { name: 'Drawing' })).toBeNull()
    expect(bar()).toBeTruthy()
  })
})

describe('Stickers', () => {
  it('a tap adds one, selects it and closes the drawer', () => {
    const w = setup()
    fireEvent.click(inBar('Stickers'))
    expect(drawer('Stickers')!.textContent).toContain('Tap to add to the page.')
    expect(drawer('Stickers')!.textContent).toContain('Upload sticker')
    fireEvent.click(inDrawer('Stickers', 'Snow-capped mountain'))
    expect(w.els()).toHaveLength(2)
    expect(drawer('Stickers')).toBeNull()
  })
})

describe('Page', () => {
  it('has the paper, and adds, makes and deletes pages', () => {
    const w = setup()
    fireEvent.click(inBar('Page'))
    fireEvent.click(within(drawer('Page 4')!).getByRole('radio', { name: 'Grid' }))
    expect(w.api().book.pages[3].background).toBe('grid')
    for (const n of ['Trip stats', 'Packing list', 'Best moments']) expect(inDrawer('Page 4', new RegExp(n))).toBeTruthy()
    fireEvent.click(inDrawer('Page 4', 'Delete page 4'))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete page' }))
    expect(w.api().book.pages.some((p) => p.id === 'p4')).toBe(false)
    act(() => w.api().undo())
    if (!drawer(/^Page \d+$/)) fireEvent.click(inBar('Page'))
    const days = () => w.api().book.pages.filter((p) => p.kind === 'content').length // the notes pages at the end make room
    const before = days()
    fireEvent.click(inDrawer(/^Page \d+$/, 'Add page'))
    expect(days()).toBe(before + 1)
    expect(drawer(/^Page \d+$/)).toBeNull()
  })
  it('says why a page cannot be deleted, or a special page made', () => {
    setup(PHONE, 1)
    fireEvent.click(inBar('Page'))
    expect((inDrawer('Page 2', 'Delete page 2') as HTMLButtonElement).disabled).toBe(true)
    expect(drawer('Page 2')!.textContent).toContain('The cover, crew, dedication and back pages stay in the book')
    const map = inDrawer('Page 2', /Route map/)
    expect(map.getAttribute('aria-disabled')).toBe('true')
    expect(map.textContent!.length).toBeGreaterThan('Route map'.length)
  })
})

describe('More', () => {
  it('has guides, the print preview, both pages and how the autosave stands', () => {
    setup()
    fireEvent.click(inBar('More'))
    const box = (name: string) => within(drawer('More')!).getByRole('checkbox', { name }) as HTMLInputElement
    expect(box('Guides').checked).toBe(true)
    fireEvent.click(box('How it will print')); expect(box('How it will print').checked).toBe(true)
    expect(screen.getAllByTestId('page')).toHaveLength(1)
    fireEvent.click(box('Both pages'))
    expect(screen.getAllByTestId('page')).toHaveLength(2)
    expect(within(drawer('More')!).getByTestId('save-status')).toBeTruthy()
  })
  it('a failed autosave is said without opening anything', async () => {
    vi.useFakeTimers()
    try {
      const w = setup(PHONE, 3, async () => { throw new Error('full') })
      act(() => w.api().apply((b) => ({ ...b, title: 'x' })))
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(screen.getByText('Autosave failed')).toBeTruthy()
    } finally { vi.useRealTimers() }
  })
})

describe('tablets and laptops', () => {
  it('a tablet has the bar with page turning in it, and no Both pages', () => {
    setup(TABLET)
    expect(inBar('Next spread')).toBeTruthy()
    fireEvent.click(inBar('More'))
    expect(within(drawer('More')!).queryByRole('checkbox', { name: 'Both pages' })).toBeNull()
  })
  it('a laptop has its toolbar and panels; an open drawer goes when the window becomes wide', () => {
    const w = setup(TABLET)
    fireEvent.click(inBar('Stickers'))
    expect(screen.queryByRole('complementary', { name: 'Stickers' })).toBeNull()
    w.turn(LAPTOP)
    expect(document.querySelector('.tb-drawer')).toBeNull()
    expect(screen.getByRole('complementary', { name: 'Stickers' })).toBeTruthy()
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeTruthy()
    expect(inBar('Add text')).toBeTruthy()
    w.turn(TABLET)
    expect(document.querySelector('.tb-drawer')).toBeNull()
  })
})
