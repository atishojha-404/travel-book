import { correctedTime, groupByDay, type MediaItem } from './media'

// Runtime-agnostic and pure: no DOM, canvas or Node APIs (runs inside a Web Worker).

export interface Features {
  sharpness: number // variance of the 4-neighbour Laplacian on the ~256 px grey image
  meanLuma: number // 0..255
  clipped: number // fraction of pixels < 5 or > 250
  dhash: string // 64-bit difference hash, 16 hex chars
  isScreenshot: boolean
  /** Smaller than MIN_EDGE_PX on its long edge (thumbnails, chat previews); absent in features cached before. */
  isTiny?: boolean
}

// Reject thresholds: floors for clearly failed frames, not quality targets (ranking already prefers sharp,
// well-exposed shots, and burst dedupe keeps the best frame). Measured on real trips with the app's pipeline
// (512 px decode -> 256 px Rec.709 grey): Langtang (1,021 photos, mostly HEIC) sharpness p1/p5/p50 =
// 185/546/2179, meanLuma p5-p95 = 86-132, clipped p95 = 0.06; Besisahar (14 JPG) sharpness p5 = 831.
// Validated with scripts/pick-report.ts and the reject contact sheets (see the final fix report): snow, fog
// and sky stay; what goes is missed focus, motion blur and under- or over-exposed frames.
// 250 (the review's proposal, ~p1-p2) rejected 27 Langtang photos as blurry and most of them were good fog,
// snow, sky and sunrise shots (contact sheet in the fix report), so per the review's fallback it is 200. Even 200
// still catches some low-texture scenes: the variance of the Laplacian cannot tell fog from missed focus.
export const MIN_SHARPNESS = 200
export const MIN_LUMA = 45 // about -4 sigma: genuinely underexposed; dusk and campfire (55-80) stay
export const MAX_LUMA = 200 // snow under auto-exposure sits at 150-190; a mean above 200 is a blown frame
export const MAX_CLIPPED = 0.25 // a quarter of the pixels crushed or blown; a bright snow sky is ~0.1-0.2
export const MIN_EDGE_PX = 400
export const DUP_HAMMING_ANY_TIME = 4
export const DUP_HAMMING_BURST = 8
export const DUP_BURST_SECONDS = 10

const SCREEN_RATIOS = [16 / 9, 19.5 / 9, 2.16]
const SCREEN_TOLERANCE = 0.01

function looksLikeScreenRatio(w: number, h: number): boolean {
  if (!w || !h) return false
  const r = Math.max(w, h) / Math.min(w, h)
  return SCREEN_RATIOS.some((s) => Math.abs(r - s) / s <= SCREEN_TOLERANCE)
}

export function isScreenshotItem(item: MediaItem): boolean {
  if (/screenshot/i.test(item.relPath)) return true
  return item.camera === null && looksLikeScreenRatio(item.width, item.height)
}

/** Box-average resample of a grey image to cw x ch cells. */
function resample(grey: Uint8ClampedArray, w: number, h: number, cw: number, ch: number): Float64Array {
  const out = new Float64Array(cw * ch)
  for (let cy = 0; cy < ch; cy++) {
    const y0 = Math.floor((cy * h) / ch)
    const y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * h) / ch))
    for (let cx = 0; cx < cw; cx++) {
      const x0 = Math.floor((cx * w) / cw)
      const x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * w) / cw))
      let s = 0
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += grey[y * w + x]
      out[cy * cw + cx] = s / ((y1 - y0) * (x1 - x0))
    }
  }
  return out
}

function dHash(grey: Uint8ClampedArray, w: number, h: number): string {
  const g = resample(grey, w, h, 9, 8)
  let v = 0n
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    v = (v << 1n) | (g[y * 9 + x] > g[y * 9 + x + 1] ? 1n : 0n)
  }
  return v.toString(16).padStart(16, '0')
}

export function computeFeatures(grey: Uint8ClampedArray, w: number, h: number, item: MediaItem): Features {
  const n = w * h
  let sum = 0
  let clip = 0
  for (let i = 0; i < n; i++) {
    const v = grey[i]
    sum += v
    if (v < 5 || v > 250) clip++
  }
  // Variance of the Laplacian over interior pixels.
  let lsum = 0
  let lsq = 0
  let cnt = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const l = grey[i - 1] + grey[i + 1] + grey[i - w] + grey[i + w] - 4 * grey[i]
      lsum += l
      lsq += l * l
      cnt++
    }
  }
  const mean = cnt ? lsum / cnt : 0
  const sharpness = cnt ? Math.max(0, lsq / cnt - mean * mean) : 0
  return {
    sharpness,
    meanLuma: n ? sum / n : 0,
    clipped: n ? clip / n : 0,
    dhash: dHash(grey, w, h),
    isScreenshot: isScreenshotItem(item),
    isTiny: item.width > 0 && item.height > 0 && Math.max(item.width, item.height) < MIN_EDGE_PX,
  }
}

export function hamming(a: string, b: string): number {
  let x = BigInt('0x' + a) ^ BigInt('0x' + b)
  let c = 0
  while (x) { c += Number(x & 1n); x >>= 1n }
  return c
}

/**
 * Quality in 0..1 = sharp * exposure * (1 - clipped)
 *  sharp    = log(1+sharpness) / log(1+SHARP_SAT), capped at 1 (monotonic, saturating)
 *  exposure = 0.5 + 0.5 * (1 - |meanLuma - 128| / 128)   (mid-grey best, extremes halve the score)
 *  clipped  = fraction of blown/crushed pixels, subtracted linearly
 */
// Real JPG sharpness at 256 px measured p50 ~1600-2800, p90 ~2400-4900; saturate near p95.
const SHARP_SAT = 6000
export function qualityScore(f: Features): number {
  const sharp = Math.min(1, Math.log1p(Math.max(0, f.sharpness)) / Math.log1p(SHARP_SAT))
  const expo = 0.5 + 0.5 * (1 - Math.min(1, Math.abs(f.meanLuma - 128) / 128))
  const keep = 1 - Math.min(1, Math.max(0, f.clipped))
  return sharp * expo * keep
}

export function isRejected(f: Features): boolean {
  return f.sharpness < MIN_SHARPNESS || f.meanLuma < MIN_LUMA || f.meanLuma > MAX_LUMA || f.clipped > MAX_CLIPPED || f.isScreenshot || !!f.isTiny
}

interface Cand { id: string; t: number; f: Features; q: number }

function isNearDup(a: Cand, b: Cand): boolean {
  const d = hamming(a.f.dhash, b.f.dhash)
  if (d <= DUP_HAMMING_ANY_TIME) return true
  return d <= DUP_HAMMING_BURST && Math.abs(a.t - b.t) <= DUP_BURST_SECONDS * 1000
}

export function pickPhotos(items: MediaItem[], feats: Map<string, Features>, offsets: Record<string, number>, targetPerDay = 8): string[] {
  const picks: string[] = []
  for (const day of groupByDay(items, offsets)) {
    if (day.date === 'undated') continue
    const cands: Cand[] = []
    for (const item of day.items) {
      const f = feats.get(item.id)
      const t = correctedTime(item, offsets)
      if (!f || !t || isRejected(f)) continue
      cands.push({ id: item.id, t: t.getTime(), f, q: qualityScore(f) })
    }
    // Near-duplicates: best quality first, drop anything close to an already kept photo.
    cands.sort((a, b) => b.q - a.q || a.t - b.t)
    const good: Cand[] = []
    for (const c of cands) if (!good.some((k) => isNearDup(c, k))) good.push(c)
    if (!good.length) continue

    const n = Math.min(good.length, targetPerDay, Math.max(2, Math.round(good.length * 0.25)))
    const t0 = Math.min(...good.map((c) => c.t))
    const range = Math.max(...good.map((c) => c.t)) - t0
    const chosen = new Set<Cand>()
    for (let s = 0; s < n; s++) {
      // good is already sorted by quality, so the first match is the slot's best.
      const best = good.find((c) => Math.min(n - 1, range ? Math.floor(((c.t - t0) / range) * n) : 0) === s)
      if (best) chosen.add(best)
    }
    for (const c of good) { if (chosen.size >= n) break; chosen.add(c) }
    picks.push(...[...chosen].sort((a, b) => a.t - b.t).map((c) => c.id))
  }
  return picks
}
