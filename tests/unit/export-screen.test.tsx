// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type ExportSettings } from '../../src/core/model'
import { setPrintMargins } from '../../src/core/ops'
import type { ExportProgress, ExportResult } from '../../src/core/pdf/export'
import { ExportScreen, type RunExport } from '../../src/ui/ExportScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'
import type { TripFolder } from '../../src/platform/folder'

afterEach(() => cleanup())

function book(): Book {
  const b = newBook('Langtang', 'Atish')
  b.crew = [{ id: 'a', name: 'Sita' }, { id: 'b', name: 'Ram' }]
  b.pages = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, kind: i ? 'content' as const : 'cover' as const, background: 'lined' as const, elements: [] }))
  return b
}

function setup(run: RunExport, b = book(), persist?: (b: Book) => Promise<'folder' | 'download'>, folder: TripFolder | null = null) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={b} folderKey="k" save={async () => {}} persist={persist}>
      <Probe />
      <ExportScreen items={[]} folder={folder} folderKey="k" run={run} />
    </BookProvider>,
  )
  return { api: () => api }
}

const writable: TripFolder = { name: 'Langtang', canWrite: true, async *list() {}, readText: async () => null, writeFile: async () => {}, getFile: async () => null }

const result: ExportResult = {
  files: [{ name: 'Langtang - Sita.pdf', size: 2_500_000, pages: 8 }, { name: 'Langtang - Ram.pdf', size: 2_400_000, pages: 8 }, { name: 'Langtang.pdf', size: 2_400_000, pages: 8 }],
  missing: ['RAW_0007.DNG'], missingStickers: ['stickers/u1.png'], target: 'download', downloadName: 'Langtang.zip', ms: 4200,
}

describe('ExportScreen', () => {
  it('summarises the files to be made from the settings', () => {
    setup(vi.fn())
    expect(screen.getByTestId('export-plan').textContent).toBe('3 PDFs, 8 pages each, 8 in square + 3 mm bleed')
    fireEvent.click(screen.getByRole('checkbox', { name: /plain copy/i }))
    expect(screen.getByTestId('export-plan').textContent).toBe('2 PDFs, 8 pages each, 8 in square + 3 mm bleed')
    fireEvent.click(screen.getByRole('checkbox', { name: /one copy per crew member/i }))
    expect(screen.getByTestId('export-plan').textContent).toBe('1 PDF, 8 pages each, 8 in square + 3 mm bleed')
  })

  it('edits bleed and safe margins as one undoable change each', () => {
    const { api } = setup(vi.fn())
    fireEvent.change(screen.getByRole('spinbutton', { name: /bleed/i }), { target: { value: '5' } })
    expect(api().book.bleed).toBe(5)
    expect(screen.getByTestId('export-plan').textContent).toContain('+ 5 mm bleed')
    fireEvent.change(screen.getByRole('spinbutton', { name: /gutter/i }), { target: { value: '99' } })
    expect(api().book.gutterSafe).toBe(40) // clamped
    act(() => api().undo())
    expect(api().book.gutterSafe).toBe(15)
  })

  it('runs the export with the chosen settings, shows progress and the result', async () => {
    let finish!: (r: ExportResult) => void
    let report!: (p: ExportProgress) => void
    const run: RunExport = vi.fn((_b, _s: ExportSettings, onProgress) => {
      report = onProgress
      return new Promise<ExportResult>((res) => { finish = res })
    })
    setup(run)
    fireEvent.click(screen.getByRole('radio', { name: /screen/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    expect(run).toHaveBeenCalledTimes(1)
    expect(vi.mocked(run).mock.calls[0][1]).toEqual({ quality: 'screen', coverMode: 'same-pdf', perPerson: true, includePlainCopy: true })
    act(() => report({ done: 10, total: 24, copy: 1, copies: 3, fileName: 'Langtang - Ram.pdf' }))
    const bar = screen.getByRole('progressbar', { name: 'Export progress' })
    expect(bar.getAttribute('aria-valuenow')).toBe('42') // 10 of 24 pages
    expect(bar.getAttribute('aria-valuetext')).toBe('10 of 24 pages')
    expect(screen.getByTestId('export-status').textContent).toContain('Langtang - Ram.pdf (2 of 3)')
    expect(screen.getByRole('button', { name: 'Export PDFs' }).hasAttribute('disabled')).toBe(true)
    await act(async () => finish(result))
    const summary = screen.getByTestId('export-result')
    expect(summary.textContent).toContain('3 PDFs downloaded as Langtang.zip')
    expect(summary.textContent).toContain('Langtang - Sita.pdf')
    expect(summary.textContent).toContain('2.5 MB')
    expect(summary.textContent).toContain('1 photo missing')
    expect(summary.textContent).toContain('RAW_0007.DNG')
    expect(summary.textContent).toContain('1 sticker missing')
    expect(screen.getByTestId('export-missing-sticker').textContent).toBe('stickers/u1.png')
  })

  it('an export into the trip folder also writes travelbook.json there (the spec: on Save and on export)', async () => {
    const persist = vi.fn(async (_b: Book) => 'folder' as const)
    const run: RunExport = vi.fn(async () => ({ ...result, target: 'folder' as const, downloadName: undefined }))
    const { api } = setup(run, book(), persist, writable)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1))
    expect(vi.mocked(persist).mock.calls[0][0]).toBe(api().book)
    await waitFor(() => expect(api().projectState).toBe('saved'))
  })

  it('a downloaded export does not also download travelbook.json', async () => {
    const persist = vi.fn(async (_b: Book) => 'download' as const)
    setup(vi.fn(async () => result), book(), persist)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    await waitFor(() => expect(screen.getByTestId('export-result')).toBeTruthy())
    expect(persist).not.toHaveBeenCalled()
  })

  it('cancel aborts the running export', async () => {
    let signal!: AbortSignal
    const run: RunExport = vi.fn((_b, _s, _p, sig) => {
      signal = sig
      return new Promise<ExportResult>((_res, rej) => sig.addEventListener('abort', () => rej(new DOMException('Export cancelled', 'AbortError'))))
    })
    setup(run)
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(signal.aborted).toBe(true)
    await waitFor(() => expect(screen.getByTestId('export-status').textContent).toBe('Export cancelled.'))
    expect(screen.getByRole('button', { name: 'Export PDFs' }).hasAttribute('disabled')).toBe(false)
  })

  it('shows an indeterminate bar until the first progress arrives', () => {
    setup(vi.fn(() => new Promise<ExportResult>(() => {})))
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    const bar = screen.getByRole('progressbar', { name: 'Export progress' })
    expect(bar.hasAttribute('aria-valuenow')).toBe(false)
    expect(bar.getAttribute('aria-valuetext')).toBe('Loading')
  })

  it('an export error is shown under role="alert" and the button is usable again', async () => {
    setup(vi.fn(async () => { throw new Error('disk full') }))
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Export failed: disk full')
    expect(screen.getByRole('button', { name: 'Export PDFs' }).hasAttribute('disabled')).toBe(false)
  })

  it('without crew, per-person copies are unavailable and the plain copy is made', () => {
    setup(vi.fn(), { ...book(), crew: [] })
    expect((screen.getByRole('checkbox', { name: /one copy per crew member/i }) as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByTestId('export-plan').textContent).toMatch(/^1 PDF,/)
  })
})

describe('ExportScreen name on cover', () => {
  const nameBox = () => screen.getByRole('checkbox', { name: /put each friend's name on their cover/i }) as HTMLInputElement

  it('the name-on-cover checkbox reflects and sets copyNameOnCover', () => {
    const { api } = setup(vi.fn())
    expect(nameBox().checked).toBe(true)
    fireEvent.click(nameBox())
    expect(api().book.copyNameOnCover).toBe(false)
    expect(nameBox().checked).toBe(false)
    fireEvent.click(nameBox())
    expect(nameBox().checked).toBe(true)
  })

  it('it is disabled with no crew and when per-person copies are off', () => {
    setup(vi.fn())
    expect(nameBox().disabled).toBe(false)
    fireEvent.click(screen.getByRole('checkbox', { name: /one copy per crew member/i }))
    expect(nameBox().disabled).toBe(true)
    cleanup()
    setup(vi.fn(), { ...book(), crew: [] })
    expect(nameBox().disabled).toBe(true)
  })
})

describe('setPrintMargins', () => {
  it('clamps to sensible ranges and leaves the book alone when nothing changes', () => {
    const b = book()
    expect(setPrintMargins({ bleed: -2, safe: 50 })(b)).toMatchObject({ bleed: 0, safe: 30, gutterSafe: 15 })
    expect(setPrintMargins({ bleed: 3 })(b)).toBe(b)
  })
})
