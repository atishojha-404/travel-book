// @vitest-environment happy-dom
// A finger on a laptop's screen: a small bar of its own over the pages, which a mouse never sees.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Element, type Page, type PageKind } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { TouchProvider } from '../../src/ui/touch'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())
const text: Element = { id: 't', type: 'text', box: { x: 20, y: 20, w: 60, h: 20 }, rotation: 0, text: 'Hello', font: 'kalam', sizePt: 14, color: '#000000', align: 'left' }
const photo: Element = { id: 'p', type: 'photo', box: { x: 100, y: 60, w: 60, h: 40 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })
function setup() {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const r = render(<TouchProvider><BookProvider initial={{ ...newBook('T', 'A'), photos: [{ id: 'y', relPath: 'y', size: 1, takenAt: null }], pages: [pg('1', 'cover'), pg('2', 'content', [text, photo]), pg('3', 'content'), pg('4', 'back')] }} folderKey="k" save={async () => {}}><Probe /><Editor assets={assets} scale={2} stickers={[]} initialSpread={1} /></BookProvider></TouchProvider>)
  const press = (n: Element | HTMLElement, pointerType: string) => {
    const at = { clientX: 5, clientY: 5, pointerId: 1, isPrimary: true, button: 0, pointerType }
    fireEvent.pointerDown(n as HTMLElement, at); fireEvent.pointerUp(n as HTMLElement, at)
  }
  return { api: () => api, el: (id: string) => r.container.querySelector<HTMLElement>(`[data-testid="el"][data-id="${id}"]`)!, press }
}
const bar = () => screen.queryByRole('toolbar', { name: 'Touch' })
const names = () => within(bar()!).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
const press = (name: string) => fireEvent.click(within(bar()!).getByRole('button', { name }))

describe('the bar for a finger on a laptop', () => {
  it('comes with a touch on the book, not elsewhere, and goes with the mouse', () => {
    const t = setup()
    expect(bar()).toBeNull()
    t.press(screen.getByRole('button', { name: 'Next spread' }), 'touch')
    expect(bar()).toBeNull()
    t.press(screen.getAllByTestId('page')[0], 'touch')
    expect(names()).toEqual(['Zoom in'])
    t.press(screen.getAllByTestId('page')[0], 'mouse')
    expect(bar()).toBeNull()
  })
  it('has what can be done with the thing tapped, but for what the panel beside it has', () => {
    const t = setup()
    t.press(t.el('t'), 'touch')
    expect(names()).toEqual(['Zoom in', 'Edit text', 'Delete', 'Done'])
    t.press(t.el('p'), 'touch')
    expect(names()).toEqual(['Zoom in', 'Replace', 'Keep shape', 'Delete', 'Done'])
    press('Done')
    expect(document.querySelector('[data-selected]')).toBeNull()
  })
  it('types on the page, as a double-click does', () => {
    const t = setup()
    t.press(t.el('t'), 'touch'); press('Edit text')
    const field = within(screen.getByTestId('spread')).getByRole('textbox') as HTMLTextAreaElement
    expect(document.activeElement).toBe(field)
    fireEvent.change(field, { target: { value: 'Namaste' } }); act(() => field.blur())
    expect((t.api().book.pages[1].elements[0] as { text: string }).text).toBe('Namaste')
  })
  it('a long press in the words being typed has its menu, to paste from', () => {
    const t = setup()
    t.press(t.el('t'), 'touch'); press('Edit text')
    const field = within(screen.getByTestId('spread')).getByRole('textbox')
    fireEvent.pointerDown(field, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch' })
    expect(fireEvent.contextMenu(field)).toBe(true)
  })
  it('zooms, replaces and deletes', () => {
    const t = setup()
    t.press(t.el('p'), 'touch')
    const w = () => parseFloat(screen.getAllByTestId('page')[0].style.width), w0 = w()
    press('Zoom in'); expect(w() / w0).toBeCloseTo(1.5)
    press('Fit'); expect(w()).toBe(w0)
    press('Replace'); fireEvent.click(within(screen.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'y' }))
    expect((t.api().book.pages[1].elements[1] as { photoId: string }).photoId).toBe('y')
    press('Delete'); expect(t.api().book.pages[1].elements).toHaveLength(1)
  })
  it('going back to the mouse goes back to Fit, which only the bar could', () => {
    const t = setup()
    t.press(t.el('p'), 'touch')
    const w = () => parseFloat(screen.getAllByTestId('page')[0].style.width), w0 = w()
    press('Zoom in')
    t.press(screen.getAllByTestId('page')[0], 'mouse')
    expect(w()).toBe(w0)
  })
})
