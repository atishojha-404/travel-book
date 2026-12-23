// @vitest-environment happy-dom
// One finger on the pages: tap, drag what is selected, and nothing by accident. A mouse and a pen go on as they did.
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Element, type Page, type PageKind } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())
const PHONE: Arrangement = { size: 'small', sideways: false }
const SCALE = 2
const photo = (id: string, x: number): Element => ({ id, type: 'photo', box: { x, y: 40, w: 60, h: 60 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' })
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })

const half: Element = { ...photo('a', -100), box: { x: -3, y: 40, w: 420, h: 100 }, panorama: { id: 'p', half: 'left' } } as Element
function setup(elements: Element[] = [photo('a', 20), photo('b', 100)]) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const book = { ...newBook('T', 'A'), pages: [pg('p1', 'cover'), pg('p2', 'content', elements), pg('p3', 'content'), pg('p4', 'back')] }
  const r = render(
    <ArrangementContext.Provider value={PHONE}>
      <BookProvider initial={book} folderKey="k" save={async () => {}}><Probe /><Editor assets={assets} scale={SCALE} stickers={[]} initialSpread={1} initialPage={1} /></BookProvider>
    </ArrangementContext.Provider>)
  const el = (id: string) => r.container.querySelector<HTMLElement>(`[data-testid="el"][data-id="${id}"]`)!
  const x = (id: string) => (api.book.pages[1].elements.find((e) => e.id === id) as { box: { x: number } }).box.x
  const selected = () => r.container.querySelector('[data-selected]')?.getAttribute('data-id') ?? null
  const shown = () => r.container.querySelector<HTMLElement>('[data-testid="page"]')!.dataset.index
  const paper = () => r.container.querySelector<HTMLElement>('[data-testid="page"]')!
  return { api: () => api, el, x, selected, paper, shown }
}
/** Presses on `n`, moves by (dx, dy) in steps, and ends it. */
function drag(n: Element | HTMLElement, dx: number, dy = 0, { type = 'touch', end = 'up' }: { type?: string; end?: 'up' | 'cancel' | 'none' } = {}) {
  const at = (k: number) => ({ clientX: 200 + dx * k, clientY: 300 + dy * k, pointerId: 1, isPrimary: true, button: 0, pointerType: type })
  const node = n as HTMLElement
  fireEvent.pointerDown(node, at(0))
  if (dx || dy) for (const k of [0.25, 0.5, 0.75, 1]) fireEvent.pointerMove(node, at(k))
  if (end === 'up') fireEvent.pointerUp(node, at(1))
  if (end === 'cancel') fireEvent.pointerCancel(node, at(1))
}
const tap = (n: HTMLElement) => drag(n, 0)

describe('one finger', () => {
  it('a drag on a thing that is not selected neither selects nor moves it', () => {
    const t = setup()
    drag(t.el('a'), 0, 60)
    expect(t.selected()).toBeNull()
    expect(t.x('a')).toBe(20)
    expect(t.api().canUndo).toBe(false)
  })
  it('a tap selects; a drag then moves it, as one step', () => {
    const t = setup()
    tap(t.el('a'))
    expect(t.selected()).toBe('a')
    expect(document.activeElement).toBe(t.el('a'))
    drag(t.el('a'), 50)
    expect(t.x('a')).toBe(45)
    act(() => t.api().undo())
    expect(t.x('a')).toBe(20)
    expect(t.api().canUndo).toBe(false)
  })
  it('a tap may waver a little, not more', () => {
    const t = setup()
    drag(t.el('a'), 0, 8)
    expect(t.selected()).toBe('a')
    drag(t.el('b'), 0, 12)
    expect(t.selected()).toBe('a')
  })
  it('a selected thing moves after 10 px by finger, and 3 px by mouse', () => {
    const t = setup()
    tap(t.el('a'))
    drag(t.el('a'), 8); expect(t.x('a')).toBe(20)
    drag(t.el('a'), 8, 0, { type: 'mouse' }); expect(t.x('a')).toBe(24)
  })
  it('paper: a drag keeps the selection, a tap ends it', () => {
    const t = setup()
    tap(t.el('a'))
    drag(t.paper(), 0, 60); expect(t.selected()).toBe('a')
    tap(t.paper()); expect(t.selected()).toBeNull()
  })
  it('an interrupted drag puts the thing back, and the next touch works', () => {
    const t = setup()
    tap(t.el('a'))
    drag(t.el('a'), 50, 0, { end: 'cancel' })
    expect(t.x('a')).toBe(20); expect(t.api().canUndo).toBe(false)
    expect(t.el('a').style.left).toBe('40px')
    tap(t.el('b')); expect(t.selected()).toBe('b')
  })
  it('a touch whose end was never told does not make the next one a second finger', () => {
    const t = setup()
    drag(t.paper(), 0, 60, { end: 'none' })
    fireEvent.pointerDown(t.el('b'), { clientX: 10, clientY: 10, pointerId: 7, isPrimary: true, button: 0, pointerType: 'touch' })
    fireEvent.pointerUp(t.el('b'), { clientX: 10, clientY: 10, pointerId: 7, isPrimary: true, button: 0, pointerType: 'touch' })
    expect(t.selected()).toBe('b')
  })
  it('half of a panorama is selected by a tap; it cannot be moved, so a swipe on it turns the page', () => {
    const t = setup([half])
    tap(t.el('a'))
    expect(t.selected()).toBe('a')
    drag(t.el('a'), -120)
    expect(t.shown()).toBe('2')
    expect(t.api().canUndo).toBe(false)
  })
  it('a long press opens no menu; a mouse has its own', () => {
    const t = setup()
    fireEvent.pointerDown(t.el('a'), { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', clientX: 1, clientY: 1 })
    expect(fireEvent.contextMenu(t.el('a'))).toBe(false)
    fireEvent.pointerUp(t.el('a'), { pointerId: 1, pointerType: 'touch', clientX: 1, clientY: 1 })
    fireEvent.pointerDown(t.el('a'), { pointerId: 2, isPrimary: true, button: 2, pointerType: 'mouse', clientX: 1, clientY: 1 })
    expect(fireEvent.contextMenu(t.el('a'))).toBe(true)
  })
})

describe('mouse and pen', () => {
  it('a palm neither moves nor ends what a pen drags', () => {
    const t = setup()
    const at = (id: number, x: number) => ({ clientX: x, clientY: 100, pointerId: id, isPrimary: true, button: 0, pointerType: id === 1 ? 'pen' : 'touch' })
    fireEvent.pointerDown(t.el('a'), at(1, 100)); fireEvent.pointerMove(t.el('a'), at(1, 120))
    fireEvent.pointerDown(t.el('a'), at(2, 300)); fireEvent.pointerMove(t.el('a'), at(2, 310)); fireEvent.pointerUp(t.el('a'), at(2, 310)); fireEvent.pointerCancel(t.el('a'), at(2, 310))
    expect(t.x('a')).toBe(20)
    fireEvent.pointerMove(t.el('a'), at(1, 150)); fireEvent.pointerUp(t.el('a'), at(1, 150))
    expect(t.x('a')).toBe(45)
  })
  it.each(['mouse', 'pen'])('%s: press and drag in one go', (type) => {
    const t = setup()
    drag(t.el('a'), 50, 0, { type })
    expect(t.selected()).toBe('a')
    expect(t.x('a')).toBe(45)
    fireEvent.pointerDown(t.paper(), { button: 0, pointerId: 1, pointerType: type })
    expect(t.selected()).toBeNull()
  })
})
