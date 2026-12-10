// @vitest-environment happy-dom
// I6 in the editor: replace a photo, adjust its crop, add a photo, add and delete pages.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { UndoRedo } from '../../src/ui/UndoRedo'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })
const photo: Element = { id: 'e1', type: 'photo', box: { x: 30, y: 30, w: 90, h: 108 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: '' }

function setup() {
  const book: Book = {
    ...newBook('T', 'A'),
    photos: [
      { id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' },
      { id: 'b.jpg', relPath: 'b.jpg', size: 1, takenAt: '2024-11-03T08:00:00' },
      { id: 'u.jpg', relPath: 'u.jpg', size: 1, takenAt: null },
    ],
    // cover | crew, dedication | content(e1), content | notes, back
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content', [photo]), pg('c2', 'content'), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back')],
  }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <UndoRedo />
      <Editor assets={assets} scale={2} stickers={[]} initialSpread={2} />
    </BookProvider>,
  )
  const el = (id: string) => r.container.querySelector(`[data-testid="el"][data-id="${id}"]`) as HTMLElement
  const select = (id: string) => { fireEvent.pointerDown(el(id), { clientX: 0, clientY: 0, button: 0, pointerId: 1 }); fireEvent.pointerUp(el(id), { clientX: 0, clientY: 0, pointerId: 1 }) }
  const e1 = () => api.book.pages[3].elements[0] as Extract<Element, { type: 'photo' }>
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  return { ...r, api: () => api, el, select, e1, undoSteps }
}

describe('Replace photo', () => {
  it('opens a picker over all the book\'s photos, dated and undated, and swaps the photo in one undo step', () => {
    const t = setup()
    t.select('e1')
    fireEvent.click(t.getByRole('button', { name: 'Replace photo' }))
    const dialog = t.getByRole('dialog', { name: 'Choose a photo' })
    expect(within(dialog).getByText(/2 Nov 2024/)).toBeTruthy()
    expect(within(dialog).getByText(/No date/)).toBeTruthy()
    expect(within(dialog).getAllByRole('button', { name: /\.jpg$/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['a.jpg', 'b.jpg', 'u.jpg'])
    fireEvent.click(within(dialog).getByRole('button', { name: 'b.jpg' }))
    expect(t.queryByRole('dialog', { name: 'Choose a photo' })).toBeNull()
    expect(t.e1()).toMatchObject({ photoId: 'b.jpg', crop: { x: 0, y: 0, w: 1, h: 1 } })
    expect(t.undoSteps()).toBe(1)
    expect(t.e1().photoId).toBe('a.jpg')
  })

  it('Escape closes the picker without changing anything (and without deleting the selection)', () => {
    const t = setup()
    t.select('e1')
    fireEvent.click(t.getByRole('button', { name: 'Replace photo' }))
    fireEvent.keyDown(window, { key: 'Delete' })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(t.queryByRole('dialog', { name: 'Choose a photo' })).toBeNull()
    expect(t.e1().photoId).toBe('a.jpg')
    expect(t.api().canUndo).toBe(false)
  })

  it('is a modal: focus moves into it, Tab stays inside, and focus returns to the opener on close', () => {
    const t = setup()
    t.select('e1')
    const opener = t.getByRole('button', { name: 'Replace photo' })
    fireEvent.click(opener) // not focused first: the explicit opener must be what gets focus back
    const dialog = t.getByRole('dialog', { name: 'Choose a photo' })
    expect(document.activeElement).toBe(dialog)
    const buttons = within(dialog).getAllByRole('button')
    buttons[buttons.length - 1].focus()
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
    expect(document.activeElement).toBe(buttons[0])
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(buttons[buttons.length - 1])
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(t.queryByRole('dialog', { name: 'Choose a photo' })).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})

describe('Adjust crop', () => {
  async function openCrop() {
    const t = setup()
    t.select('e1')
    fireEvent.click(t.getByRole('button', { name: 'Adjust crop' }))
    const img = (await t.findByTestId('crop-image')) as HTMLImageElement
    Object.defineProperty(img, 'naturalWidth', { value: 400 })
    Object.defineProperty(img, 'naturalHeight', { value: 300 })
    fireEvent.load(img)
    return t
  }

  it('the zoom slider changes the crop as one undo step per gesture', async () => {
    const t = await openCrop()
    const zoom = t.getByRole('slider', { name: 'Crop zoom' })
    fireEvent.pointerDown(zoom)
    fireEvent.change(zoom, { target: { value: '1.5' } })
    fireEvent.change(zoom, { target: { value: '2' } })
    fireEvent.pointerUp(zoom)
    const c = t.e1().crop
    expect(c.w).toBeLessThan(0.6)
    expect(c.x + c.w / 2).toBeCloseTo(0.5, 6)
    expect(t.undoSteps()).toBe(1)
  })

  it('dragging inside the frame pans the photo, one undo step per drag', async () => {
    const t = await openCrop()
    const zoom = t.getByRole('slider', { name: 'Crop zoom' })
    fireEvent.change(zoom, { target: { value: '2' } })
    fireEvent.pointerUp(zoom)
    const before = t.e1().crop
    const frame = t.getByTestId('crop-frame')
    fireEvent.pointerDown(frame, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(frame, { clientX: 80, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(frame, { clientX: 60, clientY: 90, pointerId: 1 })
    fireEvent.pointerUp(frame, { clientX: 60, clientY: 90, pointerId: 1 })
    const after = t.e1().crop
    expect(after.x).toBeGreaterThan(before.x) // dragged left: more of the right side shows
    expect(after.y).toBeGreaterThan(before.y)
    expect(after.w).toBeCloseTo(before.w, 9)
    expect(t.undoSteps()).toBe(2) // the zoom and the drag
  })
})

describe('Pages and photos from the toolbar', () => {
  it('Add page puts a blank lined content page after the current spread and keeps a multiple of 4', () => {
    const t = setup() // spread 2 = pages 4–5 (c1, c2)
    fireEvent.click(t.getByRole('button', { name: 'Add page' }))
    const pages = t.api().book.pages
    expect(pages.length % 4).toBe(0)
    expect(pages[5]).toMatchObject({ kind: 'content', background: 'lined', elements: [] })
    expect(pages[5].id).not.toBe('n1')
    expect(pages.at(-1)!.id).toBe('back')
    expect(t.getByTestId('editor').getAttribute('data-pages')).toBe(String(pages.length))
    expect(t.undoSteps()).toBe(1)
  })

  it('Add photo puts the picked photo on the page as a polaroid inside the safe box', () => {
    const t = setup()
    fireEvent.pointerDown(t.container.querySelector('[data-page-id="c2"]')!, { button: 0 })
    fireEvent.click(t.getByRole('button', { name: 'Add photo' }))
    fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'u.jpg' }))
    const added = t.api().book.pages[4].elements
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ type: 'photo', photoId: 'u.jpg', frame: 'polaroid' })
    expect(t.undoSteps()).toBe(1)
  })

  it('focus returns to Add photo when its picker closes', () => {
    const t = setup()
    fireEvent.pointerDown(t.container.querySelector('[data-page-id="c2"]')!, { button: 0 })
    const opener = t.getByRole('button', { name: 'Add photo' })
    fireEvent.click(opener)
    expect(document.activeElement).toBe(t.getByRole('dialog', { name: 'Choose a photo' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.activeElement).toBe(opener)
  })

  it('Delete page asks first, deletes the current page and re-pads; fixed pages cannot be deleted', () => {
    const t = setup()
    fireEvent.pointerDown(t.container.querySelector('[data-page-id="c2"]')!, { button: 0 })
    fireEvent.click(t.getByRole('button', { name: 'Delete page' }))
    const ask = t.getByRole('alertdialog')
    expect(ask.textContent).toMatch(/page 5/i)
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(t.api().book.pages.some((p) => p.id === 'c2')).toBe(true)
    fireEvent.click(t.getByRole('button', { name: 'Delete page' }))
    fireEvent.click(within(t.getByRole('alertdialog')).getByRole('button', { name: 'Delete page' }))
    const pages = t.api().book.pages
    expect(pages.some((p) => p.id === 'c2')).toBe(false)
    expect(pages.length % 4).toBe(0)
    expect(t.undoSteps()).toBe(1)

    fireEvent.click(t.getByRole('button', { name: 'Previous spread' }))
    fireEvent.pointerDown(t.container.querySelector('[data-page-id="ded"]')!, { button: 0 })
    expect((t.getByRole('button', { name: 'Delete page' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
