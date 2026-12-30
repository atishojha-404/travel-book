import { describe, expect, test } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import { confirmSize, printerOf, setMeasure, setPrinter } from '../../src/core/printerChoice'
import { printerFindings, tooBig } from '../../src/core/printerCheck'

const page = (i: number, kind: Page['kind'], elements: Element[] = []): Page => ({ id: `p${i}`, kind, background: 'plain', elements })
function book(n: number, trim: { w: number; h: number }, id: string, kind?: string): Book {
  const b = newBook('Trip', 'Anita')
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
  })
  test('a size near a listed one is still not listed, until the person says it is from the printer’s page', () => {
    for (const [w, h] of [[210, 210], [200, 200], [210, 275], [285, 295], [205.3, 270]]) {
      const b = setMeasure(28, { spineMm: 11 })(book(28, { w, h }, 'whitewall'))
      expect(ids(b), `${w}`).toEqual(['size:against'])
      expect(find(confirmSize(true)(b)).map((f) => [f.id, f.severity, f.text])).toEqual([['size-own', 'note', `You said that ${w} × ${h} mm is from WhiteWall’s own page. The app can’t check it.`]])
    }
  })
  test('page counts: short ones are filled up, long ones go against the rule, volume by volume', () => {
    expect(find(book(8, A4, 'prodigi'))[0]).toMatchObject({ id: 'short', severity: 'note', text: expect.stringContaining('10 blank pages are added at the end of the file, to make 20') })
    expect(ids(book(300, A4, 'prodigi'))).toEqual(['long:against'])
    expect(ids(book(296, A4, 'prodigi'))).toEqual([])
    expect(ids(book(200, WW, 'whitewall'))).not.toContain('long:against') // just as many as it takes
    expect(ids(book(204, WW, 'whitewall'))).toContain('long:against')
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
    b.pages[5].elements.push(text(40, 6), { id: 's', type: 'stamp', box: { x: 30, y: 286, w: 20, h: 4 }, rotation: 0, text: 'A' } as unknown as Element)
    expect(find(b)[0].where?.map((w) => [w.label, w.what, w.show?.pageId])).toEqual([['Page 3', '“Words”', 'p2'], ['Page 6', '“Words” (2), A stamp', 'p5']])
    expect(ids(setPrinter('whitewall')(b)).some((i) => i.startsWith('edge'))).toBe(false)
  })
  test('the distance is measured without slack, but for rounding', () => {
    const b = book(24, A4, 'prodigi')
    for (const [y, near] of [[9.1, true], [9.9, true], [9.98, false], [10, false]] as const) {
      b.pages[2].elements = [text(30, y)]
      expect(ids(b), `${y}`).toEqual(near ? ['edge:against'] : [])
    }
  })
  test('tape and drawings too near the edge are worth knowing, no more', () => {
    const b = book(24, A4, 'prodigi')
    b.pages[2].elements = [{ id: 'a', type: 'tape', box: { x: 40, y: 2, w: 30, h: 8 }, rotation: 0, color: '#abcdef' }, { id: 'c', type: 'tape', box: { x: 40, y: 50, w: 30, h: 8 }, rotation: 0, color: '#abcdef' }]
    b.pages[4].elements = [{ id: 'd', type: 'doodle', box: { x: 40, y: 280, w: 30, h: 14 }, rotation: 0, strokes: [] }]
    expect(find(b).map((f) => [f.id, f.severity, f.text])).toEqual([['decor', 'note', 'Tape or a drawing is nearer than 10 mm to the edge or the fold, and may be cut or hidden there: Page 3 and page 5.']])
  })
  test('a picture across the fold goes against Prodigi’s rules, except in layflat', () => {
    const b = book(24, A4, 'prodigi')
    const half = (h: 'left' | 'right', id: string): Element => ({ id: h + id, type: 'photo', box: { x: h === 'left' ? 0 : -210, y: 20, w: 420, h: 100 }, rotation: 0, photoId: 'p', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', panorama: { id, half: h } } as Element)
    for (const i of [1, 5, 7, 9, 11, 13]) { b.pages[i].elements = [half('left', `${i}`)]; b.pages[i + 1].elements = [half('right', `${i}`)] }
    const of = (kind: string) => find(setPrinter('prodigi', kind)(b)).filter((f) => f.id === 'fold')
    for (const kind of ['softcover', 'hardcover']) expect(of(kind)).toMatchObject([{ severity: 'against', show: { pageId: 'p1' },
      text: 'A picture goes across two pages, which Prodigi says not to do in this kind of book: about 6 mm of its middle is hidden at the fold. It is so on pages 2 and 3, 6 and 7, 8 and 9, 10 and 11, 12 and 13, 14 and 15.' }])
    expect(of('layflat')).toEqual([])
    expect(find(setPrinter('whitewall')(b)).filter((f) => f.id === 'fold')).toEqual([])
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
    // Only the friend's name is too near: nothing is wrong on the book's own cover.
    const named: Book = { ...book(24, A4, 'prodigi'), crew: b.crew, safe: 3, cover: { design: 'kraft' } }
    expect(ids(named)).toEqual([])
    expect(find(named, { perPerson: true })).toMatchObject([{ id: 'edge', where: [{ label: 'Sita\'s cover' }] }])
    const creased: Book = { ...setMeasure(28, { spineMm: 9 })(book(28, WW, 'whitewall')), crew: b.crew, gutterSafe: 6, cover: { design: 'plain' } }
    expect(ids(creased)).toEqual(['size-rounded:note'])
    expect(ids(creased, { perPerson: true })).toEqual(['size-rounded:note', 'crease:note'])
  })
  test('a friend’s dedication, which only the export writes, counts too, and only what is not in the book already', () => {
    const b: Book = { ...book(24, A4, 'prodigi', 'hardcover'), crew: [{ id: 'a', name: 'Sita' }], safe: 5, gutterSafe: 15, copyNameOnCover: false }
    b.pages[2] = page(2, 'dedication')
    expect(ids(b)).toEqual([])
    expect(find(b, { perPerson: true })).toMatchObject([{ id: 'edge', where: [{ label: 'Sita\'s dedication' }] }])
    expect(ids({ ...b, safe: 10, gutterSafe: 20 }, { perPerson: true })).toEqual([])
    // Something of the person's own there is in every copy: it is told of once, on the book's page.
    b.pages[2].elements = [text(6)]
    expect(find({ ...b, safe: 10, gutterSafe: 20 }, { perPerson: true })[0].where!.map((w) => w.label)).toEqual(['Page 3'])
  })
  test('WhiteWall: the spine is a guess until typed for this page count; words by the crease; a cover size of another book', () => {
    const b = book(28, WW, 'whitewall')
    expect(find(b).map((f) => f.id)).toEqual(['size-rounded', 'spine'])
    expect(find(setMeasure(32, { spineMm: 11 })(b)).map((f) => f.id)).toContain('spine')
    expect(find(setMeasure(28, { spineMm: 11, coverW: 900 })(b)).map((f) => f.id)).toEqual(['size-rounded', 'cover-size'])
    b.pages[0].elements = [text(8)]; b.pages[27].elements = [text(140)]
    expect(find(b).find((f) => f.id === 'crease')?.text).toContain('Cover and back cover')
  })
  test('the spine is asked for each volume that has pages of its own', () => {
    const b = book(336, WW, 'whitewall'), spines = (x: Book) => find(x, { volumes: 2 }).filter((f) => f.id === 'spine').map((f) => Number(/for (\d+) pages/.exec(f.text)![1]))
    const [one, two] = spines(b)
    expect(one).not.toBe(two); expect(two).toBeGreaterThan(27)
    expect(spines(setMeasure(one, { spineMm: 11 })(b))).toEqual([two])
  })
  test('page numbers nearer the edge than the printer wants', () => {
    const at = (safe: number, on = true): Book => ({ ...book(24, A4, 'prodigi'), safe, ...(on ? { pageNumbers: true as const } : {}) })
    expect(find(at(5)).map((f) => [f.id, f.severity, f.text])).toEqual([['numbers', 'against', 'The page numbers are 5 mm from the edge; Prodigi asks for 10 mm.']])
    // Only rounding is let pass, as with everything else.
    for (const [safe, near] of [[9.9, true], [9.98, false], [10, false], [12, false]] as const) expect(ids(at(safe)), `${safe}`).toEqual(near ? ['numbers:against'] : [])
    expect(ids(at(5, false))).toEqual([])
    expect(ids(setPrinter('whitewall')(at(5)))).not.toContain('numbers:against')
    // Not where no page shows one: they are left off photos.
    const photos = (upTo: number): Book => { const b = at(5); return { ...b, pages: b.pages.map((p, i) => (i && i < upTo ? { ...p, kind: 'content' as const, background: 'photo' as const, bgPhotoId: 'x' } : p)) } }
    expect(ids(photos(23))).not.toContain('numbers:against')
    expect(ids(photos(22))).toContain('numbers:against')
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
