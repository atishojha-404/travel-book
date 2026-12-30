// @vitest-environment happy-dom
// Writing laid out again after a change that is not made on the page: typed in a phone's drawer, or set in other letters.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { addWriting, writingPagesOf } from '../../src/core/prompts'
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
