// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book } from '../../src/core/model'
import { setPrinter } from '../../src/core/printerChoice'
import type { ExportResult } from '../../src/core/pdf/plan'
import { ExportScreen, type RunExport } from '../../src/ui/ExportScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'

afterEach(() => cleanup())

function book(n = 24, trim = { w: 210, h: 297, preset: 'A4' }): Book {
  const b = newBook('Langtang', 'Atish')
  b.trim = trim
  b.pages = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, kind: i === 0 ? 'cover' as const : i === n - 1 ? 'back' as const : 'content' as const, background: 'lined' as const, elements: [] }))
  return b
}
const result = (files: ExportResult['files']): ExportResult => ({ files, missing: [], missingStickers: [], missingLetters: [], target: 'download', downloadName: 'x.zip', ms: 10 })
function setup(b = book(), run: RunExport = vi.fn(async () => result([{ name: 'a.pdf', size: 1, pages: 26 }])), onTrim = vi.fn()) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(<BookProvider initial={b} folderKey="k" save={async () => {}}><Probe /><ExportScreen items={[]} folder={null} folderKey="k" run={run} onTrim={onTrim} /></BookProvider>)
  return { book: () => api.book, undo: () => act(() => api.undo()), run, onTrim }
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
    expect(screen.getByTestId('printer-status').textContent).toBe(' Nothing goes against the rules the app knows')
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
    expect(t.book().printer?.measures).toEqual([{ pages: 28, spineMm: 12.5 }])
    expect(screen.queryByTestId('printer-spine')).toBeNull()
    expect(spine.value).toBe('12.5')
    fireEvent.change(spine, { target: { value: '900' } }); fireEvent.blur(spine)
    expect(t.book().printer?.measures?.[0].spineMm).toBe(12.5)
    fireEvent.change(spine, { target: { value: '' } })
    expect(t.book().printer).not.toHaveProperty('measures')
    expect(screen.getByTestId('export-plan').textContent).toBe('2 files, 28 pages and a cover, 205 × 270 mm + 3 mm bleed, none at the fold')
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
  it('names the printers it can’t serve, with the reason', () => {
    setup()
    expect(card().textContent).toMatch(/Blurb asks for a PDF\/X-3 .*CMYK.*CEWE asks for the old PDF 1\.3/)
  })
})
