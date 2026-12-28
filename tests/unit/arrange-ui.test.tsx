// @vitest-environment happy-dom
// Ordering, selecting several, and copying, in the editor.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Element, type Page } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.useRealTimers() })

const LAPTOP: Arrangement = { size: 'wide', sideways: true }, PHONE: Arrangement = { size: 'small', sideways: false }
const st = (id: string, x = 40, y = 40, extra: Partial<Element> = {}): Element => ({ id, type: 'sticker', stickerId: 'tw:1f3d4', box: { x, y, w: 20, h: 20 }, rotation: 0, ...extra } as Element)
const half = (id: string, side: 'left' | 'right'): Element => ({ id, type: 'photo', photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', rotation: 0, panorama: { id: 'P', half: side },
  box: { x: side === 'left' ? -3 : -213, y: -3, w: 426, h: 216 } })
const pg = (id: string, elements: Element[] = [], kind: Page['kind'] = 'content'): Page => ({ id, kind, background: 'lined', elements })

/** Pages p2 (left) and p3 (right) are in view, 5 px/mm. */
function setup(on: { p2?: Element[]; p3?: Element[]; p4?: Element[] } = {}, at = LAPTOP) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const book = { ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: null }],
    pages: [pg('p1', [], 'cover'), pg('p2', on.p2), pg('p3', on.p3), pg('p4', on.p4), pg('p5'), pg('p6'), pg('p7'), pg('p8', [], 'back')] }
  const r = render(
    <ArrangementContext.Provider value={at}><BookProvider initial={book} folderKey="k" save={async () => {}}><Probe />
      <Editor assets={{ photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'u', relPath: '' }) }} scale={5} stickers={[]} initialSpread={1} initialPage={2} />
    </BookProvider></ArrangementContext.Provider>)
  const el = (id: string) => r.container.querySelector<HTMLElement>(`[data-testid="el"][data-id="${id}"]`)!
  const page = (id: string) => r.container.querySelector<HTMLElement>(`[data-testid="page"][data-page-id="${id}"]`)!
  const P = { button: 0, pointerId: 1, clientX: 100, clientY: 100 }
  const click = (id: string, extra = {}) => { fireEvent.pointerDown(el(id), { ...P, ...extra }); fireEvent.pointerUp(el(id), { ...P, ...extra }) }
  const els = (id: string) => api.book.pages.find((p) => p.id === id)!.elements
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  const selected = () => Array.from(r.container.querySelectorAll<HTMLElement>('[data-testid="el"][data-selected]')).map((e) => e.dataset.id).sort().join('')
  const at0 = (id: string) => els('p3').concat(els('p2'), els('p4')).find((e) => e.id === id)!.box
  return { api: () => api, el, page, click, els, undoSteps, selected, box: at0, ids: (id = 'p3') => els(id).map((e) => e.id).join('') }
}
const said = () => screen.getByTestId('editor-said').textContent
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('order', () => {
  it('to front, back, forward and backward from the panel, and says so', () => {
    const t = setup({ p3: [st('a'), st('b'), st('c')] })
    t.click('a')
    press('To front'); expect(t.ids()).toBe('bca'); expect(said()).toBe('Now in front of everything')
    press('To front'); expect(said()).toBe('Already in front')
    press('Backward'); expect(t.ids()).toBe('bac')
    press('Forward'); expect(t.ids()).toBe('bca')
    press('To back'); expect(t.ids()).toBe('abc')
    expect(t.undoSteps()).toBe(4)
  })
  it('shows a selected thing where it is, its handles over all', () => {
    const t = setup({ p3: [st('a', 40, 40, { rotation: 30 }), st('b', 50, 50), st('c', 100, 100)] })
    t.click('a')
    expect(t.el('a').style.zIndex).toBe('')
    const front = t.el('a').querySelector<HTMLElement>('[data-front]')!
    expect(front.style.zIndex).toBe('1'); expect(front.style.transform).toBe('rotate(30deg)')
    expect(front.querySelectorAll('[data-handle]')).toHaveLength(5)
    t.click('b')
    expect(t.el('b').style.zIndex).toBe('1')
    expect(t.el('a').style.transform).toBe('rotate(30deg)')
  })
  it('has a drawer on a phone, and none for half of a wide photo', () => {
    const t = setup({ p2: [half('l', 'left')], p3: [half('r', 'right'), st('a'), st('b')] }, PHONE)
    t.click('a'); press('Arrange')
    fireEvent.click(within(screen.getByRole('region', { name: 'Arrange' })).getByRole('button', { name: 'To front' }))
    expect(t.ids()).toBe('rba')
    t.click('b'); expect(screen.queryByRole('region', { name: 'Arrange' })).not.toBeNull()
    t.click('r'); expect(screen.queryByRole('region', { name: 'Arrange' })).toBeNull()
  })
  it('the words go after a while', () => {
    vi.useFakeTimers()
    const t = setup({ p3: [st('a'), st('b')] })
    t.click('a'); press('To front')
    act(() => { vi.advanceTimersByTime(5000) })
    expect(said()).toBe('')
  })
})
