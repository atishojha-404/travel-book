// Date labels shared by the layout and the screens. Dates are 'YYYY-MM-DD' strings (local wall-clock days):
// they are split, never parsed into a Date, so the viewer's timezone can never shift the day.
import { shortDate as shortDateIn } from './lang'

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** 'YYYY-MM-DD' -> '5 Nov 2024' (English; `shortDate` in ./lang takes a book language). */
export const shortDate = (iso: string): string => shortDateIn('en', iso)
