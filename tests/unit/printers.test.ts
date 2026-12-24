// The printers' rules, and the choice as a book and a look keep it.
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { applyLook, lookOf } from '../../src/core/bookLook'
import { newBook, type Book } from '../../src/core/model'
import { cleanPrinter, measureFor, printerOf, rulesChanged, setMeasure, setPrinter, unknownPrinter } from '../../src/core/printerChoice'
import { NOT_OFFERED, PRINTERS, asksOf } from '../../src/core/printers'
import { cleanLook, fromJson, toJson } from '../../src/core/serialize'

const book = (more: Partial<Book> = {}): Book => ({ ...newBook('Trip', 'Atish'), ...more })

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
        "prodigi 1 0e65c4a0086f",
        "whitewall 1 0ab2069204de",
      ]
    `)
  })
  test('each has its day, an address and sizes, and says what it asks for; later rules say what changed', () => {
    for (const p of [...PRINTERS, ...NOT_OFFERED]) {
      expect(p.checked).toMatch(/^20\d\d-\d\d-\d\d$/)
      for (const url of 'links' in p ? p.links.map((l) => l.url) : [p.url]) expect(url).toMatch(/^https:\/\/www\./)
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
  test('keeps what was measured per page count, for one kind of book only', () => {
    let b = setPrinter('whitewall')(book())
    b = setMeasure(28, { spineMm: 11 })(setMeasure(48, { spineMm: 14, coverW: 450 })(b))
    expect(b.printer?.measures).toEqual([{ pages: 28, spineMm: 11 }, { pages: 48, spineMm: 14, coverW: 450 }])
    expect(measureFor(setMeasure(48, { coverW: undefined })(b), 48)).toEqual({ pages: 48, spineMm: 14 })
    expect(setMeasure(28, { spineMm: undefined })(b).printer?.measures).toHaveLength(1)
    expect(setPrinter('whitewall', 'photo')(b).printer).not.toHaveProperty('measures')
  })
  test('is saved and read back; damage is dropped, never an error', () => {
    const b = setMeasure(28, { spineMm: 11 })(setPrinter('whitewall', 'photo')(book()))
    expect(fromJson(toJson(b)).printer).toEqual(b.printer)
    expect(toJson(book())).not.toContain('"printer"')
    const read = (printer: unknown) => fromJson(JSON.stringify({ ...JSON.parse(toJson(book())), printer })).printer
    for (const bad of [null, 3, 'prodigi', [], {}, { id: '' }, { id: 'No such!' }, { id: 'x'.repeat(41) }]) expect(read(bad), JSON.stringify(bad)).toBeUndefined()
    expect(read({ id: 'prodigi', kind: 7, rules: -1, measures: [{ pages: 28 }, { pages: 2.5, spineMm: 3 }, 4, { pages: 30, spineMm: 500, coverH: 300 }, { pages: 30, spineMm: 5 }] }))
      .toEqual({ id: 'prodigi', measures: [{ pages: 30, coverH: 300 }] })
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
    const b = book({ printer: { id: 'whitewall', kind: 'photo', rules: 99, measures: [{ pages: 28, spineMm: 11 }] } })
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
  })
  test('without one leaves the book’s', () => {
    const look = lookOf(book())
    expect(look).not.toHaveProperty('printer')
    expect(applyLook(look, { pageSize: false })(b).printer).toEqual(b.printer)
    expect(cleanLook({ ...look, printer: { id: '!' } })).not.toHaveProperty('printer')
  })
})
