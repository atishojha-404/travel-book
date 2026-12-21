// Day places: the place of a day from its photos, and where it shows up: auto-layout headings, the "Put place names
// in day headings" action, new pieces and the Places count.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { tripCounts } from '../../src/core/layout/specialPages'
import { dayPlace, headingsToChange, putPlacesInHeadings } from '../../src/core/dayPlace'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { foldAccents, placeFor } from '../../src/core/placeText'
import { newPiece } from '../../src/core/pieces'
import { STYLES } from '../../src/core/styles'
import { setLanguage } from '../../src/core/language'

const photo = (id: string, photoId: string): Element =>
  ({ id, type: 'photo', photoId, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 } }) as Element
const heading = (text: string, font: 'caveat' | 'kalam' = 'caveat'): Element =>
  ({ id: 'h' + text, type: 'text', role: 'day-heading', text, font, sizePt: 20, color: '#000', align: 'left', box: { x: 0, y: 0, w: 10, h: 5 }, rotation: 0 }) as Element
const page = (id: string, day: number | undefined, elements: Element[]): Page =>
  ({ id, kind: 'content', background: 'lined', elements, ...(day !== undefined ? { day } : {}) })
const bookOf = (places: Record<string, string | undefined>, pages: Page[], extra: Partial<Book> = {}): Book => ({
  ...newBook('Nepal', 'A'),
  photos: Object.entries(places).map(([id, place]) => ({ id, relPath: id + '.jpg', size: 1, takenAt: null, ...(place ? { place } : {}) })),
  pages, ...extra,
})

describe('dayPlace', () => {
  test('the most common place among the day\'s photos', () => {
    const b = bookOf({ a: 'Lukla', b: 'Lukla', c: 'Namche', d: 'Pokhara' },
      [page('p1', 2, [photo('1', 'a'), photo('2', 'c')]), page('p2', 2, [photo('3', 'b')]), page('p3', 3, [photo('4', 'd')])])
    expect(dayPlace(b, 2)).toBe('Lukla')
    expect(dayPlace(b, 3)).toBe('Pokhara')
  })
  test('a tie goes to the earlier page', () => {
    const b = bookOf({ a: 'Namche', b: 'Lukla' }, [page('p1', 2, [photo('1', 'a')]), page('p2', 2, [photo('2', 'b')])])
    expect(dayPlace(b, 2)).toBe('Namche')
  })
  test('null with no named photos', () => {
    const b = bookOf({ a: undefined }, [page('p1', 2, [photo('1', 'a')])])
    expect(dayPlace(b, 2)).toBeNull()
    expect(dayPlace(b, 5)).toBeNull()
  })
})

describe('accent folding', () => {
  test('folds accents and letters without a base', () => {
    expect(foldAccents('Zürich')).toBe('Zurich')
    expect(foldAccents('Łódź Ørsted Æble Straße Đà Œuvre')).toBe('Lodz Orsted AEble Strasse Da OEuvre')
    expect(foldAccents('Reykjavík Höfðaborg Ðat Þingvellir þorp')).toBe('Reykjavik Hofdaborg Dat Thingvellir thorp')
    expect(foldAccents('Ħamrun Ħal ħajt Ŧest ŧ Işık')).toBe('Hamrun Hal hajt Test t Isik')
  })
  test('the fold source has no invisible combining characters', () => {
    const source = readFileSync('src/core/placeText.ts', 'utf8')
    expect(/[\u0300-\u036f]/.test(source)).toBe(false)
  })
  test('only Kalam and Shadows Into Light fold', () => {
    expect(placeFor('Zürich', 'kalam')).toBe('Zurich')
    expect(placeFor('Zürich', 'shadows')).toBe('Zurich')
    expect(placeFor('Zürich', 'playfair')).toBe('Zürich')
  })
})

describe('auto-layout headings', () => {
  const items: MediaItem[] = [0, 1, 2].map((i) => ({
    id: 'p' + i, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2025-03-1${3 + (i === 2 ? 1 : 0)}T09:0${i}:00`,
    camera: 'c', orientation: 1, width: 4000, height: 3000,
  }))
  const headings = (b: Book) => b.pages.flatMap((p) => p.elements.filter((e) => e.type === 'text' && e.role === 'day-heading').map((e) => (e as { text: string }).text))
  const base = (places: Record<string, string>): Book => ({
    ...newBook('T', 'A'), picks: items.map((i) => i.id),
    photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, ...(places[i.id] ? { place: places[i.id] } : {}) })),
  })
  test('a day with a place is headed with it; a day without is just "Day N"', () => {
    expect(headings(autoLayout(base({ p0: 'Lukla', p1: 'Lukla' }), items))).toEqual(['Day 1 · Lukla', 'Day 2'])
  })
  test('captions keep the date', () => {
    const out = autoLayout(base({ p0: 'Lukla' }), items)
    const caps = out.pages.flatMap((p) => p.elements.flatMap((e) => (e.type === 'photo' && e.caption ? [e.caption] : [])))
    expect(caps).toContain('Day 1 · 13 Mar')
  })
})

describe('Put place names in day headings', () => {
  const b = bookOf({ a: 'Lukla' }, [
    page('p1', 2, [heading('Day 2 · 14 Mar 2025'), photo('1', 'a')]),
    page('p2', 2, [heading('Day 2 · 14 Mar 2025 — rest day')]),
    page('p3', 2, [heading('Day 3 · 14 Mar 2025')]),
  ])
  test('rewrites only the generated heading of its own day', () => {
    const out = putPlacesInHeadings(b)
    const text = (id: string) => (out.pages.find((p) => p.id === id)!.elements[0] as { text: string }).text
    expect(text('p1')).toBe('Day 2 · Lukla')
    expect(text('p2')).toBe('Day 2 · 14 Mar 2025 — rest day')
    expect(text('p3')).toBe('Day 3 · 14 Mar 2025')
    expect(headingsToChange(b)).toBe(1)
    expect(headingsToChange(out)).toBe(0)
    expect(putPlacesInHeadings(out)).toBe(out)
  })
  test('a bare "Day N" heading is rewritten too, on its own day only, and the day line is left alone', () => {
    const line: Element = { ...heading('Thu 14 Mar 2025'), id: 'dl', role: 'day-line' } as Element
    const c = bookOf({ a: 'Lukla' }, [
      page('p1', 2, [heading('Day 2'), line, photo('1', 'a')]),
      page('p2', 2, [heading('Day 3')]),
    ])
    const out = putPlacesInHeadings(c)
    const els = out.pages[0].elements as { text: string }[]
    expect(els[0].text).toBe('Day 2 · Lukla')
    expect(els[1].text).toBe('Thu 14 Mar 2025')
    expect((out.pages[1].elements[0] as { text: string }).text).toBe('Day 3')
    expect(headingsToChange(c)).toBe(1)
  })
  test('the name is folded for a heading set in Kalam, not for one set in Caveat', () => {
    const z = bookOf({ a: 'Zürich' }, [page('p1', 1, [heading('Day 1 · 3 Mar 2025', 'kalam'), photo('1', 'a')]), page('p2', 1, [heading('Day 1 · 3 Mar 2025')])])
    const out = putPlacesInHeadings(z)
    expect((out.pages[0].elements[0] as { text: string }).text).toBe('Day 1 · Zurich')
    expect((out.pages[1].elements[0] as { text: string }).text).toBe('Day 1 · Zürich')
  })
})

describe('the recorded place under a heading font that folds accents', () => {
  // No built-in style sets headings in Kalam or Shadows Into Light today, so the Diary style borrows Kalam here.
  const items: MediaItem[] = [0, 1].map((i) => ({
    id: 'z' + i, relPath: `z${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2025-03-13T09:0${i}:00`,
    camera: 'c', orientation: 1, width: 4000, height: 3000,
  }))
  const zurich = (): Book => ({
    ...newBook('T', 'A'), picks: items.map((i) => i.id),
    photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt, place: 'Zürich' })),
  })
  const dayHeadings = (b: Book) => b.pages.flatMap((p) => p.elements.filter((e): e is Extract<Element, { type: 'text' }> => e.type === 'text' && e.role === 'day-heading'))
  const withKalamHeadings = <T>(fn: () => T): T => {
    const was = STYLES.diary.headingFont
    STYLES.diary.headingFont = 'kalam'
    try { return fn() } finally { STYLES.diary.headingFont = was }
  }
  test('a build records the folded place, and a language change keeps it folded', () => {
    withKalamHeadings(() => {
      const out = autoLayout(zurich(), items)
      const [h] = dayHeadings(out)
      expect(h.text).toBe('Day 1 · Zurich')
      expect(h.said).toEqual({ key: 'dayPlace', args: [1, 'Zurich'] })
      expect(dayHeadings(setLanguage('fr')(out))[0].text).toBe('Jour 1 · Zurich')
    })
  })
  test('Put place names in day headings records the folded place', () => {
    withKalamHeadings(() => {
      const built = autoLayout(zurich(), items)
      const plain: Book = {
        ...built, pages: built.pages.map((p) => ({
          ...p, elements: p.elements.map((e): Element => (e.type === 'text' && e.role === 'day-heading' ? { ...e, text: 'Day 1', said: { key: 'day', args: [1] } } : e)),
        })),
      }
      const [h] = dayHeadings(putPlacesInHeadings(plain))
      expect(h.font).toBe('kalam')
      expect(h.text).toBe('Day 1 · Zurich')
      expect(h.said).toEqual({ key: 'dayPlace', args: [1, 'Zurich'] })
    })
  })
})

describe('pieces and the Places count', () => {
  const b = bookOf({ a: 'Lukla' }, [page('p1', 2, [photo('1', 'a')]), page('p2', undefined, [])])
  const centre = { x: 50, y: 50 }
  test('a new ticket takes its day\'s place, else the sample', () => {
    expect(newPiece('ticket', b, b.pages[0], centre).fields.place).toBe('Lukla')
    expect(newPiece('postcard', b, b.pages[0], centre).fields.place).toBe('Lukla')
    expect(newPiece('day', b, b.pages[0], centre).fields.place).toBe('Lukla')
    expect(newPiece('ticket', b, b.pages[1], centre).fields.place).toBe('Kathmandu')
    expect(newPiece('day', b, b.pages[1], centre).fields.place).toBeUndefined()
  })
  test('a place with an accent keeps it in the style\'s heading font', () => {
    const z = bookOf({ a: 'Zürich' }, [page('p1', 1, [photo('1', 'a')])])
    expect(newPiece('ticket', z, z.pages[0], centre).fields.place).toBe('Zürich')
  })
  const piece = (kind: 'ticket' | 'postcard', place: string): Element =>
    ({ id: 'x' + place, type: 'piece', kind, box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, fields: { place }, color: '#000' }) as Element
  const counted = (pieces: Element[]) => tripCounts({
    ...bookOf({ a: 'Lukla', b: 'lukla', c: 'Namche', d: 'Skipped' }, [page('p', 2, pieces)]), picks: ['a', 'b', 'c'],
  }).places
  test('counts distinct picked-photo places, case-insensitively', () => { expect(counted([])).toBe(2) })
  test('a prefilled real place adds nothing new; the sample is skipped; a typed place counts', () => {
    expect(counted([piece('ticket', 'Lukla')])).toBe(2)
    expect(counted([piece('ticket', 'Kathmandu')])).toBe(2)
    expect(counted([piece('postcard', 'Pokhara')])).toBe(3)
  })
})
