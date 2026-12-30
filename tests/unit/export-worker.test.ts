// Export photo decoding runs in a Web Worker (a 12 MP HEIC took 1–2 s of main-thread time per photo).
import { afterEach, describe, expect, test, vi } from 'vitest'
import { newBook, type FontId } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import type { TripFolder } from '../../src/platform/folder'
import { FakeWorker } from './fakeWorker'
import { BRIGHTEN_TABLE, FILTERS, applyMatrix } from '../../src/core/filters'

// happy-dom has no createImageBitmap / OffscreenCanvas: decoding gives a fake bitmap and the canvas a solid image.
vi.mock('../../src/platform/decode', () => ({
  decodeOriented: async () => ({ bitmap: { width: 40, height: 30, close() {} }, width: 40, height: 30 }),
}))

afterEach(() => { vi.unstubAllGlobals() })

const fonts = {} as Record<FontId, ArrayBuffer>
const item: MediaItem = { id: 'a.heic', relPath: 'a.heic', size: 3, kind: 'heic', takenAt: null, camera: null, orientation: 1, width: 4000, height: 3000 }
const file = new File(['abc'], 'a.heic')
const folder: TripFolder = {
  name: 'T', canWrite: false, listVersionFiles: async () => [], removeVersionFile: async () => {},  async *list() {}, readText: async () => null, writeFile: async () => {},
  getFile: async (rel) => (rel === 'a.heic' ? file : null),
}

describe('createExportDeps.loadImage', () => {
  test('sends the file and the window to a worker and returns its JPEG bytes; dispose ends the worker', async () => {
    const posted: unknown[] = []
    const workers: FakeWorker[] = []
    vi.stubGlobal('Worker', class extends FakeWorker {
      constructor() { super(); workers.push(this) }
      postMessage(msg: { jobId: number }) {
        posted.push(msg)
        queueMicrotask(() => this.say({ jobId: msg.jobId, bytes: new Uint8Array([0xff, 0xd8, 1]) }))
      }
    })
    const { createExportDeps } = await import('../../src/platform/exportDeps')
    const deps = await createExportDeps({ book: newBook('T', ''), items: [item], folder, folderKey: 'k', fonts })
    const crop = { x: 0, y: 0, w: 1, h: 1 }
    expect(await deps.loadImage('a.heic', crop, { w: 300, h: 200 }, 0.92)).toEqual(new Uint8Array([0xff, 0xd8, 1]))
    expect(posted).toEqual([expect.objectContaining({ file, kind: 'heic', crop, target: { w: 300, h: 200 }, quality: 0.92 })])
    expect(workers).toHaveLength(1)
    expect(await deps.loadImage('missing', crop, { w: 1, h: 1 }, 0.9)).toBeNull()
    deps.dispose?.()
    expect(workers[0].terminated).toBe(true)
  })

  test('a photo the worker cannot decode is null (drawn as "Photo missing")', async () => {
    vi.stubGlobal('Worker', class extends FakeWorker {
      postMessage(msg: { jobId: number }) { queueMicrotask(() => this.say({ jobId: msg.jobId, error: 'UnsupportedImage: no preview' })) }
    })
    const { createExportDeps } = await import('../../src/platform/exportDeps')
    const deps = await createExportDeps({ book: newBook('T', ''), items: [item], folder, folderKey: 'k', fonts })
    expect(await deps.loadImage('a.heic', { x: 0, y: 0, w: 1, h: 1 }, { w: 3, h: 2 }, 0.9)).toBeNull()
  })
})

describe('filters in the export', () => {
  test('the filter is passed to the worker job, and left out when there is none', async () => {
    const posted: Record<string, unknown>[] = []
    vi.stubGlobal('Worker', class extends FakeWorker {
      postMessage(msg: { jobId: number }) {
        posted.push(msg)
        queueMicrotask(() => this.say({ jobId: msg.jobId, bytes: new Uint8Array([0xff, 0xd8]) }))
      }
    })
    const { createExportDeps } = await import('../../src/platform/exportDeps')
    const deps = await createExportDeps({ book: newBook('T', ''), items: [item], folder, folderKey: 'k', fonts })
    const crop = { x: 0, y: 0, w: 1, h: 1 }
    await deps.loadImage('a.heic', crop, { w: 3, h: 2 }, 0.9, 'sepia')
    await deps.loadImage('a.heic', crop, { w: 3, h: 2 }, 0.9)
    expect(posted[0]).toEqual(expect.objectContaining({ filter: 'sepia' }))
    expect('filter' in posted[1]).toBe(false)
  })

  /** An OffscreenCanvas whose drawImage paints solid (200, 100, 50) and whose JPEG is just its RGBA bytes. */
  function stubCanvas() {
    const calls: string[] = []
    class FakeCanvas {
      data: Uint8ClampedArray
      width: number
      height: number
      constructor(width: number, height: number) { this.width = width; this.height = height; this.data = new Uint8ClampedArray(width * height * 4) }
      getContext() {
        const c = this
        return {
          imageSmoothingEnabled: false, imageSmoothingQuality: 'low',
          drawImage() { calls.push('draw'); for (let i = 0; i < c.data.length; i += 4) c.data.set([200, 100, 50, 255], i) },
          getImageData(_x: number, _y: number, w: number, h: number) { calls.push('get'); return { width: w, height: h, data: new Uint8ClampedArray(c.data) } },
          putImageData(img: { data: Uint8ClampedArray }) { calls.push('put'); c.data.set(img.data) },
        }
      }
      async convertToBlob() { calls.push('encode'); return new Blob([this.data.slice()]) }
    }
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
    return calls
  }

  test('encodeWindow applies the matrix between drawImage and the JPEG', async () => {
    const calls = stubCanvas()
    const { encodeWindow } = await import('../../src/platform/exportImage')
    const out = await encodeWindow(file, 'heic', { x: 0, y: 0, w: 1, h: 1 }, { w: 40, h: 30 }, 0.9, 'bw')
    expect(calls).toEqual(['draw', 'get', 'put', 'encode'])
    const want = new Uint8ClampedArray([200, 100, 50, 255])
    applyMatrix(want, FILTERS.bw)
    const grey = Math.round(0.2126 * 200 + 0.7152 * 100 + 0.0722 * 50)
    expect(want[0]).toBe(grey)
    expect(out.length).toBeGreaterThan(0)
    for (let i = 0; i < out.length; i += 4) {
      for (let k = 0; k < 3; k++) expect(Math.abs(out[i + k] - grey)).toBeLessThanOrEqual(3)
      expect(out[i + 3]).toBe(255)
    }
  })

  test('brighten is passed to the worker job only when on', async () => {
    const posted: Record<string, unknown>[] = []
    vi.stubGlobal('Worker', class extends FakeWorker {
      postMessage(msg: { jobId: number }) {
        posted.push(msg)
        queueMicrotask(() => this.say({ jobId: msg.jobId, bytes: new Uint8Array([0xff, 0xd8]) }))
      }
    })
    const { createExportDeps } = await import('../../src/platform/exportDeps')
    const deps = await createExportDeps({ book: newBook('T', ''), items: [item], folder, folderKey: 'k', fonts })
    const crop = { x: 0, y: 0, w: 1, h: 1 }
    await deps.loadImage('a.heic', crop, { w: 3, h: 2 }, 0.9, undefined, true)
    await deps.loadImage('a.heic', crop, { w: 3, h: 2 }, 0.9, 'sepia')
    expect(posted[0]).toEqual(expect.objectContaining({ brighten: true }))
    expect('filter' in posted[0]).toBe(false)
    expect('brighten' in posted[1]).toBe(false)
  })

  test('encodeWindow brightens before the filter', async () => {
    const calls = stubCanvas()
    const { encodeWindow } = await import('../../src/platform/exportImage')
    const lifted = await encodeWindow(file, 'heic', { x: 0, y: 0, w: 1, h: 1 }, { w: 40, h: 30 }, 0.9, undefined, true)
    expect(calls).toEqual(['draw', 'get', 'put', 'encode'])
    expect([...lifted.slice(0, 4)]).toEqual([BRIGHTEN_TABLE[200], BRIGHTEN_TABLE[100], BRIGHTEN_TABLE[50], 255])
    const both = await encodeWindow(file, 'heic', { x: 0, y: 0, w: 1, h: 1 }, { w: 40, h: 30 }, 0.9, 'bw', true)
    const want = new Uint8ClampedArray([BRIGHTEN_TABLE[200], BRIGHTEN_TABLE[100], BRIGHTEN_TABLE[50], 255])
    applyMatrix(want, FILTERS.bw)
    expect([...both.slice(0, 4)]).toEqual([...want])
  })

  test('encodeWindow without a filter leaves the pixels alone', async () => {
    const calls = stubCanvas()
    const { encodeWindow } = await import('../../src/platform/exportImage')
    const out = await encodeWindow(file, 'heic', { x: 0, y: 0, w: 1, h: 1 }, { w: 40, h: 30 }, 0.9)
    expect(calls).toEqual(['draw', 'encode'])
    expect([...out.slice(0, 4)]).toEqual([200, 100, 50, 255])
  })
})

describe('loadFont', () => {
  test('fetches each font once per session, shared by loadFonts; a failed fetch is tried again', async () => {
    const urls: string[] = []
    let fail = true
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      if (url.endsWith('Kalam-Regular.ttf') && fail) { fail = false; return new Response(null, { status: 500 }) }
      return new Response(new Uint8Array([1, 2, 3]))
    })
    const { loadFont, loadFonts, FONT_FILES } = await import('../../src/platform/exportDeps')
    await expect(loadFont('kalam')).rejects.toThrow()
    const k = await loadFont('kalam')
    expect(await loadFont('kalam')).toBe(k)
    const all = await loadFonts()
    expect(all.kalam).toBe(k)
    expect(urls.filter((u) => u.endsWith('Kalam-Regular.ttf'))).toHaveLength(2)
    expect(urls).toHaveLength(Object.keys(FONT_FILES).length + 1)
  })

  test('the deps of an export have the bold Kalam too, fetched once', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => { urls.push(url); return new Response(new Uint8Array([1, 2, 3])) })
    const { createExportDeps } = await import('../../src/platform/exportDeps')
    const make = () => createExportDeps({ book: newBook('T', ''), items: [], folder: null, folderKey: 'k' })
    const one = await make(), two = await make()
    expect(one.kalamBold?.byteLength).toBe(3)
    expect(two.kalamBold).toBe(one.kalamBold)
    expect(urls.filter((u) => u.endsWith('Kalam-Bold.ttf'))).toHaveLength(1)
  })
})
