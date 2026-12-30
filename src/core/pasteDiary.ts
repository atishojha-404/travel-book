// Splitting a pasted diary into parts, one for each date or "Day 3" that stands as a heading
// (docs/superpowers/specs/2026-12-30-paste-diary-design.md, "How the text is split"). Pure: it knows the text and the
// trip's dates, not the book. Where a part goes is worked out in diaryDays.ts.
import { fold, isoOf, isWeekday, readDay, readLoose, readSpan, readTime, readWeekday, weekdayEnd, type Folded, type RawDate, type Span } from './diaryDates'

export const MAX_DIARY_CHARS = 200_000
export const MAX_PARTS = 400

/** A day of the book and its real date, in book order. */
export interface TripDay { day: number; date: string | null }

export interface DiaryPart {
  /** The place of its first line in the cleaned text: the same for the same text, whatever the person chose. */
  id: string
  /** The heading as it was written, '' for none. Of two lines ("Day 3", then the date) with a line end between. */
  heading: string
  title: string
  text: string
  /** YYYY-MM-DD; null without a date, or while the order of day and month must be asked. */
  date: string | null
  dayN: number | null
  /** "Day 2 - 8 Nov flight booked": the date may be one the words speak of, so where the two do not agree the part waits. */
  unsure?: true
  /** "Day 1 - 5/11 fly to Lukla": the figures behind "Day 1", in the words still, may be this date. */
  maybe?: string
  /** The heading's date as it was written, while `Split.order` must be answered to know it. */
  asks?: string
  /** The first line that seems to start with a date or "Day 3" but was not taken for a heading, cut to 80 characters. */
  hint?: string
  /** The ids of the lines of `text` that hold words, for `paragraphsOf`. */
  lineIds?: string[]
}

export interface Split {
  parts: DiaryPart[]
  /** More than MAX_PARTS; `parts` is then empty. */
  tooMany: boolean
  /** Lines were cut short somewhere, joined here or not (`join`). */
  joined: boolean
  /** The text does not say whether day or month is first; stays when `dayFirst` answers it. */
  order: { example: string; dayFirst: string; monthFirst: string } | null
  /** The date of the diary's own Day 1, when the parts with both a date and "Day 3" agree on it (`countOf`). */
  dayOne: string | null
}

export interface SplitOptions {
  /** Join lines that were cut short (default yes). */
  join?: boolean
  /** The person's answer to `Split.order`; without that question it says nothing. */
  dayFirst?: boolean
  /** Ids of parts the person joined to the part above. */
  joinedParts?: ReadonlySet<string>
  /** Ids of paragraphs (`paragraphsOf`) that start a part. */
  cutAt?: ReadonlySet<string>
}

const TITLE_MAX = 80
/** How much of a line is looked at for a date in front. */
const HEAD_MAX = 200
/** Days a date without a year may lie outside the trip and still count with words beside it. */
const NEAR_DAYS = 31
/** Days outside the trip at which figures behind "Day 3" are still thought to be a date. */
const MAYBE_DAYS = 7

/** Whether a line ends a sentence with a full stop; a title may call out or ask. */
const stops = (s: string): boolean => /[.…।॥。]["'”’»)*_\]]*$/u.test(s.slice(-20))
/** Whether a line ends a sentence. */
const ends = (s: string): boolean => /[.!?…।॥。！？]["'”’»)*_\]]*$/u.test(s.slice(-20))

// ——— Cleaning ———

/** The text's lines without what nobody sees: no blank line at the ends, never two together. */
function clean(text: string): string[] {
  const plain = text
    .replace(/\r\n?|[\u0085\u2028\u2029\v\f]/g, '\n')
    // Marks of no width, but not the joiners U+200C and U+200D that letters and emoji need.
    .replace(/[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/\t/g, ' ')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
  const out: string[] = []
  for (const l of plain.split('\n')) {
    const line = l.trim()
    if (line === '' ? out.length === 0 || out[out.length - 1] === '' : /^[=\-*_ ]+$/.test(line)) continue
    out.push(line)
  }
  if (out[out.length - 1] === '') out.pop()
  return out
}

// ——— One line as a heading ———

/** A line read as a heading. */
interface Head {
  date: RawDate | null
  dayN: number | null
  /** The date as written, for the question about its order. */
  shown: string
  /** The date stands after "Day 3" and small letters go on with it. */
  unsure: boolean
  /** Figures behind "Day 3" that may be a date or a number: "5/11 fly to Lukla", "5/11 of us". */
  maybe?: RawDate
  /** Nothing but the date on the line, or a weekday and a time. */
  alone: boolean
  chat: boolean
  /** A label stands before the date: "Posted on", "Date:". */
  label: boolean
  /** That label is one of a blog, which may stand under the words too. */
  posted: boolean
  /** A date in brackets at the end of a line. */
  bracket: boolean
  title: string
  /** The first words, when what follows is too long or a sentence. */
  words: string
  /** "5–6 Nov", which stays in the title. */
  range: string
  /** All that follows the date, whether it is title or words. */
  rest: string
}

const LABEL_COLON = 'date|posted(?: on)?|published(?: on)?|sent|written|created|datum|gesendet|veroffentlicht(?: am)?|envoye(?: le)?|publie(?: le)?'
  + '|fecha|enviado(?: el)?|publicado(?: el)?|दिनांक|तारीख|मिति'
const LABEL = new RegExp(`(?:(?:${LABEL_COLON}) ?:|(?:posted|published|written) (?:by \\D{1,40}? )?on )[*_ ]*`, 'uy')
/** Of those, the labels a blog puts before the date, after which its author may stand. */
const POSTED = /^(?:posted|published|written|publi|veroff)/
const NAME = String.raw`\p{Lu}[\p{L}\p{M}.'’-]*(?: \p{Lu}[\p{L}\p{M}.'’-]*){0,2}`
/** The author after the date of a blog, "by Asha", with nothing behind the name. After a dash it may be a way to travel. */
const AUTHOR = new RegExp(`^ ?[,|·]? ?(?:by|von|par|por) ${NAME}(?: (?:and|&|und|et|y) ${NAME})?$`, 'u')
/** After a label also a user name in small letters. */
const POSTED_BY = new RegExp(`${AUTHOR.source}|^ ?[,|·]? ?(?:by|von|par|por) [\\p{L}\\p{M}.'’-]+$`, 'u')
/** Who wrote a chat message: a name or a telephone number, but no hour as in "9 am – 5 pm: museum". */
const SENDER = /^[^\d:][^:]{0,60}:(?: |$)/
const ARTICLE = /(?:le|el|den|on) +/uy
/** What may stand between a weekday and its date too: "Monday the 4th". */
const THE = /(?:the|le|el|den) +/uy
const STARTS = /[\d\p{L}]/uy
const FRONT = /^[#*\->•_[\s]*/u
/** In front of a date, also pictures, a long dash and a round bracket, and the number of a list. */
const FRONT_OF_DATE = /^(?:[#*\->•_[(–—\s]|\p{Extended_Pictographic}|[\ufe0f\u200d\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}])*/u
/** What is counted or measured, as `fold` writes it: "5/6 hours to Namche" names no date. */
const UNIT = /(?: ?|-)(?:h|hours|hrs?|mins?|minutes?|days|nights|weeks|people|persons|km|kms|kilomet(?:er|re)s|m|met(?:er|re)s?|miles?|ft|feet|heures?|jours|nuits|semaines|personnes|std|stunden?|minuten|tagen?|nachte|wochen|leute|personen|kilometern?|horas?|minutos|dias|noches|semanas|personas|kilometros|metros|घंटे|घंटा|घंटों|घण्टे|घण्टा|घन्टा|मिनट|मिनेट|दिन|रात|लोग|जना|किमी|किलोमीटर|मीटर|मिटर)(?![\d\p{L}\p{M}])/uy
/** Hindi and Nepali words that go on with a date or a number in a sentence: "on", "from", "until", "o'clock". */
const GOES_ON = / ?(?:को|से|में|तक|के|मा|बाट|सम्म|देखि|लाई|बजे)(?![\p{L}\p{M}])/uy
/** A unit with a capital opens a title: "Day 4 Days of rest", "3/11 Miles of dust", "Tag 3 Stunden im Bus". */
const CAPITAL = /^ ?\p{Lu}/u
/** But German ones always have it, so after figures they count: "5/6 Stunden Marsch". */
const GERMAN_UNIT = /^ ?(?:Std|Stunden?|Minuten|Tagen?|Nächte|Wochen|Leute|Personen|Kilometern?)(?!\p{L})/u
const NUMBERED = /\d{1,3}[.)] +(?=\S)/uy

function skip(r: RegExp, s: string, i: number): number {
  r.lastIndex = i
  const m = r.exec(s)
  return m ? i + m[0].length : i
}

interface Place { line: string; f: Folded; /** Where the line's own characters start in `line`. */ base: number; closers: string }

/** The signs that close those in front: `**5 Nov**`, `[5 Nov]`, `## 5 Nov ##`. */
const closersOf = (front: string): string => ['#', '*', '_'].filter((c) => front.includes(c)).join('') + (front.includes('[') ? ']' : '') + (front.includes('(') ? ')' : '') + (/[–—]/.test(front) ? '–—' : '')

const skipClosers = (s: string, i: number, closers: string): number => {
  while (i < s.length && closers.includes(s[i])) i++
  return i
}

function trimEndSigns(s: string, closers: string): string {
  let n = s.length
  while (n > 0 && (s[n - 1] === ' ' || closers.includes(s[n - 1]))) n--
  return s.slice(0, n)
}

/** A title without the signs round it, `*Lukla*`, and without those that close what stood in front, unless they were opened within it. */
function tidy(title: string, closers: string): string {
  let t = title.trim()
  // Counted once: a long line may close more brackets than anyone can count again for each.
  const more = (close: string, open: string): number => (closers.includes(close) ? t.split(close).length - t.split(open).length : 0)
  let square = more(']', '['), round = more(')', '('), stars = 0
  for (;;) {
    const last = t.at(-1), was = t
    if (last === undefined) return t
    if (last === '*' || last === '_') {
      // Nobody opens more; what is left are signs of the text.
      if (++stars > 8) return t
      const run = /[*_]+$/.exec(t.slice(-4))![0], inner = t.slice(run.length, -run.length)
      if (inner && t.startsWith(run) && !inner.includes(run)) t = inner.trim()
      else if (closers.includes(last) && (t.split(run).length - 1) % 2) t = t.slice(0, -run.length).trimEnd()
    } else if (last === ']' || last === ')') {
      if ((last === ']' ? square-- : round--) > 0) t = t.slice(0, -1).trimEnd()
    } else if (closers.includes(last)) t = t.slice(0, -1).trimEnd()
    if (t === was) return t
  }
}

/** Where a heading's own reading ends: a date with what belongs to it, or "Day 3". */
interface Reading { date: Span | null; dayN: number | null; dayRange: boolean; from: number; end: number; dateFrom: number; closers: string }

/** The heading that `r` makes of the line, when what follows it allows one. `free`: at the start, or after a blank line or a sentence. */
function headOf(p: Place, r: Reading, free: boolean, label: string): Head | null {
  const { line, f, base } = p, s = f.s
  const own = (i: number): string => line.slice(base + f.at[i])
  const between = (a: number, b: number): string => line.slice(base + f.at[a], base + f.at[b])
  let i = skipClosers(s, r.end, r.closers)
  // A weekday behind the date goes only when something shows it is one: "5 Nov Sun all day" keeps its sun.
  const w = /^ ?[,(]? ?/.exec(s.slice(i, i + 4))![0].length
  const we = weekdayEnd(f, i + w)
  if (we !== null) {
    const j = skip(/\)?/uy, s, we), k = skipClosers(s, j, r.closers)
    const inBrackets = s.slice(i, i + w).includes('(') && s[we] === ')'
    if (inBrackets || k >= s.length || /^ ?[,:|·•–\-]/.test(s.slice(k, k + 2)) || readTime(f, skip(/[, ]*/uy, s, k), line.slice(base))) i = k
  }
  const range = r.dayRange ? between(r.from, r.end) : r.date?.range ? between(r.dateFrom, r.date.end) : ''
  const rangeFrom = r.dayRange ? r.from : r.dateFrom
  const head: Head = {
    date: r.date?.date ?? null, dayN: r.dayN, shown: r.date ? between(r.dateFrom, r.date.end) : '',
    unsure: false, alone: false, chat: false, label: label !== '', posted: POSTED.test(label), bracket: false, title: range, words: '', range, rest: '',
  }

  const timeFrom = skip(/[ ,]*/uy, s, i)
  const time = readTime(f, timeFrom, line.slice(base))
  if (r.date) {
    const j = time?.end ?? i
    // A chat line: "[05/11/2024, 21:03:15] Asha: …" or "05/11/2024, 21:03 - Asha: …". The program wrote its time; where no name
    // shows that, the time may be the person's own and stays.
    const bracketed = r.closers.includes(']') && (s[j] === ']' || s.slice(r.end, i).includes(']'))
    const dash = time && r.date.date.y !== null && /\d[:.h ]+\d/.test(s.slice(timeFrom, j)) && /^\d/.test(s.slice(r.dateFrom)) && /^[\d/.\-–& ]+$/.test(s.slice(r.dateFrom, r.date.end)) ? skip(/ ?[–-]/uy, s, j) : j
    if (bracketed || dash > j) {
      const said = own(bracketed ? (s[j] === ']' ? j + 1 : j) : dash).trim()
      const stamp = bracketed ? !time || r.date.date.y !== null : SENDER.test(said)
      const rest = stamp || !said ? said : bracketed ? `${between(timeFrom, j)} ${said}` : own(timeFrom).trim()
      if (rest || time) return { ...head, chat: true, title: '', words: rest, range: '', rest }
    }
  }

  const NOTHING = /^[ ,;:.|/·•–-]*$/
  const nothing = (k: number): boolean => k >= s.length || (own(k).length <= 40 && NOTHING.test(trimEndSigns(s.slice(skipClosers(s, k, r.closers)), r.closers)))
  const late = readTime(f, skip(/[ ,:|·•–-]*/uy, s, i), line.slice(base))
  if (nothing(i) || (late && nothing(late.end))) return { ...head, alone: true }

  if (r.date && line.length <= TITLE_MAX) {
    const posted = POSTED.test(label), by = trimEndSigns(own(i), r.closers)
    if (posted ? POSTED_BY.test(by) : r.date.date.y !== null && AUTHOR.test(by)) {
      const name = tidy(own(skip(/ ?[,|·]? ?/uy, s, i)), r.closers)
      return { ...head, alone: true, title: posted ? range : name, rest: name }
    }
  }

  // What stands between the date and the rest.
  const short = line.length <= TITLE_MAX && !ends(line)
  // Right after "Day 3" a date is one whatever follows: the line is a heading by its "Day 3" already.
  const sure = r.dayN !== null && r.date !== null
  // "on the 3rd", "for 3 hours"; but a line of its own that starts with a whole date is one: "3 नवंबर 2024 को काठमांडू".
  if (!sure && skip(GOES_ON, s, i) > i && !(free && short && r.date && r.date.date.y !== null)) return null
  if (r.date === null && skip(UNIT, s, i) > i && !CAPITAL.test(own(i))) return null
  let from: number
  const sign = skip(/ ?(?::(?!\d)|[–|·•]|[-./](?= ))/uy, s, i)
  if (sign > i) from = sign
  else {
    const j = skip(/ ?,? */uy, s, i)
    if (j === i && !sure) return null
    // Past quotes, brackets and pictures to the first letter or figure.
    const first = own(j).slice(0, 20).replace(/^(?:["'“‘«‹(¿¡*_[\s]|\p{Extended_Pictographic}|[\ufe0f\u200d\u{1f3fb}-\u{1f3ff}])+/u, '')
    const capital = /^[\p{Lu}\p{Lt}]/u.test(first)
    if (r.date?.stop && capital) from = j
    else if (sure) {
      from = skip(/[-–]?/uy, s, j)
      head.unsure = r.date!.date.y === null && /^ ?$/.test(s.slice(i, j)) && !/[)\]]/.test(s.slice(r.end, i)) && /^[\p{Ll}\p{Lo}]/u.test(first)
      // "Day 3 - 5 Nov was cold." is a sentence, which keeps its date.
      if (/^ ?$/.test(s.slice(i, j)) && /^\p{Ll}/u.test(first) && ends(line)) return { ...head, title: '', words: own(r.dateFrom).trim(), rest: own(r.dateFrom).trim() }
    }
    else if (/^\p{Lo}/u.test(first) && !time) {
      if (!s.slice(i, j).includes(',') && !(short && (r.date ? r.date.date.y !== null : free))) return null
      from = j
    } else if ((capital || time || /^\p{Nd}/u.test(first)) && (free || short)) from = j
    else return null
  }
  // "**5 Nov:** Lukla", but not the signs that open the title.
  const closed = skipClosers(s, from, r.closers)
  if (closed >= s.length || s[closed] === ' ') from = closed
  const rest = tidy(own(from), r.closers)
  head.rest = rest
  if (rest.length <= TITLE_MAX && !ends(rest)) head.title = range ? tidy(line.slice(base + f.at[rangeFrom]), r.closers) : rest
  else head.words = rest
  return head
}

/** What a line's start can be read as, the best first; the date it starts with, heading or not; and whether that is a "Day 3". */
interface Read { heads: Head[]; date: RawDate | null; day?: boolean }

function startHeads(line: string, free: boolean, years: ReadonlySet<number>): Read {
  let base = FRONT_OF_DATE.exec(line)![0].length
  const num = skip(NUMBERED, line, base)
  if (num > base) {
    // "2. 4 Nov", but "4. 5 Nov" may be no date of its own: "3. Tag" is one.
    const whole = fold(line.slice(base, base + HEAD_MAX), years), behind = fold(line.slice(num, num + HEAD_MAX), years)
    if (!readSpan(whole, 0).length && !readDay(whole, 0).length && (readSpan(behind, 0).length || readDay(behind, 0).length)) base = num
  }
  const f = fold(line.slice(base, base + HEAD_MAX), years)
  // Only what was cut off at HEAD_MAX lies behind the last place; `own` reads on from there.
  f.at[f.at.length - 1] = Math.min(HEAD_MAX, line.length - base)
  if (skip(STARTS, f.s, 0) === 0) return { heads: [], date: null }
  const closers = closersOf(line.slice(0, base))
  const p: Place = { line, f, base, closers }
  const s = f.s
  const ownAt = (i: number): string => line.slice(base + f.at[i])
  const noYear = (x: Span): boolean => 'a' in x.date && x.date.y === null
  /** Whether what follows a date without a year says that it is a number: "5/6 hours". */
  const counts = (x: Span): boolean => noYear(x) && skip(UNIT, s, x.end) > x.end
  /** Whether it may be one behind "Day 4": "11/7 bus to the lake". */
  const mayCount = (x: Span): boolean => {
    if (!noYear(x)) return false
    const next = skip(/ */uy, s, x.end)
    return !/^(?:$|(?!-\p{L})[^\p{Ll}\p{Lo}\p{N}+%°~\p{Sc}])/u.test(ownAt(next)) && weekdayEnd(f, next) === null && !readTime(f, next, line.slice(base))
  }
  const out: Head[] = []
  let first: RawDate | null = null

  let i = skip(LABEL, s, 0)
  const label = s.slice(0, i)
  i = skip(ARTICLE, s, i)
  // A weekday is read first when a whole date follows: "mar. 5 nov." is a Tuesday, "Mar 5" is in March.
  const wd = readWeekday(f, i)
  const after = wd === null ? i : skip(THE, s, wd)
  const start = wd !== null && (readSpan(f, after).length || readDay(f, after).length) ? after : i

  const maybes = new Map<number, RawDate>()
  for (const d of readDay(f, start)) {
    // A date beats "Day 3" only right after it.
    const open = skip(/[ ,:([–|/·-]*/uy, s, d.end)
    const w = readWeekday(f, open)
    const at = skip(ARTICLE, s, w ?? open)
    for (const x of open > d.end ? readSpan(f, at) : []) {
      if (counts(x)) continue
      // A weekday in front shows that it is a date.
      if (w === null && mayCount(x)) {
        if (!/^ *[+%°~\p{Sc}]/u.test(ownAt(x.end))) maybes.set(d.end, x.date)
        continue
      }
      const c = `${closers}${s.slice(d.end, open).includes('(') ? ')' : ''}${s.slice(d.end, open).includes('[') ? ']' : ''}`
      const h = headOf(p, { date: x, dayN: d.n, dayRange: d.range, from: start, end: x.end, dateFrom: at, closers: c }, free, label)
      if (h) out.push(h.chat ? { ...h, chat: false } : h)
    }
  }
  for (const d of readDay(f, start)) {
    const h = headOf(p, { date: null, dayN: d.n, dayRange: d.range, from: start, end: d.end, dateFrom: start, closers }, free, label)
    const maybe = maybes.get(d.end)
    if (h) out.push(maybe ? { ...h, maybe } : h)
  }
  for (const x of out.length ? [] : readSpan(f, start)) {
    first = x.date
    if (counts(x) && (!CAPITAL.test(ownAt(x.end)) || GERMAN_UNIT.test(ownAt(x.end)))) continue
    const h = headOf(p, { date: x, dayN: null, dayRange: false, from: start, end: x.end, dateFrom: start, closers }, free, label)
    if (h) out.push(h)
  }
  if (out.length || first || !free || line.length > TITLE_MAX || ends(line)) return { heads: out, date: first }
  // Something to point out: "Day 2 lukla", "4.11: Lukla", or a date after a word or two.
  if (readDay(f, start).length) return { heads: out, date: null, day: true }
  first = readLoose(f, start)
  for (let k = 0, at = s.indexOf(' ') + 1; !first && k < 2 && at > 0; k++, at = s.indexOf(' ', at) + 1) first = readSpan(f, at)[0]?.date ?? null
  return { heads: out, date: first }
}

/** A date that ends a line: "Over the pass – 5 Nov 2024". */
function endHead(line: string, years: ReadonlySet<number>): Head | null {
  if (line.length > TITLE_MAX || !/[\d\u0966-\u096f]/.test(line.slice(-24))) return null
  const base = FRONT.exec(line)![0].length
  const f = fold(line.slice(base), years), s = f.s
  const closers = `])${closersOf(line.slice(0, base))}`
  for (let j = 1; j < s.length; j++) {
    if (!/[\p{L}\d]/u.test(s[j]) || /[\p{L}\p{M}\d./:]/u.test(s[j - 1])) continue
    for (const x of readSpan(f, j)) {
      const k = skipClosers(s, skip(/ */uy, s, x.end), closers)
      if (k < s.length) continue
      const before = s.slice(0, j).trimEnd()
      const day = /([\p{L}\p{M}]+)[.॰]?,?$/u.exec(before)
      const weekday = day !== null && isWeekday(day[1])
      const left = (weekday ? before.slice(0, day.index) : before).trimEnd()
      const sign = /[-–,|([]$/.test(left)
      if (!sign && !weekday) continue
      // "We left on Tuesday, 5 Nov." is a sentence; after a sign the full stop is the month's.
      if (x.stop && !sign) continue
      const title = line.slice(base, base + f.at[left.length]).replace(/[-–—,|([\s]+$/, '')
      if (!title) continue
      return {
        date: x.date, dayN: null, shown: line.slice(base + f.at[j], base + f.at[x.end]), unsure: false, alone: false, chat: false, label: false, posted: false, bracket: /[([]$/.test(left),
        title: x.range ? trimEndSigns(line.slice(base), closersOf(line.slice(0, base))) : title, words: '',
        range: x.range ? line.slice(base + f.at[j], base + f.at[x.end]) : '', rest: '',
      }
    }
  }
  return null
}

// ——— The year, and which figure is the day ———

const dayNumber = (iso: string): number => Date.parse(iso) / 86_400_000

interface Calendar { iso(d: RawDate, dayFirst: boolean): string | null; /** Days outside the trip, 0 within it or without one. */ off(iso: string): number }

function calendar(trip: TripDay[], dates: RawDate[]): Calendar {
  const known = trip.map((d) => d.date).filter((d) => d !== null).sort()
  // Without a date in the trip the year is what another date names; 2024 for none, a year with a 29 February.
  const lone = dates.find((d) => d.y !== null)?.y ?? 2024
  const first = known[0] ?? null, last = known[known.length - 1] ?? null
  const off = (iso: string): number => (first === null || last === null ? 0 : iso < first ? dayNumber(first) - dayNumber(iso) : iso > last ? dayNumber(iso) - dayNumber(last) : 0)
  const inBook = new Set(known)
  const seen = new Map<string, string | null>()
  const nearest = (d: RawDate, dayFirst: boolean): string | null => {
    if (d.y !== null) return isoOf(d, d.y, dayFirst)
    if (first === null || last === null) {
      for (const y of [lone, lone - 1, lone + 1, lone - 2, lone + 2]) { const iso = isoOf(d, y, dayFirst); if (iso) return iso }
      return isoOf(d, 2024, dayFirst)
    }
    let best: string | null = null
    // Five years to each side hold a 29 February.
    for (let y = +first.slice(0, 4) - 5; y <= +last.slice(0, 4) + 5; y++) {
      const iso = isoOf(d, y, dayFirst)
      // Of two years in a long trip, the one in which it is a day of the book.
      if (iso && (best === null || off(iso) < off(best) || (off(iso) === off(best) && inBook.has(iso) && !inBook.has(best)))) best = iso
    }
    return best
  }
  return {
    off,
    iso(d, dayFirst) {
      const key = `${keyOf(d)} ${dayFirst}`
      let iso = seen.get(key)
      if (iso === undefined) seen.set(key, iso = nearest(d, dayFirst))
      return iso
    },
  }
}

const keyOf = (d: RawDate): string => ('a' in d ? `${d.a}/${d.b}/${d.y}` : `${d.y}-${d.m}-${d.d}`)

/** The first date of a range of figures: 5/11 of "5/11 – 6/11". */
const FIGURES = /^[\d\u0966-\u096f]+([/-])[\d\u0966-\u096f]+(?:\1[\d\u0966-\u096f]+)?/

type Order = { dayFirst: boolean; ask: Split['order'] }

/** Whether day or month stands first in dates of figures, settled for the whole text at once. */
function settleOrder(heads: Head[], cal: Calendar): Order {
  const figures = new Map<string, Head>()
  for (const h of heads) if (h.date && 'a' in h.date && !figures.has(keyOf(h.date))) figures.set(keyOf(h.date), h)
  const both = [...figures.values()].map((h) => ({ h, d: cal.iso(h.date!, true), m: cal.iso(h.date!, false) }))
    // A date without a year far outside the trip has no say.
    .filter(({ h, d, m }) => h.date!.y !== null || [d, m].some((x) => x !== null && cal.off(x) <= NEAR_DAYS))
  const inside = (xs: (string | null)[]): number => xs.filter((x) => x !== null && cal.off(x) === 0).length
  const days = both.map((x) => x.d), months = both.map((x) => x.m)
  const more = inside(days) - inside(months) || months.filter((x) => x === null).length - days.filter((x) => x === null).length
  if (more !== 0) return { dayFirst: more > 0, ask: null }
  const open = both.find((x) => x.d !== null && x.m !== null && x.d !== x.m)
  return { dayFirst: true, ask: open ? { example: FIGURES.exec(open.h.shown)?.[0] ?? open.h.shown, dayFirst: open.d!, monthFirst: open.m! } : null }
}

// ——— Lines cut short ———

/** A line of a paragraph that is never joined to the one before: a list sign, a number and a dot, a quote. */
const LISTED = /^(?:[-*•#+] |>|[\d\u0966-\u096f]{1,3}[.)](?: |$))/

/** Whether `line` had no room for the first word of `next` at `width`. */
function noRoom(line: string, next: string, width: number): boolean {
  if (line.length > width) return false
  const space = next.indexOf(' ')
  const word = space < 0 ? next.length : space
  // One long run without a space, such as an address or a script without spaces, shows nothing.
  return word <= 40 && line.length + 1 + word > width
}

/** The width that lines `a` to `b` (not included) show they were cut at, or 0. */
function widthOf(lines: string[], a: number, b: number): number {
  if (b - a < 3) return 0
  let longest = 0
  for (let i = a; i < b; i++) longest = Math.max(longest, lines[i].length)
  if (longest < 50 || longest > 100) return 0
  for (let i = a; i < b - 1; i++) if (!noRoom(lines[i], lines[i + 1], longest)) return 0
  return longest
}

/** Calls `each` with every run of lines from `a` to `b` that no blank line and no line in `apart` divides. */
function runs(lines: string[], a: number, b: number, apart: (i: number) => boolean, each: (from: number, to: number) => void): void {
  let from = a
  for (let i = a; i <= b; i++) {
    if (i < b && lines[i] !== '' && !apart(i)) continue
    if (i > from) each(from, i)
    from = i < b && lines[i] === '' ? i + 1 : i
  }
}

// ——— Parts ———

/** A line of words: where it stood in the text, and what it says. */
interface Line {
  i: number
  s: string
  /** The rest of a heading line, or a chat message: never joined to another. */
  own?: boolean
  /** The rest of a heading line that was cut short: the next line goes on with it. */
  cut?: boolean
}

interface Proto {
  start: number
  head: Head | null
  heading: string
  title: string
  content: Line[]
  /** The part as it stood, its heading a line like others, for when it is joined to the part above. */
  raw: Line[]
}

interface Group { i: number; heading: string; title: string; head: Head | null; content: Line[]; raw: Line[] }

const lineId = (i: number): string => `L${i}`

export function splitDiary(text: string, trip: TripDay[], opts: SplitOptions = {}): Split {
  const lines = clean(text)
  const empty: Split = { parts: [], tooMany: false, joined: false, order: null, dayOne: null }
  if (lines.length === 0) return empty
  const { join = true, joinedParts = new Set<string>(), cutAt = new Set<string>() } = opts

  // What each line can be read as.
  const years = new Set(trip.flatMap((d) => (d.date ? [+d.date.slice(0, 4)] : [])))
  if (!years.size) for (let y = 2005; y <= 2035; y++) years.add(y)
  const read = lines.map((l, i): Read => (l === '' ? { heads: [], date: null } : startHeads(l, i === 0 || lines[i - 1] === '' || ends(lines[i - 1]), years)))
  const cal = calendar(trip, read.flatMap((r) => [...r.heads.map((h) => h.date), r.date]).filter((d) => d !== null))
  const near = (d: RawDate, dayFirst: boolean): boolean => {
    const iso = cal.iso(d, dayFirst)
    return iso !== null && (d.y !== null || cal.off(iso) <= NEAR_DAYS)
  }
  /** Whether a reading holds, when day or month (or, before that is known, either) is first. */
  const holds = (h: Head, orders: boolean[]): boolean => h.date === null || orders.some((o) => (h.alone || h.chat ? cal.iso(h.date!, o) !== null : near(h.date!, o)))
  const EITHER = [true, false]

  // 1. The width at which lines were cut short.
  const maybe = read.map((r) => r.heads.find((h) => holds(h, EITHER)) ?? null)
  const listed = (i: number): boolean => LISTED.test(lines[i]) || maybe[i]?.chat === true
  let width = 0
  runs(lines, 0, lines.length, listed, (a, b) => {
    // A list of days is no paragraph, however even its lines.
    for (let i = a + 1; i < b; i++) if (!maybe[i]) { width = Math.max(width, widthOf(lines, a, b), maybe[a] ? widthOf(lines, a + 1, b) : 0); break }
  })
  runs(lines, 0, lines.length, (i) => listed(i) || maybe[i] !== null, (a, b) => { width = Math.max(width, widthOf(lines, maybe[a] ? a + 1 : a, b)) })

  // 2. The headings.
  const cutBefore = (i: number): boolean => i > 0 && lines[i - 1] !== '' && !ends(lines[i - 1]) && noRoom(lines[i - 1], lines[i], width)
  for (let i = 0; i < lines.length; i++) if (maybe[i] && !maybe[i]!.chat && cutBefore(i)) { maybe[i] = null; read[i].heads = [] }
  const anyStart = maybe.some((h) => h !== null)
  lines.forEach((l, i) => {
    if (l === '' || maybe[i] || (i > 0 && lines[i - 1] !== '')) return
    const h = endHead(l, years)
    if (h && (h.date!.y !== null || h.bracket || !anyStart) && holds(h, EITHER)) { read[i].heads = [h]; maybe[i] = h }
  })
  /** Makes line `i` words again, still pointed out. */
  const noHeading = (i: number): void => {
    const h = maybe[i]!
    read[i] = { heads: [], date: h.date, day: h.dayN !== null }
    maybe[i] = null
  }
  for (const i of plansIn(lines, maybe, (d, dayFirst) => cal.iso(d, dayFirst))) noHeading(i)
  let under = datesUnder(lines, maybe)
  if (under === 'unclear') {
    maybe.forEach((h, i) => { if (h?.date) noHeading(i) })
    under = false
  }
  const order = settleOrder(maybe.filter((h, i): h is Head => h !== null && !joinedParts.has(lineId(i))), cal)
  const orders = opts.dayFirst !== undefined && order.ask ? [opts.dayFirst] : order.ask ? EITHER : [order.dayFirst]
  const heads = read.map((r) => r.heads.find((h) => holds(h, orders)) ?? null)
  // A heading line that had no room for the next word ends in the middle of a sentence.
  const goesOn = (i: number): boolean => i + 1 < lines.length && lines[i + 1] !== '' && !heads[i + 1] && !listed(i + 1) && noRoom(lines[i], lines[i + 1], width)
  const protos = under ? protosOver(lines, heads) : protosOf(lines, heads, goesOn)

  // 4. Neighbours of one date without titles are one. (3., joining lines, waits until the person's changes are in.)
  const dated = (h: Head | null): string | null => (h?.date ? cal.iso(h.date, orders[0]) : null)
  const groups: Group[] = []
  for (const p of protos) {
    const g = groups[groups.length - 1]
    if (g?.head?.date && p.head?.date && !g.title && !p.title && g.head.dayN === p.head.dayN && dated(g.head) === dated(p.head)
      && (orders.length === 1 || ('a' in g.head.date) === ('a' in p.head.date))) {
      pushAll(g.content, p.content)
      pushAll(g.raw, p.raw)
    } else groups.push({ i: p.start, heading: p.heading, title: p.title, head: p.head, content: p.content, raw: p.raw })
  }

  // What the person joined goes to the part above, a heading as the words it was; what they cut starts a part.
  const dismissed = new Set<number>()
  const kept: Group[] = []
  for (const g of groups) {
    const to = kept[kept.length - 1]
    if (!to || !joinedParts.has(lineId(g.i))) { kept.push(g); continue }
    pushAll(to.content, g.head?.chat ? g.content : g.raw)
    for (const l of g.raw) if (heads[l.i]) dismissed.add(l.i)
  }
  const cut: Group[] = []
  for (const g of kept) {
    let part: Group = { ...g, content: [] }
    cut.push(part)
    for (const l of g.content) {
      const id = lineId(l.i)
      if (l.s !== '' && l.i !== part.i && l.i !== g.i && cutAt.has(id) && !joinedParts.has(id)) {
        part = { i: l.i, heading: '', title: '', head: null, content: [], raw: [] }
        cut.push(part)
        dismissed.add(l.i)
      }
      part.content.push(l)
    }
  }
  if (cut.length > MAX_PARTS) return { ...empty, tooMany: true }
  const maybeDate = maybeDates(cut.flatMap((g) => (g.head?.maybe && !g.head.date ? [g.head] : [])), cal,
    orders.length === 1 && cut.some((g) => g.head?.date && 'a' in g.head.date) ? orders[0] : null)
  let joined = false
  const parts = cut.map((g): DiaryPart => {
    // 3. Lines cut short are joined within the part.
    const { lines: body, cut: any } = joinLines(g.content, width, join, (i) => LISTED.test(lines[i]))
    joined ||= any
    while (body.length && body[0].s === '') body.shift()
    while (body.length && body[body.length - 1].s === '') body.pop()
    let title = g.title
    if (body.length === 0) { body.push({ i: g.i, s: title || g.heading.replaceAll('\n', ' ') }); title = '' }
    const waits = orders.length > 1 && g.head?.date && 'a' in g.head.date && g.head.date.a !== g.head.date.b
    const hint = body.find(({ i }) => {
      const { date: d, day } = read[i]
      return heads[i] === null && !dismissed.has(i) && (day || (d !== null && orders.some((o) => near(d, o))))
    })
    return {
      id: lineId(g.i), heading: g.heading, title, text: body.map((l) => l.s).join('\n'),
      date: waits ? null : dated(g.head), dayN: g.head?.dayN ?? null,
      ...(g.head?.unsure ? { unsure: true } : {}),
      ...(g.head && maybeDate.has(g.head) ? { maybe: maybeDate.get(g.head) } : {}),
      ...(waits ? { asks: g.head!.shown } : {}),
      ...(hint ? { hint: hint.s.slice(0, TITLE_MAX) } : {}),
      lineIds: body.filter((l) => l.s !== '').map((l) => lineId(l.i)),
    }
  })
  return { parts, tooMany: false, joined, order: order.ask, dayOne: countOf(parts).dayOne }
}

/**
 * The dates that figures behind "Day 3" may be, "5/11 fly to Lukla": those in the trip, or a few days off it. When no other date
 * says whether day or month is first, the order that puts more of them there counts, then the one in which they count alike.
 */
function maybeDates(heads: Head[], cal: Calendar, dayFirst: boolean | null): Map<Head, string> {
  if (!heads.length) return new Map()
  const by = (order: boolean): Map<Head, string> => new Map(heads.flatMap((h) => {
    const iso = cal.iso(h.maybe!, order)
    return iso !== null && cal.off(iso) <= MAYBE_DAYS ? [[h, iso] as const] : []
  }))
  if (dayFirst !== null) return by(dayFirst)
  const starts = (m: Map<Head, string>): number => new Set([...m].map(([h, iso]) => dayNumber(iso) - h.dayN!)).size
  const days = by(true), months = by(false)
  return (days.size - months.size || starts(months) - starts(days)) >= 0 ? days : months
}

function pushAll<T>(to: T[], more: readonly T[]): T[] {
  for (const x of more) to.push(x)
  return to
}

/** The parts as the headings divide them, titles above lone dates and headings of two lines put together. */
function protosOf(lines: string[], heads: (Head | null)[], goesOn: (i: number) => boolean): Proto[] {
  const above = titlesAbove(lines, heads)
  const out: Proto[] = []
  let cur: Proto = { start: 0, head: null, heading: '', title: '', content: [], raw: [] }
  const close = (): void => {
    // With nothing under it, the title is the words.
    if (cur.head && cur.title && cur.content.every((l) => l.s === '')) { cur.content = [{ i: cur.start, s: cur.title, own: true }, ...cur.content]; cur.title = '' }
    if (cur.head || cur.content.some((l) => l.s !== '')) out.push(cur)
  }
  for (let i = 0; i < lines.length; i++) {
    let head = above.has(i) ? heads[above.get(i)!] : heads[i]
    if (!head) {
      const l = { i, s: lines[i] }
      cur.content.push(l)
      cur.raw.push(l)
      continue
    }
    close()
    const start = i
    let title = head.title
    if (above.has(i)) {
      const t = lines[i], front = FRONT.exec(t)![0]
      const name = trimEndSigns(t.slice(front.length), closersOf(front))
      title = head.range ? `${head.range} · ${name}` : name
      i = above.get(i)!
    } else {
      // "Day 3: Lukla" and a line with only a date, either way round, are one heading.
      const next = heads[i + 1]
      const onlyDate = (h: Head): boolean => h.alone && !h.chat && h.dayN === null
      const onlyDay = (h: Head): boolean => h.dayN !== null && h.date === null
      if (next && ((onlyDay(head) && !head.words && onlyDate(next)) || (onlyDate(head) && onlyDay(next)))) {
        title = [head, next].map((h) => h.title).filter(Boolean).join(' · ')
        head = { ...next, date: head.date ?? next.date, dayN: head.dayN ?? next.dayN, shown: head.shown || next.shown, words: next.words }
        i++
      }
    }
    // What was cut short is no title but the start of the words; a range keeps its days in the title.
    const cut = !head.alone && !head.chat && head.rest !== '' && goesOn(i)
    if (cut) title = head.range
    const raw = lines.slice(start, i + 1).map((s, k) => ({ i: start + k, s }))
    cur = {
      start, head, heading: raw.map((l) => l.s).filter(Boolean).join('\n'), title,
      content: cut ? [{ i: start, s: head.rest, own: true, cut: true }] : head.words ? [{ i: start, s: head.words, own: true }] : [], raw,
    }
  }
  close()
  return out
}

/** A line that ends in a colon. */
const colon = (s: string): boolean => /[:：]["'”’»)*_]*$/.test(s.slice(-20))

/**
 * Dated lines that are no headings but plans within a day: two or more in a row right under a line that ends in a colon, with a
 * heading before them. Without one, or under the dates of a whole trip or a later date, they are the diary itself. So they are
 * under the name of a stretch of the way ("Khumbu:"), when they go on from the last heading and none comes again (`goesOn`).
 */
function plansIn(lines: string[], heads: (Head | null)[], isoOfDate: (d: RawDate, dayFirst: boolean) => string | null): number[] {
  const out: number[] = []
  const known = (h: Head): string | null => (h.date && !('a' in h.date) ? isoOfDate(h.date, true) : null)
  const key = (h: Head): string => (h.date ? known(h) ?? ('a' in h.date ? `${h.date.a}/${h.date.b}` : '') : `Day ${h.dayN}`)
  /** Whether the day of `b` comes after that of `a`. */
  const later = (a: Head, b: Head): boolean => (a.date && b.date
    ? [true, false].some((o) => { const x = isoOfDate(a.date!, o), y = isoOfDate(b.date!, o); return x !== null && y !== null && x < y })
    : a.dayN !== null && b.dayN !== null && a.dayN < b.dayN)
  /** The last line that is a heading of each day: a plan has its days again further down. */
  const last = new Map<string, number>()
  heads.forEach((h, i) => { if (h) last.set(key(h), i) })
  let day: Head | null = null, dayAt = -1, count = 0
  /** No words stand under the last heading, or under any. A line with only a date is no such entry. */
  let bare = false, allBare = true
  for (let i = 0; i < lines.length; i++) {
    const h = heads[i], ends = colon(lines[i])
    if (h) { day = h; dayAt = i; count++; bare = !h.alone && !h.chat; allBare &&= bare } else if (lines[i] !== '' && !ends && day) bare = allBare = false
    if (!day || h?.alone || !ends || (count === 1 && day.range !== '')) continue
    // Over a blank line only a list goes on.
    const blank = lines[i + 1] === ''
    let j = i + (blank ? 2 : 1)
    const from = j
    for (; j < lines.length; j++) {
      const x = heads[j], listed = LISTED.test(lines[j])
      if (!x || x.chat || colon(lines[j]) || ((x.alone || blank) && !listed)) break
    }
    if (j - from < 2) continue
    const first = heads[from]!, now = known(day), then = known(first)
    if (now && then && then < now) continue
    // The name of a stretch stands free or is marked, with days before it; else only a diary whose every day is one line shows
    // that these go on.
    const same = LISTED.test(lines[dayAt]) === LISTED.test(lines[from]), hash = lines[i].startsWith('#')
    const free = !h && (hash || lines[i - 1] === '' || /^(\*\*|__).*\1$/.test(lines[i]))
    const goesOn = later(day, first) && (free ? hash || count > 1 || (bare && same) : allBare && count > 1 && same)
    if (goesOn && !heads.slice(from, j).some((x) => last.get(key(x!))! >= j)) continue
    for (let k = from; k < j; k++) out.push(k)
    i = j - 1
  }
  return out
}

/** The place after the short lines right under the date at line `i`, "Labels: Nepal" or "2 comments", when a blank line follows. */
function footerEnd(lines: string[], heads: (Head | null)[], i: number): number {
  let k = i + 1
  while (k < lines.length && k <= i + 3 && lines[k] !== '' && !heads[k] && lines[k].length <= TITLE_MAX && !ends(lines[k])) k++
  return k >= lines.length || lines[k] === '' ? k : i + 1
}

/**
 * Whether the dates stand under the words they belong to, "Posted by Asha on 3 November 2024": every one is a line with a label,
 * and words stand before the first. 'unclear' when they may as well stand above.
 */
function datesUnder(lines: string[], heads: (Head | null)[]): boolean | 'unclear' {
  const at = heads.flatMap((h, i) => (h?.date ? [i] : []))
  if (!at.length || !at.every((i) => heads[i]!.label && heads[i]!.alone)) return false
  const isWords = (k: number): boolean => k >= 0 && k < lines.length && lines[k] !== '' && !heads[k]
  const words = (from: number, to: number): boolean => { for (let k = from; k < to; k++) if (isWords(k)) return true; return false }
  if (!words(0, at[0])) return false
  const n = at.length, tail = words(at[n - 1] + 1, lines.length)
  // "Day 3" tells the parts apart by itself.
  const days = heads.some((h) => h && !h.date)
  if (n === 1 && !tail && !days) return true
  const about = at.map((i) => {
    const title = isTitle(lines, heads, i - 1, stops) || (lines[i - 1] === '' && isTitle(lines, heads, i - 2, ends))
    const down = isWords(i + 1), end = footerEnd(lines, heads, i)
    return { title, up: isWords(i - 1), down, end, clear: !down || end > i + 1 }
  })
  const rest = lines.slice(about[n - 1].end).filter((l) => l !== '')
  /** What follows the last date is no entry but the foot of a page: "Older posts". */
  const foot = rest.length <= 8 && rest.every((l) => l.length <= TITLE_MAX && !ends(l))
  const posted = at.every((i) => heads[i]!.posted)
  // What stands right under a foot is "Labels: Nepal" or "2 comments"; a bare word may be the place of the next entry.
  const noted = about.every((x, k) => !x.down || (x.clear && /[:：\p{N}]/u.test(lines[at[k] + 1])))
  const titles = about.filter((x) => x.title).length
  // One paragraph between each two dates, right above the later one: were it a title, no day but the last would have words.
  const single = about.every((x, k) => x.up && (k === n - 1 || !lines.slice(x.end + 1, at[k + 1]).includes('')))
  if (n > 1 && !days && single && noted && (posted || foot)) return titles === n && !foot ? 'unclear' : true
  if (titles === n) {
    // "No comments:" under each belongs to neither side.
    const same = n > 1 && !words(at[n - 1] + 2, lines.length) && at.every((i) => lines[i + 1] === lines[at[n - 1] + 1])
    return !tail || same ? 'unclear' : false
  }
  const under = ((): boolean | 'unclear' => {
    const footer = about.map((x) => x.up && !x.title && x.clear)
    // Words right under a date that has a blank line above it are its own.
    if (about.some((x) => !x.up && x.down)) {
      if (footer.slice(1).some(Boolean)) return 'unclear'
      return posted && foot && !about[0].title && about.every((x) => x.clear) ? 'unclear' : false
    }
    if (footer.every(Boolean) && (n > 1 || foot)) return (posted || foot) && noted ? true : 'unclear'
    if (n === 1) return false
    if (about.some((x) => !x.clear)) return tail ? false : 'unclear'
    const likely = !about[0].title && titles * 2 < n
    if (about.every((x) => x.up)) return likely && foot ? true : tail && !likely ? false : 'unclear'
    if (tail) return posted && foot && likely ? 'unclear' : false
    return likely && about.every((x, k) => x.up || heads[at[k]]!.posted) ? true : 'unclear'
  })()
  if (under !== true) return under
  return days || at.some((i, k) => k > 0 && !words(about[k - 1].end, i)) ? 'unclear' : true
}

/** The parts when each date stands under its words. What follows the last is a part without a date. */
function protosOver(lines: string[], heads: (Head | null)[]): Proto[] {
  const out: Proto[] = []
  let content: Line[] = []
  const start = (i: number): number => content.find((l) => l.s !== '')?.i ?? i
  for (let i = 0; i < lines.length; i++) {
    const head = heads[i], l = { i, s: lines[i] }
    if (!head) { content.push(l); continue }
    const under = lines.slice(i + 1, footerEnd(lines, heads, i)).map((s, k) => ({ i: i + 1 + k, s, own: true }))
    out.push({ start: start(i), head, heading: l.s, title: head.range, content: [...content, ...under], raw: [...content, l, ...under] })
    content = []
    i += under.length
  }
  if (content.some((l) => l.s !== '')) out.push({ start: start(0), head: null, heading: '', title: '', content, raw: content })
  return out
}

/** Whether line `k` can be the title of a date under it. */
const isTitle = (lines: string[], heads: (Head | null)[], k: number, ending: (s: string) => boolean): boolean => k >= 0 && lines[k] !== '' && !heads[k]
  && lines[k].length <= TITLE_MAX && !ending(lines[k]) && (k === 0 || lines[k - 1] === '') && /[\p{L}\p{N}]/u.test(lines[k])

/** Titles on the line above a lone date, the usual shape of a blog: the title's line to the date's. */
function titlesAbove(lines: string[], heads: (Head | null)[]): Map<number, number> {
  const out = new Map<number, number>()
  // Whether taking line `k` away leaves words, or a title, to the heading before it; without that they are its own.
  let last = -1, words = false
  const bare: boolean[] = []
  for (let k = 0; k < lines.length; k++) {
    bare.push(last >= 0 && !words)
    const h = heads[k]
    if (h) { last = k; words = h.title !== '' || h.words !== '' } else if (lines[k] !== '') words = true
  }
  const direct: number[] = [], over: number[] = []
  let every = true
  heads.forEach((h, i) => {
    if (!h || !h.alone || h.chat || h.date === null) return
    if (isTitle(lines, heads, i - 1, stops)) { if (!bare[i - 1]) direct.push(i); else every = false }
    else if (i > 1 && lines[i - 1] === '' && isTitle(lines, heads, i - 2, ends)) {
      if (!bare[i - 2]) over.push(i)
      else every = false
    } else every = false
  })
  for (const i of direct) out.set(i - 1, i)
  for (const i of over) if (every || lines[i - 2].startsWith('#')) out.set(i - 2, i)
  return out
}

/** The lines of a part, those cut short joined with spaces (or only noticed, when `join` is off). */
function joinLines(content: Line[], width: number, join: boolean, listed: (i: number) => boolean): { lines: Line[]; cut: boolean } {
  if (width === 0) return { lines: [...content], cut: false }
  const text = content.map((l) => l.s)
  const out: Line[] = []
  let cut = false, done = 0
  runs(text, 0, text.length, (k) => content[k].own === true || (k > 0 && content[k - 1].own === true) || listed(content[k].i), (a, b) => {
    while (done < a) out.push(content[done++])
    const whole = b - a > 1 && (b - a === 2 ? text[b - 1].length <= width && noRoom(text[a], text[a + 1], width) : widthOf(text, a, b) > 0)
    if (whole) cut = true
    if (whole && join) out.push({ i: content[a].i, s: text.slice(a, b).join(' ') })
    else for (let k = a; k < b; k++) out.push(content[k])
    done = b
  })
  while (done < content.length) out.push(content[done++])
  if (content[0]?.cut && out.length > 1) {
    cut = true
    if (join) out.splice(0, 2, { i: out[0].i, s: `${out[0].s} ${out[1].s}` })
  }
  return { lines: out, cut }
}

/** The date that a part's heading names, or may name. */
export const saidDate = (p: DiaryPart): string | null => p.date ?? p.maybe ?? null

/**
 * How the diary counts its days, by the parts with both a date and "Day 3": the date of its day 1 when they agree, and those that
 * say so. Dates that are not sure are asked only where no sure one stands, or to bear those out.
 */
export function countOf(parts: DiaryPart[]): { dayOne: string | null; by: DiaryPart[] } {
  const both = parts.filter((p) => p.dayN !== null && saidDate(p))
  const sure = both.filter((p) => p.date && !p.unsure)
  const start = (p: DiaryPart): number => dayNumber(saidDate(p)!) - p.dayN! + 1
  const by = sure.length ? sure : both
  if (!by.length || by.some((p) => start(p) !== start(by[0]))) return { dayOne: null, by }
  return { dayOne: new Date(start(by[0]) * 86_400_000).toISOString().slice(0, 10), by: both.filter((p) => start(p) === start(by[0])) }
}

/** The paragraphs of a part, one for each line that holds words, with the ids that `cutAt` takes. */
export function paragraphsOf(part: DiaryPart): { id: string; text: string }[] {
  return part.text.split('\n').filter((l) => l !== '').map((text, k) => ({ id: part.lineIds?.[k] ?? `${part.id}:${k}`, text }))
}
