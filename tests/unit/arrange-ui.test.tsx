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
  it('while it is dragged it is shown where it will be: under what is in front of it', () => {
    const t = setup({ p3: [st('a', 40, 40), st('b', 90, 40)] })
    t.click('a'); expect(t.el('a').style.zIndex).toBe('1')
    down(t.el('a')); move(t.el('a'), 48, 3); expect(t.el('a').style.zIndex).toBe('')
    move(t.el('a'), 0, 40); expect(t.el('a').style.zIndex).toBe('1')
    move(t.el('a'), 48, 3); up(t.el('a'), 48, 3); expect(t.el('a').style.zIndex).toBe('')
    // Dragged along together, they lie as before.
    t.click('b', { shiftKey: true }); down(t.el('a')); move(t.el('a'), 10, 40)
    expect(t.el('a').style.zIndex).toBe(''); expect(t.el('b').style.zIndex).toBe('1')
  })
  it('of several none has a layer in front that takes the presses', () => {
    const t = setup({ p3: [st('a', 40, 40), st('b', 45, 45), st('c', 100, 100)] })
    t.click('a'); t.click('c', { shiftKey: true })
    expect(t.el('a').querySelector<HTMLElement>('[data-front]')!.style.pointerEvents).toBe('none')
    expect(t.el('a').querySelector<HTMLElement>('[data-hit]')!.style.pointerEvents).toBe('auto')
  })
  it('has a drawer on a phone, which for half of a wide photo offers a copy only', () => {
    const t = setup({ p2: [half('l', 'left')], p3: [half('r', 'right'), st('a'), st('b')] }, PHONE)
    t.click('a'); press('Arrange')
    fireEvent.click(within(screen.getByRole('region', { name: 'Arrange' })).getByRole('button', { name: 'To front' }))
    expect(t.ids()).toBe('rba')
    t.click('b'); expect(screen.queryByRole('region', { name: 'Arrange' })).not.toBeNull()
    t.click('r')
    expect(within(screen.getByRole('region', { name: 'Arrange' })).getAllByRole('button').map((b) => b.textContent).filter(Boolean)).toEqual(['Copy', 'Duplicate'])
  })
  it('the words go after a while', () => {
    vi.useFakeTimers()
    const t = setup({ p3: [st('a'), st('b')] })
    t.click('a'); press('To front')
    act(() => { vi.advanceTimersByTime(5000) })
    expect(said()).toBe('')
  })
})

const key = (k: string, extra = {}) => fireEvent.keyDown(document.body, { key: k, ...extra })
const inspector = () => screen.getByRole('complementary', { name: 'Inspector' })
const move = (on: EventTarget, x: number, y: number) => fireEvent.pointerMove(on as Element & globalThis.Element, { pointerId: 1, clientX: 100 + 5 * x, clientY: 100 + 5 * y })
const up = (on: EventTarget, x: number, y: number) => fireEvent.pointerUp(on as Element & globalThis.Element, { pointerId: 1, clientX: 100 + 5 * x, clientY: 100 + 5 * y })
const down = (on: globalThis.Element, extra = {}) => fireEvent.pointerDown(on, { button: 0, pointerId: 1, clientX: 100, clientY: 100, ...extra })
const FREE = { p3: [st('a', 40, 40), st('b', 83, 91), st('c', 140, 143)] }

describe('selecting several', () => {
  it.each(['shiftKey', 'ctrlKey', 'metaKey'])('a click with %s adds and takes out, and it is said', (k) => {
    const t = setup(FREE)
    t.click('a'); t.click('b', { [k]: true }); t.click('c', { [k]: true })
    expect(t.selected()).toBe('abc'); expect(said()).toBe('3 selected')
    expect(within(inspector()).getByRole('heading', { level: 2 }).textContent).toBe('3 selected')
    expect(document.querySelectorAll('[data-handle]')).toHaveLength(0)
    t.click('b', { [k]: true })
    expect(t.selected()).toBe('ac')
    t.click('c')
    expect(t.selected()).toBe('c')
    expect(document.querySelectorAll('[data-handle]')).toHaveLength(5)
  })
  it.each(['shiftKey', 'ctrlKey', 'metaKey'])('a drag begun with %s is of that thing alone, and goes freely', (k) => {
    const t = setup(FREE), held = { [k]: true }
    t.click('a')
    down(t.el('b'), held); expect(t.selected()).toBe('a')
    // 0.4 mm beside the left side of `a`.
    fireEvent.pointerMove(t.el('b'), { pointerId: 1, clientX: 100 - 5 * 42.6, clientY: 100, ...held })
    expect(t.selected()).toBe('b')
    fireEvent.pointerUp(t.el('b'), { pointerId: 1, clientX: 100 - 5 * 42.6, clientY: 100, ...held })
    expect(t.selected()).toBe('b'); expect(t.box('b').x).toBeCloseTo(40.4, 9); expect(t.box('a').x).toBe(40)
    expect(t.undoSteps()).toBe(1)
  })
  it('one press on the other page starts anew there', () => {
    const t = setup({ ...FREE, p2: [st('z')] })
    t.click('a'); t.click('b', { shiftKey: true }); t.click('z', { shiftKey: true })
    expect(t.selected()).toBe('z')
  })
  it('Ctrl + A takes the page in use, but in a field it is the field\'s', () => {
    const t = setup({ ...FREE, p2: [st('z')] })
    key('a', { ctrlKey: true }); expect(t.selected()).toBe('abc')
    key('Escape'); expect(t.selected()).toBe('')
    down(t.page('p2')); up(window, 0, 0)
    key('A', { metaKey: true }); expect(t.selected()).toBe('z')
    const field = within(inspector()).getAllByRole('spinbutton')[0]
    expect(fireEvent.keyDown(field, { key: 'a', ctrlKey: true })).toBe(true)
  })
  it('by keyboard: Enter or Space selects, with Shift it adds', () => {
    const t = setup(FREE)
    fireEvent.keyDown(t.el('a'), { key: 'Enter' }); expect(t.selected()).toBe('a')
    fireEvent.keyDown(t.el('b'), { key: ' ', shiftKey: true }); expect(t.selected()).toBe('ab')
    fireEvent.keyDown(t.el('a'), { key: 'Enter', ctrlKey: true }); expect(t.selected()).toBe('b')
  })
  it('a box drawn on the paper takes what it touches; with Shift they come to the others', () => {
    const t = setup(FREE)
    down(t.page('p3')); move(window, 50, 50)
    expect(document.querySelector('.tb-marks__lasso')).not.toBeNull()
    expect(document.querySelectorAll('.tb-marks__on')).toHaveLength(1)
    up(window, 50, 50)
    expect(t.selected()).toBe('a'); expect(document.querySelector('.tb-marks__lasso')).toBeNull()
    down(t.page('p3'), { shiftKey: true, clientX: 700, clientY: 700 }); move(window, 80, 90); up(window, 80, 90)
    expect(t.selected()).toBe('ab')
    down(t.page('p3')); up(window, 0, 0)
    expect(t.selected()).toBe('')
  })
  it('Escape gives up the box, and a drag of them all', () => {
    const t = setup(FREE)
    down(t.page('p3')); move(window, 50, 50); key('Escape'); up(window, 50, 50)
    expect(t.selected()).toBe('')
    key('a', { ctrlKey: true })
    down(t.el('a')); move(t.el('a'), 13, 7); key('Escape'); up(t.el('a'), 13, 7)
    expect(t.box('a').x).toBe(40); expect(t.selected()).toBe('abc'); expect(t.api().canUndo).toBe(false)
    expect(t.el('b').style.left).toBe('415px')
  })
  it('undo of what added one of them leaves the others', () => {
    const t = setup(FREE)
    press('Add tape')
    const tape = t.els('p3')[3].id
    t.click('a', { shiftKey: true })
    expect(t.selected()).toBe(['a', tape].sort().join(''))
    act(() => t.api().undo())
    expect(t.selected()).toBe('a')
    t.click('b', { shiftKey: true })
    expect(t.selected()).toBe('ab'); expect(said()).toBe('2 selected')
  })
})

describe('half of a photo across both pages', () => {
  const WIDE = { p2: [half('l', 'left'), st('z')], p3: [half('r', 'right'), ...FREE.p3] }
  it('is selected alone, and that is said', () => {
    const t = setup(WIDE)
    t.click('r'); expect(t.selected()).toBe('r')
    t.click('a', { shiftKey: true }); expect(t.selected()).toBe('a')
    t.click('r', { shiftKey: true }); expect(t.selected()).toBe('a'); expect(said()).toMatch(/only be selected by itself/)
    key('a', { ctrlKey: true }); expect(t.selected()).toBe('abc')
  })
})

describe('what is done with several', () => {
  const all = (at = LAPTOP) => { const t = setup(FREE, at); key('a', { ctrlKey: true }); return t }
  it('a drag of one moves all, as one step', () => {
    const t = all()
    down(t.el('b')); move(t.el('b'), 12, 13)
    expect(t.el('a').style.left).toBe('260px')
    up(t.el('b'), 12, 13)
    expect(['a', 'b', 'c'].map((id) => [t.box(id).x, t.box(id).y])).toEqual([[52, 53], [95, 104], [152, 156]])
    expect(t.selected()).toBe('abc'); expect(t.undoSteps()).toBe(1)
  })
  it('they catch by their outer sides, together', () => {
    const t = all()
    down(t.el('b')); move(t.el('b'), -39.3, 13); up(t.el('b'), -39.3, 13)
    expect(t.box('a').x).toBeCloseTo(0, 6); expect(t.box('c').x).toBeCloseTo(100, 6)
  })
  it('arrow keys move all by exactly 1 mm, a burst being one step', () => {
    const t = all()
    key('ArrowRight'); key('ArrowRight'); key('ArrowDown', { shiftKey: true })
    expect([t.box('a'), t.box('c')]).toEqual([{ x: 42, y: 45, w: 20, h: 20 }, { x: 142, y: 148, w: 20, h: 20 }])
    expect(t.undoSteps()).toBe(1)
  })
  it('Delete removes all', () => {
    const t = all(); key('Delete')
    expect(t.ids()).toBe(''); expect(said()).toBe('3 items deleted'); expect(t.undoSteps()).toBe(1)
  })
  it('lines up, spaces and orders from the panel', () => {
    const t = all()
    press('Line up on the left'); expect(['a', 'b', 'c'].map((id) => t.box(id).x)).toEqual([40, 40, 40]); expect(said()).toBe('Lined up on the left')
    press('Space down'); expect(t.box('b').y).toBeCloseTo(91.5, 6)
    press('Line up on the left'); expect(said()).toBe('Already lined up on the left')
    expect(t.undoSteps()).toBe(2)
  })
  it('the keys go on working after a press on one of its buttons', () => {
    const t = all(), b = screen.getByRole('button', { name: 'To front' })
    fireEvent.click(b); b.focus(); fireEvent.keyDown(b, { key: 'ArrowRight' })
    expect(t.box('a').x).toBe(41)
    fireEvent.keyDown(b, { key: 'Escape' }); expect(t.selected()).toBe('')
  })
  it('two are not to be spaced', () => {
    const t = all(); t.click('c', { shiftKey: true })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Space across' }).disabled).toBe(true)
  })
  it('shows nothing that is about one', () => {
    all()
    expect(within(inspector()).queryAllByRole('spinbutton')).toHaveLength(0)
    expect(within(inspector()).queryAllByRole('combobox')).toHaveLength(0)
  })
})

describe('Select several, by finger', () => {
  const start = () => {
    const t = setup(FREE, PHONE)
    press('Page'); press('Select several')
    return t
  }
  const tapOn = (e: globalThis.Element) => {
    const F = { button: 0, pointerId: 5, pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 100 }
    fireEvent.pointerDown(e, F); fireEvent.pointerUp(e, F)
  }
  it('taps add and take out, paper keeps them, Done lets go', () => {
    const t = start()
    expect(said()).toMatch(/things to select them/)
    tapOn(t.el('a')); tapOn(t.el('b')); expect(t.selected()).toBe('ab')
    tapOn(t.page('p3')); expect(t.selected()).toBe('ab')
    tapOn(t.el('a')); expect(t.selected()).toBe('b')
    const bar = screen.getByRole('toolbar', { name: 'Selected' })
    expect(bar.textContent).toContain('1 selected')
    fireEvent.click(within(bar).getByRole('button', { name: 'Select all' })); expect(t.selected()).toBe('abc')
    fireEvent.click(within(bar).getByRole('button', { name: 'Done' }))
    expect(t.selected()).toBe(''); expect(screen.getByRole('toolbar', { name: 'Editor' })).toBeTruthy()
    tapOn(t.el('a')); tapOn(t.el('b')); expect(t.selected()).toBe('b')
  })
  it('a finger drags all that are selected', () => {
    const t = start()
    tapOn(t.el('a')); tapOn(t.el('b'))
    const F = { button: 0, pointerId: 6, pointerType: 'touch', isPrimary: true }
    fireEvent.pointerDown(t.el('a'), { ...F, clientX: 100, clientY: 100 }); fireEvent.pointerMove(t.el('a'), { ...F, clientX: 165, clientY: 135 }); fireEvent.pointerUp(t.el('a'), { ...F, clientX: 165, clientY: 135 })
    expect([t.box('a').x, t.box('b').x, t.box('c').x]).toEqual([53, 96, 140])
  })
  it('the drawer has what several can do', () => {
    const t = start()
    tapOn(t.el('a')); tapOn(t.el('b'))
    press('Arrange'); press('Line up at the top')
    expect(t.box('b').y).toBe(40)
    expect(screen.queryByRole('region', { name: 'Arrange' })).not.toBeNull()
  })
  it('turning the page ends it', () => {
    const t = start(); tapOn(t.el('a'))
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByRole('toolbar', { name: 'Editor' })).toBeTruthy(); expect(t.selected()).toBe('')
  })
})

describe('copy, cut, paste and duplicate', () => {
  const ctrl = { ctrlKey: true }
  it('by keyboard on the same page: beside the original, in front and selected', () => {
    const t = setup(FREE)
    t.click('a'); key('c', ctrl); expect(said()).toBe('1 item copied')
    key('v', ctrl)
    const copy = t.els('p3')[3]
    expect(copy.box).toEqual({ x: 45, y: 45, w: 20, h: 20 }); expect(t.selected()).toBe(copy.id)
    expect(said()).toBe('1 item pasted on page 3'); expect(t.undoSteps()).toBe(1)
  })
  it('several, cut, and pasted on another page', () => {
    const t = setup(FREE)
    t.click('a'); t.click('c', { shiftKey: true }); key('x', ctrl)
    expect(t.ids()).toBe('b'); expect(said()).toBe('2 items cut')
    down(t.page('p2')); up(window, 0, 0); key('V', { metaKey: true })
    expect(t.els('p2')).toHaveLength(2); expect(said()).toBe('2 items pasted on page 2'); expect(t.els('p2')[1].box.x - t.els('p2')[0].box.x).toBe(100)
    expect(t.undoSteps()).toBe(2)
  })
  it('the keys do nothing in a field, while words are marked, with Shift, or held down', () => {
    const t = setup(FREE)
    t.click('a')
    const field = within(inspector()).getAllByRole('spinbutton')[0]
    expect(fireEvent.keyDown(field, { key: 'c', ...ctrl })).toBe(true); key('v', ctrl); expect(said()).toBe('Nothing copied yet')
    key('c', { ctrlKey: true, shiftKey: true }); key('v', ctrl); expect(t.ids()).toBe('abc')
    const marked = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false, toString: () => 'words' } as Selection)
    key('c', ctrl); marked.mockRestore()
    key('v', ctrl); expect(t.ids()).toBe('abc')
    key('c', ctrl); key('v', { ...ctrl, repeat: true }); expect(t.ids()).toBe('abc')
  })
  it.each([['ф', 'KeyA', 'с', 'KeyC', 'м', 'KeyV'], ['α', 'KeyA', 'ψ', 'KeyC', 'ω', 'KeyV'], ['ो', 'KeyA', 'म', 'KeyC', 'न', 'KeyV']])('the keys work where the letters are not Latin: %s', (a, a2, c, c2, v, v2) => {
    const t = setup(FREE)
    key(a, { ...ctrl, code: a2 }); expect(t.selected()).toBe('abc')
    key(c, { ...ctrl, code: c2 }); expect(said()).toBe('3 items copied')
    key(v, { ...ctrl, code: v2 }); expect(t.els('p3')).toHaveLength(6)
  })
  it('and go by the letter, not by its place, where they are', () => {
    const t = setup(FREE)
    key('q', { ...ctrl, code: 'KeyA' }); expect(t.selected()).toBe('') // AZERTY
    key('a', { ...ctrl, code: 'KeyQ' }); expect(t.selected()).toBe('abc')
    key('j', { ...ctrl, code: 'KeyC' }); expect(said()).toBe('3 selected') // Dvorak
    key('c', { ...ctrl, code: 'KeyI' }); expect(said()).toBe('3 items copied')
    key('.', { ...ctrl, code: 'KeyV' }); expect(t.els('p3')).toHaveLength(3)
  })
  it('what the browser had marked goes when things are selected', () => {
    const t = setup(FREE), clear = vi.fn()
    const marked = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false, toString: () => 'words', removeAllRanges: clear } as unknown as Selection)
    t.click('a'); expect(clear).toHaveBeenCalledTimes(1)
    key('a', ctrl); expect(clear.mock.calls.length).toBeGreaterThan(1)
    marked.mockRestore()
  })
  it('the hints name the keys as the rest of the app does', () => {
    const t = setup(FREE)
    expect(screen.getByText('Line up').closest('label')!.title).toContain('Hold Ctrl, Cmd or Alt')
    t.click('a'); press('Copy')
    expect(['Copy', 'Cut', 'Paste'].map((n) => screen.getByRole('button', { name: n }).title)).toEqual(['Ctrl/Cmd+C', 'Ctrl/Cmd+X', 'Ctrl/Cmd+V'])
  })
  it('never touches the system\'s clipboard', () => {
    const write = vi.fn(), read = vi.fn()
    const get = vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ write, writeText: write, read, readText: read } as never)
    setup(FREE).click('a'); key('c', ctrl); key('v', ctrl)
    get.mockRestore()
    expect(write).not.toHaveBeenCalled(); expect(read).not.toHaveBeenCalled()
  })
  it('by the buttons; Duplicate leaves what was copied', () => {
    const t = setup(FREE)
    expect(screen.queryByRole('button', { name: 'Paste' })).toBeNull()
    t.click('b'); press('Copy'); t.click('a'); press('Duplicate')
    expect(said()).toBe('1 item duplicated'); expect(t.els('p3')[3].box.x).toBe(45)
    key('Escape'); press('Paste')
    expect(t.els('p3')[4].box.x).toBe(88); expect(t.undoSteps()).toBe(2)
  })
  it('works with the focus on a button of the panel', () => {
    const t = setup(FREE)
    t.click('a'); const copy = screen.getByRole('button', { name: 'Copy' }); fireEvent.click(copy); copy.focus()
    fireEvent.keyDown(copy, { key: 'v', ...ctrl })
    expect(t.els('p3')).toHaveLength(4)
  })
  it('half of a wide photo is copied as a photo on one page, and not cut', () => {
    const t = setup({ p2: [half('l', 'left')], p3: [half('r', 'right')] })
    t.click('r'); key('x', ctrl); expect(said()).toMatch(/can't be cut/); expect(t.ids()).toBe('r')
    expect(screen.queryByRole('button', { name: 'Cut' })).toBeNull()
    press('Copy'); key('v', ctrl)
    expect(t.els('p3')).toHaveLength(2); expect(t.els('p3')[1]).not.toHaveProperty('panorama')
  })
  it('on a phone: Paste is in Add once something is copied, Duplicate is in the bar for several', () => {
    const t = setup(FREE, PHONE)
    press('Add'); expect(screen.queryByRole('button', { name: /^Paste/ })).toBeNull(); press('Add')
    t.click('a'); press('Arrange'); press('Copy')
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Selected' })).getByRole('button', { name: 'Done' }))
    press('Add'); press('Paste')
    expect(t.els('p3')).toHaveLength(4)
    key('a', ctrl)
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Selected' })).getByRole('button', { name: 'Duplicate' }))
    expect(t.els('p3')).toHaveLength(8)
    expect(t.selected().length).toBeGreaterThan(4)
  })
})
