// @vitest-environment happy-dom
// The Book style panel: the four styles with previews, and a section for each cover (design, colour, pattern or
// illustration, title place, photos, and what is on the back). Each change is one undo step; closing returns focus to
// the button that opened it.
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import type { Book, Element, Page, PageKind } from '../../src/core/model'
import { newBook } from '../../src/core/model'
import { CLOTH_COLOURS } from '../../src/core/style'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { fillBackCover } from '../../src/core/layout/backCover'
import { setBackDesign, setCoverDesign } from '../../src/core/look'
import { setPrintMargins, type Op } from '../../src/core/ops'
import { fromJson, toJson } from '../../src/core/serialize'
import { readPhotoColours } from '../../src/platform/photoColours'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import type { NewVersion } from '../../src/platform/versions'
import { BookProvider, useBook } from '../../src/ui/useBook'

// Finding controls by role among all the tiles' little pages is slow in happy-dom.
vi.setConfig({ testTimeout: 20_000 })

vi.mock('../../src/platform/photoColours', () => ({ readPhotoColours: vi.fn(async () => []) }))
const readColours = vi.mocked(readPhotoColours)
beforeEach(() => { readColours.mockReset(); readColours.mockResolvedValue([]) })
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
  return show(book, { spread, items })
}

function show(book: Book, { spread = 0, items, source = assets }: { spread?: number; items?: MediaItem[]; source?: AssetSource } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const keep = vi.fn(async (_v: NewVersion) => ({ stored: true }))
  const r = render(
    <BookProvider initial={book} folderKey="k" save={async () => {}} keep={keep} newestVersionAt={async () => null}>
      <Probe />
      <Editor assets={source} scale={2} stickers={[]} initialSpread={spread} items={items} />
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

const DESIGN_NAMES = ['Kraft', 'Cloth', 'Plain colour', 'Photo', 'Colour and photo', 'Framed photo', 'Round photo', 'Photo collage', 'Pattern', 'Illustrated']
/** A swatch's visible name; a design's tile also has the words on its little page. */
const nameOf = (radio: HTMLElement) => radio.querySelector('.tb-paper__name')!.textContent
const front = (panel: HTMLElement) => within(panel).getByRole('region', { name: 'Front cover' })
const back = (panel: HTMLElement) => within(panel).getByRole('region', { name: 'Back cover' })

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
    const design = within(front(panel)).getByRole('radiogroup', { name: 'Design' })
    expect(within(design).getAllByRole('radio').map(nameOf)).toEqual(DESIGN_NAMES)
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
    const photo = within(within(front(panel)).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Photo' })
    expect(photo.getAttribute('aria-disabled')).toBe('true')
    expect(photo.getAttribute('title')).toBe('Choose a cover photo first')
    const cover = within(panel).getByRole('button', { name: 'Cover photo' }) as HTMLButtonElement
    expect(cover.disabled).toBe(false)
  })

  it('the photo cover is offered when the book has a hero', () => {
    const t = setup()
    const panel = t.open()
    const photo = within(within(front(panel)).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Photo' })
    expect(photo.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(photo)
    expect(t.api().book.cover?.design).toBe('photo')
    expect(t.page('cover')).toMatchObject({ background: 'photo', bgPhotoId: 'a.jpg' })
  })

  it('choosing Cloth then Forest sets cover and back paper', () => {
    const t = setup()
    const panel = t.open()
    expect(within(panel).queryByRole('radiogroup', { name: 'Cloth colour' })).toBeNull()
    fireEvent.click(within(within(front(panel)).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Cloth' }))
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
    fireEvent.click(within(within(front(panel)).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Illustrated' }))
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
    fireEvent.click(within(front(panel)).getByRole('radio', { name: 'Cloth' }))
    await act(async () => {})
    expect(styles()).toHaveLength(1)
    now += 2 * 60_000
    const cloth = t.api().book
    fireEvent.click(within(front(panel)).getByRole('radio', { name: 'Kraft' }))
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
    fireEvent.click(within(within(front(panel)).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Kraft' }))
    await act(async () => {})
    expect(styles()).toHaveLength(0)
    fireEvent.click(within(panel).getByRole('button', { name: /Scrapbook/ }))
    await act(async () => {})
    expect(styles()).toHaveLength(1)
  })
})

const trip: MediaItem[] = Array.from({ length: 12 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T0${1 + (i % 4)}:00:00`,
  camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
const built = (n = 12, patch: Partial<Book> = {}): Book => {
  const photos = trip.slice(0, n)
  return autoLayout({ ...newBook('Goa 2024', 'Anita'), photos: photos.map(({ id, relPath, takenAt }) => ({ id, relPath, size: 1, takenAt })), picks: photos.map((i) => i.id), ...patch }, photos)
}
const kindOf = (b: Book, kind: PageKind) => b.pages.find((p) => p.kind === kind)!

/** The panel open on a built book changed by `ops`, with what the tests below ask of it. */
function covers(ops: Op[] = [], { n = 12, book = built(n), source }: { n?: number; book?: Book; source?: AssetSource } = {}) {
  const t = show(ops.reduce((b, op) => op(b), book), { items: trip.slice(0, n), source })
  const panel = t.open()
  const side = (s: 'front' | 'back') => (s === 'front' ? front(panel) : back(panel))
  const group = (s: 'front' | 'back', name: string) => within(side(s)).queryByRole('radiogroup', { name })
  const radio = (s: 'front' | 'back', g: string, name: string) => within(group(s, g)!).getByRole('radio', { name })
  const checked = (s: 'front' | 'back', g: string) => within(group(s, g)!).getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true').map(nameOf)
  const choose = (s: 'front' | 'back', g: string, name: string) => fireEvent.click(radio(s, g, name))
  const steps = () => { let k = 0; while (t.api().canUndo) { act(() => t.api().undo()); k++ } return k }
  const tick = (name: string) => within(back(panel)).getByRole('checkbox', { name }) as HTMLInputElement
  const colour = (s: 'front' | 'back') => within(side(s)).getByLabelText('Any colour') as HTMLInputElement
  const buttons = (s: 'front' | 'back') => within(side(s)).getAllByRole('button').map((b) => b.textContent)
  /** The controls of a side in their order. */
  const controls = (s: 'front' | 'back') => Array.from(side(s).querySelectorAll('[role="radiogroup"], input[type="color"], fieldset, button:not([role="radio"])'))
    .map((e) => (e.matches('input') ? 'Any colour' : e.matches('button') ? e.textContent : e.matches('fieldset') ? e.querySelector('legend')!.textContent
      : document.getElementById(e.getAttribute('aria-labelledby')!)!.textContent))
  return { ...t, panel, side, group, radio, checked, choose, steps, tick, colour, buttons, controls }
}
const PARTS = ['Blurb', 'Photos', 'Trip facts', 'Barcode and year', 'Until the next trip', 'Made with Travel Book']
const items = trip

describe('the covers in Book style', () => {
  it('has a section for each cover, with the designs in the order of the spec', () => {
    const t = covers()
    expect(within(t.panel).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Style', 'Front cover', 'Back cover', 'Day headings', 'Page numbers', 'Looks'])
    expect(within(t.group('front', 'Design')!).getAllByRole('radio').map(nameOf)).toEqual(DESIGN_NAMES)
    expect(within(t.group('back', 'Design')!).getAllByRole('radio').map(nameOf)).toEqual(['Same as front', ...DESIGN_NAMES])
    expect(t.checked('front', 'Design')).toEqual(['Kraft'])
    expect(t.checked('back', 'Design')).toEqual(['Same as front'])
  })

  it('each tile shows the design itself: its page, in the colour and with the photo of the book', () => {
    const t = covers([setCoverDesign('plain', { color: '#1f6b6b' })])
    const pages = (s: 'front' | 'back') => within(t.side(s)).getAllByTestId('design-preview')
    expect(pages('front')).toHaveLength(10)
    expect(pages('back')).toHaveLength(11)
    const framed = within(t.radio('front', 'Design', 'Framed photo')).getByTestId('design-preview')
    expect(framed.getAttribute('data-kind')).toBe('cover')
    expect(framed.style.backgroundColor || framed.style.background).toMatch(/#1f6b6b|rgb\(31, 107, 107\)/)
    expect(framed.querySelectorAll('[data-type="photo"]')).toHaveLength(1)
    expect(within(t.radio('front', 'Design', 'Photo collage')).getByTestId('design-preview').querySelectorAll('[data-type="photo"]')).toHaveLength(3)
    expect(within(t.radio('back', 'Design', 'Round photo')).getByTestId('design-preview').getAttribute('data-kind')).toBe('back')
  })

  const FILL = 'Refill the back cover'
  it.each([
    ['Kraft', ['Design', 'Title place', 'Cover photo'], ['Design', "What's on it", FILL]],
    ['Cloth', ['Design', 'Cloth colour', 'Ready-made', 'Any colour', 'Title place', 'Cover photo'], ['Design', 'Cloth colour', 'Ready-made', 'Any colour', "What's on it", FILL]],
    ['Plain colour', ['Design', 'Ready-made', 'Any colour', 'Title place'], ['Design', 'Ready-made', 'Any colour', "What's on it", FILL]],
    ['Photo', ['Design', 'Title place', 'Cover photo'], ['Design', 'Back cover photo', "What's on it", FILL]],
    ['Colour and photo', ['Design', 'Ready-made', 'Any colour', 'Title place', 'Cover photo'], ['Design', 'Ready-made', 'Any colour', 'Back cover photo', "What's on it", FILL]],
    ['Photo collage', ['Design', 'Ready-made', 'Any colour', 'Title place', 'Number of photos', 'Cover photo', 'Photo 2', 'Photo 3'],
      ['Design', 'Ready-made', 'Any colour', 'Number of photos', 'Back cover photo', 'Photo 2', 'Photo 3', "What's on it", FILL]],
    ['Pattern', ['Design', 'Ready-made', 'Any colour', 'Pattern', 'Title place'], ['Design', 'Ready-made', 'Any colour', 'Pattern', "What's on it", FILL]],
    ['Illustrated', ['Design', 'Illustration', 'Cover photo'], ['Design', 'Illustration', "What's on it", FILL]],
  ])('%s shows only the controls it uses, in order, on both covers', (name, onFront, onBack) => {
    const t = covers()
    if (name !== 'Kraft') t.choose('front', 'Design', name)
    expect(t.controls('front')).toEqual(onFront)
    // A back that follows the front has nothing of its own to set but its parts.
    expect(t.controls('back')).toEqual(['Design', "What's on it", FILL])
    t.choose('back', 'Design', name)
    expect(t.checked('back', 'Design')).toEqual([name])
    expect(t.controls('back')).toEqual(onBack)
    expect(t.steps()).toBe(name === 'Kraft' ? 1 : 2)
  })

  it('the back keeps its own design when the front changes, and follows again with Same as front', () => {
    const t = covers()
    t.choose('back', 'Design', 'Round photo')
    expect(t.api().book.backCover).toMatchObject({ design: 'window' })
    t.choose('front', 'Design', 'Cloth')
    expect(t.checked('back', 'Design')).toEqual(['Round photo'])
    t.choose('back', 'Design', 'Same as front')
    expect(t.api().book.backCover?.design).toBeUndefined()
    expect(kindOf(t.api().book, 'back').background).toBe('cloth')
  })

  it('a back that holds only a note of its page counts as Same as front, also when reopened', () => {
    const noted = setPrintMargins({ bleed: 3, safe: 8, gutterSafe: 18 })(built())
    expect(noted.backCover).toBeDefined()
    const t = covers([], { book: fromJson(toJson(noted)) })
    expect(t.checked('back', 'Design')).toEqual(['Same as front'])
    expect(t.controls('back')).toEqual(['Design', "What's on it", FILL])
  })

  it('a reopened book shows its choices', () => {
    const b = [setCoverDesign('pattern', { color: '#b9c8ab', pattern: 'dots' }), setBackDesign('cloth', items, { clothColor: CLOTH_COLOURS.taupe })].reduce((x, op) => op(x), built())
    const t = covers([], { book: fromJson(toJson(b)) })
    expect(t.checked('front', 'Design')).toEqual(['Pattern'])
    expect(t.checked('front', 'Ready-made')).toEqual(['Sage'])
    expect(t.checked('front', 'Pattern')).toEqual(['Dots'])
    expect(t.checked('front', 'Title place')).toEqual(['Middle'])
    expect(t.checked('back', 'Design')).toEqual(['Cloth'])
    expect(t.checked('back', 'Cloth colour')).toEqual(['Taupe'])
  })

  it('colour, pattern, illustration and title place each change the cover in one step', () => {
    const t = covers([setCoverDesign('pattern'), setBackDesign('pattern', items)])
    expect(within(t.group('front', 'Ready-made')!).getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'White', 'Cream', 'Sand', 'Blush', 'Butter', 'Sage', 'Sky', 'Lilac', 'Terracotta', 'Mustard', 'Teal', 'Olive', 'Navy', 'Burgundy', 'Forest', 'Charcoal'])
    expect(within(t.group('front', 'Pattern')!).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Contours', 'Stripes', 'Dots'])
    t.choose('front', 'Ready-made', 'Sage')
    t.choose('front', 'Pattern', 'Stripes')
    t.choose('front', 'Title place', 'Bottom')
    t.choose('back', 'Ready-made', 'Teal')
    t.choose('back', 'Pattern', 'Dots')
    expect(kindOf(t.api().book, 'cover')).toMatchObject({ paperColor: '#b9c8ab', pattern: 'stripes' })
    expect(t.api().book.cover?.titleAt).toBe('bottom')
    expect(kindOf(t.api().book, 'back')).toMatchObject({ paperColor: '#1f6b6b', pattern: 'dots' })
    t.choose('back', 'Design', 'Illustrated')
    t.choose('back', 'Illustration', 'Snow')
    expect(kindOf(t.api().book, 'back').illustration).toBe('snow')
    expect(t.steps()).toBe(7)
  })

  it('choosing what is already chosen adds no step, in every group', () => {
    for (const design of ['cloth', 'collage', 'pattern', 'illustrated'] as const) {
      const t = covers([setCoverDesign(design, { items }), setBackDesign(design, items), fillBackCover(items)])
      const before = t.api().book
      const all = within(t.panel).getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true')
      expect(all.length).toBeGreaterThan(3)
      for (const r of all) fireEvent.click(r)
      expect(t.api().book, design).toBe(before)
      expect(t.api().canUndo).toBe(false)
      cleanup()
    }
  })

  it('choosing the design a cover has fills the place of a deleted photo, and lays a back out for new margins', () => {
    const t = covers([setCoverDesign('framed'), setBackDesign('window', items)])
    const page = kindOf(t.api().book, 'cover')
    act(() => t.api().apply((b) => ({ ...b, pages: b.pages.map((p) => (p.id === page.id ? { ...p, elements: p.elements.filter((e) => e.type !== 'photo') } : p)) })))
    t.choose('front', 'Design', 'Framed photo')
    expect(kindOf(t.api().book, 'cover').elements.filter((e) => e.type === 'photo')).toHaveLength(1)
    act(() => t.api().apply(setPrintMargins({ bleed: 3, safe: 12, gutterSafe: 22 })))
    const was = kindOf(t.api().book, 'back')
    t.choose('back', 'Design', 'Round photo')
    expect(kindOf(t.api().book, 'back')).not.toBe(was)
  })

  it('greyed designs say why, in words anyone can see and hear', () => {
    const one = covers([], { n: 1 })
    const why = (t: typeof one, s: 'front' | 'back') => t.group(s, 'Design')!.getAttribute('aria-describedby')
    for (const s of ['front', 'back'] as const) {
      expect(one.radio(s, 'Design', 'Photo collage').getAttribute('aria-disabled')).toBe('true')
      expect(one.radio(s, 'Design', 'Photo').getAttribute('aria-disabled')).toBeNull()
      expect(document.getElementById(why(one, s)!)!.textContent).toBe('Photo collage: Add another photo to the book first')
    }
    cleanup()
    const none = covers([], { n: 0 })
    expect(none.radio('front', 'Design', 'Round photo').getAttribute('title')).toBe('Add a photo to the book first')
    expect(document.getElementById(why(none, 'front')!)!.textContent).toBe('Designs with a photo: Add a photo to the book first')
    cleanup()
    expect(why(covers(), 'front')).toBeNull()
  })

  it('a cover without a photo offers the button that the greyed designs ask for, and focus stays in the panel', () => {
    const book = built()
    const bare = { ...book, cover: { design: 'plain' as const }, pages: book.pages.map((p) => (p.kind === 'cover' ? { ...p, background: 'plain' as const, elements: p.elements.filter((e) => e.type !== 'photo') } : p)) }
    const t = covers([], { book: bare })
    expect(t.radio('front', 'Design', 'Framed photo').getAttribute('title')).toBe('Choose a cover photo first')
    fireEvent.click(within(t.side('front')).getByRole('button', { name: 'Cover photo' }))
    fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'p3.jpg' }))
    expect(t.radio('front', 'Design', 'Framed photo').getAttribute('aria-disabled')).toBeNull()
    expect(t.panel.contains(document.activeElement)).toBe(true)
    t.choose('front', 'Design', 'Framed photo')
    expect(kindOf(t.api().book, 'cover').elements.find((e) => e.type === 'photo')).toMatchObject({ photoId: 'p3' })
  })

  it('arrow keys move and choose in every group of swatches, and each swatch has a name', () => {
    readColours.mockResolvedValue(['#1f3f8f', '#c03028'])
    const t = covers([setCoverDesign('collage', { items }), setBackDesign('pattern', items)])
    const groups = within(t.panel).getAllByRole('radiogroup')
    expect(groups.length).toBeGreaterThanOrEqual(7)
    for (const g of groups) {
      expect(g.getAttribute('aria-labelledby')).toBeTruthy()
      const radios = within(g).getAllByRole('radio')
      for (const r of radios) expect(nameOf(r)).not.toBe('')
      expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1)
    }
    const teal = t.radio('front', 'Ready-made', 'Navy')
    teal.focus()
    fireEvent.keyDown(teal, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(t.radio('front', 'Ready-made', 'Burgundy'))
    expect(t.checked('front', 'Ready-made')).toEqual(['Burgundy'])
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(t.api().book.cover?.color).toBe('#ffffff')
    const place = t.radio('front', 'Title place', 'Bottom')
    fireEvent.keyDown(place, { key: 'ArrowUp' })
    expect(t.api().book.cover?.titleAt).toBe('top')
    const count = t.radio('front', 'Number of photos', '3')
    fireEvent.keyDown(count, { key: 'ArrowRight' })
    expect(t.api().book.cover?.photoCount).toBe(4)
    const design = t.radio('back', 'Design', 'Pattern')
    fireEvent.keyDown(design, { key: 'ArrowRight' })
    expect(t.api().book.backCover?.design).toBe('illustrated')
  })

  describe('any colour', () => {
    it('shows each colour of a drag at once and is one step', () => {
      const t = covers([setCoverDesign('plain'), setBackDesign('split', items)])
      for (const s of ['front', 'back'] as const) {
        const kind = s === 'front' ? 'cover' : 'back'
        const start = t.api().book
        const box = t.colour(s)
        expect(box.value).toBe('#2c3e5c')
        for (const hex of ['#223344', '#eeeeee', '#884422']) {
          fireEvent.input(box, { target: { value: hex } })
          expect(kindOf(t.api().book, kind).paperColor).toBe(hex)
        }
        fireEvent.change(box, { target: { value: '#884422' } }) // the colour box closes
        fireEvent.blur(box)
        expect(t.checked(s, 'Ready-made')).toEqual([])
        expect(within(t.side(s)).getByText('In use: #884422')).toBeTruthy()
        act(() => t.api().undo())
        expect(t.api().book).toBe(start)
      }
      expect(t.api().canUndo).toBe(false)
    })

    it('two visits are two steps, and one that ends where it began is none', () => {
      const t = covers([setCoverDesign('plain')])
      const start = t.api().book
      const box = t.colour('front')
      fireEvent.click(box)
      fireEvent.input(box, { target: { value: '#223344' } }); fireEvent.input(box, { target: { value: '#2c3e5c' } }); fireEvent.change(box)
      expect(t.api().book).toBe(start)
      expect(t.api().canUndo).toBe(false)
      fireEvent.click(box) // the press or key that opens it
      fireEvent.input(box, { target: { value: '#223344' } }); fireEvent.change(box)
      fireEvent.click(box)
      fireEvent.input(box, { target: { value: '#556677' } }); fireEvent.change(box)
      expect(t.steps()).toBe(2)
    })

    it('is one step in a browser that says "changed" at every colour while the box stays open', () => {
      const t = covers([setCoverDesign('plain')])
      const start = t.api().book
      const box = t.colour('front')
      const pick = (value: string) => { fireEvent.input(box, { target: { value } }); fireEvent.change(box) }
      fireEvent.click(box)
      for (const hex of ['#223344', '#eeeeee', '#884422']) pick(hex)
      fireEvent.click(box)
      for (const hex of ['#112233', '#445566']) pick(hex)
      act(() => t.api().undo())
      expect(kindOf(t.api().book, 'cover').paperColor).toBe('#884422')
      act(() => t.api().undo())
      expect(t.api().book).toBe(start)
      expect(t.api().canUndo).toBe(false)
      // Leaving it for another control ends a visit too, and so does another change in between.
      pick('#223344'); fireEvent.blur(box); pick('#445566')
      t.choose('front', 'Ready-made', 'Sage')
      pick('#667788')
      expect(t.steps()).toBe(4)
    })

    it("the browser's window going behind the colour window does not end a visit", () => {
      const t = covers([setCoverDesign('plain')])
      const box = t.colour('front')
      box.focus()
      fireEvent.click(box)
      fireEvent.input(box, { target: { value: '#223344' } })
      fireEvent.blur(box) // still the focused element: only the window lost focus
      fireEvent.input(box, { target: { value: '#445566' } })
      expect(t.steps()).toBe(1)
    })

    it('cancelling gives Redo back', () => {
      const t = covers([setCoverDesign('plain')])
      t.choose('front', 'Ready-made', 'Sage')
      act(() => t.api().undo())
      const box = t.colour('front')
      fireEvent.click(box)
      fireEvent.input(box, { target: { value: '#223344' } }); fireEvent.input(box, { target: { value: '#2c3e5c' } }); fireEvent.change(box)
      expect(t.api().canRedo).toBe(true)
      act(() => { t.api().redo() })
      expect(t.checked('front', 'Ready-made')).toEqual(['Sage'])
    })

    it("passing over a pale colour does not take the owner's own ink for the app's", () => {
      const own = '#3b3a36' // Diary's ink, which the words get on a pale cover
      const t = covers([setCoverDesign('plain')])
      const page = kindOf(t.api().book, 'cover')
      act(() => t.api().apply((b) => ({ ...b, pages: b.pages.map((p) => (p.id === page.id ? { ...p, elements: p.elements.map((e) => (e.type === 'text' && e.role === 'title' ? { ...e, color: own } : e)) } : p)) })))
      for (const value of ['#fafafa', '#101020']) fireEvent.input(t.colour('front'), { target: { value } })
      fireEvent.change(t.colour('front'))
      const words = kindOf(t.api().book, 'cover').elements.filter((e) => e.type === 'text')
      expect(words.find((e) => e.role === 'title')).toMatchObject({ color: own })
      expect(words.find((e) => e.role === 'dates')).toMatchObject({ color: '#fdf6e3' })
    })

    it('works on cloth too', () => {
      const t = covers([setCoverDesign('cloth')])
      fireEvent.input(t.colour('front'), { target: { value: '#445566' } })
      expect(kindOf(t.api().book, 'cover')).toMatchObject({ background: 'cloth', paperColor: '#445566' })
      t.choose('front', 'Ready-made', 'Sage')
      expect(t.checked('front', 'Cloth colour')).toEqual([])
      expect(t.checked('front', 'Ready-made')).toEqual(['Sage'])
    })
  })

  it('on cloth each colour is offered once, so one swatch has the tick', () => {
    const t = covers([setCoverDesign('cloth'), setBackDesign('cloth', items)])
    for (const s of ['front', 'back'] as const) {
      const names = (g: string) => within(t.group(s, g)!).getAllByRole('radio').map(nameOf)
      expect(names('Cloth colour')).toEqual(['Navy', 'Forest', 'Burgundy', 'Mustard', 'Charcoal', 'Taupe'])
      expect(names('Ready-made')).toEqual(['White', 'Cream', 'Sand', 'Blush', 'Butter', 'Sage', 'Sky', 'Lilac', 'Terracotta', 'Teal', 'Olive'])
      for (const name of names('Cloth colour')) {
        t.choose(s, 'Cloth colour', name)
        expect([...t.checked(s, 'Cloth colour'), ...t.checked(s, 'Ready-made')]).toEqual([name])
      }
      t.choose(s, 'Design', 'Plain colour')
      expect(names('Ready-made')).toHaveLength(16)
    }
  })

  it("the Pattern tile draws its pattern as large as the pattern swatches; the cover's own keeps its size", () => {
    const t = covers([setCoverDesign('pattern'), setBackDesign('pattern', items)])
    for (const s of ['front', 'back'] as const) {
      const tile = within(t.radio(s, 'Design', 'Pattern')).getByTestId('design-preview')
      const swatch = t.radio(s, 'Pattern', 'Contours').querySelector<HTMLElement>('.tb-paper__swatch')!
      expect(tile.style.backgroundImage).toContain('url(')
      expect(tile.style.backgroundSize).toBe(swatch.style.backgroundSize)
    }
    const { trim, bleed } = t.api().book
    const cover = t.getByTestId('spread').querySelector<HTMLElement>('[data-kind="cover"]')!
    expect(parseFloat(cover.style.backgroundSize)).toBeCloseTo((trim.w + 2 * bleed) * 2)
  })

  describe('the cover in use is the one in view', () => {
    const shown = (t: ReturnType<typeof covers>) => (t.getByTestId('spread').querySelector('[data-kind="back"]') ? 'back' : t.getByTestId('spread').querySelector('[data-kind="cover"]') ? 'front' : null)
    const atEnd = (panel: HTMLElement) => panel.parentElement!.className.includes('tb-bookstyle-backdrop--end')

    it('each control turns to its cover, moves the panel off it, keeps focus and adds only its own step', () => {
      const t = covers([setBackDesign('collage', items)])
      const uses: [string, () => HTMLElement][] = [
        ['design', () => t.radio('back', 'Design', 'Framed photo')], ['colour', () => t.radio('back', 'Ready-made', 'Sage')],
        ['part', () => t.tick('Blurb')], ['refill', () => within(t.side('back')).getByRole('button', { name: FILL })],
      ]
      for (const [name, control] of uses) {
        t.choose('front', 'Design', 'Plain colour'); t.choose('front', 'Design', 'Kraft')
        expect([shown(t), atEnd(t.panel)], name).toEqual(['front', false])
        while (t.api().canUndo) act(() => t.api().undo())
        const el = control()
        el.focus()
        fireEvent.click(el)
        expect([shown(t), atEnd(t.panel)], name).toEqual(['back', true])
        expect(document.activeElement, name).toBe(el)
        expect(t.steps(), name).toBeLessThanOrEqual(1)
      }
    })

    it('by arrow key too, but not by a greyed control or by Tab', () => {
      const t = covers([setBackDesign('collage', items)])
      t.tick('Photos').focus()
      fireEvent.click(t.tick('Photos'))
      expect([shown(t), atEnd(t.panel)]).toEqual(['front', false])
      const at = t.radio('back', 'Design', 'Photo collage')
      at.focus()
      expect(shown(t)).toBe('front')
      fireEvent.keyDown(at, { key: 'ArrowRight' })
      expect([shown(t), atEnd(t.panel)]).toEqual(['back', true])
      expect(document.activeElement).toBe(t.radio('back', 'Design', 'Pattern'))
    })

    it('a photo button turns to its cover, and focus comes back to it', () => {
      const t = covers([setBackDesign('window', items)])
      const button = within(t.side('back')).getByRole('button', { name: 'Back cover photo' })
      fireEvent.click(button)
      fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'p7.jpg' }))
      expect([shown(t), atEnd(t.panel)]).toEqual(['back', true])
      expect(document.activeElement).toBe(button)
      expect(t.steps()).toBe(1)
    })

    it('the panel stays where it is while the colour box is open or a pointer is down', () => {
      const t = covers([setBackDesign('plain', items)])
      const box = t.colour('back')
      box.focus()
      fireEvent.click(box)
      for (const value of ['#223344', '#884422']) {
        fireEvent.input(box, { target: { value } })
        fireEvent.pointerMove(document.body, { buttons: 0 })
        expect([shown(t), atEnd(t.panel)]).toEqual(['back', false])
      }
      fireEvent.change(box)
      expect(atEnd(t.panel)).toBe(false)
      fireEvent.pointerMove(document.body, { buttons: 1 })
      expect(atEnd(t.panel)).toBe(false)
      fireEvent.pointerMove(document.body, { buttons: 0 }) // the page has the pointer again
      expect(atEnd(t.panel)).toBe(true)
      expect(document.activeElement).toBe(box)
      expect(t.steps()).toBe(1)
    })

    it('leaving the colour box by pressing another control moves the panel only after the press', async () => {
      const t = covers([setBackDesign('plain', items)])
      const box = t.colour('back'), next = t.tick('Blurb')
      box.focus()
      fireEvent.click(box)
      fireEvent.input(box, { target: { value: '#223344' } })
      fireEvent.pointerDown(next, { buttons: 1 })
      act(() => next.focus())
      expect(atEnd(t.panel)).toBe(false)
      fireEvent.pointerUp(next)
      expect(atEnd(t.panel)).toBe(false)
      fireEvent.click(next)
      expect(atEnd(t.panel)).toBe(true)
      expect(next.isConnected && !t.tick('Blurb').checked).toBe(true)
    })

    it('just after the panel moved, a click where it was does not close it and a double click chooses once', () => {
      const t = covers()
      const now = vi.spyOn(performance, 'now').mockReturnValue(10_000)
      t.choose('back', 'Design', 'Pattern')
      const backdrop = t.panel.parentElement!
      const click = (el: HTMLElement, detail: number) => { fireEvent.pointerDown(el); fireEvent.click(el, { detail }) }
      now.mockReturnValue(10_300)
      click(backdrop, 1)
      expect(t.panel.isConnected).toBe(true)
      click(t.radio('back', 'Design', 'Photo'), 2) // what the move put under the pointer
      expect(t.checked('back', 'Design')).toEqual(['Pattern'])
      click(t.tick('Blurb'), 1) // a click of its own
      expect(t.tick('Blurb').checked).toBe(false)
      now.mockReturnValue(11_000)
      click(backdrop, 1)
      expect(t.panel.isConnected).toBe(false)
    })

    it('a tap after the colour box finds its control where it was: the panel waits for the click', async () => {
      const t = covers([setBackDesign('plain', items)])
      const box = t.colour('back'), next = t.tick('Blurb')
      box.focus()
      fireEvent.click(box)
      fireEvent.input(box, { target: { value: '#223344' } }); fireEvent.change(box)
      // The order of a tap: the pointer is up before the mouse events that press the control.
      fireEvent.pointerDown(next, { buttons: 1 }); fireEvent.pointerUp(next)
      await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
      expect(atEnd(t.panel)).toBe(false)
      fireEvent.mouseDown(next); act(() => next.focus())
      await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
      expect(atEnd(t.panel)).toBe(false)
      fireEvent.click(next)
      expect(atEnd(t.panel)).toBe(true)
      expect(t.tick('Blurb').checked).toBe(false)
    })

    it('a colour box that a click opens without focus is done with at the next use of a control', () => {
      const t = covers([setCoverDesign('plain')])
      fireEvent.click(t.colour('front')) // opened and cancelled
      t.choose('back', 'Design', 'Pattern')
      expect([shown(t), atEnd(t.panel)]).toEqual(['back', true])
      fireEvent.click(t.colour('front'))
      const at = t.radio('front', 'Design', 'Plain colour')
      at.focus()
      fireEvent.keyDown(at, { key: 'ArrowRight' })
      expect([shown(t), atEnd(t.panel)]).toEqual(['front', false])
    })

    it('going back to the first colour, as cancelling does, lets the panel move once the pointer is back', () => {
      const t = covers([setBackDesign('plain', items)])
      const box = t.colour('back')
      box.focus()
      fireEvent.click(box)
      fireEvent.input(box, { target: { value: '#223344' } })
      fireEvent.pointerMove(document.body, { buttons: 0 })
      expect(atEnd(t.panel)).toBe(false)
      fireEvent.input(box, { target: { value: '#2c3e5c' } })
      fireEvent.pointerMove(document.body, { buttons: 0 })
      expect([shown(t), atEnd(t.panel)]).toEqual(['back', true])
      expect(t.api().canUndo).toBe(false)
    })

    it('goes by the side the page is really on, also in a book with an odd number of pages', () => {
      const even = built(), odd = { ...even, pages: even.pages.filter((_, i) => i !== even.pages.length - 2) }
      const t = covers([], { book: odd })
      t.choose('back', 'Design', 'Pattern')
      expect([shown(t), atEnd(t.panel)]).toEqual(['back', false])
      cleanup()
      const again = show(odd, { spread: (odd.pages.length - 1) / 2, items })
      expect(atEnd(again.open())).toBe(false)
    })

    it('opened from the toolbar on the back page, the panel leaves that page in view and starts at its top', () => {
      const book = built()
      const t = show(book, { spread: Math.floor(book.pages.length / 2), items })
      const panel = t.open()
      expect(atEnd(panel)).toBe(true)
      expect(document.activeElement).toBe(panel)
      fireEvent.click(within(within(front(panel)).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Pattern' }))
      expect(atEnd(panel)).toBe(false)
      expect(t.getByTestId('spread').querySelector('[data-kind="cover"]')).toBeTruthy()
    })

    it("closing gives focus back to the Inspector's button, also after turning to the other cover", () => {
      const t = show(built(), { items })
      const button = t.getByRole('button', { name: 'Open Book style' })
      button.focus(); fireEvent.click(button)
      const panel = t.getByRole('dialog', { name: 'Book style' })
      fireEvent.click(within(within(back(panel)).getByRole('radiogroup', { name: 'Design' })).getByRole('radio', { name: 'Pattern' }))
      fireEvent.click(within(panel).getByRole('button', { name: 'Done' }))
      expect(document.activeElement).toBe(t.getByRole('button', { name: 'Open Book style' }))
    })
  })

  it('a very dark colour shows the hint, in a place that was already there to be announced', () => {
    const HINT = 'Large dark areas can print streaky and show scratches. A test print helps.'
    const t = covers()
    const status = within(t.side('front')).getByRole('status')
    expect(status.textContent).toBe('')
    t.choose('front', 'Design', 'Plain colour')
    expect(within(t.side('front')).getByRole('status')).toBe(status)
    expect(status.textContent).toBe(HINT) // Navy
    t.choose('front', 'Ready-made', 'Sage')
    expect(status.textContent).toBe('')
    t.choose('front', 'Ready-made', 'Charcoal')
    expect(status.textContent).toBe(HINT)
    expect(within(t.side('back')).getByRole('status').textContent).toBe('')
  })

  describe('from your photo', () => {
    const source: AssetSource = { ...assets, photoUrl: async (id) => `data:image/png;base64,${id}` }
    const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

    it("offers the colours of that side's cover photo, by name", async () => {
      readColours.mockImplementation(async (url) => (url.endsWith('p0') ? ['#1f3f8f', '#c03028'] : ['#3f7f3f']))
      const t = covers([setCoverDesign('plain'), setBackDesign('split', items)], { source })
      await settle()
      expect(within(t.group('front', 'From your photo')!).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Dark blue', 'Red'])
      expect(within(t.group('back', 'From your photo')!).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Green'])
      t.choose('front', 'From your photo', 'Red')
      expect(kindOf(t.api().book, 'cover').paperColor).toBe('#c03028')
      expect(t.checked('front', 'From your photo')).toEqual(['Red'])
      expect(within(t.side('front')).queryByText(/^In use/)).toBeNull()
      expect(t.steps()).toBe(1)
    })

    it('is hidden when the photo cannot be read or there is none, and the rest still works', async () => {
      readColours.mockRejectedValue(new Error('no'))
      const t = covers([setCoverDesign('split')], { source })
      await settle()
      expect(t.group('front', 'From your photo')).toBeNull()
      expect(t.group('front', 'Ready-made')).toBeTruthy()
      cleanup(); readColours.mockClear()
      const none = covers([setCoverDesign('plain')], { n: 0 })
      await settle()
      expect(none.group('front', 'From your photo')).toBeNull()
      expect(readColours).not.toHaveBeenCalled()
    })

    it('ignores an answer for a photo that has left the cover', async () => {
      const answers = new Map<string, (c: string[]) => void>()
      readColours.mockImplementation((url) => new Promise((ok) => answers.set(url.split(',')[1], ok)))
      const t = covers([setCoverDesign('split')], { source })
      await settle()
      const first = [...answers.keys()][0]
      fireEvent.click(within(t.side('front')).getByRole('button', { name: 'Cover photo' }))
      fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'p7.jpg' }))
      await settle()
      await act(async () => answers.get('p7')!(['#3f7f3f']))
      await act(async () => answers.get(first)!(['#c03028']))
      expect(within(t.group('front', 'From your photo')!).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Green'])
    })
  })

  it("the photo buttons change their own photo, one step each", () => {
    const t = covers([setCoverDesign('collage', { items }), setBackDesign('window', items)])
    const pick = (s: 'front' | 'back', button: string, photo: string) => {
      const opener = within(t.side(s)).getByRole('button', { name: button })
      opener.focus(); fireEvent.click(opener)
      fireEvent.click(within(t.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: photo }))
      expect(document.activeElement).toBe(within(t.side(s)).getByRole('button', { name: button }))
    }
    pick('front', 'Photo 2', 'p9.jpg')
    pick('back', 'Back cover photo', 'p10.jpg')
    const ids = (kind: PageKind) => kindOf(t.api().book, kind).elements.flatMap((e) => (e.type === 'photo' && e.role !== 'back-photo' ? [e.photoId] : []))
    expect(ids('cover')[1]).toBe('p9')
    expect(ids('back')).toEqual(['p10'])
    pick('back', 'Back cover photo', 'p10.jpg') // the one it has
    expect(t.steps()).toBe(2)
  })

  it('a collage has 2, 3 or 4 photos, as many as the book allows', () => {
    const t = covers([setCoverDesign('collage', { items: items.slice(0, 3) })], { n: 3 })
    expect(t.checked('front', 'Number of photos')).toEqual(['3'])
    expect(t.radio('front', 'Number of photos', '4').getAttribute('aria-disabled')).toBe('true')
    t.choose('front', 'Number of photos', '2')
    expect(t.buttons('front')).toEqual(expect.arrayContaining(['Cover photo', 'Photo 2']))
    expect(t.buttons('front')).not.toContain('Photo 3')
    expect(t.steps()).toBe(1)
  })

  describe("what's on the back", () => {
    it('ticks what is on the page; unticking and ticking are one step each', () => {
      const t = covers()
      const group = within(t.side('back')).getByRole('group', { name: "What's on it" })
      expect(within(group).getAllByRole('checkbox').map((c) => (c as HTMLInputElement).labels![0].textContent)).toEqual(PARTS)
      for (const p of PARTS) expect(t.tick(p).checked, p).toBe(true)
      const before = kindOf(t.api().book, 'back').elements.length
      fireEvent.click(t.tick('Barcode and year'))
      expect(t.tick('Barcode and year').checked).toBe(false)
      expect(t.api().book.backCover?.off).toEqual(['barcode'])
      fireEvent.click(t.tick('Barcode and year'))
      expect(kindOf(t.api().book, 'back').elements).toHaveLength(before)
      expect(t.steps()).toBe(2)
    })

    it('a part that cannot be there is greyed with its reason, keeps focus and does nothing', () => {
      const t = covers([setBackDesign('collage', items)])
      const photos = t.tick('Photos')
      expect(photos.getAttribute('aria-disabled')).toBe('true')
      expect(document.getElementById(photos.getAttribute('aria-describedby')!)!.textContent).toBe('No room with this design')
      photos.focus()
      fireEvent.click(photos)
      expect(document.activeElement).toBe(photos)
      expect(t.tick('Photos').checked).toBe(false)
      expect(t.api().canUndo).toBe(false)
      cleanup()
      const german = covers([], { book: built(12, { lang: 'de' }) })
      const made = german.tick('Made with Travel Book')
      if (!made.checked) expect(document.getElementById(made.getAttribute('aria-describedby')!)!.textContent).toBe('No room with this design')
      cleanup()
      const none = covers([], { n: 0 })
      const reason = (c: HTMLElement) => document.getElementById(c.getAttribute('aria-describedby') ?? '')?.textContent
      expect(reason(none.tick('Photos'))).toBe('Nothing to show yet')
      cleanup()
      const one = covers([], { n: 1 })
      expect(reason(one.tick('Photos'))).toBe('All your photos are already on the covers')
    })

    it('Refill leaves out what was unticked', () => {
      const t = covers()
      fireEvent.click(t.tick('Blurb'))
      fireEvent.click(within(t.side('back')).getByRole('button', { name: FILL }))
      expect(t.tick('Blurb').checked).toBe(false)
      expect(t.tick('Trip facts').checked).toBe(true)
    })
  })

  it('a cover design, also of the back, keeps a version first; ticks and photos do not', async () => {
    const t = covers()
    const kept = () => t.keep.mock.calls.filter((c) => (c[0] as NewVersion).reason === 'before-style')
    fireEvent.click(t.tick('Blurb'))
    await act(async () => {})
    expect(kept()).toHaveLength(0)
    const before = t.api().book
    t.choose('back', 'Design', 'Photo')
    await act(async () => {})
    expect(kept()).toHaveLength(1)
    expect((kept()[0][0] as NewVersion).book).toBe(before)
  })

  it('Open Book style lands on the section of its cover, with that page in view', () => {
    const book = built()
    const last = Math.floor(book.pages.length / 2)
    for (const [spread, name, kind] of [[0, 'Front cover', 'cover'], [last, 'Back cover', 'back']] as const) {
      const t = show(book, { spread, items })
      if (kind === 'back') fireEvent.pointerDown(t.getByTestId('spread').querySelector('[data-kind="back"]')!, { button: 0 })
      fireEvent.click(t.getByRole('button', { name: 'Open Book style' }))
      const panel = t.getByRole('dialog', { name: 'Book style' })
      expect(document.activeElement).toBe(within(panel).getByRole('heading', { name }))
      expect(t.getByTestId('spread').querySelector(`[data-kind="${kind}"]`)).toBeTruthy()
      // The back is a left-hand page, which the panel would cover from the left.
      expect(panel.parentElement!.className.includes('tb-bookstyle-backdrop--end')).toBe(kind === 'back')
      cleanup()
    }
  })
})
