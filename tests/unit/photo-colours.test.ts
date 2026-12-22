// @vitest-environment happy-dom
// The colours offered "From your photo": up to five clearly different ones, the same each time, read from the photo's
// thumbnail on this computer.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { colourNames, photoColours } from '../../src/core/photoColours'
import { readPhotoColours } from '../../src/platform/photoColours'

afterEach(() => { vi.restoreAllMocks() })

type Rgb = [number, number, number]
/** A picture of `w` x `h` whose pixels are `at(x, y)`, with a little steady noise as a photo has. */
function picture(w: number, h: number, at: (x: number, y: number) => Rgb, noise = 6): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4)
  let seed = 7
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const rgb = at(x, y), i = (y * w + x) * 4
    for (let c = 0; c < 3; c++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; out[i + c] = rgb[c] + (seed % (2 * noise + 1)) - noise }
    out[i + 3] = 255
  }
  return out
}
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const far = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const nearest = (list: string[], c: Rgb) => Math.min(...list.map((hex) => far(rgbOf(hex), c)))

const BANDS: Rgb[] = [[90, 150, 210], [40, 90, 50], [220, 190, 130], [170, 60, 40], [240, 240, 236], [60, 50, 90], [200, 120, 170]]
const bands = (n: number) => picture(84, 60, (x) => BANDS[Math.min(n - 1, Math.floor((x * n) / 84))])

describe('photoColours', () => {
  it('finds the colours of the photo, each its own', () => {
    const out = photoColours(bands(4), 84, 60)
    expect(out).toHaveLength(4)
    for (const c of BANDS.slice(0, 4)) expect(nearest(out, c)).toBeLessThan(16)
  })

  it('gives at most five, all clearly different and written as #rrggbb', () => {
    const out = photoColours(bands(7), 84, 60)
    expect(out).toHaveLength(5)
    out.forEach((hex, i) => {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/)
      for (const other of out.slice(i + 1)) expect(far(rgbOf(hex), rgbOf(other))).toBeGreaterThan(30)
    })
  })

  it('gives the same answer each time', () => {
    expect(photoColours(bands(7), 84, 60)).toEqual(photoColours(bands(7), 84, 60))
  })

  it('finds a small bright thing in a grey picture, but not a few stray pixels', () => {
    const boat = picture(100, 100, (x, y) => (x < 24 && y < 24 ? [200, 40, 40] : [150, 150, 150]))
    expect(nearest(photoColours(boat, 100, 100), [200, 40, 40])).toBeLessThan(20)
    const speck = picture(100, 100, (x, y) => (x < 4 && y < 4 ? [200, 40, 40] : [150, 150, 150]))
    expect(nearest(photoColours(speck, 100, 100), [200, 40, 40])).toBeGreaterThan(50)
  })

  it('a photo of one colour gives one; an empty or see-through one none', () => {
    expect(photoColours(bands(1), 84, 60)).toHaveLength(1)
    expect(photoColours(new Uint8ClampedArray(0), 0, 0)).toEqual([])
    expect(photoColours(new Uint8ClampedArray(400), 10, 10)).toEqual([])
  })
})

describe('colourNames', () => {
  it('says in words what a colour is', () => {
    expect(colourNames(['#ffffff', '#101010', '#808080', '#1f3f8f', '#a9c9ee', '#3f7f3f', '#6b4a2b', '#c03028']))
      .toEqual(['White', 'Black', 'Grey', 'Dark blue', 'Light blue', 'Green', 'Brown', 'Red'])
  })
  it('gives no two the same name', () => {
    const names = colourNames(['#1f3f8f', '#1c3a80', '#203c88'])
    expect(names).toEqual(['Dark blue', 'Dark blue 2', 'Dark blue 3'])
  })
})

describe('readPhotoColours', () => {
  const URL_ = 'data:image/png;base64,AAAA'
  function stub({ canvas = true, fail = false } = {}) {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { if (fail) throw new Error('not an image'); return { width: 840, height: 600, close } }))
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => (canvas ? {
      drawImage, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: picture(w, h, (x) => (x < w / 2 ? BANDS[0] : BANDS[3])) }),
    } : null)) as never)
    return { close, drawImage }
  }

  it('reads the thumbnail made small, and frees it', async () => {
    const s = stub()
    expect(await readPhotoColours(URL_)).toHaveLength(2)
    const [, , , w, h] = s.drawImage.mock.calls[0]
    expect(w).toBeLessThanOrEqual(128)
    expect(w / h).toBeCloseTo(1.4, 1)
    expect(s.close).toHaveBeenCalledTimes(1)
  })

  it('fails, with the picture freed, when it cannot be read', async () => {
    stub({ fail: true })
    await expect(readPhotoColours(URL_)).rejects.toThrow()
    const s = stub({ canvas: false })
    await expect(readPhotoColours(URL_)).rejects.toThrow()
    expect(s.close).toHaveBeenCalledTimes(1)
  })
})
