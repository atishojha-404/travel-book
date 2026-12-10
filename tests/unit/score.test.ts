import { describe, expect, test } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { computeFeatures, hamming, isRejected, MAX_CLIPPED, MAX_LUMA, MIN_LUMA, pickPhotos, qualityScore, type Features } from '../../src/core/score'

const W = 256
const H = 192

function checker(cell = 4): Uint8ClampedArray {
  const g = new Uint8ClampedArray(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = (((x / cell) | 0) + ((y / cell) | 0)) % 2 ? 220 : 40
  return g
}
function boxBlur(src: Uint8ClampedArray, r: number, passes = 1): Uint8ClampedArray {
  let a = src
  for (let p = 0; p < passes; p++) {
    const b = new Uint8ClampedArray(a.length)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const yy = y + dy, xx = x + dx
        if (yy >= 0 && yy < H && xx >= 0 && xx < W) { s += a[yy * W + xx]; n++ }
      }
      b[y * W + x] = s / n
    }
    a = b
  }
  return a
}
const scale = (g: Uint8ClampedArray, k: number) => g.map((v) => v * k)

function item(id: string, takenAt: string | null, over: Partial<MediaItem> = {}): MediaItem {
  return { id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt, camera: 'Cam', orientation: 1, width: 4000, height: 3000, ...over }
}
function feat(over: Partial<Features> = {}): Features {
  return { sharpness: 500, meanLuma: 128, clipped: 0, dhash: '0000000000000000', isScreenshot: false, ...over }
}
function hash(bitsSet: number[]): string {
  let v = 0n
  for (const b of bitsSet) v |= 1n << BigInt(b)
  return v.toString(16).padStart(16, '0')
}
/** Pseudo-random 64-bit hash per index; pairwise hamming is ~32. */
function far(i: number): string {
  let s = (i + 1) * 2654435761 >>> 0
  const bits: number[] = []
  for (let b = 0; b < 64; b++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; if (s & 0x80000000) bits.push(b) }
  return hash(bits)
}

describe('computeFeatures', () => {
  const it0 = item('a', '2024-01-01T10:00:00')
  test('sharp checkerboard has high sharpness, blurred one is low', () => {
    const sharp = computeFeatures(checker(), W, H, it0)
    const blurry = computeFeatures(boxBlur(checker(), 3, 3), W, H, it0)
    expect(sharp.sharpness).toBeGreaterThan(500)
    expect(blurry.sharpness).toBeLessThan(60)
  })
  test('exposure stats', () => {
    const f = computeFeatures(scale(checker(), 0.1), W, H, it0)
    expect(f.meanLuma).toBeLessThan(35)
    const c = computeFeatures(new Uint8ClampedArray(W * H).fill(255), W, H, it0)
    expect(c.clipped).toBe(1)
    expect(c.meanLuma).toBe(255)
  })
  test('dhash is 16 hex chars and stable under brightness change', () => {
    const grad = new Uint8ClampedArray(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) grad[y * W + x] = x * 0.6 + (Math.sin(x / 9) + Math.cos(y / 7)) * 8
    const a = computeFeatures(grad, W, H, it0).dhash
    const b = computeFeatures(grad.map((v) => v * 0.8 + 10), W, H, it0).dhash
    expect(a).toMatch(/^[0-9a-f]{16}$/)
    expect(hamming(a, b)).toBeLessThanOrEqual(2)
  })
  test('tiny images (thumbnails, stickers, chat previews) are rejected; real photos are not', () => {
    const g = checker()
    const f = (o: Partial<MediaItem>) => computeFeatures(g, W, H, item('t', '2024-01-01T10:00:00', o))
    expect(isRejected(f({ width: 320, height: 240 }))).toBe(true)
    expect(isRejected(f({ width: 399, height: 399 }))).toBe(true)
    expect(isRejected(f({ width: 400, height: 300 }))).toBe(false)
    expect(isRejected(f({ width: 0, height: 0 }))).toBe(false) // size unknown: not judged
  })
  test('screenshot detection', () => {
    const g = checker()
    const shot = (o: Partial<MediaItem>) => computeFeatures(g, W, H, item('s', null, o)).isScreenshot
    expect(shot({ camera: null, width: 1080, height: 1920 })).toBe(true)
    expect(shot({ camera: null, width: 1170, height: 2532 })).toBe(true)
    expect(shot({ camera: null, width: 1920, height: 1080 })).toBe(true)
    expect(shot({ camera: 'Pixel', width: 1080, height: 1920 })).toBe(false)
    expect(shot({ camera: null, width: 4000, height: 3000 })).toBe(false)
    expect(shot({ camera: 'Pixel', relPath: 'DCIM/Screenshots/x.jpg' })).toBe(true)
    expect(shot({ camera: 'Pixel', relPath: 'DCIM/SCREENSHOT_1.jpg' })).toBe(true)
  })
})

describe('hamming / qualityScore', () => {
  test('hamming counts differing bits', () => {
    expect(hamming('0000000000000000', 'ffffffffffffffff')).toBe(64)
    expect(hamming('0000000000000001', '0000000000000003')).toBe(1)
    expect(hamming('abcdabcdabcdabcd', 'abcdabcdabcdabcd')).toBe(0)
  })
  test('quality is 0..1, monotonic in sharpness, penalises bad exposure/clipping', () => {
    const q = (o: Partial<Features>) => qualityScore(feat(o))
    expect(q({ sharpness: 100 })).toBeLessThan(q({ sharpness: 400 }))
    expect(q({ sharpness: 400 })).toBeLessThanOrEqual(q({ sharpness: 4000 }))
    expect(q({ sharpness: 2000 })).toBeLessThan(q({ sharpness: 4000 }))
    expect(q({ meanLuma: 60 })).toBeLessThan(q({ meanLuma: 128 }))
    expect(q({ clipped: 0.3 })).toBeLessThan(q({ clipped: 0 }))
    expect(q({ sharpness: 0 })).toBeGreaterThanOrEqual(0)
    expect(q({ sharpness: 1e9 })).toBeLessThanOrEqual(1)
  })
})

describe('pickPhotos', () => {
  const day = '2024-05-01T'
  test('a soft image (fog, snow) is not rejected', () => {
    const items = [item('a', day + '09:00:00'), item('b', day + '10:00:00')]
    const feats = new Map([['a', feat({ dhash: far(0) })], ['b', feat({ sharpness: 30, dhash: far(1) })]])
    expect(pickPhotos(items, feats, {})).toEqual(['a', 'b'])
  })
  test('dark image rejected', () => {
    const items = [item('a', day + '09:00:00'), item('b', day + '10:00:00')]
    const feats = new Map([['a', feat({ dhash: far(0) })], ['b', feat({ meanLuma: 20, dhash: far(1) })]])
    expect(pickPhotos(items, feats, {})).toEqual(['a'])
  })
  test('screenshot and over-clipped rejected', () => {
    const items = [item('a', day + '09:00:00'), item('b', day + '10:00:00'), item('c', day + '11:00:00')]
    const feats = new Map([['a', feat({ dhash: far(0) })], ['b', feat({ isScreenshot: true, dhash: far(1) })], ['c', feat({ clipped: 0.4, dhash: far(2) })]])
    expect(pickPhotos(items, feats, {})).toEqual(['a'])
  })
  test('burst keeps best of near-duplicates', () => {
    const items = [item('a', day + '09:00:00'), item('b', day + '09:00:03'), item('c', day + '09:00:06'), item('z', day + '15:00:00')]
    const feats = new Map([
      ['a', feat({ sharpness: 200, dhash: hash([1, 2, 3]) })],
      ['b', feat({ sharpness: 900, dhash: hash([1, 2, 3, 4]) })],
      ['c', feat({ sharpness: 300, dhash: hash([1, 2, 3, 40, 41, 42, 43, 44]) })],
      ['z', feat({ dhash: far(3) })],
    ])
    const picks = pickPhotos(items, feats, {}, 8)
    expect(picks).toContain('b')
    expect(picks).not.toContain('a')
    expect(picks).not.toContain('c')
    expect(picks).toContain('z')
  })
  test('hamming <=4 duplicates regardless of time', () => {
    const items = [item('a', day + '09:00:00'), item('b', day + '18:00:00')]
    const feats = new Map([['a', feat({ sharpness: 200, dhash: hash([1, 2]) })], ['b', feat({ sharpness: 800, dhash: hash([1, 2, 3, 4]) })]])
    expect(pickPhotos(items, feats, {})).toEqual(['b'])
  })
  test('similar photos far apart in time both kept when hamming 6', () => {
    const items = [item('a', day + '09:00:00'), item('b', day + '18:00:00')]
    const feats = new Map([['a', feat({ dhash: hash([0, 1, 2]) })], ['b', feat({ dhash: hash([0, 1, 2, 10, 11, 12, 13, 14, 15]) })]])
    expect(hamming(feats.get('a')!.dhash, feats.get('b')!.dhash)).toBe(6)
    expect(pickPhotos(items, feats, {}).sort()).toEqual(['a', 'b'])
  })
  test('spreads picks across the day', () => {
    const items = [...Array.from({ length: 10 }, (_, i) => item(`m${i}`, `${day}08:${String(i * 5).padStart(2, '0')}:00`)), item('eve', day + '17:00:00')]
    const feats = new Map(items.map((it, i) => [it.id, feat({ sharpness: it.id === 'eve' ? 300 : 800 + i, dhash: far(i) })]))
    const picks = pickPhotos(items, feats, {}, 3)
    expect(picks).toHaveLength(3)
    expect(picks).toContain('eve')
  })
  test('undated never picked', () => {
    const items = [item('a', null), item('b', day + '10:00:00')]
    const feats = new Map([['a', feat({ dhash: far(0) })], ['b', feat({ dhash: far(1) })]])
    expect(pickPhotos(items, feats, {})).toEqual(['b'])
  })
  test('per-day count: at least 2 (capped by good), at most target', () => {
    const mk = (n: number) => {
      const items = Array.from({ length: n }, (_, i) => item(`p${i}`, `${day}${String(6 + Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00`))
      return { items, feats: new Map(items.map((it, i) => [it.id, feat({ dhash: far(i) })])) }
    }
    const one = mk(1)
    expect(pickPhotos(one.items, one.feats, {})).toHaveLength(1)
    const small = mk(3)
    expect(pickPhotos(small.items, small.feats, {})).toHaveLength(2)
    const mid = mk(20)
    expect(pickPhotos(mid.items, mid.feats, {}, 8)).toHaveLength(5)
    const big = mk(80)
    expect(pickPhotos(big.items, big.feats, {}, 8)).toHaveLength(8)
  })
  test('items without features are skipped', () => {
    const items = [item('a', day + '09:00:00'), item('b', day + '10:00:00'), item('nofeat', day + '12:00:00')]
    const feats = new Map([['a', feat({ dhash: far(0) })], ['b', feat({ dhash: far(1) })]])
    expect(pickPhotos(items, feats, {}).sort()).toEqual(['a', 'b'])
  })
  test('camera offsets move a photo to another day (and out of its near-duplicate check)', () => {
    // Same picture twice: on one day they are near-duplicates and only one is kept; the camera offset moves
    // 'a' past midnight onto its own day, where it is kept too.
    const items = [item('a', '2024-05-01T23:30:00', { camera: 'Late' }), item('b', '2024-05-01T10:00:00')]
    const feats = new Map([['a', feat({ dhash: far(0) })], ['b', feat({ dhash: far(0), sharpness: 900 })]])
    expect(pickPhotos(items, feats, {})).toEqual(['b'])
    expect(pickPhotos(items, feats, { Late: 60 }).sort()).toEqual(['a', 'b'])
  })
})

describe('reject thresholds (validated on Langtang and Besisahar)', () => {
  test('the constants', () => {
    expect([MIN_LUMA, MAX_LUMA, MAX_CLIPPED]).toEqual([45, 200, 0.25])
  })
  test.each([
    ['sharpness 0 (fog, snow: no sharpness floor)', { sharpness: 0 }, false],
    ['luma 44', { meanLuma: 44 }, true], ['luma 45', { meanLuma: 45 }, false],
    ['luma 200', { meanLuma: 200 }, false], ['luma 201', { meanLuma: 201 }, true],
    ['clipped 0.25', { clipped: 0.25 }, false], ['clipped 0.26', { clipped: 0.26 }, true],
  ] as [string, Partial<Features>, boolean][])('%s → rejected: %s', (_n, over, rejected) => {
    expect(isRejected(feat(over))).toBe(rejected)
  })
  test('computeFeatures → pickPhotos: dark and blown frames are never picked; a soft frame is kept but ranks last', () => {
    const day1 = '2024-03-03T'
    const imgs: [string, Uint8ClampedArray][] = [
      ['sharp1', checker(4)], ['sharp2', checker(6)], ['sharp3', checker(8)],
      ['blurred', boxBlur(checker(), 3, 3)], ['dark', scale(checker(), 0.15)], ['blown', checker().map((v) => (v > 100 ? 255 : 230))],
    ]
    const items = imgs.map(([id], i) => item(id, `${day1}${10 + i}:00:00`))
    const feats = new Map(imgs.map(([id, g], i) => [id, computeFeatures(g, W, H, items[i])]))
    for (const id of ['dark', 'blown']) expect(isRejected(feats.get(id)!), id).toBe(true)
    for (const id of ['sharp1', 'sharp2', 'sharp3', 'blurred']) expect(isRejected(feats.get(id)!), id).toBe(false)
    for (const id of ['sharp1', 'sharp2', 'sharp3']) expect(qualityScore(feats.get(id)!), id).toBeGreaterThan(qualityScore(feats.get('blurred')!))
    const picks = pickPhotos(items, feats, {}, 8)
    expect(picks.length).toBeGreaterThan(0)
    for (const id of picks) expect(id).toMatch(/^(sharp|blurred)/)
  })
})
