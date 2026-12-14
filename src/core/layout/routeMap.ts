import { correctedTime, groupByDay, type MediaItem } from '../media'
import type { Book, Box } from '../model'

// Route map geometry: photo GPS -> a clean route -> page mm. Pure and offline.

export interface RoutePoint { lat: number; lon: number; t: number /* corrected ms */; day: number }

export const ROUTE_COLOURS: readonly string[] = ['#c0392b', '#2f6fd6', '#2e8b57', '#e0a100', '#222222']

const EARTH_KM = 6371
const RAD = Math.PI / 180
const KM_PER_DEG = EARTH_KM * RAD

const MERGE_KM = 0.01
const SPIKE_KM = 5
const SPIKE_RATIO = 0.25
const BREAK_KMH = 300
const MIN_LEG_MS = 60_000
const USABLE_KM = 0.1

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = (b.lat - a.lat) * RAD
  const dLon = (b.lon - a.lon) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

const validFix = ([lat, lon]: [number, number]) =>
  Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0) &&
  lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180

/** Picked photos with gps and a time, cleaned, as the one segment the map draws (in time order). */
export function routePoints(book: Book, items: MediaItem[]): RoutePoint[] {
  const picks = new Set(book.picks)
  // Day numbers come from every dated pick, with or without gps, so they match the book's day pages.
  const picked = items.filter((i) => picks.has(i.id) && i.takenAt)
  const raw: RoutePoint[] = []
  for (const { day, items: dayItems } of groupByDay(picked, book.cameraOffsetsMin)) {
    for (const i of dayItems) {
      if (!i.gps) continue
      const t = correctedTime(i, book.cameraOffsetsMin)
      if (t) raw.push({ lat: i.gps[0], lon: i.gps[1], t: t.getTime(), day })
    }
  }
  raw.sort((a, b) => a.t - b.t) // already ordered; keeps the contract explicit

  // 1. Bad fixes.
  const valid = raw.filter((p) => validFix([p.lat, p.lon]))

  // 2. Bursts at one spot: keep the first.
  const merged: RoutePoint[] = []
  for (const p of valid) {
    const last = merged[merged.length - 1]
    if (!last || haversineKm(last, p) >= MERGE_KM) merged.push(p)
  }

  // 3. Spikes, one pass, judged against the merged neighbours.
  const unspiked = merged.filter((p, i) => {
    if (i === 0 || i === merged.length - 1) return true
    const a = merged[i - 1]
    const c = merged[i + 1]
    const ap = haversineKm(a, p)
    const pc = haversineKm(p, c)
    return !(ap > SPIKE_KM && pc > SPIKE_KM && haversineKm(a, c) < SPIKE_RATIO * Math.min(ap, pc))
  })

  // 4. Split at legs too fast for the ground.
  const segments: RoutePoint[][] = []
  for (const p of unspiked) {
    const seg = segments[segments.length - 1]
    const prev = seg?.[seg.length - 1]
    if (prev) {
      const hours = Math.max(p.t - prev.t, MIN_LEG_MS) / 3_600_000
      if (haversineKm(prev, p) / hours <= BREAK_KMH) { seg.push(p); continue }
    }
    segments.push([p])
  }

  // 5. The biggest segment; a tie goes to the later one.
  let best: RoutePoint[] = []
  for (const s of segments) if (s.length >= best.length) best = s
  return best
}

/** At least 2 points, and not all within 100 m of each other. */
export function routeUsable(points: RoutePoint[]): boolean {
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) if (haversineKm(points[i], points[j]) > USABLE_KM) return true
  }
  return false
}

/** Equirectangular around the mean latitude, fitted aspect-kept and centred in area less marginMm. North is up. */
export function projectRoute(points: RoutePoint[], area: Box, marginMm: number): { x: number; y: number }[] {
  if (!points.length) return []
  const meanLat = points.reduce((s, p) => s + p.lat, 0) / points.length
  const k = Math.cos(meanLat * RAD)
  const km = points.map((p) => ({ x: p.lon * k * KM_PER_DEG, y: -p.lat * KM_PER_DEG }))
  const xs = km.map((p) => p.x)
  const ys = km.map((p) => p.y)
  const x0 = Math.min(...xs)
  const y0 = Math.min(...ys)
  const spanX = Math.max(...xs) - x0
  const spanY = Math.max(...ys) - y0
  const innerW = Math.max(0, area.w - 2 * marginMm)
  const innerH = Math.max(0, area.h - 2 * marginMm)
  const scales = [spanX > 0 ? innerW / spanX : Infinity, spanY > 0 ? innerH / spanY : Infinity]
  const scale = Math.min(...scales)
  const s = Number.isFinite(scale) ? scale : 0 // every point at one spot: all at the centre
  const cx = area.x + area.w / 2
  const cy = area.y + area.h / 2
  return km.map((p) => ({ x: cx + (p.x - x0 - spanX / 2) * s, y: cy + (p.y - y0 - spanY / 2) * s }))
}

/** The largest 1, 2 or 5 × 10ⁿ km that is at most a quarter of kmWide, with its label. */
export function scaleBar(kmWide: number): { km: number; label: string } {
  const most = kmWide / 4
  if (!(most > 0) || !Number.isFinite(most)) return { km: 0, label: '0 m' }
  const n = Math.floor(Math.log10(most))
  let km = 0
  for (const e of [n + 1, n, n - 1]) {
    for (const m of [5, 2, 1]) {
      const v = Number((m * 10 ** e).toPrecision(12))
      if (v <= most * (1 + 1e-12) && v > km) km = v
    }
  }
  const label = km >= 1 ? `${km} km` : `${Math.round(km * 1000)} m`
  return { km, label }
}
