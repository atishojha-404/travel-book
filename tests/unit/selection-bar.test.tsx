// @vitest-environment happy-dom
// The bar and drawers about the selected element, on phones and tablets.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Element, type Page, type PageKind } from '../../src/core/model'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { canKeepShape, selectionActions, textLabel } from '../../src/ui/Editor/SelectionBar'
import { UndoRedo } from '../../src/ui/UndoRedo'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => { cleanup(); vi.useRealTimers() })

const PHONE: Arrangement = { size: 'small', sideways: false }, SIDEWAYS: Arrangement = { size: 'small', sideways: true }, LAPTOP: Arrangement = { size: 'wide', sideways: true }
const box = { x: 20, y: 20, w: 60, h: 40 }, crop = { x: 0, y: 0, w: 1, h: 1 }
const E = {
  text: { id: 'text', type: 'text', box, rotation: 0, text: 'Before', font: 'kalam', sizePt: 14, color: '#000000', align: 'left' },
  polaroid: { id: 'polaroid', type: 'photo', box, rotation: 0, photoId: 'a.jpg', crop, frame: 'polaroid', caption: '' },
  photo: { id: 'photo', type: 'photo', box, rotation: 0, photoId: 'a.jpg', crop, frame: 'none' },
  half: { id: 'half', type: 'photo', box, rotation: 0, photoId: 'a.jpg', crop, frame: 'none', panorama: { id: 'p', half: 'left' } },
  face: { id: 'face', type: 'photo', box, rotation: 0, photoId: 'a.jpg', crop, frame: 'polaroid', role: 'crew-face' },
  stamp: { id: 'stamp', type: 'stamp', box, rotation: 0, lines: ['ONE'], color: '#aa0000' },
  qr: { id: 'qr', type: 'qr', box, rotation: 0, url: 'https://example.com/', caption: '' },
  piece: { id: 'piece', type: 'piece', box, rotation: 0, kind: 'ticket', fields: {}, color: '#aa0000' },
  sticker: { id: 'sticker', type: 'sticker', box, rotation: 0, stickerId: 'tw:1f3d4' },
  tape: { id: 'tape', type: 'tape', box, rotation: 0, color: '#aa0000' },
  doodle: { id: 'doodle', type: 'doodle', box, rotation: 0, strokes: [{ color: '#000000', width: 0.02, pts: [0, 0, 1, 1] }] },
} as unknown as Record<string, Element>

describe('what can be done with the selected thing', () => {
  it.each<[string, string[], string | null]>([
    ['text', ['text', 'look', 'delete'], 'Edit text'],
    ['polaroid', ['text', 'replace', 'look', 'crop', 'delete'], 'Caption'],
    ['photo', ['replace', 'look', 'crop', 'delete'], null],
    ['half', ['replace', 'look', 'crop', 'delete'], null],
    ['face', ['look', 'delete'], null],
    ['stamp', ['text', 'look', 'delete'], 'Edit text'],
    ['qr', ['text', 'look', 'delete'], 'Edit link'],
    ['piece', ['text', 'look', 'delete'], 'Edit details'],
    ['sticker', ['look', 'delete'], null],
    ['tape', ['look', 'delete'], null],
    ['doodle', ['look', 'delete'], null],
  ])('%s', (name, actions, label) => {
    expect(selectionActions(E[name])).toEqual(actions)
    expect(textLabel(E[name])).toBe(label)
  })
})

describe('keeping the shape', () => {
  it('is offered for what can be stretched, and is no question for the others', () => {
    expect(Object.keys(E).filter((k) => canKeepShape(E[k]))).toEqual(['polaroid', 'photo', 'face', 'stamp', 'sticker', 'tape'])
  })
})

const pg = (id: string, kind: PageKind, elements: Element[] = [], day?: number): Page => ({ id, kind, background: 'lined', elements, ...(day ? { day } : {}) })
function setup(at: Arrangement, elements: Element[], initialSelection: { pageId: string; elId: string | null } | null = null) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const assets: AssetSource = { photoUrl: async () => null as never, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
  const book = { ...newBook('T', 'A'), photos: [{ id: 'a.jpg', relPath: 'a.jpg', size: 1, takenAt: '2024-11-02T08:00:00' }, { id: 'b.jpg', relPath: 'b.jpg', size: 1, takenAt: '2024-11-02T09:00:00' }],
    pages: [pg('p1', 'cover'), pg('p2', 'content', [], 1), pg('p3', 'content', elements, 1), pg('p4', 'back')] }
  const view = (a: Arrangement) => (
    <ArrangementContext.Provider value={a}>
      <BookProvider initial={book} folderKey="k" save={async () => {}}><Probe /><UndoRedo /><Editor assets={assets} scale={2} stickers={[]} initialSpread={1} initialPage={2} initialSelection={initialSelection} /></BookProvider>
    </ArrangementContext.Provider>
  )
  const r = render(view(at))
  const undoSteps = () => { let n = 0; while (api.canUndo) { act(() => api.undo()); n++ } return n }
  return { api: () => api, turn: (a: Arrangement) => r.rerender(view(a)), el: (id = elements[0]?.id) => api.book.pages[2].elements.find((e) => e.id === id) as never as Record<string, unknown>, undoSteps }
}
const tap = (id: string) => {
  const n = document.querySelector(`[data-testid="el"][data-id="${id}"]`)!
  fireEvent.pointerDown(n, { button: 0, pointerId: 1, clientX: 0, clientY: 0 }); fireEvent.pointerUp(n, { pointerId: 1, clientX: 0, clientY: 0 })
}
const bar = () => screen.getByRole('toolbar', { name: 'Selected' })
const press = (name: string) => fireEvent.click(within(bar()).getByRole('button', { name }))
const drawer = () => document.querySelector<HTMLElement>('.tb-drawer')
/** The names of what can be set in `root`. */
const controls = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('input, select, textarea, [role=radiogroup], .tb-editor__actions button')).filter((n) => !n.closest('[role=radiogroup]') || n.matches('[role=radiogroup]'))
  .map((n) => n.getAttribute('aria-label') ?? n.closest('label')?.textContent ?? (n.getAttribute('aria-labelledby') ? document.getElementById(n.getAttribute('aria-labelledby')!)?.textContent : null) ?? n.textContent ?? '')

describe('the bar about the selected thing', () => {
  it('takes the place of the bar until Done', () => {
    setup(PHONE, [E.text])
    tap('text')
    expect(within(bar()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Edit text', 'Look', 'Arrange', 'Delete', 'Done'])
    expect(screen.queryByRole('toolbar', { name: 'Editor' })).toBeNull()
    press('Done')
    expect(screen.queryByRole('toolbar', { name: 'Selected' })).toBeNull()
    expect(document.querySelector('[data-selected]')).toBeNull()
  })
  it('deletes, and replaces a photo', () => {
    const w = setup(PHONE, [E.polaroid, E.text])
    tap('polaroid'); press('Replace')
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Choose a photo' })).getByRole('button', { name: 'b.jpg' }))
    expect(w.el('polaroid').photoId).toBe('b.jpg')
    press('Delete')
    expect(w.el('polaroid')).toBeUndefined()
    expect(screen.getByRole('toolbar', { name: 'Editor' })).toBeTruthy()
  })
  it('has every control of the laptop panel in exactly one drawer', () => {
    for (const name of Object.keys(E)) {
      const w = setup(LAPTOP, [E[name]])
      tap(name)
      const all = controls(screen.getByRole('complementary', { name: 'Inspector' })).filter((c) => !/^(Replace photo|Adjust crop)$/.test(c))
      w.turn(PHONE)
      const found: string[] = []
      for (const b of ['Edit text', 'Caption', 'Edit link', 'Edit details', 'Look']) {
        const button = within(bar()).queryByRole('button', { name: b })
        if (!button) continue
        fireEvent.click(button)
        found.push(...controls(drawer()!))
      }
      expect(found.sort(), name).toEqual(all.sort())
      cleanup()
    }
  })
  it('Crop opens the crop tool at once', () => {
    setup(PHONE, [E.photo]); tap('photo'); press('Crop')
    expect(within(drawer()!).getByTestId('crop-frame')).toBeTruthy()
    expect(drawer()!.dataset.tall).toBe('')
  })
  it('another thing selected keeps its drawer only if it has one', () => {
    setup(PHONE, [E.text, E.stamp, E.tape]); tap('text'); press('Edit text')
    tap('stamp')
    expect(within(drawer()!).getByRole('textbox', { name: 'Stamp lines (one per line)' })).toBeTruthy()
    tap('tape')
    expect(drawer()).toBeNull()
  })
})

describe('keys pressed in a drawer', () => {
  it('are for its controls: they neither delete nor move the selected thing', () => {
    const w = setup(PHONE, [E.photo])
    tap('photo'); press('Look')
    const sepia = within(drawer()!).getByRole('radio', { name: 'Sepia' })
    fireEvent.keyDown(sepia, { key: 'Delete' }); fireEvent.keyDown(sepia, { key: 'Backspace' })
    expect(w.el('photo')).toBeTruthy()
    fireEvent.keyDown(within(drawer()!).getByRole('button', { name: 'Close Look' }), { key: 'ArrowRight' })
    expect((w.el('photo').box as { x: number }).x).toBe(20)
  })
})

describe('typing in the drawer', () => {
  const field = (name = 'Text') => screen.getByRole('textbox', { name }) as HTMLTextAreaElement
  const type = (v: string, name?: string) => fireEvent.change(field(name), { target: { value: v } })

  it('focuses the field and changes the page with each letter, as one undo step however long it takes', () => {
    vi.useFakeTimers()
    const w = setup(PHONE, [E.text])
    tap('text'); press('Edit text')
    expect(document.activeElement).toBe(field())
    type('H'); expect(w.el().text).toBe('H')
    vi.advanceTimersByTime(5000)
    type('Hello'); expect(w.el().text).toBe('Hello')
    act(() => field().blur())
    expect(w.undoSteps()).toBe(1)
    expect(w.el().text).toBe('Before')
  })
  it('a second visit is a step of its own', () => {
    const w = setup(PHONE, [E.text])
    tap('text'); press('Edit text')
    type('One'); act(() => field().blur())
    act(() => field().focus()); type('Two'); act(() => field().blur())
    expect(w.undoSteps()).toBe(2)
  })
  it('Undo pressed with the field still focused takes the words back for good', () => {
    const w = setup(PHONE, [E.text])
    tap('text'); press('Edit text'); type('Hello')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(w.el().text).toBe('Before')
    expect(field().value).toBe('Before')
    act(() => (document.activeElement as HTMLElement).blur())
    expect(w.el().text).toBe('Before')
  })
  it('captions, stamps and travel pieces too', () => {
    const w = setup(PHONE, [E.polaroid, E.stamp, E.piece])
    tap('polaroid'); press('Caption'); type('Hi', 'Caption'); expect(w.el('polaroid').caption).toBe('Hi')
    tap('stamp'); type('A\nB', 'Stamp lines (one per line)'); expect(w.el('stamp').lines).toEqual(['A', 'B'])
    tap('piece'); type('Bus', 'What'); expect((w.el('piece').fields as Record<string, string>).title).toBe('Bus')
  })
  it('a double press opens it instead of typing on the page; on a laptop the page is typed on', () => {
    const dbl = () => fireEvent.doubleClick(document.querySelector('[data-id="text"]')!)
    const w = setup(PHONE, [E.text]); tap('text'); dbl()
    expect(within(drawer()!).getByRole('textbox', { name: 'Text' })).toBeTruthy()
    expect(within(screen.getByTestId('spread')).queryByRole('textbox')).toBeNull()
    w.turn(LAPTOP); dbl()
    expect(within(screen.getByTestId('spread')).getByRole('textbox')).toBeTruthy()
  })
  it('Escape after typing that began on the page gives the focus to what was typed in', () => {
    setup(PHONE, [E.text]); tap('text')
    fireEvent.doubleClick(document.querySelector('[data-id="text"]')!)
    expect(document.activeElement).toBe(field())
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(drawer()).toBeNull()
    expect(document.activeElement).toBe(document.querySelector('[data-id="text"]'))
  })
  it('half-typed words live through a turn of the phone and a change to a laptop, as one step', () => {
    const w = setup(PHONE, [E.text])
    tap('text'); press('Edit text'); type('Hello')
    w.turn(SIDEWAYS)
    expect(field().value).toBe('Hello')
    expect(document.activeElement).toBe(field())
    w.turn(LAPTOP)
    expect(w.el().text).toBe('Hello')
    expect(w.undoSteps()).toBe(1)
  })
  it("and from a laptop's panel to a phone", () => {
    const w = setup(LAPTOP, [E.text])
    tap('text')
    act(() => field().focus()); type('Hello')
    expect(w.el().text).toBe('Before') // the laptop's field waits for the end
    w.turn(PHONE)
    expect(w.el().text).toBe('Hello')
    expect(w.undoSteps()).toBe(1)
  })
})

describe('writing prompts on a phone', () => {
  const answers = (w: ReturnType<typeof setup>) => w.api().book.pages.flatMap((p) => p.elements.filter((e) => e.type === 'text' && e.role === 'prompt-answer')) as Extract<Element, { type: 'text' }>[]
  const start = () => {
    const w = setup(PHONE, [])
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Editor' })).getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'Best thing we ate' }))
    return w
  }
  const field = () => screen.getByRole('textbox', { name: 'Text' })
  it('a prompt opens its answer in the drawer, and what is typed is kept', () => {
    const w = start()
    expect(document.activeElement).toBe(field())
    fireEvent.change(field(), { target: { value: 'Momos' } })
    act(() => field().blur())
    expect(answers(w)[0].text).toBe('Momos')
    expect(w.undoSteps()).toBe(2) // the prompt, the answer
  })
  it('an answer left empty goes', () => {
    const w = start()
    fireEvent.change(field(), { target: { value: 'x' } })
    fireEvent.change(field(), { target: { value: '' } })
    act(() => field().blur())
    expect(answers(w)).toHaveLength(0)
    expect(drawer()).toBeNull()
  })
  it('an answer never written goes when the drawer is closed', () => {
    const w = start()
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(answers(w)).toHaveLength(0)
  })
})
