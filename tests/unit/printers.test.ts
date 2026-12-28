// The printers' rules, and the choice as a book and a look keep it.
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { applyLook, lookOf } from '../../src/core/bookLook'
import { setTrim } from '../../src/core/ops'
import { newBook, type Book } from '../../src/core/model'
import { cleanPrinter, confirmSize, measureFor, printerOf, rulesChanged, setMeasure, setPrinter, unknownPrinter } from '../../src/core/printerChoice'
import { NOT_OFFERED, PRINTERS, asksOf } from '../../src/core/printers'
import { cleanLook, fromJson, toJson } from '../../src/core/serialize'

const book = (more: Partial<Book> = {}): Book => ({ ...newBook('Trip', 'Anita'), ...more })

describe('the rules', () => {
  // A book remembers the number of the rules it was made for. When this fails: raise `rules` of that printer, say in
  // `changed` what is different, and put the new fingerprint here.
  test('can’t change without a new number', () => {
    const print = (p: (typeof PRINTERS)[number]) => {
      const { checked: _c, links: _l, changed: _w, ...rules } = p
      void _c; void _l; void _w
      return `${p.id} ${p.rules} ${createHash('sha256').update(JSON.stringify(rules)).digest('hex').slice(0, 12)}`
    }
    expect(PRINTERS.map(print)).toMatchInlineSnapshot(`
      [
        "prodigi 1 340c35070b7e",
        "whitewall 1 20b584fdc63c",
      ]
    `)
  })
  test('each has its day, an address and sizes, and says what it asks for; later rules say what changed', () => {
    for (const p of [...PRINTERS, ...NOT_OFFERED]) {
      expect(p.checked).toMatch(/^20\d\d-\d\d-\d\d$/)
      for (const url of 'links' in p ? p.links.map((l) => l.url) : [p.url]) expect(url).toMatch(/^https:\/\/(www|service)\./)
    }
    for (const p of PRINTERS) {
      if (p.rules > 1) expect(p.changed).toBeTruthy()
      expect(new Set(p.kinds.map((k) => k.id)).size).toBe(p.kinds.length)
      for (const k of p.kinds) {
        expect(k.sizes.length).toBeGreaterThan(0)
        expect((k.most - k.least) % p.step).toBe(0)
        const words = [...asksOf(p, k), ...p.cannot].join(' ')
        expect(words).toContain(`${k.least} to ${k.most} pages`)
        expect(words).not.toMatch(/accept|guarantee|partner/i)
      }
    }
  })
  test('one picture across two pages is ruled out where Prodigi’s guide does so', () => {
    const says = (id: string) => PRINTERS.flatMap((p) => p.kinds.flatMap((k) => (k.id === id ? asksOf(p, k) : []))).join(' ')
    for (const id of ['softcover', 'hardcover']) expect(says(id)).toContain('No picture across two pages')
    for (const id of ['layflat', 'inkjet', 'photo']) expect(says(id)).not.toContain('across two pages')
  })
  test('where the printer’s pages differ, that is said, and the page with the number is linked', () => {
    const w = PRINTERS.find((p) => p.id === 'whitewall')!, urls = w.links.map((l) => l.url).join(' ')
    // Its pages don't ask for these: it is how the app fills the sheets.
    expect(asksOf(w, w.kinds[0])[0]).toContain('The app leaves the first and the last page blank.')
    expect(asksOf(w, w.kinds[0]).join(' ')).toContain('Files up to 1 GB for the pages and 250 MB for the cover. (Another of its pages says 1.5 GB for the pages; the app goes by the smaller.)')
    expect(urls).toContain('/4411222658321-05-'); expect(urls).toContain('/4411250911377-03-')
  })
})

describe('the choice', () => {
  test('is made, changed and taken back without touching anything else', () => {
    const b = book({ printShop: { binding: 'hardcover', spineMm: 9 } })
    const p = setPrinter('prodigi')(b)
    expect(p).toEqual({ ...b, printer: { id: 'prodigi', kind: 'softcover', rules: 1 } })
    expect(p.pages).toBe(b.pages)
    expect(printerOf(setPrinter('prodigi', 'layflat')(p))?.kind.id).toBe('layflat')
    expect(setPrinter('prodigi')(p)).toBe(p)
    expect(setPrinter(null)(p)).toEqual(b)
    expect(setPrinter(null)(b)).toBe(b)
    expect(setPrinter('nobody')(b)).toBe(b)
    const home = setPrinter('home')(p)
    expect(home.printer).toEqual({ id: 'home' })
    expect(printerOf(home)).toBeNull()
    expect(unknownPrinter(home)).toBe(false)
  })
  test('keeps what was measured per page count and page size, for one kind of book only', () => {
    let b = setPrinter('whitewall')(book({ trim: { w: 205, h: 205, preset: 'custom' } }))
    const at = { w: 205, h: 205 }
    b = setMeasure(48, { spineMm: 14, coverW: 450 })(setMeasure(28, { spineMm: 11 })(b))
    expect(b.printer?.measures).toEqual([{ pages: 28, ...at, spineMm: 11 }, { pages: 48, ...at, spineMm: 14, coverW: 450 }])
    expect(measureFor(setMeasure(48, { coverW: undefined })(b), 48)).toEqual({ pages: 48, ...at, spineMm: 14 })
    const taller = setTrim({ w: 205, h: 222, preset: 'custom' })(b)
    expect(measureFor(taller, 48)).toBeUndefined()
    const both = setMeasure(48, { coverH: 242 })(taller)
    expect(measureFor(both, 48)).toEqual({ pages: 48, w: 205, h: 222, coverH: 242 })
    expect(measureFor(setTrim(b.trim)(both), 48)).toEqual({ pages: 48, ...at, spineMm: 14, coverW: 450 })
    expect(fromJson(toJson(both)).printer).toEqual(both.printer)
    expect(setMeasure(28, { spineMm: undefined })(b).printer?.measures).toHaveLength(1)
    expect(setPrinter('whitewall', 'photo')(b).printer).not.toHaveProperty('measures')
  })
  test('keeps the newest measurements when there are too many', () => {
    let b = setPrinter('whitewall')(book())
    for (let n = 120; n >= 28; n -= 4) b = setMeasure(n, { spineMm: 11 })(b)
    expect(b.printer?.measures).toHaveLength(20)
    expect(measureFor(b, 28)).toBeTruthy()
  })
  test('“this size is from their page” is for that size and kind of book, and goes when either changes', () => {
    const b = confirmSize(true)(setPrinter('whitewall')(book({ trim: { w: 207, h: 272, preset: 'custom' } })))
    expect(b.printer).toEqual({ id: 'whitewall', kind: 'inkjet', rules: 1, size: { w: 207, h: 272 } })
    expect(fromJson(toJson(b)).printer).toEqual(b.printer)
    expect(confirmSize(false)(b).printer).toEqual({ id: 'whitewall', kind: 'inkjet', rules: 1 })
    const other = setTrim({ w: 210, h: 210, preset: 'custom' })(b)
    expect(other.printer).not.toHaveProperty('size')
    expect(setTrim(b.trim)(other).printer).not.toHaveProperty('size')
    expect(setPrinter('whitewall', 'photo')(b).printer).not.toHaveProperty('size')
    expect(lookOf(b).printer).toEqual({ id: 'whitewall', kind: 'inkjet', rules: 1 })
    expect(applyLook(lookOf(b), { pageSize: false })(b).printer).toEqual(b.printer)
    expect(applyLook(lookOf(setPrinter('whitewall', 'photo')(b)), { pageSize: false })(b).printer).toEqual({ id: 'whitewall', kind: 'photo', rules: 1 })
    const small = lookOf(other)
    expect(applyLook(small, { pageSize: true })(b).printer).not.toHaveProperty('size')
    const none = { ...lookOf(book({ trim: other.trim })) }
    expect(applyLook(none, { pageSize: true })(b).printer).toEqual({ id: 'whitewall', kind: 'inkjet', rules: 1 })
    for (const size of [3, {}, { w: 207 }, { w: 'a', h: 272 }, { w: 210, h: 272 }])
      expect(fromJson(JSON.stringify({ ...JSON.parse(toJson(b)), printer: { ...b.printer, size } })).printer, JSON.stringify(size)).not.toHaveProperty('size')
    expect(confirmSize(true)(book())).not.toHaveProperty('printer')
  })
  test('is saved and read back; damage is dropped, never an error', () => {
    const b = setMeasure(28, { spineMm: 11 })(setPrinter('whitewall', 'photo')(book()))
    expect(fromJson(toJson(b)).printer).toEqual(b.printer)
    expect(toJson(book())).not.toContain('"printer"')
    const read = (printer: unknown) => fromJson(JSON.stringify({ ...JSON.parse(toJson(book())), printer })).printer
    for (const bad of [null, 3, 'prodigi', [], {}, { id: '' }, { id: 'No such!' }, { id: 'x'.repeat(41) }]) expect(read(bad), JSON.stringify(bad)).toBeUndefined()
    expect(read({ id: 'prodigi', kind: 7, rules: -1, measures: [{ pages: 28, w: 205, h: 205 }, { pages: 2.5, w: 205, h: 205, spineMm: 3 }, 4, { pages: 30, spineMm: 5 }, { pages: 30, w: 205, h: 205, spineMm: 500, coverH: 300 }, { pages: 30, w: 205, h: 205, spineMm: 5 }] }))
      .toEqual({ id: 'prodigi', measures: [{ pages: 30, w: 205, h: 205, coverH: 300 }] })
    expect(cleanPrinter({ id: 'home', kind: 'x' })).toEqual({ id: 'home' })
  })
  test('one the app doesn’t know is kept, is not used, and is known to be so', () => {
    for (const printer of [{ id: 'old-printer', kind: 'softcover', rules: 3 }, { id: 'prodigi', kind: 'spiral', rules: 1 }, { id: 'prodigi' }]) {
      const b = fromJson(toJson(book({ printer })))
      expect(b.printer).toEqual(printer)
      expect(printerOf(b)).toBeNull()
      expect(unknownPrinter(b)).toBe(true)
    }
    expect(unknownPrinter(book())).toBe(false)
  })
  test('made by other rules than today’s is known, until it is chosen again', () => {
    const b = book({ printer: { id: 'whitewall', kind: 'photo', rules: 99, measures: [{ pages: 28, w: 205, h: 205, spineMm: 11 }] } })
    expect(rulesChanged(b)).toBe(true)
    const again = setPrinter('whitewall', 'photo')(b)
    expect(rulesChanged(again)).toBe(false)
    expect(again.printer?.measures).toHaveLength(1)
    expect(rulesChanged(book())).toBe(false)
  })
})

describe('a look', () => {
  const b = setMeasure(28, { spineMm: 11 })(setPrinter('whitewall', 'photo')(book()))
  test('carries the printer, not what was measured for one book', () => {
    const look = cleanLook(JSON.parse(JSON.stringify(lookOf(b))))!
    expect(look.printer).toEqual({ id: 'whitewall', kind: 'photo', rules: 1 })
    expect(applyLook(look, { pageSize: false })(book()).printer).toEqual(look.printer)
    expect(applyLook(look, { pageSize: false })(b).printer).toEqual(b.printer)
    // Measured for another kind of book, or at another printer: not for this one.
    for (const id of ['inkjet', undefined]) expect(applyLook(look, { pageSize: false })(id ? setMeasure(28, { spineMm: 9 })(setPrinter('whitewall', id)(book())) : setPrinter('prodigi')(book())).printer).toEqual(look.printer)
  })
  test('without one leaves the book’s', () => {
    const look = lookOf(book())
    expect(look).not.toHaveProperty('printer')
    expect(applyLook(look, { pageSize: false })(b).printer).toEqual(b.printer)
    expect(cleanLook({ ...look, printer: { id: '!' } })).not.toHaveProperty('printer')
  })
})
