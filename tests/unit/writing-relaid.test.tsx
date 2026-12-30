// @vitest-environment happy-dom
// Writing laid out again after a change that is not made on the page: typed in a phone's drawer, or set in other letters.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { addWriting, findElement, writingPagesOf, writtenAnswers } from '../../src/core/prompts'
import { pageSide } from '../../src/core/layout/spreads'
import { safeBox } from '../../src/core/units'
import { guess } from '../../src/core/writingFit'
import { ArrangementContext, type Arrangement } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { Editor } from '../../src/ui/Editor/Editor'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(cleanup)
type TextEl = Extract<Element, { type: 'text' }>
const PHONE: Arrangement = { size: 'small', sideways: false }, LAPTOP: Arrangement = { size: 'wide', sideways: true }
const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }
const pg = (id: string, kind: Page['kind'], day?: number): Page => ({ id, kind, background: 'plain', elements: [], ...(day ? { day } : {}) })
const empty = (): Book => ({ ...newBook('Nepal', 'Anita'), pages: [pg('cover', 'cover'), pg('d1', 'content', 1), pg('n1', 'notes'), pg('back', 'back')] })
const SAY = 'We left the village before the sun was up and walked slowly down to the river, where the first of many long bridges swung in the wind. '
const say = (n: number) => SAY.repeat(Math.ceil(n / SAY.length)).slice(0, n).trim()
const texts = (p: Page) => p.elements.filter((e): e is TextEl => e.type === 'text').sort((a, b) => a.box.y - b.box.y)

/** Each text has the height its words take, none lies over another, and all are in the safe area. */
function wellLaid(b: Book) {
  const m = guess(b)
  for (const p of writingPagesOf(b, 1)) {
    const s = safeBox(b, pageSide(b.pages.indexOf(p)))
    let y = s.y - 1e-6
    for (const e of texts(p)) {
      expect(e.box.h).toBeCloseTo(m.lines(e.text, e, e.sizePt, e.box.w) * e.sizePt * (25.4 / 72) * m.lineHeight!)
      expect(e.box.y).toBeGreaterThanOrEqual(y)
      y = e.box.y + e.box.h - 1e-6
    }
    expect(y).toBeLessThanOrEqual(s.y + s.h + 1e-6)
  }
}
function setup(book: Book, at: Arrangement, pick?: (e: TextEl) => boolean) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  const page = writingPagesOf(book, 1)[0], el = pick && texts(page).find(pick)!
  render(
    <ArrangementContext.Provider value={at}>
      <BookProvider initial={book} folderKey="k" save={async () => {}}><Probe />
        <Editor assets={assets} scale={2} stickers={[]} initialSpread={(book.pages.indexOf(page) + 1) >> 1} initialPage={book.pages.indexOf(page)} initialSelection={el ? { pageId: page.id, elId: el.id } : null} />
      </BookProvider>
    </ArrangementContext.Provider>,
  )
  return { book: () => api.book, undo: () => act(() => api.undo()), canUndo: () => api.canUndo }
}

describe('typing in the Edit text drawer of a phone', () => {
  it('lays the page out once the drawer closes, as one undo step', () => {
    const b = addWriting([{ day: 1, line: 'Morning', text: 'Eggs.' }, { day: 1, line: 'The evening', text: 'We slept.' }])(empty())
    const s = setup(b, PHONE, (e) => e.text === 'Eggs.')
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Selected' })).getByRole('button', { name: 'Edit text' }))
    const field = screen.getByRole('textbox', { name: 'Text' })
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: 'Eggs and' } })
    fireEvent.change(field, { target: { value: say(700) } })
    fireEvent.blur(field)
    wellLaid(s.book())
    expect(texts(writingPagesOf(s.book(), 1)[0]).map((e) => e.text)).toEqual(['Morning', say(700), 'The evening', 'We slept.'])
    s.undo()
    expect(s.canUndo()).toBe(false)
    expect(s.book().pages).toEqual(b.pages)
  })
})

describe('leaving an answer as it was', () => {
  it('moves nothing and is no undo step', () => {
    const b = addWriting([{ day: 1, line: '', text: say(3300) }, { day: 1, line: '', text: say(1500) }])(empty())
    const s = setup(b, LAPTOP)
    const el = document.querySelector<HTMLElement>(`[data-id="${texts(writingPagesOf(b, 1)[0])[0].id}"]`)!
    fireEvent.doubleClick(el)
    fireEvent.blur(within(el).getByRole('textbox'))
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })
})

describe('another book style', () => {
  const long = () => addWriting([{ day: 1, line: 'The whole day', text: Array.from({ length: 14 }, (_, i) => `P${i}. ${say(500 + 40 * i)}`).join('\n\n') }])(empty())
  const words = (b: Book) => writingPagesOf(b, 1).flatMap(texts).map((e) => e.text).join(' ').split(/\s+/)
  it('lays the full pages out in its letters, in the same undo step', () => {
    for (const [name, theme] of [['Minimal', 'minimal'], ['Vintage', 'vintage'], ['Scrapbook', 'scrapbook']]) {
      const b = long(), s = setup(b, LAPTOP)
      fireEvent.click(screen.getByRole('button', { name: 'Book style' }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Book style' })).getByRole('button', { name }))
      expect(s.book().theme).toBe(theme)
      wellLaid(s.book())
      expect(words(s.book())).toEqual(words(b))
      expect(s.book().pages.length % 4).toBe(0)
      s.undo()
      expect(s.canUndo()).toBe(false)
      expect(s.book().pages).toEqual(b.pages)
      cleanup()
    }
  })
  it('leaves a page alone where the writing was moved by hand', () => {
    const b = addWriting([{ day: 1, line: 'One', text: 'Eggs.' }])(empty())
    const moved = { ...b, pages: b.pages.map((p) => ({ ...p, elements: p.elements.map((e) => ({ ...e, box: { ...e.box, y: e.box.y + 40 } })) })) }
    const s = setup(moved, LAPTOP)
    fireEvent.click(screen.getByRole('button', { name: 'Book style' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Book style' })).getByRole('button', { name: 'Vintage' }))
    expect(texts(writingPagesOf(s.book(), 1)[0]).map((e) => e.box)).toEqual(texts(writingPagesOf(moved, 1)[0]).map((e) => e.box))
  })
})

describe('other letters for one answer', () => {
  const inspector = () => within(screen.getByRole('complementary', { name: 'Inspector' }))
  const full = () => addWriting([{ day: 1, line: 'Day one', text: say(9000) }])(empty())
  it.each<[string, () => void, Partial<TextEl>]>([
    ['bold', () => fireEvent.click(inspector().getByRole('button', { name: 'Bold' })), { bold: true }],
    ['another font', () => fireEvent.change(inspector().getByRole('combobox', { name: 'Font' }), { target: { value: 'special-elite' } }), { font: 'special-elite' }],
    ['a size, which is kept', () => { const f = inspector().getByRole('spinbutton', { name: 'Size (pt)' }); fireEvent.change(f, { target: { value: '16' } }); fireEvent.blur(f) }, { sizePt: 16 }],
  ])('%s: the page is laid out again', (_, choose, got) => {
    const s = setup(full(), LAPTOP, (e) => e.role === 'prompt-answer')
    choose()
    expect(texts(writingPagesOf(s.book(), 1)[0])[1]).toMatchObject(got)
    wellLaid(s.book())
    s.undo()
    expect(s.canUndo()).toBe(false)
  })
})

describe('other letters while the words are being typed', () => {
  const inspector = () => within(screen.getByRole('complementary', { name: 'Inspector' }))
  const box = (id: string) => document.querySelector<HTMLElement>(`[data-id="${id}"]`)!
  const bold = (on: Element | HTMLElement | Window = window) => fireEvent.keyDown(on as HTMLElement, { key: 'b', code: 'KeyB', ctrlKey: true })
  const words = (b: Book) => writtenAnswers(b, 1).join(' ').split(/\s+/)
  const answers = (b: Book) => writingPagesOf(b, 1).flatMap(texts).filter((e) => e.role === 'prompt-answer')
  const numbered = (n: number) => Array.from({ length: n }, (_, i) => `river${i}`).join(' ')
  /** Two answers on a page that the second fills to the foot at the smallest size, so that bold takes it to the next page. */
  function nearlyFull(): Book {
    const make = (n: number) => addWriting([{ day: 1, line: 'One', text: 'Eggs first.' }, { day: 1, line: 'Two', text: numbered(n) }])(empty())
    let n = 100
    while (writingPagesOf(make(n + 1), 1).length === 1) n++
    return make(n)
  }
  const LONG = () => addWriting([{ day: 1, line: 'Day one', text: numbered(1500) }])(empty())

  it('on the page: the box stays with what was typed, and all is laid out at the end, as one undo step', () => {
    const b = nearlyFull(), el = answers(b)[1], s = setup(b, LAPTOP, (e) => e.id === el.id)
    fireEvent.doubleClick(box(el.id))
    const field = within(box(el.id)).getByRole('textbox')
    fireEvent.change(field, { target: { value: `${el.text} MYNEWWORDS and yet more of them ${say(1500)}` } })
    bold(field)
    expect(answers(s.book())[1]).toMatchObject({ id: el.id, bold: true })
    expect(within(box(el.id)).getByRole('textbox')).toBe(field)
    fireEvent.blur(field)
    expect(words(s.book())).toContain('MYNEWWORDS')
    expect(findElement(s.book(), el.id)!.pageId).not.toBe(findElement(b, el.id)!.pageId)
    wellLaid(s.book())
    s.undo()
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it('on the page with nothing typed: no word comes twice', () => {
    const b = LONG(), el = answers(b)[0], s = setup(b, LAPTOP, (e) => e.id === el.id)
    fireEvent.doubleClick(box(el.id))
    const field = within(box(el.id)).getByRole('textbox')
    bold(field)
    expect(writingPagesOf(s.book(), 1)[1]).toBe(writingPagesOf(b, 1)[1])
    fireEvent.blur(field)
    expect(words(s.book())).toEqual(words(b))
    expect(answers(s.book())[0].text.length).toBeLessThan(el.text.length)
    wellLaid(s.book())
    s.undo()
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it('on the page, bold and back again is no undo step', () => {
    const b = LONG(), el = answers(b)[0], s = setup(b, LAPTOP, (e) => e.id === el.id)
    fireEvent.doubleClick(box(el.id))
    const field = within(box(el.id)).getByRole('textbox')
    bold(field); bold(field)
    fireEvent.blur(field)
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it('in the faint line over an answer: what was typed is kept', () => {
    const b = nearlyFull(), el = writingPagesOf(b, 1).flatMap(texts).find((e) => e.text === 'Two')!, s = setup(b, LAPTOP, (e) => e.id === el.id)
    fireEvent.doubleClick(box(el.id))
    const field = within(box(el.id)).getByRole('textbox')
    fireEvent.change(field, { target: { value: `Two and ${say(200)}` } })
    bold(field)
    fireEvent.blur(field)
    expect(writingPagesOf(s.book(), 1).flatMap(texts).find((e) => e.id === el.id)).toMatchObject({ text: `Two and ${say(200)}`, bold: true })
    s.undo()
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it('in the panel: the same', () => {
    const b = nearlyFull(), el = answers(b)[1], s = setup(b, LAPTOP, (e) => e.id === el.id)
    const field = inspector().getByRole('textbox', { name: 'Text' })
    act(() => field.focus())
    fireEvent.change(field, { target: { value: `${el.text} MYNEWWORDS and yet more of them` } })
    bold(field)
    expect(findElement(s.book(), el.id)).toEqual(findElement(b, el.id))
    act(() => field.blur())
    expect(words(s.book())).toContain('MYNEWWORDS')
    wellLaid(s.book())
    s.undo()
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it('in the panel with nothing typed, bold is laid out when the field is left', () => {
    const b = LONG(), el = answers(b)[0], s = setup(b, LAPTOP, (e) => e.id === el.id)
    const field = inspector().getByRole('textbox', { name: 'Text' })
    act(() => field.focus())
    bold(field)
    expect(answers(s.book())[0].text).toBe(el.text)
    act(() => field.blur())
    expect(words(s.book())).toEqual(words(b))
    expect(field).toHaveProperty('value', answers(s.book())[0].text)
    wellLaid(s.book())
    s.undo()
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it('in the panel, Ctrl + Enter lays out and the field goes on with the words of this page', () => {
    const b = LONG(), el = answers(b)[0], s = setup(b, LAPTOP, (e) => e.id === el.id)
    const field = inspector().getByRole('textbox', { name: 'Text' })
    act(() => field.focus())
    fireEvent.change(field, { target: { value: `NEW ${numbered(60)} ${el.text}` } })
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true })
    expect(field).toHaveProperty('value', answers(s.book())[0].text)
    fireEvent.change(field, { target: { value: `NEWER ${answers(s.book())[0].text}` } })
    act(() => field.blur())
    expect(words(s.book())).toEqual(['NEWER', 'NEW', ...numbered(60).split(' '), ...words(b)])
  })

  it.each([['', false], [' and closed', true]])('in the drawer of a phone, typed before and after%s: one undo step', (_, close) => {
    const b = nearlyFull(), el = answers(b)[1], s = setup(b, PHONE, (e) => e.id === el.id)
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Selected' })).getByRole('button', { name: 'Edit text' }))
    const field = screen.getByRole('textbox', { name: 'Text' })
    act(() => field.focus())
    fireEvent.change(field, { target: { value: `${el.text} MYNEW` } })
    bold(field)
    fireEvent.change(field, { target: { value: `${el.text} MYNEWWORDS` } })
    expect(findElement(s.book(), el.id)).toEqual(findElement(b, el.id))
    if (close) fireEvent.click(document.querySelector('.tb-drawer button[aria-label^="Close"]')!)
    else act(() => field.blur())
    expect(words(s.book())).toEqual([...words(b), 'MYNEWWORDS'])
    expect(answers(s.book()).find((e) => e.id === el.id)).toMatchObject({ bold: true })
    wellLaid(s.book())
    s.undo()
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it('in the drawer, words typed and taken back are nothing typed', () => {
    const b = LONG(), el = answers(b)[0], s = setup(b, PHONE, (e) => e.id === el.id)
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Selected' })).getByRole('button', { name: 'Edit text' }))
    const field = screen.getByRole('textbox', { name: 'Text' })
    act(() => field.focus())
    fireEvent.change(field, { target: { value: `${el.text}x` } })
    fireEvent.change(field, { target: { value: el.text } })
    act(() => field.blur())
    expect(s.canUndo()).toBe(false)
    expect(s.book()).toBe(b)
  })

  it.each<[string, () => void]>([
    ['Bold', () => fireEvent.click(inspector().getByRole('button', { name: 'Bold' }))],
    ['Ctrl + B', () => bold()],
    ['a font', () => fireEvent.change(inspector().getByRole('combobox', { name: 'Font' }), { target: { value: 'special-elite' } })],
    ['a size', () => { const f = inspector().getByRole('spinbutton', { name: 'Size (pt)' }); fireEvent.change(f, { target: { value: '18' } }); fireEvent.blur(f) }],
  ])('%s that moves the answer to another page keeps it selected', (_, change) => {
    const b = nearlyFull(), el = answers(b)[1], s = setup(b, LAPTOP, (e) => e.id === el.id)
    change()
    expect(findElement(s.book(), el.id)!.pageId).not.toBe(findElement(b, el.id)!.pageId)
    expect(inspector().getByRole('textbox', { name: 'Text' })).toHaveProperty('value', answers(s.book()).find((e) => e.id === el.id)!.text)
  })
})

describe('a book with no room for more pages', () => {
  /** As many pages as a saved book can have, two of them full of writing. */
  function largest(): Book {
    const make = (n: number) => addWriting([{ day: 1, line: 'Day one', text: say(n) }])(empty())
    let n = 8000
    while (writingPagesOf(make(n), 1).length > 2) n -= 50
    const b = make(n), back = b.pages.at(-1)!
    const pages = b.pages.slice(0, -1)
    while (pages.length < 1999) pages.push(pg(`x${pages.length}`, 'content', 2))
    return { ...b, pages: [...pages, back] }
  }
  const SAID = 'The book would get more than 2,000 pages, so nothing was changed.'
  it('leaves a size and a style that would need more as they were, and says so', () => {
    const b = largest(), s = setup(b, LAPTOP, (e) => e.role === 'prompt-answer')
    const f = within(screen.getByRole('complementary', { name: 'Inspector' })).getByRole('spinbutton', { name: 'Size (pt)' })
    fireEvent.change(f, { target: { value: '60' } }); fireEvent.blur(f)
    expect(s.book()).toBe(b)
    expect(screen.getByTestId('editor-said').textContent).toBe(SAID)
    fireEvent.click(screen.getByRole('button', { name: 'Book style' }))
    const panel = within(screen.getByRole('dialog', { name: 'Book style' }))
    fireEvent.click(panel.getByRole('button', { name: 'Vintage' }))
    expect(s.book()).toBe(b)
    expect(panel.getByText(SAID).getAttribute('role')).toBe('status')
    expect(s.canUndo()).toBe(false)
  }, 60_000)
})
