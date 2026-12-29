import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { newBook, type Book, type FontId, type Page } from '../../src/core/model'
import type { ExportDeps } from '../../src/core/pdf/export'
import { groupSpreads, spreadFileNames } from '../../src/core/share/spreads'
import type { TripFolder } from '../../src/platform/folder'
import { makeShare, type PageRenderer } from '../../src/platform/share'

// happy-dom has no real canvas: spreads are joined on this stand-in, and the renderer and encoder are injected.
class FakeCanvas {
  width: number
  height: number
  constructor(w: number, h: number) { this.width = w; this.height = h }
  getContext() { return { drawImage: () => {}, fillRect: () => {}, fillStyle: '' } }
}

/** Cover, two content pages (one with a missing photo) and the back: 4 pages, 3 spreads. */
function book(): Book {
  const b = newBook('Ladakh <2026>', 'Anita')
  b.photos = [{ id: 'gone', relPath: 'IMG_0009.JPG', size: 1, takenAt: null }]
  const page = (id: string, kind: Page['kind']): Page => ({ id, kind, background: 'plain', elements: [] })
  const content = page('c1', 'content')
  content.elements.push({ id: 'ph', type: 'photo', box: { x: 20, y: 20, w: 60, h: 45 }, rotation: 0, photoId: 'gone', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' })
  b.pages = [page('cover', 'cover'), content, page('c2', 'content'), page('back', 'back')]
  return b
}

const font = (f: string) => { const b = readFileSync(`public/fonts/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
// "Photo missing" is written in Kalam; the other fonts are never used by this book.
const kalam = font('Kalam-Regular.ttf')
const fonts = new Proxy({}, { get: () => kalam }) as Record<FontId, ArrayBuffer>
const deps = (): ExportDeps => ({ loadImage: async () => null, loadSticker: async () => null, fonts, dispose: vi.fn() })

function fakeRenderer(pageCount = 4) {
  const r = {
    pageCount,
    render: vi.fn(async (_i: number, trimPx: number) => new FakeCanvas(trimPx, Math.round(trimPx * 1.25)) as unknown as OffscreenCanvas),
    destroy: vi.fn(),
  } satisfies PageRenderer
  return { renderer: r, openRenderer: vi.fn(async () => r) }
}

function memFolder(canWrite: boolean) {
  const written = new Map<string, Blob | string>()
  const folder: TripFolder = {
    name: 'trip', canWrite, listVersionFiles: async () => [], removeVersionFile: async () => {},
    async *list() { /* nothing */ },
    readText: async () => null,
    getFile: async () => null,
    writeFile: async (rel, data) => { written.set(rel, data) },
  }
  return { folder, written }
}

type Encode = (c: { width: number }, quality: number) => Promise<Uint8Array>
/** Records each call's canvas width and quality when it is made (the canvas is freed afterwards). */
function encoder(size: (quality: number) => number) {
  const asked: [number, number][] = []
  const encode = vi.fn<Encode>(async (c, q) => { asked.push([c.width, q]); return new Uint8Array(size(q)).fill(7) })
  return { encode, asked }
}
const smallJpeg = () => encoder(() => 100).encode

beforeEach(() => { vi.stubGlobal('OffscreenCanvas', FakeCanvas) })
afterEach(() => { vi.unstubAllGlobals() })

describe('makeShare', () => {
  test('spread images: one zip entry per spread, two-page spreads twice as wide', async () => {
    const b = book()
    const { openRenderer, renderer } = fakeRenderer()
    const { encode, asked } = encoder(() => 100)
    const download = vi.fn()
    const res = await makeShare('spreads', b, deps(), null, () => {}, { download, openRenderer, encode })
    expect(download).toHaveBeenCalledTimes(1)
    const [name, blob] = download.mock.calls[0] as [string, Blob]
    expect(name).toBe('Ladakh 2026 - spreads.zip')
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    expect(Object.keys(entries)).toEqual(spreadFileNames(groupSpreads(b.pages)))
    expect(Object.keys(entries)).toEqual(['01 Cover.jpg', '02 Pages 2-3.jpg', '03 Back cover.jpg'])
    expect(asked).toEqual([[1000, 0.82], [2000, 0.82], [1000, 0.82]])
    expect(renderer.render.mock.calls.map(([i, px]) => [i, px])).toEqual([[0, 1000], [1, 1000], [2, 1000], [3, 1000]])
    expect(res).toMatchObject({ name, size: blob.size, target: 'download', overSize: false, missing: ['IMG_0009.JPG'], missingStickers: [], missingLetters: [] })
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
  })

  test('papers and illustrations of the app that cannot be had are named', async () => {
    const b = book()
    b.pages[0].illustration = 'beach'; b.pages[1].background = 'map'
    const res = await makeShare('flipbook', b, { ...deps(), loadPaper: async () => null, loadIllustration: async () => null }, null, () => {}, { download: vi.fn(), openRenderer: fakeRenderer().openRenderer, encode: smallJpeg() })
    expect(res.missingArt).toEqual(['Beach illustration', 'Old map paper'])
  })

  test('letters no font has are named by their text', async () => {
    const b = book()
    b.pages[1].elements.push({ id: 't', type: 'text', box: { x: 20, y: 90, w: 60, h: 20 }, rotation: 0, text: 'Hi 你好', font: 'kalam', sizePt: 12, color: '#000000', align: 'left' })
    for (const kind of ['spreads', 'flipbook'] as const) {
      const res = await makeShare(kind, b, deps(), null, () => {}, { download: vi.fn(), openRenderer: fakeRenderer().openRenderer, encode: smallJpeg() })
      expect(res.missingLetters).toEqual(['Hi 你好'])
    }
  })

  test('flipbook: one HTML download, not over size when small', async () => {
    const { openRenderer } = fakeRenderer()
    const download = vi.fn()
    const res = await makeShare('flipbook', book(), deps(), null, () => {}, { download, openRenderer, encode: smallJpeg() })
    expect(download).toHaveBeenCalledTimes(1)
    const [name, blob] = download.mock.calls[0] as [string, Blob]
    expect(name).toBe('Ladakh 2026 - flipbook.html')
    expect(blob.type).toBe('text/html')
    const html = await blob.text()
    expect(html).toContain('<title>Ladakh &lt;2026&gt;</title>')
    expect(html.match(/<img /g)).toHaveLength(3)
    expect(res).toMatchObject({ name, size: blob.size, target: 'download', overSize: false })
  })

  test('flipbook: one drawing pass, each spread encoded at all three settings, the 800 px set from the same canvas', async () => {
    const { openRenderer, renderer } = fakeRenderer()
    const { encode, asked } = encoder(() => 9_000_000)
    const download = vi.fn()
    const res = await makeShare('flipbook', book(), deps(), null, () => {}, { download, openRenderer, encode })
    expect(asked).toEqual([
      [1000, 0.82], [1000, 0.7], [800, 0.7],
      [2000, 0.82], [2000, 0.7], [1600, 0.7],
      [1000, 0.82], [1000, 0.7], [800, 0.7],
    ])
    expect(renderer.render.mock.calls.map(([i, px]) => [i, px])).toEqual([[0, 1000], [1, 1000], [2, 1000], [3, 1000]])
    expect(download).toHaveBeenCalledTimes(1)
    expect(res.overSize).toBe(true)
    expect(res.size).toBeGreaterThan(20_000_000)
  }, 20_000)

  // Per-spread JPEG sizes for the three sets (1000 px at 0.82, 1000 px at 0.7, 800 px at 0.7); the flipbook holds
  // three spreads as base64, so a set of n-byte spreads makes a file of about 4n bytes.
  test.each([
    ['the first set fits', [1_000_000, 500_000, 400_000], 0, false],
    ['the 0.7 set fits', [9_000_000, 2_000_000, 400_000], 1, false],
    ['only the 800 px set fits', [9_000_000, 8_000_000, 3_000_000], 2, false],
    ['nothing fits: the last set, flagged', [9_000_000, 8_000_000, 7_000_000], 2, true],
  ] as const)('flipbook picks the first set within 20 MB: %s', async (_name, sizes, chosen, overSize) => {
    const { openRenderer, renderer } = fakeRenderer()
    const set = (c: { width: number }, q: number) => (c.width === 800 || c.width === 1600 ? 2 : q > 0.8 ? 0 : 1)
    const encode = vi.fn<Encode>(async (c, q) => new Uint8Array(sizes[set(c, q)]).fill(set(c, q) + 1))
    const res = await makeShare('flipbook', book(), deps(), null, () => {}, { download: vi.fn(), openRenderer, encode })
    expect(renderer.render).toHaveBeenCalledTimes(4)
    expect(encode).toHaveBeenCalledTimes(9)
    expect(res.overSize).toBe(overSize)
    const bytes = 3 * sizes[chosen] * 4 / 3
    expect(res.size).toBeGreaterThan(bytes)
    expect(res.size).toBeLessThan(bytes + 50_000)
  }, 20_000)

  test.each(['spreads', 'flipbook'] as const)('%s: progress counts PDF pages drawn, then pages rendered, up to twice the page count', async (kind) => {
    const { openRenderer } = fakeRenderer()
    const progress = vi.fn()
    await makeShare(kind, book(), deps(), null, progress, { download: vi.fn(), openRenderer, encode: smallJpeg() })
    const seen = progress.mock.calls.map(([p]) => p)
    expect(seen.every((p) => p.total === 8)).toBe(true)
    expect(seen[0].done).toBe(0)
    expect(seen.at(-1).done).toBe(8)
    expect(seen.map((p) => p.done)).toEqual([...seen.map((p) => p.done)].sort((a, b) => a - b))
  })

  test('cancel during rendering: rejects with AbortError, writes nothing, destroys the document', async () => {
    const { openRenderer, renderer } = fakeRenderer()
    const ctl = new AbortController()
    renderer.render.mockImplementation(async (i: number, px: number) => {
      if (i === 1) ctl.abort()
      return new FakeCanvas(px, px) as unknown as OffscreenCanvas
    })
    const download = vi.fn()
    const { folder, written } = memFolder(true)
    const d = deps()
    await expect(makeShare('flipbook', book(), d, folder, () => {}, { signal: ctl.signal, download, openRenderer, encode: smallJpeg() }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(download).not.toHaveBeenCalled()
    expect(written.size).toBe(0)
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
    expect(d.dispose).toHaveBeenCalled()
  })

  test('a writable folder: saved to exports/', async () => {
    const { openRenderer } = fakeRenderer()
    const { folder, written } = memFolder(true)
    const download = vi.fn()
    const res = await makeShare('spreads', book(), deps(), folder, () => {}, { download, openRenderer, encode: smallJpeg() })
    expect([...written.keys()]).toEqual(['exports/Ladakh 2026 - spreads.zip'])
    expect(download).not.toHaveBeenCalled()
    expect(res.target).toBe('folder')
  })

  test('a read-only folder: downloaded instead', async () => {
    const { openRenderer } = fakeRenderer()
    const { folder, written } = memFolder(false)
    const download = vi.fn()
    const res = await makeShare('flipbook', book(), deps(), folder, () => {}, { download, openRenderer, encode: smallJpeg() })
    expect(written.size).toBe(0)
    expect(download).toHaveBeenCalledTimes(1)
    expect(res.target).toBe('download')
  })
})
