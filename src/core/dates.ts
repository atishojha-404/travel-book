// Date labels shared by the layout and the screens. Dates are 'YYYY-MM-DD' strings (local wall-clock days):
// they are split, never parsed into a Date, so the viewer's timezone can never shift the day.
import { shortDate as shortDateIn } from './lang'

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** A real calendar day written YYYY-MM-DD. */
export function isRealDay(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

/** 'YYYY-MM-DD' -> '5 Nov 2024' (English; `shortDate` in ./lang takes a book language). */
export const shortDate = (iso: string): string => shortDateIn('en', iso)
