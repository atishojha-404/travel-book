// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBook, type Book, type ExportSettings } from '../../src/core/model'
import { setPrintMargins, setPrintShop } from '../../src/core/ops'
import type { ExportProgress, ExportResult } from '../../src/core/pdf/export'
import { pagesForCopy } from '../../src/core/pdf/plan'
import { spineWidthMm } from '../../src/core/pdf/printShop'
import { volumeLabel, volumePages } from '../../src/core/pdf/volumes'
import { ExportScreen, type RunExport, type RunShare } from '../../src/ui/ExportScreen'
import { BookProvider, useBook } from '../../src/ui/useBook'
import type { TripFolder } from '../../src/platform/folder'
import type { ShareResult } from '../../src/platform/share'

afterEach(() => cleanup())

function book(): Book {
  const b = newBook('Langtang', 'Anita')
  b.crew = [{ id: 'a', name: 'Sita' }, { id: 'b', name: 'Ram' }]
  b.pages = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, kind: i ? 'content' as const : 'cover' as const, background: 'lined' as const, elements: [] }))
  return b
}

function setup(run: RunExport, b = book(), persist?: (b: Book) => Promise<'folder' | 'download'>, folder: TripFolder | null = null, share?: RunShare) {
  let api!: ReturnType<typeof useBook>
  function Probe() { api = useBook(); return null }
  render(
    <BookProvider initial={b} folderKey="k" save={async () => {}} persist={persist}>
      <Probe />
      <ExportScreen items={[]} folder={folder} folderKey="k" run={run} share={share} />
    </BookProvider>,
  )
  return { api: () => api }
}

const writable: TripFolder = { name: 'Langtang', canWrite: true, listVersionFiles: async () => [], removeVersionFile: async () => {},  async *list() {}, readText: async () => null, writeFile: async () => {}, getFile: async () => null }

const result: ExportResult = {
  files: [{ name: 'Langtang - Sita.pdf', size: 2_500_000, pages: 8 }, { name: 'Langtang - Ram.pdf', size: 2_400_000, pages: 8 }, { name: 'Langtang.pdf', size: 2_400_000, pages: 8 }],
  missing: ['RAW_0007.DNG'], missingStickers: ['stickers/u1.png'], missingLetters: ['𓀀 Asha'], target: 'download', downloadName: 'Langtang.zip', ms: 4200,
}

describe('exporting a trip kept in the browser', () => {
  const device: TripFolder = { ...writable, canWrite: false, device: 'id' }
  const go = () => fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
  const answers = (body: string) => vi.stubGlobal('fetch', async () => new Response(body))
  beforeEach(() => answers('travel-book-offline|'))
  afterEach(() => vi.unstubAllGlobals())
  it('that lacks a part where a login page answers for everything says what is so without internet', async () => {
    answers('<h1>Welcome to the hotel</h1>')
    setup(vi.fn(async () => { throw new TypeError('Failed to fetch dynamically imported module: https://x/a.js') }), book(), undefined, device); go()
    expect((await screen.findByRole('alert')).textContent).toBe('This part of the app needs internet. Your book is safe: keep this window open, and try again when you are connected.')
  })
  it('is cancelled at once, even while it is found out why it failed', async () => {
    let end!: () => void
    const asked = vi.fn(() => new Promise<Response>((_, no) => { end = () => no(new TypeError('Failed to fetch')) })); vi.stubGlobal('fetch', asked)
    const lacks = vi.fn(async () => { throw new TypeError('Failed to fetch dynamically imported module: https://x/a.js') })
    setup(lacks, book(), undefined, device, lacks)
    for (const name of ['Export PDFs', 'Make flipbook']) {
      asked.mockClear(); fireEvent.click(screen.getByRole('button', { name })); await waitFor(() => expect(asked).toHaveBeenCalled())
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' }), name).toBeNull(), { timeout: 500 })
      end(); await new Promise((ok) => setTimeout(ok, 20)); expect(screen.queryByText(/needs internet|newer version/), name).toBeNull()
    }
  })
  it('that lacks a part of the app says to load the page anew, in every browser\'s words', async () => {
    for (const why of ['Failed to fetch dynamically imported module: https://x/assets/export-1.js', 'error loading dynamically imported module: https://x/assets/export-1.js', 'Importing a module script failed.']) {
      setup(vi.fn(async () => { throw new TypeError(why) }), book(), undefined, device); go()
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toBe('A newer version of the app is out. Your book is safe: reload the page, then export again.')
      cleanup()
    }
  })
  it('that lacks a part without internet never says to load the page anew', async () => {
    const offline = 'This part of the app needs internet. Your book is safe: keep this window open, and try again when you are connected.'
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      for (const why of ['Failed to fetch dynamically imported module: https://x/a.js', 'Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'Could not load the export worker']) {
        setup(vi.fn(async () => { throw new TypeError(why) }), book(), undefined, device, vi.fn(async () => { throw new TypeError(why) })); go()
        expect((await screen.findByRole('alert')).textContent, why).toBe(offline)
        for (const b of ['Make flipbook', 'Make spread images']) { fireEvent.click(screen.getByRole('button', { name: b })); await waitFor(() => expect(screen.getByTestId('share-notice').textContent).toBe(offline)) }
        cleanup()
      }
    } finally { Reflect.deleteProperty(navigator, 'onLine') }
  })
  it('that fails says that the book is safe, and what may work', async () => {
    const fails = () => vi.fn(async () => { throw new Error('out of memory') })
    setup(fails(), book(), undefined, device); go()
    expect((await screen.findByRole('alert')).textContent).toContain('Your book is safe. The Screen quality takes less')
    cleanup(); setup(fails()); go()
    expect((await screen.findByRole('alert')).textContent).not.toContain('Your book is safe')
  })
  it('keeps the screen on while it runs, and no longer', async () => {
    const release = vi.fn(async () => {}), request = vi.fn(async () => ({ release }))
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
    try {
      let end!: (r: ExportResult) => void
      setup(vi.fn(() => new Promise<ExportResult>((ok) => { end = ok })), book(), undefined, device); go()
      await waitFor(() => expect(request).toHaveBeenCalled()); expect(release).not.toHaveBeenCalled()
      await act(async () => { end(result) })
      await waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    } finally { Reflect.deleteProperty(navigator, 'wakeLock') }
  })
})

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
    expect(summary.textContent).toContain('Some letters can\'t be printed: 𓀀 Asha')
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

describe('Print shop group', () => {
  const longBook = (n: number): Book => ({
    ...book(),
    pages: Array.from({ length: n }, (_, i) => ({ id: `q${i}`, kind: i === 0 ? 'cover' as const : i === n - 1 ? 'back' as const : 'content' as const, background: 'lined' as const, elements: [] })),
  })
  const separate = () => fireEvent.click(screen.getByRole('radio', { name: 'Separate cover for a print shop' }))
  const lastSettings = (run: RunExport) => vi.mocked(run).mock.calls.at(-1)![1]

  it('exports the cover inside the book by default, with no volumes', async () => {
    const run: RunExport = vi.fn(async () => result)
    setup(run)
    expect((screen.getByRole('radio', { name: 'Inside the book' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('radio', { name: 'Softcover' })).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    expect(lastSettings(run).coverMode).toBe('same-pdf')
    expect(lastSettings(run).volumes).toBeUndefined()
  })

  it('a separate cover shows the binding and spine controls and is sent as coverMode', async () => {
    const run: RunExport = vi.fn(async () => result)
    setup(run)
    separate()
    expect(screen.getByRole('radio', { name: 'Softcover' })).toBeTruthy()
    expect(screen.getByRole('spinbutton', { name: 'Spine width (mm)' })).toBeTruthy()
    expect(screen.getByTestId('export-plan').textContent).toMatch(/^6 files/)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    expect(lastSettings(run).coverMode).toBe('separate')
  })

  it('hardcover is saved on the book and brings the wrap input and the shop-differences note', () => {
    const { api } = setup(vi.fn())
    separate()
    expect(screen.queryByRole('spinbutton', { name: 'Wrap edge (mm)' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Hardcover' }))
    expect(api().book.printShop?.binding).toBe('hardcover')
    expect(screen.getByRole('spinbutton', { name: 'Wrap edge (mm)' })).toBeTruthy()
    expect(screen.getByText("Hardcover shops differ: check the spine and wrap against your shop's template.")).toBeTruthy()
  })

  it('a typed spine width is saved, marked as yours, and the worked-out one comes back', () => {
    const { api } = setup(vi.fn())
    separate()
    expect(screen.queryByRole('button', { name: 'Use the worked-out width' })).toBeNull()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Spine width (mm)' }), { target: { value: '9.5' } })
    expect(api().book.printShop?.spineMm).toBe(9.5)
    expect(screen.getByText('your value')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Use the worked-out width' }))
    expect(api().book.printShop?.spineMm).toBeUndefined()
    expect(screen.queryByText('your value')).toBeNull()
  })

  it('a thin book says there is no title on the spine', () => {
    setup(vi.fn(), longBook(24))
    separate()
    expect(screen.getByText('No title on the spine: 80 pages or fewer')).toBeTruthy()
  })

  it('warns when the book is over the shop limit and splits into volumes', async () => {
    const run: RunExport = vi.fn(async () => result)
    const { api } = setup(run, longBook(40))
    act(() => api().apply(setPrintShop({ maxPages: 24 })))
    expect(screen.getByText('This book has 40 pages; your shop takes up to 24')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /split into/i }))
    expect((screen.getByRole('spinbutton', { name: 'Number of volumes' }) as HTMLInputElement).value).toBe('2')
    expect(screen.getByText(/^Volume 1/)).toBeTruthy()
    expect(screen.getByText(/^Volume 2/)).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    expect(lastSettings(run).volumes).toBe(2)
  })

  it('shows the page count and edits the most pages the shop takes', () => {
    const { api } = setup(vi.fn())
    expect(screen.getByText('8 pages')).toBeTruthy()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Most pages your shop takes' }), { target: { value: '300' } })
    expect(api().book.printShop?.maxPages).toBe(300)
  })

  it('disables every print-shop control while exporting', () => {
    setup(() => new Promise<ExportResult>(() => {}))
    separate()
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    for (const name of ['Softcover', 'Hardcover', 'Inside the book']) expect(screen.getByRole('radio', { name }).closest('fieldset')!.disabled).toBe(true)
  })

  it('the result says what the files are in separate mode, and keeps its wording inside the book', async () => {
    const six: ExportResult = { ...result, files: Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.pdf`, size: 1, pages: 8 })) }
    setup(vi.fn(async () => six))
    separate()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    expect(screen.getByTestId('export-result').textContent).toContain('6 files: inside and cover for each of 3 copies, downloaded as Langtang.zip')
    cleanup()

    setup(vi.fn(async () => result))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    expect(screen.getByTestId('export-result').textContent).toContain('3 PDFs downloaded as Langtang.zip')
  })

  it('with volumes, the result says inside and cover for each volume of each copy', async () => {
    const twelve: ExportResult = { ...result, files: Array.from({ length: 12 }, (_, i) => ({ name: `f${i}.pdf`, size: 1, pages: 8 })) }
    const { api } = setup(vi.fn(async () => twelve), longBook(40))
    act(() => api().apply(setPrintShop({ maxPages: 24 })))
    separate()
    fireEvent.click(screen.getByRole('checkbox', { name: /split into/i }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' })) })
    expect(screen.getByTestId('export-result').textContent).toContain('12 files: inside and cover for each volume of 3 copies, downloaded as Langtang.zip')
  })

  it('with volumes, each volume shows its own worked-out spine', () => {
    const b = longBook(40)
    const { api } = setup(vi.fn(), b)
    act(() => api().apply(setPrintShop({ maxPages: 24 })))
    separate()
    fireEvent.click(screen.getByRole('checkbox', { name: /split into/i }))
    const vols = volumePages(api().book, pagesForCopy(api().book, null), 2)
    vols.forEach((v, i) => {
      const spine = spineWidthMm(v.length, undefined).mm.toFixed(1)
      expect(screen.getByText(`${volumeLabel(i + 1, v)} — ${v.length} pages, spine ${spine} mm`)).toBeTruthy()
    })
    expect(screen.getByText("Volume 1's spine; each volume gets its own")).toBeTruthy()

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Spine width (mm)' }), { target: { value: '9.5' } })
    expect(screen.queryByText(/spine \d/)).toBeNull()
    expect(screen.getByText('your value · Used for every volume')).toBeTruthy()
  })

  it('the most pages your shop takes is a whole number', () => {
    const { api } = setup(vi.fn())
    const most = screen.getByRole('spinbutton', { name: 'Most pages your shop takes' })
    fireEvent.change(most, { target: { value: '150.6' } })
    expect(api().book.printShop?.maxPages).toBe(151)
    fireEvent.change(most, { target: { value: '99.2' } })
    fireEvent.blur(most)
    expect(api().book.printShop?.maxPages).toBe(99)
  })

  it('can be typed into digit by digit, and clamps on blur', () => {
    const { api } = setup(vi.fn(), longBook(40))
    const most = () => screen.getByRole('spinbutton', { name: 'Most pages your shop takes' }) as HTMLInputElement
    for (const v of ['3', '30', '300']) {
      fireEvent.change(most(), { target: { value: v } })
      expect(most().value).toBe(v)
    }
    expect(api().book.printShop?.maxPages).toBe(300)
    fireEvent.change(most(), { target: { value: '5' } })
    expect(most().value).toBe('5')
    fireEvent.blur(most())
    expect(api().book.printShop?.maxPages).toBe(24)
    expect(most().value).toBe('24')

    separate()
    const spine = () => screen.getByRole('spinbutton', { name: 'Spine width (mm)' }) as HTMLInputElement
    for (const v of ['1', '12', '12.', '12.5']) fireEvent.change(spine(), { target: { value: v } })
    expect(api().book.printShop?.spineMm).toBe(12.5)
    expect(spine().value).toBe('12.5')

    fireEvent.click(screen.getByRole('checkbox', { name: /split into/i }))
    const vols = () => screen.getByRole('spinbutton', { name: 'Number of volumes' }) as HTMLInputElement
    fireEvent.change(vols(), { target: { value: '1' } })
    expect(vols().value).toBe('1')
    fireEvent.blur(vols())
    expect(vols().value).toBe('2')
  })
})

const shared: ShareResult = { name: 'Langtang - flipbook.html', size: 8_400_000, target: 'download', overSize: false, missing: [], missingStickers: [], missingLetters: ['𓀀 Asha'] }

describe('papers and illustrations of the app that could not be had', () => {
  const missingArt = ['Mountains illustration', 'Old map paper']
  it('are named after an export', async () => {
    setup(vi.fn(async () => ({ ...result, missingArt })))
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    expect((await screen.findAllByTestId('export-missing-art')).map((e) => e.textContent)).toEqual(missingArt)
    expect(screen.getByTestId('export-result').textContent).toContain('2 papers or illustrations of the app missing (could not be loaded), left out of the PDFs:')
  })
  it('and after a flipbook', async () => {
    setup(vi.fn(), book(), undefined, null, vi.fn(async () => ({ ...shared, missingArt: missingArt.slice(1) })))
    fireEvent.click(screen.getByRole('button', { name: 'Make flipbook' }))
    expect((await screen.findByTestId('share-result')).textContent).toContain('1 paper or illustration of the app missing, left out: Old map paper')
  })
})

describe('ExportScreen: Share without printing', () => {
  it('shows the card with its words and both buttons', () => {
    setup(vi.fn())
    const card = screen.getByRole('region', { name: 'Share without printing' })
    expect(card.textContent).toContain("For friends who won't print: a book to flip through in any browser, or pictures of each spread to send in a chat.")
    expect(card.textContent).toContain('Send the flipbook as a file; your friends open it in a browser.')
    expect(screen.getByRole('button', { name: 'Make flipbook' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Make spread images' })).toBeTruthy()
  })

  it('Make flipbook shows progress and Cancel, locks the PDF button, then the result', async () => {
    let finish!: (r: ShareResult) => void
    let report!: (p: { done: number; total: number }) => void
    const share: RunShare = vi.fn((_k, _b, onProgress) => { report = onProgress; return new Promise<ShareResult>((res) => { finish = res }) })
    setup(vi.fn(), book(), undefined, null, share)
    fireEvent.click(screen.getByRole('button', { name: 'Make flipbook' }))
    expect(vi.mocked(share).mock.calls[0][0]).toBe('flipbook')
    act(() => report({ done: 4, total: 16 }))
    expect(screen.getByRole('progressbar', { name: 'Share progress' }).getAttribute('aria-valuenow')).toBe('25')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Export PDFs' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Make spread images' }).hasAttribute('disabled')).toBe(true)
    act(() => report({ done: 16, total: 16 }))
    expect(screen.getByRole('progressbar', { name: 'Share progress' }).hasAttribute('aria-valuenow')).toBe(false) // busy while it finishes
    await act(async () => finish(shared))
    expect(screen.getByTestId('share-result').textContent).toContain('Flipbook made: Langtang - flipbook.html (8.4 MB)')
    expect(screen.getByTestId('share-result').textContent).not.toContain("over 20 MB")
    expect(screen.getByRole('button', { name: 'Export PDFs' }).hasAttribute('disabled')).toBe(false)
  })

  it('Make spread images asks for spreads and says so when done', async () => {
    const share: RunShare = vi.fn(async () => ({ ...shared, name: 'Langtang - spreads.zip', size: 12_000_000 }))
    setup(vi.fn(), book(), undefined, null, share)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make spread images' })) })
    expect(vi.mocked(share).mock.calls[0][0]).toBe('spreads')
    expect(screen.getByTestId('share-result').textContent).toContain('Spread images made: Langtang - spreads.zip (12.0 MB)')
  })

  it('an over-size flipbook adds the note', async () => {
    setup(vi.fn(), book(), undefined, null, vi.fn(async () => ({ ...shared, overSize: true, size: 24_000_000 })))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make flipbook' })) })
    expect(screen.getByTestId('share-result').textContent).toContain("It's over 20 MB, so some chat apps won't send it; send the spread images a few at a time instead.")
  })

  it('both share buttons are disabled while a PDF export runs', () => {
    setup(vi.fn(() => new Promise<ExportResult>(() => {})))
    fireEvent.click(screen.getByRole('button', { name: 'Export PDFs' }))
    expect(screen.getByRole('button', { name: 'Make flipbook' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Make spread images' }).hasAttribute('disabled')).toBe(true)
  })

  it('Cancel aborts the signal and shows nothing made', async () => {
    let signal!: AbortSignal
    const share: RunShare = vi.fn((_k, _b, _p, sig) => {
      signal = sig
      return new Promise<ShareResult>((_res, rej) => sig.addEventListener('abort', () => rej(new DOMException('cancelled', 'AbortError'))))
    })
    setup(vi.fn(), book(), undefined, null, share)
    fireEvent.click(screen.getByRole('button', { name: 'Make flipbook' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(signal.aborted).toBe(true)
    const card = screen.getByRole('region', { name: 'Share without printing' })
    await waitFor(() => expect(within(card).getByTestId('share-notice').textContent).toBe('Cancelled. Nothing was made.'))
    expect(screen.queryByTestId('export-status')).toBeNull()
    expect(screen.queryByTestId('share-result')).toBeNull()
  })

  it.each([['flipbook', 'Make flipbook', 'Making the flipbook failed: out of memory'], ['spreads', 'Make spread images', 'Making the spread images failed: out of memory']])(
    'a failed %s says so inside the Share card', async (_kind, button, text) => {
      setup(vi.fn(), book(), undefined, null, vi.fn(async () => { throw new Error('out of memory') }))
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: button })) })
      const card = screen.getByRole('region', { name: 'Share without printing' })
      expect(within(card).getByTestId('share-notice').textContent).toBe(text)
      expect(within(card).getByRole('alert')).toBeTruthy()
      expect(screen.queryByTestId('export-status')).toBeNull()
    })

  it('a new share clears the last notice', async () => {
    const share: RunShare = vi.fn(async () => { throw new Error('out of memory') })
    setup(vi.fn(), book(), undefined, null, share)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make flipbook' })) })
    vi.mocked(share).mockImplementation(async () => shared)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make flipbook' })) })
    expect(screen.queryByTestId('share-notice')).toBeNull()
    expect(screen.getByTestId('share-result')).toBeTruthy()
  })
})
