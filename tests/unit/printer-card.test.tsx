// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type Element } from '../../src/core/model'
import { setPrinter } from '../../src/core/printerChoice'
import type { ExportResult } from '../../src/core/pdf/plan'
import { ExportScreen, type RunExport } from '../../src/ui/ExportScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

// The export code as the screen loads it, when a test gives it none of its own.
const code = vi.hoisted(() => ({ printer: vi.fn(), usual: vi.fn() }))
vi.mock('../../src/core/pdf/printerPdf', async (original) => ({ ...(await original<object>()), exportForPrinter: code.printer }))
vi.mock('../../src/core/pdf/export', async (original) => ({ ...(await original<object>()), exportAll: code.usual }))
vi.mock('../../src/ui/exportParts', async (original) => ({ ...(await original<object>()), withDeps: (_of: unknown, signal: AbortSignal, make: (deps: object, stop: AbortSignal) => unknown) => make({}, signal) }))

function book(n = 24, trim = { w: 210, h: 297, preset: 'A4' }): Book {
  const b = newBook('Langtang', 'Anita')
  b.trim = trim
  b.pages = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, kind: i === 0 ? 'cover' as const : i === n - 1 ? 'back' as const : 'content' as const, background: 'lined' as const, elements: [] }))
  return b
}
const result = (files: ExportResult['files']): ExportResult => ({ files, missing: [], missingStickers: [], missingLetters: [], target: 'download', downloadName: 'x.zip', ms: 10 })
function setup(b = book(), run: RunExport = vi.fn(async () => result([{ name: 'a.pdf', size: 1, pages: 26 }])), onTrim = vi.fn(), onShow = vi.fn()) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(<BookProvider initial={b} folderKey="k" save={async () => {}}><Probe /><ExportScreen items={[]} folder={null} folderKey="k" run={run} onTrim={onTrim} onShow={onShow} /></BookProvider>)
  return { book: () => api.book, undo: () => act(() => api.undo()), run, onTrim, onShow }
}
const card = () => screen.getByRole('region', { name: 'Where will you print this?' })
const pick = (name: RegExp) => fireEvent.click(within(card()).getByRole('radio', { name }))
const quality = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name })

describe('Where will you print this?', () => {
  it('starts with Another printer, and then the screen is as it was', () => {
    setup()
    expect(within(card()).getByRole<HTMLInputElement>('radio', { name: /Another printer/ }).checked).toBe(true)
    expect(screen.getByRole('region', { name: 'Print shop' })).toBeTruthy()
    expect(screen.getByTestId('export-plan').textContent).toBe('1 PDF, 24 pages each, A4 portrait + 3 mm bleed')
    expect(screen.queryByTestId('printer-status')).toBeNull()
  })
  it('picking a printer is one undo step, changes no page, and shows its rules, their day and links', () => {
    const t = setup(), pages = t.book().pages
    pick(/^Prodigi/)
    expect(t.book().printer).toEqual({ id: 'prodigi', kind: 'softcover', rules: 1 })
    expect(t.book().pages).toBe(pages)
    expect(screen.queryByRole('region', { name: 'Print shop' })).toBeNull()
    expect(screen.getByTestId('printer-status').textContent).toBe(' Nothing the app can check goes against the rules. It can’t meet or check these:')
    expect(screen.getByTestId('printer-cannot').textContent).toMatch(/PDF\/X-4, without see-through parts.*Check before printing/)
    expect(within(card()).getByRole('heading', { name: 'What Prodigi asks for' })).toBeTruthy()
    expect(screen.getByTestId('export-plan').textContent).toBe('1 PDF, 26 pages each, A4 portrait, no bleed')
    const text = card().textContent!
    expect(text).toContain('Rules read on 24 December 2026')
    expect(text).toContain('Check their page before you pay')
    expect(within(card()).getByRole('link', { name: /guide to photo book files/ }).getAttribute('href')).toBe('https://www.prodigi.com/blog/photo-books-technical-guide/')
    for (const a of within(card()).getAllByRole('link')) expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    fireEvent.click(within(card()).getByRole('radio', { name: 'Layflat' }))
    expect(t.book().printer?.kind).toBe('layflat')
    t.undo(); t.undo()
    expect(t.book().printer).toBeUndefined()
  })
  it('a size the printer doesn’t sell goes through the app’s own change of page size', () => {
    const t = setup(book(24, { w: 203.2, h: 203.2, preset: '8in' }))
    pick(/^Prodigi/)
    fireEvent.click(within(card()).getByRole('radio', { name: 'Hardcover' }))
    expect(screen.getByTestId('printer-size').textContent).toContain('isn’t a size Prodigi lists')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sizes Prodigi lists' }).selectedOptions[0].textContent).toBe('21 cm square')
    fireEvent.click(screen.getByRole('button', { name: 'Change page size…' }))
    expect(t.onTrim).toHaveBeenCalledWith({ w: 210, h: 210, preset: 'custom' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Sizes Prodigi lists' }), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change page size…' }))
    expect(t.onTrim).toHaveBeenLastCalledWith({ w: 210, h: 297, preset: 'A4' })
    expect(t.book().trim.preset).toBe('8in')
  })
  it('says beside the button what goes against the rules, and offers print quality; exporting stays possible', async () => {
    const t = setup()
    pick(/^Prodigi/)
    fireEvent.click(quality(/^Screen/))
    expect(screen.getByTestId('export-against').textContent).toBe('1 thing goes against Prodigi’s rules: see the top of this page.')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Export PDFs' }).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Use Print quality' }))
    expect(quality(/^Print \(300/).checked).toBe(true)
    expect(screen.queryByTestId('export-against')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    await waitFor(() => expect(t.run).toHaveBeenCalled())
    expect((await screen.findByTestId('export-result')).textContent).toContain('1 PDF')
  })
  it('WhiteWall: the cover’s measurements are typed per page count, and can be taken away', () => {
    const t = setup(book(28, { w: 205, h: 270, preset: 'custom' }))
    pick(/^WhiteWall/)
    expect(screen.getByTestId('printer-spine').textContent).toContain('only a guess')
    const spine = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Spine width (mm)' })
    fireEvent.change(spine, { target: { value: '12.5' } })
    fireEvent.blur(spine)
    expect(t.book().printer?.measures).toEqual([{ pages: 28, w: 205, h: 270, spineMm: 12.5 }])
    expect(screen.queryByTestId('printer-spine')).toBeNull()
    expect(spine.value).toBe('12.5')
    fireEvent.change(spine, { target: { value: '900' } }); fireEvent.blur(spine)
    expect(t.book().printer?.measures?.[0].spineMm).toBe(12.5)
    fireEvent.change(spine, { target: { value: '' } })
    expect(t.book().printer).not.toHaveProperty('measures')
    expect(screen.getByTestId('export-plan').textContent).toBe('2 files, 28 pages and a cover, 205 × 270 mm + 3 mm bleed, none at the fold')
  })
  it('a size its page doesn’t list passes only when the person says it is from that page', () => {
    const t = setup(setPrinter('whitewall')(book(28, { w: 210, h: 210, preset: 'custom' })))
    expect(screen.getByTestId('printer-size').textContent).toContain('210 × 210 mm, which isn’t a size WhiteWall lists')
    const tick = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'I have seen 210 × 210 mm on WhiteWall’s own page' })
    expect(tick().checked).toBe(false)
    const was = tick()
    fireEvent.click(was)
    expect(t.book().printer?.size).toEqual({ w: 210, h: 210 })
    expect(screen.queryByTestId('printer-size')).toBeNull()
    expect(screen.getByTestId('printer-size-own').textContent).toContain('You said that 210 × 210 mm is from WhiteWall’s own page')
    expect(tick()).toBe(was) // the same box, so the focus stays on it
    expect(tick().checked).toBe(true)
    fireEvent.click(tick())
    expect(screen.getByTestId('printer-size')).toBeTruthy()
    t.undo(); t.undo()
    expect(t.book().printer).not.toHaveProperty('size')
  })
  it('sizes its pages are unclear about are marked', () => {
    setup(setPrinter('prodigi')(book(24, { w: 203.2, h: 203.2, preset: '8in' })))
    const names = within(screen.getByRole('combobox', { name: 'Sizes Prodigi lists' })).getAllByRole('option').map((o) => o.textContent)
    expect(names).toEqual(['A4 portrait', 'A4 landscape', 'A5 portrait', 'A5 landscape (not sure)', '21 cm square (not sure)'])
  })
  it('a picture across the fold: names the pages, offers Layflat, and changes the book only when asked', () => {
    const b = setPrinter('prodigi')(book())
    const half = (id: string, h: 'left' | 'right'): Element => ({ id, type: 'photo', box: { x: h === 'left' ? -3 : -213, y: 20, w: 426, h: 100 }, rotation: 0, photoId: 'p', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', panorama: { id: 'q', half: h } })
    b.pages[5].elements = [half('l', 'left')]; b.pages[6].elements = [half('r', 'right')]
    const t = setup(b), pages = t.book().pages
    const row = screen.getByTestId('printer-fold')
    expect(row.textContent).toMatch(/Put right.*pages 6 and 7.*Back to one page/)
    expect(screen.getByTestId('printer-status').textContent).toBe('1 thing to put right for Prodigi')
    expect(screen.getByTestId('printer-cannot')).toBeTruthy()
    expect(t.book().printer?.kind).toBe('softcover')
    fireEvent.click(within(row).getByRole('button', { name: 'Choose Layflat' }))
    expect(t.book().printer?.kind).toBe('layflat')
    expect(t.book().pages).toBe(pages)
    expect(screen.queryByTestId('printer-fold')).toBeNull()
    expect(document.activeElement).toBe(screen.getByTestId('printer-status'))
  })
  it('after the margin is set, says what is still too near, where, and how to put it right', () => {
    const b = { ...setPrinter('prodigi')(book()), safe: 5, gutterSafe: 5 }
    const near = (id: string, text: string): Element => ({ id, type: 'text', box: { x: 40, y: 6, w: 60, h: 10 }, rotation: 0, text, font: 'caveat', sizePt: 12, color: '#000000', align: 'left' })
    b.pages[2].elements = [near('a', 'Morning tea')]; b.pages[8].elements = [near('b', 'The bridge')]
    const t = setup(b)
    const row = () => screen.getByTestId('printer-edge')
    expect(row().textContent).not.toContain('Rebuild layout')
    fireEvent.click(within(row()).getByRole('button', { name: 'Set the margins to 10 mm' }))
    expect([t.book().safe, t.book().gutterSafe]).toEqual([10, 10])
    expect(within(row()).queryByRole('button', { name: /^Set the/ })).toBeNull()
    const list = within(row()).getByRole('list')
    expect(row().querySelector('details')!.open).toBe(true)
    expect(document.activeElement).toBe(row().querySelector('summary'))
    expect(within(list).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Page 3: “Morning tea”Show', 'Page 9: “The bridge”Show'])
    fireEvent.click(within(list).getByRole('button', { name: 'Show page 9' }))
    expect(t.onShow).toHaveBeenCalledWith(expect.objectContaining({ pageId: 'p8', elId: 'b' }))
    expect(row().textContent).toMatch(/guide lines.*Rebuild layout/)
  })
  it('counts friends’ covers when friends get copies', () => {
    setup({ ...setPrinter('prodigi')(book()), safe: 3, cover: { design: 'kraft' }, crew: [{ id: 'a', name: 'Sita' }] })
    expect(screen.getByTestId('printer-edge').textContent).toContain('Sita\'s cover')
    fireEvent.click(screen.getByRole('checkbox', { name: /^One copy per crew member/ }))
    expect(screen.queryByTestId('printer-edge')).toBeNull()
  })
  it('asks for the spine of each volume', () => {
    setup(setPrinter('whitewall')(book(336, { w: 205, h: 270, preset: 'custom' })))
    expect(screen.getAllByRole('spinbutton', { name: 'Spine width (mm)' })).toHaveLength(1)
    fireEvent.click(within(screen.getByRole('region', { name: 'Volumes' })).getByRole('checkbox', { name: 'Split into' }))
    expect(screen.getAllByRole('spinbutton', { name: 'Spine width (mm)' })).toHaveLength(2)
    expect(screen.getAllByTestId('printer-spine')).toHaveLength(2)
    for (const pages of [168, 172]) expect(screen.getByRole('group', { name: `Cover for ${pages} pages` })).toBeTruthy()
  })
  it('a book too long for the printer can be split into volumes that fit', async () => {
    const t = setup(book(300))
    pick(/^Prodigi/)
    expect(screen.getByTestId('printer-long')).toBeTruthy()
    const volumes = screen.getByRole('region', { name: 'Volumes' })
    expect(volumes.textContent).toContain('Prodigi takes up to 300')
    fireEvent.click(within(volumes).getByRole('checkbox', { name: 'Split into' }))
    expect(screen.queryByTestId('printer-long')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    await waitFor(() => expect(t.run).toHaveBeenCalled())
    expect(vi.mocked(t.run).mock.calls[0][1].volumes).toBe(2)
  })
  it('At home leads to the booklet', () => {
    const t = setup()
    pick(/^At home/)
    expect(t.book().printer).toEqual({ id: 'home' })
    expect(screen.getByRole('region', { name: 'Print shop' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to the booklet' }))
    expect(document.activeElement?.querySelector('.tb-booklet')).toBeTruthy()
  })
  it('a printer the app doesn’t know, and rules that changed, are said', () => {
    const t = setup({ ...book(), printer: { id: 'gone', kind: 'soft', rules: 1 } })
    expect(screen.getByTestId('printer-unknown').textContent).toContain('gone, soft')
    expect(screen.getByRole('region', { name: 'Print shop' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Use Another printer' }))
    expect(t.book().printer).toBeUndefined()
    cleanup()
    const u = setup({ ...setPrinter('prodigi')(book()), printer: { id: 'prodigi', kind: 'softcover', rules: 77 } })
    expect(screen.getByTestId('printer-rules').textContent).toContain('not the ones this book was set up with')
    fireEvent.click(within(card()).getByRole('button', { name: 'OK' }))
    expect(u.book().printer?.rules).toBe(1)
    expect(screen.queryByTestId('printer-rules')).toBeNull()
  })
  it('a file bigger than the printer takes is said when it is made', async () => {
    setup(setPrinter('whitewall')(book(28, { w: 205, h: 270, preset: 'custom' })), vi.fn(async () => result([{ name: 'L - WhiteWall inside.pdf', size: 2e6, pages: 28 }, { name: 'L - WhiteWall cover.pdf', size: 251e6, pages: 1 }])))
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    expect((await screen.findByTestId('export-too-big')).textContent).toContain('L - WhiteWall cover.pdf')
  })
  it.each([['prodigi', 'printer', 'usual'], [null, 'usual', 'printer'], ['home', 'usual', 'printer']] as const)('the files for %s are made by the code for it', async (id, by, not) => {
    code.printer.mockReset(); code.usual.mockReset()
    code[by].mockResolvedValue(result([{ name: 'a.pdf', size: 1, pages: 26 }]))
    render(<BookProvider initial={setPrinter(id)(book())} folderKey="k" save={async () => {}}><ExportScreen items={[]} folder={null} folderKey="k" /></BookProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    await screen.findByTestId('export-result', {}, { timeout: 10_000 }) // a slow computer needs more than the usual second
    expect(code[by]).toHaveBeenCalledOnce()
    expect(code[not]).not.toHaveBeenCalled()
  })
  it('names the printers it can’t serve, with the reason', () => {
    setup()
    expect(card().textContent).toMatch(/Blurb asks for a PDF\/X-3 .*CMYK.*CEWE asks for the old PDF 1\.3/)
  })
})
