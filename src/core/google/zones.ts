// The clock at a place, without asking anyone: the time zone of the nearest place it is known of, and the browser's own
// rules for that zone. Next to a border it can be the neighbour's.
import { ZONE_POINTS } from './zonePoints'

const MIN = 60_000
let points: { zone: string; lat: number; lon: number }[] | null = null
const load = () => (points ??= ZONE_POINTS.split('\n').flatMap((line) => {
  const [zone, ...n] = line.split(' ')
  return Array.from({ length: n.length / 2 }, (_, i) => ({ zone, lat: +n[2 * i], lon: +n[2 * i + 1] }))
}))

const formats = new Map<string, Intl.DateTimeFormat | null>()
/** Null for a zone this browser does not know, as older ones don't know the newest. */
function formatOf(zone: string): Intl.DateTimeFormat | null {
  let f = formats.get(zone)
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    } catch { f = null }
    formats.set(zone, f)
  }
  return f
}

const near = new Map<string, string | null>()
/** The time zone at a place; null only when the browser knows none. */
export function zoneAt(lat: number, lon: number): string | null {
  const key = `${lat.toFixed(1)} ${lon.toFixed(1)}`
  let zone = near.get(key)
  if (zone === undefined) {
    const narrow = Math.cos((lat * Math.PI) / 180)
    let least = Infinity
    zone = null
    for (const p of load()) {
      const across = ((((p.lon - lon + 180) % 360) + 360) % 360 - 180) * narrow, up = p.lat - lat, d = across * across + up * up
      if (d < least && formatOf(p.zone)) { least = d; zone = p.zone }
    }
    near.set(key, zone)
  }
  return zone
}

/** How far a zone's clock is ahead of world time at that moment, in minutes. */
export function offsetIn(zone: string, utc: number): number {
  const f = formatOf(zone)
  if (!f) return 0
  const at: Record<string, number> = {}
  for (const { type, value } of f.formatToParts(utc)) at[type] = Number(value)
  return Math.round((Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second) - utc) / MIN)
}

export const deviceZone = (): string => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}
