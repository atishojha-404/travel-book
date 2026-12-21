import { describe, expect, test } from 'vitest'
import { chapterDates } from '../../src/core/layout/chapters'
import { backBlurb, backFacts, CLOSING, MADE_WITH, UNTIL } from '../../src/core/layout/backCover'
import { distanceLabel } from '../../src/core/layout/dayRoute'
import { formatRange } from '../../src/core/layout/diary'
import { MAP_TITLE } from '../../src/core/layout/routeMap'
import { AWARDS, PACKING_LINES } from '../../src/core/layout/specialPages'
import { dayHeading } from '../../src/core/dayPlace'
import { dayLine } from '../../src/core/dayLine'
import { shortDate } from '../../src/core/dates'
import { LANGS, SAY_KEYS, say, type LangId, type Said } from '../../src/core/lang'
import { newBook, type Book, type CrewMember, type PieceEl } from '../../src/core/model'
import { sampleFields } from '../../src/core/pieces'
import { QR_DEFAULT_CAPTION } from '../../src/core/qrCode'

const crew = (...names: string[]): CrewMember[] => names.map((name, i) => ({ id: `m${i}`, name }))
const book = (b: Partial<Book>): Book => ({ ...newBook('T', 'A'), ...b })
const dayPiece = (fields: Record<string, string>): PieceEl =>
  ({ id: `pc-${Math.random()}`, type: 'piece', box: { x: 20, y: 20, w: 70, h: 32 }, rotation: 0, kind: 'day', fields, color: '#000000' })
const end = (b: Book): string => (b.dateRange ? b.dateRange[1] : '')

describe('say: day and day with a place', () => {
  const want: Record<LangId, [string, string]> = {
    en: ['Day 3', 'Day 3 · Pokhara'],
    hi: ['दिन 3', 'दिन 3 · Pokhara'],
    ne: ['दिन 3', 'दिन 3 · Pokhara'],
    fr: ['Jour 3', 'Jour 3 · Pokhara'],
    es: ['Día 3', 'Día 3 · Pokhara'],
    de: ['Tag 3', 'Tag 3 · Pokhara'],
  }
  for (const lang of LANGS) test(lang, () => {
    expect([say(lang, { key: 'day', args: [3] }), say(lang, { key: 'dayPlace', args: [3, 'Pokhara'] })]).toEqual(want[lang])
  })
})

const one: Said = { key: 'blurb', args: [1, '2024-11-05', '2024-11-05', 1, 'Hans'] }
const two: Said = { key: 'blurb', args: [2, '2024-11-05', '2024-11-06', 3, null] }
const thirteen: Said = { key: 'blurb', args: [13, '2024-11-05', '2024-11-17', 3, null] }

describe('say: back cover blurb and facts', () => {
  const blurbs: Record<LangId, [string, string, string]> = {
    en: [
      "One day, 5 November 2024. Hans's trip. Every page is a day we don't want to forget.",
      "Two days, 5 – 6 November 2024. Three friends, one trip. Every page is a day we don't want to forget.",
      "13 days, 5 – 17 November 2024. Three friends, one trip. Every page is a day we don't want to forget.",
    ],
    hi: [
      'एक दिन, 5 नवंबर 2024। Hans का सफ़र। हर पन्ना एक ऐसा दिन है जिसे हम भूलना नहीं चाहते।',
      'दो दिन, 5 – 6 नवंबर 2024। तीन दोस्त, एक सफ़र। हर पन्ना एक ऐसा दिन है जिसे हम भूलना नहीं चाहते।',
      '13 दिन, 5 – 17 नवंबर 2024। तीन दोस्त, एक सफ़र। हर पन्ना एक ऐसा दिन है जिसे हम भूलना नहीं चाहते।',
    ],
    ne: [
      'एक दिन, 5 नोभेम्बर 2024। Hansको यात्रा। हरेक पाना हामीले बिर्सन नचाहने एउटा दिन हो।',
      'दुई दिन, 5 – 6 नोभेम्बर 2024। तीन साथी, एउटा यात्रा। हरेक पाना हामीले बिर्सन नचाहने एउटा दिन हो।',
      '13 दिन, 5 – 17 नोभेम्बर 2024। तीन साथी, एउटा यात्रा। हरेक पाना हामीले बिर्सन नचाहने एउटा दिन हो।',
    ],
    fr: [
      'Un jour, 5 novembre 2024. Le voyage de Hans. Chaque page est un jour que nous ne voulons pas oublier.',
      'Deux jours, 5 – 6 novembre 2024. Trois amis, un voyage. Chaque page est un jour que nous ne voulons pas oublier.',
      '13 jours, 5 – 17 novembre 2024. Trois amis, un voyage. Chaque page est un jour que nous ne voulons pas oublier.',
    ],
    es: [
      'Un día, 5 de noviembre de 2024. El viaje de Hans. Cada página es un día que no queremos olvidar.',
      'Dos días, 5 – 6 de noviembre de 2024. Tres amigos, un viaje. Cada página es un día que no queremos olvidar.',
      '13 días, 5 – 17 de noviembre de 2024. Tres amigos, un viaje. Cada página es un día que no queremos olvidar.',
    ],
    de: [
      "Ein Tag, 5. November 2024. Hans' Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.",
      'Zwei Tage, 5.–6. November 2024. Drei Freunde, eine Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.',
      '13 Tage, 5.–17. November 2024. Drei Freunde, eine Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.',
    ],
  }
  const facts: Record<LangId, [string, string]> = {
    en: ['1 day · 1 photo · 1 place', '3 days · 248 photos · 12 places · 86 km'],
    hi: ['1 दिन · 1 फ़ोटो · 1 जगह', '3 दिन · 248 फ़ोटो · 12 जगहें · 86 km'],
    ne: ['1 दिन · 1 फोटो · 1 ठाउँ', '3 दिन · 248 फोटो · 12 ठाउँ · 86 km'],
    fr: ['1 jour · 1 photo · 1 lieu', '3 jours · 248 photos · 12 lieux · 86 km'],
    es: ['1 día · 1 foto · 1 lugar', '3 días · 248 fotos · 12 lugares · 86 km'],
    de: ['1 Tag · 1 Foto · 1 Ort', '3 Tage · 248 Fotos · 12 Orte · 86 km'],
  }
  for (const lang of LANGS) test(lang, () => {
    expect([one, two, thirteen].map(s => say(lang, s))).toEqual(blurbs[lang])
    expect(say(lang, { key: 'facts', args: [1, 1, 1, 0] })).toBe(facts[lang][0])
    expect(say(lang, { key: 'facts', args: [3, 248, 12, 86] })).toBe(facts[lang][1])
  })

  test('Hindi and Nepali blurbs end with the Hindi full stop', () => {
    for (const lang of ['hi', 'ne'] as const) for (const s of [one, two, thirteen]) expect(say(lang, s).endsWith('।')).toBe(true)
  })

  test('German possessive', () => {
    const lone = (name: string) => say('de', { key: 'blurb', args: [0, null, null, 1, name] })
    expect(lone('Hans')).toBe("Hans' Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.")
    expect(lone('Anna')).toBe('Annas Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.')
    for (const n of ['Max', 'Fritz', 'Strauß']) expect(lone(n).startsWith(`${n}' Reise.`)).toBe(true)
  })

  test('German possessive keeps a $ pattern in the name as written', () => {
    const lone = (name: string) => say('de', { key: 'blurb', args: [0, null, null, 1, name] })
    expect(lone('A$&b')).toBe('A$&bs Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.')
    expect(lone('A$&s')).toBe("A$&s' Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.")
    expect(lone("A$'s")).toBe("A$'s' Reise. Jede Seite ist ein Tag, den wir nicht vergessen wollen.")
  })

  test('Nepali one person joins the name', () => {
    expect(say('ne', { key: 'blurb', args: [0, null, null, 1, 'Atish'] }).startsWith('Atishको यात्रा।')).toBe(true)
  })
})

describe('say: English is today', () => {
  const books: Book[] = [
    book({}),
    book({ crew: crew('James') }),
    book({ crew: crew('  ') }),
    book({ dateRange: ['2024-11-02', '2024-11-02'], picks: ['p0'] }),
    book({ dateRange: ['2024-11-02', '2024-11-04'], crew: crew('A', 'B', 'C', 'D', 'E', 'F') }),
    book({ dateRange: ['2024-11-01', '2024-11-15'], crew: crew(...Array.from({ length: 13 }, (_, i) => `M${i}`)) }),
    book({ dateRange: ['2024-12-30', '2025-01-02'], crew: crew('Asha'), picks: ['a', 'b'],
      pages: [{ id: 'c', kind: 'content', background: 'lined', elements: [dayPiece({ place: 'Goa' }), dayPiece({ distance: '86 km' })] }] }),
  ]
  test('blurb and facts', () => {
    for (const b of books) {
      const days = b.dateRange ? Math.round((Date.parse(end(b)) - Date.parse(b.dateRange[0])) / 86_400_000) + 1 : 0
      const lone = b.crew.length === 1 ? b.crew[0].name.trim() || null : null
      expect(say('en', { key: 'blurb', args: [days, b.dateRange?.[0] ?? null, b.dateRange?.[1] ?? null, b.crew.length, lone] })).toBe(backBlurb(b))
    }
    expect(say('en', { key: 'facts', args: [3, 248, 12, 86] })).toBe('3 days · 248 photos · 12 places · 86 km')
    expect(say('en', { key: 'facts', args: [1, 1, 0, 0] })).toBe(backFacts(books[3]))
    expect(say('en', { key: 'facts', args: [0, 0, 0, 0] })).toBe(backFacts(books[0]))
    expect(say('en', { key: 'facts', args: [4, 2, 1, 86] })).toBe(backFacts(books[6]))
  })
  test('headings, dates and captions', () => {
    const b = book({})
    expect(say('en', { key: 'day', args: [3] })).toBe(dayHeading(b, 3, null))
    expect(say('en', { key: 'dayPlace', args: [3, 'Pokhara'] })).toBe(dayHeading(b, 3, 'Pokhara'))
    expect(say('en', { key: 'dayLine', args: ['2024-11-14', 4380] })).toBe(dayLine('2024-11-14', 4380))
    expect(say('en', { key: 'dayLine', args: ['2024-11-14', null] })).toBe(dayLine('2024-11-14', null))
    expect(say('en', { key: 'caption', args: [3, '2024-11-05'] })).toBe('Day 3 · 5 Nov')
    expect(say('en', { key: 'captionSun', args: [3, 'sunrise'] })).toBe('Day 3 · sunrise')
    expect(say('en', { key: 'captionSun', args: [3, 'sunset'] })).toBe('Day 3 · sunset')
    expect(say('en', { key: 'range', args: ['2024-10-05', '2024-11-09'] })).toBe(formatRange(['2024-10-05', '2024-11-09']))
    expect(say('en', { key: 'chapterDates', args: ['2024-11-03', '2024-11-05', 3] })).toBe(chapterDates('2024-11-03', '2024-11-05', 3))
    expect(say('en', { key: 'momentCaption', args: [3, '2024-11-05'] })).toBe(`Day 3 · ${shortDate('2024-11-05')}`)
    expect(say('en', { key: 'pieceDate', args: ['2024-11-05'] })).toBe(shortDate('2024-11-05'))
    expect(say('en', { key: 'distance', args: [3.44] })).toBe(distanceLabel(3.44))
    expect(say('en', { key: 'distance', args: [86.4] })).toBe(distanceLabel(86.4))
  })
  test('crew, dedication, special pages, friends, back lines, new elements', () => {
    expect(say('en', { key: 'crewTitle' })).toBe('Who was on this trip')
    expect(say('en', { key: 'crewStamp', args: [2024] })).toBe('CREW\n2024')
    expect(say('en', { key: 'crewStamp', args: [null] })).toBe('CREW')
    expect(say('en', { key: 'dedicationLabel' })).toBe('This copy belongs to')
    expect(say('en', { key: 'dedicationCrew' })).toBe('This book belongs to the crew')
    expect(['stats', 'packing', 'moments', 'awards', 'map'].map(k => say('en', { key: 'specialTitle', args: [k] })))
      .toEqual(['Our trip in numbers', 'What we packed', 'Best moments', 'Crew awards', MAP_TITLE])
    expect(['days', 'photos', 'places', 'km', 'crew'].map(k => say('en', { key: 'statLabel', args: [k] })))
      .toEqual(['Days', 'Photos', 'Places', 'Kilometres', 'Crew'])
    expect(say('en', { key: 'statsStamp' })).toBe('THE END?')
    expect(say('en', { key: 'packing' })).toBe(PACKING_LINES.map(l => `– ${l}`).join('\n'))
    for (let i = 0; i < 23; i++) expect(say('en', { key: 'award', args: [i] })).toBe(AWARDS[i % AWARDS.length])
    expect(say('en', { key: 'routeLine', args: [3.44] })).toBe('About 3.4 km between photo spots')
    expect(say('en', { key: 'routeLine', args: [86.4] })).toBe('About 86 km between photo spots')
    expect(say('en', { key: 'north' })).toBe('N')
    expect(say('en', { key: 'friendsHeading', args: [null] })).toBe('Notes from friends')
    expect(say('en', { key: 'friendsHeading', args: [4] })).toBe('Notes from friends · Day 4')
    expect(say('en', { key: 'friendNoteUndated', args: ['2024-11-05', 'Have fun!', 'Mum'] })).toBe('5 Nov: Have fun!\n— Mum')
    expect(say('en', { key: 'until' })).toBe(UNTIL)
    expect(say('en', { key: 'madeWith' })).toBe(MADE_WITH)
    expect(say('en', { key: 'newText' })).toBe('Dear diary…')
    expect(say('en', { key: 'newStamp', args: [2026] })).toBe('VISITED\n2026')
    expect(say('en', { key: 'qrCaption' })).toBe(QR_DEFAULT_CAPTION)
    const b = book({})
    expect(say('en', { key: 'pieceSample', args: ['train'] })).toBe(sampleFields('ticket', b).title)
    expect(say('en', { key: 'pieceSample', args: ['wish'] })).toBe(sampleFields('postcard', b).message)
    expect(say('en', { key: 'pieceSample', args: ['everyone'] })).toBe(sampleFields('postcard', b).to)
    expect(say('en', { key: 'pieceSample', args: ['home'] })).toBe(sampleFields('tag', b).from)
    expect(CLOSING).toBe(say('en', { key: 'blurb', args: [0, null, null, 0, null] }))
  })
})

describe('say: other languages', () => {
  test('a spread of keys in French, German and Nepali', () => {
    expect(say('fr', { key: 'crewStamp', args: [2024] })).toBe('ÉQUIPAGE\n2024')
    expect(say('fr', { key: 'caption', args: [1, '2024-11-01'] })).toBe('Jour 1 · 1er nov.')
    expect(say('de', { key: 'captionSun', args: [2, 'sunset'] })).toBe('Tag 2 · Sonnenuntergang')
    expect(say('es', { key: 'chapterDates', args: ['2024-11-03', '2024-11-05', 3] })).toBe('3–5 nov · 3 días')
    expect(say('de', { key: 'friendsHeading', args: [4] })).toBe('Grüße von Freunden · Tag 4')
    expect(say('fr', { key: 'friendNoteUndated', args: ['2024-11-01', 'Bon voyage', 'Maman'] })).toBe('1er nov.: Bon voyage\n— Maman')
    expect(say('de', { key: 'routeLine', args: [3.44] })).toBe('Etwa 3,4 km zwischen den Fotoorten')
    expect(say('fr', { key: 'statsStamp' })).toBe('FIN\u00a0?')
    expect(say('es', { key: 'award', args: [11] })).toBe('Guardián de los snacks')
    expect(say('de', { key: 'packing' }).split('\n')[0]).toBe('– Reisepass und Tickets')
    expect(say('ne', { key: 'dayLine', args: ['2024-11-14', null] })).toBe('बिही 14 नोभेम्बर 2024')
    expect(say('ne', { key: 'newStamp', args: [2026] })).toBe('घुमियो\n2026')
    expect(say('hi', { key: 'north' })).toBe('उ')
    expect(say('ne', { key: 'madeWith' })).toBe('Travel Bookबाट बनाइएको')
    expect(say('ne', { key: 'pieceSample', args: ['wish'] })).toBe('तिमी पनि यहाँ भए हुन्थ्यो!')
    expect(say('es', { key: 'momentCaption', args: [2, '2024-11-05'] })).toBe('Día 2 · 5 nov 2024')
    expect(say('es', { key: 'pieceSample', args: ['wish'] })).toBe('¡Ojalá estuvieras aquí!')
    expect(say('fr', { key: 'distance', args: [3.44] })).toBe('3,4 km')
  })
  test('every key renders a non-empty string in every language', () => {
    const args: Record<string, Said['args']> = {
      day: [1], dayPlace: [1, 'X'], dayLine: ['2024-11-05', 1500], caption: [1, '2024-11-05'], captionSun: [1, 'sunrise'],
      range: ['2024-11-05', '2024-11-09'], chapterDates: ['2024-11-05', '2024-11-09', 5], crewStamp: [2024],
      specialTitle: ['moments'], statLabel: ['km'], award: [0], momentCaption: [1, '2024-11-05'], routeLine: [12],
      friendsHeading: [null], friendNoteUndated: ['2024-11-05', 'n', 'm'], blurb: one.args, facts: [1, 2, 3, 4],
      newStamp: [2026], pieceSample: ['home'], pieceDate: ['2024-11-05'], distance: [3.4],
    }
    for (const lang of LANGS) for (const key of SAY_KEYS) expect(say(lang, { key, args: args[key] }).length).toBeGreaterThan(0)
  })
})
