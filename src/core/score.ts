import { correctedTime, groupByDay, isChatName, type MediaItem } from './media'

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

// Reject thresholds: floors for clearly failed frames, not quality targets (ranking prefers sharp,
// well-exposed shots, and burst dedupe keeps the best frame). Measured on real trips with the app's pipeline
// (512 px decode -> 256 px Rec.709 grey): a large trip (1,021 photos, mostly HEIC) sharpness p1/p5/p50 =
// 185/546/2179, meanLuma p5-p95 = 86-132, clipped p95 = 0.06; a small one (14 JPG) sharpness p5 = 831.
// Validated with scripts/pick-report.ts and the reject contact sheets (see the final fix report): snow, fog
// and sky stay; what goes is under- or over-exposed frames, screenshots and tiny images.
// There is no sharpness floor: the variance of the Laplacian cannot tell fog, snow or a sunrise sky from missed
// focus. Even a floor of 200 (about p1) rejected 18 photos of the large one and only 3 of them were bad, and those 3 are
// dark or blown, which the exposure rules below catch. Ranking still prefers sharp frames (qualityScore).
export const MIN_LUMA = 45 // about -4 sigma: genuinely underexposed; dusk and campfire (55-80) stay
export const MAX_LUMA = 200 // snow under auto-exposure sits at 150-190; a mean above 200 is a blown frame
export const MAX_CLIPPED = 0.25 // a quarter of the pixels crushed or blown; a bright snow sky is ~0.1-0.2
export const MIN_EDGE_PX = 400
export const DUP_HAMMING_ANY_TIME = 4
export const DUP_HAMMING_BURST = 8
export const DUP_BURST_SECONDS = 10

const WIDE_RATIO = 16 / 9
/** Phones are this tall now. */
const TALL_RATIOS = [19.5 / 9, 2.16]
const SCREEN_TOLERANCE = 0.01

const hasRatio = ({ width: w, height: h }: MediaItem, s: number): boolean =>
  w > 0 && h > 0 && Math.abs(Math.max(w, h) / Math.min(w, h) - s) / s <= SCREEN_TOLERANCE

/**
 * Whether a picture has a screen's shape. One a chat app named has lost its camera, and a camera's photo can be 16:9 or
 * as wide as a phone on its side, so of those only the tall upright ones count.
 */
function looksLikeScreen(item: MediaItem): boolean {
  const tall = TALL_RATIOS.some((s) => hasRatio(item, s))
  if (!isChatName(item.relPath)) return tall || hasRatio(item, WIDE_RATIO)
  const upright = item.orientation >= 5 && item.orientation <= 8 ? item.width > item.height : item.height > item.width
  return tall && upright
}

export function isScreenshotItem(item: MediaItem): boolean {
  if (/screenshot/i.test(item.relPath)) return true
  return item.camera === null && looksLikeScreen(item)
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

function ones(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555)
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24
}
/** How many of the 64 bits of two hashes differ. */
export function hamming(a: string, b: string): number {
  const x = a.padStart(16, '0'), y = b.padStart(16, '0')
  return ones(parseInt(x.slice(0, 8), 16) ^ parseInt(y.slice(0, 8), 16)) + ones(parseInt(x.slice(8), 16) ^ parseInt(y.slice(8), 16))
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
  return f.meanLuma < MIN_LUMA || f.meanLuma > MAX_LUMA || f.clipped > MAX_CLIPPED || f.isScreenshot || !!f.isTiny
}

/**
 * The same for a photo of the trip. Features cached before a shape alone stopped being enough still call it a
 * screenshot, so for a photo with one of those shapes the question is asked again.
 */
export const isRejectedPhoto = (item: MediaItem, f: Features): boolean =>
  isRejected([WIDE_RATIO, ...TALL_RATIOS].some((s) => hasRatio(item, s)) ? { ...f, isScreenshot: isScreenshotItem(item) } : f)

/** Tells people apart: the folder of the person whose photo it is, '' for the others. */
export type Whose = (item: MediaItem) => string
const asNamed: Whose = (item) => item.from ?? ''

interface Placed { item: MediaItem; at: number }
/** `t` is null when its time isn't known; `at` is its place in the day. */
interface Cand extends Placed { t: number | null; f: Features; q: number }

/** Whether two photos of a day show the same thing. */
export function isNearDup(a: { t: number | null; f: Features }, b: { t: number | null; f: Features }): boolean {
  const d = hamming(a.f.dhash, b.f.dhash)
  if (d <= DUP_HAMMING_ANY_TIME) return true
  // Photos whose time isn't known are no burst.
  return d <= DUP_HAMMING_BURST && a.t !== null && b.t !== null && Math.abs(a.t - b.t) <= DUP_BURST_SECONDS * 1000
}

/** The best quality first, and nothing close to a photo before it or to one of `beside`. */
function distinct(cands: Cand[], beside: Cand[] = []): Cand[] {
  const good: Cand[] = []
  for (const c of [...cands].sort((a, b) => b.q - a.q || a.at - b.at)) if (!beside.some((k) => isNearDup(c, k)) && !good.some((k) => isNearDup(c, k))) good.push(c)
  return good
}

/** `n` of a day's photos, given with the best first. Those without a time get their share by quality; the others are spread over its hours. */
function spreadOut(good: Cand[], n: number): Cand[] {
  if (!good.length || n <= 0) return []
  const timed = good.filter((c): c is Cand & { t: number } => c.t !== null)
  const slots = timed.length ? Math.max(1, Math.round((n * timed.length) / good.length)) : 0
  const t0 = Math.min(...timed.map((c) => c.t))
  const range = Math.max(...timed.map((c) => c.t)) - t0
  const chosen = new Set<Cand>()
  for (let s = 0; s < slots; s++) {
    // good is already sorted by quality, so the first match is the slot's best.
    const best = timed.find((c) => Math.min(slots - 1, range ? Math.floor(((c.t - t0) / range) * slots) : 0) === s)
    if (best) chosen.add(best)
  }
  for (const c of timed) { if (chosen.size >= slots) break; chosen.add(c) }
  for (const c of good) { if (chosen.size >= n) break; if (c.t === null) chosen.add(c) }
  return [...chosen]
}

/**
 * The app's picks of a day with one of each person that has a good photo in `free` (the best first) and none in the book
 * yet: it takes the place of the poorest pick of someone with more than one. Where there are too few places, the best photos come first.
 */
function shared(picks: Cand[], free: Cand[], always: Placed[], whose: Whose): Cand[] {
  const out = [...picks], n = new Map<string, number>()
  for (const { item } of [...always, ...picks]) n.set(whose(item), (n.get(whose(item)) ?? 0) + 1)
  for (const c of free) {
    if (n.has(whose(c.item))) continue
    let poorest = -1
    out.forEach((p, k) => { if (n.get(whose(p.item))! > 1 && (poorest < 0 || p.q < out[poorest].q)) poorest = k })
    if (poorest < 0) break
    const who = whose(out[poorest].item)
    n.set(who, n.get(who)! - 1)
    n.set(whose(c.item), 1)
    out[poorest] = c
  }
  return out
}

/**
 * The best photos of each day. `settled` are those the person has decided on, by id, and whether they are in the book:
 * they stay as they are, and the others fill the day up around them to as many as it would have anyway.
 */
export function pickPhotos(items: MediaItem[], feats: Map<string, Features>, offsets: Record<string, number>, targetPerDay = 8, settled: ReadonlyMap<string, boolean> = new Map()): string[] {
  return pickerOf(items, feats, offsets, settled)(targetPerDay)
}

/**
 * The same for any number a day: finding the unlike photos of each day takes nearly all the time, and is done once.
 * Each person with a good photo on a day has at least one there, as far as there is room; `whose` tells them apart, and is
 * needed only for other names than those of today (see ./whose).
 */
export function pickerOf(items: MediaItem[], feats: Map<string, Features>, offsets: Record<string, number>, settled: ReadonlyMap<string, boolean> = new Map()): (targetPerDay: number, whose?: Whose) => string[] {
  const days: { always: Placed[]; good: number; kept: number; free: Cand[]; able: Cand[] }[] = []
  for (const day of groupByDay(items, offsets)) {
    if (day.date === 'undated') continue
    const cands: Cand[] = [], always: Placed[] = []
    for (const [at, item] of day.items.entries()) {
      const f = feats.get(item.id)
      const c = f && { item, t: correctedTime(item, offsets)?.getTime() ?? null, at, f, q: qualityScore(f) }
      if (settled.get(item.id)) always.push({ item, at })
      if (c && !isRejectedPhoto(item, c.f)) cands.push(c)
    }
    const good = distinct(cands)
    // A poor photo that was kept, or a second one of the same thing, takes no place of a good one.
    const kept = distinct(cands.filter((c) => settled.get(c.item.id)))
    const free = settled.size ? distinct(cands.filter((c) => !settled.has(c.item.id)), kept) : good
    days.push({ always, good: good.length, kept: kept.length, free, able: [...free, ...kept] })
  }
  return (targetPerDay, whose = asNamed) => days.flatMap(({ always, good, kept, free, able }) => {
    const n = Math.min(good, targetPerDay, Math.max(2, Math.round(good * 0.25)))
    const picks = spreadOut(free, n - kept), several = able.some((c) => whose(c.item) !== whose(able[0].item))
    return [...always, ...(several ? shared(picks, free, always, whose) : picks)].sort((a, b) => a.at - b.at).map((c) => c.item.id)
  })
}
