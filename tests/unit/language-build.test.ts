// Build-time words in the book's language: every value autoLayout (and the crew, heading and back-cover refreshes)
// writes follows book.lang and records what it said, so a language change can rewrite it.
import { describe, expect, test } from 'vitest'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { layoutDedicationPage } from '../../src/core/layout/diary'
import { fillBackCover, refreshBackBlurb } from '../../src/core/layout/backCover'
import { applyCrew } from '../../src/core/crew'
import { headingsToChange, putPlacesInHeadings } from '../../src/core/dayPlace'
import { setCoverDesign } from '../../src/core/look'
import { say, type LangId, type Said } from '../../src/core/lang'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type CrewMember, type Element, type Page } from '../../src/core/model'

type TextEl = Extract<Element, { type: 'text' }>
type StampEl = Extract<Element, { type: 'stamp' }>
type PhotoEl = Extract<Element, { type: 'photo' }>

const p2 = (n: number) => String(n).padStart(2, '0')
// Three days, 2 photos each, 5–7 November 2024: days 1–2 in Paris (a chapter), day 3 in Rome. Photo p0 is taken at
// Kathmandu's sunrise, so its draft caption is the sunrise one.
function items(): MediaItem[] {
  return Array.from({ length: 6 }, (_, i) => {
    const day = Math.floor(i / 2)
    const it: MediaItem = {
      id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const,
      takenAt: `2024-11-${p2(5 + day)}T${p2(10 + (i % 2))}:00:00`, camera: 'cam', orientation: 1, width: 4000, height: 3000,
    }
    if (i === 0) return { ...it, takenAt: '2024-11-05T06:35:00', gps: [27.7, 85.3] as [number, number], utc: Date.UTC(2024, 10, 5, 0, 50) }
    if (i === 1) return { ...it, gps: [27.7, 85.3] as [number, number], alt: 4380 }
    return it
  })
}
const member = (i: number, extra: Partial<CrewMember> = {}): CrewMember => ({ id: `m${i}`, name: `Person ${i}`, ...extra })
function bookOf(lang?: Exclude<LangId, 'en'>, crew: CrewMember[] = [member(1), member(2), member(3)]): Book {
  const b = newBook('Trip', 'Atish')
  const its = items()
  const place = (i: number) => (i < 4 ? 'Paris' : 'Rome')
  return {
    ...b, ...(lang ? { lang } : {}), crew,
    photos: its.map((i, n) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, place: place(n) })),
    picks: its.map((i) => i.id),
  }
}

const all = (b: Book): Element[] => b.pages.flatMap((p) => p.elements)
const texts = (b: Book | Page): TextEl[] => ('pages' in b ? all(b) : b.elements).filter((e): e is TextEl => e.type === 'text')
const role = (b: Book | Page, r: string) => texts(b).filter((t) => t.role === r)
const kind = (b: Book, k: Page['kind']) => b.pages.find((p) => p.kind === k)!
const stampOf = (b: Book) => kind(b, 'crew').elements.find((e): e is StampEl => e.type === 'stamp')!
const captions = (b: Book) => all(b).filter((e): e is PhotoEl => e.type === 'photo' && e.role === undefined)

/** Every text, stamp and caption that records what it said reads exactly as its record in `lang`. */
function expectRecordsAgree(b: Book, lang: LangId) {
  for (const e of all(b)) {
    if (e.type === 'text' && e.said) expect(e.text, e.said.key).toBe(say(lang, e.said))
    if (e.type === 'stamp' && e.said) expect(e.lines.join('\n')).toBe(say(lang, e.said))
    if (e.type === 'photo' && e.captionSaid) expect(e.caption).toBe(say(lang, e.captionSaid))
  }
}

describe('a Hindi book', () => {
  const b = autoLayout(bookOf('hi'), items())

  test('is marked as building with records', () => {
    expect(b.langReady).toBe(true)
    expect(b.lang).toBe('hi')
  })

  test('day headings and day lines are Hindi and recorded', () => {
    const headings = role(b, 'day-heading')
    expect(headings.map((h) => h.text)).toEqual(['दिन 1 · Paris', 'दिन 2 · Paris', 'दिन 3 · Rome'])
    expect(headings[0].said).toEqual({ key: 'dayPlace', args: [1, 'Paris'] })
    const lines = role(b, 'day-line')
    expect(lines[0].text).toBe('मंगल 5 नवंबर 2024 · 4,380 m तक')
    expect(lines[0].said).toEqual({ key: 'dayLine', args: ['2024-11-05', 4380] })
    expect(lines[1].said).toEqual({ key: 'dayLine', args: ['2024-11-06', null] })
  })

  test('a day heading without a place is the plain day', () => {
    const noPlace: Book = { ...bookOf('hi'), photos: bookOf('hi').photos.map(({ place: _p, ...p }) => p) }
    const out = autoLayout(noPlace, items())
    expect(role(out, 'day-heading')[0].text).toBe('दिन 1')
    expect(role(out, 'day-heading')[0].said).toEqual({ key: 'day', args: [1] })
  })

  test('draft captions are Hindi and recorded', () => {
    const cs = captions(b)
    const sun = cs.find((c) => c.photoId === 'p0')!
    expect(sun.captionSaid).toEqual({ key: 'captionSun', args: [1, 'sunrise'] })
    expect(sun.caption).toBe('दिन 1 · सूर्योदय')
    const plain = cs.find((c) => c.photoId === 'p2')!
    expect(plain.captionSaid).toEqual({ key: 'caption', args: [2, '2024-11-06'] })
    expect(plain.caption).toBe('दिन 2 · 6 नवंबर')
  })

  test('cover dates, chapter dates, crew page and dedication are Hindi', () => {
    const dates = role(kind(b, 'cover'), 'dates')[0]
    expect(dates.text).toBe('5 – 7 नवंबर 2024')
    expect(dates.said).toEqual({ key: 'range', args: ['2024-11-05', '2024-11-07'] })
    const chapter = role(b, 'chapter-dates')[0]
    expect(chapter.text).toBe(say('hi', { key: 'chapterDates', args: ['2024-11-05', '2024-11-06', 2] }))
    expect(chapter.said).toEqual({ key: 'chapterDates', args: ['2024-11-05', '2024-11-06', 2] })
    const title = role(kind(b, 'crew'), 'title')[0]
    expect(title.text).toBe('इस सफ़र में कौन-कौन था')
    expect(title.said).toEqual({ key: 'crewTitle' })
    expect(stampOf(b).lines).toEqual(['टोली', '2024'])
    expect(stampOf(b).said).toEqual({ key: 'crewStamp', args: ['2024'] })
    const whole = role(kind(b, 'dedication'), 'dedication-name')[0]
    expect(whole.text).toBe('यह किताब पूरी टोली की है')
    expect(whole.said).toEqual({ key: 'dedicationCrew' })
  })

  test('a copy\'s dedication label is Hindi', () => {
    const page = layoutDedicationPage(b, member(1))
    const label = texts(page).find((t) => t.said?.key === 'dedicationLabel')!
    expect(label.text).toBe('यह प्रति इनकी है')
  })

  test('the back cover is Hindi and recorded', () => {
    const back = kind(b, 'back')
    const blurb = role(back, 'back-blurb')[0]
    expect(blurb.said).toEqual({ key: 'blurb', args: [3, '2024-11-05', '2024-11-07', 3, null] })
    expect(blurb.text).toBe('तीन दिन, 5 – 7 नवंबर 2024। तीन दोस्त, एक सफ़र। हर पन्ना एक ऐसा दिन है जिसे हम भूलना नहीं चाहते।')
    const lines = role(back, 'back-line').map((t) => t.text)
    expect(lines).toContain('अगले सफ़र तक')
    expect(lines).toContain('Travel Book से बनाई गई')
    const facts = role(back, 'back-line').find((t) => t.said?.key === 'facts')!
    expect(facts.text).toBe(say('hi', facts.said!))
  })

  test('every record renders to its text', () => { expectRecordsAgree(b, 'hi') })
})

describe('an English book', () => {
  const b = autoLayout(bookOf(), items())

  test('writes today\'s English and records it', () => {
    expect(b.lang).toBeUndefined()
    expect(b.langReady).toBe(true)
    expect(role(b, 'day-heading').map((h) => h.text)).toEqual(['Day 1 · Paris', 'Day 2 · Paris', 'Day 3 · Rome'])
    expect(role(b, 'day-line')[0].text).toBe('Tue 5 Nov 2024 · up to 4,380 m')
    expect(role(kind(b, 'cover'), 'dates')[0].text).toBe('5 – 7 November 2024')
    expect(role(b, 'chapter-dates')[0].text).toBe('5–6 Nov · 2 days')
    expect(stampOf(b).lines).toEqual(['CREW', '2024'])
    expect(captions(b).find((c) => c.photoId === 'p0')!.caption).toBe('Day 1 · sunrise')
    expect(captions(b).find((c) => c.photoId === 'p2')!.caption).toBe('Day 2 · 6 Nov')
    expect(role(kind(b, 'back'), 'back-blurb')[0].text).toBe("Three days, 5 – 7 November 2024. Three friends, one trip. Every page is a day we don't want to forget.")
    expectRecordsAgree(b, 'en')
  })
})

describe('Put place names in day headings', () => {
  const plain = (b: Book): Book => ({
    ...b,
    pages: b.pages.map((p) => ({
      ...p,
      elements: p.elements.map((e): Element => {
        if (e.type !== 'text' || e.role !== 'day-heading' || p.day === undefined) return e
        const said: Said = { key: 'day', args: [p.day] }
        return { ...e, text: say(b.lang ?? 'en', said), said }
      }),
    })),
  })

  test('a French book turns an unedited Jour 2 into Jour 2 · place and records it', () => {
    const b = plain(autoLayout(bookOf('fr'), items()))
    expect(role(b, 'day-heading').map((h) => h.text)).toEqual(['Jour 1', 'Jour 2', 'Jour 3'])
    expect(headingsToChange(b)).toBe(3)
    const out = putPlacesInHeadings(b)
    const h = role(out, 'day-heading')
    expect(h.map((x) => x.text)).toEqual(['Jour 1 · Paris', 'Jour 2 · Paris', 'Jour 3 · Rome'])
    expect(h[1].said).toEqual({ key: 'dayPlace', args: [2, 'Paris'] })
    expect(headingsToChange(out)).toBe(0)
  })

  test('an edited recorded heading stays', () => {
    const b = plain(autoLayout(bookOf('fr'), items()))
    const edited: Book = {
      ...b, pages: b.pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.type === 'text' && e.role === 'day-heading' && p.day === 2 ? { ...e, text: 'Arrivée' } : e)) })),
    }
    expect(headingsToChange(edited)).toBe(2)
    expect(role(putPlacesInHeadings(edited), 'day-heading').map((x) => x.text)).toEqual(['Jour 1 · Paris', 'Arrivée', 'Jour 3 · Rome'])
  })

  test('a book with no records still turns Day 2 into Day 2 · place', () => {
    const b = autoLayout(bookOf(), items())
    const unrecorded: Book = {
      ...b, pages: b.pages.map((p) => ({
        ...p, elements: p.elements.map((e) => {
          if (e.type !== 'text' || e.role !== 'day-heading') return e
          const { said: _s, ...rest } = e
          return { ...rest, text: `Day ${p.day}` }
        }),
      })),
    }
    const out = putPlacesInHeadings(unrecorded)
    expect(role(out, 'day-heading').map((x) => x.text)).toEqual(['Day 1 · Paris', 'Day 2 · Paris', 'Day 3 · Rome'])
  })
})

describe('the crew stamp refresh', () => {
  test('finds a recorded crew stamp in any language', () => {
    const b = autoLayout(bookOf('fr'), items())
    expect(stampOf(b).lines).toEqual(['ÉQUIPAGE', '2024'])
    const out = applyCrew([member(1), member(4, { name: 'Zoé' })])(b)
    const stamps = kind(out, 'crew').elements.filter((e) => e.type === 'stamp')
    expect(stamps).toHaveLength(1)
    expect((stamps[0] as StampEl).said).toEqual({ key: 'crewStamp', args: ['2024'] })
  })

  test('finds an unrecorded CREW stamp as today', () => {
    const b = autoLayout(bookOf(), items())
    const old: Book = {
      ...b, pages: b.pages.map((p) => (p.kind !== 'crew' ? p : {
        ...p, elements: p.elements.map((e) => {
          if (e.type !== 'stamp') return e
          const { said: _s, ...rest } = e
          return rest
        }),
      })),
    }
    const out = applyCrew([member(1)])(old)
    expect(kind(out, 'crew').elements.filter((e) => e.type === 'stamp')).toHaveLength(1)
  })
})

describe('the back cover', () => {
  const blurbOf = (b: Book) => role(kind(b, 'back'), 'back-blurb')[0]

  test('refreshBackBlurb writes the new blurb in the book\'s language and records it', () => {
    const b0 = autoLayout(bookOf('de'), items())
    const b1 = applyCrew([member(1, { name: 'Hans' })])(b0)
    expect(blurbOf(b1).text).toBe(say('de', { key: 'blurb', args: [3, '2024-11-05', '2024-11-07', 1, 'Hans'] }))
    expect(blurbOf(b1).text).toContain("Hans' Reise.")
    expect(blurbOf(b1).said).toEqual({ key: 'blurb', args: [3, '2024-11-05', '2024-11-07', 1, 'Hans'] })
  })

  test('an edited blurb stays', () => {
    const b0 = autoLayout(bookOf('es'), items())
    const edited: Book = {
      ...b0, pages: b0.pages.map((p) => (p.kind !== 'back' ? p
        : { ...p, elements: p.elements.map((e) => (e.type === 'text' && e.role === 'back-blurb' ? { ...e, text: 'Nuestra semana.' } : e)) })),
    }
    const before = blurbOf(edited)
    const after = refreshBackBlurb(edited, { ...edited, crew: [member(1)] })
    expect(blurbOf(after)).toEqual(before)
  })

  test('an unrecorded English blurb is still refreshed', () => {
    const b0 = autoLayout(bookOf(), items())
    const old: Book = {
      ...b0, pages: b0.pages.map((p) => (p.kind !== 'back' ? p : {
        ...p, elements: p.elements.map((e) => {
          if (e.type !== 'text' || e.role !== 'back-blurb') return e
          const { said: _s, ...rest } = e
          return rest
        }),
      })),
    }
    const out = applyCrew([member(1), member(2)])(old)
    expect(blurbOf(out).text).toContain('Two friends, one trip.')
    expect(blurbOf(out).said?.key).toBe('blurb')
  })

  test('fillBackCover writes the lines in the book\'s language and records them', () => {
    const b0 = autoLayout(bookOf(), items())
    const out = fillBackCover(items())({ ...b0, lang: 'fr' })
    const lines = role(kind(out, 'back'), 'back-line')
    expect(lines.find((t) => t.said?.key === 'until')!.text).toBe("Jusqu'au prochain voyage")
    expect(blurbOf(out).text).toBe(say('fr', blurbOf(out).said!))
    expect(blurbOf(out).text.startsWith('Trois jours, 5 – 7 novembre 2024.')).toBe(true)
    // Only the back was refilled: the rest of the book was built in English.
    expectRecordsAgree({ ...out, pages: [kind(out, 'back')] }, 'fr')
  })

  test('the cover-design switch keeps the back in the book\'s language with its records', () => {
    const b0 = autoLayout(bookOf('hi'), items())
    const out = setCoverDesign('cloth')(b0)
    expect(blurbOf(out).text).toBe(blurbOf(b0).text)
    expect(blurbOf(out).said).toEqual(blurbOf(b0).said)
    expect(role(kind(out, 'cover'), 'dates')[0].said).toEqual({ key: 'range', args: ['2024-11-05', '2024-11-07'] })
    expectRecordsAgree(out, 'hi')
  })
})
