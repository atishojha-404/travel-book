import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { newBook } from '../../src/core/model'

const pdfjs = vi.hoisted(() => ({
  VerbosityLevel: { ERRORS: 0 },
  PDFWorker: class { port: unknown; destroy = vi.fn(); constructor(o: { port: unknown }) { this.port = o.port } },
  getDocument: vi.fn(),
}))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => pdfjs)

import { isMissingPart } from '../../src/platform/missingPart'
import { openPdfRenderer } from '../../src/platform/share'

class FakeWorker extends EventTarget {
  static made: FakeWorker[] = []
  static starts = true
  terminate = vi.fn()
  url: string
  options: unknown
  constructor(url: URL, options: unknown) { super(); this.url = String(url); this.options = options; FakeWorker.made.push(this); if (FakeWorker.starts) queueMicrotask(() => this.dispatchEvent(new Event('message'))) }
}
const open = () => openPdfRenderer(new Uint8Array([1]), newBook('T', 'A'))
const opens = (destroy = vi.fn(async () => {})) => { pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 3 }), destroy }); return destroy }

beforeEach(() => { FakeWorker.made = []; FakeWorker.starts = true; vi.stubGlobal('Worker', FakeWorker) })
afterEach(() => { vi.unstubAllGlobals(); pdfjs.getDocument.mockReset() })

describe('openPdfRenderer', () => {
  test("uses the legacy build with the app's own worker, with no unknown options, and ends the worker with the renderer", async () => {
    const destroy = opens()
    const r = await open()
    expect(r.pageCount).toBe(3)
    const [w] = FakeWorker.made
    expect(w.url).toContain('pdfjsWorker')
    expect(w.options).toMatchObject({ type: 'module' })
    expect(pdfjs.getDocument.mock.calls[0][0].worker.port).toBe(w)
    expect(pdfjs.getDocument.mock.calls[0][0]).not.toHaveProperty('disableWorkerRendering')
    expect(w.terminate).not.toHaveBeenCalled()
    r.destroy()
    expect(destroy).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(w.terminate).toHaveBeenCalledTimes(1))
  })

  test('a second renderer gets a worker of its own', async () => {
    opens()
    const first = await open()
    first.destroy()
    const second = await open()
    expect(FakeWorker.made).toHaveLength(2)
    expect(pdfjs.getDocument.mock.calls[1][0].worker.port).toBe(FakeWorker.made[1])
    await vi.waitFor(() => expect(FakeWorker.made[0].terminate).toHaveBeenCalled())
    expect(FakeWorker.made[1].terminate).not.toHaveBeenCalled()
    second.destroy()
  })

  test('destroys the loading task and ends the worker when the PDF fails to open', async () => {
    const destroy = vi.fn(async () => {})
    const promise = Promise.reject(new Error('Invalid PDF structure'))
    promise.catch(() => {})
    pdfjs.getDocument.mockReturnValue({ promise, destroy })
    await expect(open()).rejects.toThrow('Invalid PDF structure')
    expect(destroy).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(FakeWorker.made[0].terminate).toHaveBeenCalledTimes(1))
  })

  test('fails, rather than waiting for ever, when the worker cannot start', async () => {
    pdfjs.getDocument.mockReturnValue({ promise: new Promise(() => {}), destroy: () => new Promise(() => {}) })
    const opening = open()
    await vi.waitFor(() => expect(pdfjs.getDocument).toHaveBeenCalled())
    FakeWorker.made[0].dispatchEvent(new Event('error'))
    await expect(opening).rejects.toThrow('The PDF reader could not start')
    await vi.waitFor(() => expect(FakeWorker.made[0].terminate).toHaveBeenCalledTimes(1))
  })

  test('fails when there is no sign of the worker, and at once when it is cancelled', async () => {
    vi.useFakeTimers()
    try {
      FakeWorker.starts = false; opens(); vi.stubGlobal('fetch', async () => new Response('script'))
      let error: Error | null = null
      open().catch((e) => { error = e })
      await vi.advanceTimersByTimeAsync(120_000)
      expect(isMissingPart(error!.message)).toBe(true); expect(FakeWorker.made).toHaveLength(2); for (const w of FakeWorker.made) expect(w.terminate).toHaveBeenCalled()
      const ac = new AbortController(); error = null
      openPdfRenderer(new Uint8Array([1]), newBook('T', 'A'), ac.signal).catch((e) => { error = e })
      await vi.advanceTimersByTimeAsync(1000); ac.abort(); await vi.advanceTimersByTimeAsync(0)
      expect(error!.name).toBe('AbortError')
    } finally { vi.useRealTimers() }
  })

  test("says the worker's own reason when it gives one", async () => {
    pdfjs.getDocument.mockReturnValue({ promise: new Promise(() => {}), destroy: async () => {} })
    const opening = open()
    await vi.waitFor(() => expect(pdfjs.getDocument).toHaveBeenCalled())
    FakeWorker.made[0].dispatchEvent(Object.assign(new Event('error'), { message: 'SyntaxError: no' }))
    await expect(opening).rejects.toThrow('The PDF reader could not start: SyntaxError: no')
  })

  test.each(['getPage', 'render'])('a worker that fails while a page is drawn fails the page (%s)', async (where) => {
    const never = new Promise(() => {})
    const cleanup = vi.fn()
    const render = vi.fn(() => ({ promise: never }))
    const getPage = vi.fn(async () => ({ getViewport: () => ({}), render, cleanup }))
    if (where === 'getPage') getPage.mockReturnValue(never as never)
    vi.stubGlobal('document', { createElement: () => ({}) })
    pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 3, getPage }), destroy: () => never })
    const r = await open()
    const page = r.render(0, 100)
    await vi.waitFor(() => expect(where === 'getPage' ? getPage : render).toHaveBeenCalled())
    FakeWorker.made[0].dispatchEvent(Object.assign(new Event('error'), { message: 'out of memory' }))
    await expect(page).rejects.toThrow('The PDF reader stopped: out of memory')
    r.destroy()
    await vi.waitFor(() => expect(FakeWorker.made[0].terminate).toHaveBeenCalledTimes(1))
  })

  test('ends the worker when pdf.js throws before it starts reading', async () => {
    pdfjs.getDocument.mockImplementation(() => { throw new Error('bad options') })
    await expect(open()).rejects.toThrow('bad options')
    expect(FakeWorker.made[0].terminate).toHaveBeenCalledTimes(1)
    const Real = pdfjs.PDFWorker
    pdfjs.PDFWorker = class { constructor() { throw new Error('bad port') } } as never
    try { await expect(open()).rejects.toThrow('bad port') } finally { pdfjs.PDFWorker = Real }
    expect(FakeWorker.made[1].terminate).toHaveBeenCalledTimes(1)
  })
})
