// @vitest-environment happy-dom
// The Book style panel: the four styles with previews, and the cover picker (design, cloth colour, illustration,
// cover photo). Each change is one undo step; closing returns focus to the button that opened it.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { CLOTH_COLOURS } from '../../src/core/style'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import type { NewVersion } from '../../src/platform/versions'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const pg = (id: string, kind: PageKind, extra: Partial<Page> = {}, elements: Element[] = []): Page => ({ id, kind, background: 'lined', elements, ...extra })

const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: vi.fn() }

const hero: Element = { id: 'h', type: 'photo', role: 'cover-hero', photoId: 'a.jpg', box: { x: 40, y: 60, w: 100, h: 80 }, rotation: -3, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid' } as Element
const title: Element = { id: 't', type: 'text', role: 'title', text: 'Trip', box: { x: 20, y: 20, w: 160, h: 20 }, rotation: 0, font: 'caveat', sizePt: 40, color: '#fdf6e3', align: 'center' } as Element

function setup({ withHero = true, withPhotos = withHero, spread = 0, withBack = true, items, extra }: { withHero?: boolean; withPhotos?: boolean; spread?: number; withBack?: boolean; items?: MediaItem[]; extra?: Partial<Book> } = {}) {
  const book: Book = {
    ...newBook('T', 'A'),
    ...(items ? { picks: items.map((i) => i.id) } : {}),
    photos: withPhotos ? [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' }, { id: 'b.jpg', relPath: 'b.jpg', size: 1, takenAt: '2024-11-03T08:00:00' }] : [],
    pages: [
      pg('cover', 'cover', { background: 'kraft' }, withHero ? [title, hero] : [title]),
      pg('crew', 'crew'), pg('ded', 'dedication'), pg('c1', 'content'), pg('c2', 'content'), pg('n1', 'notes'), pg('x', 'content'),
      ...(withBack ? [pg('back', 'back', { background: 'kraft' })] : []),
    ],
    ...extra,
  }
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const keep = vi.fn(async (_v: NewVersion) => ({ stored: true }))
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={keep} newestVersionAt={async () => null}>
      <Probe />
      <Editor assets={assets} scale={2} stickers={[]} initialSpread={spread} items={items} />
    </BookProvider>,
  )
  const page = (id: string) => api.book.pages.find((p) => p.id === id)!
  const open = () => {
    const btn = r.getByRole('button', { name: 'Book style' })
    btn.focus()
    fireEvent.click(btn)
    return r.getByRole('dialog', { name: 'Book style' })
  }
  return { ...r, api: () => api, page, open, keep }
}

describe('book-style', () => {
  it('clicking Scrapbook applies it, and undo restores the book in one step', () => {
    const t = setup()
    const before = t.api().book
    const panel = t.open()
    const diary = within(panel).getByRole('button', { name: /Diary/ })
    expect(diary.getAttribute('aria-pressed')).toBe('true')
    // Each style shows its cover and a content page as previews.
    expect(within(diary).getAllByTestId('style-preview')).toHaveLength(2)
    const scrap = within(panel).getByRole('button', { name: /Scrapbook/ })
    expect(scrap.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(scrap)
    expect(t.api().book.theme).toBe('scrapbook')
    expect(t.api().book.cover?.design).toBe('illustrated')
    expect(t.page('c1').background).toBe('dotted')
    expect(within(panel).getByRole('button', { name: /Scrapbook/ }).getAttribute('aria-pressed')).toBe('true')
    expect(within(panel).getByRole('button', { name: /Diary/ }).getAttribute('aria-pressed')).toBe('false')
    act(() => t.api().undo())
    expect(t.api().book).toBe(before)
    expect(t.api().canUndo).toBe(false)
  })

  it('the photo cover is disabled with a reason when the book has no hero', () => {
    const t = setup({ withHero: false })
    const panel = t.open()
    const design = within(panel).getByRole('radiogroup', { name: 'Design' })
    expect(within(design).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Kraft', 'Cloth', 'Photo', 'Illustrated'])
    const photo = within(design).getByRole('radio', { name: 'Photo' })
    expect(photo.getAttribute('aria-disabled')).toBe('true')
    expect(photo.getAttribute('title')).toBe('Add a photo to the book first')
    fireEvent.click(photo)
    expect(t.api().book.cover?.design ?? 'kraft').toBe('kraft')
    expect(t.api().canUndo).toBe(false)
  })

  it('with photos but no cover photo, the photo cover asks for a cover photo first', () => {
    const t = setup({ withHero: false, withPhotos: true })
    const panel = t.open()
    const photo = within(within(panel).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Photo' })
    expect(photo.getAttribute('aria-disabled')).toBe('true')
    expect(photo.getAttribute('title')).toBe('Choose a cover photo first')
    const cover = within(panel).getByRole('button', { name: 'Cover photo' }) as HTMLButtonElement
    expect(cover.disabled).toBe(false)
  })

  it('the photo cover is offered when the book has a hero', () => {
    const t = setup()
    const panel = t.open()
    const photo = within(within(panel).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Photo' })
    expect(photo.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(photo)
    expect(t.api().book.cover?.design).toBe('photo')
    expect(t.page('cover')).toMatchObject({ background: 'photo', bgPhotoId: 'a.jpg' })
  })

  it('choosing Cloth then Forest sets cover and back paper', () => {
    const t = setup()
    const panel = t.open()
    expect(within(panel).queryByRole('radiogroup', { name: 'Cloth colour' })).toBeNull()
    fireEvent.click(within(within(panel).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Cloth' }))
    const cloth = within(panel).getByRole('radiogroup', { name: 'Cloth colour' })
    expect(within(cloth).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Navy', 'Forest', 'Burgundy', 'Mustard', 'Charcoal', 'Taupe'])
    fireEvent.click(within(cloth).getByRole('radio', { name: 'Forest' }))
    expect(t.page('cover')).toMatchObject({ background: 'cloth', paperColor: CLOTH_COLOURS.forest })
    expect(t.page('back')).toMatchObject({ background: 'cloth', paperColor: CLOTH_COLOURS.forest })
    expect(within(within(panel).getByRole('radiogroup', { name: 'Cloth colour' })).getByRole('radio', { name: 'Forest' }).getAttribute('aria-checked')).toBe('true')
    // Two changes, two undo steps.
    let n = 0
    while (t.api().canUndo) { act(() => t.api().undo()); n++ }
    expect(n).toBe(2)
  })

  it('Illustrated shows the six illustrations with labels, and picking one sets it', () => {
    const t = setup()
    const panel = t.open()
    fireEvent.click(within(within(panel).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Illustrated' }))
    const art = within(panel).getByRole('radiogroup', { name: 'Illustration' })
    expect(within(art).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Mountains', 'Beach', 'City', 'Forest', 'Desert', 'Snow'])
    expect(art.querySelectorAll('img')).toHaveLength(6)
    fireEvent.click(within(art).getByRole('radio', { name: 'Beach' }))
    expect(t.page('cover').illustration).toBe('beach')
  })

  it('Cover photo opens the picker and changes the hero photo', () => {
    const t = setup()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Cover photo' }))
    const picker = t.getByRole('dialog', { name: 'Choose a photo' })
    fireEvent.click(within(picker).getByRole('button', { name: 'b.jpg' }))
    expect(t.queryByRole('dialog', { name: 'Choose a photo' })).toBeNull()
    expect(t.page('cover').elements.find((e) => e.id === 'h')).toMatchObject({ photoId: 'b.jpg' })
    expect(t.getByRole('dialog', { name: 'Book style' })).toBeTruthy()
  })

  it('closing returns focus to the Book style button', () => {
    const t = setup()
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Done' }))
    expect(t.queryByRole('dialog', { name: 'Book style' })).toBeNull()
    expect(document.activeElement).toBe(t.getByRole('button', { name: 'Book style' }))
  })

  it('Open Book style in the Inspector opens the panel and returns focus to that button', () => {
    const t = setup()
    const open = t.getByRole('button', { name: 'Open Book style' })
    open.focus()
    fireEvent.click(open)
    const panel = t.getByRole('dialog', { name: 'Book style' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Done' }))
    expect(document.activeElement).toBe(t.getByRole('button', { name: 'Open Book style' }))
  })

  it('Fill the back cover fills an empty back in one undo step, then reads Refill', () => {
    const t = setup()
    const before = t.api().book
    const panel = t.open()
    expect(within(panel).getByRole('heading', { name: 'Back cover' })).toBeTruthy()
    const fill = within(panel).getByRole('button', { name: 'Fill the back cover' })
    expect(fill.getAttribute('aria-describedby')).toBeTruthy()
    expect(panel.querySelector(`#${fill.getAttribute('aria-describedby')}`)?.textContent)
      .toBe('Replaces the blurb, photos and marks it made; anything you added stays')
    fireEvent.click(fill)
    expect(t.page('back').elements.some((e) => e.type === 'text' && e.role === 'back-blurb')).toBe(true)
    expect(within(panel).getByRole('button', { name: 'Refill the back cover' })).toBeTruthy()
    expect(within(panel).queryByRole('button', { name: 'Fill the back cover' })).toBeNull()
    act(() => t.api().undo())
    expect(t.api().book).toBe(before)
    expect(t.api().canUndo).toBe(false)
  })

  it("Fill the back cover uses the editor's photos for the strip", () => {
    const item = (id: string, day: number): MediaItem => ({
      id, relPath: id, size: 1, kind: 'jpg', takenAt: `2024-11-0${day}T08:00:00`, camera: 'cam', orientation: 1, width: 4000, height: 3000,
    })
    const t = setup({ items: [item('a.jpg', 2), item('b.jpg', 3)] })
    const panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: 'Fill the back cover' }))
    const photos = t.page('back').elements.filter((e) => e.type === 'photo' && e.role === 'back-photo')
    // a.jpg is the cover hero, so only b.jpg goes on the back.
    expect(photos.map((e) => e.type === 'photo' && e.photoId)).toEqual(['b.jpg'])
  })

  it('a book with no back page has no Back cover section', () => {
    const t = setup({ withBack: false })
    const panel = t.open()
    expect(within(panel).queryByRole('heading', { name: 'Back cover' })).toBeNull()
  })

  it('Put place names in day headings is one undo step, then says what it changed', () => {
    const el = (id: string, text: string): Element => ({ id, type: 'text', role: 'day-heading', text, font: 'caveat', sizePt: 20, color: '#000', align: 'left', box: { x: 0, y: 0, w: 50, h: 10 }, rotation: 0 }) as Element
    const photo = { id: 'ph', type: 'photo', photoId: 'a.jpg', box: { x: 0, y: 20, w: 50, h: 50 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 } } as Element
    const t = setup({ extra: {
      photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: null, place: 'Lukla' }],
      pages: [pg('cover', 'cover', { background: 'kraft' }), pg('c1', 'content', { day: 2 }, [el('h', 'Day 2 · 14 Mar 2025'), photo]), pg('back', 'back')],
    } })
    const panel = t.open()
    const btn = within(panel).getByRole('button', { name: 'Put place names in day headings' }) as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    fireEvent.click(btn)
    expect((t.page('c1').elements[0] as { text: string }).text).toBe('Day 2 · Lukla')
    expect(within(panel).getByText('Changed 1 heading')).toBeTruthy()
    expect(btn.disabled).toBe(true)
    act(() => t.api().undo())
    expect((t.page('c1').elements[0] as { text: string }).text).toBe('Day 2 · 14 Mar 2025')
    expect(t.api().canUndo).toBe(false)
    // the heading can change again, so the old count is gone
    expect(within(panel).queryByText('Changed 1 heading')).toBeNull()
    expect(within(panel).getByText('Replaces dates in headings you have not edited')).toBeTruthy()
    expect(btn.disabled).toBe(false)
  })

  it('the heading button is disabled with a hint when no heading can change', () => {
    const panel = setup().open()
    expect((within(panel).getByRole('button', { name: 'Put place names in day headings' }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(panel).getByText('No day headings to change')).toBeTruthy()
  })

  it('keeps a version before a style change, at most one every 2 minutes', async () => {
    let now = Date.parse('2026-12-21T09:00:00Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const t = setup()
    const before = t.api().book
    const panel = t.open()
    const styles = (): NewVersion[] => t.keep.mock.calls.map((c) => c[0] as NewVersion).filter((v) => v.reason === 'before-style')
    fireEvent.click(within(panel).getByRole('button', { name: /Scrapbook/ }))
    await act(async () => {})
    expect(styles()).toHaveLength(1)
    expect(styles()[0].book).toBe(before)
    now += 60_000
    fireEvent.click(within(panel).getByRole('button', { name: /Diary/ }))
    fireEvent.click(within(panel).getByRole('radio', { name: 'Cloth' }))
    await act(async () => {})
    expect(styles()).toHaveLength(1)
    now += 2 * 60_000
    const cloth = t.api().book
    fireEvent.click(within(panel).getByRole('radio', { name: 'Kraft' }))
    await act(async () => {})
    expect(styles()).toHaveLength(2)
    expect(styles()[1].book).toBe(cloth)
  })

  it('closing and reopening the panel does not restart the 2 minutes', async () => {
    let now = Date.parse('2026-12-21T09:00:00Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const t = setup()
    const styles = () => t.keep.mock.calls.filter((c) => (c[0] as NewVersion).reason === 'before-style')
    let panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: /Scrapbook/ }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Done' }))
    now += 60_000
    panel = t.open()
    fireEvent.click(within(panel).getByRole('button', { name: /Diary/ }))
    await act(async () => {})
    expect(styles()).toHaveLength(1)
  })

  it('choosing the style or cover already in use keeps no version and does not start the 2 minutes', async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => Date.parse('2026-12-21T09:00:00Z'))
    const t = setup()
    const panel = t.open()
    const styles = () => t.keep.mock.calls.filter((c) => (c[0] as NewVersion).reason === 'before-style')
    expect(within(panel).getByRole('button', { name: /Diary/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(panel).getByRole('button', { name: /Diary/ }))
    fireEvent.click(within(within(panel).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Kraft' }))
    await act(async () => {})
    expect(styles()).toHaveLength(0)
    fireEvent.click(within(panel).getByRole('button', { name: /Scrapbook/ }))
    await act(async () => {})
    expect(styles()).toHaveLength(1)
  })
})
