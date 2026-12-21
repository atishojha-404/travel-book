// Writing prompts: which prompts a day offers, what counts as a writing page, and the model/serialize pieces.
import { describe, expect, test } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { GENERAL_PROMPTS, MENU_PROMPTS, dayPrompts, hasWriting, isWritingPage, usedPrompts, writingPagesOf } from '../../src/core/prompts'
import { fromJson, toJson } from '../../src/core/serialize'

const DATES = ['2024-11-03', '2024-11-04', '2024-11-05']
const item = (id: string, takenAt: string, extra: Partial<MediaItem> = {}): MediaItem =>
  ({ id, relPath: id, size: 1, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 4, height: 3, ...extra })
const items = (): MediaItem[] => DATES.map((d, i) => item(`p${i + 1}`, `${d}T10:00:00`))
const txt = (id: string, text: string, role: 'prompt' | 'prompt-answer' | 'body', block?: string): Element =>
  ({ id, type: 'text', box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, text, font: 'kalam', sizePt: 12, color: '#000', align: 'left', role, ...(block ? { block } : {}) })
const pg = (id: string, day?: number, elements: Element[] = [], kind: Page['kind'] = 'content'): Page =>
  ({ id, kind, background: 'lined', elements, ...(day !== undefined ? { day } : {}) })
function book(over: Partial<Book> = {}, days = 3): Book {
  return {
    ...newBook('Nepal', 'Atish'),
    photos: DATES.map((d, i) => ({ id: `p${i + 1}`, relPath: `p${i + 1}.jpg`, size: 1, takenAt: `${d}T10:00:00` })),
    picks: ['p1', 'p2', 'p3'],
    pages: [pg('cover', undefined, [], 'cover'), ...Array.from({ length: days }, (_, i) => pg(`d${i + 1}`, i + 1))],
    ...over,
  }
}

describe('dayPrompts', () => {
  test('day 1 starts with Getting there, then general prompts from index 0', () => {
    expect(dayPrompts(book(), 1, items()).shown).toEqual(['Getting there', 'Best thing we ate', 'What went wrong', 'The moment we laughed most', "Something we didn't expect", 'Overheard today'])
  })
  test('day 2 starts general prompts at index 3', () => {
    expect(dayPrompts(book(), 2, items()).shown[0]).toBe("Something we didn't expect")
  })
  test('there are 15 general prompts and a menu of 6', () => {
    expect(GENERAL_PROMPTS).toHaveLength(15)
    expect(MENU_PROMPTS).toBe(6)
  })
  test('last day gets Heading home; a one-day book gets only Getting there', () => {
    expect(dayPrompts(book(), 3, items()).all[0]).toBe('Heading home')
    const one = dayPrompts(book({}, 1), 1, items().slice(0, 1)).all
    expect(one).toContain('Getting there')
    expect(one).not.toContain('Heading home')
  })
  test('a new place gets Arriving in <place>', () => {
    const b = book({ photos: DATES.map((d, i) => ({ id: `p${i + 1}`, relPath: `p${i + 1}.jpg`, size: 1, takenAt: `${d}T10:00:00`, place: i === 2 ? 'Pokhara' : 'Ghorepani' })) })
    expect(dayPrompts(b, 1, items()).all).toContain('Arriving in Ghorepani')
    expect(dayPrompts(b, 2, items()).all.some((p) => p.startsWith('Arriving in'))).toBe(false)
    expect(dayPrompts(b, 3, items()).all).toContain('Arriving in Pokhara')
  })
  describe('Arriving in <place> for every new place', () => {
    const placed = (places: string[]) => book({ photos: DATES.map((d, i) => ({ id: `p${i + 1}`, relPath: `p${i + 1}.jpg`, size: 1, takenAt: `${d}T10:00:00`, place: places[i] })) })
    const arriving = (b: Book, day: number) => dayPrompts(b, day, items()).all.filter((p) => p.startsWith('Arriving in'))
    test('three days all in Pokhara: day 1 only', () => {
      const b = placed(['Pokhara', 'Pokhara', 'Pokhara'])
      expect(arriving(b, 1)).toEqual(['Arriving in Pokhara'])
      expect(arriving(b, 2)).toEqual([])
      expect(arriving(b, 3)).toEqual([])
    })
    test('Kathmandu, Kathmandu, Pokhara: days 1 and 3', () => {
      const b = placed(['Kathmandu', 'Kathmandu', 'Pokhara'])
      expect(arriving(b, 1)).toEqual(['Arriving in Kathmandu'])
      expect(arriving(b, 2)).toEqual([])
      expect(arriving(b, 3)).toEqual(['Arriving in Pokhara'])
    })
    test('a day with no known place between two in the same place gives it on day 1 only', () => {
      const b = placed(['Paris', undefined, 'Paris'] as unknown as string[])
      expect(arriving(b, 1)).toEqual(['Arriving in Paris'])
      expect(arriving(b, 2)).toEqual([])
      expect(arriving(b, 3)).toEqual([])
    })
    test('a day with no known place between two different places still gives the second', () => {
      const b = placed(['Kathmandu', undefined, 'Pokhara'] as unknown as string[])
      expect(arriving(b, 3)).toEqual(['Arriving in Pokhara'])
    })
    test('not offered again once used', () => {
      const b = placed(['Kathmandu', 'Kathmandu', 'Pokhara'])
      const used = { ...b, pages: [...b.pages, pg('w3', 3, [txt('pr', 'Arriving in Pokhara', 'prompt', 'k')])] }
      expect(arriving(used, 3)).toEqual([])
    })
    test('a day with no known place gets none', () => {
      expect(arriving(placed([undefined, undefined, undefined] as unknown as string[]), 1)).toEqual([])
    })
  })
  test('sunrise and sunset photos add Up before the sun and Watching the sunset', () => {
    const rise = item('p2', '2024-11-04T06:00:00', { gps: [0, 0], utc: Date.UTC(2024, 2, 20, 6, 0) })
    const set = item('p2b', '2024-11-04T18:00:00', { gps: [0, 0], utc: Date.UTC(2024, 2, 20, 18, 0) })
    const b = book({ picks: ['p1', 'p2', 'p2b', 'p3'] })
    const all = dayPrompts(b, 2, [items()[0], rise, set, items()[2]]).all
    expect(all).toContain('Up before the sun')
    expect(all).toContain('Watching the sunset')
    expect(dayPrompts(b, 1, [items()[0], rise, set, items()[2]]).all).not.toContain('Up before the sun')
  })
  test('altitude 2500 m adds The climb; 2499 m does not', () => {
    const at = (alt: number) => [items()[0], item('p2', '2024-11-04T10:00:00', { alt, gps: [1, 1] }), items()[2]]
    expect(dayPrompts(book(), 2, at(2500)).all).toContain('The climb')
    expect(dayPrompts(book(), 2, at(2499)).all).not.toContain('The climb')
  })
  test('a used prompt is dropped and the next one fills the 6', () => {
    const b = book(); b.pages[1] = pg('d1', 1, [txt('t', 'Best thing we ate', 'prompt')])
    const r = dayPrompts(b, 1, items())
    expect(r.shown).not.toContain('Best thing we ate')
    expect(r.shown).toHaveLength(6)
  })
  test('all lists applying day prompts then 15 general, used dropped', () => {
    const b = book(); b.pages[1] = pg('d1', 1, [txt('t', 'Getting there', 'prompt'), txt('u', 'What went wrong', 'prompt')])
    const all = dayPrompts(b, 1, items()).all
    expect(all).toHaveLength(14)
    expect(all[0]).toBe('Best thing we ate')
    expect(all).not.toContain('Getting there')
    expect(dayPrompts(book(), 1, items()).all).toHaveLength(16)
  })
  test('a day with no picked photos still gets general and first-day prompts', () => {
    const r = dayPrompts(book({ picks: [] }), 1, items())
    expect(r.shown[0]).toBe('Getting there')
    expect(r.shown).toHaveLength(6)
  })
})

describe('writing pages', () => {
  test('isWritingPage: content page with day holding prompt or prompt-answer text', () => {
    expect(isWritingPage(pg('a', 1, [txt('t', 'x', 'prompt')]))).toBe(true)
    expect(isWritingPage(pg('a', 1, [txt('t', '', 'prompt-answer')]))).toBe(true)
    expect(isWritingPage(pg('a', 1, [txt('t', 'x', 'body')]))).toBe(false)
    expect(isWritingPage(pg('a', undefined, [txt('t', 'x', 'prompt')]))).toBe(false)
    expect(isWritingPage(pg('a', 1, [txt('t', 'x', 'prompt')], 'notes'))).toBe(false)
  })
  test('writingPagesOf and usedPrompts read that day only, in book order', () => {
    const b = book(); b.pages.push(pg('w1', 2, [txt('a', 'Who we met', 'prompt')]), pg('w2', 2, [txt('b', 'Overheard today', 'prompt'), txt('c', 'an answer', 'prompt-answer')]))
    expect(writingPagesOf(b, 2).map((p) => p.id)).toEqual(['w1', 'w2'])
    expect(writingPagesOf(b, 1)).toEqual([])
    expect([...usedPrompts(b, 2)].sort()).toEqual(['Overheard today', 'Who we met'])
  })
  test('hasWriting is false for empty answers and true once one has text', () => {
    const b = book(); b.pages.push(pg('w', 1, [txt('a', 'Who we met', 'prompt'), txt('c', '  ', 'prompt-answer')]))
    expect(hasWriting(b)).toBe(false)
    b.pages[b.pages.length - 1] = pg('w', 1, [txt('c', 'We met Pema.', 'prompt-answer')])
    expect(hasWriting(b)).toBe(true)
  })
})

describe('serialize', () => {
  test('a book with block and prompt roles round-trips; an unknown role is dropped', () => {
    const b = book(); b.pages[1] = pg('d1', 1, [txt('a', 'Who we met', 'prompt', 'k1'), txt('c', 'Pema', 'prompt-answer', 'k1')])
    expect(fromJson(toJson(b))).toEqual(b)
    const bad = JSON.parse(toJson(b)); bad.pages[1].elements[0].role = 'nope'
    expect(fromJson(JSON.stringify(bad)).pages[1].elements.map((e) => e.id)).toEqual(['c'])
  })
  test('a block that is not a string is dropped', () => {
    const b = book(); b.pages[1] = pg('d1', 1, [txt('a', 'Who', 'prompt', 'k1')])
    const j = JSON.parse(toJson(b)); j.pages[1].elements[0].block = 5
    expect((fromJson(JSON.stringify(j)).pages[1].elements[0] as { block?: string }).block).toBeUndefined()
  })
})
