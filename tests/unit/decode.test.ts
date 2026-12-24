// @vitest-environment happy-dom
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readExif, type MediaItem } from '../../src/core/media'
import { decodeOriented, UnsupportedImage } from '../../src/platform/decode'

const decodeImage = async (file: File, kind: Parameters<typeof decodeOriented>[1], maxEdgePx?: number) => (await decodeOriented(file, kind, maxEdgePx)).bitmap
import { findDngPreview } from '../../src/platform/dng'
import { makePicture, makeThumb } from '../../src/platform/thumbnail'
import { QueueDisposed, thumbConcurrency, ThumbnailQueue, type Thumb } from '../../src/platform/thumbs'
import { jpegPreviewPart, makeDng, rawPart, rgbThumbPart } from '../fixtures/dng'

// ---- fakes: happy-dom has no createImageBitmap / OffscreenCanvas -------------------------------

class FakeBitmap {
  closed = false
  width: number
  height: number
  constructor(width: number, height: number) { this.width = width; this.height = height }
  close() { this.closed = true }
}

const bitmapCalls: { src: unknown; opts?: ImageBitmapOptions }[] = []
const made: FakeBitmap[] = []
let failResize = false
const canvases: FakeCanvas[] = []

class FakeCanvas {
  width: number
  height: number
  constructor(width: number, height: number) { this.width = width; this.height = height; canvases.push(this) }
  ops: string[] = []
  getContext() {
    const ops = this.ops
    return {
      imageSmoothingQuality: 'low',
      fillStyle: '',
      fillRect() { ops.push(`fill:${this.fillStyle}`) },
      drawImage() { ops.push('draw') },
      setTransform() {},
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(128), width: w, height: h }),
    }
  }
  async convertToBlob() { return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }) }
  transferToImageBitmap() { return new FakeBitmap(this.width, this.height) }
}

/** Mimics Chrome: Blob sources are decoded at their pixel size, EXIF orientation applied only for 'from-image'. */
async function fakeCreateImageBitmap(src: unknown, opts?: ImageBitmapOptions): Promise<FakeBitmap> {
  bitmapCalls.push({ src, opts })
  let w: number, h: number
  if (src instanceof Blob) {
    const buf = Buffer.from(await src.arrayBuffer())
    const meta = await sharp(buf).metadata()
    w = meta.width!; h = meta.height!
    if (opts?.imageOrientation === 'from-image' && (await readExif(src)).orientation >= 5) [w, h] = [h, w]
  } else {
    const s = src as FakeBitmap
    w = s.width; h = s.height
  }
  if (opts?.resizeWidth && failResize) throw new DOMException('resize failed', 'InvalidStateError')
  if (opts?.resizeWidth) w = opts.resizeWidth
  if (opts?.resizeHeight) h = opts.resizeHeight
  const b = new FakeBitmap(w, h)
  made.push(b)
  return b
}

beforeEach(() => {
  bitmapCalls.length = 0
  canvases.length = 0
  made.length = 0
  failResize = false
  vi.stubGlobal('createImageBitmap', fakeCreateImageBitmap)
  vi.stubGlobal('OffscreenCanvas', FakeCanvas)
})
afterEach(() => { vi.unstubAllGlobals() })

function item(id: string, over: Partial<MediaItem> = {}): MediaItem {
  return { id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt: null, camera: 'Cam', orientation: 1, width: 0, height: 0, ...over }
}

async function jpeg(w: number, h: number, orientation?: number): Promise<Uint8Array> {
  let img = sharp({ create: { width: w, height: h, channels: 3, background: '#4a7' } })
  if (orientation) img = img.withMetadata({ orientation })
  return new Uint8Array(await img.jpeg().toBuffer())
}
const fileOf = (b: Uint8Array, name: string, type = '') => new File([b as BlobPart], name, { type })

// ---- ThumbnailQueue --------------------------------------------------------------------------------

describe('ThumbnailQueue', () => {
  test('thumbnailQueue never holds more than 4 decoded full images', async () => {
    let active = 0
    let peak = 0
    const runner = async (it: MediaItem, _file: File): Promise<Thumb> => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, Math.random() * 4))
      active--
      return { id: it.id, dataUrl: 'data:', features: { sharpness: 0, meanLuma: 0, clipped: 0, dhash: '0', isScreenshot: false }, width: 1, height: 1 }
    }
    const q = new ThumbnailQueue(4, runner)
    const ids = Array.from({ length: 50 }, (_, i) => `p${i}`)
    const thumbs = await Promise.all(ids.map((id) => q.enqueue(item(id), async () => new File([], `${id}.jpg`))))
    expect(peak).toBe(4)
    expect(thumbs.map((t) => t.id)).toEqual(ids)
  })

  test('decodes in parallel: half the cores, 2 to 6, at most 3 with 4 GB of memory or less', () => {
    expect([thumbConcurrency(12), thumbConcurrency(8), thumbConcurrency(2), thumbConcurrency(32)]).toEqual([6, 4, 2, 6])
    expect(thumbConcurrency(undefined)).toBe(2)
    expect([thumbConcurrency(12, 4), thumbConcurrency(12, 8), thumbConcurrency(4, 2)]).toEqual([3, 6, 2])
    expect([thumbConcurrency(8, 8, true), thumbConcurrency(undefined, undefined, true)]).toEqual([1, 1]) // phones and tablets
  })

  test('a failing item rejects its own promise and frees its slot', async () => {
    let active = 0
    let peak = 0
    const runner = async (it: MediaItem): Promise<Thumb> => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 1))
      active--
      if (it.id.endsWith('3')) throw new UnsupportedImage('nope')
      return { id: it.id } as Thumb
    }
    const q = new ThumbnailQueue(2, runner)
    const res = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => q.enqueue(item(`p${i}`), async () => new File([], 'x'))))
    expect(peak).toBe(2)
    expect(res.filter((r) => r.status === 'rejected')).toHaveLength(2) // p3, p13
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(18)
  })

  test('a job awaiting file() when dispose() runs rejects and never reaches the runner', async () => {
    let calls = 0
    const runner = async (it: MediaItem): Promise<Thumb> => { calls++; return { id: it.id } as Thumb }
    const q = new ThumbnailQueue(2, runner)
    let resolveFile!: (f: File) => void
    const p = q.enqueue(item('slow'), () => new Promise<File>((r) => { resolveFile = r }))
    await new Promise((r) => setTimeout(r, 0)) // job holds a slot and is awaiting file()
    q.dispose()
    resolveFile(new File([], 'slow.jpg'))
    await expect(p).rejects.toBeInstanceOf(QueueDisposed)
    expect(calls).toBe(0)
  })

  test('the default worker pool is never created for a job that resumes after dispose()', async () => {
    let workers = 0
    vi.stubGlobal('Worker', class { constructor() { workers++ } postMessage() {} terminate() {} })
    const q = new ThumbnailQueue() // default runner: lazily creates the WorkerPool
    let resolveFile!: (f: File) => void
    const p = q.enqueue(item('slow'), () => new Promise<File>((r) => { resolveFile = r }))
    await new Promise((r) => setTimeout(r, 0))
    q.dispose()
    resolveFile(new File([], 'slow.jpg'))
    await expect(p).rejects.toBeInstanceOf(QueueDisposed)
    expect(workers).toBe(0)
  })

  test('dispose rejects queued jobs and never starts the runner again', async () => {
    const started: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const runner = async (it: MediaItem): Promise<Thumb> => { started.push(it.id); await gate; return { id: it.id } as Thumb }
    const q = new ThumbnailQueue(2, runner)
    const ps = Array.from({ length: 6 }, (_, i) => q.enqueue(item(`p${i}`), async () => new File([], 'x')))
    await new Promise((r) => setTimeout(r, 0))
    expect(started).toEqual(['p0', 'p1'])
    q.dispose()
    release()
    const res = await Promise.allSettled(ps)
    expect(started).toEqual(['p0', 'p1']) // no waiter woke into a fresh run
    expect(res.slice(2).every((r) => r.status === 'rejected')).toBe(true)
    await expect(q.enqueue(item('late'), async () => new File([], 'x'))).rejects.toThrow(/disposed/)
    expect(started).toEqual(['p0', 'p1'])
  })
})

// ---- decode + thumbnail --------------------------------------------------------------------------

describe('a sharper picture', () => {
  test('is upright, whole, and as large as asked for; the full photo is let go', async () => {
    const f = fileOf(await jpeg(64, 32, 6), 'rot.jpg', 'image/jpeg')
    const blob = await makePicture(item('rot', { orientation: 6 }), f, 32)
    expect(blob.type).toBe('image/jpeg')
    expect([canvases[0].width, canvases[0].height]).toEqual([16, 32])
    expect(canvases[0].ops).toEqual(['fill:#fff', 'draw'])
    expect(made.every((b) => b.closed)).toBe(true)
    await makePicture(item('small'), fileOf(await jpeg(40, 30), 's.jpg', 'image/jpeg'), 2048)
    expect([canvases[1].width, canvases[1].height]).toEqual([40, 30]) // never larger than it is
  })
  test('takes its turn among the thumbnails, so one phone decodes one photo at a time', async () => {
    let active = 0, peak = 0
    const work = async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 2)); active-- }
    const thumb = { dataUrl: 'data:', features: { sharpness: 0, meanLuma: 0, clipped: 0, dhash: '0', isScreenshot: false }, width: 1, height: 1 }
    const q = new ThumbnailQueue(1, async (it) => { await work(); return { id: it.id, ...thumb } }, async (it, _f, edge) => { await work(); return new Blob([`${it.id} ${edge}`]) })
    const file = async () => new File([], 'x.jpg')
    const [, blob] = await Promise.all([q.enqueue(item('a'), file), q.picture(item('b'), file, 1024), q.enqueue(item('c'), file)])
    expect(await blob.text()).toBe('b 1024')
    expect(peak).toBe(1)
    q.dispose()
    await expect(q.picture(item('d'), file, 1024)).rejects.toBeInstanceOf(QueueDisposed)
  })
})

describe('makeThumb', () => {
  test('applies orientation 6', async () => {
    const f = fileOf(await jpeg(64, 32, 6), 'rot.jpg', 'image/jpeg')
    const thumb = await makeThumb(item('rot', { orientation: 6, width: 64, height: 32 }), f)
    expect(thumb.width).toBeLessThan(thumb.height)
    expect([thumb.width, thumb.height]).toEqual([32, 64])
    expect(bitmapCalls[0].opts?.imageOrientation).toBe('from-image')
    // Both the JPEG canvas and the grey-feature canvas are portrait.
    expect(canvases.length).toBeGreaterThanOrEqual(2)
    for (const c of canvases) expect(c.width).toBeLessThan(c.height)
    expect(thumb.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true)
    expect(thumb.features.meanLuma).toBeCloseTo(128, 0)
  })

  test('downscales to a 512 px long edge and reports full oriented size', async () => {
    const f = fileOf(await jpeg(2000, 1000), 'big.jpg', 'image/jpeg')
    const thumb = await makeThumb(item('big'), f)
    expect([thumb.width, thumb.height]).toEqual([2000, 1000])
    const jpegCanvas = canvases[0]
    expect([jpegCanvas.width, jpegCanvas.height]).toEqual([512, 256])
    const grey = canvases[1]
    expect(Math.max(grey.width, grey.height)).toBe(256)
  })
})

describe('bitmap hygiene', () => {
  test('paints white under the image before JPEG-encoding (transparent PNGs)', async () => {
    const png = new Uint8Array(await sharp({ create: { width: 40, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer())
    await makeThumb(item('t', { kind: 'png', relPath: 't.png' }), fileOf(png, 't.png', 'image/png'))
    for (const c of canvases) expect(c.ops.slice(0, 2)).toEqual(['fill:#fff', 'draw'])
  })

  test('closes the full-size bitmap when the resize throws', async () => {
    failResize = true
    await expect(decodeImage(fileOf(await jpeg(2000, 1000), 'big.jpg', 'image/jpeg'), 'jpg', 512)).rejects.toThrow(/resize failed/)
    expect(made).toHaveLength(1)
    expect(made[0].closed).toBe(true)
  })
})

describe('DNG previews', () => {
  test('dng without preview throws UnsupportedImage', async () => {
    const dng = makeDng({ ifd0: rgbThumbPart(16, 12), subIfds: [rawPart(32, 24)] })
    await expect(decodeImage(fileOf(dng, 'x.dng'), 'dng')).rejects.toBeInstanceOf(UnsupportedImage)
  })

  test('picks the largest embedded baseline JPEG, little and big endian', async () => {
    const small = await jpeg(40, 30)
    const large = await jpeg(160, 120)
    for (const bigEndian of [false, true]) {
      const dng = makeDng({ ifd0: rgbThumbPart(16, 12), subIfds: [rawPart(32, 24), jpegPreviewPart(small, 40, 30), jpegPreviewPart(large, 160, 120)], orientation: 8, bigEndian })
      const p = findDngPreview(dng.buffer as ArrayBuffer)
      expect(p).not.toBeNull()
      expect(p!.length).toBe(large.length)
      expect([...dng.subarray(p!.offset, p!.offset + 2)]).toEqual([0xff, 0xd8])
      expect([p!.width, p!.height, p!.orientation]).toEqual([160, 120, 8])
    }
  })

  test('ignores lossless-JPEG raw data (SOF3), which browsers cannot decode', () => {
    // Minimal marker stream: SOI, SOF3 (lossless) header, EOI.
    const sof3 = new Uint8Array([0xff, 0xd8, 0xff, 0xc3, 0x00, 0x0b, 0x10, 0x00, 0x18, 0x00, 0x20, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9])
    const lossless = { ...rawPart(32, 24), compression: 7, data: sof3 }
    const dng = makeDng({ ifd0: rgbThumbPart(16, 12), subIfds: [lossless] })
    expect(findDngPreview(dng.buffer as ArrayBuffer)).toBeNull()
  })

  test('decodes the preview with its TIFF orientation applied', async () => {
    const large = await jpeg(160, 120)
    const dng = makeDng({ ifd0: rgbThumbPart(16, 12), subIfds: [rawPart(32, 24), jpegPreviewPart(large, 160, 120)], orientation: 6 })
    const bmp = await decodeImage(fileOf(dng, 'x.dng'), 'dng')
    expect([bmp.width, bmp.height]).toEqual([120, 160])
    const first = bitmapCalls[0]
    expect((first.src as Blob).size).toBe(large.length)
    expect(first.opts?.imageOrientation).toBe('none')
  })
})
