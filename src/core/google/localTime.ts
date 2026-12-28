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

/** 0, 0 is what is written for no place. */
const zoneOf = (gps: readonly number[] | undefined): string | null => (gps && gps.every(Number.isFinite) && (gps[0] !== 0 || gps[1] !== 0) ? zoneAt(gps[0], gps[1]) : null)

const byZone = (zone: string | null, utc: number): number | null => (zone === null ? null : offsetIn(zone, utc))

/** Photos of which it is known how far the clock was from world time, in time order; by their zone where that is known, as its hours change with the season. */
function known(items: readonly MediaItem[], offsets: Record<string, number>): { utc: number; off: number; zone: string | null }[] {
  const out: ReturnType<typeof known> = []
  for (const i of items) {
    const zone = zoneOf(i.gps)
    if (i.takenAt) {
      if (i.camera && offsets[i.camera]) continue // its clock was wrong
      const wall = parseWall(i.takenAt)
      if (i.utc !== undefined) {
        const off = Math.round((wall - i.utc) / QUARTER) * 15
        // A clock that was not set to the place's time counts as it was.
        out.push({ utc: i.utc, off, zone: zone !== null && offsetIn(zone, i.utc) === off ? zone : null })
      } else if (zone !== null) { const off = offsetIn(zone, wall); out.push({ utc: wall - off * MIN, off, zone }) }
    } else if (i.google && zone !== null) out.push({ utc: i.google.utc, off: offsetIn(zone, i.google.utc), zone })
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
    const { off, zone } = !b || (a && utc - a.utc <= b.utc - utc) ? a : b
    return zone === null ? off : offsetIn(zone, utc)
  }
  return (i) => {
    const { utc } = i.google
    const off = byName(utc, inName(i.relPath)) ?? byZone(zoneOf(i.gps), utc) ?? nearest(utc) ?? offsetIn(home, utc)
    const [day, time] = new Date(utc + off * MIN).toISOString().split('T')
    return { day, time: time.slice(0, 8) }
  }
}
