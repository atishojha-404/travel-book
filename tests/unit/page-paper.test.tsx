// @vitest-environment happy-dom
// The Inspector's "Page N paper" section: paper type, tint or cloth colour, a photo background with its fade,
// "Use on all <kind> pages", and the pointer to Book style on the cover and back.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { Inspector } from '../../src/ui/Editor/Inspector'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

const pg = (id: string, kind: PageKind, extra: Partial<Page> = {}, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements, ...extra })

const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: vi.fn() }

function setup({ pages, photos = true, spread = 2, source = assets }: { pages?: Page[]; photos?: boolean; spread?: number; source?: AssetSource } = {}) {
  const book: Book = {
    ...newBook('T', 'A'),
    photos: photos ? [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' }, { id: 'b.jpg', relPath: 'b.jpg', size: 1, takenAt: '2024-11-03T08:00:00' }] : [],
    // cover | crew, dedication | content, content | notes, content | back  (spread 2 shows c1 | c2; c2 is active)
    pages: pages ?? [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content'), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back', { background: 'kraft' })],
  }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}}>
      <Probe />
      <Editor assets={source} scale={2} stickers={[]} initialSpread={spread} />
    </BookProvider>,
  )
  const page = (id: string) => api.book.pages.find((p) => p.id === id)!
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  const types = () => r.getByRole('radiogroup', { name: 'Paper type' })
  return { ...r, api: () => api, page, undoSteps, types }
}

describe('page-paper', () => {
  it('choosing Dotted then Blue sets the active page\'s paper', () => {
    const t = setup()
    expect(t.getByRole('heading', { name: 'Page 5 paper' })).toBeTruthy()
    fireEvent.click(within(t.types()).getByRole('radio', { name: 'Dotted' }))
    expect(t.page('c2')).toMatchObject({ background: 'dotted' })
    expect(t.page('c2').paperColor).toBeUndefined()
    fireEvent.click(within(t.getByRole('radiogroup', { name: 'Tint' })).getByRole('radio', { name: 'Blue' }))
    expect(t.page('c2')).toMatchObject({ background: 'dotted', paperColor: '#e6edf5' })
    expect(t.page('c1')).toMatchObject({ background: 'lined' })
    expect(within(t.getByRole('radiogroup', { name: 'Tint' })).getByRole('radio', { name: 'Blue' }).getAttribute('aria-checked')).toBe('true')
    expect(t.undoSteps()).toBe(2)
  })

  it('choosing the type\'s default tint leaves paperColor out, as style papers do', () => {
    const t = setup()
    fireEvent.click(within(t.getByRole('radiogroup', { name: 'Tint' })).getByRole('radio', { name: 'Green' }))
    expect(t.page('c2').paperColor).toBe('#e8f0e3')
    fireEvent.click(within(t.getByRole('radiogroup', { name: 'Tint' })).getByRole('radio', { name: 'Cream' }))
    expect('paperColor' in t.page('c2')).toBe(false)
  })

  it('switching type keeps a tint the new type offers, else uses the new type\'s default', () => {
    const t = setup({ pages: [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content', { paperColor: '#e6edf5' }), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back', { background: 'kraft' })] })
    fireEvent.click(within(t.types()).getByRole('radio', { name: 'Grid' }))
    expect(t.page('c2')).toMatchObject({ background: 'grid', paperColor: '#e6edf5' })
    fireEvent.click(within(t.types()).getByRole('radio', { name: 'Cloth' }))
    expect(t.page('c2').background).toBe('cloth')
    expect(t.page('c2').paperColor).toBeUndefined()
    const cloth = t.getByRole('radiogroup', { name: 'Cloth colour' })
    expect(within(cloth).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Navy', 'Forest', 'Burgundy', 'Mustard', 'Charcoal', 'Taupe'])
    fireEvent.click(within(cloth).getByRole('radio', { name: 'Taupe' }))
    expect(t.page('c2')).toMatchObject({ background: 'cloth', paperColor: '#7a6f59' })
    fireEvent.click(within(t.types()).getByRole('radio', { name: 'Kraft' }))
    expect(t.page('c2').paperColor).toBeUndefined()
    expect(t.queryByRole('radiogroup', { name: 'Tint' })).toBeNull()
    expect(t.queryByRole('radiogroup', { name: 'Cloth colour' })).toBeNull()
  })

  it('Use on all content pages changes every content page', () => {
    const t = setup()
    fireEvent.click(within(t.types()).getByRole('radio', { name: 'Grid' }))
    fireEvent.click(within(t.getByRole('radiogroup', { name: 'Tint' })).getByRole('radio', { name: 'Blush' }))
    const before = t.api().book
    fireEvent.click(t.getByRole('button', { name: 'Use on all content pages' }))
    for (const id of ['c1', 'c2', 'x']) expect(t.page(id)).toMatchObject({ background: 'grid', paperColor: '#f6e6e1' })
    expect(t.page('n1')).toMatchObject({ background: 'lined' })
    expect(t.page('crew')).toMatchObject({ background: 'lined' })
    act(() => t.api().undo())
    expect(t.api().book).toBe(before)
    // Every content page now matches: the button has nothing left to do.
    act(() => t.api().redo())
    expect((t.getByRole('button', { name: 'Use on all content pages' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('names the kind in plain words', () => {
    const t = setup({ spread: 3 }) // notes | content x; click the notes page to make it active
    fireEvent.pointerDown(t.container.querySelector('[data-page-id="n1"]')!, { button: 0, pointerId: 1 })
    expect(t.getByRole('heading', { name: 'Page 6 paper' })).toBeTruthy()
    expect(t.getByRole('button', { name: 'Use on all notes pages' })).toBeTruthy()
  })

  it('choosing Photo only opens the picker; cancelling leaves the book unchanged', () => {
    const t = setup()
    const before = t.api().book
    const photo = within(t.types()).getByRole('radio', { name: 'Photo' })
    fireEvent.click(photo)
    expect(t.api().book).toBe(before)
    const dialog = t.getByRole('dialog', { name: 'Choose a photo' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(t.queryByRole('dialog')).toBeNull()
    expect(t.api().book).toBe(before)
    expect(t.api().canUndo).toBe(false)
    expect(document.activeElement).toBe(within(t.types()).getByRole('radio', { name: 'Photo' }))
  })

  it('picking a photo makes it the paper in one undo step, keeping the tint as its fallback; focus returns', () => {
    const t = setup()
    fireEvent.click(within(t.types()).getByRole('radio', { name: 'Photo' }))
    fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'b.jpg' }))
    expect(t.queryByRole('dialog')).toBeNull()
    expect(t.page('c2')).toEqual({ id: 'c2', kind: 'content', background: 'photo', paperColor: '#f3ead8', bgPhotoId: 'b.jpg', bgFade: 0.35, elements: [] })
    expect(document.activeElement).toBe(within(t.types()).getByRole('radio', { name: 'Photo' }))
    // Choose photo reopens it, keeps the fade and tint, and returns focus to itself.
    const choose = t.getByRole('button', { name: 'Choose photo' })
    fireEvent.click(choose)
    fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'a.jpg' }))
    expect(t.page('c2')).toMatchObject({ bgPhotoId: 'a.jpg', bgFade: 0.35, paperColor: '#f3ead8' })
    expect(document.activeElement).toBe(t.getByRole('button', { name: 'Choose photo' }))
    expect(t.queryByRole('radiogroup', { name: 'Tint' })).toBeNull()
    expect(t.undoSteps()).toBe(2)
    expect(t.page('c2')).toMatchObject({ background: 'lined' })
  })

  it('a photo page keeps only a tint of the paper tints as its fallback', () => {
    const pages = (extra: Partial<Page>) => [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content', extra), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back', { background: 'kraft' })]
    for (const [extra, colour] of [
      [{ background: 'dotted', paperColor: '#e6edf5' }, '#e6edf5'], // blue stays
      [{ background: 'plain' }, undefined], // white is photo paper's own default
      [{ background: 'cloth', paperColor: '#2c3e5c' }, undefined], // a cloth colour is not a tint
      [{ background: 'kraft' }, undefined],
      [{ background: 'map' }, undefined],
    ] as [Partial<Page>, string | undefined][]) {
      const t = setup({ pages: pages(extra) })
      fireEvent.click(within(t.types()).getByRole('radio', { name: 'Photo' }))
      fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'a.jpg' }))
      expect(t.page('c2'), extra.background).toMatchObject({ background: 'photo', bgPhotoId: 'a.jpg', bgFade: 0.35 })
      expect(t.page('c2').paperColor, extra.background).toBe(colour)
      expect(t.undoSteps()).toBe(1)
      cleanup()
    }
  })

  it('a missing background photo shows "Photo missing — choose another"', () => {
    const t = setup({ pages: [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content', { background: 'photo', bgPhotoId: 'gone.jpg' }), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back', { background: 'kraft' })] })
    expect(t.getByText('Photo missing — choose another')).toBeTruthy()
    expect(t.getByRole('button', { name: 'Choose photo' })).toBeTruthy()
  })

  it('a background photo whose file is gone after a reload also shows "Photo missing — choose another"', async () => {
    // Still in book.photos (saved with the book) but its file did not load from the folder.
    const gone: AssetSource = { ...assets, photoUrl: async (id) => (id === 'a.jpg' ? null : 'data:image/png;base64,AAAA') }
    const t = setup({ source: gone, pages: [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content', { background: 'photo', bgPhotoId: 'a.jpg' }), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back', { background: 'kraft' })] })
    expect(await t.findByText('Photo missing — choose another')).toBeTruthy()
  })

  it('a background photo that loads shows no missing message', async () => {
    const t = setup({ pages: [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content', { background: 'photo', bgPhotoId: 'a.jpg' }), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back', { background: 'kraft' })] })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(t.queryByText('Photo missing — choose another')).toBeNull()
  })

  it('Photo is disabled until the book has photos', () => {
    const t = setup({ photos: false })
    const photo = within(t.types()).getByRole('radio', { name: 'Photo' })
    expect(photo.getAttribute('aria-disabled')).toBe('true')
    expect(photo.getAttribute('title')).toBe('Add a photo to the book first')
    fireEvent.click(photo)
    expect(t.page('c2').background).toBe('lined')
    expect(t.queryByRole('dialog')).toBeNull()
    // End skips the disabled option.
    const lined = within(t.types()).getByRole('radio', { name: 'Lined' })
    lined.focus()
    fireEvent.keyDown(lined, { key: 'End' })
    expect(t.page('c2').background).toBe('map')
  })

  it('the Fade slider shows a percentage and a drag is one undo step', () => {
    const t = setup({ pages: [pg('cover', 'cover', { background: 'kraft' }), pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content', { background: 'photo', bgPhotoId: 'a.jpg', bgFade: 0.35 }), pg('n1', 'notes'), pg('x', 'content'), pg('back', 'back', { background: 'kraft' })] })
    const fade = t.getByRole('slider', { name: 'Fade' }) as HTMLInputElement
    expect(fade.min).toBe('0'); expect(fade.max).toBe('0.8'); expect(fade.step).toBe('0.05')
    expect(t.getByText('35%')).toBeTruthy()
    fireEvent.pointerDown(fade)
    fireEvent.change(fade, { target: { value: '0.4' } })
    fireEvent.change(fade, { target: { value: '0.5' } })
    fireEvent.change(fade, { target: { value: '0.6' } })
    fireEvent.pointerUp(fade)
    expect(t.page('c2').bgFade).toBe(0.6)
    expect(t.getByText('60%')).toBeTruthy()
    fireEvent.pointerDown(fade)
    fireEvent.change(fade, { target: { value: '0.2' } })
    fireEvent.pointerUp(fade)
    expect(t.page('c2').bgFade).toBe(0.2)
    expect(t.undoSteps()).toBe(2)
    expect(t.page('c2').bgFade).toBe(0.35)
  })

  it('the swatches are a labelled radiogroup operable by arrow keys', () => {
    const t = setup()
    const radios = within(t.types()).getAllByRole('radio')
    expect(radios.map((r) => r.textContent)).toEqual(['Lined', 'Dotted', 'Grid', 'Plain', 'Kraft', 'Cloth', 'Watercolour', 'Old map', 'Photo'])
    expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1', '-1', '-1', '-1', '-1'])
    expect(radios[0].getAttribute('aria-checked')).toBe('true')
    radios[0].focus()
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' })
    const dotted = within(t.types()).getByRole('radio', { name: 'Dotted' })
    expect(document.activeElement).toBe(dotted)
    expect(dotted.getAttribute('aria-checked')).toBe('true')
    expect(dotted.getAttribute('tabindex')).toBe('0')
    expect(t.page('c2').background).toBe('dotted')
    fireEvent.keyDown(dotted, { key: 'ArrowLeft' })
    expect(t.page('c2').background).toBe('lined')
    // Arrowing onto Photo only moves focus: no photo page without a photo, and no modal popping up.
    const before = t.api().book
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' }) // wraps to the last
    const photo = within(t.types()).getByRole('radio', { name: 'Photo' })
    expect(document.activeElement).toBe(photo)
    expect(t.api().book).toBe(before)
    expect(t.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(photo, { key: 'ArrowLeft' })
    expect(t.page('c2').background).toBe('map')
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(within(t.types()).getByRole('radio', { name: 'Photo' }))
    expect(t.page('c2').background).toBe('map')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(t.page('c2').background).toBe('lined')
    // Enter or Space on Photo (a button's click) opens the picker.
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    fireEvent.click(document.activeElement!)
    expect(t.getByRole('dialog', { name: 'Choose a photo' })).toBeTruthy()
    fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'Cancel' }))
    expect(t.page('c2').background).toBe('lined')
    // The tint group too.
    const tint = t.getByRole('radiogroup', { name: 'Tint' })
    expect(within(tint).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Cream', 'White', 'Blue', 'Green', 'Blush', 'Grey'])
    const cream = within(tint).getByRole('radio', { name: 'Cream' })
    cream.focus()
    fireEvent.keyDown(cream, { key: 'ArrowRight' })
    expect(t.page('c2').paperColor).toBe('#fffdf8')
    expect(document.activeElement).toBe(within(t.getByRole('radiogroup', { name: 'Tint' })).getByRole('radio', { name: 'White' }))
  })

  it('the cover and back point to Book style; the button only with onOpenBookStyle (the Editor passes it)', () => {
    const t = setup({ spread: 0 })
    expect(t.getByRole('heading', { name: 'Page 1 paper' })).toBeTruthy()
    expect(t.getByText('Change the cover in Book style')).toBeTruthy()
    expect(t.queryByRole('radiogroup', { name: 'Paper type' })).toBeNull()
    expect(t.queryByRole('button', { name: /Use on all/ })).toBeNull()
    expect(t.getByRole('button', { name: 'Open Book style' })).toBeTruthy()
    cleanup()

    const onOpen = vi.fn()
    const book: Book = { ...newBook('T', 'A'), pages: [pg('cover', 'cover', { background: 'kraft' }), pg('back', 'back', { background: 'kraft' })] }
    const r = render(
      <BookProvider initial={book} folderKey="k" save={async () => {}}>
        <Inspector selection={null} onDelete={() => {}} page={book.pages[1]} pageNumber={2} onOpenBookStyle={onOpen} />
      </BookProvider>,
    )
    expect(r.getByText('Change the cover in Book style')).toBeTruthy()
    const btn = r.getByRole('button', { name: 'Open Book style' })
    fireEvent.click(btn)
    expect(onOpen).toHaveBeenCalledWith(btn)
    cleanup()

    const bare = render(
      <BookProvider initial={book} folderKey="k" save={async () => {}}>
        <Inspector selection={null} onDelete={() => {}} page={book.pages[1]} pageNumber={2} />
      </BookProvider>,
    )
    expect(bare.getByText('Change the cover in Book style')).toBeTruthy()
    expect(bare.queryByRole('button', { name: 'Open Book style' })).toBeNull()
  })
})
