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

interface Fix { id: string; /** Corrected wall clock. */ t: number; utc?: number; lat: number; lon: number; alt: number }

/** World time where both photos have it: wall clocks also move with the time zone, which hides a flight east. */
const gapMs = (a: Fix, b: Fix): number =>
  Math.abs(a.utc !== undefined && b.utc !== undefined ? a.utc - b.utc : a.t - b.t)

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
    else if (i.alt !== undefined && validFix(i.gps)) fixes.push({ id: i.id, t, utc: i.utc, lat: i.gps[0], lon: i.gps[1], alt: i.alt })
  }
  fixes.sort((a, b) => a.t - b.t)

  const flownTo = (at: number, step: 1 | -1): boolean => {
    const p = fixes[at]
    for (let k = at + step; k >= 0 && k < fixes.length; k += step) {
      const q = fixes[k]
      const gap = gapMs(p, q)
      if (gap > MAX_GAP_MS) return false
      if (gap >= MIN_GAP_MS && p.alt - q.alt > DROP_M) return haversineKm(p, q) / (gap / 3_600_000) > LEG_KMH
    }
    return false
  }
  fixes.forEach((p, i) => { if (flownTo(i, -1) && flownTo(i, 1)) air.add(p.id) })
  return air
}
