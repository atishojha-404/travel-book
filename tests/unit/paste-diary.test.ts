import { describe, expect, test } from 'vitest'
import { MAX_DIARY_CHARS, MAX_PARTS, paragraphsOf, splitDiary, type Split, type TripDay } from '../../src/core/pasteDiary'
import { dateRange, dayLineText, dayMonth, LANGS, shortDate } from '../../src/core/lang'

const days = (...dates: (string | null)[]): TripDay[] => dates.map((date, i) => ({ day: i + 1, date }))
const NOV = days('2024-11-03', '2024-11-04', '2024-11-05', '2024-11-06', '2024-11-07', '2024-11-08', '2024-11-09', '2024-11-10')

type Opts = Parameters<typeof splitDiary>[2]
/** Each part as `date or Day N | title | words`, the months of 2024 cut to MM-DD. */
const brief = (s: Split): string[] => s.parts.map((p) =>
  `${[p.date?.replace(/^2024-/, ''), p.dayN === null ? '' : `Day ${p.dayN}`].filter(Boolean).join(' ')}|${p.title}|${p.text}`)
const parts = (text: string, trip = NOV, opts?: Opts): string[] => brief(splitDiary(text, trip, opts))
/** Whether a line at the start of the text is a heading, the text going on under it. */
const heads = (line: string, trip = NOV): boolean => splitDiary(`${line}\nMore.`, trip).parts[0].heading !== ''

describe('cleaning', () => {
  test('line ends, tabs, blank lines, rules and marks of no width', () => {
    expect(parts('5 Nov\r\n\r\n\r\n\tWe \u200bwalked.\u00ad  \r=====\r* * *\rAnd\tslept.\u2028Late.\n\n\n\n')).toEqual(['11-05||We walked.\nAnd slept.\nLate.'])
  })
  test('the joiners of letters and emoji stay', () => {
    expect(parts('5 Nov\nक्\u200dष 👩\u200d🍳 می\u200cخواهم')).toEqual(['11-05||क्\u200dष 👩\u200d🍳 می\u200cخواهم'])
  })
  test('nothing at all', () => {
    for (const s of ['', ' \n\t\n', '\u200b', '-----']) expect(splitDiary(s, NOV)).toEqual({ parts: [], tooMany: false, joined: false, order: null, dayOne: null })
  })
})

describe('what is a heading', () => {
  test.each([
    '5 Nov', '# 5 Nov', '## 5 Nov ##', '* 5 Nov', '- 5 Nov', '> 5 Nov', '• 5 Nov', '_5 Nov_', '**5 Nov**', '[5 Nov]', 'Tue 5 Nov', 'Tuesday, 5 November', 'mar. 5 nov.',
    'Le 5 novembre', 'El 5 de noviembre', 'Dienstag, den 5. November', 'On 5 Nov', 'Le mardi 5 novembre', '5 Nov, Tuesday', '5 Nov (Tue)', '५ नोभेम्बर २०२४, मङ्गलबार',
    'Date: 5 Nov', 'Posted on: 5 Nov', 'Posted on 5 Nov 2024', 'Published: 5 Nov', 'Sent: 5 Nov', 'Datum: 5. Nov.', 'Gesendet: Dienstag, 5. November 2024 21:03',
    'Envoyé : mardi 5 novembre 2024 21:03', 'Fecha: 5 nov', 'Enviado: 5 nov', 'दिनांक: 5 नवंबर', 'तारीख: 5 नवंबर', 'मिति: ५ नोभेम्बर', '**Date:** 5 Nov',
    '5 Nov 21:03', '5 Nov, 9.30 pm', '7 Nov 21h03', '5 Nov 2024 at 21:03:00 GMT+5:45', '5 novembre 2024 à 21:03', '5. November 2024 um 21:03 Uhr',
    'Tue, 5 Nov 2024 21:03:00 +0545', '5 Nov:', '5 Nov –', '5 Nov.', 'Day 3', 'DAY 3', 'Day Three', 'दिन ५', '3. Tag', '3e jour', '5/11', '5.11.', '5-11-2024', '2024-11-05',
  ])('alone on its line: %s', (line) => {
    const p = splitDiary(`Before that.\n${line}\nWe walked.`, NOV).parts
    expect(p.map((x) => [x.heading, x.title, x.text])).toEqual([['', '', 'Before that.'], [line, '', 'We walked.']])
  })

  test.each([
    ['5 Nov: Lukla', 'Lukla'], ['5 Nov – Lukla', 'Lukla'], ['5 Nov — Lukla', 'Lukla'], ['5 Nov | Lukla', 'Lukla'], ['5 Nov · Lukla', 'Lukla'], ['5 Nov - Lukla', 'Lukla'],
    ['5 Nov 2024. Lukla', 'Lukla'], ['5 Nov. Lukla', 'Lukla'], ['5 Nov: lukla', 'lukla'], ['5 Nov - by bus', 'by bus'], ['Day 3: Lukla', 'Lukla'], ['Day 3. to Lukla', 'to Lukla'],
    ['5 नवंबर, लुक्ला की उड़ान', 'लुक्ला की उड़ान'], ['५ नोभेम्बर २०२४ लुक्ला', 'लुक्ला'], ['**5 Nov** Lukla', 'Lukla'], ['**5 Nov:** Lukla', 'Lukla'], ['## Day 3: Lukla ##', 'Lukla'],
    ['5 Nov Kathmandu to Lukla', 'Kathmandu to Lukla'], ['5 Nov, Kathmandu', 'Kathmandu'], ['5 Nov 12 km to Lukla', '12 km to Lukla'], ['Nov 5, 14 km on foot', '14 km on foot'],
    ['5 Nov 2000 m up', '2000 m up'], ['5 Nov 24 people on the bus', '24 people on the bus'], ['5 Nov (Lukla)', '(Lukla)'], ['5 Nov 6:30 Flight', '6:30 Flight'],
    ['Day 3 Lukla', 'Lukla'], ['Di, 5.11. Lukla', 'Lukla'], ['Thu 7 Nov 2024 · up to 3,440 m', 'up to 3,440 m'],
  ])('with a title: %s', (line, title) => {
    expect(splitDiary(`Before that.\n${line}\nWe walked.`, NOV).parts.map((x) => x.title)).toEqual(['', title])
  })

  test.each([
    '5 November was cold.', 'Day 3 was hard.', 'May 5 people came, or six.', '5.11 km to go.', '1/2 cup rice', '1/2 Cup Rice', '3 Mars Bars', '2 Mai Tais',
    'Day 3-day pass', 'May 5-minute showers bother nobody', '3/4 - done', '7.11 Namche', '5 Nov. we left', '5 नवंबर को हम चले', '5 नवंबर 2024 को हम वहाँ पहुँचे।', '5 Nov-Lukla',
    'Nov 5:30 pm', '5 Novels', 'The 5 Nov flight', 'On 6 November we left.', '२०८१-०७-२०', '२१ कार्तिक', '5 Nov so cold', '3 May Day',
  ])('no heading: %s', (line) => expect(heads(line)).toBe(false))

  test('after a space: where the line stands, or how short it is', () => {
    const long = '4 Nov We woke at five and walked all day.'
    expect(heads(long)).toBe(true)
    expect(parts(`Slept.\n${long}`)).toEqual(['||Slept.', '11-04||We woke at five and walked all day.'])
    expect(parts(`Slept\n\n${long}`)).toHaveLength(2)
    expect(parts(`Slept\n${long}`)).toHaveLength(1)
    expect(parts('Slept\n4 Nov We woke')).toHaveLength(2)
    expect(parts(`Slept\n4 Nov We woke ${'and walked '.repeat(8)}`)).toHaveLength(1)
  })

  test('a date far outside the trip counts only alone, and says nothing about the order', () => {
    expect(parts('5/11: A.\n\n1/2: Cup Rice\nMix.\n1/2\nB.')).toEqual(['11-05||A.\n\n1/2: Cup Rice\nMix.', '2025-02-01||B.'])
    expect(heads('5 Nov 2019: Lukla')).toBe(true)
    expect(heads('5 Oct: Packing')).toBe(true)
  })

  test('a date at the end of a line', () => {
    expect(parts('Over the pass – 5 Nov 2024\n\nCold.\n\nRest day (6 Nov 2024)\n\nTea.\n\nLukla, mar. 7 nov. 2024\nThé.')).toEqual(['11-05|Over the pass|Cold.', '11-06|Rest day|Tea.', '11-07|Lukla|Thé.'])
    expect(parts('Over the pass – 5 Nov\nCold.\n\nDown again – 6 Nov\nWarm.')).toEqual(['11-05|Over the pass|Cold.', '11-06|Down again|Warm.'])
    expect(parts('5 Nov\nA.\n\nBack – 6 Nov\nB.\n\nHome (7 Nov)\nC.')).toEqual(['11-05||A.\n\nBack – 6 Nov\nB.', '11-07|Home|C.'])
    for (const s of ['We leave on 5 Nov 2024', 'A.\nOver the pass – 5 Nov 2024', `${'Over the pass '.repeat(6)}– 5 Nov 2024`, 'We left on Tuesday, 5 Nov 2024.']) expect(parts(s), s).toHaveLength(1)
  })
})

describe('titles and first words', () => {
  test('a long line or a sentence is words', () => {
    const long = 'We walked and walked and walked and walked and walked and walked and walked and walked on'
    expect(parts(`5 Nov: ${long}\nMore.`)).toEqual([`11-05||${long}\nMore.`])
    expect(parts('5 Nov: Rest day!\nMore.')).toEqual(['11-05||Rest day!\nMore.'])
  })
  test('with nothing under it the heading is the words', () => {
    expect(parts('4 Nov: Kathmandu – Lukla\n5 Nov: Lukla – Phakding')).toEqual(['11-04||Kathmandu – Lukla', '11-05||Lukla – Phakding'])
    expect(parts('5 Nov\n6 Nov\nA.')).toEqual(['11-05||5 Nov', '11-06||A.'])
  })
  test('the line above a lone date is its title', () => {
    expect(parts('Landing at Lukla\nNovember 4, 2024\n\nWhat a runway.\n\nOver the bridge\nTuesday, November 5, 2024 21:03\n\nIt swings.')).toEqual(['11-04|Landing at Lukla|What a runway.', '11-05|Over the bridge|It swings.'])
    expect(splitDiary('Landing\n4 Nov\nA.', NOV).parts[0]).toMatchObject({ id: 'L0', heading: 'Landing\n4 Nov' })
  })
  test('but not a sentence, a long line or one in the middle of a text', () => {
    expect(parts('We landed.\n4 Nov\nA.')).toEqual(['||We landed.', '11-04||A.'])
    expect(parts('One.\nLukla\n4 Nov\nA.')).toEqual(['||One.\nLukla', '11-04||A.'])
  })
  test('over a blank line only marked, or when every lone date has one', () => {
    expect(parts('# Lukla\n\n4 Nov\n\nA.\n\n## Namche\n\n5 Nov\n\nB.\n\n6 Nov\nC.')).toEqual(['11-04|Lukla|A.', '11-05|Namche|B.', '11-06||C.'])
    expect(parts('Lukla\n\n4 Nov\n\nA.\n\nNamche\n\n5 Nov\n\nB.')).toEqual(['11-04|Lukla|A.', '11-05|Namche|B.'])
    expect(parts('Lukla\n\n4 Nov\n\nA.\n\nNamche\n\n5 Nov\n\nB.\n\n6 Nov\n\nC.')).toEqual(['||Lukla', '11-04||A.\n\nNamche', '11-05||B.', '11-06||C.'])
  })
  test('the only words of a day are never taken for the next day', () => {
    expect(parts('Nepal\n\n4 Nov\n\nFlew to Lukla\n\n5 Nov\n\nWalked')).toEqual(['||Nepal', '11-04||Flew to Lukla', '11-05||Walked'])
    expect(parts('4 Nov\n\nFlew to Lukla\n5 Nov\n\nWalked')).toEqual(['11-04||Flew to Lukla', '11-05||Walked'])
  })
  test('"Day 3" and a date, on two lines or one', () => {
    expect(parts('Day 3: Lukla\n5 November 2024\nBumpy.\n\n6 November 2024\nDay 4: Namche\nSteep.')).toEqual(['11-05 Day 3|Lukla|Bumpy.', '11-06 Day 4|Namche|Steep.'])
    expect(parts('Day 3 – Tue 5 Nov – Lukla\nA.\n\nDay 4 (6 Nov)\nB.\n\nDay 5 – 7 Nov 2024 – Namche\nC.')).toEqual(['11-05 Day 3|Lukla|A.', '11-06 Day 4||B.', '11-07 Day 5|Namche|C.'])
    expect(parts('Day 3 – Waiting for the 7 Nov flight\nA.\n\n6 Nov – Train booked for 9 Nov\nB.')).toEqual(['Day 3|Waiting for the 7 Nov flight|A.', '11-06|Train booked for 9 Nov|B.'])
  })
  test('a range counts as its first day and stays in the title', () => {
    expect(parts('Nov 5-6: Rest days\nA.\n\n7–8 Nov\nB.\n\nDay 7-8: Down again\nC.\n\n3 Nov – 10 Nov 2024\nD.')).toEqual(
      ['11-05|Nov 5-6: Rest days|A.', '11-07|7–8 Nov|B.', 'Day 7|Day 7-8: Down again|C.', '11-03|3 Nov – 10 Nov 2024|D.'])
    expect(parts('Everest trek, 3 – 10 Nov 2024\n\nA.')).toEqual(['11-03|Everest trek, 3 – 10 Nov 2024|A.'])
    expect(parts('Nov 5 – 10 km\nA.')).toEqual(['11-05|10 km|A.'])
  })
  test('a time goes at the end of the line, else it stays', () => {
    expect(parts('5 Nov 6:30 Flight to Lukla\nA.\n\n6 Nov, 9.30 pm\nB.\n\n7 Nov – 21:03\nC.')).toEqual(['11-05|6:30 Flight to Lukla|A.', '11-06||B.', '11-07||C.'])
  })
})

describe('the languages', () => {
  test.each(LANGS)('every form the app prints: %s', (l) => {
    const iso = ['2024-11-04', '2024-11-05', '2024-11-06']
    const text = [dayMonth(l, iso[0]), 'A.', '', shortDate(l, iso[1]), 'B.', '', dayLineText(l, iso[2], null), 'C.', '', dayLineText(l, '2024-11-07', 3440), 'D.', '',
      dateRange(l, ['2024-11-08', '2024-11-08']), 'E.', '', dateRange(l, ['2024-11-09', '2024-11-10']), 'F.'].join('\n')
    expect(splitDiary(text, NOV).parts.map((p) => [p.date, p.text])).toEqual([...iso, '2024-11-07', '2024-11-08', '2024-11-09'].map((d, i) => [d, `${'ABCDEF'[i]}.`]))
  })
  test('Tuesday, or March', () => {
    expect(parts('mar. 5 nov.\nA.')).toEqual(['11-05||A.'])
    expect(parts('Mar 5\nA.', days('2024-03-04', '2024-03-05'))).toEqual(['03-05||A.'])
  })
})

describe('the year', () => {
  test('brings the date into the trip, else as near as can be', () => {
    expect(splitDiary('30 Dec\nA.\n\nJan 1\nB.\n\n3 Jan\nC.\n\n28 Dec\nD.', days('2024-12-29', '2025-01-02')).parts.map((p) => p.date)).toEqual(['2024-12-30', '2025-01-01', '2025-01-03', '2024-12-28'])
  })
  test('a trip without dates takes the year another date names', () => {
    expect(splitDiary('4 Nov 2022\nA.\n\n5 Nov\nB.', days(null, null)).parts.map((p) => p.date)).toEqual(['2022-11-04', '2022-11-05'])
  })
})

describe('day or month first', () => {
  test('what puts more parts in the trip', () => {
    expect(splitDiary('5/11\nA.\n\n6/11\nB.', NOV)).toMatchObject({ order: null, parts: [{ date: '2024-11-05' }, { date: '2024-11-06' }] })
    expect(splitDiary('11/5\nA.\n\n11/6\nB.', NOV)).toMatchObject({ order: null, parts: [{ date: '2024-11-05' }, { date: '2024-11-06' }] })
  })
  test('then what has fewer impossible dates, whose own lines are no headings', () => {
    expect(splitDiary('5/6/2024\nA.\n\n13/6/2024\nB.', NOV)).toMatchObject({ order: null, parts: [{ date: '2024-06-05' }, { date: '2024-06-13' }] })
    expect(parts('5/11\nA.\n\n6/11\nB.\n\n10/15 - we lost')).toEqual(['11-05||A.', '11-06||B.\n\n10/15 - we lost'])
  })
  test('dots are day first', () => expect(splitDiary('5.11.\nA.', days('2024-05-11', '2024-11-05'))).toMatchObject({ order: null, parts: [{ date: '2024-11-05' }] }))
  test('else the person is asked, and the parts wait', () => {
    const two = days('2024-05-11', '2024-11-05'), text = '05/11\nA.\n\n5 Nov\nB.\n\n5/5\nC.'
    const s = splitDiary(text, two)
    expect(s.order).toEqual({ example: '05/11', dayFirst: '2024-11-05', monthFirst: '2024-05-11' })
    expect(s.parts.map((p) => p.date)).toEqual([null, '2024-11-05', '2024-05-05'])
    expect(s.parts[0].asks).toBe('05/11')
    expect(splitDiary(text, two, { dayFirst: true }).parts[0].date).toBe('2024-11-05')
    expect(splitDiary(text, two, { dayFirst: true }).parts[0].asks).toBeUndefined()
    expect(splitDiary(text, two, { dayFirst: false }).parts[0].date).toBe('2024-05-11')
    expect(splitDiary(text, two, { dayFirst: false }).order).toEqual(s.order)
    expect(splitDiary('05/11/2024, 21:03 - Asha: A\n06/11/2024, 21:03 - Asha: B', two).order).toBeNull()
    expect(splitDiary('5/11\nA.\n6/11\nB.', days(null)).parts.map((p) => p.date)).toEqual([null, null])
  })
  test('the question names one date, not a range', () => {
    expect(splitDiary('05/11 – 07/11\nA.', days('2024-05-11', '2024-11-05')).order?.example).toBe('05/11')
  })
  test('a line the person took back has no say', () => {
    const s = splitDiary('5 Nov\nA.\n\n5/11 - Score\nB.', days('2024-05-11', '2024-11-05'))
    expect(s.order).not.toBeNull()
    expect(splitDiary('5 Nov\nA.\n\n5/11 - Score\nB.', days('2024-05-11', '2024-11-05'), { joinedParts: new Set([s.parts[1].id]) }).order).toBeNull()
  })
})

describe('neighbours and limits', () => {
  test('chat messages of one day become one part, each on its own line', () => {
    expect(parts('05/11/2024, 21:03 - Asha: We are in Lukla\n05/11/2024, 21:04 - Ben: Great!\nReally.\n13/11/2024, 08:00 - Ben: Walking')).toEqual(
      ['11-05||Asha: We are in Lukla\nBen: Great!\nReally.', '11-13||Ben: Walking'])
    expect(parts('[05/11/2024, 21:03:15] Asha: Lukla\n[06/11/2024, 08:00:01] Asha: Walking now. A long climb.')).toEqual(['11-05||Asha: Lukla', '11-06||Asha: Walking now. A long climb.'])
    expect(parts('11/5/24, 9:03\u202fPM - Asha: Lukla\n11/6/24, 9:03\u202fPM - Asha: Namche')).toEqual(['11-05||Asha: Lukla', '11-06||Asha: Namche'])
    expect(parts('05.11.24, 21:03 – Asha: Lukla\n[2024-11-06] tea')).toEqual(['11-05||Asha: Lukla', '11-06||tea'])
  })
  test('only the same date without titles', () => {
    expect(parts('5 Nov\nA.\n\n5 Nov 2024\nB.\n\n5 Nov: Lukla\nC.\n\n5 Nov: Tea\nD.')).toEqual(['11-05||A.\n\nB.', '11-05|Lukla|C.', '11-05|Tea|D.'])
  })
  test('more parts than can be shown', () => {
    const day = (n: number) => `Day ${n % 400 + 1}\nWe walked ${n}.\n`
    expect(splitDiary(Array.from({ length: MAX_PARTS }, (_, i) => day(i)).join('\n'), NOV)).toMatchObject({ tooMany: false })
    expect(splitDiary(Array.from({ length: MAX_PARTS + 1 }, (_, i) => day(i)).join('\n'), NOV)).toMatchObject({ tooMany: true, parts: [] })
  })
  test('words before the first heading, and a text without any', () => {
    expect(parts('Hello all.\n\n5 Nov\nA.')).toEqual(['||Hello all.', '11-05||A.'])
    expect(parts('Hello all.\n\nBye.')).toEqual(['||Hello all.\n\nBye.'])
  })
})

/** `s` broken as an email program breaks it. */
const wrap = (s: string, n: number): string => {
  const out = ['']
  for (const w of s.split(' ')) {
    if (`${out.at(-1)} ${w}`.trim().length <= n) out[out.length - 1] = `${out.at(-1)} ${w}`.trim()
    else out.push(w)
  }
  return out.join('\n')
}
const LONG = 'The bus was late again and the driver told us that we would leave in the morning, which was fine with us because the hotel had a garden and good tea and a cat that slept on my hat.'

describe('lines cut short', () => {
  test('are joined, under a heading too, and on request not', () => {
    const text = `4 Nov 2024\n${wrap(LONG, 72)}\n\n${wrap(LONG.slice(0, 110), 72)}\n\nShort\nlines stay`
    const s = splitDiary(text, NOV)
    expect(s.joined).toBe(true)
    expect(brief(s)).toEqual([`11-04||${LONG}\n\n${LONG.slice(0, 110)}\n\nShort\nlines stay`])
    const off = splitDiary(text, NOV, { join: false })
    expect(off.joined).toBe(true)
    expect(off.parts[0].text).toBe(text.slice(text.indexOf('\n') + 1))
    expect(off.parts[0].id).toBe(s.parts[0].id)
  })
  test('two lines alone show nothing', () => expect(splitDiary(wrap(LONG.slice(0, 110), 72), NOV).joined).toBe(false))
  test('a date that begins a cut line is no heading', () => {
    const text = 'Date: 4 Nov 2024\n\nDear all, the bus was late again and the driver told us we would leave on\n5 November. That was fine with us because the hotel had a garden and good\ntea. Asha slept, I wrote cards. We do hope to be in the hills before the\n9 November - 12 people are waiting there.'
    const s = splitDiary(text, NOV)
    expect(s.parts).toHaveLength(1)
    expect(s.parts[0].text).toBe(text.split('\n').slice(2).join(' '))
    expect(s.parts[0].hint).toBeUndefined()
  })
  test('never a list, numbers, a chat line or a list of days', () => {
    const list = ['Two pairs of thick woollen socks from the market in Thamel', 'One down jacket hired in Kathmandu for two dollars per day', 'Water tablets, sun cream, and a paperback about mountains']
    for (const sign of [() => '- ', () => '* ', () => '> ', (i: number) => `${i + 1}. `, () => '05/11/2024, 21:03 - ', (i: number) => `${i + 4} Nov: `]) {
      expect(splitDiary(list.map((l, i) => sign(i) + l).join('\n'), NOV).joined).toBe(false)
    }
    const s = splitDiary(`${wrap(LONG, 72)}\n\n- ${wrap(LONG.slice(0, 110), 70)}\n- A hat`, NOV)
    expect(s.parts[0].text).toBe(`${LONG}\n\n- ${LONG.slice(0, 110)}\n- A hat`)
  })
  test('nor lines longer or shorter than email has', () => {
    for (const n of [40, 120]) expect(splitDiary(wrap(LONG + LONG, n), NOV).joined, String(n)).toBe(false)
  })
})

describe('what the person changes', () => {
  const text = '4 Nov\nA.\n\n5 Nov Kathmandu\nB.\nC.\n\n6 Nov\nD.'
  const split = splitDiary(text, NOV)
  test('a heading joined to the part above is words again', () => {
    expect(parts(text, NOV, { joinedParts: new Set([split.parts[1].id]) })).toEqual(['11-04||A.\n\n5 Nov Kathmandu\nB.\nC.', '11-06||D.'])
    expect(parts(text, NOV, { joinedParts: new Set(split.parts.slice(1).map((p) => p.id)) })).toEqual(['11-04||A.\n\n5 Nov Kathmandu\nB.\nC.\n\n6 Nov\nD.'])
    expect(parts(text, NOV, { joinedParts: new Set([split.parts[0].id, 'L999']) })).toEqual(brief(split))
  })
  test('a joined day of chat keeps its messages together', () => {
    const chat = 'Hello.\n05/11/2024, 21:03 - A: x\n05/11/2024, 21:04 - B: y'
    expect(parts(chat, NOV, { joinedParts: new Set([splitDiary(chat, NOV).parts[1].id]) })).toEqual(['||Hello.\nA: x\nB: y'])
  })
  test('a new part starts at a paragraph and waits', () => {
    const ps = paragraphsOf(split.parts[1])
    expect(ps.map((p) => p.text)).toEqual(['B.', 'C.'])
    const s = splitDiary(text, NOV, { cutAt: new Set([ps[1].id]) })
    expect(brief(s)).toEqual(['11-04||A.', '11-05|Kathmandu|B.', '||C.', '11-06||D.'])
    expect(s.parts[2]).toMatchObject({ id: ps[1].id, heading: '', date: null, dayN: null })
    expect(brief(splitDiary(text, NOV, { cutAt: new Set([ps[1].id]), joinedParts: new Set([ps[1].id]) }))).toEqual(brief(split))
  })
  test('a cut holds when lines are joined or not, and inside joined words', () => {
    const t = `4 Nov\nA.\n\n${wrap(LONG, 72)}\n\n5 Nov\nB.`
    const id = paragraphsOf(splitDiary(t, NOV).parts[0])[1].id
    expect(parts(t, NOV, { cutAt: new Set([id]) })[1]).toBe(`||${LONG}`)
    expect(parts(t, NOV, { cutAt: new Set([id]), join: false })[1]).toBe(`||${wrap(LONG, 72)}`)
    const joined = splitDiary(t, NOV, { joinedParts: new Set([splitDiary(t, NOV).parts[1].id]) })
    expect(parts(t, NOV, { joinedParts: new Set([splitDiary(t, NOV).parts[1].id]), cutAt: new Set([paragraphsOf(joined.parts[0]).at(-1)!.id]) }).at(-1)).toBe('||B.')
  })
  test('ids are the same for the same text, and no two alike', () => {
    expect(splitDiary(text, NOV).parts.map((p) => p.id)).toEqual(split.parts.map((p) => p.id))
    const all = split.parts.flatMap((p) => paragraphsOf(p).map((x) => x.id))
    expect(new Set(all).size).toBe(all.length)
  })
})

test('a hint where a line starts with a date but is no heading', () => {
  const hint = (t: string) => splitDiary(t, NOV).parts.map((p) => p.hint)
  expect(hint('4 Nov\nA.\n5 nov kathmandu to lukla\nB.')).toEqual(['5 nov kathmandu to lukla'])
  expect(hint('4 Nov\nA.\n5 November was cold.\n\n6 Nov\nC.')).toEqual(['5 November was cold.', undefined])
  expect(hint('4 Nov\nA.\n1/2 cup rice\nDay 3 was hard.')).toEqual([undefined])
  const t = '4 Nov\nA.\n5 nov kathmandu', id = paragraphsOf(splitDiary(t, NOV).parts[0])[1].id
  expect(splitDiary(t, NOV, { cutAt: new Set([id]) }).parts.map((p) => p.hint)).toEqual([undefined, undefined])
})

test("the diary's own first day", () => {
  const one = (t: string) => splitDiary(t, NOV).dayOne
  expect(one('Day 3 (5 Nov)\nA.\n\nDay 4\nB.')).toBe('2024-11-03')
  expect(one('Day 3\nA.')).toBeNull()
  expect(one('Day 3 (5 Nov)\nA.\n\nDay 4 (9 Nov)\nB.')).toBeNull()
  expect(one('Day 3 (5 Nov)\nA.\n\nDay 4 (6 Nov)\nB.\n\nDay 5 (17 Nov)\nC.')).toBeNull()
})

// Whole diaries of many shapes, as people keep them.
const DIARIES: Record<string, [string, string[], TripDay[]?]> = {
  notes: ['5 Nov\nFlew to Lukla.\n\n6 Nov\nWalked.\n\n8 November\nNamche.', ['11-05||Flew to Lukla.', '11-06||Walked.', '11-08||Namche.']],
  'one line a day': ['4 Nov Woke at five and took a taxi to the airport, where we waited for hours because of the fog. Lukla by noon.\n5 Nov Walked to Namche. Steep.\n6 Nov Rest day!',
    ['11-04||Woke at five and took a taxi to the airport, where we waited for hours because of the fog. Lukla by noon.', '11-05||Walked to Namche. Steep.', '11-06||Rest day!']],
  'months cut short': ['4 Nov. We woke at five.\n\n5 Nov. We walked to Namche.', ['11-04||We woke at five.', '11-05||We walked to Namche.']],
  itinerary: ['4 Nov: Kathmandu – Lukla\n5 Nov: Lukla – Phakding\n6 Nov: Phakding – Namche', ['11-04||Kathmandu – Lukla', '11-05||Lukla – Phakding', '11-06||Phakding – Namche']],
  'diary app, English': ['\tDate:\t5 November 2024 at 21:03:00 GMT+5:45\n\tWeather:\t12°C Clear\n\nLong walk.\n\n\tDate:\tNovember 6, 2024 at 9:03:12 PM GMT+5:45\n\nRest.', ['11-05||Weather: 12°C Clear\n\nLong walk.', '11-06||Rest.']],
  'diary app, French': ['\tDate:\t5 novembre 2024 à 21:03:00 UTC+5:45\n\nMarche.\n\n\tDate:\t6 novembre 2024 à 20:00:00 UTC+5:45\n\nRepos.', ['11-05||Marche.', '11-06||Repos.']],
  'diary app, German': ['\tDatum:\t5. November 2024 um 21:03:00 MEZ\n\nWandern.', ['11-05||Wandern.']],
  'diary app, zone in figures': ['Date: 6 Nov 2024 21:03:00 +0545\nText.', ['11-06||Text.']],
  blog: ['Landing at Lukla\nNovember 4, 2024\n\nWhat a runway.\n\nOver the bridge\nNovember 5, 2024\n\nIt swings.', ['11-04|Landing at Lukla|What a runway.', '11-05|Over the bridge|It swings.']],
  'blog with the date behind': ['Over the pass – 5 Nov 2024\n\nCold.\n\nRest day (6 Nov 2024)\n\nTea.', ['11-05|Over the pass|Cold.', '11-06|Rest day|Tea.']],
  'a trip title': ['Everest trek, 3 – 10 Nov 2024\n\nWe had dreamed about this for years.\n\n3 Nov\nArrived.', ['11-03|Everest trek, 3 – 10 Nov 2024|We had dreamed about this for years.', '11-03||Arrived.']],
  emails: ['From: Asha\nDate: Tue, 5 Nov 2024 21:03:00 +0545\nSubject: Hello\n\nHi all.\n\nOn Wed, Nov 6, 2024 at 9:03 PM Asha wrote:\n> Lovely!\n\nSent: Thursday, November 7, 2024 9:03 PM\nSubject: more',
    ['11-05|From: Asha|Subject: Hello\n\nHi all.', '11-06|at 9:03 PM Asha wrote:|> Lovely!', '11-07||Subject: more']],
  markdown: ['# Nepal\n\n## 5 Nov 2024\nText\n\n**6 Nov 2024** Lukla\nText\n\n## Day 5: Namche ##\nText\n\n**Day 6: Down**\nText', ['11-05|Nepal|Text', '11-06|Lukla|Text', 'Day 5|Namche|Text', 'Day 6|Down|Text']],
  'small letters': ['4 nov\narrived\n\n5 nov kathmandu to lukla\nbumpy\n\n6 nov rest day\nslept', ['11-04||arrived\n\n5 nov kathmandu to lukla\nbumpy\n\n6 nov rest day\nslept']],
  French: ['Lundi 4 novembre\nTaxi.\n\nMardi 5 novembre 2024 : Lukla\nVol.\n\nLe 6 novembre\nMarche.\n\nmer. 6 nov. 2024\nEncore.\n\nJour 5 – Namche\nThé.', ['11-04||Taxi.', '11-05|Lukla|Vol.', '11-06||Marche.\n\nEncore.', 'Day 5|Namche|Thé.']],
  'French, the first': ['31 octobre\nDépart.\n\n1er novembre\nArrivée.\n\n2 novembre\nRepos.', ['10-31||Départ.', '11-01||Arrivée.', '11-02||Repos.'], days('2024-10-31', '2024-11-01', '2024-11-02')],
  Spanish: ['Lunes 4 de noviembre de 2024\nTaxi.\n\n5 de noviembre\nVuelo.\n\nDía 4: Namche\nTé.\n\n7 nov\nDescanso.', ['11-04||Taxi.', '11-05||Vuelo.', 'Day 4|Namche|Té.', '11-07||Descanso.']],
  German: ['4.11.2024\nTaxi.\n\nDi, 5.11. Lukla\nFlug.\n\n6. November 2024\nWandern.\n\n6. Tag\nPause.\n\nTag 7: Abstieg\nRunter.', ['11-04||Taxi.', '11-05|Lukla|Flug.', '11-06||Wandern.', 'Day 6||Pause.', 'Day 7|Abstieg|Runter.']],
  Hindi: ['४ नवंबर २०२४\nटैक्सी।\n\n5 नवंबर, लुक्ला की उड़ान\nठंड।\n\n6 नवम्बर\nचढ़ाई।\n\nदिन 5: नामचे\nचाय।\n\nगुरुवार, 7 नवंबर\nआराम।', ['11-04||टैक्सी।', '11-05|लुक्ला की उड़ान|ठंड।', '11-06||चढ़ाई।', 'Day 5|नामचे|चाय।', '11-07||आराम।']],
  Nepali: ['४ नोभेम्बर २०२४, सोमबार\nट्याक्सी।\n\n५ नोभेम्बर - लुक्ला\nजाडो।\n\n६ नोभेम्वर\nउकालो।\n\nदिन ५\nचिया।', ['11-04||ट्याक्सी।', '11-05|लुक्ला|जाडो।', '11-06||उकालो।', 'Day 5||चिया।']],
  'Bikram Sambat': ['२०८१-०७-२०\nलुक्ला।\n\n२१ कार्तिक\nनाम्चे।', ['||२०८१-०७-२०\nलुक्ला।\n\n२१ कार्तिक\nनाम्चे।']],
  'dates in the prose': ['3 Nov\nArrived.\n\n5 November was cold.\n\nDay 3 was hard.\n\n5.11 km to go.\n\n1/2 Cup Rice\n\n3 Mars Bars', ['11-03||Arrived.\n\n5 November was cold.\n\nDay 3 was hard.\n\n5.11 km to go.\n\n1/2 Cup Rice\n\n3 Mars Bars']],
  'figures behind the date': ['4 Nov 12 km to Lukla\nText\n\nNov 5, 14 km on foot\nText\n\n6 Nov 2000 m up\nText', ['11-04|12 km to Lukla|Text', '11-05|14 km on foot|Text', '11-06|2000 m up|Text']],
  times: ['5 Nov 6:30 Flight to Lukla\nBumpy.\n\n6 Nov, 9.30 pm\nBed.\n\n7 Nov 21h03\nLit.', ['11-05|6:30 Flight to Lukla|Bumpy.', '11-06||Bed.', '11-07||Lit.']],
  'the turn of the year': ['30 Dec\nA.\n\n31/12\nB.\n\nJan 1\nC.\n\n2.1.\nD.', ['12-30||A.', '12-31||B.', '2025-01-01||C.', '2025-01-02||D.'], days('2024-12-29', '2024-12-30', '2024-12-31', '2025-01-01', '2025-01-02')],
  'days in words': ['Day One\nA.\n\nDay two: hills\nB.', ['Day 1||A.', 'Day 2|hills|B.']],
  'days in figures': ['Day 1\nA.\n\nDay 2\nB.\n\nDay 3\nIll.\n\nDay 4\nD.', ['Day 1||A.', 'Day 2||B.', 'Day 3||Ill.', 'Day 4||D.']],
  'a phone chat': ['05/11/2024, 21:03 - Asha: Lukla\n05/11/2024, 21:06 - Asha: Cold\n06/11/2024, 08:00 - Ben: Walking', ['11-05||Asha: Lukla\nAsha: Cold', '11-06||Ben: Walking']],
  'a chat in brackets': ['[05.11.24, 21:03:15] Asha: Lukla\n[06.11.24, 08:00:01] Ben: <photo>', ['11-05||Asha: Lukla', '11-06||Ben: <photo>']],
  'lists of a day': ['- 5 Nov\n- socks\n- tea\n- 6 Nov\n- hat', ['11-05||- socks\n- tea', '11-06||- hat']],
  'dates in ISO': ['2024-11-05\nA.\n\n2024-11-06 Namche\nB.\n\n2024-11-07: Tea\nC.', ['11-05||A.', '11-06|Namche|B.', '11-07|Tea|C.']],
  'underlined headings': ['5 Nov: Lukla\n===========\nA.\n\n6 Nov: Namche\n-----------\nB.', ['11-05|Lukla|A.', '11-06|Namche|B.']],
}
describe('whole diaries', () => {
  test('at least thirty', () => expect(Object.keys(DIARIES).length).toBeGreaterThanOrEqual(30))
  test.each(Object.entries(DIARIES))('%s', (_, [text, want, trip]) => {
    const s = splitDiary(text, trip ?? NOV)
    expect(brief(s)).toEqual(want)
    // Every word is in the words, the title or the heading of some part, and as often as it was written.
    const flat = (t: string) => t.replace(/[\s\u200b]+/g, ' ')
    const words = flat(text).split(' ').filter((w) => w && !/^[=\-*_]+$/.test(w))
    const kept = s.parts.map((p) => flat(`${p.heading} ${p.title} ${p.text}`)).join(' ')
    // Of neighbours made one, only the date and time of the later ones go.
    const gone = /^(\[?[\d:/.,]+\]?|-|mer\.|nov\.)$/
    for (const w of words) if (!gone.test(w)) expect(kept, w).toContain(w)
    for (const p of s.parts) expect(p.text.trim()).not.toBe('')
  })
})

test('no word is lost or stands twice, whatever the person joins and cuts', () => {
  // Every line has a word of its own; it must stand in exactly one title or text.
  let seed = 7
  const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
  const shapes = ['@', '5 Nov', '5 Nov: @', '6 Nov @ was cold. More.', '# @', '# 7 Nov @', '@ – 7 Nov 2024', 'Day 3', 'Day 3: @', 'Day 4 (6 Nov) – @', '5–6 Nov @',
    '05/11/2024, 21:03 - Asha: @', '[06/11/2024, 21:03] @', '5/6: @', '1/2 Cup @', '- @', '3. @', '', '', '', '@ ended.', '**8 Nov** @', '5 nov @', 'Le 8 novembre 2024 à 21:03',
    `@ ${LONG.slice(0, 62)}`, `@ ${LONG.slice(0, 62)}`, `@ ${LONG.slice(0, 62)}`, '5 Nov, @', 'On 6 Nov @']
  for (let round = 0; round < 1500; round++) {
    const n = 2 + rnd(14)
    const text = Array.from({ length: n }, (_, i) => shapes[rnd(shapes.length)].replace('@', `W${i}w`)).join('\n')
    const words = text.match(/W\d+w/g) ?? []
    const first = splitDiary(text, NOV)
    const joinedParts = new Set(first.parts.slice(1).filter(() => rnd(3) === 0).map((p) => p.id))
    const cutAt = new Set(first.parts.flatMap((p) => paragraphsOf(p)).filter(() => rnd(3) === 0).map((p) => p.id))
    for (const s of [first, splitDiary(text, NOV, { joinedParts }), splitDiary(text, NOV, { joinedParts, cutAt, join: rnd(2) === 0, dayFirst: rnd(2) === 0 })]) {
      const got = s.parts.map((p) => `${p.title}\n${p.text}`).join('\n').match(/W\d+w/g) ?? []
      expect([...got].sort(), text).toEqual([...words].sort())
      for (const p of s.parts) {
        expect(p.text, text).not.toBe('')
        expect(p.text, text).toBe(p.text.trim())
        expect(p.lineIds, text).toHaveLength(p.text.split('\n').filter(Boolean).length)
      }
      expect(new Set(s.parts.map((p) => p.id)).size, text).toBe(s.parts.length)
    }
  }
})

test('no word of any heading or text is lost, but for dates, labels, stamps and names', () => {
  let seed = 11
  const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
  // What may go stands between angle brackets: with the time when that ends the line, the sender's stamp, the author.
  const HEADS = ['<5 Nov>', '<Day 4>', '<6 Nov 2024>', '<3/11>', '<7.11.>', '<Day 2 / 4 Nov>', '<Day 3: 5/11>', '<Posted by Asha on 5 Nov 2024>', '<Date: 6 Nov 2024 21:03>', '<8 Nov 24>', '- <7 Nov>', '<2. 4 Nov>', '**<4 Nov>**', '(<4 Nov>)']
  const SIGNS = [' – ', ' - ', ': ', ' | ', ' / ', ', ', ' ', '-', '. ', ' · ']
  const TAILS = ['@', '@ to @', '5/6 hours to @', '9 am – 5 pm: @ and @', '7:30 - @', '24-hour @ ride', '24, 25 or 26 @ came', 'by Jeep to @', 'von @ nach @', 'by @', 'par @', '@ was cold.', 'was cold, so @', 'flight @ booked', '(@)', '*@*', '10/11 hrs @', '@:', '@ 8 Nov @', '12 km', '@ – 9 Nov']
  const LINES = ['@', '@ ended.', 'The plan @:', '- @', '', '', '', 'Then @ said @!', '5/6 hours @', '9 Nov 24-hour @', 'दिन 3 घंटे @', '@ (6 Nov 2024)', '@ by Asha', '<05/11/2024, 21:03 -> Asha: @', '<[06/11/2024, 21:03]> @', '05/11/2024, 7:30 - @ left']
  const bare = (t: string) => t.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  for (let round = 0; round < 6000; round++) {
    let n = 0
    const pick = (xs: string[]) => xs[rnd(xs.length)]
    const marked = Array.from({ length: 1 + rnd(9) }, () => (rnd(2) ? pick(LINES) : pick(HEADS) + (rnd(4) ? pick(SIGNS) + pick(TAILS) : '')).replace(/@/g, () => `W${n++}w`)).join('\n')
    const text = marked.replace(/(<)|>/g, '')
    const s = splitDiary(text, NOV, { join: rnd(2) === 0, dayFirst: rnd(2) === 0 })
    const got = new Map<string, number>()
    for (const w of bare(s.parts.map((p) => `${p.title}\n${p.text}`).join('\n'))) got.set(w, (got.get(w) ?? 0) + 1)
    // A date anywhere may be read, so days, months and their numbers are asked of the marks only where no date can be meant.
    const must = bare(marked.replace(/<[^>]*>/g, ' ').replace(/\d+ Nov(?: 2024)?|05\/11\/2024|^दिन 3/gmu, ' '))
    for (const w of must) {
      const left = got.get(w) ?? 0
      expect(left, `${w} of\n${text}\n=> ${brief(s).join('\n')}`).toBeGreaterThan(0)
      got.set(w, left - 1)
    }
  }
})

describe('speed', () => {
  const chat = Array.from({ length: 3000 }, (_, i) => `${String(3 + Math.floor(i / 300)).padStart(2, '0')}/11/2024, ${10 + (i % 12)}:${10 + (i % 50)} - ${i % 2 ? 'Asha' : 'Ben'}: message number ${i} about the walk`).join('\n')
  const fill = (s: string) => s.repeat(Math.ceil(MAX_DIARY_CHARS / s.length)).slice(0, MAX_DIARY_CHARS)
  const shapes: Record<string, string> = {
    'one line': fill('word '), 'no space': fill('a'), spaces: fill(' '), 'spaces and an end': `${fill(' ').slice(1)}x`, digits: fill('7'), 'dates on lines': fill('5 Nov\n'), 'dates on a line': fill('5 Nov '),
    'dates behind': fill('Over – 5 Nov 2024\n\n'), 'dates that differ': Array.from({ length: 20000 }, (_, i) => `${1 + (i % 28)}/${1 + (i % 12)}: x`).join('\n'), 'signs in front': fill('#*_>[ '),
    'one sign in front': fill('#'), 'full stops': fill('.'), quotes: fill('."'), 'one letter a line': fill('a\n'), 'one letter a paragraph': fill('5\n\n'), 'cut lines': fill(`${wrap(LONG, 72)}\n\n`), 'plans': fill('3 Nov: a\n\nThen:\n5 Nov: b\n6 Nov: c\n'), 'posts': fill('A.\nPosted by Asha on 3 Nov 2024\n2 comments\n\n'), 'titles above': fill('Lukla\n\n5 Nov\n\nTea\n\n'), 'commas after days': fill('Day 3, '),
    'brackets that close': `(5 Nov: x${fill(')')}`.slice(0, MAX_DIARY_CHARS), 'square ones': `[5 Nov: x${fill(']')}`.slice(0, MAX_DIARY_CHARS), 'stars that close': `*5 Nov: x${fill('*')}`.slice(0, MAX_DIARY_CHARS), 'stars apart': `*5 Nov: x${fill('_ * ')}`.slice(0, MAX_DIARY_CHARS), 'Hindi': fill('५ नवंबर को ठंड थी\n'),
  }
  test('3,000 chat lines over ten days are ten parts', () => {
    const t = performance.now(), s = splitDiary(chat, NOV)
    expect(performance.now() - t).toBeLessThan(1000)
    expect(s.parts).toHaveLength(10)
    expect(s.parts[0].text.split('\n')).toHaveLength(300)
  })
  test.each(Object.entries(shapes))('200,000 characters: %s', (name, text) => {
    const t = performance.now()
    splitDiary(text, NOV)
    expect(performance.now() - t).toBeLessThan(/close|square|apart/.test(name) ? 200 : 1000)
  })
})

describe('headings people really write', () => {
  const NINE = days(null, ...Array.from({ length: 10 }, (_, i) => `2024-11-${String(i + 3).padStart(2, '0')}`))
  test.each([
    ['Day 3 - 8 Nov, we walked to Lukla', '11-08 Day 3|we walked to Lukla|More.'], ['Day 3 – 8 Nov lukla', '11-08 Day 3|lukla|More.'],
    ['Day 3 - 8 November (rest day)', '11-08 Day 3|(rest day)|More.'], ['Day 3: 8 Nov, by bus', '11-08 Day 3|by bus|More.'], ['Day 3, 8 Nov, by bus', '11-08 Day 3|by bus|More.'],
    ['Jour 3 - 8 Nov, marche', '11-08 Day 3|marche|More.'], ['Tag 3 – 8. November, wandern', '11-08 Day 3|wandern|More.'], ['Day 3 - 8 Nov-Lukla', '11-08 Day 3|Lukla|More.'],
    ['Day 3 - 8 Nov was cold.', '11-08 Day 3||8 Nov was cold.\nMore.'], ['Day 3-4: Rest', 'Day 3|Day 3-4: Rest|More.'], ['Day 1-2 – 5 Nov – Rest days', '11-05 Day 1|Day 1-2 – 5 Nov – Rest days|More.'],
  ])('a date right after "Day 3" is never dropped: %s', (line, got) => expect(parts(`${line}\nMore.`, NINE)).toEqual([got]))

  test.each([
    ['📍 4 Nov – Lukla', '11-04|Lukla'], ['✈️ Day 2: Lukla', 'Day 2|Lukla'], ['🇳🇵 4 Nov: Lukla', '11-04|Lukla'], ['(4 Nov) Lukla', '11-04|Lukla'], ['— 4 Nov —', '11-04|'], ['— 4 Nov — Lukla —', '11-04|Lukla'],
    ['Monday the 4th of November', '11-04|'], ['4-Nov-2024', '11-04|'], ['4-Nov-24: Lukla', '11-04|Lukla'], ['4-Nov', '11-04|'], ['2024/11/04', '11-04|'], ['2024.11.04 Lukla', '11-04|Lukla'], ['2024-11-04T21:03:00Z', '11-04|'], ['2024-11-04T08:00:12.123Z', '11-04|'],
    ['2. 4 Nov', '11-04|'], ['2) 4 Nov: Lukla', '11-04|Lukla'], ['Day2: Lukla', 'Day 2|Lukla'], ['दिन २ नाम्चे', 'Day 2|नाम्चे'], ['दिन 2 लुक्ला', 'Day 2|लुक्ला'],
    ['4 to 5 Nov', '11-04|4 to 5 Nov'], ['4 and 5 Nov: Rest', '11-04|4 and 5 Nov: Rest'], ['4 et 5 novembre', '11-04|4 et 5 novembre'], ['4 y 5 de noviembre', '11-04|4 y 5 de noviembre'],
    ['4. bis 5. November', '11-04|4. bis 5. November'], ['Nov 4 to 5', '11-04|Nov 4 to 5'], ['4 Nov to 6 Nov', '11-04|4 Nov to 6 Nov'], ['Day 2 and 3: Rest', 'Day 2|Day 2 and 3: Rest'], ['Day 1 – 4 to 5 Nov', '11-04 Day 1|4 to 5 Nov'],
    // The year in two figures.
    ['4 Nov 24', '11-04|'], ['Nov 4, 24', '11-04|'], ['lun. 4 nov. 24', '11-04|'], ['lun. 4 nov. 24 : Lukla', '11-04|Lukla'], ["4 Nov '24", '11-04|'], ['4 Nov ’24 Lukla', '11-04|Lukla'], ['4 Nov 24 – Lukla', '11-04|Lukla'],
    ['4 Nov 24 people on the bus', '11-04|24 people on the bus'], ['4 Nov 23', '11-04|23'], ['4 Nov 24:00 hours', '11-04|24:00 hours'],
    ['4 Nov 24-hour bus ride', '11-04|24-hour bus ride'], ['4 Nov 24, 25 or 26 people came', '11-04|24, 25 or 26 people came'], ['4 Nov 24 – 26 people', '11-04|24 – 26 people'], ['4 Nov 24: 6 hours to Lukla', '11-04|6 hours to Lukla'],
    // Signs, weekdays and times that are no part of a title.
    ['*4 Nov* – *Lukla*', '11-04|Lukla'], ['**4 Nov** – **Lukla**', '11-04|Lukla'], ['### **4 Nov** — *Kathmandu*', '11-04|Kathmandu'], ['4 Nov – **Lukla**', '11-04|Lukla'], ['**4 Nov – Lukla**', '11-04|Lukla'], ['**4 Nov – The *best* day**', '11-04|The *best* day'],
    ['**4 Nov** **Lukla** by air', '11-04|**Lukla** by air'], ['[4 Nov – Lukla [sic]]', '11-04|Lukla [sic]'], ['4 Nov (Mon) Lukla', '11-04|Lukla'], ['4. Nov. (Mo) Lukla', '11-04|Lukla'], ['Day 2 (Monday) Lukla', 'Day 2|Lukla'], ['4 Nov 7am', '11-04|'], ['4 Nov, 9 pm', '11-04|'], ['4 Nov 9 pm Flight', '11-04|9 pm Flight'],
  ])('%s', (line, got) => {
    const p = splitDiary(`3 Nov\nWe landed.\n\n${line}\nWe flew.`, NOV).parts
    expect(p).toHaveLength(2)
    expect(brief({ parts: p } as Split)[1]).toBe(`${got}|We flew.`)
  })
  test('a chat with years first', () => {
    expect(parts('2024/11/03, 21:03 - Asha: Landed\n2024/11/04, 08:00 - Asha: Flying')).toEqual(['11-03||Asha: Landed', '11-04||Asha: Flying'])
  })
  test('what is still not taken is pointed out', () => {
    for (const line of ['Day 2 lukla', '4.11: Lukla', '5 नवंबर लुक्ला', 'Then on 4 Nov']) {
      expect(splitDiary(`3 Nov\nWe landed.\n\n${line}\nWe flew.`, NOV).parts.map((p) => p.hint), line).toEqual([line])
    }
    for (const line of ['Day 3 was hard.', 'It was on that long and cold 4 Nov', '4.11 km', 'The 2.5 litre bottle', 'We walked for 3 days']) expect(splitDiary(`3 Nov\nWe landed.\n\n${line}`, NOV).parts[0].hint, line).toBeUndefined()
  })

  test('a blog that names the author after the date', () => {
    expect(parts('Landing in the city\nNovember 3, 2024 by Asha\nHot.\n\nTo Lukla\nPosted on November 4, 2024 by Asha\nBumpy.\n\nUphill\nPosted by Asha Rai on 5 November 2024\nSteep.')).toEqual(
      ['11-03|Landing in the city|Hot.', '11-04|To Lukla|Bumpy.', '11-05|Uphill|Steep.'])
    expect(parts('Posted on 4 Nov 2024 by Asha\nBumpy.')).toEqual(['11-04||Bumpy.'])
    // Without a label or a title above it may be a way to travel.
    expect(parts('4 Nov 2024 by Jeep\nBumpy.')).toEqual(['11-04|by Jeep|Bumpy.'])
  })
  test('a title that calls out or asks', () => {
    expect(parts('We made it!\n3 November 2024\nLanded.\n\nWhat a flight!\n4 November 2024\nFlew.\n\nWhere is the lodge?\n5 November 2024\nWalked.')).toEqual(
      ['11-03|We made it!|Landed.', '11-04|What a flight!|Flew.', '11-05|Where is the lodge?|Walked.'])
    expect(parts('3 Nov\n\nLanded.\n\nWhat a flight!\n\n4 Nov\n\nFlew.')).toEqual(['11-03||Landed.\n\nWhat a flight!', '11-04||Flew.'])
  })
  test('a trip of more than a year: the year in which the date is a day of the book', () => {
    expect(splitDiary('10 Jan\nA.\n\n1 June\nB.\n\n12 Jan\nC.\n\n20 Jan\nD.', days('2024-01-10', '2024-06-01', '2025-01-12', '2025-01-20')).parts.map((p) => p.date)).toEqual(['2024-01-10', '2024-06-01', '2025-01-12', '2025-01-20'])
  })
  test('days that do not count alike settle no first day', () => {
    expect(splitDiary('Day 1 - 3 Nov\nA.\n\nDay 2 - 4 Nov\nB.\n\nDay 3 - 8 Nov\nC.', NOV).dayOne).toBeNull()
    expect(splitDiary('Day 1 - 3 Nov\nA.\n\nDay 2 - 4 Nov\nB.', NOV).dayOne).toBe('2024-11-03')
  })
})

describe('a heading whose own sentence was cut short', () => {
  const first = `3 Nov: ${LONG}`, second = `4 Nov: ${LONG.slice(0, 120)}`
  test.each([60, 65, 72, 76])('goes on in the next line, at %d', (n) => {
    const s = splitDiary(`${wrap(first, n)}\n\n${wrap(second, n)}`, NOV)
    expect(brief(s)).toEqual([`11-03||${LONG}`, `11-04||${LONG.slice(0, 120)}`])
    expect(s.joined).toBe(true)
    const off = splitDiary(`${wrap(first, n)}\n\n${wrap(second, n)}`, NOV, { join: false })
    expect(off.parts.map((p) => `${p.date!.slice(8).replace('0', '')} Nov: ${p.text}`)).toEqual([wrap(first, n), wrap(second, n)])
  })
  test('a title with room beside it stays one', () => {
    expect(parts(`3 Nov: Over the pass\n${wrap(LONG, 72)}`)).toEqual([`11-03|Over the pass|${LONG}`])
  })
  test('the width shows in a paragraph right under its heading', () => {
    const text = '3 Nov\nDear all, we are well and Kathmandu is loud and the plan is now quite\nclear to us. The permits are ready on 4 Nov, Lukla flight on 5 Nov, then\nNov 6 Namche, Tengboche on 8 Nov 2024, and by then we will have seen how\nwe feel.'
    expect(splitDiary(text, NOV).parts.map((p) => p.text)).toEqual([text.slice(6).replaceAll('\n', ' ')])
  })
})

describe('figures behind "Day 3"', () => {
  const run = (first: string, n: number) => days(...Array.from({ length: n }, (_, i) => new Date(Date.parse(first) + i * 86_400_000).toISOString().slice(0, 10)))
  const JUNE = run('2024-06-01', 10), JULY = days('2024-07-11', '2024-07-12', '2024-11-07')
  test.each<[string, string, TripDay[]]>([
    ['Day 4: 5/6 hours to Namche', 'Day 4|5/6 hours to Namche', JUNE], ['Day 4 - 5/6 hours to Namche', 'Day 4|5/6 hours to Namche', JUNE], ['Day 4 – 5/6-hour walk', 'Day 4|5/6-hour walk', JUNE],
    ['Day 4: 10/11 hrs, 5000m', 'Day 4|10/11 hrs, 5000m', NOV], ['Day 2 - 6/7 hours walk', 'Day 2|6/7 hours walk', run('2024-07-01', 9)], ['Day 2: 5/6h', 'Day 2|5/6h', JUNE], ['Day 2: 5/6 km', 'Day 2|5/6 km', JUNE],
    ['Jour 2 : 5/6 heures de marche', 'Day 2|5/6 heures de marche', JUNE], ['Tag 2: 5/6 Stunden Marsch', 'Day 2|5/6 Stunden Marsch', JUNE], ['Tag 2: 5/6 Std. Marsch', 'Day 2|5/6 Std. Marsch', JUNE], ['Tag 2: 5/6 Leute', 'Day 2|5/6 Leute', JUNE],
    ['Día 2: 5/6 horas', 'Day 2|5/6 horas', JUNE], ['दिन 2: 5/6 घंटे', 'Day 2|5/6 घंटे', JUNE], ['दिन २: ५/६ घण्टा हिँड्यौं', 'Day 2|५/६ घण्टा हिँड्यौं', JUNE], ['Day 2: 5/6 People', 'Day 2|5/6 People', JUNE], ['Day 2: 5/6+ hours', 'Day 2|5/6+ hours', JUNE],
    ['Day 1: 11/7 bus to the lake', 'Day 1|11/7 bus to the lake', JULY],
    // Still dates.
    ['Day 4: 5/6', '06-05 Day 4|', JUNE], ['Day 4 (5/6)', '06-05 Day 4|', JUNE], ['Day 4: 5/6 – Namche', '06-05 Day 4|Namche', JUNE], ['Day 4: 5/6 Namche', '06-05 Day 4|Namche', JUNE], ['Day 4: 5/6: by bus', '06-05 Day 4|by bus', JUNE],
    ['Jour 4 : 5/6 mercredi', '06-05 Day 4|', JUNE], ['Day 4: 5/6 7:30 Flight', '06-05 Day 4|7:30 Flight', JUNE], ['Day 4: 5/6/2024 by bus', '06-05 Day 4|by bus', JUNE],
  ])('%s', (line, want, trip) => {
    const s = splitDiary(`${line}\nMore.`, trip)
    expect(brief(s)).toEqual([`${want}|More.`])
    expect(s.order).toBeNull()
  })
  test('figures before a unit are no date without "Day 3" either', () => {
    expect(heads('5/6 Stunden Marsch', JUNE)).toBe(false)
    expect(heads('5/6 Kathmandu', JUNE)).toBe(true)
  })
  test('a date that small letters go on with is not sure', () => {
    for (const line of ['Day 2 - 8 Nov flight booked', 'Day 2: 7 Nov is the summit day, so we trained', 'दिन 2 – 8 नवंबर लुक्ला']) {
      const s = splitDiary(`${line}\nA.\n\nDay 3\nB.`, NOV)
      expect(s.parts[0].unsure, line).toBe(true)
    }
    const sure = splitDiary('Day 3 - 5 Nov, by bus\nA.\n\nDay 4 – 6 Nov 2024 by bus\nB.', NOV)
    expect(sure.parts.map((p) => p.unsure)).toEqual([undefined, undefined])
    expect(sure.dayOne).toBe('2024-11-03')
    expect(splitDiary('Day 1 (2 Nov) fly to Kathmandu\nA.', NOV).parts[0].unsure).toBeUndefined()
  })
  test('figures without a year before small letters may be a date, and stay in the words', () => {
    const one = (line: string, trip = NOV) => splitDiary(`${line}\nMore.`, trip).parts[0]
    expect(one('Day 1 - 5/11 fly to Lukla')).toMatchObject({ date: null, dayN: 1, title: '5/11 fly to Lukla', maybe: '2024-11-05' })
    expect(one('Day 1 - 11/5 fly to Lukla').maybe).toBe('2024-11-05')
    expect(one('Day 1 - sun 3/11 arrive')).toMatchObject({ date: '2024-11-03', title: 'arrive' })
    for (const line of ['Day 4: 5/11 hours up', 'Day 4: 5/11 Stunden', 'Day 4: 5/11% up', 'Day 4: 5/11+ up', 'Day 4: 1/2 of us', 'Day 4 (5/11)']) expect(one(line).maybe, line).toBeUndefined()
  })
  test.each([
    ['Tag 1 Leute kennenlernen\nTag 2 Nächte im Zelt\nTag 3 Stunden im Bus', ['Day 1||Leute kennenlernen', 'Day 2||Nächte im Zelt', 'Day 3||Stunden im Bus']],
    ['3/11 People everywhere\nA.\n\n4/11 Miles of dust\nB.', ['11-03|People everywhere|A.', '11-04|Miles of dust|B.']],
    ['Day 4 Days of rest\nA.', ['Day 4|Days of rest|A.']],
  ])('a unit with a capital opens a title: %j', (text, want) => expect(parts(text)).toEqual(want))
  test('a line of its own that starts with a whole date is a heading, whatever word goes on', () => {
    expect(parts('3 नवंबर 2024 को काठमांडू पहुँचे\nगर्मी।\n\n४ नोभेम्बर २०२४ मा लुक्ला\nडर।')).toEqual(['11-03|को काठमांडू पहुँचे|गर्मी।', '11-04|मा लुक्ला|डर।'])
    expect(parts('हम थे\n5 नवंबर 2024 को वहाँ')).toHaveLength(1)
  })
  test.each([
    ['Day 1 / 3 Nov', '11-03 Day 1|'], ['Day 1 / 3 November / Kathmandu', '11-03 Day 1|Kathmandu'], ['Tag 1 / 3. November', '11-03 Day 1|'], ['Tag 3 / 5.11.', '11-05 Day 3|'], ['Tag 3 / 5.11. / Lukla', '11-05 Day 3|Lukla'],
    ['Day 6 / 5 Nov', '11-05 Day 6|'], ['Day 6/5 Nov: Lukla', '11-05 Day 6|Lukla'], ['Day 3 / 5/11 / Lukla', '11-05 Day 3|Lukla'], ['Day 3 / Lukla', 'Day 3|Lukla'], ['5 Nov / Lukla', '11-05|Lukla'], ['Day 3/4: Rest', 'Day 3|Day 3/4: Rest'],
  ])('between strokes: %s', (line, want) => expect(parts(`${line}\nMore.`)).toEqual([`${want}|More.`]))
  test.each(['दिन 3 घंटे तक बारिश', 'दिन 2 बजे', 'दिन 3 को हम चले', 'दिन 3 से बारिश', 'दिन ३ घण्टा हिँड्यौं', 'दिन 3 किमी', 'Day 3 hours of rain', '5 नवंबर को हम पहुँचे'])('hours and "on the 3rd" are no heading: %s', (line) => {
    expect(heads(line)).toBe(false)
  })
})

describe('no word of a heading is lost', () => {
  test.each([
    ['4. November – von Kathmandu nach Lukla', 'von Kathmandu nach Lukla'], ['4 Nov - by Jeep to Salleri', 'by Jeep to Salleri'], ['4 nov. - par Lukla', 'par Lukla'], ['4 nov - por Lukla', 'por Lukla'],
    ['4 Nov 2024 – by Jeep', 'by Jeep'], ['Date: 4 Nov 2024 - by Jeep', 'by Jeep'],
  ])('a way to travel is no author: %s', (line, title) => {
    expect(parts(`3 Nov\nWe landed.\n\nTea and cake\n${line}\nWe left.`)).toEqual(['11-03||We landed.\n\nTea and cake', `11-04|${title}|We left.`])
  })
  test('names go after a label, or after a year when they are only a name', () => {
    const under = (line: string) => parts(`Tea and cake\n${line}\nWe left.`)
    for (const line of ['4 Nov 2024 by Asha', '4 Nov 2024, by Asha Rai', '4 Nov 2024 | by Asha Maria Rai', 'Posted on 4 Nov by Asha', 'Posted on 4 Nov 2024 by asha', 'Published on 4 Nov 2024 by Asha and Ben', '4 Nov 2024 by Asha and Ben', 'Posted by Asha Rai on 4 Nov 2024']) {
      expect(under(line), line).toEqual(['11-04|Tea and cake|We left.'])
    }
    // Words that go on, or no year: nothing is dropped.
    expect(parts('3 November 2024 by Asha\nWe ate.\n\n4 November 2024 by Asha and Ben\nWe flew.')).toEqual(['11-03|by Asha|We ate.', '11-04|by Asha and Ben|We flew.'])
    for (const line of ['4 Nov 2024 by Jeep to Salleri', '4 Nov 2024 von Kathmandu nach Lukla', '4 Nov by Jeep', 'Posted on 4 Nov 2024 by Jeep to Salleri', 'Date: 4 Nov by Jeep to Salleri']) expect(under(line).join(), line).toContain(line)
  })
  test.each([
    ['4/11 9 am – 5 pm: museum and old town', '9 am – 5 pm: museum and old town'], ['4/11 6 pm - Dinner with Asha', '6 pm - Dinner with Asha'], ['4/11 7:30 - Bus', '7:30 - Bus'],
    ['4/11 6 pm - Dinner: noodles', '6 pm - Dinner: noodles'], ['4.11. 7:30 – Bus', '7:30 – Bus'],
  ])('a time before other words stays: %s', (line, title) => {
    expect(parts(`3 Nov\nWe landed.\n\n${line}\nWe left.`)).toEqual(['11-03||We landed.', `11-04|${title}|We left.`])
  })
  test('the time in brackets goes only with a year, as programs write it', () => {
    expect(parts('[5/11 7:30] Bus to Lukla\nA.\n\n[6/11/2024 7:30] Bus back\nB.')).toEqual(['11-05||7:30 Bus to Lukla\nA.', '11-06||Bus back\nB.'])
  })
  test('in a chat the time goes only before a name', () => {
    expect(parts('04/11/2024, 21:03 - Messages are now private.\n04/11/2024, 21:04 - Asha Rai: Hi\n04/11/2024, 21:05 - +977 98 123: Hello\n04/11/2024, 21:06 - Asha added Ben\n4/11/2024 9:30 - 11:00 museum')).toEqual(
      ['11-04||21:03 - Messages are now private.\nAsha Rai: Hi\n+977 98 123: Hello\n21:06 - Asha added Ben\n9:30 - 11:00 museum'])
  })
})

describe('plans inside a day', () => {
  const plans = (sign: (i: number) => string) => `${sign(1)}4 Nov: Fly to Lukla\n${sign(2)}5 Nov: Walk to Namche\n${sign(3)}6 Nov: Rest`
  test.each<[string, (i: number) => string]>([['plain', () => ''], ['bullets', () => '- '], ['pictures', () => '📍 '], ['numbers', (i) => `${i}. `]])('dated lines right under a line that ends in a colon stay there: %s', (_, sign) => {
    for (const intro of ['We made a plan:', 'Landed late.\nOur plan:']) {
      const s = splitDiary(`3 Nov\n${intro}\n${plans(sign)}\n\n4 Nov\nFlew.`, NOV)
      expect(brief(s)).toEqual([`11-03||${intro}\n${plans(sign)}`, '11-04||Flew.'])
      expect(s.parts[0].hint).toBe(plans(sign).split('\n')[0])
    }
  })
  test('under a heading line with words, and over a blank line when they are a list', () => {
    expect(parts(`3 Nov Landed late, the plan:\n${plans(() => '- ')}\n\n4 Nov\nFlew.`)).toEqual([`11-03|Landed late, the plan:|${plans(() => '- ')}`, '11-04||Flew.'])
    expect(parts(`3 Nov\nThe plan:\n\n${plans(() => '- ')}\n\n4 Nov\nFlew.`)).toEqual([`11-03||The plan:\n\n${plans(() => '- ')}`, '11-04||Flew.'])
    expect(parts('3 Nov\nThe plan:\nDay 2: Lukla\nDay 3: Namche\n\nDay 2\nFlew.')).toEqual(['11-03||The plan:\nDay 2: Lukla\nDay 3: Namche', 'Day 2||Flew.'])
  })
  test('they do not settle whether day or month is first', () => {
    expect(splitDiary('5 Nov\nThe plan:\n- 5/11: Rest\n- 6/11: Walk', days('2024-05-11', '2024-11-05', '2024-06-11', '2024-11-06')).order).toBeNull()
  })
  test('a whole diary under such a line still splits', () => {
    const three = ['11-04||Fly to Lukla', '11-05||Walk to Namche', '11-06||Rest']
    for (const sign of [() => '', () => '- ']) {
      expect(parts(`Our trip:\n${plans(sign)}`)).toEqual(['||Our trip:', ...three])
      expect(parts(`Nepal\n\nOur trip:\n\n${plans(sign)}`)).toEqual(['||Nepal\n\nOur trip:', ...three])
      expect(parts(`Everest trek, 4 – 6 Nov 2024\n\nDay by day:\n${plans(sign)}`)).toEqual(['11-04|Everest trek, 4 – 6 Nov 2024|Day by day:', ...three])
      expect(parts(`4 – 6 Nov 2024: Everest\nDay by day:\n${plans(sign)}`)).toEqual(['11-04|4 – 6 Nov 2024: Everest|Day by day:', ...three])
    }
  })
  test.each<[string, string[]]>([
    ['Kathmandu:\n3 Nov - Arrived\n4 Nov - Temples\n\nKhumbu:\n5 Nov - Flight\n6 Nov - Namche', ['||Kathmandu:', '11-03||Arrived', '11-04|Temples|Khumbu:', '11-05||Flight', '11-06||Namche']],
    ['Kathmandu:\n3/11 - Arrived\n4/11 - Temples\n\nKhumbu:\n5/11 - Flight\n6/11 - Namche', ['||Kathmandu:', '11-03||Arrived', '11-04|Temples|Khumbu:', '11-05||Flight', '11-06||Namche']],
    ['City:\nDay 1 - A\nDay 2 - B\n\nTrek:\nDay 3 - C\nDay 4 - D\n\nBack:\nDay 5 - E\nDay 6 - F', ['||City:', 'Day 1||A', 'Day 2|B|Trek:', 'Day 3||C', 'Day 4|D|Back:', 'Day 5||E', 'Day 6||F']],
    ['- 3 Nov - A\n- 4 Nov - B\n\n## Trek:\n- 5 Nov - C\n- 6 Nov - D', ['11-03||A', '11-04|B|## Trek:', '11-05||C', '11-06||D']],
    ['3 Nov - A\n4 Nov - B\n**Trek:**\n5 Nov - C\n6 Nov - D', ['11-03||A', '11-04|B|**Trek:**', '11-05||C', '11-06||D']],
    ['3 Nov - A\n4 Nov - B\nTired.\n\nTrek:\n5 Nov - C\n6 Nov - D', ['11-03||A', '11-04|B|Tired.\n\nTrek:', '11-05||C', '11-06||D']],
    ['3 Nov: arrived\n4 Nov: temples, then dinner with friends:\n5 Nov: flew\n6 Nov: walked', ['11-03||arrived', '11-04||temples, then dinner with friends:', '11-05||flew', '11-06||walked']],
  ])('nor are the days of the next stretch: %j', (text, want) => expect(parts(text)).toEqual(want))
  test('but days that come again further down are a plan there too', () => {
    expect(parts('3 Nov: Landed\n4 Nov: Temples\n\nPlan:\n5 Nov: Fly\n6 Nov: Walk\n\n5 Nov: Flew\n6 Nov: Walked')).toEqual(['11-03||Landed', '11-04|Temples|Plan:\n5 Nov: Fly\n6 Nov: Walk', '11-05||Flew', '11-06||Walked'])
  })
  test('nor are days before the date of the letter', () => {
    expect(parts('Date: 10 Nov 2024\n\nDear all, this was our trip:\n4 Nov: Lukla\n5 Nov: Namche')).toEqual(['11-10||Dear all, this was our trip:', '11-04||Lukla', '11-05||Namche'])
  })
  test('nor is a diary whose headings end in a colon, or one dated line, a list', () => {
    expect(parts('3 Nov:\n4 Nov: Lukla\n5 Nov: Namche')).toEqual(['11-03||3 Nov:', '11-04||Lukla', '11-05||Namche'])
    expect(parts('3 Nov Kathmandu:\n4 Nov Lukla:\n5 Nov Namche:\nTea.')).toHaveLength(3)
    expect(parts('3 Nov\nAsha said:\n4 Nov: Lukla\nFlew.')).toEqual(['11-03||Asha said:', '11-04|Lukla|Flew.'])
    expect(parts('3 Nov\nWhat we did:\nDay 2\n4 Nov\nFlew.')).toEqual(['11-03||What we did:', '11-04 Day 2||Flew.'])
  })
})

describe('the date under the words of a blog', () => {
  const POSTS = ['Landed in Kathmandu.\nWhat a noise!', 'Lukla\n\nThe flight was short.', 'Walked to Namche. Steep.'], by = (n: number) => `Posted by Asha on ${n} November 2024`
  test('belongs to the words above it when every date stands so', () => {
    const s = splitDiary(POSTS.map((p, i) => `${p}\n${by(i + 3)}`).join('\n\n'), NOV)
    expect(brief(s)).toEqual(POSTS.map((p, i) => `11-0${i + 3}||${p}`))
    expect(s.parts.map((p) => p.heading)).toEqual([3, 4, 5].map(by))
    expect(new Set(s.parts.map((p) => p.id)).size).toBe(3)
    expect(parts(POSTS.map((p, i) => `${p}\n\n${by(i + 3)}`).join('\n\n'))).toEqual(brief(s))
    expect(parts(`Landed.\n${by(3)}`)).toEqual(['11-03||Landed.'])
    expect(parts(`Landed.\n${by(3)}\n\nTea.\n${by(3)}`)).toEqual(['11-03||Landed.\n\nTea.'])
  })
  test('joined to the part above, it is words again', () => {
    const t = POSTS.map((p, i) => `${p}\n${by(i + 3)}`).join('\n\n'), s = splitDiary(t, NOV)
    expect(parts(t, NOV, { joinedParts: new Set([s.parts[1].id]) })).toEqual([`11-03||${POSTS[0]}\n\n${POSTS[1]}\n${by(4)}`, `11-05||${POSTS[2]}`])
  })
  test('waits, all in one, when every date has a title above it and the last has no words', () => {
    const t = `Landing\n${by(3)}\nWhat a runway.\n\nOver the bridge\n${by(4)}`, s = splitDiary(t, NOV)
    expect(brief(s)).toEqual([`||${t}`])
    expect(s.parts[0].hint).toBe(by(3))
  })
  test('waits when titles stand above and the same line follows every date, the last too', () => {
    const t = `Landing\n${by(3)}\nNo comments:\n\nHot.\n\nFlying\n${by(4)}\nNo comments:`
    expect(parts(t)).toEqual([`||${t}`])
  })
  test('with short lines under it, which stay with their post, and the foot of the page, which waits', () => {
    for (const under of [['No comments:', 'No comments:'], ['2 comments', '1 comment'], ['Labels: Nepal, heat\n2 comments', 'Labels: Nepal\n3 comments']]) {
      for (const foot of ['', 'Older posts', 'Older posts\nHome\nPowered by Blogger.']) {
        expect(parts(`Landed.\n${by(3)}\n${under[0]}\n\nFlew.\n${by(4)}\n${under[1]}\n\n${foot}`)).toEqual([`11-03||Landed.\n${under[0]}`, `11-04||Flew.\n${under[1]}`, ...(foot ? [`||${foot}`] : [])])
      }
    }
    expect(parts(`${POSTS.map((p, i) => `${p}\n${by(i + 3)}`).join('\n\n')}\n\nOlder posts`)).toEqual([...POSTS.map((p, i) => `11-0${i + 3}||${p}`), '||Older posts'])
    // Without full stops too, as one paragraph alone between two dates is no title.
    expect(parts(`Slept well\n${by(3)}\n\nWalked up\n${by(4)}\n\nRest day\n${by(5)}\n\nOlder posts`)).toEqual(['11-03||Slept well', '11-04||Walked up', '11-05||Rest day', '||Older posts'])
    expect(parts(`Landed.\n${by(3)}\n\nOlder posts`)).toEqual(['11-03||Landed.', '||Older posts'])
  })
  test('waits when blank lines stand all round, and only the foot of a page speaks for either', () => {
    const t = `Landed.\n\n${by(3)}\n\nFlew.\n\n${by(4)}\n\nOlder posts`
    expect(parts(t)).toEqual([`||${t}`])
  })
  test('waits when only the last of posts that may be titles has words under it', () => {
    const t = `Kathmandu\n${by(3)}\n\nLukla\n${by(4)}\n\nWe flew.`
    expect(parts(t)).toEqual([`||${t}`])
  })
  test('a label right over its words belongs to them, also when the last has none yet', () => {
    expect(parts('Our diary\n\nDate: 3 Nov 2024\nHot.\n\nDate: 4 Nov 2024\nWe flew.\n\nDate: 5 Nov 2024')).toEqual(['||Our diary', '11-03||Hot.', '11-04||We flew.', '11-05||Date: 5 Nov 2024'])
    expect(parts('Welcome.\nDate: 3 Nov 2024\nLanded\n\nDate: 4 Nov 2024\nFlew')).toEqual(['||Welcome.', '11-03||Landed', '11-04||Flew'])
    for (const t of ['Kathmandu\nDate: 3 Nov 2024\nHot.\n\nLukla at last.\nDate: 4 Nov 2024\nWe flew.\n\nNamche\nDate: 5 Nov 2024', 'Our diary\n\nDate: 3 Nov 2024\n\nHot.\n\nDate: 4 Nov 2024',
      'Kathmandu\nPosted on 3 Nov 2024\n\nHot.\n\nLukla at last.\nPosted on 4 Nov 2024\n\nWe flew.\n\nNamche\nPosted on 5 Nov 2024']) expect(parts(t), t).toEqual([`||${t}`])
  })
  test('no word is lost or stands twice, wherever dates with labels stand', () => {
    let seed = 5
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
    const shapes = ['@', '@ ended.', '@ ended.', '', '', '', by(3), by(4), 'Date: 5 Nov 2024', 'Labels: @', '2 @']
    for (let round = 0; round < 3000; round++) {
      const text = Array.from({ length: 2 + rnd(12) }, (_, i) => shapes[rnd(shapes.length)].replace('@', `W${i}w`)).join('\n')
      const s = splitDiary(text, NOV), joined = splitDiary(text, NOV, { joinedParts: new Set(s.parts.slice(1).filter(() => rnd(2)).map((p) => p.id)) })
      for (const x of [s, joined]) {
        expect(x.parts.map((p) => `${p.title}\n${p.text}`).join('\n').match(/W\d+w/g)?.sort() ?? [], text).toEqual(text.match(/W\d+w/g)?.sort() ?? [])
        expect(new Set(x.parts.map((p) => p.id)).size, text).toBe(x.parts.length)
      }
    }
  })
  test('never moves the words of a "Day 3"', () => {
    const t = `Day 1: Kathmandu\nLanded.\n${by(3)}\nDay 2: Lukla\nFlew.\n${by(4)}`
    expect(parts(t)).toEqual([`Day 1|Kathmandu|Landed.\n${by(3)}`, `Day 2|Lukla|Flew.\n${by(4)}`])
  })
  test('a label above its words keeps working', () => {
    expect(parts(`Welcome.\n\n${by(3)}\nLanded.\n\n${by(4)}\nFlew.`)).toEqual(['||Welcome.', '11-03||Landed.', '11-04||Flew.'])
    expect(parts(`Landing\n${by(3)}\nLanded.\n\nFlying\n${by(4)}\nFlew.`)).toEqual(['11-03|Landing|Landed.', '11-04|Flying|Flew.'])
    expect(parts(`${by(3)}\nLanded.\n\n${by(4)}`)).toEqual(['11-03||Landed.', `11-04||${by(4)}`])
  })
})
