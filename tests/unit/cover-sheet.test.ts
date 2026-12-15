import { readFileSync } from 'node:fs'
import { PDFDocument, PDFRawStream, decodePDFRawStream, type PDFContentStream } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { newBook, uid, type Book, type Element, type ExportSettings, type FontId, type Page } from '../../src/core/model'
import { buildCoverPdf, sheetGeometry } from '../../src/core/pdf/coverSheet'
import type { ExportDeps, TraceEvent } from '../../src/core/pdf/export'
import { insidePages, plannedCopies, plannedFiles } from '../../src/core/pdf/plan'
import { mmToPt } from '../../src/core/units'

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('public/fonts/Caveat-VariableFont_wght.ttf'),
  kalam: buf('public/fonts/Kalam-Regular.ttf'),
  'special-elite': buf('public/fonts/SpecialElite-Regular.ttf'),
  'patrick-hand': buf('public/fonts/PatrickHand-Regular.ttf'),
  shadows: buf('public/fonts/ShadowsIntoLight-Regular.ttf'),
  amatic: buf('public/fonts/AmaticSC-Bold.ttf'),
  playfair: buf('public/fonts/PlayfairDisplay-VariableFont_wght.ttf'),
  nunito: buf('public/fonts/Nunito-VariableFont_wght.ttf'),
}
const deps = (trace?: (e: TraceEvent) => void): ExportDeps => ({ loadImage: async () => null, loadSticker: async () => null, fonts, trace })
const print: ExportSettings = { quality: 'print', coverMode: 'separate', perPerson: true, includePlainCopy: false }

type TextEl = Extract<Element, { type: 'text' }>
const page = (kind: Page['kind'], day?: number, elements: Element[] = []): Page =>
  ({ id: uid(), kind, background: 'lined', elements, ...(day !== undefined ? { day } : {}) })
const titleEl: TextEl = { id: 't', type: 'text', box: { x: 20, y: 20, w: 160, h: 25 }, rotation: 0, text: 'On the road', font: 'caveat', sizePt: 48, color: '#fdf6e3', align: 'center', role: 'title' }

/** Cover (with a title), `n - 2` content pages over 10 days, back. */
function bookOf(n: number): Book {
  const b = newBook('Trip', 'Atish')
  const body = Array.from({ length: n - 2 }, (_, i) => page('content', Math.floor(i / ((n - 2) / 10)) + 1, [
    { id: uid(), type: 'text', box: { x: 20, y: 20, w: 100, h: 10 }, rotation: 0, text: `p${i}`, font: 'caveat', sizePt: 12, color: '#222222', align: 'left' },
  ]))
  b.pages = [{ ...page('cover', undefined, [titleEl]), background: 'kraft' }, ...body, { ...page('back'), background: 'plain' }]
  b.crew = [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ben' }]
  return b
}

const round = (xs: number[]) => xs.map((v) => +v.toFixed(2))
const box = (r: { x: number; y: number; width: number; height: number }) => round([r.x, r.y, r.width, r.height])

describe('insidePages', () => {
  test('the first and last page become blank white pages; the rest are kept as they are', () => {
    const pages = bookOf(24).pages
    const inside = insidePages(pages)
    expect(inside).toHaveLength(24)
    for (const p of [inside[0], inside[23]]) {
      expect(p.elements).toEqual([])
      expect(p.paperColor).toBe('#ffffff')
    }
    for (let i = 1; i < 23; i++) expect(inside[i]).toBe(pages[i])
  })
})

describe('sheetGeometry', () => {
  test('softcover: the wrap is the bleed', () => {
    const g = sheetGeometry(newBook('T', 'A'), 7.2)
    expect(g.r).toBe(3)
    expect(g.sheetW).toBeCloseTo(3 + 203.2 + 7.2 + 203.2 + 3)
    expect(g.sheetH).toBeCloseTo(3 + 203.2 + 3)
    expect(g.front.x).toBeCloseTo(3 + 203.2 + 7.2)
    expect(g.back.x).toBe(3)
    expect(g.spine.x).toBeCloseTo(3 + 203.2)
    expect(g.trim.x).toBe(3)
    expect(g.trim.y).toBe(3)
    expect(g.trim.w).toBeCloseTo(413.6)
    expect(g.trim.h).toBeCloseTo(203.2)
  })

  test('hardcover: the wrap is the shop’s, even when narrower than the bleed', () => {
    const b = newBook('T', 'A')
    expect(sheetGeometry({ ...b, printShop: { binding: 'hardcover', wrapMm: 20 } }, 13).r).toBe(20)
    expect(sheetGeometry({ ...b, printShop: { binding: 'hardcover' } }, 13).r).toBe(20)
    expect(sheetGeometry({ ...b, printShop: { binding: 'hardcover', wrapMm: 1 } }, 13).r).toBe(1)
  })
})

describe('plannedFiles', () => {
  test('inside the book, without volumes, is exactly plannedCopies', () => {
    const b = bookOf(24)
    for (const s of [{ ...print, coverMode: 'same-pdf' as const }, { ...print, coverMode: 'same-pdf' as const, includePlainCopy: true }]) {
      const files = plannedFiles(b, s)
      expect(files.map((f) => f.fileName)).toEqual(plannedCopies(b, s).map((c) => c.fileName))
      expect(files.every((f) => f.part === 'book' && f.volume === null)).toBe(true)
    }
  })

  test('separate covers with two volumes: an inside and a cover file per volume per copy, all names unique', () => {
    const b = bookOf(48)
    const files = plannedFiles(b, { ...print, volumes: 2 })
    expect(files).toHaveLength(8)
    expect(new Set(files.map((f) => f.fileName.toLowerCase())).size).toBe(8)
    expect(files.map((f) => f.fileName)).toEqual([
      'Trip - Asha - Volume 1 - inside.pdf', 'Trip - Asha - Volume 1 - cover.pdf',
      'Trip - Asha - Volume 2 - inside.pdf', 'Trip - Asha - Volume 2 - cover.pdf',
      'Trip - Ben - Volume 1 - inside.pdf', 'Trip - Ben - Volume 1 - cover.pdf',
      'Trip - Ben - Volume 2 - inside.pdf', 'Trip - Ben - Volume 2 - cover.pdf',
    ])
    for (const f of files.filter((x) => x.member?.name === 'Asha' && x.part === 'cover')) {
      expect(f.pages).toHaveLength(2)
      const texts = f.pages[0].elements.flatMap((e) => (e.type === 'text' ? [e.text] : []))
      expect(texts).toContain("Asha's copy")
      expect(texts.some((t) => t.startsWith(`Volume ${f.volume}`))).toBe(true)
      expect(f.pages[1].kind).toBe('back')
    }
    const inside = files.filter((f) => f.part === 'inside')
    for (const f of inside) {
      expect(f.pages[0].elements).toEqual([])
      expect(f.pages.at(-1)!.paperColor).toBe('#ffffff')
    }
  })

  test('separate covers without volumes: no volume in the name', () => {
    const files = plannedFiles(bookOf(24), { ...print, perPerson: false })
    expect(files.map((f) => [f.fileName, f.part, f.volume])).toEqual([['Trip - inside.pdf', 'inside', null], ['Trip - cover.pdf', 'cover', null]])
  })

  test('two friends with the same name keep the (k) before the volume and part', () => {
    const b = { ...bookOf(48), crew: [{ id: 'a', name: 'Sam' }, { id: 'b', name: 'Sam' }] }
    const names = plannedFiles(b, { ...print, volumes: 2 }).map((f) => f.fileName)
    expect(names).toContain('Trip - Sam (2) - Volume 2 - cover.pdf')
    expect(new Set(names).size).toBe(8)
  })
})

/** The sheet's own content stream (the panels are form XObjects drawn from it). */
function sheetStream(pdf: PDFDocument): string {
  const p = pdf.getPage(0)
  return p.node.normalizedEntries().Contents.asArray().map((ref) => {
    const s = pdf.context.lookup(ref)
    return Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : (s as PDFContentStream).getUnencodedContents()).toString('latin1')
  }).join('\n')
}

describe('buildCoverPdf', () => {
  async function cover(book: Book, inside: number) {
    const events: TraceEvent[] = []
    const bytes = await buildCoverPdf(book, print, deps((e) => events.push(e)), book.pages[0], book.pages.at(-1)!, inside, null, null, {})
    return { pdf: await PDFDocument.load(bytes), events }
  }

  test('one wide page: MediaBox and BleedBox the whole sheet, TrimBox the trim, title on the spine', async () => {
    const book = bookOf(24)
    const { pdf, events } = await cover(book, 120)
    expect(pdf.getPageCount()).toBe(1)
    const geo = sheetGeometry(book, 8.4) // softcover, 120 pages: 120 / 17.48 + 1.524 = 8.4 mm
    const pg = pdf.getPage(0)
    expect(box(pg.getMediaBox())).toEqual(round([0, 0, mmToPt(geo.sheetW), mmToPt(geo.sheetH)]))
    expect(box(pg.getBleedBox())).toEqual(box(pg.getMediaBox()))
    expect(box(pg.getTrimBox())).toEqual(round([mmToPt(geo.trim.x), mmToPt(geo.sheetH - geo.trim.y - geo.trim.h), mmToPt(geo.trim.w), mmToPt(geo.trim.h)]))
    expect(events.filter((e) => e.type === 'text' && e.text === 'Trip')).toHaveLength(1)
  })

  test('the spine title is turned clockwise, so it reads top to bottom', async () => {
    const { pdf } = await cover(bookOf(24), 120)
    // inFrame's rotation matrix for +90° (clockwise on screen): cos ≈ 0, sin = -1 → "c -1 1 c" (x axis points down the page).
    expect(sheetStream(pdf)).toMatch(/\n\S+ -1 1 \S+ 0 0 cm\n/)
  })

  test('a long title in the widest title fonts is drawn as one line, cut before the volume number', async () => {
    for (const theme of ['minimal', 'vintage'] as const) {
      const book: Book = { ...bookOf(24), theme, title: 'WWM MWW '.repeat(30).trim() }
      const events: TraceEvent[] = []
      const bytes = await buildCoverPdf(book, print, deps((e) => events.push(e)), book.pages[0], book.pages.at(-1)!, 120, 2, null, {})
      const stream = sheetStream(await PDFDocument.load(bytes))
      // Everything after the spine's rotation is the spine title: one filled path per line.
      const spine = stream.slice(stream.search(/\n\S+ -1 1 \S+ 0 0 cm\n/))
      expect(spine.match(/\nf\n/g), theme).toHaveLength(1)
      const line = events.filter((e) => e.type === 'text').at(-1)!.text!
      expect(line.endsWith('… · 2'), theme).toBe(true)
    }
  })

  test('the document title matches the inside file: the book title, plus the friend\'s name on their copy', async () => {
    const book = bookOf(24)
    const titleOf = async (member: Book['crew'][number] | null) =>
      (await PDFDocument.load(await buildCoverPdf(book, print, deps(), book.pages[0], book.pages.at(-1)!, 120, null, member, {}))).getTitle()
    expect(await titleOf(null)).toBe('Trip')
    expect(await titleOf(book.crew[0])).toBe('Trip - Asha')
  })

  test('an untitled book has "Travel Book" on its spine', async () => {
    const book: Book = { ...bookOf(24), title: '' }
    const events: TraceEvent[] = []
    await buildCoverPdf(book, print, deps((e) => events.push(e)), book.pages[0], book.pages.at(-1)!, 120, 2, null, {})
    expect(events.filter((e) => e.type === 'text').at(-1)!.text).toBe('Travel Book · 2')
  })

  test('80 inside pages: no spine title', async () => {
    const { events } = await cover(bookOf(24), 80)
    expect(events.filter((e) => e.type === 'text' && e.text === 'Trip')).toHaveLength(0)
  })

  test('a hardcover wrap narrower than the bleed sets the sheet size', async () => {
    const book: Book = { ...bookOf(24), printShop: { binding: 'hardcover', wrapMm: 1 } }
    const { pdf } = await cover(book, 120) // hardcover 85–140 pages: 13 mm
    expect(pdf.getPage(0).getMediaBox().width).toBeCloseTo(mmToPt(1 + 203.2 + 13 + 203.2 + 1), 2)
  })
})
