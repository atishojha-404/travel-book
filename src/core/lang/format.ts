// Dates, numbers and the PDF-time lines in a book language. Dates are 'YYYY-MM-DD' strings, split and never parsed,
// so no timezone can shift a day; no Intl formatting, so every browser prints the same words.
import { WORDS, type LangId } from './words'

/** From this height (m) the day line mentions it, as dayLine.ts does. */
const NOTABLE_M = 1000

const THOUSANDS: Record<LangId, string> = { en: ',', hi: ',', ne: ',', fr: '\u00a0', es: '.', de: '.' }
const DECIMAL: Record<LangId, string> = { en: '.', hi: '.', ne: '.', fr: ',', es: ',', de: ',' }

/** Year, month index (0–11) and day of an ISO date. */
function parts(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number)
  return { y, m: m - 1, d }
}

/** `{n}`-style placeholders filled from `vals`. */
export const fill = (t: string, vals: Record<string, string | number>): string =>
  t.replace(/\{(\w+)\}/g, (all, k: string) => (k in vals ? String(vals[k]) : all))

/** The day number: French writes the 1st as `1er`, German follows every day number with a full stop. */
function dayNum(lang: LangId, d: number): string {
  if (lang === 'fr' && d === 1) return '1er'
  if (lang === 'de') return `${d}.`
  return String(d)
}

/** A whole number with the language's thousands mark. */
function grouped(lang: LangId, n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS[lang])
}

/** '5 Nov', '5. Nov.', '1er nov.'. */
export function dayMonth(lang: LangId, iso: string): string {
  const { m, d } = parts(iso)
  return `${dayNum(lang, d)} ${WORDS[lang].shortMonths[m]}`
}

/** '5 Nov 2024'. */
export function shortDate(lang: LangId, iso: string): string {
  return `${dayMonth(lang, iso)} ${parts(iso).y}`
}

/** '5 November 2024', '5 de noviembre de 2024'. */
function fullDate(lang: LangId, iso: string): string {
  const { y, m, d } = parts(iso)
  const month = WORDS[lang].months[m]
  return lang === 'es' ? `${d} de ${month} de ${y}` : `${dayNum(lang, d)} ${month} ${y}`
}

/** The day line: 'Thu 14 Nov 2024', plus the height (rounded to 10) when highestM is 1,000 m or more. */
export function dayLineText(lang: LangId, iso: string, highestM: number | null): string {
  const { y, m, d } = parts(iso)
  // UTC fields of a UTC date, so the viewer's timezone can never shift the weekday.
  const weekday = WORDS[lang].weekdays[new Date(Date.UTC(y, m, d)).getUTCDay()]
  const date = `${weekday} ${shortDate(lang, iso)}`
  if (highestM === null || !(highestM >= NOTABLE_M)) return date
  return date + fill(WORDS[lang].height, { h: grouped(lang, Math.round(highestM / 10) * 10) })
}

/** A trip's date range, as the cover and back cover print it (today's `formatRange`). */
export function dateRange(lang: LangId, [a, b]: [string, string]): string {
  const s = parts(a), e = parts(b)
  if (a === b) return fullDate(lang, a)
  if (s.y === e.y && s.m === e.m) {
    const month = WORDS[lang].months[s.m]
    if (lang === 'es') return `${s.d} – ${e.d} de ${month} de ${s.y}`
    if (lang === 'de') return `${dayNum(lang, s.d)}–${dayNum(lang, e.d)} ${month} ${s.y}`
    return `${dayNum(lang, s.d)} – ${dayNum(lang, e.d)} ${month} ${s.y}`
  }
  if (s.y === e.y) return `${dayMonth(lang, a)} – ${dayMonth(lang, b)} ${s.y}`
  return `${shortDate(lang, a)} – ${shortDate(lang, b)}`
}

/** A chapter's dates: '3–5 Nov', '30 Oct – 2 Nov', or short date – short date across two years. */
export function chapterRange(lang: LangId, first: string, last: string): string {
  const a = parts(first), b = parts(last)
  if (a.y !== b.y) return `${shortDate(lang, first)} – ${shortDate(lang, last)}`
  if (a.m !== b.m) return `${dayMonth(lang, first)} – ${dayMonth(lang, last)}`
  return `${dayNum(lang, a.d)}–${dayNum(lang, b.d)} ${WORDS[lang].shortMonths[a.m]}`
}

/** A distance's number: whole from 10 km, one decimal below, with the language's decimal mark. */
export function kmNumber(lang: LangId, value: number): string {
  const n = value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  return String(n).replace('.', DECIMAL[lang])
}

/** '3.4 km', '3,4 km', '86 km'. */
export function km(lang: LangId, value: number): string {
  return `${kmNumber(lang, value)} km`
}

/** The friend-copy line on a copy's cover: "Asha's copy". */
export function copyLine(lang: LangId, name: string): string {
  return fill(WORDS[lang].copyLine, { name })
}

/** 'Volume 2 · Days 7–12', 'Volume 2 · Day 7' or 'Volume 2' (lo and hi null: no days). */
export function volumeLine(lang: LangId, v: number, lo: number | null, hi: number | null): string {
  const w = WORDS[lang]
  const volume = fill(w.volume, { n: v })
  if (lo === null || hi === null) return volume
  return `${volume} · ${lo === hi ? fill(w.day, { n: lo }) : fill(w.days, { a: lo, b: hi })}`
}

/** The label of a photo the PDF could not find. */
export function photoMissing(lang: LangId): string {
  return WORDS[lang].photoMissing
}
