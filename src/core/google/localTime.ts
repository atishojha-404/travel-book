// The day and time by the clock where a photo was taken, from Google's world time. In this order: the time in the file's
// name; the photo's place; the photo nearest in time of which clock and world time are both known; this device's zone.
import { parseWall, type MediaItem } from '../media'
import { deviceZone, offsetIn, zoneAt } from './zones'

const MIN = 60_000, QUARTER = 15 * MIN

/** The zone a file name's own clock time tells: a whole number of quarter hours from world time. */
function byName(utc: number, clock: { day: string; time: string } | null): number | null {
  if (!clock) return null
  const off = parseWall(`${clock.day}T${clock.time}`) - utc, zone = Math.round(off / QUARTER) * QUARTER
  return Math.abs(off - zone) <= 10_000 && zone >= -12 * 60 * MIN && zone <= 14 * 60 * MIN ? zone / MIN : null
}

const byPlace = (gps: readonly number[], utc: number): number | null => {
  const zone = gps.every(Number.isFinite) ? zoneAt(gps[0], gps[1]) : null
  return zone === null ? null : offsetIn(zone, utc)
}

/** Photos of which it is known how far the clock was from world time, in time order. */
function known(items: readonly MediaItem[], offsets: Record<string, number>): { utc: number; off: number }[] {
  const out: { utc: number; off: number }[] = []
  for (const i of items) {
    if (i.takenAt) {
      if (i.camera && offsets[i.camera]) continue // its clock was wrong
      const wall = parseWall(i.takenAt)
      if (i.utc !== undefined) out.push({ utc: i.utc, off: Math.round((wall - i.utc) / QUARTER) * 15 })
      else if (i.gps) { const off = byPlace(i.gps, wall); if (off !== null) out.push({ utc: wall - off * MIN, off }) }
    } else if (i.google && i.gps) {
      const off = byPlace(i.gps, i.google.utc)
      if (off !== null) out.push({ utc: i.google.utc, off })
    }
  }
  return out.sort((a, b) => a.utc - b.utc)
}

/** `inName`: a clock time in the file's name, whoever gave it, or null. */
export function localTimes(items: readonly MediaItem[], offsets: Record<string, number>, inName: (relPath: string) => { day: string; time: string } | null, home = deviceZone()): (i: MediaItem & { google: { utc: number } }) => { day: string; time: string } {
  let near: ReturnType<typeof known> | null = null
  const nearest = (utc: number): number | null => {
    near ??= known(items, offsets)
    if (!near.length) return null
    let lo = 0, hi = near.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (near[mid].utc < utc) lo = mid + 1; else hi = mid }
    const a = near[lo - 1], b = near[lo]
    return (!b || (a && utc - a.utc <= b.utc - utc) ? a : b).off
  }
  return (i) => {
    const { utc } = i.google
    const off = byName(utc, inName(i.relPath)) ?? (i.gps ? byPlace(i.gps, utc) : null) ?? nearest(utc) ?? offsetIn(home, utc)
    const [day, time] = new Date(utc + off * MIN).toISOString().split('T')
    return { day, time: time.slice(0, 8) }
  }
}
