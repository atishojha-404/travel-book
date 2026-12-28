// @vitest-environment happy-dom
// Lining up while dragging, in the editor.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newBook, type Element, type Page } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import { Editor } from '../../src/ui/Editor/Editor'
import { CANCEL } from '../../src/ui/Editor/gestures'
import { BookProvider, useBook } from '../../src/ui/useBook'

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

const tape = (id: string, x: number, y: number, extra: Partial<Element> = {}): Element => ({ id, type: 'tape', box: { x, y, w: 30, h: 10 }, rotation: 0, color: '#f4d03f', ...extra } as Element)
const page = (id: string, elements: Element[] = []): Page => ({ id, kind: 'content', background: 'lined', elements })
const LAPTOP: Arrangement = { size: 'wide', sideways: true }

/** 5 px/mm: the catch is 1.2 mm. */
function setup(elements: Element[], at = LAPTOP) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const book = { ...newBook('T', 'A'), pages: [page('p1', elements), page('p2'), page('p3'), page('p4')] }
  const r = render(
    <ArrangementContext.Provider value={at}><BookProvider initial={book} folderKey="k" save={async () => {}}><Probe />
      <Editor assets={{ photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'u', relPath: '' }) }} scale={5} stickers={[]} />
    </BookProvider></ArrangementContext.Provider>)
  const el = (id: string) => r.container.querySelector<HTMLElement>(`[data-testid="el"][data-id="${id}"]`)!
  const down = (on: HTMLElement, extra = {}) => fireEvent.pointerDown(on, { clientX: 100, clientY: 100, button: 0, pointerId: 1, ...extra })
  const move = (on: HTMLElement, x: number, y: number, extra = {}) => fireEvent.pointerMove(on, { clientX: 100 + x * 5, clientY: 100 + y * 5, pointerId: 1, ...extra })
  const up = (on: HTMLElement, x: number, y: number, extra = {}) => fireEvent.pointerUp(on, { clientX: 100 + x * 5, clientY: 100 + y * 5, pointerId: 1, ...extra })
  const drag = (on: HTMLElement, x: number, y: number, extra = {}) => { down(on, extra); move(on, x, y, extra); up(on, x, y, extra) }
  return { api: () => api, el, down, move, up, drag, box: (id: string) => api.book.pages[0].elements.find((e) => e.id === id)!.box }
}
const lines = () => Array.from(document.querySelectorAll('.tb-marks__line')).map((l) => [l.getAttribute('data-axis'), Number(l.getAttribute('data-at'))])

describe('dragging', () => {
  it('catches on another thing, shows the line meanwhile, and is one undo step', () => {
    const t = setup([tape('a', 60, 20), tape('b', 100, 73)])
    t.down(t.el('b')); t.move(t.el('b'), -39, 0.2)
    expect(lines()).toContainEqual(['x', 60])
    expect(t.el('b').style.left).toBe('300px')
    t.up(t.el('b'), -39, 0.2)
    expect(lines()).toEqual([])
    expect(t.box('b')).toEqual({ x: 60, y: 73.2, w: 30, h: 10 })
    act(() => t.api().undo())
    expect(t.box('b').x).toBe(100)
    expect(t.api().canUndo).toBe(false)
  })
  it.each(['ctrlKey', 'metaKey', 'altKey'])('goes freely while %s is held', (key) => {
    const t = setup([tape('a', 60, 20), tape('b', 100, 73)])
    t.down(t.el('b')); t.move(t.el('b'), -39, 0, { [key]: true }); t.up(t.el('b'), -39, 0, { [key]: true })
    expect(t.box('b').x).toBe(61)
  })
  it('arrow keys move by exactly 1 mm beside a line', () => {
    const t = setup([tape('a', 60, 20), tape('b', 61, 73)])
    t.down(t.el('b')); t.up(t.el('b'), 0, 0)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(t.box('b').x).toBe(62)
  })
  it('a drag given up takes the lines with it', () => {
    const t = setup([tape('a', 60, 20), tape('b', 100, 73)])
    t.down(t.el('b')); t.move(t.el('b'), -39, 0)
    fireEvent(window, new Event(CANCEL))
    expect(lines()).toEqual([])
    expect(t.box('b').x).toBe(100)
  })
})

describe('resizing', () => {
  it('catches the side that moves', () => {
    const t = setup([tape('a', 60, 20), tape('b', 40, 73)])
    t.down(t.el('b')); t.up(t.el('b'), 0, 0)
    t.drag(t.el('b').querySelector('[data-handle="se"]')!, 19.2, 9)
    const b = t.box('b')
    expect([b.x, b.y, b.w, b.h].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([40, 73, 50, 19])
  })
})

describe('a flat thing beside something', () => {
  const FLAT = { w: 60, h: 6 }, under = tape('a', 40, 32, { box: { x: 40, y: 32, w: 90, h: 60 } })
  /** The width at each mm of the hand's way along it. */
  const widths = (t: ReturnType<typeof setup>, finger: boolean) => {
    const extra = finger ? { pointerType: 'touch' } : {}, handle = () => t.el('b').querySelector<HTMLElement>('[data-handle="se"]')!
    t.down(handle(), extra)
    return Array.from({ length: 40 }, (_, i) => { t.move(handle(), i + 1, 0, extra); return parseFloat(t.el('b').style.width) / 5 - 60 })
  }
  const even = (all: number[]) => all.forEach((w, i) => expect(Math.abs(w - i - 1), `${i}: ${w}`).toBeLessThanOrEqual(1.2 + 1e-6))
  it('by mouse: a drawing, which keeps its shape', () => {
    const t = setup([under, { id: 'b', type: 'doodle', rotation: 0, box: { x: 40, y: 23, ...FLAT }, strokes: [{ color: '#000000', width: 0.02, pts: [0, 0, 1, 1] }] }])
    t.down(t.el('b')); t.up(t.el('b'), 0, 0)
    even(widths(t, false))
  })
  it('by finger: a tape, flat or turned a little', () => {
    for (const rotation of [0, 4]) {
      const t = setup([under, tape('b', 40, 23, { box: { x: 40, y: 23, ...FLAT }, rotation })], { size: 'small', sideways: false })
      fireEvent.keyDown(t.el('b'), { key: 'Enter' })
      const all = widths(t, true)
      if (rotation) all.slice(1).forEach((w, i) => expect(Math.abs(w - all[i]), `${i}`).toBeLessThanOrEqual(1 + 2 * 1.2))
      else even(all)
      cleanup()
    }
  })
})

describe('the setting', () => {
  it('turns it off beside Guides, and is remembered', () => {
    const t = setup([tape('a', 60, 20), tape('b', 100, 73)])
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Line up' })
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    t.drag(t.el('b'), -39, 0)
    expect(t.box('b').x).toBe(61)
    cleanup()
    setup([])
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Line up' }).checked).toBe(false)
  })
  it('is in More on a phone', () => {
    setup([], { size: 'small', sideways: false })
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Line up while dragging' }).checked).toBe(true)
  })
})
