// The page numbers: which page has one, where it stands, and that every PDF prints the same one on the outside corner.
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { contrast } from '../../src/core/coverColour'
import { pageMark, pageMarks, type PageMark } from '../../src/core/layout/pageNumbers'
import { pageSide } from '../../src/core/layout/spreads'
import { newBook, type Book, type Element, type ExportSettings, type FontId, type Page, type StyleId } from '../../src/core/model'
import { setPageNumbers } from '../../src/core/ops'
import { paperBase } from '../../src/core/paper'
import { plannedBooklets, type BookletSettings } from '../../src/core/pdf/booklet'
import { buildBookletPdf, exportBookletTest } from '../../src/core/pdf/bookletPdf'
import { buildPdf, exportAll, type ExportDeps, type TraceEvent } from '../../src/core/pdf/export'
import { plannedFiles } from '../../src/core/pdf/plan'
import { plannedPrinterFiles } from '../../src/core/pdf/printerFiles'
import { buildPrinterPdf, exportForPrinter } from '../../src/core/pdf/printerPdf'
import { shapeToPath } from '../../src/core/pdf/text'
import { printerOf, setPrinter } from '../../src/core/printerChoice'
import { CLOTH_COLOURS } from '../../src/core/style'
import { STYLES, stylePaper } from '../../src/core/styles'
import { mmToPt, safeBox } from '../../src/core/units'
import { makeShare } from '../../src/platform/share'
import { readPdf, type ReadPage } from './readSheets'

const buf = (name: string) => { const b = readFileSync(`public/fonts/${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('Caveat-VariableFont_wght'), kalam: buf('Kalam-Regular'), 'special-elite': buf('SpecialElite-Regular'), 'patrick-hand': buf('PatrickHand-Regular'),
  shadows: buf('ShadowsIntoLight-Regular'), amatic: buf('AmaticSC-Bold'), playfair: buf('PlayfairDisplay-VariableFont_wght'), nunito: buf('Nunito-VariableFont_wght'),
}
const settings: ExportSettings = { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }
const home: BookletSettings = { quality: 'print', perPerson: false, includePlainCopy: true, paper: 'A4', turn: 'short', stackAsItLies: false, booklets: 1 }
const depsOf = (trace?: ExportDeps['trace']): ExportDeps => ({ fonts, loadImage: async () => null, loadSticker: async () => null, trace })

const page = (i: number, kind: Page['kind'], elements: Element[] = []): Page => ({ id: `p${i}`, kind, background: 'plain', elements })
function bookOf(n = 8, theme: StyleId = 'diary'): Book {
  const b = newBook('Trip', 'Anita')
  b.theme = theme
  b.trim = { w: 210, h: 297, preset: 'A4' }
  b.pages = Array.from({ length: n }, (_, i) => page(i, i === 0 ? 'cover' : i === n - 1 ? 'back' : 'content'))
  return setPageNumbers(true)(b)
}
const tape = (box: Element['box'], rotation = 0): Element => ({ id: 'x', type: 'tape', box, rotation, color: '#abcdef' })
const mark = (b: Book, i: number): PageMark => pageMark(b, b.pages[i], i)!
const withEl = (b: Book, i: number, ...els: Element[]) => pageMark(b, { ...b.pages[i], elements: els }, i)

describe('pageMark', () => {
  test('the number the editor calls the page by, in the bottom outside corner of the safe area', () => {
    const b = { ...bookOf(), safe: 8, gutterSafe: 17 }
    for (let i = 1; i < 7; i++) {
      const m = mark(b, i), s = safeBox(b, pageSide(i))
      expect(m.text).toBe(String(i + 1))
      expect(m.align).toBe(i % 2 ? 'left' : 'right')
      expect(m.box.y + m.box.h).toBeCloseTo(297 - 8, 9)
      if (i % 2) expect(m.box.x).toBeCloseTo(8, 9)
      else expect(m.box.x + m.box.w).toBeCloseTo(210 - 8, 9)
      expect(m.box.x).toBeGreaterThanOrEqual(s.x)
      expect(m.box.h).toBeCloseTo(m.sizePt * 1.15 * 25.4 / 72, 9)
    }
  })
  test('the style’s body font and ink, 9 pt by the font’s usual factor, readable on the style’s papers', () => {
    const sizes: Record<StyleId, number> = { diary: 9, minimal: 9 * 0.8 / 0.85, vintage: 9 * 0.8 / 0.85, scrapbook: 9 * 0.9 / 0.85 }
    for (const id of Object.keys(STYLES) as StyleId[]) {
      const m = mark(bookOf(8, id), 2)
      expect(m).toMatchObject({ font: STYLES[id].bodyFont, color: STYLES[id].ink })
      expect(m.sizePt, id).toBeCloseTo(sizes[id], 9)
      for (const kind of ['content', 'notes', 'crew', 'dedication'] as const) {
        const p = stylePaper(id, kind)
        expect(contrast(paperBase(p.background!, p.paperColor), m.color), `${id} ${kind}`).toBeGreaterThan(4.5)
      }
    }
  })
  test('on a paper too dark for the style’s ink, a number that still reads', () => {
    for (const id of Object.keys(STYLES) as StyleId[]) {
      const on = (background: 'kraft' | 'cloth' | 'plain', paperColor?: string) => {
        const b = bookOf(8, id)
        return pageMark(b, { ...b.pages[2], background, paperColor }, 2)!.color
      }
      expect(contrast(paperBase('kraft'), on('kraft')), `${id} kraft`).toBeGreaterThanOrEqual(4.5)
      for (const cloth of [undefined, ...Object.values(CLOTH_COLOURS)]) {
        expect(contrast(paperBase('cloth', cloth), on('cloth', cloth)), `${id} cloth ${cloth}`).toBeGreaterThanOrEqual(4.5)
      }
      for (const c of ['#000000', '#2c3e5c', '#777777', '#ffffff']) expect(contrast(c, on('plain', c)), `${id} ${c}`).toBeGreaterThanOrEqual(4.5)
      expect(on('plain', '#ffffff')).toBe(STYLES[id].ink)
    }
  })
  test('the box is as wide as the figures are drawn', () => {
    for (const id of Object.keys(STYLES) as StyleId[]) for (const i of [1, 8, 9, 10, 98, 110, 287, 1023]) {
      const b = bookOf(8, id), m = pageMark(b, b.pages[1], i)!
      const drawn = shapeToPath(m.text, fonts[m.font], m.sizePt).width, room = mmToPt(m.box.w)
      expect(room, `${id} ${m.text}`).toBeGreaterThanOrEqual(drawn - 1e-9)
      expect(room - drawn, `${id} ${m.text}`).toBeLessThan(0.05)
    }
  })
  test('none when switched off, on the covers and on a photo', () => {
    const b = bookOf()
    expect(pageMark(setPageNumbers(false)(b), b.pages[2], 2)).toBeNull()
    expect(mark(b, 2)).not.toBeNull()
    expect(pageMark(b, b.pages[0], 0)).toBeNull()
    expect(pageMark(b, b.pages[7], 7)).toBeNull()
    const photo: Page = { ...b.pages[2], background: 'photo', bgPhotoId: 'ph' }
    expect(pageMark(b, photo, 2)).toBeNull()
    // Photo paper that has no photo yet is plain.
    expect(pageMark(b, { ...b.pages[2], background: 'photo' }, 2)).not.toBeNull()
  })
  test('none where something lies there, whatever it is; what only stands beside it is no matter', () => {
    const b = bookOf(), { box } = mark(b, 2)
    expect(withEl(b, 2, tape({ x: box.x - 20, y: box.y - 20, w: 21, h: 21 }))).toBeNull()
    expect(withEl(b, 2, tape({ x: box.x - 20, y: box.y - 20, w: 60, h: 60 }))).toBeNull()
    expect(withEl(b, 2, tape({ x: box.x, y: box.y - 20, w: 20, h: 20 }))).not.toBeNull()
    // The other bottom corner is not the number's.
    expect(withEl(b, 2, tape({ x: 0, y: box.y - 5, w: 40, h: 20 }))).not.toBeNull()
    expect(withEl(b, 3, tape({ x: 0, y: box.y - 5, w: 40, h: 20 }))).toBeNull()
  })
  test('a thing counts as it is turned', () => {
    const b = bookOf(), { box } = mark(b, 2), cx = box.x + box.w / 2, cy = box.y + box.h / 2
    // Lying flat above the corner; stood on end it comes down into it.
    const flat = { x: cx - 30, y: cy - 25, w: 60, h: 8 }
    expect(withEl(b, 2, tape(flat))).not.toBeNull()
    expect(withEl(b, 2, tape(flat, 90))).toBeNull()
    // Standing in the corner; turned to lie flat it is clear of it.
    const tall = { x: cx - 4, y: cy - 55, w: 8, h: 60 }
    expect(withEl(b, 2, tape(tall))).toBeNull()
    expect(withEl(b, 2, tape(tall, 90))).not.toBeNull()
    // At a slant its bounds reach the corner, but not the thing itself.
    const slant = { x: cx - 45, y: cy - 45, w: 60, h: 4 }
    expect(withEl(b, 2, tape(slant, -45))).not.toBeNull()
  })
  test('pageMarks: by page id, empty when off', () => {
    const b = bookOf()
    b.pages[3] = { ...b.pages[3], elements: [tape({ x: 0, y: 200, w: 210, h: 97 })] }
    expect([...pageMarks(b, b.pages)].map(([id, m]) => [id, m.text])).toEqual([['p1', '2'], ['p2', '3'], ['p4', '5'], ['p5', '6'], ['p6', '7']])
    expect(pageMarks(setPageNumbers(false)(b), b.pages).size).toBe(0)
  })
})

// ---- In the PDFs ---------------------------------------------------------------------------------

/** What is written on each page of a file: all these books have no words but the numbers. */
async function written(make: (deps: ExportDeps) => Promise<unknown>): Promise<Record<number, string>> {
  const events: TraceEvent[] = []
  await make(depsOf((e) => events.push(e)))
  return Object.fromEntries(events.filter((e) => e.type === 'text').map((e) => [e.page, e.text!]))
}
/** Whether the ink of a page's number is at the left or right of a page `w` pt wide. */
const inkSide = (p: ReadPage, ink: string): string | null => {
  const f = p.fills.filter((x) => x.color === ink)
  return f.length ? (f[0].x0 < p.w / 2 ? 'left' : 'right') : null
}
const INK = STYLES.diary.ink

describe('in the PDFs', () => {
  test('the whole book: each number once, at the edge of its box, drawn above what is on the page', async () => {
    const b = bookOf()
    b.pages[2].elements = [tape({ x: 60, y: 60, w: 30, h: 8 })]
    expect(await written((d) => buildPdf(b, settings, d, null))).toEqual({ 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7' })
    const read = await readPdf(await buildPdf(b, settings, depsOf(), null))
    expect(read.map((p) => inkSide(p, INK))).toEqual([null, 'left', 'right', 'left', 'right', 'left', 'right', null])
    const m = mark(b, 2), at = read[2].fills.at(-1)!, right = mmToPt(b.bleed + m.box.x + m.box.w), bottom = read[2].h - mmToPt(b.bleed + m.box.y + m.box.h)
    expect(at.color).toBe(INK)
    expect(at.x1).toBeLessThan(right + 0.5); expect(at.x1).toBeGreaterThan(right - 1.5)
    expect(at.y0).toBeGreaterThan(bottom); expect(at.y1).toBeLessThan(bottom + mmToPt(m.box.h))
  })
  test('pages given to draw have the marks given with them, never ones by their place', async () => {
    const b = bookOf(), pages = b.pages.slice(2, 4)
    expect(await written((d) => buildPdf(b, settings, d, null, { pages }))).toEqual({})
    expect(await written((d) => buildPdf(b, settings, d, null, { pages, marks: pageMarks(b, b.pages) }))).toEqual({ 0: '3', 1: '4' })
  })
  test('switched off: the PDF is what it was', async () => {
    const off = setPageNumbers(false)(bookOf()), seen: TraceEvent[] = []
    const code = async (b: Book, run = {}) => {
      const doc = await PDFDocument.load(await buildPdf(b, settings, depsOf((e) => seen.push(e)), null, run)), out: string[] = []
      for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream && !o.dict.get(PDFName.of('Type'))) out.push(Buffer.from(decodePDFRawStream(o).decode()).toString('latin1'))
      return out
    }
    // Drawn from given pages without marks, no number has a part in it.
    expect(await code(off)).toEqual(await code(bookOf(), { pages: off.pages }))
    expect(seen).toEqual([])
    for (const f of [...plannedFiles(off, settings), ...plannedBooklets(off, home)]) expect(f.marks().size).toBe(0)
  })
  test('moved pages have the number of their new place', async () => {
    const b = bookOf(), [c, p1, p2, ...rest] = b.pages, moved = { ...b, pages: [c, p2, p1, ...rest] }
    expect(pageMarks(moved, moved.pages).get('p2')).toMatchObject({ text: '2', align: 'left' })
    expect(await written((d) => buildPdf(moved, settings, d, null))).toMatchObject({ 1: '2', 2: '3' })
  })
  test('a print shop’s inside file: blank stand-ins for the covers have none, the cover sheet neither', async () => {
    const b = bookOf(), s: ExportSettings = { ...settings, coverMode: 'separate' }, events: Record<string, Record<number, string>> = {}
    for (const f of plannedFiles(b, s)) events[f.part] = await written((d) => (f.part === 'inside' ? buildPdf(b, s, d, null, { pages: f.pages, marks: f.marks() }) : Promise.resolve()))
    expect(events.inside).toEqual({ 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7' })
    const all: string[] = []
    await exportAll(b, s, depsOf((e) => { if (e.type === 'text') all.push(e.text!) }), null, () => {}, { download: () => {} })
    expect(all).toEqual(['2', '3', '4', '5', '6', '7'])
  })
  test('volumes start again at 1', async () => {
    const b = bookOf(24), files = plannedFiles(b, { ...settings, volumes: 2 })
    expect(files).toHaveLength(2)
    for (const f of files) {
      const texts = f.pages.map((p) => f.marks().get(p.id)?.text ?? null)
      expect(texts).toEqual(f.pages.map((_, i) => (i === 0 || i === f.pages.length - 1 ? null : String(i + 1))))
    }
    const all: string[] = []
    await exportAll(b, { ...settings, volumes: 2 }, depsOf((e) => { if (e.type === 'text' && /^\d+$/.test(e.text!)) all.push(e.text!) }), null, () => {}, { download: () => {} })
    expect(all.filter((t) => t === '2')).toHaveLength(2)
    expect(all).not.toContain('1')
  })
  test('in volumes of a book without a back cover, which end with its last page once more, each page has the number of its place', () => {
    for (const n of [12, 16, 20, 24]) {
      const b = bookOf(n)
      b.pages[n - 1] = page(n - 1, 'content')
      for (const coverMode of ['same-pdf', 'separate'] as const) for (const f of plannedFiles(b, { ...settings, coverMode, volumes: 2 })) {
        if (f.part === 'cover') continue
        const marks = f.marks(), blank = (i: number) => i === 0 || (f.part === 'inside' && i === f.pages.length - 1)
        expect(f.pages.map((p) => marks.get(p.id)?.text ?? null), `${n} ${f.fileName}`).toEqual(f.pages.map((_, i) => (blank(i) ? null : String(i + 1))))
      }
    }
  })
  test('planning the files, which the Export screen does at every step of an export, works out no numbers', () => {
    let asked = 0
    const own = setPrinter('prodigi')({ ...bookOf(24), crew: [{ id: 'a', name: 'Sita' }] }), b = Object.defineProperty({ ...own }, 'pageNumbers', { get: () => { asked++; return true } })
    const s = { ...settings, perPerson: true }, files = [...plannedFiles(b, s), ...plannedPrinterFiles(b, s, printerOf(b)!), ...plannedBooklets(b, { ...home, perPerson: true })]
    expect(files).toHaveLength(6)
    expect(asked).toBe(0)
    for (const f of files) expect(f.marks().size).toBeGreaterThan(20)
  })
  test('a friend’s copy goes by what is on that copy’s pages', () => {
    const b: Book = { ...bookOf(), crew: [{ id: 'a', name: 'Sita' }] }
    b.pages[1] = { ...page(1, 'dedication') }
    const [sita, plain] = plannedFiles(b, { ...settings, perPerson: true })
    expect(sita.member?.name).toBe('Sita')
    for (const f of [sita, plain]) for (const i of [2, 3, 6]) expect(f.marks().get(`p${i}`)?.text).toBe(String(i + 1))
    expect(sita.marks()).toEqual(pageMarks(b, sita.pages))
    expect(plain.marks()).toEqual(pageMarks(b, plain.pages))
  })
  test('the booklet: on the sheet, each page keeps its number and side', async () => {
    const b = bookOf()
    const [file] = plannedBooklets(b, home)
    // Traced by the page's place in the booklet.
    expect(await written((d) => buildBookletPdf(b, home, d, file))).toEqual({ 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7' })
    // The outside corners: at the far left and right of every side of a sheet, never at the fold.
    for (const p of await readPdf(await buildBookletPdf(b, home, depsOf(), file))) for (const f of p.fills.filter((x) => x.color === INK)) {
      expect(Math.abs((f.x0 + f.x1) / 2 - p.w / 2)).toBeGreaterThan(p.w / 5)
    }
    for (const f of plannedBooklets(bookOf(48), { ...home, booklets: 2 })) expect(f.marks().get(f.pages[1].id)?.text).toBe('2')
    // The test sheet has figures of its own.
    const test: string[] = []
    await exportBookletTest(b, home, depsOf((e) => { if (/^\d+$/.test(e.text ?? '')) test.push(e.text!) }), null, () => {}, { download: () => {} })
    expect(test.sort()).toEqual(['1', '2', '3', '4'])
  })
})

describe('a printer’s files', () => {
  test.each([['prodigi', 'softcover'], ['whitewall', 'inkjet']])('%s: the book’s own numbers on the outside corner, none on blanks that are added', async (id, kind) => {
    const b = setPrinter(id, kind)(bookOf(8)), chosen = printerOf(b)!
    const files = plannedPrinterFiles(b, settings, chosen), inside = files[0]
    expect(inside.pages.length).toBeGreaterThan(8)
    const text = await written((d) => buildPrinterPdf(b, settings, d, chosen, inside, inside.pages.length))
    const read = await readPdf(await buildPrinterPdf(b, settings, depsOf(), chosen, inside, inside.pages.length))
    inside.pages.forEach((p, k) => {
      const i = b.pages.findIndex((x) => x.id === p.id), numbered = i > 0 && i < 7
      expect(text[k], `${k}`).toBe(numbered ? String(i + 1) : undefined)
      expect(inkSide(read[k], INK), `${k}`).toBe(numbered ? pageSide(i) : null)
    })
    // The distance from the cut edge is the book's own safe margin.
    const k = inside.pages.findIndex((p) => p.id === 'p1'), f = read[k].fills.filter((x) => x.color === INK)[0]
    expect(f.x0).toBeGreaterThan(mmToPt(chosen.printer.bleed + b.safe) - 0.5)
    expect(f.x0).toBeLessThan(mmToPt(chosen.printer.bleed + b.safe) + 1.5)
  })
  test('pages moved, then sent to Prodigi in two volumes: the same numbers, each from 1', async () => {
    const b = setPrinter('prodigi')(bookOf(48)), chosen = printerOf(b)!
    const [a, z] = [b.pages[5], b.pages[6]]
    const moved = { ...b, pages: b.pages.map((p, i) => (i === 5 ? z : i === 6 ? a : p)) }
    const files = plannedPrinterFiles(moved, { ...settings, volumes: 2 }, chosen)
    expect(files).toHaveLength(2)
    expect(files[0].marks().get('p6')).toMatchObject({ text: '6', align: 'left' })
    expect(files[0].marks().get('p5')).toMatchObject({ text: '7', align: 'right' })
    // The second volume: the first page after its cover is 2, on the left.
    const first = files[1].pages.find((p) => files[1].marks().has(p.id))!
    expect(files[1].marks().get(first.id)).toMatchObject({ text: '2', align: 'left' })
    const all: string[] = []
    await exportForPrinter(moved, { ...settings, volumes: 2 }, depsOf((e) => { if (/^\d+$/.test(e.text ?? '')) all.push(e.text!) }), null, () => {}, { download: () => {} })
    expect(all).toEqual(files.flatMap((f) => f.pages.flatMap((p) => f.marks().get(p.id)?.text ?? [])))
  })
})

describe('the flipbook', () => {
  class FakeCanvas {
    width: number
    height: number
    constructor(w: number, h: number) { this.width = w; this.height = h }
    getContext() { return { drawImage: () => {}, fillRect: () => {}, fillStyle: '' } }
  }
  afterEach(() => { vi.unstubAllGlobals() })
  test('has them as the PDF does', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
    const openRenderer = async () => ({ pageCount: 8, render: async () => new FakeCanvas(10, 10) as unknown as OffscreenCanvas, destroy: () => {} })
    const make = (b: Book) => written((d) => makeShare('flipbook', b, d, null, () => {}, { download: () => {}, openRenderer, encode: async () => new Uint8Array(10) }))
    expect(await make(bookOf())).toEqual({ 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7' })
    expect(await make(setPageNumbers(false)(bookOf()))).toEqual({})
  })
})
