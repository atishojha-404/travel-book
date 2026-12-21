import { describe, expect, test } from 'vitest'
import { rendered, setLanguage } from '../../src/core/language'
import { say, type Said } from '../../src/core/lang'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { fromJson, toJson } from '../../src/core/serialize'
import { qrBoxHeight } from '../../src/core/qrCode'

const box = { x: 10, y: 20, w: 60, h: 12 }
const crop = { x: 0, y: 0, w: 1, h: 1 }
const day1: Said = { key: 'day', args: [1] }
const day2: Said = { key: 'day', args: [2] }
const line: Said = { key: 'dayLine', args: ['2024-11-14', null] }
const caption: Said = { key: 'caption', args: [1, '2024-11-14'] }
const stamp: Said = { key: 'crewStamp', args: [2024] }
const sample: Said = { key: 'pieceSample', args: ['train'] }
const date: Said = { key: 'pieceDate', args: ['2024-11-14'] }
const qrCap: Said = { key: 'qrCaption' }

const text = (id: string, said: Said, edited?: string): Element =>
  ({ id, type: 'text', box, rotation: 2, text: edited ?? say('en', said), font: 'caveat', sizePt: 18, color: '#222222', align: 'left', role: 'day-heading', said })

function recordedBook(): Book {
  const elements: Element[] = [
    text('t1', day1),
    text('t2', day2, 'Arrival day'),
    text('t3', line),
    { id: 't4', type: 'text', box, rotation: 0, text: 'my own words', font: 'kalam', sizePt: 12, color: '#000000', align: 'center' },
    { id: 's1', type: 'stamp', box, rotation: -4, lines: say('en', stamp).split('\n'), color: '#aa0000', said: stamp },
    { id: 's2', type: 'stamp', box, rotation: 0, lines: ['OUR', 'GANG'], color: '#aa0000', said: stamp },
    { id: 'p1', type: 'photo', box, rotation: 0, photoId: 'a', crop, frame: 'polaroid', caption: say('en', caption), captionSaid: caption },
    { id: 'p2', type: 'photo', box, rotation: 0, photoId: 'a', crop, frame: 'none', caption: 'Lunch!', captionSaid: caption },
    {
      id: 'k1', type: 'piece', box, rotation: 0, kind: 'ticket', color: '#ffeecc',
      fields: { place: 'Goa', number: '42', title: say('en', sample), date: say('en', date) },
      fieldsSaid: { title: sample, date },
    },
    {
      id: 'k2', type: 'piece', box, rotation: 0, kind: 'ticket', color: '#ffeecc',
      fields: { place: 'Goa', number: '42', title: 'We nearly missed it', date: say('en', date) },
      fieldsSaid: { title: sample, date },
    },
    { id: 'q1', type: 'qr', box: { x: 0, y: 0, w: 30, h: qrBoxHeight(30, 'x') }, rotation: 0, url: 'https://example.com', caption: say('en', qrCap), captionSaid: qrCap },
  ]
  const page: Page = { id: 'pg1', kind: 'content', background: 'lined', day: 1, elements }
  return {
    ...newBook('Goa 2024', 'Atish'),
    photos: [{ id: 'a', relPath: 'a.jpg', size: 1, takenAt: null }],
    pages: [page],
  }
}

const el = (b: Book, id: string) => b.pages[0].elements.find((e) => e.id === id)!

describe('setLanguage', () => {
  test('rewrites an unedited text to the new language and sets book.lang', () => {
    const b = recordedBook()
    const fr = setLanguage('fr')(b)
    expect(fr.lang).toBe('fr')
    const t1 = el(fr, 't1') as Extract<Element, { type: 'text' }>
    expect(t1.text).toBe(say('fr', day1))
    expect(t1.text).toBe('Jour 1')
    expect(t1.said).toEqual(day1)
    expect((el(fr, 't3') as Extract<Element, { type: 'text' }>).text).toBe(say('fr', line))
    // Boxes, sizes and every non-recorded field stay.
    const { text: _a, ...restBefore } = el(b, 't1') as Extract<Element, { type: 'text' }>
    const { text: _b, ...restAfter } = t1
    void _a; void _b
    expect(restAfter).toEqual(restBefore)
    expect(el(fr, 't4')).toBe(el(b, 't4'))
    expect(fr.pages[0].day).toBe(1)
    expect(fr.title).toBe(b.title)
  })

  test('an edited value keeps its text and loses its record, also when switching back', () => {
    const fr = setLanguage('fr')(recordedBook())
    const t2 = el(fr, 't2') as Extract<Element, { type: 'text' }>
    expect(t2.text).toBe('Arrival day')
    expect('said' in t2).toBe(false)
    const en = setLanguage('en')(fr)
    expect((el(en, 't2') as Extract<Element, { type: 'text' }>).text).toBe('Arrival day')
    expect('said' in el(en, 't2')).toBe(false)
  })

  test('en → fr → de → en returns every unedited value', () => {
    const b = recordedBook()
    const back = setLanguage('en')(setLanguage('de')(setLanguage('fr')(b)))
    expect('lang' in back).toBe(false)
    // Unedited values come back exactly; edited ones are kept as typed, without their records.
    const strip = (e: Element): Element => {
      const o = { ...e } as Record<string, unknown>
      if (['t2', 's2'].includes(e.id)) delete o.said
      if (e.id === 'p2') delete o.captionSaid
      if (e.id === 'k2') o.fieldsSaid = { date }
      return o as Element
    }
    expect(back.pages).toEqual(b.pages.map((p) => ({ ...p, elements: p.elements.map(strip) })))
  })

  test('English removes lang; the current language returns the same book', () => {
    const b = recordedBook()
    expect(setLanguage('en')(b)).toBe(b)
    const hi = setLanguage('hi')(b)
    expect(setLanguage('hi')(hi)).toBe(hi)
    expect('lang' in setLanguage('en')(hi)).toBe(false)
  })

  test('does not change langReady', () => {
    const b = { ...recordedBook(), langReady: true as const }
    expect(setLanguage('de')(b).langReady).toBe(true)
    expect('langReady' in setLanguage('de')(recordedBook())).toBe(false)
  })

  test('stamp lines, photo captions, piece fields and qr captions follow the same rule', () => {
    const de = setLanguage('de')(recordedBook())
    const s1 = el(de, 's1') as Extract<Element, { type: 'stamp' }>
    expect(s1.lines).toEqual(say('de', stamp).split('\n'))
    expect(s1.said).toEqual(stamp)
    const s2 = el(de, 's2') as Extract<Element, { type: 'stamp' }>
    expect(s2.lines).toEqual(['OUR', 'GANG'])
    expect('said' in s2).toBe(false)

    const p1 = el(de, 'p1') as Extract<Element, { type: 'photo' }>
    expect(p1.caption).toBe(say('de', caption))
    expect(p1.captionSaid).toEqual(caption)
    const p2 = el(de, 'p2') as Extract<Element, { type: 'photo' }>
    expect(p2.caption).toBe('Lunch!')
    expect('captionSaid' in p2).toBe(false)

    const k1 = el(de, 'k1') as Extract<Element, { type: 'piece' }>
    expect(k1.fields).toEqual({ place: 'Goa', number: '42', title: say('de', sample), date: say('de', date) })
    expect(k1.fieldsSaid).toEqual({ title: sample, date })
    const k2 = el(de, 'k2') as Extract<Element, { type: 'piece' }>
    expect(k2.fields).toEqual({ place: 'Goa', number: '42', title: 'We nearly missed it', date: say('de', date) })
    expect(k2.fieldsSaid).toEqual({ date })

    const q1 = el(de, 'q1') as Extract<Element, { type: 'qr' }>
    expect(q1.caption).toBe(say('de', qrCap))
    expect(q1.box).toEqual({ x: 0, y: 0, w: 30, h: qrBoxHeight(30, 'x') })
  })

  test('a piece whose every record is forgotten has no fieldsSaid', () => {
    const b = recordedBook()
    const k = el(b, 'k2') as Extract<Element, { type: 'piece' }>
    const only = { ...b, pages: [{ ...b.pages[0], elements: [{ ...k, fields: { ...k.fields, date: 'the 14th!' } }] }] }
    const out = setLanguage('fr')(only)
    expect('fieldsSaid' in out.pages[0].elements[0]).toBe(false)
  })

  test('an element with no record and a page with none stay the same objects', () => {
    const b = recordedBook()
    const plain: Page = { id: 'pg2', kind: 'notes', background: 'plain', elements: [el(b, 't4')] }
    const two = { ...b, pages: [...b.pages, plain] }
    const out = setLanguage('es')(two)
    expect(out.pages[1]).toBe(plain)
  })

  test('rendered says in the book language', () => {
    expect(rendered(newBook('a', 'b'), day1)).toBe('Day 1')
    expect(rendered({ ...newBook('a', 'b'), lang: 'fr' }, day1)).toBe('Jour 1')
  })
})

describe('reading lang and records', () => {
  test('keeps a valid lang, langReady and records', () => {
    const b = { ...setLanguage('fr')(recordedBook()), langReady: true as const }
    expect(fromJson(toJson(b))).toEqual(b)
  })

  test('drops an unknown lang, a bad langReady and damaged records, loading the rest', () => {
    const raw = JSON.parse(toJson({ ...recordedBook(), lang: 'fr' }))
    raw.lang = 'xx'
    raw.langReady = 'yes'
    const els = raw.pages[0].elements as Record<string, unknown>[]
    const byId = (id: string) => els.find((e) => e.id === id)!
    byId('t1').said = { key: 'nope', args: [1] }
    byId('t3').said = { key: 'day', args: [{ x: 1 }] }
    byId('s1').said = { key: 'crewStamp', args: [[2024]] }
    byId('p1').captionSaid = 'Day 1'
    byId('q1').captionSaid = { key: 'qrCaption', args: [true] }
    byId('k1').fieldsSaid = { title: { key: 'pieceSample', args: ['train'] }, date: { key: 'pieceDate', args: [null, 1, 2] }, bogus: { key: 'day', args: [1] } }
    byId('k2').fieldsSaid = 'junk'
    const read = fromJson(JSON.stringify(raw))
    expect('lang' in read).toBe(false)
    expect('langReady' in read).toBe(false)
    const r = (id: string) => read.pages[0].elements.find((e) => e.id === id) as Record<string, unknown>
    expect(read.pages[0].elements).toHaveLength(11)
    expect('said' in r('t1')).toBe(false)
    expect(r('t1').text).toBe('Day 1')
    expect('said' in r('t3')).toBe(false)
    expect('said' in r('s1')).toBe(false)
    expect('captionSaid' in r('p1')).toBe(false)
    expect('captionSaid' in r('q1')).toBe(false)
    expect(r('k1').fieldsSaid).toEqual({ title: { key: 'pieceSample', args: ['train'] } })
    expect('fieldsSaid' in r('k2')).toBe(false)
    expect(r('t2').said).toEqual(day2)
  })

  test('a record whose arguments do not fit its key is dropped', () => {
    const cases: [Said | Record<string, unknown>, boolean][] = [
      [{ key: 'day', args: [3] }, true],
      [{ key: 'day', args: ['3'] }, false],
      [{ key: 'day' }, false],
      [{ key: 'day', args: [1, 2] }, false],
      [{ key: 'dayPlace', args: [1, 'Goa'] }, true],
      [{ key: 'dayLine', args: ['2024-11-14', 3200] }, true],
      [{ key: 'captionSun', args: [1, 'sunset'] }, true],
      [{ key: 'captionSun', args: [1, 'noon'] }, false],
      [{ key: 'specialTitle', args: ['stats'] }, true],
      [{ key: 'specialTitle', args: ['nope'] }, false],
      [{ key: 'crewTitle' }, true],
      [{ key: 'crewTitle', args: [] }, true],
      [{ key: 'crewTitle', args: [1] }, false],
      [{ key: 'crewStamp', args: [null] }, true],
      [{ key: 'friendsHeading', args: [null] }, true],
      [{ key: 'blurb', args: [3, '2024-11-14', '2024-11-16', 1, 'Anna'] }, true],
      [{ key: 'blurb', args: [3, null, null, 2, null] }, true],
      [{ key: 'facts', args: [3, 12, 'x', 0] }, false],
      [{ key: 'day', args: [1], extra: 1 }, true],
      [{ key: 'distance', args: [NaN] }, false],
    ]
    for (const [said, ok] of cases) {
      const raw = JSON.parse(toJson(recordedBook()))
      raw.pages[0].elements[0].said = said
      const read = fromJson(JSON.stringify(raw)).pages[0].elements[0] as Record<string, unknown>
      expect('said' in read, JSON.stringify(said)).toBe(ok)
      if (ok) expect(read.said).toEqual(said.args ? { key: said.key, args: said.args } : { key: said.key })
    }
  })

  test('an older file loads unchanged', () => {
    const b = { ...newBook('Old', 'A'), pages: [{ id: 'x', kind: 'content' as const, background: 'lined' as const, elements: [] }] }
    expect(fromJson(toJson(b))).toEqual(b)
    expect(toJson(fromJson(toJson(b)))).toBe(toJson(b))
  })
})
