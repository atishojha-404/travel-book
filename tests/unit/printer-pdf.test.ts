// The printers' files read back: page boxes, counts, where the covers are, which side a page lies on, and what must not be there.
import { readFileSync } from 'node:fs'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import sharp from 'sharp'
import { unzipSync } from 'fflate'
import { beforeAll, describe, expect, test } from 'vitest'
import { newBook, uid, type Book, type Element, type ExportSettings, type FontId, type Page } from '../../src/core/model'
import { exportAll, type ExportDeps } from '../../src/core/pdf/export'
import { coverPlan, maxPrinterVolumes, plannedPrinterFiles, printerCounts, suggestedVolumes } from '../../src/core/pdf/printerFiles'
import { fitPage } from '../../src/core/pdf/fitPage'
import { buildPrinterPdf, exportForPrinter } from '../../src/core/pdf/printerPdf'
import { printerOf, setMeasure, setPrinter } from '../../src/core/printerChoice'
import { PRINTERS } from '../../src/core/printers'
import { mmToPt } from '../../src/core/units'
import { readPdf, type ReadPage } from './readSheets'

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const kalam = buf('public/fonts/Kalam-Regular.ttf')
const fonts = Object.fromEntries((['caveat', 'kalam', 'special-elite', 'patrick-hand', 'shadows', 'amatic', 'playfair', 'nunito'] as FontId[]).map((f) => [f, kalam])) as Record<FontId, ArrayBuffer>
const deps = (more: Partial<ExportDeps> = {}): ExportDeps => ({ loadImage: async () => null, loadSticker: async () => null, fonts, ...more })
const settings: ExportSettings = { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }

/** Page i has a paper colour of its own. */
const page = (i: number, kind: Page['kind'], elements: Element[] = []): Page => ({ id: `p${i}`, kind, background: 'plain', paperColor: `#${(0x100000 + i * 7).toString(16)}`, elements })
const indexOf = (p: ReadPage): number | null => { const c = p.fills[0]?.color; return /^#1[0-9a-f]{5}$/.test(c) ? (parseInt(c.slice(1), 16) - 0x100000) / 7 : null }
function bookOf(n: number, trim: { w: number; h: number }, id: string, kind?: string): Book {
  const b = newBook('Trip', 'Anita')
  b.trim = { w: trim.w, h: trim.h, preset: 'custom' }
  b.pages = Array.from({ length: n }, (_, i) => page(i, i === 0 ? 'cover' : i === n - 1 ? 'back' : 'content'))
  return setPrinter(id, kind)(b)
}
async function make(book: Book, s = settings, d = deps()) {
  const chosen = printerOf(book)!
  let count = 0
  const out: { file: ReturnType<typeof plannedPrinterFiles>[number]; bytes: Uint8Array }[] = []
  for (const file of plannedPrinterFiles(book, s, chosen)) {
    if (file.part !== 'cover') count = file.pages.length
    out.push({ file, bytes: await buildPrinterPdf(book, s, d, chosen, file, count) })
  }
  return out
}
const box = (r: { x: number; y: number; width: number; height: number }) => [r.x, r.y, r.width, r.height].map((v) => +(v * 25.4 / 72).toFixed(2))

/** What no printer here wants in a file. */
function nothingForbidden(pdf: PDFDocument) {
  for (const p of pdf.getPages()) expect(p.node.Annots()?.size() ?? 0).toBe(0)
  expect(pdf.catalog.has(PDFName.of('AcroForm'))).toBe(false)
  expect(pdf.catalog.has(PDFName.of('OpenAction'))).toBe(false)
  expect(pdf.context.trailerInfo.Encrypt).toBeUndefined()
  for (const [, o] of pdf.context.enumerateIndirectObjects()) {
    const d = o instanceof PDFRawStream ? o.dict : o instanceof PDFDict ? o : null
    const cs = d?.get(PDFName.of('ColorSpace'))
    expect(String(cs instanceof PDFArray ? cs.get(0) : cs)).not.toMatch(/CMYK|Separation|DeviceN/)
  }
}

describe.each(PRINTERS.flatMap((p) => p.kinds.map((k) => [p.name, k.label, p, k] as const)))('%s, %s', (_n, _l, printer, kind) => {
  test('in every size, over many page counts: boxes, count, covers, order and sides', { timeout: 120_000 }, async () => {
    const counts = [4, 8, 16, 20, 24, 28, 48, 100]
    for (const [k, trim] of kind.sizes.entries()) for (const n of k ? [8, 28] : counts) {
      const [main, cover] = await make(bookOf(n, trim, printer.id, kind.id))
      const pdf = await PDFDocument.load(main.bytes, { updateMetadata: false }), read = await readPdf(main.bytes)
      const total = pdf.getPageCount(), at = `${n} pages ${trim.label}`
      nothingForbidden(pdf)
      expect(total % 2, at).toBe(0)
      expect((total - kind.least) % printer.step, at).toBe(0)
      expect(total, at).toBeGreaterThanOrEqual(kind.least)
      expect(total, at).toBeLessThanOrEqual(kind.most)

      // In the file: the book's own pages in order, and each on the side it has in the book.
      const found = read.map(indexOf), own = found.filter((i) => i !== null)
      if (printer.covers === 'inside') {
        expect(own).toEqual(Array.from({ length: n }, (_, i) => i))
        expect([found[0], found[total - 1]]).toEqual([0, n - 1])
        // The file's page 2 is the book's first right-hand page, as page 1 of the inside: even indexes from there are left.
        found.forEach((i, j) => { if (i !== null && i > 0 && i < n - 1) expect((j - 1) % 2 === 0 ? 'right' : 'left', at).toBe(i % 2 === 0 ? 'right' : 'left') })
        expect(cover).toBeUndefined()
      } else {
        expect(own).toEqual(Array.from({ length: n - 2 }, (_, i) => i + 1))
        expect([read[0].fills[0].color, read[total - 1].fills[0].color]).toEqual(['#ffffff', '#ffffff'])
        found.forEach((i, j) => { if (i !== null) expect(j % 2, at).toBe(i % 2) })
      }

      pdf.getPages().forEach((p, j) => {
        const right = j % 2 === 0, b = printer.bleed
        const W = trim.w + b, H = trim.h + 2 * b // three sides, or none
        for (const r of [p.getMediaBox(), p.getCropBox(), p.getBleedBox()]) expect(box(r), at).toEqual([0, 0, +W.toFixed(2), +H.toFixed(2)])
        expect(box(p.getTrimBox()), at).toEqual([right ? 0 : b, b, +trim.w.toFixed(2), +trim.h.toFixed(2)])
      })
      if (cover) {
        const sheet = await PDFDocument.load(cover.bytes), plan = coverPlan(bookOf(n, trim, printer.id, kind.id), { printer, kind }, total)!
        nothingForbidden(sheet)
        expect(sheet.getPageCount()).toBe(1)
        expect(box(sheet.getPage(0).getMediaBox())).toEqual([0, 0, +(2 * trim.w + plan.spineMm + 20).toFixed(2), +(trim.h + 20).toFixed(2)])
        expect(box(sheet.getPage(0).getTrimBox())).toEqual([10, 10, +(2 * trim.w + plan.spineMm).toFixed(2), +trim.h.toFixed(2)])
        const [r] = await readPdf(cover.bytes), mid = r.w / 2
        const back = r.fills.find((f) => f.color === `#${(0x100000 + (n - 1) * 7).toString(16)}` && f.clip)!, front = r.fills.find((f) => f.color === '#100000' && f.clip)!
        expect(back.clip![2]).toBeLessThan(mid); expect(front.clip![0]).toBeGreaterThan(mid)
        // Their paper reaches the edges of the sheet.
        expect(back.clip![0]).toBeCloseTo(0, 1); expect(front.clip![2]).toBeCloseTo(r.w, 1); expect(front.clip![3]).toBeCloseTo(r.h, 1)
      }
    }
  })

  test('a book that is too long is split into volumes that fit', async () => {
    const b = bookOf(kind.most + 40, kind.sizes[0], printer.id, kind.id), chosen = printerOf(b)!
    expect(printerCounts(b, chosen)[0].pages).toBeGreaterThan(kind.most)
    const n = suggestedVolumes(b, chosen)
    expect(n).toBe(2)
    expect(maxPrinterVolumes(b)).toBeGreaterThan(n)
    const files = plannedPrinterFiles(b, { ...settings, volumes: n }, chosen).filter((f) => f.part !== 'cover')
    expect(files.map((f) => f.pages.length)).toEqual(printerCounts(b, chosen, n).map((c) => c.pages))
    for (const f of files) { expect(f.pages.length).toBeLessThanOrEqual(kind.most); expect(f.pages.length).toBeGreaterThanOrEqual(kind.least) }
  })
})

describe('photos', () => {
  let jpeg: Uint8Array
  beforeAll(async () => { jpeg = new Uint8Array(await sharp({ create: { width: 40, height: 20, channels: 3, background: '#888' } }).jpeg().toBuffer()) })
  const photo = (b: { x: number; y: number; w: number; h: number }, more: object = {}): Element => ({ id: uid(), type: 'photo', box: b, rotation: 0, photoId: 'p', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...more })
  const withPhoto = (b: Book): Book => ({ ...b, photos: [{ id: 'p', relPath: 'a/p.jpg', name: 'p.jpg', size: 1, mtime: 0, w: 40, h: 20 } as unknown as Book['photos'][number]] })
  const loads = () => deps({ loadImage: async () => jpeg })
  const A4 = { w: 210, h: 297 }

  test.each([[0], [3], [8]])('a panorama stays one picture on facing pages, with %d mm of bleed in the book', async (bleed) => {
    for (const p of PRINTERS) {
      const b = { ...withPhoto(bookOf(28, A4, p.id)), bleed }, W = A4.w
      for (const [j, half] of [[5, 'left'], [6, 'right']] as const)
        b.pages[j].elements.push(photo({ x: half === 'left' ? -bleed : -W - bleed, y: 20, w: 2 * W + 2 * bleed, h: 100 }, { panorama: { id: 'q', half } }))
      const [{ bytes }] = await make(b, settings, loads())
      const pages = await readPdf(bytes), at = pages.flatMap((x, i) => (x.images.length ? [i] : []))
      expect(at).toEqual(p.covers === 'inside' ? [6, 7] : [5, 6])
      const [l, r] = at.map((i) => pages[i]), shift = l.w
      // Put side by side, both halves are the same picture in the same place, and it reaches the outer edges.
      for (const k of ['x0', 'x1'] as const) expect(l.images[0][k]).toBeCloseTo(r.images[0][k] + shift, 1)
      expect(l.images[0].x0).toBeLessThan(0.01); expect(r.images[0].x1).toBeGreaterThan(r.w - 0.01)
    }
  })

  test('one that runs off the page reaches the edge of the file, even from a book without bleed; others stay put', async () => {
    const b = { ...withPhoto(bookOf(28, A4, 'whitewall')), bleed: 0 }
    b.pages[4].elements.push(photo({ x: 0, y: 0, w: 210, h: 150 }), photo({ x: 50, y: 200, w: 60, h: 40 }))
    b.pages[0].elements.push(photo({ x: 0, y: 0, w: 210, h: 297 }))
    const [inside, cover] = await make(b, settings, loads())
    const p = (await readPdf(inside.bytes))[4]
    const [full, small] = p.images
    expect(full.x1).toBeCloseTo(p.w, 1); expect(full.y1).toBeCloseTo(p.h, 1)
    expect(small.x0).toBeCloseTo(mmToPt(50), 1); expect(p.h - small.y1).toBeCloseTo(mmToPt(203), 1)
    const [sheet] = await readPdf(cover.bytes), [im] = sheet.images
    expect(im.x1).toBeCloseTo(sheet.w, 1); expect(im.y0).toBeLessThan(0.1); expect(im.y1).toBeGreaterThan(sheet.h - 0.1)
  })
})

test('fitPage: things keep their place about the middle; only an upright photo at the edge is carried on', () => {
  const b = { ...bookOf(8, { w: 200, h: 200 }, 'whitewall'), bleed: 3 }, to = { w: 206, h: 210, bleed: 10 }
  const el = (id: string, type: string, x: number, y: number, w: number, h: number, rotation = 0) => ({ id, type, box: { x, y, w, h }, rotation } as unknown as Element)
  const out = fitPage(page(0, 'cover', [el('t', 'text', 20, 30, 50, 10), el('full', 'photo', -3, -3, 206, 206), el('in', 'photo', 20, 30, 50, 40), el('tilted', 'photo', -5, -5, 100, 80, 4)]), b, to)
  const at = Object.fromEntries(out.elements.map((e) => [e.id, [e.box.x, e.box.y, e.box.w, e.box.h]]))
  expect(at).toEqual({ t: [23, 35, 50, 10], full: [-10, -10, 226, 230], in: [23, 35, 50, 40], tilted: [-2, 0, 100, 80] })
})

describe('WhiteWall’s cover', () => {
  const b0 = bookOf(28, { w: 205, h: 270 }, 'whitewall')
  test('has the typed spine and size; what stands on it keeps its distance from the middle of the panel', async () => {
    const jpeg = new Uint8Array(await sharp({ create: { width: 40, height: 20, channels: 3, background: '#888' } }).jpeg().toBuffer())
    const b = { ...setMeasure(28, { spineMm: 12, coverW: 450, coverH: 296 })(b0), photos: [{ id: 'p', relPath: 'a/p.jpg', name: 'p.jpg', size: 1, mtime: 0, w: 40, h: 20 } as unknown as Book['photos'][number]] }
    b.pages = b.pages.map((p, i) => (i ? p : { ...p, elements: [{ id: 'x', type: 'photo', box: { x: 82.5, y: 125, w: 40, h: 20 }, rotation: 0, photoId: 'p', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' }] }))
    const [, cover] = await make(b, settings, deps({ loadImage: async () => jpeg }))
    const p = (await PDFDocument.load(cover.bytes)).getPage(0)
    expect(box(p.getMediaBox())).toEqual([0, 0, 450, 296])
    // In the middle of a 205 x 270 page, so in the middle of the 209 x 276 panel.
    const [im] = (await readPdf(cover.bytes))[0].images
    expect((im.x0 + im.x1) / 2).toBeCloseTo(mmToPt(10 + 209 + 12 + 104.5), 1)
    expect((im.y0 + im.y1) / 2).toBeCloseTo(mmToPt(148), 1)
    expect(coverPlan(b, printerOf(b)!, 28)).toMatchObject({ typed: true, misfit: false, panel: { w: 209, h: 276, bleed: 10 } })
  })
  test('is a guess for another page count, and an impossible size is not used', () => {
    const b = setMeasure(28, { spineMm: 12, coverW: 900 })(b0), chosen = printerOf(b)!
    expect(coverPlan(b, chosen, 32)).toMatchObject({ typed: false })
    expect(coverPlan(b, chosen, 28)).toMatchObject({ typed: true, misfit: true, sheet: { w: 442, h: 290 } })
    expect(coverPlan({ ...b, trim: { w: 205, h: 260, preset: 'custom' } }, chosen, 28)).toMatchObject({ typed: false, misfit: false }) // typed for other pages
    expect(coverPlan(b, printerOf(setPrinter('prodigi')(b))!, 28)).toBeNull()
  })
})

describe('a whole export', () => {
  const crew = [{ id: 'a', name: 'Sita' }, { id: 'b', name: 'Ram' }]
  const filesOf = async (b: Book, s: ExportSettings, d = deps()) => {
    let out!: Blob
    const r = await exportForPrinter(b, s, d, null, () => {}, { download: (_, x) => { out = x } })
    const bytes = new Uint8Array(await out.arrayBuffer())
    return new Map(r.files.length === 1 ? [[r.files[0].name, bytes]] : Object.entries(unzipSync(bytes)))
  }
  test('gives each friend the pages of their own copy', async () => {
    const b = { ...bookOf(24, { w: 210, h: 297 }, 'prodigi'), crew: [{ id: 'a', name: 'Sita' }, { id: 'b', name: 'Ram' }] }
    b.pages[2].kind = 'dedication'
    const chosen = printerOf(b)!, planned = plannedPrinterFiles(b, { ...settings, perPerson: true }, chosen)
    const words = (i: number, p: number) => JSON.stringify(planned[i].pages[p].elements)
    expect(planned.map((f) => f.member?.name)).toEqual(['Sita', 'Ram', undefined])
    expect([words(0, 0), words(0, 3)].join()).toMatch(/Sita.*Sita/)
    expect([words(1, 0), words(1, 3)].join()).toMatch(/Ram.*Ram/)
    expect([words(2, 0), words(2, 3)].join()).not.toMatch(/Sita|Ram/)
    // And the files themselves: what is drawn on the cover and on the dedication page is another thing in each.
    const files = [...(await filesOf(b, { ...settings, perPerson: true })).values()]
    const drawn = await Promise.all(files.map(async (f) => { const p = await readPdf(f); return [p[0], p[3]].map((x) => JSON.stringify([x.fills, x.strokes])) }))
    for (const i of [0, 1]) expect(new Set(drawn.map((d) => d[i])).size).toBe(3)
  })
  test('gives each volume’s cover the spine typed for its own page count', async () => {
    const b0 = bookOf(336, { w: 205, h: 205 }, 'whitewall'), counts = printerCounts(b0, printerOf(b0)!, 2).map((c) => c.pages)
    expect(counts[0]).not.toBe(counts[1])
    const b = setMeasure(counts[1], { spineMm: 13 })(setMeasure(counts[0], { spineMm: 21 })(b0))
    const files = await filesOf(b, { ...settings, volumes: 2 })
    const widths = await Promise.all([1, 2].map(async (v) => box((await PDFDocument.load(files.get(`Trip - Volume ${v} - WhiteWall cover.pdf`)!)).getPage(0).getMediaBox())[2]))
    expect(widths).toEqual([410 + 21 + 20, 410 + 13 + 20])
  }, 60_000)
  test('has every copy and volume by name, in the printer’s order, with progress to the end', async () => {
    const b = { ...bookOf(64, { w: 205, h: 205 }, 'whitewall'), crew }
    const seen: string[] = [], bits: Blob[] = []
    let last = { done: 0, total: 1 }
    const r = await exportForPrinter(b, { ...settings, perPerson: true, volumes: 2 }, deps(), null, (p) => { seen.push(p.fileName); last = p }, { download: (_, blob) => bits.push(blob) })
    expect(r.files.map((f) => f.name)).toEqual(['Trip - Sita', 'Trip - Ram', 'Trip'].flatMap((n) => [1, 2].flatMap((v) => ['inside', 'cover'].map((p) => `${n} - Volume ${v} - WhiteWall ${p}.pdf`))))
    expect(r.downloadName).toBe('Trip - WhiteWall.zip')
    expect(last.done).toBe(last.total)
    expect(bits).toHaveLength(1)
  })
  test('is one file for a printer who wants the covers in it, and stops when cancelled', async () => {
    const b = bookOf(24, { w: 210, h: 297 }, 'prodigi')
    const r = await exportForPrinter(b, settings, deps(), null, () => {}, { download: () => {} })
    expect(r.files).toMatchObject([{ name: 'Trip - Prodigi.pdf', pages: 26 }])
    const ac = new AbortController(), made: string[] = []
    await expect(exportForPrinter(b, settings, deps(), null, (p) => { if (p.done === 5) ac.abort() }, { signal: ac.signal, download: (n) => made.push(n) })).rejects.toThrow('cancelled')
    expect(made).toEqual([])
  })
  test('a book without a back cover keeps its last page inside', async () => {
    const b = bookOf(24, { w: 210, h: 297 }, 'prodigi')
    b.pages[23].kind = 'content'
    const read = await readPdf((await make(b))[0].bytes), found = read.map(indexOf)
    expect(found).toContain(23)
    expect(found[found.length - 1]).toBeNull()
  })
  test('without a printer the usual export is made by the usual code, whatever was chosen before', async () => {
    const plain = bookOf(8, { w: 210, h: 297 }, 'prodigi')
    const run = async (b: Book) => { let out!: Blob; await exportAll(b, settings, deps(), null, () => {}, { download: (_, x) => { out = x } }); return PDFDocument.load(await out.arrayBuffer(), { updateMetadata: false }) }
    const [a, z] = [await run(setPrinter(null)(plain)), await run(setPrinter('home')(plain))]
    expect(a.getPageCount()).toBe(8)
    expect(box(a.getPage(0).getMediaBox())).toEqual([0, 0, 216, 303])
    expect(a.getPages().map((p) => box(p.getMediaBox()))).toEqual(z.getPages().map((p) => box(p.getMediaBox())))
    await expect(exportForPrinter(setPrinter(null)(plain), settings, deps(), null, () => {})).rejects.toThrow('No printer')
  })
})
