// Export photo decoding runs in a Web Worker (a 12 MP HEIC took 1–2 s of main-thread time per photo).
import { afterEach, describe, expect, test, vi } from 'vitest'
import { newBook, type FontId } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import type { TripFolder } from '../../src/platform/folder'

afterEach(() => { vi.unstubAllGlobals() })

const fonts = {} as Record<FontId, ArrayBuffer>
const item: MediaItem = { id: 'a.heic', relPath: 'a.heic', size: 3, kind: 'heic', takenAt: null, camera: null, orientation: 1, width: 4000, height: 3000 }
const file = new File(['abc'], 'a.heic')
const folder: TripFolder = {
  name: 'T', canWrite: false, async *list() {}, readText: async () => null, writeFile: async () => {},
  getFile: async (rel) => (rel === 'a.heic' ? file : null),
}

describe('createExportDeps.loadImage', () => {
  test('sends the file and the window to a worker and returns its JPEG bytes; dispose ends the worker', async () => {
    const posted: unknown[] = []
    const workers: FakeWorker[] = []
    class FakeWorker {
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror: ((e: ErrorEvent) => void) | null = null
      terminated = false
      constructor() { workers.push(this) }
      postMessage(msg: { jobId: number }) {
        posted.push(msg)
        queueMicrotask(() => this.onmessage?.({ data: { jobId: msg.jobId, bytes: new Uint8Array([0xff, 0xd8, 1]) } } as MessageEvent))
      }
      terminate() { this.terminated = true }
    }
    vi.stubGlobal('Worker', FakeWorker)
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
    vi.stubGlobal('Worker', class {
      onmessage: ((e: MessageEvent) => void) | null = null
      postMessage(msg: { jobId: number }) { queueMicrotask(() => this.onmessage?.({ data: { jobId: msg.jobId, error: 'UnsupportedImage: no preview' } } as MessageEvent)) }
      terminate() {}
    })
    const { createExportDeps } = await import('../../src/platform/exportDeps')
    const deps = await createExportDeps({ book: newBook('T', ''), items: [item], folder, folderKey: 'k', fonts })
    expect(await deps.loadImage('a.heic', { x: 0, y: 0, w: 1, h: 1 }, { w: 3, h: 2 }, 0.9)).toBeNull()
  })
})
