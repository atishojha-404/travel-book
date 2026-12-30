// Which day of the book a part of a pasted diary goes to, and the faint line it gets there.
import { performance } from 'node:perf_hooks'
import { describe, expect, test } from 'vitest'
import { faintLine, placeParts, tripDays } from '../../src/core/diaryDays'
import type { LangId } from '../../src/core/lang'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { splitDiary, type SplitOptions, type TripDay } from '../../src/core/pasteDiary'
import { addWriting, writingPagesOf, writtenAnswers } from '../../src/core/prompts'

/** A day of the made-up book: its number, its date (null: photos without one) and its place. */
type Day = [day: number, date: string | null, place?: string]

const page = (id: string, kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id, kind, background: 'plain', elements, ...(day !== undefined ? { day } : {}) })
const photo = (id: string): Element =>
  ({ id: `e-${id}`, type: 'photo', photoId: id, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }) as Element

function bookOf(days: Day[], lang?: LangId): Book {
  const pages = [page('cover', 'cover'), ...days.map(([d], i) => page(`d${i}`, 'content', d, [photo(`p${i}`)]))]
  while (pages.length % 4 !== 3) pages.push(page(`n${pages.length}`, 'notes'))
  return {
    ...newBook('Nepal', 'Anita'), ...(lang && lang !== 'en' ? { lang } : {}),
    pages: [...pages, page('back', 'back')], picks: days.map((_, i) => `p${i}`),
    photos: days.map(([, date, place], i) => ({ id: `p${i}`, relPath: `p${i}.jpg`, size: 1, takenAt: date && `${date}T10:00:00`, ...(place ? { place } : {}) })),
  }
}
const nov = (d: number) => `2024-11-${String(d).padStart(2, '0')}`
/** Days 1, 2, 3 … on these days of November 2024. */
const novBook = (...dates: number[]) => bookOf(dates.map((d, i): Day => [i + 1, nov(d)]))

function place(b: Book, text: string, countsAll?: boolean, opts?: SplitOptions) {
  const trip = tripDays(b, [])
  const { places, askCount } = placeParts(b, splitDiary(text, trip, opts), trip, countsAll)
  return { days: places.map((p) => p.day), whys: places.map((p) => p.why), places, askCount, trip }
}
/** A diary with these headings and words under each. */
const diary = (...heads: string[]) => heads.map((h, i) => `${h}\nWords number ${i + 1} of the diary.`).join('\n\n')

describe('tripDays', () => {
  test('each day once, by number, with its date and place', () => {
    const b = bookOf([[2, nov(5)], [1, nov(4), 'Kathmandu'], [2, nov(5), 'Lukla'], [4, null], [5, null, 'Namche']])
    expect(tripDays(b, [])).toEqual([
      { day: 1, date: nov(4), label: 'Day 1 · 4 Nov · Kathmandu' }, { day: 2, date: nov(5), label: 'Day 2 · 5 Nov · Lukla' },
      { day: 4, date: null, label: 'Day 4' }, { day: 5, date: null, label: 'Day 5 · Namche' },
    ])
  })
  test('a book without days has none', () => expect(tripDays(bookOf([]), [])).toEqual([]))
  test('a camera with a wrong clock counts as corrected', () => {
    const b: Book = { ...bookOf([[1, nov(4)]]), cameraOffsetsMin: { X: 24 * 60 } }
    const item = { id: 'p0', relPath: 'p0.jpg', size: 1, kind: 'jpg', takenAt: `${nov(4)}T10:00:00`, camera: 'X', orientation: 1, width: 1, height: 1 } as MediaItem
    expect(tripDays(b, [item])[0].date).toBe(nov(5))
  })
})

describe('days counted in more than one way', () => {
  test('a "Day 4" waits when the dated ones do not count every day', () => {
    const r = place(novBook(3, 4, 5, 6, 7, 8, 9, 10, 11, 12), diary('Day 1 - 3 Nov', 'Day 2 - 4 Nov', 'Day 3 - 8 Nov', 'Day 4', 'Day 5 - Down'))
    expect([r.days, r.askCount]).toEqual([[1, 2, 6, null, null], null])
  })
  test('but is the book\'s when those count as the book does', () => {
    expect(place(novBook(3, 4, 8, 9, 10), diary('Day 1 - 3 Nov', 'Day 2 - 4 Nov', 'Day 3 - 8 Nov', 'Day 4', 'Day 5 - Down', 'Day 9')).days).toEqual([1, 2, 3, 4, 5, null])
  })
  test('an undated day before the first dated one is counted', () => {
    const b = bookOf([[1, null], [2, nov(5)], [3, nov(6)]])
    expect(place(b, diary('Day 1', 'Day 2', 'Day 3'))).toMatchObject({ days: [1, 2, 3], askCount: null })
    expect(place(b, diary('Day 1'))).toMatchObject({ days: [1], askCount: null })
    expect(place(bookOf([[1, null], [2, nov(5)], [3, nov(7)]]), diary('Day 3')).askCount).toEqual({ dayN: 3, everyDay: nov(6), book: nov(7) })
  })
})

describe('a part with a date', () => {
  test('goes to the day with that date', () => {
    const r = place(novBook(4, 5, 7), diary('7 Nov', '4 Nov', '5 Nov'))
    expect([r.days, r.whys]).toEqual([[3, 1, 2], [null, null, null]])
    expect(r.askCount).toBeNull()
  })
  test('between two days, or up to 7 days after the last, goes with the day before', () => {
    const r = place(novBook(4, 5, 8), diary('6 Nov 2024', '7 Nov 2024', '9 Nov 2024', '15 Nov 2024'))
    expect([r.days, r.whys]).toEqual([[2, 2, 3, 3], ['before', 'before', 'before', 'before']])
  })
  test('before the trip, or longer after it, waits', () => {
    const r = place(novBook(4, 5, 8), diary('3 Nov 2024', '16 Nov 2024', '5 Nov 2023'))
    expect([r.days, r.whys]).toEqual([[null, null, null], ['outside', 'outside', 'outside']])
  })
  test('two days with one date: the first takes it, also as the day before', () => {
    const r = place(bookOf([[1, nov(4)], [2, nov(5)], [3, nov(5)], [4, nov(8)]]), diary('5 Nov', '6 Nov'))
    expect(r.days).toEqual([2, 2])
  })
  test('"the day before" goes by dates, not by day numbers', () => {
    const r = place(bookOf([[1, nov(8)], [2, nov(4)], [3, nov(6)]]), diary('5 Nov', '7 Nov', '9 Nov', '3 Nov'))
    expect([r.days, r.whys]).toEqual([[2, 3, 1, null], ['before', 'before', 'before', 'outside']])
  })
  test('over the end of a month and a year', () => {
    const r = place(bookOf([[1, '2024-12-30'], [2, '2025-01-02']]), diary('31 Dec', '1 Jan', '2 Jan'))
    expect([r.days, r.whys]).toEqual([[1, 1, 2], ['before', 'before', null]])
  })
  test('a day without a date is never "the day before"', () => {
    const r = place(bookOf([[1, nov(4)], [2, null], [3, nov(6)]]), diary('5 Nov', '7 Nov'))
    expect(r.days).toEqual([1, 3])
  })
  test('the date beats "Day 3" beside it', () => {
    expect(place(novBook(4, 5, 6), diary('Day 3 – 5 Nov')).days).toEqual([2])
  })
  test.each(['Day 1 – 5–6 Nov – Rest days', 'Day 1 - 5-11-2024 - Rest days', 'Day 1 – 5–6 Nov'])('%s is not read as days 1 to 5', (h) => {
    expect(place(novBook(4, 5, 6), diary(h)).days).toEqual([2])
  })
  test('waits while day or month first is asked, with "Day 3" too, and goes once it is answered', () => {
    const b = bookOf([[1, '2024-05-05'], [2, '2024-05-06'], [3, '2024-05-07'], [4, '2024-06-05'], [5, '2024-07-05']])
    const text = diary('Day 1 (06/05)', '05/06', 'Day 2')
    const open = place(b, text)
    expect(open.days.slice(0, 2)).toEqual([null, null])
    expect(open.whys.slice(0, 2)).toEqual([null, null])
    expect(place(b, text, undefined, { dayFirst: true }).days.slice(0, 2)).toEqual([2, 4])
    expect(place(b, text, undefined, { dayFirst: false }).days.slice(0, 2)).toEqual([4, 2])
  })
})

test('words without a date or a "Day 3" wait, without a note', () => {
  const r = place(novBook(4, 5), `We packed all night.\n\n${diary('4 Nov')}`)
  expect([r.days, r.whys]).toEqual([[null, 1], [null, null]])
})

describe('"Day 3" without a date', () => {
  test("goes to the book's day when no day is left out", () => {
    const r = place(novBook(4, 5, 6), diary('Day 1', 'Day 2', 'Day 3'))
    expect([r.days, r.whys, r.askCount]).toEqual([[1, 2, 3], [null, null, null], null])
  })
  test('a trip with a day without photos: what differs waits and is asked once', () => {
    const b = novBook(4, 5, 7, 8, 9, 10, 11, 12), text = diary(...Array.from({ length: 9 }, (_, i) => `Day ${i + 1}`))
    const open = place(b, text)
    expect(open.days).toEqual([1, 2, null, null, null, null, null, null, null])
    expect(open.whys).toEqual([null, null, ...Array(7).fill('count')])
    expect(open.askCount).toEqual({ dayN: 3, everyDay: nov(6), book: nov(7) })

    const every = place(b, text, true)
    expect(every.days).toEqual([1, 2, 2, 3, 4, 5, 6, 7, 8])
    expect(every.whys).toEqual([null, null, 'before', ...Array(6).fill(null)])
    // The question stays, so that the answer can be changed.
    expect(every.askCount).toEqual(open.askCount)

    const books = place(b, text, false)
    expect(books.days).toEqual([1, 2, 3, 4, 5, 6, 7, 8, null])
    expect(books.askCount).toEqual(open.askCount)
  })
  test('parts with both a date and "Day 3" settle it', () => {
    const r = place(novBook(4, 5, 7, 8), diary('Day 1 – 3 Nov 2024', 'Day 2 – 4 Nov', 'Day 4', 'Day 5'))
    expect([r.days, r.whys, r.askCount]).toEqual([[null, 1, 2, 3], ['outside', null, 'before', null], null])
  })
  test('a single one that begins on another day than the trip moves nothing before the person says so', () => {
    const b = novBook(4, 5, 7, 8), text = diary('Day 1 – 3 Nov 2024', 'Day 2', 'Day 4', 'Day 5')
    const open = place(b, text)
    expect([open.days, open.whys]).toEqual([[null, null, null, null], ['outside', 'count', 'count', 'count']])
    expect(open.askCount).toEqual({ dayN: 2, everyDay: nov(4), book: nov(5) })
    expect(place(b, text, true).days).toEqual([null, 1, 2, 3])
    expect(place(b, text, false).days).toEqual([null, 2, 4, null])
    // Said twice of one day, it is one all the same.
    expect(place(b, diary('Day 1 – 3 Nov', 'Day 1 – 3 Nov: Later', 'Day 2')).days).toEqual([null, null, null])
  })
  test('a "Day 2" whose date small letters go on with waits when the two do not agree, and the others are asked', () => {
    const b = novBook(3, 4, 5, 6, 7, 8, 9, 10)
    for (const line of ['Day 2 - 8 Nov flight booked', 'Day 2: 7 Nov is the summit day, so we trained']) {
      const text = diary('Day 1', line, 'Day 3', 'Day 4'), r = place(b, text)
      expect([r.days, r.askCount?.dayN, r.askCount?.book], line).toEqual([[null, null, null, null], 1, nov(3)])
      expect(place(b, text, false).days, line).toEqual([1, null, 3, 4])
      // Another date of the diary that is sure says how it counts.
      expect(place(b, diary('Day 1 - 3 Nov', line, 'Day 3')).days, line).toEqual([1, null, 3])
    }
    expect(place(b, diary('Day 1', 'Day 2 - 4 Nov by bus', 'Day 3')).days).toEqual([1, 2, 3])
    expect(place(novBook(3, 5, 6), diary('Day 2 - 5 Nov by bus')).days).toEqual([2])
  })
  const TEN = novBook(3, 4, 5, 6, 7, 8, 9, 10, 11, 12)
  test.each([
    [['Day 1 - 5 Nov fly to Lukla', 'Day 2 - 6 Nov walk to Namche', 'Day 3 - Rest'], [3, 4, 5]],
    [['Tag 1 – 5.11. nach Lukla', 'Tag 2 – 6.11. nach Namche', 'Tag 3 – Ruhetag'], [3, 4, 5]],
    [['Jour 1 - 5 novembre départ de Paris', 'Jour 2 - 6 novembre vol', 'Jour 4 - Repos'], [3, 4, 6]],
    [['दिन 1 - 5 नवंबर घर से निकले', 'दिन 2 - 6 नवंबर दिल्ली पहुँचे', 'दिन 4 - आराम'], [3, 4, 6]],
    [['Day 1 (5 Nov): Lukla', 'Day 2 - 6 Nov walk to Namche', 'Day 3'], [3, 4, 5]],
    // Figures, whose words stay whole.
    [['Day 1 - 5/11 fly to Lukla', 'Day 2 - 6/11 walk to Namche', 'Day 3'], [3, 4, 5]],
    [['Day 1 - 11/5 fly to Lukla', 'Day 2 - 11/6 walk to Namche', 'Day 3'], [3, 4, 5]],
    [['दिन १: ५/११ लुक्ला', 'दिन २: ६/११ नामचे'], [3, 4]],
    [['Day 1 - 1/11 pack', 'Day 2 - 2/11 fly', 'Day 3 - 3/11 land', 'Day 4'], [null, null, 1, 2]],
    [['Day 1 - 3/11 land', 'Day 2 - 4/11 walk', 'Day 3'], [1, 2, 3]],
  ])('dates that are not sure say how the diary counts when two of them agree: %j', (heads, want) => {
    const r = place(TEN, diary(...heads))
    expect([r.days, r.askCount]).toEqual([want, null])
  })
  test('one alone that begins on another day asks for the others, in figures for itself too', () => {
    const text = diary('Day 1 - 5 Nov fly to Lukla', 'Day 2'), r = place(TEN, text)
    expect([r.days, r.askCount]).toEqual([[null, null], { dayN: 2, everyDay: nov(6), book: nov(4) }])
    expect(place(TEN, text, true).days).toEqual([3, 4])
    expect(place(TEN, text, false).days).toEqual([null, 2])
    for (const line of ['Day 1 - 5/11 fly to Lukla', 'दिन १: ५/११ लुक्ला', 'Day 1 - 5/11-Lukla']) {
      const f = place(TEN, diary(line, 'Day 2'))
      expect([f.days, f.askCount], line).toEqual([[null, null], { dayN: 1, everyDay: nov(5), book: nov(3) }])
      expect(place(TEN, diary(line, 'Day 2'), true).days, line).toEqual([3, 4])
      expect(place(TEN, diary(line, 'Day 2'), false).days, line).toEqual([1, 2])
    }
  })
  test('when they contradict each other the parts without a date wait', () => {
    expect(place(TEN, diary('Day 1 - 3 Nov fly', 'Day 2 - 4 Nov walk', 'Day 3 - 8 Nov walk', 'Day 4')).days).toEqual([1, 2, null, null])
  })
  test('a figure that the sure dates do not bear out waits by itself', () => {
    expect(place(TEN, diary('Day 1 - 3 Nov', 'Day 2 - 4 Nov', 'Day 4: 5/11 of us were ill', 'Day 5')).days).toEqual([1, 2, null, 5])
  })
  test('a date in brackets is sure', () => {
    expect(place(TEN, diary('Day 1 (5 Nov) fly to Lukla')).days).toEqual([3])
  })
  test('hours behind "Day 4" move nothing', () => {
    const r = place(novBook(3, 4, 5, 6, 7, 8, 9, 10), diary('Day 1', 'Day 4: 10/11 hrs, 5000m', 'Day 5'))
    expect([r.days, r.askCount]).toEqual([[1, 4, 5], null])
  })
  test('settled, an answer given before changes nothing', () => {
    expect(place(novBook(4, 5, 7), diary('Day 1 – 4 Nov', 'Day 4'), false).days).toEqual([1, 3])
  })
  test('past the last day of a book that leaves no day out it goes by the calendar', () => {
    const r = place(novBook(4, 5), diary('Day 3', 'Day 9', 'Day 10'))
    expect([r.days, r.whys, r.askCount]).toEqual([[2, 2, null], ['before', 'before', 'outside'], null])
  })
  test('a day whose pages were taken out goes with the day before', () => {
    const r = place(bookOf([[1, nov(4)], [2, nov(5)], [4, nov(7)]]), diary('Day 3'))
    expect([r.days, r.whys]).toEqual([[2], ['before']])
  })
  test('waits without a question when the book has no such day and leaves days out', () => {
    const r = place(novBook(4, 5, 7), diary('Day 4'))
    expect([r.days, r.whys, r.askCount]).toEqual([[null], [null], null])
  })
  test('dates out of day order are asked', () => {
    const r = place(bookOf([[1, nov(5)], [2, nov(4)]]), diary('Day 1', 'Day 2'))
    expect([r.days, r.askCount]).toEqual([[null, null], { dayN: 1, everyDay: nov(4), book: nov(5) }])
  })
  test('a book whose first day was taken out asks', () => {
    const r = place(bookOf([[2, nov(5)], [3, nov(6)]]), diary('Day 2'))
    expect([r.days, r.askCount]).toEqual([[null], { dayN: 2, everyDay: nov(6), book: nov(5) }])
  })
  test("in a book without dates it is the book's day, also with a date beside it", () => {
    const r = place(bookOf([[1, null], [2, null]]), diary('Day 2', 'Day 1 – 5 Nov', 'Day 3', '6 Nov'))
    expect([r.days, r.whys, r.askCount]).toEqual([[2, 1, null, null], [null, null, null, null], null])
  })
  test('a day of undated photos is matched by its number, unless the days are counted another way', () => {
    expect(place(bookOf([[1, nov(4)], [2, nov(5)], [3, null]]), diary('Day 3')).days).toEqual([3])
    const gap = bookOf([[1, nov(4)], [2, nov(6)], [3, null]])
    expect(place(gap, diary('Day 2', 'Day 3')).days).toEqual([null, null])
    expect(place(gap, diary('Day 2', 'Day 3'), true).days).toEqual([1, 2])
    expect(place(gap, diary('Day 2', 'Day 3'), false).days).toEqual([2, 3])
  })
})

describe('already in the book', () => {
  const LONG = Array.from({ length: 400 }, (_, i) => `Step ${i} went over a bridge, and then up.`).join(' ')
  const write = (b: Book, ...parts: [day: number, text: string][]) => addWriting(parts.map(([day, text]) => ({ day, line: '', text })))(b)

  test('a part that ran on over pages, however its spaces fall', () => {
    const b = write(novBook(4, 5), [1, 'Typed before.'], [1, LONG], [1, 'And after.'])
    expect(writingPagesOf(b, 1).length).toBeGreaterThan(1)
    expect(writtenAnswers(b, 1).length).toBeGreaterThan(3)
    const r = place(b, `4 Nov\n${LONG.replace(/ up\. /g, ' up.\n\n')}\n\n5 Nov\nSomething new.`)
    expect([r.days, r.whys]).toEqual([['out', 2], ['already', null]])
  })
  test('a short part inside a longer sentence is not', () => {
    const b = write(novBook(4, 5), [1, 'We had tea. Rest day. Then we slept.'], [1, 'A rest'], [1, 'day at last'])
    expect(place(b, '4 Nov\nRest day.').days).toEqual([1])
    expect(place(b, '4 Nov\nWe had tea.').days).toEqual([1])
    expect(place(b, '4 Nov\nThen we slept.').days).toEqual([1])
    expect(place(b, '4 Nov\nrest').days).toEqual([1])
    expect(place(b, '4 Nov\nA rest\nday at last').days).toEqual(['out'])
  })
  test('answers of two days are not read as one', () => {
    const b = write(novBook(4, 5), [1, 'We walked up.'], [2, 'We walked down.'])
    expect(place(b, '4 Nov\nWe walked up.\nWe walked down.').days).toEqual([1])
  })
  test('on another day than its own, or without any date, too', () => {
    const b = write(novBook(4, 5), [2, 'We walked up.'])
    expect(place(b, '4 Nov\nWe walked up.').whys).toEqual(['already'])
    expect(place(b, 'We walked up.').days).toEqual(['out'])
  })
  test('nothing is asked for parts that are all in the book', () => {
    const b = write(novBook(4, 7), [2, 'We walked up.'])
    expect(place(b, 'Day 2\nWe walked up.').askCount).toBeNull()
    expect(place(b, 'Day 2\nWe walked down.').askCount).not.toBeNull()
  })
  test('adding a diary and pasting it again leaves all of it out', () => {
    const b = novBook(4, 5, 7), text = `4 Nov: Lukla\n${LONG}\n\n5 Nov\nShort.\n\n6 Nov\n${LONG.slice(0, 900)}`
    const r = place(b, text)
    const added = addWriting(r.places.map(({ part, day }) => ({ day: day as number, line: faintLine(b, part, day as number, r.trip), text: part.text })))(b)
    expect(place(added, text).days).toEqual(['out', 'out', 'out'])
  })
  test('quick for 400 parts against a book full of writing', () => {
    const same = 'a'.repeat(470)
    const b = write(bookOf(Array.from({ length: 30 }, (_, i): Day => [i + 1, nov(i + 1)])), ...Array.from({ length: 400 }, (_, i): [number, string] => [i % 30 + 1, same]))
    const trip = tripDays(b, [])
    const split = splitDiary(Array.from({ length: 400 }, (_, i) => `${i % 2 ? 5 : 6} Nov 2024\n${same.slice(1)}b`).join('\n\n'), trip)
    const t = performance.now()
    const { places } = placeParts(b, split, trip)
    expect(performance.now() - t).toBeLessThan(1000)
    expect(places).toHaveLength(400)
  })
})

describe('faintLine', () => {
  const trip: TripDay[] = [{ day: 1, date: nov(4) }, { day: 2, date: nov(5) }, { day: 3, date: nov(7) }, { day: 4, date: null }]
  const line = (heading: string, day: number, lang?: LangId, opts?: SplitOptions) => {
    const b = bookOf([], lang)
    return faintLine(b, splitDiary(`${heading}\nSome words of the day.`, trip, opts).parts[0], day, trip)
  }
  test.each<[string, number, string]>([
    // The title alone on the day of its date.
    ['5 Nov: Rest day', 2, 'Rest day'], ['5 Nov', 2, ''], ['Day 9 – 5 Nov – Rest day', 2, 'Rest day'],
    // With its date on any other day, or on one without a date.
    ['6 Nov: Rest day', 2, '6 Nov · Rest day'], ['6 Nov', 2, '6 Nov'], ['5 Nov: Rest day', 4, '5 Nov · Rest day'],
    ['Day 2 – 6 Nov – Rest day', 2, '6 Nov · Rest day'],
    // The same day of another year says the year.
    ['5 Nov 2023: Rest day', 2, '5 Nov 2023 · Rest day'],
    // A range says its date itself.
    ['5-6 Nov: Rest days', 2, '5-6 Nov: Rest days'], ['5-6 Nov: Rest days', 1, '5-6 Nov: Rest days'], ['5–6 Nov', 1, '5–6 Nov'], ['Day 1 – 5–6 Nov – Rest days', 3, '5–6 Nov – Rest days'], ['Day 1-2 – 5 Nov – Rest days', 2, 'Day 1-2 – 5 Nov – Rest days'],
    // "Day 3" stays on another day.
    ['Day 3: Lukla', 3, 'Lukla'], ['Day 3', 3, ''], ['Day 3: Lukla', 2, 'Day 3 · Lukla'], ['Day three', 2, 'Day 3'], ['Day 3: Lukla', 4, 'Day 3 · Lukla'],
    ['Day 7-8: Down again', 2, 'Day 7-8: Down again'],
    // A title that starts with some other date or day still gets its own.
    ['6 Nov: 5 Nov was better', 2, '6 Nov · 5 Nov was better'],
  ])('%s on day %i is "%s"', (heading, day, out) => { expect(line(heading, day)).toBe(out) })
  test("the date and the day are in the book's language", () => {
    expect(line('6 Nov: Ruhetag', 2, 'de')).toBe('6. Nov. · Ruhetag')
    expect(line('Day 3: Repos', 2, 'fr')).toBe('Jour 3 · Repos')
  })
  test('a date whose order is not answered stands as it was written', () => {
    const may: TripDay[] = [{ day: 1, date: '2024-05-06' }, { day: 2, date: '2024-06-05' }]
    const lineOf = (text: string, opts?: SplitOptions) => faintLine(bookOf([]), splitDiary(text, may, opts).parts[0], 1, may)
    expect(lineOf('05/06: Rest day\nWords here.')).toBe('05/06 · Rest day')
    expect(lineOf('05/06: Rest day\nWords here.', { dayFirst: true })).toBe('5 Jun · Rest day')
    expect(lineOf('05/06: Rest day\nWords here.', { dayFirst: false })).toBe('Rest day')
    // A range has it in its title already.
    expect(lineOf('05/06 - 06/06: Rest days\nWords here.')).toBe('05/06 - 06/06: Rest days')
  })
  test('words without a heading have none', () => {
    expect(faintLine(bookOf([]), splitDiary('Only words here.', trip).parts[0], 2, trip)).toBe('')
  })
})
