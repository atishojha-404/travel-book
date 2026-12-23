// The day line under a day's heading: the date, and the day's highest altitude when it is notable.
import { dayLineText } from './lang'
import type { MediaItem } from './media'

/** The largest altitude (m) among the items, or null when none has one. Those in `airborne` (see ./flight) are left out, and
 * those without a time, which can't be told from a plane's window photos. */
export function highestAlt(items: MediaItem[], airborne?: ReadonlySet<string>): number | null {
  let most: number | null = null
  for (const i of items) if (i.alt !== undefined && !(i.dated && !i.dated.time) && !airborne?.has(i.id) && (most === null || i.alt > most)) most = i.alt
  return most
}

/** 'YYYY-MM-DD' -> 'Wed 14 Oct 2026', plus ' · up to 4,380 m' when highestM is 1,000 m or more (rounded to 10).
 * English; a book language's day line is `dayLineText` (./lang), from which height counts as notable. */
export const dayLine = (isoDate: string, highestM: number | null): string => dayLineText('en', isoDate, highestM)
