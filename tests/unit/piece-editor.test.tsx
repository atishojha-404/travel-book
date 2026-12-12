// @vitest-environment happy-dom
// Travel pieces in the editor: the Add piece menu (a menu button with the five kinds) and the piece Inspector
// (one field per text field, Weather and Mood as icon swatches with None, the accent colour). Each change is one
// undo step.
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type FontId, type Page, type PieceEl } from '../../src/core/model'
import { PIECE_KINDS } from '../../src/core/model'
import { PIECE_LABEL, PIECE_SIZE, pieceParts, type Part } from '../../src/core/pieces'
import { fitSlot, type PieceFonts } from '../../src/core/pieceText'
import { STYLES } from '../../src/core/styles'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { resetPieceFonts } from '../../src/ui/render/pieceFonts'
import { BookProvider, useBook } from '../../src/ui/useBook'

const FILE: Partial<Record<FontId, string>> = { caveat: 'Caveat-VariableFont_wght.ttf', kalam: 'Kalam-Regular.ttf' }
const bytes = (id: FontId): ArrayBuffer => {
  const b = readFileSync(`public/fonts/${FILE[id]}`)
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
vi.mock('../../src/platform/exportDeps', () => ({ loadFont: vi.fn(async (id: FontId) => bytes(id)) }))
const { loadFont } = await import('../../src/platform/exportDeps')

beforeEach(() => { resetPieceFonts(); vi.mocked(loadFont).mockClear() })
afterEach(cleanup)

const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const pg = (id: string): Page => ({ id, kind: 'content', background: 'lined', elements: [] })

function setup() {
  const book: Book = { ...newBook('Annapurna', 'Atish'), pages: [pg('p1'), pg('p2'), pg('p3'), pg('p4')] }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} />
    </BookProvider>,
  )
  const button = () => r.getByRole('button', { name: 'Add piece' })
  const open = () => { const b = button(); b.focus(); fireEvent.click(b); return r.getByRole('menu', { name: 'Add piece' }) }
  const pieces = () => api.book.pages[0].elements.filter((e): e is PieceEl => e.type === 'piece')
  const add = (label: string) => fireEvent.click(within(open()).getByRole('menuitem', { name: label }))
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  const inspector = () => within(r.getByRole('complementary', { name: 'Inspector' }))
  return { ...r, api: () => api, button, open, pieces, add, undoSteps, inspector }
}

const slotOf = (el: PieceEl, key: string) =>
  pieceParts(el, 'diary').find((p): p is Extract<Part, { shape: 'slot' }> => p.shape === 'slot' && p.key === key)!

describe('Add piece menu', () => {
  it('is a menu button listing the five kinds', () => {
    const t = setup()
    const b = t.button()
    expect(b.getAttribute('aria-haspopup')).toBe('menu')
    expect(b.getAttribute('aria-expanded')).toBe('false')
    expect(t.queryByRole('menu')).toBeNull()
    const menu = t.open()
    expect(b.getAttribute('aria-expanded')).toBe('true')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(PIECE_KINDS.map((k) => PIECE_LABEL[k]))
    expect(PIECE_KINDS.map((k) => PIECE_LABEL[k])).toEqual(['Ticket', 'Boarding pass', 'Postcard', 'Luggage tag', 'Day details'])
  })

  it('opening it starts loading the fonts piece text needs, before any piece is on the page', async () => {
    const t = setup()
    t.open()
    expect(t.pieces()).toHaveLength(0)
    await waitFor(() => expect(vi.mocked(loadFont)).toHaveBeenCalled())
  })

  it('choosing Boarding pass adds one piece with the example values and selects it, in one undo step', () => {
    const t = setup()
    t.add('Boarding pass')
    expect(t.queryByRole('menu')).toBeNull()
    const [p] = t.pieces()
    expect(t.pieces()).toHaveLength(1)
    expect(p).toMatchObject({ kind: 'boarding', rotation: 0, color: STYLES.diary.stamp[0], fields: { from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A', name: 'Atish' } })
    expect(p.box).toMatchObject({ w: PIECE_SIZE.boarding.w, h: PIECE_SIZE.boarding.h })
    expect(t.container.querySelector(`[data-testid="el"][data-id="${p.id}"]`)!.getAttribute('data-selected')).toBe('true')
    expect(t.inspector().getByRole('heading', { name: 'Boarding pass' })).toBeTruthy()
    expect(t.undoSteps()).toBe(1)
    expect(t.pieces()).toHaveLength(0)
  })

  it('is keyboard operable: arrows move, Enter chooses, Escape closes and returns focus to the button', () => {
    const t = setup()
    const b = t.button()
    b.focus()
    fireEvent.keyDown(b, { key: 'ArrowDown' })
    const menu = t.getByRole('menu', { name: 'Add piece' })
    const items = within(menu).getAllByRole('menuitem')
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[4]) // wraps
    fireEvent.keyDown(items[4], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'End' })
    expect(document.activeElement).toBe(items[4])
    fireEvent.keyDown(items[4], { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'Escape' })
    expect(t.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(b)
    expect(b.getAttribute('aria-expanded')).toBe('false')

    // Open again and choose Day details with Enter; Space works the same.
    fireEvent.keyDown(b, { key: 'ArrowDown' })
    let item = within(t.getByRole('menu')).getAllByRole('menuitem')[0]
    fireEvent.keyDown(item, { key: 'ArrowDown' }); fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' }); fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement!.textContent).toBe('Day details')
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(t.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(b)
    expect(t.pieces().map((p) => p.kind)).toEqual(['day'])
    fireEvent.keyDown(b, { key: 'ArrowDown' })
    item = within(t.getByRole('menu')).getAllByRole('menuitem')[0]
    fireEvent.keyDown(item, { key: ' ' })
    expect(t.pieces().map((p) => p.kind)).toEqual(['day', 'ticket'])
  })

  it('menu keys do not reach the editor (Escape keeps the selection, arrows do not nudge it)', () => {
    const t = setup()
    t.add('Ticket')
    const before = t.pieces()[0].box
    const menu = t.open()
    const item = within(menu).getAllByRole('menuitem')[0]
    fireEvent.keyDown(item, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(t.pieces()[0].box).toEqual(before)
    expect(t.inspector().getByRole('heading', { name: 'Ticket' })).toBeTruthy()
  })
})

describe('piece Inspector', () => {
  it('editing From to "BKK" is one undo step and shows in the element', async () => {
    const t = setup()
    t.add('Boarding pass')
    const id = t.pieces()[0].id
    const node = () => t.container.querySelector(`[data-testid="el"][data-id="${id}"]`)!
    await waitFor(() => expect(node().querySelectorAll('path[data-slot="from"]').length).toBeGreaterThan(0))
    const fonts: PieceFonts = { caveat: bytes('caveat'), kalam: bytes('kalam') }
    const ktm = fitSlot(slotOf(t.pieces()[0], 'from'), fonts)!.lines[0].d

    const labels = t.inspector().getAllByRole('textbox').map((x) => x.getAttribute('aria-label'))
    expect(labels).toEqual(['From', 'To', 'Flight', 'Seat', 'Date', 'Name'])
    const from = t.inspector().getByRole('textbox', { name: 'From' }) as HTMLInputElement
    expect(from.value).toBe('KTM')
    const base = t.api().book
    fireEvent.focus(from)
    fireEvent.change(from, { target: { value: 'BK' } })
    fireEvent.change(from, { target: { value: 'BKK' } })
    expect(t.pieces()[0].fields.from).toBe('KTM') // not per keystroke
    fireEvent.keyDown(from, { key: 'Enter' })
    expect(t.pieces()[0].fields.from).toBe('BKK')

    const bkk = fitSlot(slotOf(t.pieces()[0], 'from'), fonts)!.lines[0].d
    expect(bkk).not.toBe(ktm)
    await waitFor(() => expect(node().querySelector('path[data-slot="from"]')!.getAttribute('d')).toBe(bkk))

    act(() => t.api().undo())
    expect(t.api().book).toBe(base)
    expect(t.pieces()[0].fields.from).toBe('KTM')
  })

  it('emptying a field removes it from the piece', () => {
    const t = setup()
    t.add('Ticket')
    const what = t.inspector().getByRole('textbox', { name: 'What' })
    fireEvent.focus(what)
    fireEvent.change(what, { target: { value: '' } })
    fireEvent.blur(what)
    expect('title' in t.pieces()[0].fields).toBe(false)
  })

  it('the postcard Message is multi-line', () => {
    const t = setup()
    t.add('Postcard')
    expect(t.inspector().getByRole('textbox', { name: 'Message' }).tagName).toBe('TEXTAREA')
    expect(t.inspector().getByRole('textbox', { name: 'Place' }).tagName).toBe('INPUT')
  })

  it('Weather and Mood are icon swatches with labels; Rain sets weather, None removes it', () => {
    const t = setup()
    t.add('Day details')
    expect(t.inspector().getAllByRole('textbox').map((x) => x.getAttribute('aria-label'))).toEqual(['Place', 'Distance'])
    const weather = t.inspector().getByRole('radiogroup', { name: 'Weather' })
    expect(within(weather).getAllByRole('radio').map((r) => r.textContent))
      .toEqual(['None', 'Sunny', 'Partly cloudy', 'Cloudy', 'Rain', 'Snow', 'Windy'])
    const imgs = Array.from(weather.querySelectorAll('img')).map((i) => i.getAttribute('src'))
    expect(imgs).toHaveLength(6)
    expect(imgs[3]).toMatch(/stickers\/1f327\.svg$/)
    expect(within(weather).getByRole('radio', { name: 'Sunny' }).getAttribute('aria-checked')).toBe('true')
    const mood = t.inspector().getByRole('radiogroup', { name: 'Mood' })
    expect(within(mood).getAllByRole('radio').map((r) => r.textContent))
      .toEqual(['None', 'Happy', 'Loved it', 'Tired', 'Celebrating', 'Worn out', 'Thoughtful'])
    expect(mood.querySelectorAll('img')).toHaveLength(6)

    const before = t.api().book
    fireEvent.click(within(weather).getByRole('radio', { name: 'Rain' }))
    expect(t.pieces()[0].fields.weather).toBe('rain')
    expect(within(t.inspector().getByRole('radiogroup', { name: 'Weather' })).getByRole('radio', { name: 'Rain' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(t.inspector().getByRole('radiogroup', { name: 'Mood' })).getByRole('radio', { name: 'None' }))
    expect('mood' in t.pieces()[0].fields).toBe(false)
    fireEvent.click(within(t.inspector().getByRole('radiogroup', { name: 'Weather' })).getByRole('radio', { name: 'None' }))
    expect('weather' in t.pieces()[0].fields).toBe(false)
    expect(within(t.inspector().getByRole('radiogroup', { name: 'Weather' })).getByRole('radio', { name: 'None' }).getAttribute('aria-checked')).toBe('true')
    // Three changes, three undo steps.
    act(() => t.api().undo()); act(() => t.api().undo()); act(() => t.api().undo())
    expect(t.api().book).toBe(before)
  })

  it('changing the colour is one undo step', () => {
    const t = setup()
    t.add('Luggage tag')
    const base = t.api().book
    const colour = t.inspector().getByLabelText('Colour') as HTMLInputElement
    expect(colour.type).toBe('color')
    expect(colour.value).toBe(STYLES.diary.stamp[0])
    fireEvent.focus(colour)
    fireEvent.change(colour, { target: { value: '#123456' } })
    fireEvent.blur(colour)
    expect(t.pieces()[0].color).toBe('#123456')
    act(() => t.api().undo())
    expect(t.api().book).toBe(base)
  })

  it('rotation and Delete work as for other elements', () => {
    const t = setup()
    t.add('Ticket')
    const rot = t.inspector().getByRole('spinbutton', { name: 'Rotation (°)' })
    fireEvent.focus(rot)
    fireEvent.change(rot, { target: { value: '5' } })
    fireEvent.blur(rot)
    expect(t.pieces()[0].rotation).toBe(5)
    fireEvent.click(t.inspector().getByRole('button', { name: 'Delete element' }))
    expect(t.pieces()).toHaveLength(0)
  })
})

describe('keys inside the Inspector', () => {
  const dayEl = (t: ReturnType<typeof setup>) => t.container.querySelector('[data-testid="el"][data-type="piece"]')
  it('ArrowRight on a Weather swatch changes the weather only: no nudge, one undo step', () => {
    const t = setup()
    t.add('Day details')
    const before = t.pieces()[0].box
    const sunny = within(t.inspector().getByRole('radiogroup', { name: 'Weather' })).getByRole('radio', { name: 'Sunny' })
    sunny.focus()
    fireEvent.keyDown(sunny, { key: 'ArrowRight' })
    expect(t.pieces()[0].fields.weather).not.toBe('sunny')
    expect(t.pieces()[0].box).toEqual(before)
    expect(t.undoSteps()).toBe(2) // the add and the weather change, no nudge
  })

  it('Backspace and Delete on a focused swatch do not delete the piece', () => {
    const t = setup()
    t.add('Day details')
    const sunny = within(t.inspector().getByRole('radiogroup', { name: 'Weather' })).getByRole('radio', { name: 'Sunny' })
    sunny.focus()
    fireEvent.keyDown(sunny, { key: 'Backspace' })
    fireEvent.keyDown(sunny, { key: 'Delete' })
    expect(t.pieces()).toHaveLength(1)
  })

  it('still nudges and deletes from the page', () => {
    const t = setup()
    t.add('Day details')
    const before = t.pieces()[0].box
    const el = dayEl(t) as HTMLElement
    el.focus()
    fireEvent.keyDown(el, { key: 'ArrowRight' })
    expect(t.pieces()[0].box.x).toBeCloseTo(before.x + 1)
    fireEvent.keyDown(document.body, { key: 'Backspace' })
    expect(t.pieces()).toHaveLength(0)
  })

  it('an event already handled (defaultPrevented) is ignored by the editor', () => {
    const t = setup()
    t.add('Day details')
    const before = t.pieces()[0].box
    const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    ev.preventDefault()
    act(() => { document.body.dispatchEvent(ev) })
    expect(t.pieces()[0].box).toEqual(before)
  })

  it('a piece is named by its kind', () => {
    const t = setup()
    t.add('Boarding pass')
    expect(t.getByRole('button', { name: 'Boarding pass element' })).toBeTruthy()
  })
})
