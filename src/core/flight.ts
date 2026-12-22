// Which photos were taken from a plane, so that a window photo's height is not read as a height the trip reached.
import { haversineKm, validFix } from './layout/routeMap'
import { correctedTime, type MediaItem } from './media'

/** Over this recorded speed a photo is in the air. */
const AIR_KMH = 250
/** A neighbour must be more than this much lower... */
const DROP_M = 1000
/** ...at least this long before or after... */
const MIN_GAP_MS = 60_000
/** ...and the leg to it faster than this. */
const LEG_KMH = 300
/** Past this gap no leg can be fast enough: half way round the world is about 20,000 km. */
const MAX_GAP_MS = (20_100 / LEG_KMH) * 3_600_000

interface Fix { id: string; /** Corrected wall clock. */ t: number; /** World time, if the camera's clock is trusted. */ utc?: number; lat: number; lon: number; alt: number }

/**
 * How long `b` is after `a` (negative: before). World time where both photos have it: wall clocks also move with the
 * time zone, which slows a flight east down and puts the end of a flight west before its window photos.
 */
const after = (a: Fix, b: Fix): number =>
  a.utc !== undefined && b.utc !== undefined ? b.utc - a.utc : b.t - a.t

/**
 * The ids of the dated photos with GPS that were taken in the air: their own speed says so, or on each side in time
 * the nearest much lower photo is a flight away. Needing both sides keeps the mountain town one flew up to on the
 * ground. Pass all the trip's photos, picked or not: an airport photo nobody picked still gives a flight away.
 */
export function inTheAir(items: MediaItem[], offsets: Record<string, number>): Set<string> {
  const air = new Set<string>()
  const fixes: Fix[] = []
  for (const i of items) {
    const t = correctedTime(i, offsets)?.getTime()
    if (t === undefined || !i.gps) continue
    if (i.speedKmh !== undefined && i.speedKmh > AIR_KMH) air.add(i.id)
    else if (i.alt !== undefined && validFix(i.gps)) fixes.push({ id: i.id, t, utc: i.camera && offsets[i.camera] ? undefined : i.utc, lat: i.gps[0], lon: i.gps[1], alt: i.alt })
  }
  fixes.sort((a, b) => a.t - b.t)

  // The most by which `after` can differ from the difference of the wall clocks: how far apart the time zones are.
  const zones = fixes.flatMap((f) => (f.utc === undefined ? [] : [f.t - f.utc]))
  const slack = zones.reduce((m, z) => Math.max(m, z), -Infinity) - zones.reduce((m, z) => Math.min(m, z), Infinity)
  const reach = zones.length ? slack : 0

  /** Whether the nearest much lower photo is a flight away on both sides in time. */
  const flown = (at: number): boolean => {
    const p = fixes[at]
    const near: { gap: number; q: Fix | null }[] = [{ gap: MAX_GAP_MS, q: null }, { gap: MAX_GAP_MS, q: null }] // before, after
    for (const step of [-1, 1]) {
      const own = near[step < 0 ? 0 : 1]
      for (let k = at + step; k >= 0 && k < fixes.length; k += step) {
        const q = fixes[k]
        // Past the reach of the time zones the photos are all on this side, and none can be nearer.
        if (Math.abs(q.t - p.t) - reach > own.gap) break
        if (p.alt - q.alt <= DROP_M) continue
        const d = after(p, q)
        const side = near[d < 0 ? 0 : 1]
        const gap = Math.abs(d)
        if (gap >= MIN_GAP_MS && (gap < side.gap || (!side.q && gap === side.gap))) { side.gap = gap; side.q = q }
      }
    }
    return near.every(({ gap, q }) => q !== null && haversineKm(p, q) / (gap / 3_600_000) > LEG_KMH)
  }
  fixes.forEach((p, i) => { if (flown(i)) air.add(p.id) })
  return air
}
