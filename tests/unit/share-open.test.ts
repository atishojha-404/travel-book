import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { newBook } from '../../src/core/model'

const pdfjs = vi.hoisted(() => ({
  VerbosityLevel: { ERRORS: 0 },
  PDFWorker: class { port: unknown; destroy = vi.fn(); constructor(o: { port: unknown }) { this.port = o.port } },
  getDocument: vi.fn(),
}))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => pdfjs)

import { openPdfRenderer } from '../../src/platform/share'

class FakeWorker extends EventTarget {
  static made: FakeWorker[] = []
  terminate = vi.fn()
  url: string
  options: unknown
  constructor(url: URL, options: unknown) { super(); this.url = String(url); this.options = options; FakeWorker.made.push(this) }
}
const open = () => openPdfRenderer(new Uint8Array([1]), newBook('T', 'A'))
const opens = (destroy = vi.fn(async () => {})) => { pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 3 }), destroy }); return destroy }

beforeEach(() => { FakeWorker.made = []; vi.stubGlobal('Worker', FakeWorker) })
afterEach(() => { pdfjs.getDocument.mockReset() })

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
})
