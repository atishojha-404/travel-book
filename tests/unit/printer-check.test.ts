import { describe, expect, test } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { printerOf, setMeasure, setPrinter } from '../../src/core/printerChoice'
import { printerFindings, tooBig } from '../../src/core/printerCheck'

const page = (i: number, kind: Page['kind'], elements: Element[] = []): Page => ({ id: `p${i}`, kind, background: 'plain', elements })
function book(n: number, trim: { w: number; h: number }, id: string, kind?: string): Book {
  const b = newBook('Trip', 'Atish')
  b.trim = { ...trim, preset: 'custom' }
  b.pages = Array.from({ length: n }, (_, i) => page(i, i === 0 ? 'cover' : i === n - 1 ? 'back' : 'content'))
  return setPrinter(id, kind)(b)
}
const text = (x: number, y = 50, w = 60): Element => ({ id: `t${x}`, type: 'text', box: { x, y, w, h: 10 }, rotation: 0, text: 'Words', font: 'caveat', sizePt: 12, color: '#000000', align: 'left' })
const find = (b: Book, s: Partial<Parameters<typeof printerFindings>[1]> = {}) => printerFindings(b, { quality: 'print', perPerson: false, ...s }, printerOf(b)!)
const ids = (b: Book, s = {}) => find(b, s).map((f) => `${f.id}:${f.severity}`)
const A4 = { w: 210, h: 297 }, WW = { w: 205, h: 270 }

describe('printerFindings', () => {
  test('nothing to say of a book that fits', () => {
    expect(ids(book(24, A4, 'prodigi'))).toEqual([])
    expect(ids(setMeasure(28, { spineMm: 11 })(book(28, WW, 'whitewall')))).toEqual(['size-rounded:note'])
  })
  test('a size the printer doesn’t list, and one its pages are unclear about', () => {
    expect(find(book(24, { w: 203.2, h: 203.2 }, 'prodigi'))[0]).toMatchObject({ id: 'size', severity: 'against', text: 'The book’s pages are 203.2 × 203.2 mm, which isn’t a size Prodigi lists for this kind of book.' })
    expect(ids(book(24, { w: 210, h: 210 }, 'prodigi', 'softcover'))).toEqual(['size-unsure:note'])
    expect(ids(book(24, { w: 210, h: 210 }, 'prodigi', 'hardcover'))).toEqual([])
    // Typed from WhiteWall's own order page: near a listed size.
    expect(ids(setMeasure(28, { spineMm: 11 })(book(28, { w: 207, h: 272 }, 'whitewall')))).toEqual(['size-rounded:note'])
    // The app's own 8 in is as near to one, but nobody typed it from there.
    expect(ids(setMeasure(28, { spineMm: 11 })({ ...book(28, WW, 'whitewall'), trim: { w: 203.2, h: 203.2, preset: '8in' } }))).toEqual(['size:against'])
  })
  test('page counts: short ones are filled up, long ones go against the rule, volume by volume', () => {
    expect(find(book(8, A4, 'prodigi'))[0]).toMatchObject({ id: 'short', severity: 'note', text: expect.stringContaining('10 blank pages are added at the end of the file, to make 20') })
    expect(ids(book(300, A4, 'prodigi'))).toEqual(['long:against'])
    expect(ids(book(296, A4, 'prodigi'))).toEqual([])
    const long = book(300, A4, 'prodigi', 'layflat')
    expect(find(long, { volumes: 2 }).filter((f) => f.id === 'long').map((f) => f.text.slice(0, 8))).toEqual(['Volume 1', 'Volume 2'])
    expect(find(long, { volumes: 3 }).filter((f) => f.id === 'long')).toEqual([])
  })
  test('screen quality', () => expect(ids(book(24, A4, 'prodigi'), { quality: 'screen' })).toEqual(['quality:against']))
  test('things too near the edge for this printer, though not for the book', () => {
    const b = book(24, A4, 'prodigi')
    b.pages[2].elements = [text(30, 6)]; b.pages[5].elements = [text(30, 6)]
    const [f] = find(b)
    expect(f).toMatchObject({ id: 'edge', severity: 'against', text: 'Something is nearer than 10 mm to the edge or the fold on 2 pages: Page 3 and page 6.', show: { pageId: 'p2', elId: 't30' } })
    expect(ids(setPrinter('whitewall')(b)).some((i) => i.startsWith('edge'))).toBe(false)
  })
  test('layflat and WhiteWall’s pages may use the fold', () => {
    const b = book(24, A4, 'prodigi')
    b.pages[2].elements = [text(1)] // a right-hand page: the fold is on its left
    expect(ids(b)).toEqual(['edge:against'])
    expect(ids(setPrinter('prodigi', 'layflat')(b))).toEqual(['size-unsure:note'])
    b.pages[2].elements = [text(12)] // nearer than the book's own 15 mm, but not than the printer's 10
    expect(ids(b)).toEqual([])
  })
  test('a friend’s cover counts when friends get copies', () => {
    const b = book(24, A4, 'prodigi')
    b.pages[0].elements = [text(6)]
    b.crew = [{ id: 'a', name: 'Sita' }]
    expect(find(b, { perPerson: true })[0].text).toMatch(/Cover/)
  })
  test('WhiteWall: the spine is a guess until typed for this page count; words by the crease; a cover size of another book', () => {
    const b = book(28, WW, 'whitewall')
    expect(find(b).map((f) => f.id)).toEqual(['size-rounded', 'spine'])
    expect(find(setMeasure(32, { spineMm: 11 })(b)).map((f) => f.id)).toContain('spine')
    expect(find(setMeasure(28, { spineMm: 11, coverW: 900 })(b)).map((f) => f.id)).toEqual(['size-rounded', 'cover-size'])
    b.pages[0].elements = [text(8)]; b.pages[27].elements = [text(140)]
    expect(find(b).find((f) => f.id === 'crease')?.text).toContain('Cover and back cover')
  })
  test('never promises anything', () => {
    for (const b of [book(8, WW, 'prodigi'), book(400, A4, 'whitewall')]) for (const f of find(b, { quality: 'screen' })) expect(f.text).not.toMatch(/will accept|accepts|guarantee/i)
  })
})

test('tooBig: the pages and the cover have limits of their own; none where the printer names none', () => {
  const files = [{ name: 'T - WhiteWall inside.pdf', size: 600e6, pages: 28 }, { name: 'T - WhiteWall cover.pdf', size: 300e6, pages: 1 }]
  expect(tooBig(files, printerOf(setPrinter('whitewall')(newBook('T', 'A')))!)).toEqual(['T - WhiteWall cover.pdf'])
  expect(tooBig(files, printerOf(setPrinter('prodigi')(newBook('T', 'A')))!)).toEqual([])
})
