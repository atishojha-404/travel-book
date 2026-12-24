// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type HomePrint, type Page } from '../../src/core/model'
import type { ExportProgress, ExportResult } from '../../src/core/pdf/plan'
import type { TripFolder } from '../../src/platform/folder'
import type { RunBooklet } from '../../src/ui/BookletCard'
import { ExportScreen, type RunExport } from '../../src/ui/ExportScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

function book(n: number, homePrint: HomePrint = { paper: 'A4' }): Book {
  const b = newBook('Langtang', 'Atish')
  b.crew = [{ id: 'a', name: 'Sita' }]
  b.pages = Array.from({ length: n }, (_, i): Page => ({ id: `p${i}`, kind: i === 0 ? 'cover' : i === n - 1 ? 'back' : 'content', background: 'plain', day: 1 + Math.floor(i / 8),
    elements: [{ id: `e${i}`, type: 'text', box: { x: 0, y: 0, w: 50, h: 10 }, rotation: 0, text: 'x', font: 'caveat', sizePt: 12, color: '#222222', align: 'left' }] }))
  if (Object.keys(homePrint).length) b.homePrint = homePrint
  return b
}
const result = (more: Partial<ExportResult> = {}): ExportResult => ({ files: [{ name: 'Langtang - booklet.pdf', size: 2_500_000, pages: 10 }], missing: [], missingStickers: [], missingLetters: [], target: 'download', downloadName: 'Langtang - booklet.pdf', ms: 900, ...more })

function setup(b: Book, booklet: RunBooklet = vi.fn(async () => result()), o: { run?: RunExport; folder?: TripFolder; persist?: (b: Book) => Promise<'folder' | 'download'> } = {}) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={b} folderKey="k" save={async () => {}} persist={o.persist}>
      <Probe />
      <ExportScreen items={[]} folder={o.folder ?? null} folderKey="k" run={o.run ?? vi.fn()} booklet={booklet} />
    </BookProvider>,
  )
  return { api: () => api, booklet: vi.mocked(booklet), card: within(screen.getByRole('region', { name: 'Booklet to print at home' })) }
}
const plan = () => screen.getByTestId('booklet-plan').textContent

describe('the booklet card', () => {
  it('says how many sheets, pages and blanks, and how large a page comes out', () => {
    const { card } = setup(book(18))
    expect(plan()).toBe('5 sheets of A4: 20 pages, 2 of them blank. Each page is 142 × 142 mm. Makes 2 copies like this.')
    fireEvent.click(card.getByRole('radio', { name: 'Letter' }))
    expect(plan()).toContain('5 sheets of Letter: 20 pages, 2 of them blank. Each page is 133 × 133 mm (5.3 × 5.3 in).')
    fireEvent.click(screen.getByRole('checkbox', { name: /one copy per crew member/i }))
    expect(plan()).not.toContain('copies')
  })

  it('keeps paper and turning in the book, one undo step each', () => {
    const { api, card } = setup(book(8, {}))
    fireEvent.click(card.getByRole('radio', { name: 'A3' }))
    fireEvent.click(card.getByRole('radio', { name: /One side at a time/ }))
    fireEvent.click(card.getByRole('checkbox', { name: /My printer needs the stack put back/ }))
    expect(api().book.homePrint).toEqual({ paper: 'A3', turn: 'hand', stackAsItLies: true })
    act(() => api().undo())
    expect(api().book.homePrint).toEqual({ paper: 'A3', turn: 'hand' })
    act(() => { api().undo() }); act(() => { api().undo() })
    expect(api().book).not.toHaveProperty('homePrint')
  })

  it('gives the steps for the choice made', () => {
    const { card } = setup(book(8))
    const steps = () => card.getAllByRole('listitem').map((l) => l.textContent).join(' ')
    expect(steps()).toContain('on both sides, with “Flip on short edge”')
    fireEvent.click(card.getByRole('radio', { name: /flip on long edge/ }))
    expect(steps()).toContain('on both sides, with “Flip on long edge”')
    expect(card.queryByRole('checkbox')).toBeNull()
    fireEvent.click(card.getByRole('radio', { name: /One side at a time/ }))
    expect(steps()).toContain('Turn the whole stack over, put it back in the printer and print “2 backs”, just as you did for the test sheets that came out right.')
    expect(card.getByRole('radio', { name: /One side at a time You turn the stack over/ })).toBeTruthy()
    expect(card.getByTestId('booklet-cure').textContent).toContain('Backs printed on top of the fronts? If you turned the stack over, tick')
    fireEvent.click(card.getByRole('checkbox', { name: /My printer needs the stack put back without turning it over/ }))
    expect(steps()).toContain('Put the whole stack back in the printer as it lies, without turning it over, and print “2 backs”, just as you did for the test sheets that came out right.')
    expect(steps()).not.toContain('Turn the whole stack over')
    expect(card.getByRole('radio', { name: /One side at a time You put the stack back as it lies/ })).toBeTruthy()
    expect(card.getByTestId('booklet-cure').textContent).toContain('If you put the stack back as it lay, untick')
  })

  it('warns above 15 sheets and offers several booklets', async () => {
    const { card, booklet } = setup(book(60))
    expect(card.queryByText(/a lot for one fold/)).toBeNull()
    cleanup()
    const thick = setup(book(100), booklet)
    expect(thick.card.getByText(/25 sheets are a lot for one fold/)).toBeTruthy()
    fireEvent.click(thick.card.getByRole('checkbox', { name: 'Split into' }))
    expect(plan()).toMatch(/^\d+ sheets of A4 in 2 booklets: /)
    expect(thick.card.getByText(/^Volume 1 · Days 1–\d+ — \d+ sheets$/)).toBeTruthy()
    fireEvent.click(thick.card.getByRole('button', { name: 'Make booklets' }))
    await screen.findByTestId('booklet-result')
    expect(booklet.mock.calls[0][2].booklets).toBe(2)
    cleanup()
    const more = setup(book(120))
    fireEvent.click(more.card.getByRole('checkbox', { name: 'Split into' }))
    expect(plan()).toContain('in 3 booklets')
    expect(more.card.queryByText(/more than 15/)).toBeNull()
    fireEvent.change(more.card.getByRole('spinbutton', { name: 'Number of booklets' }), { target: { value: '2' } })
    expect(more.card.getAllByText(/more than 15/).length).toBeGreaterThan(0)
  })

  it('makes the booklet with the quality and copies chosen above, with progress, and says what was made', async () => {
    let report!: (p: ExportProgress) => void, end!: (r: ExportResult) => void
    const { booklet, card } = setup(book(20), vi.fn<RunBooklet>((_k, _b, _s, onProgress) => { report = onProgress; return new Promise((ok) => { end = ok }) }))
    fireEvent.click(screen.getByRole('radio', { name: /screen/i }))
    fireEvent.click(card.getByRole('button', { name: 'Make booklets' }))
    expect(booklet.mock.calls[0][0]).toBe('booklet')
    expect(booklet.mock.calls[0][2]).toEqual({ quality: 'screen', perPerson: true, includePlainCopy: true, paper: 'A4', turn: 'short', stackAsItLies: false, booklets: 1 })
    act(() => report({ done: 10, total: 40, copy: 0, copies: 2, fileName: 'x.pdf' }))
    expect(screen.getByRole('progressbar', { name: 'Booklet progress' }).getAttribute('aria-valuenow')).toBe('25')
    // One thing at a time.
    for (const name of ['Export PDFs', 'Make flipbook', 'Make test sheet']) expect(screen.getByRole('button', { name }).hasAttribute('disabled'), name).toBe(true)
    await act(async () => end(result({ missing: ['a.jpg'] })))
    expect(screen.getByTestId('booklet-result').textContent).toContain('1 PDF downloaded as Langtang - booklet.pdf')
    expect(screen.getByTestId('booklet-file').textContent).toContain('5 sheets, 2.5 MB')
    expect(screen.getByTestId('booklet-missing').textContent).toBe('a.jpg')
    expect(screen.queryByTestId('export-result')).toBeNull()
    expect(screen.getByRole('button', { name: 'Export PDFs' }).hasAttribute('disabled')).toBe(false)
  })

  it('makes a test sheet, which is not an export of the book', async () => {
    const persist = vi.fn(async () => 'folder' as const)
    const folder = { name: 'Langtang', canWrite: true } as TripFolder
    const { booklet, card } = setup(book(8), vi.fn(async () => result({ target: 'folder' })), { folder, persist })
    fireEvent.click(card.getByRole('button', { name: 'Make test sheet' }))
    expect((await screen.findByTestId('booklet-result')).textContent).toContain('Test sheet saved to Langtang/exports/')
    expect(booklet.mock.calls[0][0]).toBe('test')
    expect(persist).not.toHaveBeenCalled()
    fireEvent.click(card.getByRole('button', { name: 'Make booklets' }))
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1))
  })

  it('can be cancelled, and says why it failed', async () => {
    const never = vi.fn<RunBooklet>((_k, _b, _s, _p, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(new DOMException('x', 'AbortError')))))
    const { card } = setup(book(8), never)
    fireEvent.click(card.getByRole('button', { name: 'Make booklets' }))
    fireEvent.click(await card.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByTestId('booklet-status').textContent).toBe('Cancelled.'))
    cleanup()
    setup(book(8), vi.fn(async () => { throw new Error('out of memory') })).card.getByRole('button', { name: 'Make test sheet' }).click()
    expect((await screen.findByRole('alert')).textContent).toContain('Making the booklet failed: out of memory')
  })

  it('is off while another export runs, and without pages', () => {
    const { card } = setup(book(8), undefined, { run: vi.fn(() => new Promise<ExportResult>(() => {})) })
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    expect(card.getByRole('button', { name: 'Make booklets' }).hasAttribute('disabled')).toBe(true)
    expect(card.queryByRole('button', { name: 'Cancel' })).toBeNull()
    cleanup()
    expect(setup({ ...book(8), pages: [] }).card.getByRole('button', { name: 'Make booklets' }).hasAttribute('disabled')).toBe(true)
  })
})
