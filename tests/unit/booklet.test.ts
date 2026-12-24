// The booklet to print at home: folding order, turning, blanks and splitting, proved by folding the sheets again.
import { describe, expect, test } from 'vitest'
import { newBook, uid, type Book, type Element, type Page } from '../../src/core/model'
import { setHomePrint } from '../../src/core/ops'
import { parseProject, toJson } from '../../src/core/serialize'
import { pageSide } from '../../src/core/layout/spreads'
import { MARGIN_MM, PAPERS, bookletPages, bookletSides, homePrintOf, isBlank, maxBooklets, placePage, plannedBooklets, suggestedBooklets, usualPaper, MOST_SHEETS, type BookletSettings, type SheetSide } from '../../src/core/pdf/booklet'
import { print, readingOrder, upright, type Printer } from './foldSheets'

const page = (kind: Page['kind'], elements: Element[] = [], more: Partial<Page> = {}): Page => ({ id: uid(), kind, background: 'plain', elements, ...more })
const words = (text: string): Element => ({ id: uid(), type: 'text', box: { x: 20, y: 20, w: 100, h: 10 }, rotation: 0, text, font: 'caveat', sizePt: 12, color: '#222222', align: 'left' })
const half = (id: string, side: 'left' | 'right'): Element => ({ id: uid(), type: 'photo', box: { x: 0, y: 0, w: 400, h: 200 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', panorama: { id, half: side } })
/** `n` pages: a cover, content with a word on it, and a back when asked for. */
function bookOf(n: number, back = true): Book {
  const b = newBook('Trip', 'Atish')
  b.pages = Array.from({ length: n }, (_, i) => (i === 0 ? page('cover', [words('Trip')]) : back && i === n - 1 ? page('back', [words('end')]) : page('content', [words(`p${i}`)], { day: 1 + Math.floor(i / 6) })))
  return b
}
const ids = (n: number) => Array.from({ length: n }, (_, i) => i)
const settings: BookletSettings = { quality: 'print', perPerson: false, includePlainCopy: true, paper: 'A4', turn: 'short', stackAsItLies: false, booklets: 1 }

describe('folding the sheets again gives the book', () => {
  const ways: [string, 'short' | 'long' | 'hand', boolean, Printer][] = [
    ['short edge', 'short', false, 'flips-short'], ['long edge', 'long', false, 'flips-long'],
    ['one side at a time', 'hand', false, 'hand-turned-over'], ['one side at a time, backs reversed', 'hand', true, 'hand-as-it-lies'],
  ]
  test.each(ways)('%s, 1 to 130 pages', (_name, turn, reversed, printer) => {
    for (let n = 1; n <= 130; n++) {
      const [pages] = bookletPages(bookOf(n, n > 1), null)
      expect(pages.length % 4, `${n}`).toBe(0)
      expect(pages.length - n, `${n}`).toBeLessThan(4)
      const sheets = print(bookletSides(pages.length, turn, reversed), printer)
      expect(sheets).toHaveLength(pages.length / 4)
      expect(readingOrder(sheets), `${n}`).toEqual(ids(pages.length))
      expect(upright(sheets), `${n}`).toBe(true)
    }
  })

  test('the wrong choice for a printer is wrong: the test sheet has something to show', () => {
    expect(upright(print(bookletSides(8, 'short', false), 'flips-long'))).toBe(false)
    expect(upright(print(bookletSides(8, 'long', false), 'flips-short'))).toBe(false)
    expect(readingOrder(print(bookletSides(8, 'hand', false), 'hand-as-it-lies'))).not.toEqual(ids(8))
    expect(readingOrder(print(bookletSides(4, 'hand', false), 'hand-as-it-lies'))).toEqual(ids(4)) // one sheet can't show it
  })

  test('a sheet has the outermost pages first, and left pages on the left', () => {
    const [sides] = bookletSides(8, 'short', false)
    expect(sides.map((s: SheetSide) => [s.sheet, s.face, s.left, s.right])).toEqual([[0, 'front', 7, 0], [0, 'back', 1, 6], [1, 'front', 5, 2], [1, 'back', 3, 4]])
    for (const s of bookletSides(64, 'long', false)[0]) {
      expect(pageSide(s.left)).toBe('left')
      expect(pageSide(s.right)).toBe('right')
    }
  })
})

describe('bookletPages', () => {
  test('the cover is outermost, the back cover last, blanks just before it', () => {
    for (let n = 2; n <= 30; n++) {
      const b = bookOf(n), [pages] = bookletPages(b, null)
      expect(pages[0]).toBe(b.pages[0])
      expect(pages.at(-1)).toBe(b.pages.at(-1))
      expect(pages.slice(0, n - 1)).toEqual(b.pages.slice(0, -1)) // nothing before the blanks changes sides
      expect(pages.filter(isBlank)).toHaveLength(pages.length - n)
    }
  })

  test('without a back cover the blanks go at the end, so a panorama on the last two pages stays together', () => {
    const b = bookOf(5, false)
    b.pages[3] = page('content', [half('q', 'left')])
    b.pages[4] = page('content', [half('q', 'right')])
    const [pages] = bookletPages(b, null)
    expect(pages).toHaveLength(8)
    expect(pages.slice(0, 5)).toEqual(b.pages)
  })

  test('panoramas face each other in every volume, whatever the number of pages', () => {
    for (const back of [true, false]) for (let n = 8; n <= 90; n++) {
      const b = bookOf(n, back)
      for (let i = 3; i + 1 < n - 1; i += 6) { b.pages[i] = { ...b.pages[i], elements: [half(`q${i}`, 'left')] }; b.pages[i + 1] = { ...b.pages[i + 1], elements: [half(`q${i}`, 'right')] } }
      for (const count of [1, 2, 3]) for (const pages of bookletPages(b, null, count)) {
        expect(pages.length % 4).toBe(0)
        pages.forEach((p, i) => p.elements.forEach((e) => {
          if (e.type !== 'photo' || e.panorama?.half !== 'left') return
          expect(pageSide(i)).toBe('left')
          const mate = pages[i + 1].elements[0]
          expect(mate.type === 'photo' && mate.panorama).toEqual({ id: e.panorama.id, half: 'right' })
        }))
      }
    }
  })

  test('split: every booklet has the cover and a back, and no page is lost or there twice', () => {
    for (const back of [true, false]) {
      const b = bookOf(81, back)
      expect(maxBooklets(b)).toBeGreaterThan(3)
      const vols = bookletPages(b, null, 3)
      expect(vols).toHaveLength(3)
      for (const v of vols) { expect(v[0].kind).toBe('cover'); expect(v.at(-1)!.kind).toBe('back') }
      const body = b.pages.filter((p) => p.kind === 'content').map((p) => p.id)
      expect(vols.flat().filter((p) => p.kind === 'content').map((p) => p.id)).toEqual(body)
    }
  })

  test('the suggested split leaves no booklet over 15 sheets, and is the smallest that does', () => {
    const thickest = (b: Book, n: number) => Math.max(...bookletPages(b, null, n).map((p) => p.length / 4))
    for (const back of [true, false]) for (let n = 61; n <= 300; n += 7) {
      const b = bookOf(n, back), k = suggestedBooklets(b)
      expect(thickest(b, k), `${n}`).toBeLessThanOrEqual(MOST_SHEETS)
      if (k > 2) expect(thickest(b, k - 1), `${n}`).toBeGreaterThan(MOST_SHEETS)
    }
    expect(suggestedBooklets(bookOf(120))).toBe(3) // 2 would be 15 and 16 sheets
  })

  test('a book that can not be cut so small gets the split whose thickest booklet is thinnest', () => {
    const b = bookOf(100)
    b.pages[70] = page('dedication') // only what comes after it is cut
    const thickest = (n: number) => Math.max(...bookletPages(b, null, n).map((p) => p.length / 4))
    const all = Array.from({ length: maxBooklets(b) - 1 }, (_, i) => thickest(i + 2))
    expect(Math.min(...all)).toBeGreaterThan(MOST_SHEETS)
    expect(thickest(suggestedBooklets(b))).toBe(Math.min(...all))
  })

  test('a long book that can not be cut so small is not tried at every count', () => {
    const b = bookOf(600)
    b.pages[200] = page('dedication')
    const began = performance.now()
    expect(suggestedBooklets(b)).toBeGreaterThan(1)
    expect(performance.now() - began).toBeLessThan(2000)
  })

  test('no pages, no booklet', () => expect(bookletPages(newBook('T', ''), null)).toEqual([]))
})

describe('placePage', () => {
  test('keeps the shape and stays off the unprintable edge', () => {
    for (const paper of ['A4', 'Letter', 'A3', 'Tabloid'] as const) for (const [w, h] of [[210, 297], [297, 210], [203.2, 203.2], [60, 600], [600, 60]]) {
      const p = placePage({ w, h }, paper), sheet = PAPERS[paper]
      expect(p.w / p.h).toBeCloseTo(w / h, 6)
      expect(p.w).toBeLessThanOrEqual(sheet.w / 2 - MARGIN_MM + 1e-9)
      expect(p.top).toBeGreaterThanOrEqual(MARGIN_MM - 1e-9)
      expect(2 * p.top + p.h).toBeCloseTo(sheet.h, 6)
      expect(Math.min(sheet.w / 2 - MARGIN_MM - p.w, p.top - MARGIN_MM)).toBeCloseTo(0, 6) // as large as it goes
    }
  })
})

describe('plannedBooklets', () => {
  const crew = { ...bookOf(48), crew: [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'सुमन' }] }
  test('one file a copy; one side at a time is two', () => {
    expect(plannedBooklets(crew, { ...settings, perPerson: true }).map((f) => f.fileName)).toEqual(['Trip - Asha - booklet.pdf', 'Trip - सुमन - booklet.pdf', 'Trip - booklet.pdf'])
    const hand = plannedBooklets(bookOf(8), { ...settings, turn: 'hand' })
    expect(hand.map((f) => [f.fileName, f.sides.length, f.sheets])).toEqual([['Trip - booklet 1 fronts.pdf', 2, 2], ['Trip - booklet 2 backs.pdf', 2, 2]])
  })
  test('split: the volume is in the name', () => {
    expect(plannedBooklets(bookOf(48), { ...settings, booklets: 2 }).map((f) => f.fileName)).toEqual(['Trip - Volume 1 - booklet.pdf', 'Trip - Volume 2 - booklet.pdf'])
  })
  test("a friend's copy has their own cover", () => {
    const [f] = plannedBooklets(crew, { ...settings, perPerson: true, includePlainCopy: false })
    expect(f.pages[0].elements.some((e) => e.type === 'text' && e.text === "Asha's copy")).toBe(true)
  })
})

describe('what is remembered', () => {
  test('paper and turning are kept in the book, one step each', () => {
    const b = setHomePrint({ turn: 'long' })(setHomePrint({ paper: 'A3' })(bookOf(4)))
    expect(b.homePrint).toEqual({ paper: 'A3', turn: 'long' })
    expect(setHomePrint({ turn: 'long' })(b)).toBe(b)
    expect(setHomePrint({ stackAsItLies: undefined })({ ...b, homePrint: { stackAsItLies: true } })).not.toHaveProperty('homePrint')
    expect(parseProject(toJson(b)).book.homePrint).toEqual({ paper: 'A3', turn: 'long' })
  })
  test('bad saved values are dropped, the rest is kept, and a book without any opens as it was', () => {
    const read = (homePrint: unknown) => parseProject(JSON.stringify({ ...JSON.parse(toJson(bookOf(4))), homePrint })).book
    expect(read({ paper: 'B5', turn: 'long', stackAsItLies: 'yes' }).homePrint).toEqual({ turn: 'long' })
    for (const bad of [{ paper: 'constructor' }, {}, null, 'A4', [], 7]) expect(read(bad)).not.toHaveProperty('homePrint')
    expect(parseProject(toJson(bookOf(4))).book).not.toHaveProperty('homePrint')
  })
  test('to begin with: the paper of the country, both sides on the short edge', () => {
    expect(homePrintOf(bookOf(4), 'Asia/Kathmandu')).toEqual({ paper: 'A4', turn: 'short', stackAsItLies: false })
    expect(homePrintOf({ ...bookOf(4), homePrint: { paper: 'A3', turn: 'hand', stackAsItLies: true } }, 'America/New_York')).toEqual({ paper: 'A3', turn: 'hand', stackAsItLies: true })
    for (const z of ['America/New_York', 'America/Toronto', 'America/Mexico_City', 'US/Pacific', 'Pacific/Honolulu', 'Asia/Manila']) expect(usualPaper(z), z).toBe('Letter')
    for (const z of ['Europe/London', 'America/Sao_Paulo', 'America/Argentina/Buenos_Aires', 'America/Lima', 'Asia/Kolkata', 'UTC', undefined]) expect(usualPaper(z), z).toBe('A4')
  })
})
