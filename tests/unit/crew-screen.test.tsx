// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { notesFileHtml, type NotesFile } from '../../src/core/friendNotes'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { DEDICATION_NOTE_MAX } from '../../src/core/layout/diary'
import { setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type CrewMember } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import { AssetContext, type AssetSource } from '../../src/ui/assets'
import { CrewScreen } from '../../src/ui/CrewScreen'
import { FaceCrop } from '../../src/ui/FaceCrop'
import type { NewVersion } from '../../src/platform/versions'
import { BookProvider, useBook } from '../../src/ui/useBook'

const downloads: { name: string; blob: Blob }[] = []
vi.mock('../../src/platform/download', () => ({ downloadBlob: (name: string, blob: Blob) => { downloads.push({ name, blob }) } }))

afterEach(() => cleanup())

const items: MediaItem[] = [0, 1, 2].map((i) => ({
  id: `p${i}.jpg`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-05T1${i}:00:00`, camera: 'c', orientation: 1, width: 400, height: 300,
}))
const assets: AssetSource = { photoUrl: async () => 'data:image/png;base64,AAAA', userStickerUrl: async () => null, saveUserSticker: async () => ({ id: 'x', relPath: 'x' }) }
const m = (id: string, name: string, extra: Partial<CrewMember> = {}): CrewMember => ({ id, name, ...extra })

function setup(opts: { crew?: CrewMember[]; built?: boolean; author?: string; assets?: AssetSource; extraItems?: MediaItem[] } = {}) {
  let book: Book = { ...newBook('Goa', opts.author ?? 'Anita'), crew: opts.crew ?? [], picks: items.map((i) => i.id), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })) }
  if (opts.built) book = autoLayout(book, items)
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const keep = vi.fn(async (_v: NewVersion) => ({ stored: true }))
  const r = render(
    <AssetContext.Provider value={opts.assets ?? assets}>
      <BookProvider initial={book} folderKey="k" save={async () => {}} keep={keep} newestVersionAt={async () => null}>
        <Probe />
        <CrewScreen items={[...items, ...(opts.extraItems ?? [])]} />
      </BookProvider>
    </AssetContext.Provider>,
  )
  return { r, api: () => api, keep }
}
const addPerson = (name: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'New person name' }), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: 'Add person' }))
}
const rows = () => screen.getAllByTestId('crew-member')

describe('CrewScreen previews', () => {
  const width = (at: Arrangement, room: number) => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { get: () => room, configurable: true })
    try {
      const book = newBook('Goa', 'Anita')
      render(<ArrangementContext.Provider value={at}><AssetContext.Provider value={assets}><BookProvider initial={book} folderKey="k" save={async () => {}}><CrewScreen items={items} /></BookProvider></AssetContext.Provider></ArrangementContext.Provider>)
      return [parseFloat(within(screen.getByTestId('crew-preview')).getByTestId('page').style.width), book.trim.w]
    } finally { Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth'); cleanup() }
  }
  it('fit the width on phones and tablets, never larger than on a laptop', () => {
    const [phone, w] = width({ size: 'small', sideways: false }, 300)
    expect(phone).toBeCloseTo(300, 0)
    expect(width({ size: 'medium', sideways: true }, 5000)[0]).toBeCloseTo(2 * w, 0)
    expect(width({ size: 'wide', sideways: true }, 300)[0]).toBeCloseTo(2 * w, 0)
  })
})

describe('CrewScreen people', () => {
  it('adds people (trimmed, Nepali included), rejects an empty name', () => {
    const { api } = setup()
    expect((screen.getByRole('button', { name: 'Add person' }) as HTMLButtonElement).disabled).toBe(true)
    addPerson('  Asha  ')
    addPerson('सुमन')
    expect(api().book.crew.map((c) => c.name)).toEqual(['Asha', 'सुमन'])
    expect((screen.getByRole('textbox', { name: 'New person name' }) as HTMLInputElement).value).toBe('')
  })

  it('crew changes update the existing crew page via undoable ops, leaving other pages alone', () => {
    const { api } = setup({ built: true })
    const before = api().book
    addPerson('Asha')
    const after = api().book
    const names = (b: Book) => b.pages.find((p) => p.kind === 'crew')!.elements.filter((e) => e.type === 'text' && e.role === 'crew-name').map((e) => (e as { text: string }).text)
    expect(names(after)).toEqual(['Asha'])
    expect(after.pages.length).toBe(before.pages.length)
    expect(after.pages.filter((p) => p.kind === 'content')).toEqual(before.pages.filter((p) => p.kind === 'content'))
    act(() => api().undo())
    expect(api().book.crew).toEqual([])
    expect(names(api().book)).toEqual([])
  })

  it('trims the name on commit', () => {
    const { api } = setup({ crew: [m('1', 'Asha')] })
    fireEvent.change(within(rows()[0]).getByRole('textbox', { name: 'Name' }), { target: { value: '  Asha R  ' } })
    expect(api().book.crew[0].name).toBe('Asha R')
  })

  it('edits nickname, reorders and removes', () => {
    const { api } = setup({ crew: [m('1', 'Asha'), m('2', 'Ben')] })
    fireEvent.change(within(rows()[0]).getByRole('textbox', { name: 'Nickname' }), { target: { value: 'Ash' } })
    expect(api().book.crew[0].nickname).toBe('Ash')
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Move down' }))
    expect(api().book.crew.map((c) => c.name)).toEqual(['Ben', 'Asha'])
    expect((within(rows()[0]).getByRole('button', { name: 'Move up' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Remove' }))
    expect(api().book.crew.map((c) => c.name)).toEqual(['Asha'])
  })

  it('name is required: clearing it shows an error, keeps the old name and reverts on blur', () => {
    const { api } = setup({ crew: [m('1', 'Asha')] })
    const name = within(rows()[0]).getByRole('textbox', { name: 'Name' }) as HTMLInputElement
    fireEvent.change(name, { target: { value: '' } })
    expect(screen.getByRole('alert').textContent).toMatch(/name is required/i)
    expect(api().book.crew[0].name).toBe('Asha')
    fireEvent.blur(name)
    expect(name.value).toBe('Asha')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.change(name, { target: { value: 'Asha R' } })
    expect(api().book.crew[0].name).toBe('Asha R')
  })

  it('warns when the crew page cannot show everyone (a 17th person)', () => {
    const crew = Array.from({ length: 16 }, (_, i) => m(`${i}`, `P${i}`))
    const { api } = setup({ crew })
    expect(screen.queryByText('Crew page fits 16 people')).toBeNull()
    addPerson('Seventeen')
    expect(api().book.crew.length).toBe(17)
    expect(screen.getByRole('status').textContent).toBe('Crew page fits 16 people')
  })
})

describe('dedication notes', () => {
  it('limits the note to DEDICATION_NOTE_MAX with a visible counter', () => {
    const { api } = setup({ crew: [m('1', 'Asha')] })
    const note = within(rows()[0]).getByRole('textbox', { name: 'Dedication note' }) as HTMLTextAreaElement
    expect(note.maxLength).toBe(DEDICATION_NOTE_MAX)
    const counter = within(rows()[0]).getByTestId('note-counter')
    expect(note.getAttribute('aria-describedby')).toBe(counter.id)
    expect(counter.id).not.toBe('')
    expect(within(rows()[0]).getByTestId('note-counter').textContent).toBe(`0 / ${DEDICATION_NOTE_MAX}`)
    fireEvent.change(note, { target: { value: 'Thanks for the trek' } })
    expect(api().book.crew[0].note).toBe('Thanks for the trek')
    expect(within(rows()[0]).getByTestId('note-counter').textContent).toBe(`19 / ${DEDICATION_NOTE_MAX}`)
    fireEvent.change(note, { target: { value: 'x'.repeat(DEDICATION_NOTE_MAX + 50) } })
    expect(api().book.crew[0].note!.length).toBe(DEDICATION_NOTE_MAX)
  })

  it('previews the selected person\'s dedication page', () => {
    setup({ crew: [m('1', 'Asha'), m('2', 'सुमन', { note: 'Dhanyabad' })] })
    const preview = screen.getByTestId('dedication-preview')
    expect(preview.textContent).toContain('This copy belongs to')
    expect(preview.textContent).toContain('Asha')
    fireEvent.focus(within(rows()[1]).getByRole('textbox', { name: 'Dedication note' }))
    expect(preview.textContent).toContain('सुमन')
    expect(preview.textContent).toContain('Dhanyabad')
    expect(preview.textContent).toContain('— Anita')
  })

  it('omits the signature when the author is empty', () => {
    setup({ crew: [m('1', 'Asha')], author: '' })
    expect(screen.getByTestId('dedication-preview').textContent).not.toContain('—')
  })
})

describe('book info', () => {
  it('title and author are editable and feed the cover title and dedication signature', () => {
    const { api } = setup({ built: true })
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Goa 2025' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Made by' }), { target: { value: 'Ravi' } })
    const b = api().book
    expect([b.title, b.author]).toEqual(['Goa 2025', 'Ravi'])
    const els = (kind: string) => b.pages.find((p) => p.kind === kind)!.elements
    expect(els('cover').find((e) => e.type === 'text' && e.role === 'title')).toMatchObject({ text: 'Goa 2025' })
    expect(els('dedication').find((e) => e.type === 'text' && e.role === 'dedication-signature')).toMatchObject({ text: '— Ravi' })
  })
})

describe('face', () => {
  const load = (img: HTMLImageElement, w: number, h: number) => {
    Object.defineProperty(img, 'naturalWidth', { value: w, configurable: true })
    Object.defineProperty(img, 'naturalHeight', { value: h, configurable: true })
    fireEvent.load(img)
  }

  it('choose a photo from the trip, accept the default centred square, and the member gets it', async () => {
    const { api } = setup({ crew: [m('1', 'Asha')], built: true })
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Choose face' }))
    fireEvent.click(await screen.findByRole('button', { name: /p1\.jpg/ }))
    const img = (await screen.findByTestId('face-crop-image')) as HTMLImageElement
    load(img, 4000, 3000)
    fireEvent.click(screen.getByRole('button', { name: 'Use this face' }))
    const c = api().book.crew[0]
    expect(c.facePhotoId).toBe('p1.jpg')
    expect(c.faceCrop).toEqual({ x: 0.125, y: 0, w: 0.75, h: 1 })
    const face = api().book.pages.find((p) => p.kind === 'crew')!.elements.find((e) => e.type === 'photo' && e.role === 'crew-face')
    expect(face).toMatchObject({ photoId: 'p1.jpg', crop: { x: 0.125, w: 0.75 } })
    expect(screen.queryByTestId('face-crop-image')).toBeNull()
  })

  it('the face dialog takes focus, Escape closes it, and focus returns to Choose face', async () => {
    setup({ crew: [m('1', 'Asha')], built: true })
    const choose = within(rows()[0]).getByRole('button', { name: 'Choose face' })
    fireEvent.click(choose)
    fireEvent.click(await screen.findByRole('button', { name: /p1\.jpg/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(choose)
  })

  it('Cancel in the face dialog returns focus to Choose face', async () => {
    setup({ crew: [m('1', 'Asha')], built: true })
    const choose = within(rows()[0]).getByRole('button', { name: 'Choose face' })
    fireEvent.click(choose)
    fireEvent.click(await screen.findByRole('button', { name: /p1\.jpg/ }))
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(choose)
  })

  it('a missing photo still opens a modal with focus inside, and Cancel returns focus to Choose face', async () => {
    const missingP1: AssetSource = { ...assets, photoUrl: async (id) => (id === 'p1.jpg' ? null : 'data:image/png;base64,AAAA') }
    setup({ crew: [m('1', 'Asha')], built: true, assets: missingP1 })
    const choose = within(rows()[0]).getByRole('button', { name: 'Choose face' })
    fireEvent.click(choose)
    fireEvent.click(await screen.findByRole('button', { name: /p1\.jpg/ }))
    await screen.findByText('Photo missing: pick another photo.')
    const dialog = screen.getByRole('dialog', { name: 'Choose a face' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(choose)
  })

  it('the person\'s avatar shows the chosen crop, cover-fitted', async () => {
    setup({ crew: [m('1', 'Asha', { facePhotoId: 'p0.jpg', faceCrop: { x: 0.125, y: 0, w: 0.75, h: 1 } })] })
    const img = (await within(rows()[0]).findByTestId('avatar-img')) as HTMLImageElement
    load(img, 4000, 3000)
    // 56 px window over a 3000 x 3000 px crop of a 4000 x 3000 image: scale 56/3000, centred horizontally.
    await waitFor(() => expect(img.style.width).not.toBe(''))
    expect(parseFloat(img.style.width)).toBeCloseTo(74.667, 2)
    expect(parseFloat(img.style.height)).toBeCloseTo(56, 2)
    expect(parseFloat(img.style.left)).toBeCloseTo(-9.333, 2)
    expect(parseFloat(img.style.top || '0')).toBeCloseTo(0, 2)
  })

  it('can remove a chosen face', () => {
    const { api } = setup({ crew: [m('1', 'Asha', { facePhotoId: 'p0.jpg', faceCrop: { x: 0, y: 0, w: 1, h: 1 } })] })
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Remove face' }))
    expect(api().book.crew[0].facePhotoId).toBeUndefined()
    expect(api().book.crew[0].faceCrop).toBeUndefined()
  })
})

describe('FaceCrop', () => {
  function crop(initial?: { x: number; y: number; w: number; h: number }) {
    const onUse = vi.fn()
    render(<AssetContext.Provider value={assets}><FaceCrop photoId="p0.jpg" initial={initial} onUse={onUse} onCancel={() => {}} /></AssetContext.Provider>)
    return onUse
  }
  const ready = async (w = 4000, h = 3000) => {
    const img = (await screen.findByTestId('face-crop-image')) as HTMLImageElement
    Object.defineProperty(img, 'naturalWidth', { value: w, configurable: true })
    Object.defineProperty(img, 'naturalHeight', { value: h, configurable: true })
    fireEvent.load(img)
  }

  it('portrait photos default to the centred square too', async () => {
    const onUse = crop()
    await ready(3000, 4000)
    fireEvent.click(screen.getByRole('button', { name: 'Use this face' }))
    const c = onUse.mock.calls[0][0]
    expect(c.x).toBe(0); expect(c.w).toBe(1); expect(c.y).toBeCloseTo(0.125); expect(c.h).toBeCloseTo(0.75)
  })

  it('zoom shrinks the square about its centre and keeps it square', async () => {
    const onUse = crop()
    await ready()
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use this face' }))
    const c = onUse.mock.calls[0][0]
    expect(c.h).toBeCloseTo(0.5)
    expect(c.w * 4000).toBeCloseTo(c.h * 3000)
    expect(c.x + c.w / 2).toBeCloseTo(0.5)
  })

  it('dragging moves the square and stops at the image edge', async () => {
    const onUse = crop({ x: 0.3, y: 0.25, w: 0.375, h: 0.5 }) // a half-height square
    await ready()
    const sq = screen.getByTestId('face-crop-square')
    fireEvent.pointerDown(sq, { clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(sq, { clientX: 100 + 20, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(sq, { pointerId: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Use this face' }))
    const moved = onUse.mock.calls[0][0]
    expect(moved.x).toBeGreaterThan(0.3)
    expect(moved.y).toBeCloseTo(0.25)
    onUse.mockClear()
    fireEvent.pointerDown(sq, { clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(sq, { clientX: 5000, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(sq, { pointerId: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Use this face' }))
    const edge = onUse.mock.calls[0][0]
    expect(edge.x + edge.w).toBeCloseTo(1)
  })
})

describe('CrewScreen personal covers', () => {
  const coverBtn = () => within(rows()[0]).getByRole('button', { name: 'Choose cover photo' })

  it('choosing a cover photo sets it, closes the grid and returns focus', () => {
    const { api } = setup({ crew: [m('1', 'Asha')], built: true })
    expect(within(rows()[0]).getByText('Same as the book')).toBeTruthy()
    fireEvent.click(coverBtn())
    const grid = within(rows()[0]).getByRole('group', { name: 'Photos to choose a cover from' })
    fireEvent.click(within(grid).getAllByRole('button')[1])
    expect(api().book.crew[0].coverPhotoId).toBe('p1.jpg')
    expect(within(rows()[0]).queryByRole('group', { name: 'Photos to choose a cover from' })).toBeNull()
    expect(document.activeElement).toBe(coverBtn())
    expect(within(rows()[0]).queryByText('Same as the book')).toBeNull()
  })

  it("Use the book's cover clears it and shows \"Same as the book\"", () => {
    const { api } = setup({ crew: [m('1', 'Asha', { coverPhotoId: 'p1.jpg' })], built: true })
    expect(within(rows()[0]).queryByText('Same as the book')).toBeNull()
    fireEvent.click(within(rows()[0]).getByRole('button', { name: "Use the book's cover" }))
    expect(api().book.crew[0].coverPhotoId).toBeUndefined()
    expect('coverPhotoId' in api().book.crew[0]).toBe(false)
    expect(within(rows()[0]).getByText('Same as the book')).toBeTruthy()
    expect(within(rows()[0]).queryByRole('button', { name: "Use the book's cover" })).toBeNull()
    expect(document.activeElement).toBe(coverBtn())
  })

  const thumbId = (row: HTMLElement) => within(row).getByTestId('cover-thumb').querySelector('img')?.getAttribute('data-id')

  it('before Build: "Their cover" shows a placeholder, the chosen photo shows, and no empty thumbnail box', async () => {
    setup({ crew: [m('1', 'Asha'), m('2', 'Ben', { coverPhotoId: 'p1.jpg' })] })
    expect(screen.getByText('Their cover')).toBeTruthy()
    expect(screen.queryByTestId('copy-cover-preview')).toBeNull()
    expect(screen.getByText('Build the book to preview their cover')).toBeTruthy()
    // Asha: no chosen photo and no book cover yet, so only the hint.
    expect(within(rows()[0]).queryByTestId('cover-thumb')).toBeNull()
    expect(within(rows()[0]).getByText('Same as the book')).toBeTruthy()
    // Ben: his chosen photo shows.
    await waitFor(() => expect(thumbId(rows()[1])).toBe('p1.jpg'))
  })

  it('after Build the thumbnail shows the book\'s cover photo when none is chosen', async () => {
    const { api } = setup({ crew: [m('1', 'Asha')], built: true })
    const hero = api().book.pages.find((p) => p.kind === 'cover')!.elements.find((e) => e.type === 'photo' && e.role === 'cover-hero') as { photoId: string }
    await waitFor(() => expect(thumbId(rows()[0])).toBe(hero.photoId))
    expect(screen.queryByText('Build the book to preview their cover')).toBeNull()
  })

  it('the cover grid offers only photos in the book', () => {
    setup({ crew: [m('1', 'Asha')], built: true, extraItems: [{ ...items[0], id: 'stray.jpg', relPath: 'stray.jpg' }] })
    fireEvent.click(coverBtn())
    const grid = within(rows()[0]).getByRole('group', { name: 'Photos to choose a cover from' })
    expect(within(grid).getAllByRole('button').length).toBe(3)
    expect(within(grid).queryByRole('button', { name: 'stray.jpg' })).toBeNull()
  })

  it('opening the cover grid closes the face chooser and vice versa', () => {
    setup({ crew: [m('1', 'Asha')], built: true })
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Choose face' }))
    expect(within(rows()[0]).queryByRole('group', { name: 'Photos to choose a face from' })).not.toBeNull()
    fireEvent.click(coverBtn())
    expect(within(rows()[0]).queryByRole('group', { name: 'Photos to choose a face from' })).toBeNull()
    expect(within(rows()[0]).queryByRole('group', { name: 'Photos to choose a cover from' })).not.toBeNull()
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Choose face' }))
    expect(within(rows()[0]).queryByRole('group', { name: 'Photos to choose a cover from' })).toBeNull()
  })

  it('the cover preview shows "Asha\'s copy" and hides it when the checkbox is unticked', () => {
    const { api } = setup({ crew: [m('1', 'Asha')], built: true })
    const preview = () => screen.getByTestId('copy-cover-preview')
    expect(screen.getByText('Their cover')).toBeTruthy()
    expect(preview().textContent).toContain("Asha's copy")
    const box = screen.getByRole('checkbox', { name: "Put each friend's name on their cover" }) as HTMLInputElement
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    expect(api().book.copyNameOnCover).toBe(false)
    expect(preview().textContent).not.toContain("Asha's copy")
  })

  it('no crew: no cover controls', () => {
    setup({ built: true })
    expect(screen.queryByText('Cover photo')).toBeNull()
    expect(screen.queryByTestId('copy-cover-preview')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: "Put each friend's name on their cover" })).toBeNull()
  })
})

describe('CrewScreen friends\' notes', () => {
  const notes = (over: Partial<NotesFile> = {}): NotesFile => ({ memberId: '1', memberName: 'Asha', title: 'Goa', days: [], notes: { '2024-11-05': 'Lovely day' }, other: 'Thanks', ...over })
  const upload = (text: string) => {
    const input = screen.getByLabelText('Add notes from a friend') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([text], 'notes-from-Asha.html', { type: 'text/html' })] } })
  }

  it('Notes file downloads notes-for-<name>.html for that person', async () => {
    downloads.length = 0
    setup({ crew: [m('1', 'Asha R'), m('2', 'Ben')], built: true })
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Notes file' }))
    expect(downloads.map((d) => d.name)).toEqual(['notes-for-Asha-R.html'])
    const html = await downloads[0].blob.text()
    expect(html).toContain('id="tb-notes"')
    expect(html).toContain('Day 1')
  })

  it('a valid file is added as one undo step and the summary is shown', async () => {
    const { api } = setup({ crew: [m('1', 'Asha')], built: true })
    const before = api().book
    upload(notesFileHtml(notes()))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe("Added Asha's notes: 1 day and a closing note."))
    const during = api().book
    expect(during.pages.some((p) => p.elements.some((e) => e.type === 'text' && e.role === 'friend-note'))).toBe(true)
    act(() => api().undo())
    expect(api().book.pages).toEqual(before.pages)
  })

  it("keeps a version of the book from before the friend's notes", async () => {
    const { api, keep } = setup({ crew: [m('1', 'Asha')], built: true })
    const before = api().book
    upload(notesFileHtml(notes()))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe("Added Asha's notes: 1 day and a closing note."))
    const kept = keep.mock.calls.map((c) => c[0] as NewVersion).filter((v) => v.reason === 'before-notes')
    expect(kept).toHaveLength(1)
    expect(kept[0].book).toBe(before)
  })

  it('shows the matching message for a wrong-book file and for a file that is not a notes file', async () => {
    const { api } = setup({ crew: [m('1', 'Asha')], built: true })
    const before = api().book
    upload(notesFileHtml(notes({ memberId: 'zzz' })))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This notes file is for another book or a crew member who has been removed.'))
    upload('<html>just a page</html>')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe("This isn't a Travel Book notes file."))
    expect(api().book).toBe(before)
  })

  it('a file over 2 MB is turned away without being read', async () => {
    const { api } = setup({ crew: [m('1', 'Asha')], built: true })
    const before = api().book
    const text = vi.fn(async () => '')
    const big = { name: 'big.html', size: 2_000_001, text } as unknown as File
    fireEvent.change(screen.getByLabelText('Add notes from a friend'), { target: { files: [big] } })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe("This isn't a Travel Book notes file."))
    expect(text).not.toHaveBeenCalled()
    expect(api().book).toBe(before)
  })
})

describe('CrewScreen with a cover that has no photo', () => {
  it('says so in Plain colour and Pattern, keeps the friend\'s photo chosen, and shows it again with a design that has one', async () => {
    const { api } = setup({ crew: [m('1', 'Asha'), m('2', 'Ben', { coverPhotoId: 'p1.jpg' })], built: true })
    const says = () => rows().map((r) => within(r).queryByText('This cover has no photo.') !== null)
    expect(says()).toEqual([false, false])
    for (const design of ['plain', 'pattern'] as const) {
      act(() => api().apply(setCoverDesign(design)))
      expect(says()).toEqual([true, true])
      expect(screen.queryByText('Same as the book')).toBeNull()
      // The book's hidden photo is not shown as theirs; one they chose still is.
      expect(rows().map((r) => within(r).queryByTestId('cover-thumb') !== null)).toEqual([false, true])
      expect(api().book.crew[1].coverPhotoId).toBe('p1.jpg')
    }
    act(() => api().apply(setCoverDesign('window')))
    expect(says()).toEqual([false, false])
    expect(screen.getByText('Same as the book')).toBeTruthy()
  })
  it('says so before Build too, when that cover is already chosen', () => {
    const { api } = setup({ crew: [m('1', 'Asha')] })
    act(() => api().apply((b) => ({ ...b, cover: { design: 'plain' } })))
    expect(within(rows()[0]).getByText('This cover has no photo.')).toBeTruthy()
  })
})

describe('the words that go into the book', () => {
  it("are marked with the book's language, for the browser's spelling help", () => {
    const { api } = setup({ crew: [m('1', 'Sita')] })
    act(() => api().apply((b) => ({ ...b, lang: 'fr' })))
    const lang = (name: string) => screen.getByRole('textbox', { name }).getAttribute('lang')
    expect(lang('Dedication note')).toBe('fr')
    expect(lang('New person name')).toBeNull()
    expect(screen.getByDisplayValue('Goa').getAttribute('lang')).toBe('fr')
  })
})
