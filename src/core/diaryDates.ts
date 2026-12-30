// Reading the dates people write: "5 Nov", "Nov 5th, 2024", "5/11", "3 – 10 de noviembre", "Day 3", "९ नोभेम्बर", and the
// times and weekdays beside them, in the book's six languages at once. Everything reads at one place of a folded
// line and says where it ended; which lines are headings is for pasteDiary.ts to say.
import { LANGS, WORDS } from './lang'

/** A line made easy to compare: small letters, no Latin accents, plain spaces, dashes and figures. */
export interface Folded {
  s: string
  /** Where each character of `s` came from in the line, and the line's length at the end. */
  at: number[]
  /** The trip's years: "5 Nov 24" names one of them, or none. */
  years?: ReadonlySet<number>
}

const DASHES = /[\u2012-\u2015]/, HYPHENS = /[\u2010\u2011\u2212]/

function foldChar(c: string): string {
  if (/\s/.test(c)) return ' '
  if (DASHES.test(c)) return '–'
  if (HYPHENS.test(c)) return '-'
  if (c === '：') return ':'
  if (c >= '\u0966' && c <= '\u096f') return String(c.charCodeAt(0) - 0x966)
  return c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u093c]/g, '')
}

export function fold(line: string, years?: ReadonlySet<number>): Folded {
  const at: number[] = []
  let s = '', i = 0
  for (const c of line) {
    const f = c >= '!' && c <= '~' ? c.toLowerCase() : foldChar(c)
    for (let k = 0; k < f.length; k++) at.push(i)
    s += f
    i += c.length
  }
  at.push(line.length)
  return { s, at, years }
}

const word = (w: string): string => fold(w).s.replace(/[.॰]+$/, '')

// ——— Names ———

const MONTH = new Map<string, number>()
/** Month names too short to stand without their stop. */
const MONTH_STOP = new Map<string, number>()
const WEEKDAY = new Set<string>()
const NUMBER = new Map<string, number>()

const MORE_MONTHS: [number, string][] = [
  [1, 'Jänner jan'], [2, 'fev feb फरवरी फेब्रुवरी'], [3, 'mar mrz maerz'], [6, 'jun'], [7, 'jul juill'], [8, 'अगष्ट'],
  [9, 'sep sept setiembre सितम्बर सेप्टेम्वर'], [10, 'oct okt अक्तूबर अक्टुबर'], [11, 'नवम्बर नोभेम्वर'], [12, 'dec dez दिसम्बर डिसेम्वर'],
]
const STOPPED_MONTHS: [number, string][] = [[1, 'जन'], [2, 'फर'], [7, 'जुल'], [8, 'अग'], [9, 'सित'], [10, 'अक्टू'], [11, 'नव'], [12, 'दिस']]
const MORE_WEEKDAYS = 'sunday monday tuesday wednesday thursday friday saturday tues weds thur thurs '
  + 'dimanche lundi mardi mercredi jeudi vendredi samedi domingo lunes martes miércoles jueves viernes sábado '
  + 'sonntag montag dienstag mittwoch donnerstag freitag samstag sonnabend '
  + 'इतवार बृहस्पतिवार बृहस्पति वीरवार मङ्गल मंगल बिहि'

for (const l of LANGS) {
  const w = WORDS[l]
  for (const names of [w.months, w.shortMonths]) names.forEach((n, m) => MONTH.set(word(n), m + 1))
  for (const n of w.weekdays) WEEKDAY.add(word(n))
  w.numbers.forEach((n, i) => NUMBER.set(word(n), i + 1))
}
for (const [m, names] of MORE_MONTHS) for (const n of names.split(' ')) MONTH.set(word(n), m)
for (const [m, names] of STOPPED_MONTHS) for (const n of names.split(' ')) MONTH_STOP.set(word(n), m)
for (const n of MORE_WEEKDAYS.split(' ')) WEEKDAY.add(word(n))
for (const n of [...WEEKDAY]) if (/[\u0900-\u097f]/.test(n) && !n.endsWith('वार')) { WEEKDAY.add(`${n}वार`); WEEKDAY.add(`${n}बार`) }
for (const [n, i] of [['eins', 1], ['uno', 1]] as const) NUMBER.set(n, i)

// ——— Dates ———

/** A date as written: the day and month known, or two figures (`a/b`) whose order the whole text has to settle. */
export type RawDate = { d: number; m: number; y: number | null } | { a: number; b: number; y: number | null }

const pad = (n: number): string => String(n).padStart(2, '0')
/** Whether the day exists; without a year 29 February does. */
const real = (y: number | null, m: number, d: number): boolean =>
  m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y ?? 2024, m, 0)).getUTCDate()

/** The date as YYYY-MM-DD, `year` where it names none; null when there is no such day. */
export function isoOf(date: RawDate, year: number, dayFirst: boolean): string | null {
  const y = date.y ?? year
  const [d, m] = 'a' in date ? (dayFirst ? [date.a, date.b] : [date.b, date.a]) : [date.d, date.m]
  return real(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null
}

/** Years a trip can have. Later ones are years of the Bikram Sambat calendar, which is not read. */
const goodYear = (y: number): boolean => y >= 1900 && y <= 2055
const yearOf = (s: string | undefined): number | null => (s === undefined ? null : s.length === 2 ? +s + (+s > 55 ? 1900 : 2000) : +s)

const W = String.raw`([\p{L}\p{M}]+)`
const ORD = String.raw`(?:st|nd|rd|th|er|re|º|°|ª|\.)?`
const OF = String.raw`(?: (?:of|de)(?= ))?`
const SEP = String.raw`(?: ?[-–&/] ?| (?:to|and|et|y|bis|und|au|al|से|देखि|र) )`
// A height is no year: "6 Nov 2000 m up".
const YEAR = String.raw`(?:(?:, ?| )(?:del? )?((?:19|20)\d\d)(?!\d)(?! ?(?:k?m|ft|feet|met(?:re|er)s?)(?![\p{L}\p{M}])))?`
// "5 Nov 24" at the end or before a sign, "5 Nov '24" anywhere; "5 Nov 24 people came" and "7 Nov 24-hour ride" name none.
const SHORT_YEAR = String.raw`,? (?:['’‘](\d\d)(?![\d\p{L}\p{M}])|(\d\d)(?= ?(?:$|[|·•)\]*_]|[:.,–-](?: |$))))`
/** A number behind the sign after those two figures: "5 Nov 24, 25 or 26 people". After a colon they are the year all the same. */
const COUNT_ON = String.raw` ?[.,–-] (?=\d)`
const re = (s: string): RegExp => new RegExp(s, 'uy')
function match(r: RegExp, s: string, i: number): RegExpExecArray | null {
  r.lastIndex = i
  return r.exec(s)
}

const DAY_WORD = re(String.raw`(\d{1,2})${ORD}${OF} ?${W}([.॰]?)`)
const WORD_DAY = re(String.raw`${W}([.॰]?) ?(\d{1,2})(?!\d)(?:st|nd|rd|th)?(?![\p{L}\p{M}])(?![:.]\d)`)
const YEAR_AFTER = re(YEAR)
const SHORT_YEAR_AFTER = re(SHORT_YEAR)
const COUNT_ON_AFTER = re(COUNT_ON)
/** "5-Nov-2024", as spreadsheets write it. */
const DAY_HYPHEN_WORD = re(String.raw`(\d{1,2})-${W}(?:-(\d{4}|\d\d)(?!\d))?(?![\d\p{L}\p{M}-])`)
const ISO = re(String.raw`(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)`)
const SLASH = re(String.raw`(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d\d))?(?![\d/])`)
const HYPHEN = re(String.raw`(\d{1,2})-(\d{1,2})-(\d{4}|\d\d)(?![\d-])`)
const DOTS = re(String.raw`(\d{1,2})\.(\d{1,2})\.(?:(\d{4}|\d\d)(?!\d))?(?!\d)(?!\.\d)`)
const DAYS_WORD = re(String.raw`(\d{1,2})${ORD}${SEP}(\d{1,2})${ORD}${OF} ?${W}([.॰]?)`)
const TO_DAY = re(String.raw`${SEP}(\d{1,2})(?:st|nd|rd|th)?(?!\d)(?![\p{L}\p{M}])(?![:./]\d)`)
const DAYS_DOTS = re(String.raw`(\d{1,2})\.?${SEP}(\d{1,2}\.\d{1,2}\.)`)
const TO = re(SEP)

const monthOf = (w: string, stop: string): number | undefined => MONTH.get(w) ?? (stop ? MONTH_STOP.get(w) : undefined)

export interface Span {
  date: RawDate
  end: number
  /** The month was cut short with a full stop, which stands last: "5 Nov.". */
  stop: boolean
  /** More days than one; `date` is the first. */
  range: boolean
}

/** Whether a sign and a number that is no time and no date follow at `i`: then the figures before it are a number too. */
function countsOn(f: Folded, i: number): boolean {
  const m = match(COUNT_ON_AFTER, f.s, i)
  return m !== null && !readTime(f, i + m[0].length, '') && !readOne(f, i + m[0].length)
}

/** The year after a day and month, if one stands there. */
function withYear(f: Folded, d: number, m: number, end: number, stop: boolean): Span | null {
  let t = match(YEAR_AFTER, f.s, end)!
  let y = t[1] !== undefined && goodYear(+t[1]) ? +t[1] : null
  if (y === null) {
    const short = match(SHORT_YEAR_AFTER, f.s, end)
    const of = short && 2000 + +(short[1] ?? short[2])
    if (short && of && f.years?.has(of) && (short[1] !== undefined || !countsOn(f, end + short[0].length))) { t = short; y = of }
  }
  if (!real(y, m, d)) return null
  return { date: { d, m, y }, end: y === null ? end : end + t[0].length, stop: stop && y === null, range: false }
}

function figures(s: string, i: number): Span | null {
  const iso = match(ISO, s, i)
  if (iso) {
    const [y, m, d] = [+iso[1], +iso[3], +iso[4]]
    return goodYear(y) && real(y, m, d) ? { date: { d, m, y }, end: i + iso[0].length, stop: false, range: false } : null
  }
  const dots = match(DOTS, s, i)
  if (dots) {
    const [d, m, y] = [+dots[1], +dots[2], yearOf(dots[3])]
    return (y === null || goodYear(y)) && real(y, m, d) ? { date: { d, m, y }, end: i + dots[0].length, stop: false, range: false } : null
  }
  const two = match(SLASH, s, i) ?? match(HYPHEN, s, i)
  if (!two) return null
  const [a, b, y] = [+two[1], +two[2], yearOf(two[3])]
  if ((y !== null && !goodYear(y)) || (!real(y, b, a) && !real(y, a, b))) return null
  return { date: { a, b, y }, end: i + two[0].length, stop: false, range: false }
}

/** One date at `i`. */
function readOne(f: Folded, i: number): Span | null {
  const s = f.s
  if (s[i] >= '0' && s[i] <= '9') {
    const dw = match(DAY_WORD, s, i)
    const m = dw ? monthOf(dw[2], dw[3]) : undefined
    if (dw && m) return withYear(f, +dw[1], m, i + dw[0].length, dw[3] !== '')
    const hw = match(DAY_HYPHEN_WORD, s, i), hm = hw ? MONTH.get(hw[2]) : undefined
    if (hw && hm) {
      const y = yearOf(hw[3])
      return (y === null || goodYear(y)) && real(y, hm, +hw[1]) ? { date: { d: +hw[1], m: hm, y }, end: i + hw[0].length, stop: false, range: false } : null
    }
    return figures(s, i)
  }
  const wd = match(WORD_DAY, s, i)
  const m = wd ? monthOf(wd[1], wd[2]) : undefined
  return wd && m ? withYear(f, +wd[3], m, i + wd[0].length, false) : null
}

/** `first` with the year of `last` when it has none: "30 Dec – 2 Jan 2025" starts in 2024. */
function yearFrom(first: RawDate, last: RawDate): RawDate {
  if (first.y !== null || last.y === null) return first
  if ('a' in first || 'a' in last) return { ...first, y: last.y }
  const y = first.m > last.m ? last.y - 1 : last.y
  return real(y, first.m, first.d) ? { ...first, y } : first
}

function readRange(f: Folded, i: number, one: Span | null): Span | null {
  const s = f.s
  if (one) {
    const to = match(TO, s, one.end)
    if (to) {
      const j = one.end + to[0].length
      const last = readOne(f, readWeekday(f, j) ?? j)
      if (last && !last.range) return { date: yearFrom(one.date, last.date), end: last.end, stop: last.stop, range: true }
    }
  }
  const dw = match(DAYS_WORD, s, i)
  if (dw && +dw[1] < +dw[2]) {
    const m = monthOf(dw[3], dw[4])
    const last = m ? withYear(f, +dw[2], m, i + dw[0].length, dw[4] !== '') : null
    if (last && +dw[1] >= 1) return { ...last, date: { ...last.date, d: +dw[1] } as RawDate, range: true }
  }
  const dd = match(DAYS_DOTS, s, i)
  if (dd) {
    const last = figures(s, i + dd[0].length - dd[2].length)
    if (last && 'd' in last.date && +dd[1] >= 1 && +dd[1] < last.date.d) return { ...last, date: { ...last.date, d: +dd[1] }, range: true }
  }
  // "Nov 5-6": the year stands after the second day.
  const wd = match(WORD_DAY, s, i)
  const m = wd ? monthOf(wd[1], wd[2]) : undefined
  if (wd && m) {
    const end = i + wd[0].length, to = match(TO_DAY, s, end)
    if (to && +to[1] > +wd[3]) {
      const last = withYear(f, +to[1], m, end + to[0].length, false)
      if (last && +wd[3] >= 1) return { ...last, date: { ...last.date, d: +wd[3] } as RawDate, range: true }
    }
  }
  return null
}

/** Figures too loose for a heading, "4.11": they may be a time or a distance. */
const LOOSE = re(String.raw`(\d{1,2})\.(\d{1,2})(?![\d.])(?! ?(?:k?m|ft|miles?|l|kg|h|am|pm)(?![\p{L}\p{M}]))`)
export function readLoose(f: Folded, i: number): RawDate | null {
  const m = match(LOOSE, f.s, i)
  return m && real(null, +m[2], +m[1]) ? { d: +m[1], m: +m[2], y: null } : null
}

/** What can be read as a date at `i`, the longest first: a range, then its first date alone. */
export function readSpan(f: Folded, i: number): Span[] {
  const one = readOne(f, i)
  return [readRange(f, i, one), one].filter((x) => x !== null)
}

// ——— "Day 3" ———

const DAY_NAMES = 'day|jour|dia|tag|दिन'
const DAY_N = re(String.raw`(?:${DAY_NAMES})(?: ?(\d{1,3})| ([\p{L}\p{M}]+))(?![\d\p{L}\p{M}])(?![:.]\d)`)
const N_DAY = re(String.raw`(\d{1,3})(?:\. ?|(?:er|eme|e|re|nd|nde) )(?:tag|jour)(?![\p{L}\p{M}])`)
const DAYS_N = re(String.raw`(?:${DAY_NAMES}|days|jours|dias|tage) ?(\d{1,3})${SEP}(\d{1,3})(?![\d\p{L}\p{M}])(?![:./]\d)`)
const CLOSE = re(String.raw`(?:[-–&/]| (?:to|and|et|y|bis|und|au|al|से|देखि|र) )\d`)

export interface DaySpan { n: number; end: number; range: boolean }

/** What can be read as "Day 3" at `i`, the longest first. */
export function readDay(f: Folded, i: number): DaySpan[] {
  const out: DaySpan[] = []
  const r = match(DAYS_N, f.s, i)
  // "Day 1 – 5–6 Nov" is day 1 and a date of its own: the figures that stand close belong together.
  // So is "Day 3 - 8 Nov".
  const second = r ? i + r[0].length - r[2].length : 0
  const apart = r !== null && (readOne(f, second) !== null || (/^\D+\d+ /.test(r[0]) && match(CLOSE, f.s, i + r[0].length) !== null))
  if (r && !apart && +r[1] >= 1 && +r[1] < +r[2]) out.push({ n: +r[1], end: i + r[0].length, range: true })
  const m = match(DAY_N, f.s, i) ?? match(N_DAY, f.s, i), said = m?.[1] ?? m?.[2]
  const n = said ? NUMBER.get(said) ?? +said : 0
  if (m && n >= 1) out.push({ n, end: i + m[0].length, range: false })
  return out
}

// ——— Weekdays and times ———

const WEEKDAY_AT = re(String.raw`${W}[.॰]?`)
const AFTER_WEEKDAY = re(String.raw`(?: ?[,–-])? *`)

/** Where a weekday at `i` and the comma after it end; null when there is none. */
export function readWeekday(f: Folded, i: number): number | null {
  const end = weekdayEnd(f, i)
  return end === null ? null : end + match(AFTER_WEEKDAY, f.s, end)![0].length
}

/** Where a weekday at `i` ends, its full stop with it. */
export function weekdayEnd(f: Folded, i: number): number | null {
  const m = match(WEEKDAY_AT, f.s, i)
  return m && WEEKDAY.has(m[1]) ? i + m[0].length : null
}

export const isWeekday = (w: string): boolean => WEEKDAY.has(word(w))

const HOUR = String.raw`(?:[01]?\d|2[0-3])`
const PM = String.raw` ?[ap]\.? ?m(?:\.|(?![\p{L}\p{M}]))`
const TIME = re(String.raw`(?:(?:at|a|um|a las?) |t(?=\d\d:))?(?:${HOUR}:[0-5]\d(?::[0-5]\d(?:[.,]\d{1,9})?)?(?!\d)(?:${PM})?|${HOUR}\.[0-5]\d${PM}|${HOUR} ?h ?[0-5]\d(?!\d)|(?:1[0-2]|[1-9])${PM})`)
const ZONE = re(String.raw` ?(?:(?:gmt|utc)(?:[+-]\d{1,2}(?::?\d\d)?)?|[+-]\d\d:?\d\d|uhr|z)(?![\d\p{L}\p{M}])`)
const LETTERS_ZONE = re(' ?([a-z]{2,5})(?![\\d\\p{L}\\p{M}])')
const BRACKET_ZONE = re(' ?\\([a-z]{2,5}\\)')

/** A time at `i`, with "at" before it and the zone after it. Letters are a zone only as capitals, so the line itself is asked. */
export function readTime(f: Folded, i: number, line: string): { end: number } | null {
  const m = match(TIME, f.s, i)
  if (!m) return null
  let end = i + m[0].length
  const z = match(ZONE, f.s, end)
  if (z) end += z[0].length
  else {
    const l = match(LETTERS_ZONE, f.s, end)
    if (l && /^[A-Z]+$/.test(line.slice(f.at[end + l[0].length - l[1].length], f.at[end + l[0].length]))) end += l[0].length
  }
  const b = match(BRACKET_ZONE, f.s, end)
  if (b) end += b[0].length
  return { end }
}
