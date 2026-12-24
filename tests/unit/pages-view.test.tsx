// @vitest-environment happy-dom
// The view of all pages: going to one, ticking, moving by button, key and drag, and what is said of it.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Element, type Page, type PageKind } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { HOLD_MS } from '../../src/ui/PagesView'
import { BookProvider, useBook } from '../../src/ui/useBook'

const pg = (id: string, kind: PageKind, elements: Element[] = [], day?: number): Page => ({ id, kind, background: 'lined', elements, ...(day ? { day } : {}) })
const photo = (id: string, half?: 'left' | 'right'): Element => ({ id, type: 'photo', box: { x: 20, y: 20, w: 60, h: 60 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...(half ? { panorama: { id: 'P', half } } : {}) })
const pages = () => [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('a', 'content', [photo('ea')], 1), pg('b', 'content', [photo('eb')], 1), pg('l', 'content', [photo('el', 'left')], 2), pg('r', 'content', [photo('er', 'right')], 2),
  pg('c', 'content', [photo('ec')], 3), pg('n1', 'notes'), pg('n2', 'notes'), pg('n3', 'notes'), pg('back', 'back')]
const WIDE: Arrangement = { size: 'wide', sideways: true }, PHONE: Arrangement = { size: 'small', sideways: false }

function setup({ at = WIDE, list = pages(), spread = 2 } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const book: Book = { ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: null }], pages: list }
  render(<ArrangementContext.Provider value={at}><BookProvider initial={book} folderKey="k" save={async () => {}}><Probe /><Editor assets={assets} scale={2} stickers={[]} initialSpread={spread} /></BookProvider></ArrangementContext.Provider>)
  if (at === PHONE) fireEvent.click(within(screen.getByRole('toolbar', { name: 'Editor' })).getByRole('button', { name: 'Page' }))
  fireEvent.click(screen.getByRole('button', { name: 'All pages' }))
  return { api: () => api, order: () => api.book.pages.map((p) => p.id).join(' ') }
}
const view = () => screen.getByTestId('pages-view')
const go = (n: number) => within(view()).getByRole('button', { name: new RegExp(`^Page ${n},`) })
const tick = (name: string) => fireEvent.click(within(view()).getAllByRole('checkbox', { name })[0]) // both halves of a panorama have one name
const press = (name: string) => fireEvent.click(within(view()).getByRole('button', { name }))
const said = () => screen.getByTestId('pages-said').textContent
const key = (k: string, o: object = {}) => fireEvent.keyDown(document.activeElement!, { key: k, ...o })

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('the book at a glance', () => {
  it('opens on the page one was on, with every page named', () => {
    setup()
    expect(document.activeElement).toBe(go(5))
    expect(go(1).getAttribute('aria-label')).toBe('Page 1, Cover')
    expect(go(4).getAttribute('aria-label')).toBe('Page 4, Day 1, 1 photo')
    expect(go(6).getAttribute('aria-label')).toBe('Page 6, Day 2, photo across both pages')
    expect(go(9).getAttribute('aria-label')).toBe('Page 9, blank notes page')
    expect(within(view()).getAllByRole('listitem')).toHaveLength(12)
  })
  it('a press goes to the page in the editor', () => {
    setup()
    fireEvent.click(go(8))
    expect(screen.queryByTestId('pages-view')).toBeNull()
    expect(document.querySelector('[data-active]')!.getAttribute('data-page-id')).toBe('c')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'All pages' }))
  })
  it('closing shows the page one came from, wherever it was moved', () => {
    setup()
    key('ArrowRight', { altKey: true }); press('Close')
    expect(document.querySelector('[data-active]')!.getAttribute('data-page-id')).toBe('b')
  })
  it('on a phone it is in the Page drawer', () => {
    setup({ at: PHONE })
    expect(view()).toBeTruthy()
    expect(screen.queryByRole('region', { name: /^Page/ })).toBeNull()
  })
  it('draws only the pages in sight of a long book', () => {
    setup({ list: [...pages().slice(0, 3), ...Array.from({ length: 196 }, (_, i) => pg(`x${i}`, 'content', [photo(`e${i}`)])), pg('back', 'back')], spread: 50 })
    expect(within(view()).getAllByRole('listitem').length).toBeLessThan(90)
    expect(document.activeElement!.getAttribute('aria-label')).toMatch(/^Page 101,/)
  })
})

describe('ticking', () => {
  it('ticks both halves of a panorama, a run with Shift, and those between', () => {
    setup()
    tick('Select pages 6 and 7')
    expect(said()).toBe('Pages 6 and 7 selected')
    tick('Select page 4')
    expect(said()).toBe('3 pages selected')
    press('Those between')
    expect(said()).toBe('Pages 4 to 7 selected')
    press('Clear')
    expect(said()).toMatch(/^Press a page/)
    tick('Select page 4')
    fireEvent.click(within(view()).getByRole('checkbox', { name: 'Select page 8' }), { shiftKey: true })
    expect(said()).toBe('Pages 4 to 8 selected')
  })
  it('says why a page has no tick, and what to do first', () => {
    setup()
    expect(within(view()).queryByRole('checkbox', { name: 'Select page 1' })).toBeNull()
    act(() => go(1).focus()); key(' ')
    expect(said()).toMatch(/stay in their place/)
    press('Move earlier')
    expect(said()).toMatch(/Select a page first/)
  })
  it('Escape clears the ticks, then closes', () => {
    setup()
    tick('Select page 4')
    key('Escape'); expect(said()).toMatch(/^Press a page/)
    key('Escape'); expect(screen.queryByTestId('pages-view')).toBeNull()
  })
})

describe('moving by button', () => {
  it('earlier, later and back, each one step', () => {
    const t = setup(), was = t.api().book
    tick('Select page 4'); press('Move later')
    expect(t.order()).toMatch(/^cover crew ded b a l r c/)
    expect(said()).toBe('Page 4 is now page 5.')
    press('Undo')
    expect(t.api().book).toBe(was)
    expect(t.api().canUndo).toBe(false)
  })
  it('stops at the ends, and says so', () => {
    const t = setup(), was = t.api().book
    tick('Select page 4'); press('Move earlier'); expect(said()).toMatch(/no earlier/)
    press('Clear'); tick('Select page 8'); press('Move later'); expect(said()).toMatch(/no later/)
    expect(t.api().book).toBe(was)
  })
  it('tells gently when the days are no longer in order, and when they are again', () => {
    setup()
    tick('Select page 8'); press('Move earlier')
    expect(said()).toMatch(/A page of Day 2 comes after Day 3\. Headings and dates stay on their pages\./)
    expect(view().textContent).toContain('Not in the order of the days')
    press('Move later')
    expect(said()).toMatch(/follow the days again/)
    expect(view().textContent).not.toContain('Not in the order of the days')
  })
  it('to a number, or to the start or end', () => {
    const t = setup()
    tick('Select page 8'); press('Move to…')
    const field = screen.getByRole('spinbutton', { name: 'Make it page' })
    fireEvent.change(field, { target: { value: '99' } })
    expect(screen.getByRole('alert').textContent).toMatch(/from 4 to 8/)
    fireEvent.change(field, { target: { value: '5' } }); fireEvent.submit(field.closest('form')!)
    expect(t.api().book.pages[4].id).toBe('c')
    expect(said()).toMatch(/Page 8 is now page 5/)
    press('Move to…'); fireEvent.click(screen.getByRole('button', { name: 'To the end' }))
    expect(t.order()).toMatch(/ a b l r c /)
  })
})

describe('copying, adding and deleting', () => {
  it('a copy comes after its page and is ticked', () => {
    const t = setup()
    tick('Select page 4'); press('Duplicate')
    expect(said()).toMatch(/^Page copied\. The copy is page 5\./)
    expect(t.api().book.pages[4].elements).toHaveLength(1)
    expect(within(view()).getByRole('checkbox', { name: 'Select page 5' }).getAttribute('aria-checked')).toBe('true')
    act(() => t.api().undo()); expect(t.order()).toBe(pages().map((p) => p.id).join(' '))
  })
  it('a page is added after the ticked one', () => {
    const t = setup()
    tick('Select page 5'); press('Add page after')
    expect(t.api().book.pages[5]).toMatchObject({ kind: 'content', elements: [] })
    expect(said()).toMatch(/^Blank page added\. It is page 6\./)
  })
  it('asks before deleting, and leaves the padding', () => {
    const t = setup()
    tick('Select page 4'); tick('Select pages 6 and 7'); press('Delete')
    expect(screen.getByRole('alertdialog').textContent).toContain('Delete 3 pages?')
    fireEvent.click(screen.getByRole('button', { name: 'Delete pages' }))
    expect(t.order()).toMatch(/^cover crew ded b c /)
    expect(document.activeElement!.closest('[data-testid=pages-view]')).toBeTruthy()
    t.api().book.pages.slice(5, -1).forEach((p) => expect(p.kind).toBe('notes'))
    tick('Select page 6'); press('Delete')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(said()).toMatch(/multiple of 4/)
  })
})

describe('by keys', () => {
  it('arrows go about, Space ticks, Alt and an arrow move, and the focus goes with the page', () => {
    const t = setup()
    key('ArrowLeft'); expect(document.activeElement).toBe(go(4))
    key('ArrowLeft', { altKey: true }); expect(said()).toMatch(/no earlier/)
    key('ArrowRight', { altKey: true }); key('ArrowRight', { altKey: true })
    expect(t.order()).toMatch(/^cover crew ded b l r a|^cover crew ded b \S+ l r a/)
    expect(document.activeElement!.closest('li')!.getAttribute('data-page')).toBe('a')
    key('z', { ctrlKey: true }); key('z', { ctrlKey: true })
    expect(t.order()).toBe(pages().map((p) => p.id).join(' '))
    key('Home'); expect(document.activeElement).toBe(go(1))
  })
  it('Shift and arrows tick a run', () => {
    setup()
    key('ArrowLeft'); key('ArrowRight', { shiftKey: true }); key('ArrowRight', { shiftKey: true })
    expect(said()).toBe('Pages 4 to 7 selected')
  })
  it('Delete asks about the page the keys are on', () => {
    setup()
    key('Delete')
    expect(screen.getByRole('alertdialog').textContent).toContain('Delete page 5?')
  })
})

describe('dragging', () => {
  // Nothing has a size here, so the scroller is given one.
  beforeEach(() => { vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600)) })
  afterEach(() => { vi.restoreAllMocks() })
  const spot = (n: number) => { const m = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec(go(n).closest('li')!.style.transform)!; return { clientX: Number(m[1]) + 4, clientY: Number(m[2]) + 20 } }
  const pointer = (el: globalThis.Element | Window, type: string, at: object, kind = 'mouse') => fireEvent(el, new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, pointerType: kind, ...at }))
  it('with the mouse: a mark shows where it lands, and it does', () => {
    const t = setup(), to = spot(8);
    pointer(go(4), 'pointerdown', spot(4)); pointer(window, 'pointermove', to)
    expect(screen.getByTestId('drop-mark').getAttribute('data-before')).toBe('7')
    expect(said()).toBe('Lands after page 7')
    pointer(window, 'pointerup', to); fireEvent.click(go(4), { detail: 1 })
    expect(view()).toBeTruthy()
    expect(t.order().replace(/ [0-9a-f-]{36}/g, '')).toMatch(/^cover crew ded b l r a c/)
  })
  it('never lands on the cover or in a panorama: the mark shows the place there is', () => {
    setup()
    pointer(go(8), 'pointerdown', spot(8)); pointer(window, 'pointermove', spot(2))
    expect(screen.getByTestId('drop-mark').getAttribute('data-before')).toBe('3')
    pointer(window, 'pointermove', spot(7))
    expect(screen.getByTestId('drop-mark').getAttribute('data-before')).toBe('7')
  })
  it('Escape ends it without a move, and the view stays', () => {
    const t = setup(), was = t.api().book
    pointer(go(4), 'pointerdown', spot(4)); pointer(window, 'pointermove', spot(8)); key('Escape')
    pointer(window, 'pointerup', spot(8))
    expect(t.api().book).toBe(was); expect(view()).toBeTruthy(); expect(said()).toBe('Nothing was moved.')
  })
  it('a finger scrolls, unless it holds a page first', () => {
    const t = setup(), was = t.api().book
    pointer(go(4), 'pointerdown', spot(4), 'touch'); pointer(window, 'pointermove', spot(8), 'touch')
    act(() => { vi.advanceTimersByTime(HOLD_MS) })
    pointer(window, 'pointerup', spot(8), 'touch')
    expect(t.api().book).toBe(was)
    pointer(go(4), 'pointerdown', spot(4), 'touch'); act(() => { vi.advanceTimersByTime(HOLD_MS) })
    pointer(window, 'pointermove', spot(8), 'touch'); pointer(window, 'pointerup', spot(8), 'touch')
    expect(t.api().book.pages.findIndex((p) => p.id === 'a')).toBeGreaterThan(t.api().book.pages.findIndex((p) => p.id === 'r'))
  })
  it('a second finger ends it', () => {
    const t = setup(), was = t.api().book
    pointer(go(4), 'pointerdown', spot(4), 'touch'); act(() => { vi.advanceTimersByTime(HOLD_MS) })
    pointer(window, 'pointerdown', { ...spot(6), pointerId: 2, isPrimary: false }, 'touch')
    pointer(window, 'pointerup', spot(8), 'touch')
    expect(t.api().book).toBe(was)
  })
})
