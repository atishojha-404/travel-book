// @vitest-environment happy-dom
// The Inspector's photo look: the Frame and Filter swatch groups, and "Use on all photos" under each.
// Each choice is one undo step; crew faces get neither group.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Element, FilterId, Page, PageKind } from '../../src/core/model'
import { FILTER_IDS, newBook } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { filterCss } from '../../src/ui/render/FilterDefs'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

type Photo = Extract<Element, { type: 'photo' }>
const pg = (id: string, kind: PageKind, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements })
const photo = (id: string, extra: Partial<Photo> = {}): Photo =>
  ({ id, type: 'photo', box: { x: 30, y: 30, w: 90, h: 108 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: '', ...extra })
const face = photo('f1', { role: 'crew-face', frame: 'none', box: { x: 20, y: 20, w: 30, h: 30 } })

function setup(spread = 2) {
  const book: Book = {
    ...newBook('T', 'A'),
    photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' }, { id: 'b.jpg', relPath: 'b.jpg', size: 1, takenAt: '2024-11-03T08:00:00' }],
    // cover(hero) | crew(face), dedication | content(e1, e2), content(e3) | notes, back
    pages: [
      pg('cover', 'cover', [photo('hero', { role: 'cover-hero' })]), pg('crew', 'crew', [face]), pg('ded', 'dedication'),
      pg('c1', 'content', [photo('e1'), photo('e2', { photoId: 'b.jpg', frame: 'none', filter: 'cool' })]), pg('c2', 'content', [photo('e3')]),
      pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back'),
    ],
  }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async (id) => `data:image/png;base64,${id}`, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} initialSpread={spread} />
    </BookProvider>,
  )
  const elNode = (id: string) => r.container.querySelector(`[data-testid="el"][data-id="${id}"]`) as HTMLElement
  const select = (id: string) => { fireEvent.pointerDown(elNode(id), { clientX: 0, clientY: 0, button: 0, pointerId: 1 }); fireEvent.pointerUp(elNode(id), { clientX: 0, clientY: 0, pointerId: 1 }) }
  const find = (id: string) => api.book.pages.flatMap((p) => p.elements).find((e) => e.id === id) as Photo
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  const frames = () => r.getByRole('radiogroup', { name: 'Frame' })
  const filters = () => r.getByRole('radiogroup', { name: 'Filter' })
  return { ...r, api: () => api, select, find, undoSteps, frames, filters }
}

const FRAME_NAMES = ['Polaroid', 'White border', 'Rounded', 'Round', 'Film strip', 'None']
const FILTER_NAMES = ['Original', 'Black & white', 'Sepia', 'Faded', 'Warm', 'Cool', 'Vivid']

describe('photo look', () => {
  it('shows Frame (6) and Filter (7) radiogroups for a photo', () => {
    const t = setup()
    t.select('e1')
    expect(within(t.frames()).getAllByRole('radio').map((r) => r.textContent)).toEqual(FRAME_NAMES)
    expect(within(t.filters()).getAllByRole('radio').map((r) => r.textContent)).toEqual(FILTER_NAMES)
    expect(within(t.frames()).getByRole('radio', { name: 'Polaroid' }).getAttribute('aria-checked')).toBe('true')
    expect(within(t.filters()).getByRole('radio', { name: 'Original' }).getAttribute('aria-checked')).toBe('true')
    t.select('e2')
    expect(within(t.frames()).getByRole('radio', { name: 'None' }).getAttribute('aria-checked')).toBe('true')
    expect(within(t.filters()).getByRole('radio', { name: 'Cool' }).getAttribute('aria-checked')).toBe('true')
  })

  it('not for a crew face', () => {
    const t = setup(1)
    t.select('f1')
    expect(t.getByRole('heading', { name: 'Photo' })).toBeTruthy()
    expect(t.queryByRole('radiogroup', { name: 'Frame' })).toBeNull()
    expect(t.queryByRole('radiogroup', { name: 'Filter' })).toBeNull()
    expect(t.queryByRole('button', { name: /on all photos/ })).toBeNull()
  })

  it('choosing Sepia is one undo step', () => {
    const t = setup()
    const before = t.api().book
    t.select('e1')
    fireEvent.click(within(t.filters()).getByRole('radio', { name: 'Sepia' }))
    expect(t.find('e1').filter).toBe('sepia')
    expect(within(t.filters()).getByRole('radio', { name: 'Sepia' }).getAttribute('aria-checked')).toBe('true')
    expect(t.undoSteps()).toBe(1)
    expect(t.api().book).toBe(before)
  })

  it('choosing Original removes the filter; choosing Round sets the frame, each one undo step', () => {
    const t = setup()
    t.select('e2')
    fireEvent.click(within(t.filters()).getByRole('radio', { name: 'Original' }))
    expect('filter' in t.find('e2')).toBe(false)
    fireEvent.click(within(t.frames()).getByRole('radio', { name: 'Round' }))
    expect(t.find('e2').frame).toBe('round')
    expect(t.undoSteps()).toBe(2)
  })

  it('filter swatches show the photo with each filter', async () => {
    const t = setup()
    t.select('e2')
    const imgs = await vi.waitFor(() => {
      const found = Array.from(t.filters().querySelectorAll('img'))
      expect(found).toHaveLength(7)
      return found
    })
    const ids: (FilterId | undefined)[] = [undefined, ...FILTER_IDS]
    imgs.forEach((img, i) => {
      expect(img.getAttribute('src')).toBe('data:image/png;base64,b.jpg')
      expect((img as HTMLImageElement).style.filter).toBe(filterCss(ids[i]) ?? '')
    })
  })

  it('frame swatches are drawings, not the photo', () => {
    const t = setup()
    t.select('e1')
    expect(t.frames().querySelectorAll('img')).toHaveLength(0)
    for (const r of within(t.frames()).getAllByRole('radio')) expect(r.querySelector('[data-frame]')).toBeTruthy()
  })

  it('Use on all photos (frame) changes every non-face photo in one undo step', () => {
    const t = setup()
    const before = t.api().book
    t.select('e1')
    fireEvent.click(within(t.frames()).getByRole('radio', { name: 'Film strip' }))
    const button = t.getByRole('button', { name: 'Use this frame on all photos' })
    expect(button.textContent).toBe('Use this frame on all photos') // visible text is the name (WCAG 2.5.3)
    expect(button.hasAttribute('aria-label')).toBe(false)
    fireEvent.click(button)
    for (const id of ['hero', 'e1', 'e2', 'e3']) expect(t.find(id).frame).toBe('film')
    expect(t.find('f1')).toEqual(face)
    expect(t.undoSteps()).toBe(2) // the Film strip choice, then Use on all
    expect(t.api().book).toBe(before)
  })

  it('Use on all photos (filter) changes every non-face photo in one undo step', () => {
    const t = setup()
    t.select('e2') // Cool
    const button = t.getByRole('button', { name: 'Use this filter on all photos' })
    expect(button.textContent).toBe('Use this filter on all photos') // visible text is the name (WCAG 2.5.3)
    expect(button.hasAttribute('aria-label')).toBe(false)
    fireEvent.click(button)
    for (const id of ['hero', 'e1', 'e2', 'e3']) expect(t.find(id).filter).toBe('cool')
    expect(t.find('f1')).toEqual(face)
    expect(t.undoSteps()).toBe(1)
  })

  it('Use on all photos (filter) with Original clears every filter', () => {
    const t = setup()
    t.select('e1') // Original
    fireEvent.click(t.getByRole('button', { name: 'Use this filter on all photos' }))
    expect('filter' in t.find('e2')).toBe(false)
    expect(t.undoSteps()).toBe(1)
  })

  it('caption field only for Polaroid', () => {
    const t = setup()
    t.select('e1')
    expect(t.getByRole('textbox', { name: 'Caption' })).toBeTruthy()
    fireEvent.click(within(t.frames()).getByRole('radio', { name: 'Rounded' }))
    expect(t.queryByRole('textbox', { name: 'Caption' })).toBeNull()
    fireEvent.click(within(t.frames()).getByRole('radio', { name: 'Polaroid' }))
    expect(t.getByRole('textbox', { name: 'Caption' })).toBeTruthy()
  })

  it('the crop tool previews the photo with its filter', async () => {
    const t = setup()
    t.select('e2')
    fireEvent.click(t.getByRole('button', { name: 'Adjust crop' }))
    const crop = t.getByRole('button', { name: 'Adjust crop' }).closest('div')!.parentElement!
    await vi.waitFor(() => {
      const imgs = Array.from(crop.querySelectorAll('img')).filter((i) => !i.closest('[role="radiogroup"]'))
      expect(imgs.length).toBeGreaterThan(0)
      expect(imgs.every((i) => i.style.filter === filterCss('cool'))).toBe(true)
    })
  })

  it('arrow keys move and choose within each group', () => {
    const t = setup()
    t.select('e1')
    const polaroid = within(t.frames()).getByRole('radio', { name: 'Polaroid' })
    expect(polaroid.tabIndex).toBe(0)
    polaroid.focus()
    fireEvent.keyDown(polaroid, { key: 'ArrowRight' })
    expect(t.find('e1').frame).toBe('border')
    expect(document.activeElement).toBe(within(t.frames()).getByRole('radio', { name: 'White border' }))
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(t.find('e1').frame).toBe('none')
    const original = within(t.filters()).getByRole('radio', { name: 'Original' })
    original.focus()
    fireEvent.keyDown(original, { key: 'ArrowLeft' })
    expect(t.find('e1').filter).toBe('vivid')
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect('filter' in t.find('e1')).toBe(false)
    expect(document.activeElement).toBe(within(t.filters()).getByRole('radio', { name: 'Original' }))
  })
})

describe('keys in a photo swatch group', () => {
  it('ArrowRight and Backspace on a Frame swatch change the frame only: no nudge, no delete', () => {
    const t = setup()
    t.select('e1')
    const before = t.find('e1').box
    const polaroid = within(t.frames()).getByRole('radio', { name: 'Polaroid' })
    polaroid.focus()
    fireEvent.keyDown(polaroid, { key: 'ArrowRight' })
    expect(t.find('e1').frame).toBe('border')
    expect(t.find('e1').box).toEqual(before)
    fireEvent.keyDown(document.activeElement!, { key: 'Backspace' })
    expect(t.find('e1')).toBeTruthy()
    expect(t.undoSteps()).toBe(1)
  })
  it('Brighten for print: a checkbox with a hint, one undo step per change, not for a crew face', () => {
    const t = setup()
    t.select('e1')
    expect(t.getByText("Lifts shadows so the photo doesn't print murky")).toBeTruthy()
    const box = () => t.getByLabelText('Brighten for print') as HTMLInputElement
    expect(box().checked).toBe(false)
    const descId = box().getAttribute('aria-describedby')
    expect(descId).toBeTruthy()
    expect(document.getElementById(descId!)?.textContent).toBe("Lifts shadows so the photo doesn't print murky")
    fireEvent.click(box())
    expect(t.find('e1').brighten).toBe(true)
    expect(box().checked).toBe(true)
    fireEvent.click(box())
    expect(t.find('e1').brighten).toBeUndefined()
    expect(t.undoSteps()).toBe(2)
    expect(t.queryByRole('button', { name: /on all photos.*bright|bright.*all photos/i })).toBeNull()
  })

  it('Brighten for print is absent for a crew face', () => {
    const t = setup(1)
    t.select('f1')
    expect(t.getByRole('heading', { name: 'Photo' })).toBeTruthy()
    expect(t.queryByLabelText('Brighten for print')).toBeNull()
  })
})
