import { describe, expect, test } from 'vitest'
import { fold, isoOf, readDay, readSpan, readTime, readWeekday, type RawDate } from '../../src/core/diaryDates'
import { chapterRange, dateRange, dayLineText, dayMonth, LANGS, shortDate, WORDS } from '../../src/core/lang'

/** The first day read at the start of `s`, as y-m-d; figures of an unknown order as a/b. */
const show = (d: RawDate) => ('a' in d ? `${d.a}/${d.b}/${d.y ?? '?'}` : `${d.y ?? '?'}-${d.m}-${d.d}`)
const read = (s: string) => {
  const r = readSpan(fold(s), 0)[0]
  return r ? show(r.date) : null
}
/** How much of `s` the date takes. */
const taken = (s: string) => {
  const f = fold(s), r = readSpan(f, 0)[0]
  return r ? s.slice(0, f.at[r.end]) : null
}

describe('one date', () => {
  test.each([
    ['5 November 2024', '2024-11-5'], ['5 November', '?-11-5'], ['5th of November', '?-11-5'], ['5th November, 2024', '2024-11-5'],
    ['Nov 5', '?-11-5'], ['November 5th, 2024', '2024-11-5'], ['NOV 5 2024', '2024-11-5'], ['nov. 5', '?-11-5'], ['Sept. 3', '?-9-3'],
    ['1er novembre', '?-11-1'], ['1er août 2024', '2024-8-1'], ['1er aout', '?-8-1'], ['5. November 2024', '2024-11-5'], ['3. März', '?-3-3'],
    ['5 de noviembre 2024', '2024-11-5'], ['5 de noviembre de 2024', '2024-11-5'], ['5 de noviembre del 2024', '2024-11-5'], ['1º de noviembre', '?-11-1'],
    ['2024-11-05', '2024-11-5'], ['5/11', '5/11/?'], ['05/11/2024', '5/11/2024'], ['5/11/24', '5/11/2024'],
    ['5.11.', '?-11-5'], ['5.11.2024', '2024-11-5'], ['5.11.24', '2024-11-5'], ['5-11-2024', '5/11/2024'],
    ['५ नोभेम्बर २०२४', '2024-11-5'], ['5 नवम्बर', '?-11-5'], ['5 सितम्बर', '?-9-5'], ['5 दिसम्बर', '?-12-5'], ['5 अक्तूबर', '?-10-5'],
    ['5 फरवरी', '?-2-5'], ['5 फ़रवरी', '?-2-5'], ['5 नोभेम्वर', '?-11-5'], ['5 सेप्टेम्वर', '?-9-5'], ['5 डिसेम्वर', '?-12-5'],
    ['5 अक्टुबर', '?-10-5'], ['5 अगष्ट', '?-8-5'], ['29 Feb', '?-2-29'], ['5\u00a0nov.\u00a02024', '2024-11-5'],
  ])('%s', (s, want) => {
    expect(read(s)).toBe(want)
    expect(taken(s)).toBe(s)
  })

  test.each([
    '31 April', '30 Feb', '0 Nov', '32 Nov', '29 Feb 2023', '2024-13-05', '13/13', '45/11/2024', '11.25.2024', '5.11 km', '5.11.24.7', '5.11.3',
    '24:10', '105 Nov', '5 Novels', '5 people', 'Nov 5:30', 'Nov 5.5 km', 'Nov 2024', '5-11', '1/2/3/4', '२०८१-०७-२०', '२१ कार्तिक', '5-11-2081', 'May', '',
  ])('no date: %s', (s) => expect(read(s)).toBeNull())

  test('a height after the month is not a year', () => {
    expect(taken('6 Nov 2000 m up')).toBe('6 Nov')
    expect(taken('6 Nov 2024 mid-morning')).toBe('6 Nov 2024')
  })

  test('two-figure years only in dates of figures', () => expect(taken('7 Nov 24 people')).toBe('7 Nov'))

  test.each([
    ['7 Nov 24-hour bus ride', '7 Nov'], ['7 Nov 24–hour bus ride', '7 Nov'], ['5 Nov 24, 25 or 26 people came', '5 Nov'], ['5 Nov 24 – 26 people', '5 Nov'], ['5 Nov 24 - 26 people', '5 Nov'], ['5 Nov 24: 12 of us', '5 Nov 24'],
    ['5 Nov 24', '5 Nov 24'], ['5 Nov 24, Lukla', '5 Nov 24'], ['5 Nov 24 - Lukla', '5 Nov 24'], ['5 Nov 24 – Lukla', '5 Nov 24'], ['5 Nov 24, 21:03', '5 Nov 24'], ['5 Nov 24, 9 pm', '5 Nov 24'], ['5 Nov 24.', '5 Nov 24'], ['5 Nov 24)', '5 Nov 24'],
    ['5 Nov 24 – 7 Nov 24', '5 Nov 24 – 7 Nov 24'], ['5 Nov 24 - 7 Nov 24: Lukla', '5 Nov 24 - 7 Nov 24'],
  ])('24 as the trip\'s year, or as a number: %s', (s, want) => {
    const f = fold(s, new Set([2024])), r = readSpan(f, 0)[0]
    expect(s.slice(0, f.at[r.end])).toBe(want)
  })

  test('every month name of the six languages', () => {
    for (const l of LANGS) for (const names of [WORDS[l].months, WORDS[l].shortMonths]) {
      names.forEach((n, m) => {
        for (const w of [n, n.toUpperCase(), n.replace(/\.$/, ''), n.normalize('NFD')]) expect(read(`5 ${w}`), w).toBe(`?-${m + 1}-5`)
      })
    }
  })
})

describe('ranges count as their first day', () => {
  test.each([
    ['5–6 Nov', '?-11-5'], ['5 - 6 Nov 2024', '2024-11-5'], ['5 & 6 November', '?-11-5'], ['5/6 Nov', '?-11-5'], ['Nov 5-6', '?-11-5'],
    ['Nov 5-6, 2024', '2024-11-5'], ['3 Nov – 10 Nov 2024', '2024-11-3'], ['30 Dec – 2 Jan 2025', '2024-12-30'], ['5/11 – 6/11', '5/11/?'],
    ['5.–7.11.2024', '2024-11-5'], ['5.11.–7.11.2024', '2024-11-5'], ['1er–3 nov.', '?-11-1'], ['3 – 10 de noviembre de 2024', '2024-11-3'],
    ['2024-11-05 – 2024-11-07', '2024-11-5'],
  ])('%s', (s, want) => {
    expect(read(s)).toBe(want)
    expect(taken(s)).toBe(s)
    expect(readSpan(fold(s), 0)[0].range).toBe(true)
  })
  test('the single date is offered after the range', () => {
    expect(readSpan(fold('Nov 5 – 10 km'), 0).map((r) => r.range)).toEqual([true, false])
    expect(readSpan(fold('10–3 Nov'), 0)).toEqual([])
  })
})

describe('every date the app prints is read back', () => {
  const pad = (n: number) => String(n).padStart(2, '0')
  const plain = (iso: string, year = true) => { const [y, m, d] = iso.split('-').map(Number); return `${year ? y : '?'}-${m}-${d}` }
  test.each(LANGS)('%s', (l) => {
    for (let m = 1; m <= 12; m++) for (const d of [1, 2, 14, 28]) {
      const iso = `2024-${pad(m)}-${pad(d)}`, next = `2024-${pad(m)}-${pad(d + 1)}`
      expect(read(dayMonth(l, iso))).toBe(plain(iso, false))
      expect(read(shortDate(l, iso))).toBe(plain(iso))
      expect(taken(shortDate(l, iso))).toBe(shortDate(l, iso))
      for (const full of [dateRange(l, [iso, iso]), dateRange(l, [iso, next])]) {
        expect(read(full), full).toBe(plain(iso))
        expect(taken(full)).toBe(full)
      }
      expect(read(chapterRange(l, iso, next))).toBe(plain(iso, false))
      const line = dayLineText(l, iso, 3440), f = fold(line)
      const w = readWeekday(f, 0)
      expect(w, line).not.toBeNull()
      expect(show(readSpan(f, w!)[0].date), line).toBe(plain(iso))
    }
    expect(read(dateRange(l, ['2024-10-05', '2024-11-09']))).toBe('2024-10-5')
    expect(read(dateRange(l, ['2026-12-30', '2027-01-02']))).toBe('2026-12-30')
    expect(read(chapterRange(l, '2024-10-30', '2024-11-02'))).toBe('?-10-30')
    expect(read(chapterRange(l, '2026-12-30', '2027-01-02'))).toBe('2026-12-30')
  })
})

describe('"Day 3"', () => {
  test.each([
    ['Day 3', 3], ['DAY 12', 12], ['Day Three', 3], ['day twelve', 12], ['3. Tag', 3], ['3e jour', 3], ['3ème jour', 3], ['1er jour', 1], ['Jour 3', 3],
    ['Día 3', 3], ['Dia 3', 3], ['Tag 3', 3], ['दिन 3', 3], ['दिन ३', 3], ['Day 3-4', 3], ['Days 3–4', 3], ['Day 3 & 4', 3], ['Día uno', 1], ['Tag eins', 1],
  ])('%s', (s, n) => {
    const f = fold(s), r = readDay(f, 0)[0]
    expect(r?.n).toBe(n)
    expect(f.at[r.end]).toBe(s.length)
  })
  test.each(['Day', 'Day 0', 'Day 3rd', 'Days 3', 'Daylight 3', 'Day 1234', 'Day thirteen', 'Day 3.5', '3 day', 'today 3'])('not: %s', (s) => {
    expect(readDay(fold(s), 0)).toEqual([])
  })
})

describe('times and weekdays', () => {
  test.each([
    '21:03', '21:03:15', '9.30 pm', '21h03', '21 h 03', '21:03 Uhr', '9:03\u202fPM', '9:03 p.m.', 'at 21:03', 'à 21:03', 'um 21:03', 'a las 21:03',
    '21:03 GMT+5:45', '21:03:00 +0545', '21:03 MEZ', '21:03 +05:45', '9:03:12 PM GMT+5:45', '21:03 UTC', 'T08:00:12.123Z', '08:00:12.123456+05:45', '21:03:15,250',
  ])('%s', (s) => {
    const f = fold(s), t = readTime(f, 0, s)
    expect(t && f.at[t.end]).toBe(s.length)
  })
  test('what is no time, and no zone', () => {
    for (const s of ['9.30', '25:03', '21:3', '21', '21:034', 'at home']) expect(readTime(fold(s), 0, s), s).toBeNull()
    for (const s of ['21:03 Lukla', '21:03 us']) expect(readTime(fold(s), 0, s)?.end, s).toBe(5)
  })
  test('weekdays, long and short, in six languages', () => {
    const long = ['Sunday', 'monday', 'TUESDAY', 'Wed', 'dimanche', 'mercredi', 'Miércoles', 'sábado', 'Donnerstag', 'Sonnabend', 'सोमवार', 'बृहस्पतिवार', 'मङ्गलबार', 'बिहीबार', 'आइतबार']
    for (const w of [...long, ...LANGS.flatMap((l) => WORDS[l].weekdays)]) expect(readWeekday(fold(`${w}, 5`), 0), w).toBe(fold(`${w}, `).s.length)
    expect(readWeekday(fold('Sunny 5'), 0)).toBeNull()
  })
})

test('a date in figures by both orders', () => {
  expect(isoOf({ a: 5, b: 11, y: 2024 }, 2024, true)).toBe('2024-11-05')
  expect(isoOf({ a: 5, b: 11, y: null }, 2023, false)).toBe('2023-05-11')
  expect(isoOf({ a: 13, b: 11, y: null }, 2024, false)).toBeNull()
  expect(isoOf({ d: 29, m: 2, y: null }, 2023, true)).toBeNull()
})
