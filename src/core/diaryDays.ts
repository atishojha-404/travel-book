// Which day of the book each part of a pasted diary goes to, and the faint line it gets there
// (docs/superpowers/specs/2026-12-30-paste-diary-design.md, "Which day a part goes to"). What is not sure waits for the person.
import { MONTHS, isRealDay } from './dates'
import { dayPlace } from './dayPlace'
import { fold, isoOf, readDay, readSpan, readWeekday } from './diaryDates'
import { dayMonth, langOf, say, shortDate } from './lang'
import type { MediaItem } from './media'
import type { Book } from './model'
import { countOf, saidDate, type DiaryPart, type Split, type TripDay } from './pasteDiary'
import { realDayDate } from './pieces'
import { writtenAnswers } from './prompts'

/** Days after the last one that still go with it: the journey home, a rest. */
const AFTER_DAYS = 7

/**
 * The days of the book in day order, each with its real date and a label: `Day 3 · 5 Nov · Lukla`, or `Day 4` without a date.
 * Reads every photo for each day, so work it out once.
 */
export function tripDays(book: Book, items: MediaItem[]): (TripDay & { label: string })[] {
  const days = [...new Set(book.pages.flatMap((p) => (p.day === undefined ? [] : [p.day])))].sort((a, b) => a - b)
  return days.map((day) => {
    const real = realDayDate(book, day, items)
    const date = real && isRealDay(real) ? real : null
    const shown = date && `${+date.slice(8)} ${MONTHS[+date.slice(5, 7) - 1]}`
    return { day, date, label: [`Day ${day}`, shown, dayPlace(book, day)].filter(Boolean).join(' · ') }
  })
}

/**
 * What there is to say about where a part starts: `before` goes with the day before its date, `outside` has a date that is not in
 * the trip, `already` stands in the book, `count` waits for the answer to `askCount`.
 */
export type Why = 'before' | 'outside' | 'already' | 'count' | null

/** `day` null waits for the person; 'out' is left out. */
export interface Placed { part: DiaryPart; day: number | null | 'out'; why: Why }

/** The first "Day 3" that is another day when every day is counted than by the book's numbers; both as YYYY-MM-DD. */
export interface AskCount { dayN: number; everyDay: string; book: string }

const plusDays = (iso: string, n: number): string => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10)

/** Where a date goes in a trip whose dated days are `days`, in date order and one for each date. */
function byDate(days: { day: number; date: string }[], date: string): { day: number | null; why: Why } {
  const before = days.filter((d) => d.date <= date).pop()
  if (!before || date > plusDays(days[days.length - 1].date, AFTER_DAYS)) return { day: null, why: 'outside' }
  return { day: before.day, why: before.date === date ? null : 'before' }
}

/** The date of day 1 when every day is counted: that of the first dated day, less the undated ones that stand before it. */
function countedFrom(trip: TripDay[]): string | null {
  const first = trip.filter((d) => d.date !== null).sort((a, b) => (a.date! < b.date! ? -1 : 1))[0]
  return first ? plusDays(first.date!, trip.some((d) => d.date === null && d.day < first.day) ? 1 - first.day : 0) : null
}

/** The date a part is about: its own, or that of its "Day 3" when every day is counted; null when neither is known. */
export function partDate(part: DiaryPart, split: Split, trip: TripDay[]): string | null {
  if (part.date || part.dayN === null || part.asks) return part.date
  const start = split.dayOne ?? countedFrom(trip)
  return start ? plusDays(start, part.dayN - 1) : null
}

const noSpaces = (s: string): string => s.replace(/\s+/g, '')

/** Whether words stand in one day's answers, read one after the other, from the start of an answer to the end of one. */
function inTheBook(book: Book, trip: TripDay[]): (text: string) => boolean {
  const days = trip.map(({ day }) => {
    const answers = writtenAnswers(book, day).map(noSpaces)
    const starts: number[] = [], ends = new Set<number>()
    let at = 0
    for (const a of answers) { starts.push(at); at += a.length; ends.add(at) }
    return { all: answers.join(''), starts, ends }
  }).filter((d) => d.all)
  return (text) => {
    const words = days.length ? noSpaces(text) : ''
    return words !== '' && days.some((d) => d.starts.some((s) => d.ends.has(s + words.length) && d.all.startsWith(words, s)))
  }
}

/**
 * The day each part starts on. `trip` is `tripDays`, worked out before the paste; `countsAll` the person's answer to `askCount`:
 * whether the diary's "Day 3" counts every day, or is the book's Day 3. The question stays when it is answered, so that the
 * answer can be changed; without the question an answer says nothing.
 */
export function placeParts(book: Book, split: Split, trip: TripDay[], countsAll?: boolean): { places: Placed[]; askCount: AskCount | null } {
  const dated: { day: number; date: string }[] = []
  // Two days can have one date: the first takes it.
  for (const { day, date } of trip) if (date && !dated.some((d) => d.date === date)) dated.push({ day, date })
  dated.sort((a, b) => (a.date < b.date ? -1 : 1))
  const byNumber = new Map(trip.map((d) => [d.day, d.date]))

  const first = dated[0]?.date
  // Parts with both a date and "Day 3" say how the diary counts. One alone that begins on another day than the trip may be a
  // slip, or a date the words speak of: then the person is asked.
  const { dayOne, by } = countOf(split.parts)
  const counted = countedFrom(trip), begins = dayOne ?? counted
  const settled = dayOne !== null && (dayOne === counted || new Set(by.map(saidDate)).size > 1)
  /** Day `n` when every day from the first is counted. */
  const everyDay = (n: number): string => plusDays(begins!, n - 1)
  /** Both ways of counting are the same on every day whose date is known. */
  const agree = trip.every((d) => d.date === null || d.date === everyDay(d.day))
  const has = inTheBook(book, trip)
  const already = new Set(split.parts.filter((p) => has(p.text)))

  // Those that do not count every day: then their numbers are the book's, or say nothing about others.
  const ownCount = by.length > 0 && !dayOne
  const asBook = ownCount && by.every((p) => byNumber.get(p.dayN!) === saidDate(p))

  let askCount: AskCount | null = null
  if (first && !settled && !ownCount && !agree) for (const p of split.parts) {
    if (p.dayN === null || p.date || p.asks || already.has(p)) continue
    const date = byNumber.get(p.dayN)
    if (date && date !== everyDay(p.dayN)) { askCount = { dayN: p.dayN, everyDay: everyDay(p.dayN), book: date }; break }
  }

  const placeOf = (p: DiaryPart): { day: number | null; why: Why } => {
    const n = p.dayN
    const numbered = n !== null && byNumber.has(n) ? n : null
    if (!first) return { day: numbered, why: null }
    // A date that is not sure must be the "Day 3" beside it by some count; the diary's own when it is settled or answered.
    if (p.date && p.unsure && p.date !== plusDays(counted!, n! - 1) && p.date !== byNumber.get(n!)
      && !((settled || (askCount && countsAll)) && p.date === everyDay(n!))) return { day: null, why: null }
    if (p.date) return byDate(dated, p.date)
    if (n === null || p.asks) return { day: null, why: null }
    if (p.maybe && (settled ? p.maybe !== everyDay(n) : ownCount && p.maybe !== byNumber.get(n))) return { day: null, why: null }
    if (settled) return byDate(dated, everyDay(n))
    if (ownCount) return { day: asBook ? numbered : null, why: null }
    const date = numbered === null ? null : byNumber.get(numbered)
    if (date && date === everyDay(n)) return { day: n, why: null }
    // No day left out: past the last day, or where pages were taken out, the calendar says which day it is.
    if (agree) return numbered === null ? byDate(dated, everyDay(n)) : { day: numbered, why: null }
    if (!askCount) return { day: null, why: null }
    if (countsAll === undefined) return { day: null, why: 'count' }
    return countsAll ? byDate(dated, everyDay(n)) : { day: numbered, why: null }
  }
  return { places: split.parts.map((part) => ({ part, ...(already.has(part) ? { day: 'out', why: 'already' } as const : placeOf(part)) })), askCount }
}

/** Whether a title starts with the days it is about, as that of a range does: "5–6 Nov: Rest", "Day 7-8: Down again". */
function saysItself(part: DiaryPart): boolean {
  const f = fold(part.title.slice(0, 80))
  if (part.date) {
    const year = +part.date.slice(0, 4)
    return readSpan(f, readWeekday(f, 0) ?? 0).some((x) => x.range && [true, false].some((dayFirst) => isoOf(x.date, year, dayFirst) === part.date))
  }
  return part.asks ? part.title.startsWith(part.asks) : readDay(f, 0).some((d) => d.range && d.n === part.dayN)
}

/**
 * The faint line of a part on day `day`: its title, and before it the part's own date, or its "Day 3", when that is not the
 * day it is put on, so that the book never says a wrong day. '' for none.
 */
export function faintLine(book: Book, part: DiaryPart, day: number, trip: TripDay[]): string {
  const lang = langOf(book), there = trip.find((d) => d.day === day)?.date ?? null
  let own = ''
  if (part.date) {
    // The same day of another year would look like the day's own.
    if (part.date !== there) own = part.date.slice(4) === there?.slice(4) ? shortDate(lang, part.date) : dayMonth(lang, part.date)
  } else if (part.asks) own = part.asks
  else if (part.dayN !== null && part.dayN !== day) own = say(lang, { key: 'day', args: [part.dayN] })
  return [own && !saysItself(part) ? own : '', part.title].filter(Boolean).join(' · ')
}
