// The day line under a day's heading: the date, and the day's highest altitude when it is notable.
import { MONTHS } from './dates'
import type { MediaItem } from './media'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** From this height (m) an altitude is worth a mention; "up to 4 m" on a beach day is noise. */
const NOTABLE_M = 1000

/** The largest altitude (m) among the items, or null when none has one. */
export function highestAlt(items: MediaItem[]): number | null {
  let most: number | null = null
  for (const i of items) if (i.alt !== undefined && (most === null || i.alt > most)) most = i.alt
  return most
}

/** 'YYYY-MM-DD' -> 'Wed 14 Oct 2026', plus ' · up to 4,380 m' when highestM is 1,000 m or more (rounded to 10). */
export function dayLine(isoDate: string, highestM: number | null): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  // UTC fields of a UTC date, so the viewer's timezone can never shift the weekday.
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  const date = `${weekday} ${d} ${MONTHS[m - 1]} ${y}`
  if (highestM === null || !(highestM >= NOTABLE_M)) return date
  return `${date} · up to ${(Math.round(highestM / 10) * 10).toLocaleString('en-US')} m`
}
