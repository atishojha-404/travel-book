// @vitest-environment happy-dom
// The Special page menu next to Add page: a menu button with Trip stats, Packing list, Best moments and Crew awards.
// Choosing one inserts its page(s) where Add page would, in one undo step, and shows them. A disabled item shows its
// reason and does nothing.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type CrewMember, type Element, type Page, type PageKind } from '../../src/core/model'
import { SPECIAL_LABEL, type SpecialKind } from '../../src/core/layout/specialPages'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(cleanup)

const KINDS: SpecialKind[] = ['stats', 'packing', 'moments', 'awards', 'map']
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })
const item = (id: string, takenAt: string | null): MediaItem =>
  ({ id, relPath: id, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 400, height: 300 })
const ITEMS = [item('a.jpg', '2024-11-02T08:00:00'), item('b.jpg', '2024-11-03T08:00:00')]
const sel: Element = { id: 'e1', type: 'text', box: { x: 30, y: 30, w: 40, h: 10 }, rotation: 0, text: 'hi', font: 'caveat', sizePt: 20, color: '#000', align: 'left' }

function setup({ crew = [] as CrewMember[], picks = ['a.jpg', 'b.jpg'], items = ITEMS } = {}) {
  const book: Book = {
    ...newBook('T', 'A'), crew, picks, dateRange: ['2024-11-02', '2024-11-03'],
    photos: items.map(({ id, relPath, size, takenAt }) => ({ id, relPath, size, takenAt })),
    // cover | crew, dedication | c1, c2 | notes, back
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content', [sel]), pg('c2', 'content'), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back')],
  }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} initialSpread={2} items={items} />
    </BookProvider>,
  )
  const button = () => r.getByRole('button', { name: 'Special page' })
  const open = () => { const b = button(); b.focus(); fireEvent.click(b); return r.getByRole('menu', { name: 'Special page' }) }
  const item_ = (label: string) => within(r.getByRole('menu', { name: 'Special page' })).getByRole('menuitem', { name: label })
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  const texts = (p: Page) => p.elements.flatMap((e) => (e.type === 'text' ? [e.text] : []))
  return { ...r, api: () => api, button, open, item: item_, undoSteps, texts }
}

describe('Special page menu', () => {
  it('is a menu button listing the five kinds in order', () => {
    const t = setup()
    const b = t.button()
    expect(b.getAttribute('aria-haspopup')).toBe('menu')
    expect(b.getAttribute('aria-expanded')).toBe('false')
    const menu = t.open()
    expect(b.getAttribute('aria-expanded')).toBe('true')
    expect(b.getAttribute('aria-controls')).toBe(menu.id)
    expect(within(menu).getAllByRole('menuitem').map((m) => m.getAttribute('aria-label') ?? m.textContent))
      .toEqual(['Trip stats', 'Packing list', 'Best moments', 'Crew awards', 'Route map'])
    expect(KINDS.map((k) => SPECIAL_LABEL[k])).toEqual(['Trip stats', 'Packing list', 'Best moments', 'Crew awards', 'Route map'])
  })

  it('Trip stats inserts a content page titled "Our trip in numbers" after the spread, in one undo step, and shows it', () => {
    const t = setup() // spread 2 = pages 4–5 (c1, c2)
    t.open()
    fireEvent.click(t.item('Trip stats'))
    expect(t.queryByRole('menu')).toBeNull()
    const pages = t.api().book.pages
    expect(pages.length % 4).toBe(0)
    expect(pages[5].kind).toBe('content')
    expect(t.texts(pages[5])).toContain('Our trip in numbers')
    expect(pages.at(-1)!.id).toBe('back')
    // The view moves to the new page (page 6: spread 3 = pages 6–7) and nothing is selected.
    expect(t.getByTestId('spread-label').textContent).toMatch(/^Pages 6–7/)
    expect(t.container.querySelector('[data-testid="el"][data-selected="true"]')).toBeNull()
    expect(t.undoSteps()).toBe(1)
    expect(t.api().book.pages.map((p) => p.id)).toEqual(['cover', 'crew', 'ded', 'c1', 'c2', 'n1', 'x', 'back'])
  })

  it('with no crew, Crew awards is disabled and shows "Add your crew first"; choosing it does nothing', () => {
    const t = setup()
    t.open()
    const awards = t.item('Crew awards')
    expect(awards.getAttribute('aria-disabled')).toBe('true')
    expect(awards.textContent).toContain('Add your crew first')
    expect(t.item('Trip stats').getAttribute('aria-disabled')).toBeNull()
    const before = t.api().book
    fireEvent.click(awards)
    expect(t.api().book).toBe(before)
    expect(t.getByRole('menu', { name: 'Special page' })).toBeTruthy() // stays open
    awards.focus()
    fireEvent.keyDown(awards, { key: 'Enter' })
    fireEvent.keyDown(awards, { key: ' ' })
    expect(t.api().book).toBe(before)
    expect(t.getByRole('menu', { name: 'Special page' })).toBeTruthy()
    expect(t.api().canUndo).toBe(false)
  })

  it('with no picks, Best moments is disabled with "Pick some photos first"', () => {
    const t = setup({ picks: [] })
    t.open()
    const m = t.item('Best moments')
    expect(m.getAttribute('aria-disabled')).toBe('true')
    expect(m.textContent).toContain('Pick some photos first')
  })

  it('with a crew, Crew awards inserts an awards page naming them', () => {
    const t = setup({ crew: [{ id: 'm1', name: 'Asha' }] })
    t.open()
    expect(t.item('Crew awards').getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(t.item('Crew awards'))
    const p = t.api().book.pages[5]
    expect(t.texts(p)).toEqual(expect.arrayContaining(['Crew awards', 'Asha', 'Chief navigator']))
    expect(t.undoSteps()).toBe(1)
  })

  it('Best moments uses the trip\'s media items', () => {
    const t = setup()
    t.open()
    fireEvent.click(t.item('Best moments'))
    const p = t.api().book.pages[5]
    expect(p.elements.filter((e) => e.type === 'photo').map((e) => e.type === 'photo' && e.photoId)).toEqual(['a.jpg', 'b.jpg'])
  })

  it('is keyboard operable: arrows wrap (disabled items included), Home/End, Escape returns focus, Enter chooses', () => {
    const t = setup()
    const b = t.button()
    b.focus()
    fireEvent.keyDown(b, { key: 'ArrowDown' })
    const items = within(t.getByRole('menu', { name: 'Special page' })).getAllByRole('menuitem')
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[4]) // Route map, disabled, still in the order
    fireEvent.keyDown(items[4], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'End' })
    expect(document.activeElement).toBe(items[4])
    fireEvent.keyDown(items[4], { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'Escape' })
    expect(t.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(b)

    fireEvent.keyDown(b, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(within(t.getByRole('menu')).getAllByRole('menuitem')[4])
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' }) // up twice from Route map: Best moments
    expect(t.queryByRole('menu')).toBeNull()
    expect(t.texts(t.api().book.pages[5])).toContain('Best moments')
  })

  it('menu keys do not reach the editor (Escape keeps the selection, arrows do not nudge it)', () => {
    const t = setup()
    const el = t.container.querySelector('[data-testid="el"][data-id="e1"]') as HTMLElement
    fireEvent.pointerDown(el, { clientX: 0, clientY: 0, button: 0, pointerId: 1 }); fireEvent.pointerUp(el, { clientX: 0, clientY: 0, pointerId: 1 })
    expect(el.getAttribute('data-selected')).toBe('true')
    const menu = t.open()
    const first = within(menu).getAllByRole('menuitem')[0]
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(el.getAttribute('data-selected')).toBe('true')
    expect(t.api().book.pages[3].elements[0].box.y).toBe(30)
    expect(t.api().canUndo).toBe(false)
  })

  it('Route map shows its hint when enabled', () => {
    const gps = [ITEMS[0], ITEMS[1]].map((m, i) => ({ ...m, gps: [28.15 + i * 0.05, 85.33] as [number, number] }))
    const t = setup({ items: gps })
    t.open()
    const m = t.item('Route map')
    expect(m.getAttribute('aria-disabled')).toBeNull()
    expect(m.textContent).toContain("Drawn from your photos' locations")
    const id = m.getAttribute('aria-describedby')!
    expect(document.getElementById(id)!.textContent).toContain('to leave a day out, delete its line, dot, number and any pin on it')
    fireEvent.click(m)
    expect(t.api().book.pages.some((p) => t.texts(p).includes('Our route'))).toBe(true)
  })

  it('Route map shows "Not enough photo locations" when disabled', () => {
    const t = setup()
    t.open()
    const m = t.item('Route map')
    expect(m.getAttribute('aria-disabled')).toBe('true')
    expect(m.textContent).toContain('Not enough photo locations')
  })
})
