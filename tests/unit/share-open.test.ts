import { afterEach, describe, expect, test, vi } from 'vitest'
import { newBook } from '../../src/core/model'

const pdfjs = vi.hoisted(() => ({
  GlobalWorkerOptions: { workerSrc: '' },
  VerbosityLevel: { ERRORS: 0 },
  getDocument: vi.fn(),
}))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => pdfjs)
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '/assets/pdf.worker.legacy.js' }))

import { openPdfRenderer } from '../../src/platform/share'

afterEach(() => { pdfjs.getDocument.mockReset() })

describe('openPdfRenderer', () => {
  test('uses the legacy build and its worker, with no unknown options', async () => {
    const destroy = vi.fn(async () => {})
    pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 3 }), destroy })
    const r = await openPdfRenderer(new Uint8Array([1]), newBook('T', 'A'))
    expect(r.pageCount).toBe(3)
    expect(pdfjs.GlobalWorkerOptions.workerSrc).toBe('/assets/pdf.worker.legacy.js')
    expect(pdfjs.getDocument.mock.calls[0][0]).not.toHaveProperty('disableWorkerRendering')
    r.destroy()
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  test('destroys the loading task when the PDF fails to open', async () => {
    const destroy = vi.fn(async () => {})
    const promise = Promise.reject(new Error('Invalid PDF structure'))
    promise.catch(() => {})
    pdfjs.getDocument.mockReturnValue({ promise, destroy })
    await expect(openPdfRenderer(new Uint8Array([1]), newBook('T', 'A'))).rejects.toThrow('Invalid PDF structure')
    expect(destroy).toHaveBeenCalledTimes(1)
  })
})
