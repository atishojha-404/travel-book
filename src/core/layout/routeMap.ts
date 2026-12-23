import { mostCommonPlace } from '../dayPlace'
import { doodleFromStrokes } from '../doodle'
import { correctedTime, dayOf, groupByDay, type MediaItem } from '../media'
import { uid, type Book, type Box, type Element, type Page } from '../model'
import { STYLES } from '../styles'
import { safeBox } from '../units'
import type { Said } from '../lang'
import { rendered } from '../language'
import { saidText, text } from './diary'
import { belowTitle, fitWidth, specialPage, title } from './specialCommon'

// Route map geometry: photo GPS -> a clean route -> page mm. Pure and offline.

export interface RoutePoint { lat: number; lon: number; t: number /* corrected ms */; day: number }

/** Fixed day colours, the same in every style. None equals a style's ink, so a restyle never recolours a day line. */
export const ROUTE_COLOURS: readonly string[] = ['#c0392b', '#2f6fd6', '#2e8b57', '#e0a100', '#333333']

const EARTH_KM = 6371
const RAD = Math.PI / 180
const KM_PER_DEG = EARTH_KM * RAD

const MERGE_KM = 0.01
const SPIKE_KM = 5
const SPIKE_RATIO = 0.25
const BREAK_KMH = 300
const MIN_LEG_MS = 60_000
const USABLE_KM = 0.1
const HOME_KM = 30
const AWAY_KM = 100
const HOME_WINDOW_MS = 48 * 3_600_000

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = (b.lat - a.lat) * RAD
  const dLon = (b.lon - a.lon) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** A real position: 0, 0 is what a camera with no fix writes. */
export const validFix = ([lat, lon]: [number, number]) =>
  Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0) &&
  lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180

/** A route point that knows its photo. */
interface PhotoPoint extends RoutePoint { id: string }

/** Picked photos with gps and a time, in time order, without bad fixes, bursts at one spot and spikes. */
function cleanedPoints(book: Book, items: MediaItem[]): PhotoPoint[] {
  const picks = new Set(book.picks)
  // Day numbers come from every pick with a day, with or without gps or a time, so they match the book's day pages.
  const picked = items.filter((i) => picks.has(i.id) && dayOf(i, book.cameraOffsetsMin) !== null)
  const raw: PhotoPoint[] = []
  for (const { day, items: dayItems } of groupByDay(picked, book.cameraOffsetsMin)) {
    for (const i of dayItems) {
      if (!i.gps) continue
      const t = correctedTime(i, book.cameraOffsetsMin)
      if (t) raw.push({ id: i.id, lat: i.gps[0], lon: i.gps[1], t: t.getTime(), day })
    }
  }
  raw.sort((a, b) => a.t - b.t) // already ordered; keeps the contract explicit

  // 1. Bad fixes.
  const valid = raw.filter((p) => validFix([p.lat, p.lon]))

  // 2. Bursts at one spot: keep the first.
  const merged: PhotoPoint[] = []
  for (const p of valid) {
    const last = merged[merged.length - 1]
    if (!last || haversineKm(last, p) >= MERGE_KM) merged.push(p)
  }

  // 3. Spikes, one pass, judged against the merged neighbours.
  return merged.filter((p, i) => {
    if (i === 0 || i === merged.length - 1) return true
    const a = merged[i - 1]
    const c = merged[i + 1]
    const ap = haversineKm(a, p)
    const pc = haversineKm(p, c)
    return !(ap > SPIKE_KM && pc > SPIKE_KM && haversineKm(a, c) < SPIKE_RATIO * Math.min(ap, pc))
  })

}

/**
 * The one segment the map draws, in time order. Home is left off first, then the route is split and the biggest part
 * drawn; if that leaves too little to draw, the journey from home stays on it. A book with `keepHome`, or
 * `trim: false` (for comparing), keeps that journey anyway.
 */
export function routePoints(book: Book, items: MediaItem[], trim = true): RoutePoint[] {
  const cleaned = cleanedPoints(book, items)
  if (trim && !book.keepHome) {
    const best = biggestSegment(trimHome(cleaned))
    if (routeUsable(best)) return best
  }
  return biggestSegment(cleaned)
}

/**
 * What leaving home off does to this trip's route, whether or not the book does so (`keepHome`): the most common
 * place among the photos left off (null when none is named), or null when the route would be the same either way.
 */
export function homeTrimmed(book: Book, items: MediaItem[]): { place: string | null } | null {
  const cleaned = cleanedPoints(book, items)
  const trimmed = trimHome(cleaned)
  if (trimmed === cleaned) return null
  const without = biggestSegment(trimmed)
  const whole = biggestSegment(cleaned)
  if (!routeUsable(without) || (without.length === whole.length && without.every((p, i) => p === whole[i]))) return null
  const kept = new Set(trimmed)
  const placeOf = new Map(book.photos.map((p) => [p.id, p.place]))
  return { place: mostCommonPlace(cleaned.filter((p) => !kept.has(p)).map((p) => placeOf.get(p.id))) }
}

/** Splits at legs too fast for the ground and returns the biggest part; a tie goes to the later one. */
function biggestSegment<P extends RoutePoint>(points: P[]): P[] {
  const segments: P[][] = []
  for (const p of points) {
    const seg = segments[segments.length - 1]
    const prev = seg?.[seg.length - 1]
    if (prev) {
      const hours = Math.max(p.t - prev.t, MIN_LEG_MS) / 3_600_000
      if (haversineKm(prev, p) / hours <= BREAK_KMH) { seg.push(p); continue }
    }
    segments.push([p])
  }
  let best: P[] = []
  for (const s of segments) if (s.length >= best.length) best = s
  return best
}

/**
 * Leaves the journey from and to home off a round trip. Home is the first cleaned point, and exists only when the
 * trip starts and ends within HOME_KM of it, goes at least AWAY_KM away, and spends most of its points (more than
 * half) over HOME_KM from it. Then every point within HOME_KM of home that falls within 48 h of the first or last
 * point is dropped. Returns `cleaned` itself when there is no home.
 */
export function trimHome<P extends RoutePoint>(cleaned: P[]): P[] {
  if (cleaned.length < 2) return cleaned
  const home = cleaned[0]
  const last = cleaned[cleaned.length - 1]
  if (haversineKm(home, last) > HOME_KM) return cleaned
  if (!cleaned.some((p) => haversineKm(home, p) >= AWAY_KM)) return cleaned
  if (cleaned.filter((p) => haversineKm(home, p) > HOME_KM).length * 2 <= cleaned.length) return cleaned
  return cleaned.filter((p) =>
    !(haversineKm(home, p) <= HOME_KM && (p.t - home.t <= HOME_WINDOW_MS || last.t - p.t <= HOME_WINDOW_MS)))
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
  return fit(points, area, marginMm).xy
}

/** Page mm per km of projectRoute's fit (0 when every point is at one spot). */
export function routeScale(points: RoutePoint[], area: Box, marginMm: number): number {
  return fit(points, area, marginMm).mmPerKm
}

function fit(points: RoutePoint[], area: Box, marginMm: number): { xy: { x: number; y: number }[]; mmPerKm: number } {
  if (!points.length) return { xy: [], mmPerKm: 0 }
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
  return { xy: km.map((p) => ({ x: cx + (p.x - x0 - spanX / 2) * s, y: cy + (p.y - y0 - spanY / 2) * s })), mmPerKm: s }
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

// ---------------------------------------------------------------------------------------------------------------
// The page

export const MAP_TITLE = 'Our route'

/** Band (mm) under the map kept for the scale bar and the distance line. */
const BAND_MM = 14
const MARGIN_MM = 6
const LINE_MM = 1.2
const DOT_MM = 3
const FINE_MM = 0.8
/** Day number boxes: `dx` from the dot sideways, `upDy`/`downDy` from it up or down. */
const NUM = { dx: 1.5, upDy: -7, downDy: 1, w: 7, h: 6, pt: 11 }
const STICKER_MM = 10
/** Where the sticker's point is, as fractions of its box: the pin's tip, the flag pole's foot (Twemoji 36-unit art). */
const PIN_TIP = { x: 18 / 36, y: 35 / 36 }
const FLAG_FOOT = { x: 5 / 36, y: 1 }
/** North arrow and "N" in the last `w` mm of the title row. */
const ARROW = { w: 14, shaft: 12, barb: 3, top: 0.5, inset: 3.5, nW: 7, nH: 6, nPt: 12 }
/** How far (mm) along each leg the route line's extra points sit either side of a photo spot. */
const TURN_MM = 0.8

/**
 * The route line's points with one extra point TURN_MM before and after each middle point along its legs (at most
 * half the leg), so the drawn curve, which runs through midpoints, turns tightly at each photo spot and passes
 * within about TURN_MM / 4 of it.
 */
function tightTurns(pts: { x: number; y: number }[]): number[] {
  const out: number[] = []
  const toward = (v: { x: number; y: number }, a: { x: number; y: number }) => {
    const len = Math.hypot(a.x - v.x, a.y - v.y)
    const d = Math.min(TURN_MM, len / 2)
    return len ? [v.x + ((a.x - v.x) / len) * d, v.y + ((a.y - v.y) / len) * d] : [v.x, v.y]
  }
  pts.forEach((v, i) => {
    if (i === 0 || i === pts.length - 1) { out.push(v.x, v.y); return }
    out.push(...toward(v, pts[i - 1]), v.x, v.y, ...toward(v, pts[i + 1]))
  })
  return out
}

/** Where the map is drawn: the safe box below the title, less the band at the bottom. */
export const mapArea = (s: Box): Box => { const a = belowTitle(s); return { ...a, h: a.h - BAND_MM } }

const clampInto = (b: Box, a: Box): Box => ({
  ...b,
  x: Math.min(Math.max(b.x, a.x), a.x + a.w - b.w),
  y: Math.min(Math.max(b.y, a.y), a.y + a.h - b.h),
})

/** "About N km between photo spots" (a whole km, or one decimal below 10 km), as what it says. */
function distanceSaid(points: RoutePoint[]): Said {
  let km = 0
  for (let i = 1; i < points.length; i++) km += haversineKm(points[i - 1], points[i])
  return { key: 'routeLine', args: [km] }
}

/**
 * The Route map special page: per drawn day a line (joined from the previous drawn day's last point), a dot and a
 * number at the day's first spot; a pin and a flag at the ends; a north arrow in the title row; a scale bar and the
 * distance under the map. Only page mm reach the elements: no latitude or longitude is kept.
 */
export function routeMapPage(book: Book, items: MediaItem[], side: 'left' | 'right'): Page {
  const s = safeBox(book, side)
  const els: Element[] = [title(book, s, { key: 'specialTitle', args: ['map'] }, s.w - ARROW.w)]
  const points = routePoints(book, items)
  if (!points.length) return specialPage(book, els)
  const area = mapArea(s)
  const xy = projectRoute(points, area, MARGIN_MM)
  const mmPerKm = routeScale(points, area, MARGIN_MM)
  const ink = STYLES[book.theme].ink
  const colour = (day: number) => ROUTE_COLOURS[(day - 1) % ROUTE_COLOURS.length]

  // Drawn days in order, each with the indices of its points.
  const days: { day: number; at: number[] }[] = []
  points.forEach((p, i) => {
    const last = days[days.length - 1]
    if (last && last.day === p.day) last.at.push(i)
    else days.push({ day: p.day, at: [i] })
  })

  const firstAt = 0, lastAt = xy.length - 1
  const sticker = (stickerId: string, p: { x: number; y: number }, at: { x: number; y: number }): Element => ({
    id: uid(), type: 'sticker', stickerId, rotation: 0,
    // Kept inside the safe box; a point at the map's top edge may put the sticker in the gap under the title.
    box: clampInto({ x: p.x - at.x * STICKER_MM, y: p.y - at.y * STICKER_MM, w: STICKER_MM, h: STICKER_MM }, s),
  })
  const numberBox = (i: number): Box => {
    const p = xy[i]
    // At the pin's or the flag's point (both drawn above it), down-right, or down-left at the map's right edge.
    if (i === firstAt || i === lastAt) {
      const right = p.x + NUM.dx
      const x = right + NUM.w > area.x + area.w ? p.x - NUM.dx - NUM.w : right
      return { x, y: p.y + NUM.downDy, w: NUM.w, h: NUM.h }
    }
    const up = p.y + NUM.upDy
    return { x: p.x + NUM.dx, y: up < area.y ? p.y + NUM.downDy : up, w: NUM.w, h: NUM.h }
  }

  // Per drawn day its line, dot and number side by side, so leaving a day out means deleting neighbouring elements.
  days.forEach((d, k) => {
    const from = k ? [days[k - 1].at[days[k - 1].at.length - 1]] : []
    const at = [...from, ...d.at]
    // A lone first-day point has no line; its dot shows it.
    if (at.length > 1) {
      els.push(doodleFromStrokes(uid(), [{ color: colour(d.day), widthMm: LINE_MM, pts: tightTurns(at.map((i) => xy[i])) }], { simplify: false }))
    }
    const p = xy[d.at[0]]
    els.push(doodleFromStrokes(uid(), [{ color: colour(d.day), widthMm: DOT_MM, pts: [p.x, p.y] }]))
    els.push(text(book, clampInto(numberBox(d.at[0]), area), String(d.day), 'body', NUM.pt))
  })
  els.push(sticker('tw:1f4cd', xy[firstAt], PIN_TIP))
  els.push(sticker('tw:1f3c1', xy[lastAt], FLAG_FOOT))

  // North arrow at the right end of the title row, "N" to its left, both clear of the map.
  const ax = s.x + s.w - ARROW.inset
  const tip = s.y + ARROW.top
  const barb = ARROW.barb * Math.SQRT1_2
  els.push(doodleFromStrokes(uid(), [
    { color: ink, widthMm: FINE_MM, pts: [ax, tip + ARROW.shaft, ax, tip] },
    { color: ink, widthMm: FINE_MM, pts: [ax - barb, tip + barb, ax, tip] },
    { color: ink, widthMm: FINE_MM, pts: [ax + barb, tip + barb, ax, tip] },
  ]))
  const nY = tip + ARROW.shaft / 2 - ARROW.nH / 2
  els.push(saidText(book, { x: s.x + s.w - ARROW.w, y: nY, w: ARROW.nW, h: ARROW.nH }, { key: 'north' }, 'body', ARROW.nPt))

  // Scale bar at the bottom-left under the map, its label under it.
  const bar = scaleBar(mmPerKm > 0 ? area.w / mmPerKm : 0)
  const x0 = area.x + FINE_MM / 2, x1 = x0 + bar.km * mmPerKm, y = area.y + area.h + 3
  els.push(doodleFromStrokes(uid(), [
    { color: ink, widthMm: FINE_MM, pts: [x0, y, x1, y] },
    { color: ink, widthMm: FINE_MM, pts: [x0, y - 1, x0, y + 1] },
    { color: ink, widthMm: FINE_MM, pts: [x1, y - 1, x1, y + 1] },
  ]))
  els.push(text(book, { x: area.x, y: y + 1.5, w: 24, h: 5 }, bar.label, 'body', 10, { align: 'left' }))

  // Distance at the bottom-right.
  const said = distanceSaid(points)
  const dist = rendered(book, said)
  const w = s.w * 0.6
  els.push(saidText(book, { x: s.x + s.w - w, y: area.y + area.h + 2, w, h: 8 }, said, 'body', Math.min(11, fitWidth(dist, w, 0.5)), { align: 'right' }))
  return specialPage(book, els)
}
