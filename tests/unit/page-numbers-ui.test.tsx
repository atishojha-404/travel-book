// @vitest-environment happy-dom
// The page numbers on screen: on the editor's pages and in All pages, not in previews, and the tick box in Book style.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pageMark } from '../../src/core/layout/pageNumbers'
import { newBook, type Book, type Element, type Page, type PageKind } from '../../src/core/model'
import { setPageNumbers, updateElement } from '../../src/core/ops'
import { deletePages, movePages } from '../../src/core/pageOrder'
import { PT_TO_MM } from '../../src/core/style'
import { ArrangementContext } from '../../src/ui/arrangement'
import type { AssetSource } from '../../src/ui/assets'
import { CrewScreen } from '../../src/ui/CrewScreen'
import { Editor } from '../../src/ui/Editor/Editor'
import * as drawing from '../../src/ui/render/PageView'
import { FONT_STACK } from '../../src/ui/render/fonts'
import { BookProvider, useBook } from '../../src/ui/useBook'

vi.setConfig({ testTimeout: 20_000 })
vi.mock('../../src/platform/photoColours', () => ({ readPhotoColours: vi.fn(async () => []) }))
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const tape: Element = { id: 't', type: 'tape', color: '#abcdef', rotation: 0, box: { x: 60, y: 60, w: 30, h: 10 } }
const pg = (id: string, kind: PageKind = 'content', elements: Element[] = []): Page => ({ id, kind, background: 'plain', elements })
const SCALE = 2
const bookOf = (on: boolean): Book => {
  const b = { ...newBook('T', 'A'), pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('a', 'content', [tape]), pg('b'), pg('c'), pg('d'), pg('back', 'back')] }
  return on ? setPageNumbers(true)(b) : b
}
const assets: AssetSource = { photoUrl: async () => null, userStickerUrl: async () => null, saveUserSticker: vi.fn() }

function setup({ on = true, spread = 2, crew = false } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(<ArrangementContext.Provider value={{ size: 'wide', sideways: true }}><BookProvider initial={bookOf(on)} folderKey="k" save={async () => {}} keep={async () => ({ stored: true })} newestVersionAt={async () => null}><Probe />
    {crew ? <CrewScreen items={[]} /> : <Editor assets={assets} scale={SCALE} stickers={[]} initialSpread={spread} />}</BookProvider></ArrangementContext.Provider>)
  return { api: () => api }
}
const markIn = (at: globalThis.Element) => at.querySelector<HTMLElement>('[data-testid="page-number"]')
const shown = (id: string) => markIn(screen.getByTestId('spread').querySelector(`[data-page-id="${id}"]`)!)
/** All pages, once every small page is drawn. */
const allDrawn = (n: number) => waitFor(() => expect(within(screen.getByTestId('pages-view')).getAllByTestId('small-page')).toHaveLength(n), { timeout: 5000 })
const openAll = async () => { fireEvent.click(screen.getByRole('button', { name: 'All pages' })); await allDrawn(8) }
/** The numbers of the small pages, in the order of the book. */
const small = () => Array.from(screen.getByTestId('pages-view').querySelectorAll('.tb-pages__tile')).sort((x, y) => +x.getAttribute('data-index')! - +y.getAttribute('data-index')!)
  .map((t) => { expect(within(t as HTMLElement).getByTestId('small-page')).toBeTruthy(); return markIn(t)?.textContent ?? '' }).join(' ')

describe('on the pages of the editor', () => {
  it('stands where the PDF has it, for the eye only', () => {
    const { api } = setup()
    for (const [id, i] of [['a', 3], ['b', 4]] as const) {
      const m = shown(id)!, want = pageMark(api().book, api().book.pages[i], i)!
      expect(m.textContent).toBe(String(i + 1))
      expect(m.getAttribute('aria-hidden')).toBe('true')
      expect(m.closest<HTMLElement>('[style*="pointer-events: none"]')).toBeTruthy()
      expect(parseFloat(m.style.top)).toBeCloseTo(want.box.y * SCALE, 3)
      expect(parseFloat(m.style.fontSize)).toBeCloseTo(want.sizePt * PT_TO_MM * SCALE, 3)
      expect(m.style.fontFamily.replace(/["']/g, '')).toBe(FONT_STACK[want.font].replace(/["']/g, ''))
      expect(m.style.whiteSpace).toBe('nowrap')
      // Held at its outside, so that a browser's rounding of the figures' width moves nothing there.
      const { trim } = api().book
      if (i === 3) { expect(parseFloat(m.style.left)).toBeCloseTo(want.box.x * SCALE, 3); expect(m.style.right).toBe('') }
      else { expect(parseFloat(m.style.right)).toBeCloseTo((trim.w - want.box.x - want.box.w) * SCALE, 3); expect(m.style.left).toBe('') }
    }
  })
  it('none in a book without them, nor on the covers', () => {
    setup({ on: false })
    expect(screen.queryByTestId('page-number')).toBeNull()
    cleanup()
    setup({ spread: 0 })
    expect(screen.queryByTestId('page-number')).toBeNull()
  })
  it('goes when something is moved over the corner, and comes back', () => {
    const { api } = setup()
    const { box } = pageMark(api().book, api().book.pages[3], 3)!
    act(() => api().apply(updateElement('a', 't', { box: { ...tape.box, x: box.x, y: box.y } })))
    expect(shown('a')).toBeNull()
    expect(shown('b')!.textContent).toBe('5')
    act(() => api().undo())
    expect(shown('a')!.textContent).toBe('4')
  })
  it('is dimmed with the paper in "How it will print"', () => {
    const b = bookOf(true)
    const r = render(<drawing.PageView page={b.pages[3]} book={b} scale={2} dim="brightness(0.5)" />)
    expect(markIn(r.container)!.closest('[data-print-dim="paper"]')).toBeTruthy()
  })
})

describe('in All pages', () => {
  it('follows a move, a delete, the tick box and something laid over it', async () => {
    const { api } = setup()
    await openAll()
    expect(small()).toBe(' 2 3 4 5 6 7 ')
    const move = movePages(['a'], 'd')(api().book)
    act(() => api().apply(() => move))
    expect(api().book.pages.map((p) => p.id).join(' ')).toBe('cover crew ded b c a d back')
    expect(small()).toBe(' 2 3 4 5 6 7 ')
    act(() => api().apply(deletePages(['b'])))
    await allDrawn(8)
    expect(small()).toBe(' 2 3 4 5 6 7 ')
    act(() => api().apply(setPageNumbers(false)))
    expect(small().trim()).toBe('')
    act(() => api().apply(setPageNumbers(true)))
    expect(small()).toBe(' 2 3 4 5 6 7 ')
    const at = api().book.pages.findIndex((p) => p.id === 'a'), { box } = pageMark(api().book, api().book.pages[at], at)!
    act(() => api().apply(updateElement('a', 't', { box: { ...tape.box, x: box.x, y: box.y } })))
    expect(small().split(' ')[at]).toBe('')
  })
  it('without numbers, a page that only got another place is not drawn again', async () => {
    const real = drawing.PageView, drawn: string[] = []
    vi.spyOn(drawing, 'PageView').mockImplementation((p) => { if ('data-testid' in p && p['data-testid'] === 'small-page') drawn.push(p.page.id); return real(p) })
    for (const on of [false, true]) {
      const { api } = setup({ on })
      await openAll()
      drawn.length = 0
      act(() => api().apply(movePages(['a'], 'd')))
      expect([...new Set(drawn)].sort().join(' ')).toBe(on ? 'a b c' : '')
      cleanup()
    }
  })
})

describe('previews have none', () => {
  it('on the Crew screen', () => {
    setup({ crew: true })
    expect(screen.getByTestId('crew-preview')).toBeTruthy()
    expect(screen.queryByTestId('page-number')).toBeNull()
  })
  it('in Book style, though the pages there are the book’s own', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Book style' }))
    const panel = screen.getByRole('dialog', { name: 'Book style' })
    expect(within(panel).getAllByTestId('style-preview')).toHaveLength(8)
    expect(within(panel).queryByTestId('page-number')).toBeNull()
    expect(shown('a')).toBeTruthy()
  })
})

describe('the tick box in Book style', () => {
  it('after the day headings, with its hint, one undo step each way', () => {
    const { api } = setup({ on: false })
    const before = api().book
    fireEvent.click(screen.getByRole('button', { name: 'Book style' }))
    const panel = screen.getByRole('dialog', { name: 'Book style' })
    const names = within(panel).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(names.slice(names.indexOf('Day headings'))).toEqual(['Day headings', 'Page numbers', 'Looks'])
    const box = within(panel).getByRole('checkbox', { name: 'Show page numbers' }) as HTMLInputElement
    expect(document.getElementById(box.getAttribute('aria-describedby')!)!.textContent).toBe('In the bottom outside corner. Left off the covers, and where something lies there.')
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(box.checked).toBe(true)
    expect(api().book.pageNumbers).toBe(true)
    expect(shown('a')!.textContent).toBe('4')
    fireEvent.click(box)
    expect('pageNumbers' in api().book).toBe(false)
    act(() => api().undo())
    expect(box.checked).toBe(true)
    act(() => api().undo())
    expect(api().book).toBe(before)
    expect(api().canUndo).toBe(false)
  })
})
