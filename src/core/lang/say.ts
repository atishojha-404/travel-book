// `say`: every value the app writes into a book, as a key plus its arguments, rendered in a book language. A
// recorded `Said` lets a language change rewrite exactly the words the person has not changed.
import { chapterRange, dateRange, dayLineText, dayMonth, fill, km, kmNumber, shortDate } from './format'
import { WORDS, type LangId, type SampleKind, type SpecialKind, type StatKind, type Words } from './words'

export const SAY_KEYS = [
  'day', 'dayPlace', 'dayLine', 'caption', 'captionSun', 'range', 'chapterDates', 'crewTitle', 'crewStamp',
  'dedicationLabel', 'dedicationCrew', 'specialTitle', 'statLabel', 'statsStamp', 'packing', 'award', 'momentCaption',
  'routeLine', 'north', 'friendsHeading', 'friendNoteUndated', 'blurb', 'facts', 'until', 'madeWith', 'newText',
  'newStamp', 'qrCaption', 'pieceSample', 'pieceDate', 'distance',
] as const

export type SayKey = (typeof SAY_KEYS)[number]
export type SayArg = string | number | null
export interface Said { key: SayKey; args?: SayArg[] }

const str = (v: SayArg | undefined): string => (v === null || v === undefined ? '' : String(v))
const num = (v: SayArg | undefined): number => Number(v ?? 0)

/** A count's word for 1–12 (capitalised, as a sentence starts), digits otherwise. */
const spell = (w: Words, n: number): string => (n >= 1 && n <= 12 ? w.numbers[n - 1] : String(n))
const dayWord = (w: Words, n: number): string => (n === 1 ? w.dayOne : w.dayMany)
const dayOf = (w: Words, n: SayArg | undefined): string => fill(w.day, { n: str(n) })

/** One person's trip. German writes `Hans' Reise.` for a name ending in s, ß, x or z, else `Annas Reise.`. */
function onePerson(lang: LangId, w: Words, name: string): string {
  if (lang === 'de' && /[sßxz]$/i.test(name)) return w.backOne.replace('{name}s', () => `${name}'`) // a function, so `$&` in a name stays as written
  return fill(w.backOne, { name })
}

/** The back-cover blurb: the days and dates, the crew, then the closing; a sentence whose fact is missing is left out. */
function blurb(lang: LangId, w: Words, [days, a, b, crewCount, single]: SayArg[]): string {
  const out: string[] = []
  const d = num(days), crew = num(crewCount), name = str(single).trim()
  if (a && b && d >= 1) out.push(fill(w.backDays, { N: spell(w, d), unit: dayWord(w, d), range: dateRange(lang, [String(a), String(b)]) }))
  if (crew >= 2) out.push(fill(w.backFriends, { N: spell(w, crew) }))
  else if (crew === 1 && name) out.push(onePerson(lang, w, name))
  out.push(w.closing)
  return out.join(' ')
}

/** '3 days · 248 photos · 12 places · 86 km', each count only when above 0; '' when none is. */
function facts(w: Words, [days, photos, places, kms]: SayArg[]): string {
  const counted = (n: number, one: string, many: string) => (n > 0 ? `${n} ${n === 1 ? one : many}` : '')
  return [
    counted(num(days), w.dayOne, w.dayMany),
    counted(num(photos), w.photoOne, w.photoMany),
    counted(num(places), w.placeOne, w.placeMany),
    num(kms) > 0 ? `${num(kms)} km` : '',
  ].filter(Boolean).join(' · ')
}

/** The text of `s` in `lang`. Stamps come back as their lines joined by '\n'. */
export function say(lang: LangId, s: Said): string {
  const w = WORDS[lang]
  const a = s.args ?? []
  switch (s.key) {
    case 'day': return dayOf(w, a[0])
    case 'dayPlace': return `${dayOf(w, a[0])} · ${str(a[1])}`
    case 'dayLine': return dayLineText(lang, str(a[0]), a[1] === null || a[1] === undefined ? null : Number(a[1]))
    case 'caption': return `${dayOf(w, a[0])} · ${dayMonth(lang, str(a[1]))}`
    case 'captionSun': return `${dayOf(w, a[0])} · ${a[1] === 'sunset' ? w.sunset : w.sunrise}`
    case 'range': return dateRange(lang, [str(a[0]), str(a[1])])
    case 'chapterDates': return `${chapterRange(lang, str(a[0]), str(a[1]))} · ${num(a[2])} ${dayWord(w, num(a[2]))}`
    case 'crewTitle': return w.crewTitle
    case 'crewStamp': return a[0] === null || a[0] === undefined ? w.crewStamp : `${w.crewStamp}\n${a[0]}`
    case 'dedicationLabel': return w.dedicationLabel
    case 'dedicationCrew': return w.dedicationCrew
    case 'specialTitle': return w.specialTitle[str(a[0]) as SpecialKind] ?? ''
    case 'statLabel': return w.statLabel[str(a[0]) as StatKind] ?? ''
    case 'statsStamp': return w.statsStamp
    case 'packing': return w.packing.map(l => `– ${l}`).join('\n')
    case 'award': return w.awards[((num(a[0]) % w.awards.length) + w.awards.length) % w.awards.length]
    case 'momentCaption': return `${dayOf(w, a[0])} · ${shortDate(lang, str(a[1]))}`
    case 'routeLine': return fill(w.routeLine, { n: kmNumber(lang, num(a[0])) })
    case 'north': return w.north
    case 'friendsHeading': return a[0] === null || a[0] === undefined ? w.friendsHeading : `${w.friendsHeading} · ${dayOf(w, a[0])}`
    case 'friendNoteUndated': return `${dayMonth(lang, str(a[0]))}: ${str(a[1])}\n— ${str(a[2])}`
    case 'blurb': return blurb(lang, w, a)
    case 'facts': return facts(w, a)
    case 'until': return w.until
    case 'madeWith': return w.madeWith
    case 'newText': return w.newText
    case 'newStamp': return `${w.newStamp}\n${str(a[0])}`
    case 'qrCaption': return w.qrCaption
    case 'pieceSample': return w.sample[str(a[0]) as SampleKind] ?? ''
    case 'pieceDate': return shortDate(lang, str(a[0]))
    case 'distance': return km(lang, num(a[0]))
  }
}
