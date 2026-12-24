// The booklet's PDF read back with pdf.js: which page landed where, which way up, and what is at the fold.
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import sharp from 'sharp'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { newBook, uid, type Book, type Element, type FontId, type Page } from '../../src/core/model'
import { bookletFiles, bookletPages, MARGIN_MM, PAPERS, placePage, type BookletSettings } from '../../src/core/pdf/booklet'
import { buildBookletPdf, exportBooklets, exportBookletTest } from '../../src/core/pdf/bookletPdf'
import { bookletTest } from '../../src/core/pdf/bookletTest'
import { buildPdf, type ExportDeps, type TraceEvent } from '../../src/core/pdf/export'
import { mmToPt } from '../../src/core/units'
import { print, readingOrder, upright, type Drawn, type Printer } from './foldSheets'
import { readPdf, type ReadPage } from './readSheets'

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const kalam = buf('public/fonts/Kalam-Regular.ttf'), nunito = buf('public/fonts/Nunito-VariableFont_wght.ttf')
const fonts = Object.fromEntries((['caveat', 'kalam', 'special-elite', 'patrick-hand', 'shadows', 'amatic', 'playfair', 'nunito'] as FontId[]).map((f) => [f, f === 'nunito' ? nunito : kalam])) as Record<FontId, ArrayBuffer>
const deps = (more: Partial<ExportDeps> = {}): ExportDeps => ({ loadImage: async () => null, loadSticker: async () => null, fonts, ...more })
const settings: BookletSettings = { quality: 'print', perPerson: false, includePlainCopy: true, paper: 'A4', turn: 'short', stackAsItLies: false, booklets: 1 }

/** Page i has a paper colour of its own. */
const colour = (i: number) => `#${(0x100000 + i * 7).toString(16)}`
const page = (i: number, elements: Element[] = []): Page => ({ id: uid(), kind: i ? 'content' : 'cover', background: 'plain', paperColor: colour(i), elements })
function bookOf(n: number, trim = { w: 203.2, h: 203.2 }): Book {
  const b = newBook('Trip', 'Atish')
  b.trim = { ...trim, preset: 'custom' }
  b.pages = Array.from({ length: n }, (_, i) => page(i))
  return b
}
const build = (book: Book, s: BookletSettings, d = deps()) => {
  const [pages] = bookletPages(book, null)
  return Promise.all(bookletFiles(pages, s, null, () => '').map((f) => buildBookletPdf(book, s, d, f)))
}

/** Both halves of a side as they lie on it, by the colour of their paper. */
function halves(p: ReadPage): { index: number; upright: boolean; clip: [number, number, number, number] }[] {
  return p.fills.flatMap((f) => (/^#1[0-9a-f]{5}$/.test(f.color) && f.clip ? [{ index: (parseInt(f.color.slice(1), 16) - 0x100000) / 7, upright: f.upright, clip: f.clip }] : [])).sort((a, b) => a.clip[0] - b.clip[0])
}
/** What foldSheets prints, from what is really in the PDF. */
function asDrawn(p: ReadPage): Drawn {
  const [l, r] = halves(p)
  expect(l.upright).toBe(r.upright)
  return l.upright ? { left: l.index, right: r.index, turned: false } : { left: r.index, right: l.index, turned: true }
}

describe('buildBookletPdf', () => {
  test.each<[string, BookletSettings['turn'], boolean, Printer]>([
    ['short edge', 'short', false, 'flips-short'], ['long edge', 'long', false, 'flips-long'], ['by hand', 'hand', false, 'hand-turned-over'], ['by hand, reversed', 'hand', true, 'hand-as-it-lies'],
  ])('%s: the printed and folded PDF reads in order, upright', async (_name, turn, stackAsItLies, printer) => {
    for (const n of [4, 8, 20, 64]) {
      const files = await build(bookOf(n), { ...settings, turn, stackAsItLies })
      const sheets = print(await Promise.all(files.map(async (f) => (await readPdf(f)).map(asDrawn))), printer)
      expect(readingOrder(sheets)).toEqual(Array.from({ length: n }, (_, i) => i))
      expect(upright(sheets)).toBe(true)
    }
  })

  test('pages meet at the fold, keep their shape, and leave the unprintable edge white', async () => {
    for (const paper of ['A4', 'Letter', 'A3', 'Tabloid'] as const) for (const trim of [{ w: 210, h: 297 }, { w: 297, h: 210 }, { w: 203.2, h: 203.2 }]) for (const turn of ['short', 'long'] as const) {
      const [bytes] = await build(bookOf(4, trim), { ...settings, paper, turn })
      const W = mmToPt(PAPERS[paper].w), H = mmToPt(PAPERS[paper].h), m = mmToPt(MARGIN_MM), at = placePage(trim, paper)
      for (const p of await readPdf(bytes)) {
        expect([p.w, p.h]).toEqual([expect.closeTo(W, 2), expect.closeTo(H, 2)])
        const [l, r] = halves(p)
        for (const { clip } of [l, r]) {
          expect(clip[0]).toBeGreaterThan(m - 0.01); expect(clip[2]).toBeLessThan(W - m + 0.01)
          expect(clip[1]).toBeGreaterThan(m - 0.01); expect(clip[3]).toBeLessThan(H - m + 0.01)
          expect(clip[3] - clip[1]).toBeCloseTo(mmToPt(at.h), 1)
          expect((clip[1] + clip[3]) / 2).toBeCloseTo(H / 2, 1)
        }
        // No white between them, and never more than the 1 mm that goes under the other page.
        expect(l.clip[2] - r.clip[0]).toBeCloseTo(mmToPt(1), 1)
        expect(l.clip[0]).toBeCloseTo(W / 2 - mmToPt(at.w), 1)
        expect(r.clip[2]).toBeCloseTo(W / 2 + mmToPt(at.w), 1)
      }
    }
  })

  test('without bleed there is nothing to put under the fold: the pages just touch', async () => {
    const [bytes] = await build({ ...bookOf(4), bleed: 0 }, settings)
    const [l, r] = halves((await readPdf(bytes))[1])
    expect(l.clip[2]).toBeCloseTo(r.clip[0], 1)
  })

  test('the PDF asks for both sides over the right edge, at actual size', async () => {
    const wish = async (turn: BookletSettings['turn']) => (await PDFDocument.load((await build(bookOf(4), { ...settings, turn }))[0])).catalog.getViewerPreferences()
    expect((await wish('short'))?.getDuplex()).toBe('DuplexFlipShortEdge')
    expect((await wish('long'))?.getDuplex()).toBe('DuplexFlipLongEdge')
    expect((await wish('hand'))?.getDuplex()).toBe('Simplex')
    expect((await wish('short'))?.getPrintScaling()).toBe('None')
  })
})

describe('photos', () => {
  let jpeg: Uint8Array
  beforeAll(async () => { jpeg = new Uint8Array(await sharp({ create: { width: 40, height: 20, channels: 3, background: '#888' } }).jpeg().toBuffer()) })
  const photo = (box: { x: number; y: number; w: number; h: number }, more: object = {}): Element => ({ id: uid(), type: 'photo', box, rotation: 0, photoId: 'p', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none', ...more })
  const withPhoto = (b: Book): Book => ({ ...b, photos: [{ id: 'p', relPath: 'a/p.jpg', name: 'p.jpg', size: 1, mtime: 0, w: 40, h: 20 } as unknown as Book['photos'][number]] })

  test('a panorama crosses the fold in one piece, on whatever sheet it is', async () => {
    const b = withPhoto(bookOf(12)), W = b.trim.w, bleed = b.bleed
    for (const i of [3, 5, 9]) for (const [j, half] of [[i, 'left'], [i + 1, 'right']] as const)
      b.pages[j].elements.push(photo({ x: half === 'left' ? -bleed : -W - bleed, y: 20, w: 2 * W + 2 * bleed, h: 100 }, { panorama: { id: `q${i}`, half } }))
    // Pages 4 and 5, 6 and 7, 10 and 11 of 12 face each other in the book; only 6 and 7 lie side by side on one sheet.
    for (const turn of ['short', 'long'] as const) {
      const [bytes] = await build(b, { ...settings, turn }, deps({ loadImage: async () => jpeg }))
      const sides = await readPdf(bytes)
      const middle = sides[5]
      expect(middle.images).toHaveLength(2)
      const [one, two] = middle.images
      for (const k of ['x0', 'x1', 'y0', 'y1'] as const) expect(one[k]).toBeCloseTo(two[k], 1) // the same picture in the same place, cut at the fold
      // The others: each half runs to the fold of its own sheet.
      for (const [n, s] of sides.entries()) for (const im of s.images) {
        const fold = s.w / 2
        expect(im.x0 < fold && im.x1 > fold, `side ${n}`).toBe(true)
      }
    }
  })

  test('photos are made for the size on paper, by the quality chosen, and are in the file once', async () => {
    const b = withPhoto(bookOf(8))
    for (const i of [1, 2, 5]) b.pages[i].elements.push(photo({ x: 0, y: 0, w: 127, h: 63.5 }))
    const loadImage = vi.fn(async () => jpeg)
    for (const [quality, dpi] of [['print', 300], ['screen', 150]] as const) {
      loadImage.mockClear()
      const [bytes] = await build(b, { ...settings, quality }, deps({ loadImage }))
      expect(loadImage).toHaveBeenCalledTimes(1)
      const px = (loadImage.mock.calls[0] as unknown as [string, unknown, { w: number }])[2].w
      expect(px).toBeCloseTo((127 * placePage(b.trim, 'A4').scale * dpi) / 25.4, -1)
      const pdf = await PDFDocument.load(bytes)
      const streams = pdf.context.enumerateIndirectObjects().flatMap(([, o]) => (o instanceof PDFRawStream ? [o.dict.get(PDFName.of('Subtype'))?.toString() ?? 'contents'] : []))
      expect(streams.filter((s) => s === '/Image')).toHaveLength(1)
      expect(streams.filter((s) => s === '/Form')).toHaveLength(8)
      expect(streams.filter((s) => s === 'contents')).toHaveLength(4) // the four sides': no page is in the file twice
    }
  })

  test('takes no more photo memory than the ordinary PDF', async () => {
    const b = withPhoto(bookOf(8, { w: 210, h: 297 }))
    b.pages[2].elements.push(photo({ x: 0, y: 0, w: 210, h: 297 }))
    const asked: number[] = []
    const d = deps({ loadImage: async (_id, _c, px) => { asked.push(px.w * px.h); return jpeg } })
    await buildPdf(b, { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }, d, null)
    await build(b, settings, d)
    expect(asked[1]).toBeLessThan(asked[0] / 2)
  })
})

describe('exportBooklets', () => {
  const crewBook = () => { const b = bookOf(48); b.crew = [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ben' }]; return b }

  test('a zip of every copy, with progress by book page', async () => {
    const seen: string[] = [], download = vi.fn()
    const r = await exportBooklets(crewBook(), { ...settings, perPerson: true, turn: 'hand' }, deps(), null, (p) => seen.push(`${p.copy}/${p.copies} ${p.done}/${p.total}`), { download })
    expect(r.files.map((f) => [f.name, f.pages])).toEqual(['Trip - Asha', 'Trip - Ben', 'Trip'].flatMap((t) => [[`${t} - booklet 1 fronts.pdf`, 12], [`${t} - booklet 2 backs.pdf`, 12]]))
    expect(seen[0]).toBe('0/6 0/144')
    expect(seen.at(-1)).toBe('5/6 144/144')
    expect(download).toHaveBeenCalledWith('Trip - booklet.zip', expect.any(Blob))
  })

  test('one file is downloaded as it is; a folder that can be written to gets it', async () => {
    const download = vi.fn(), writeFile = vi.fn(async () => {})
    expect((await exportBooklets(bookOf(8), settings, deps(), null, () => {}, { download })).downloadName).toBe('Trip - booklet.pdf')
    const r = await exportBooklets(bookOf(8), settings, deps(), { name: 't', canWrite: true, writeFile } as never, () => {})
    expect(r.target).toBe('folder')
    expect(writeFile).toHaveBeenCalledWith('exports/Trip - booklet.pdf', expect.any(Blob))
  })

  test('cancelled half-way: nothing is downloaded, and what was held is given back', async () => {
    const stop = new AbortController(), download = vi.fn(), dispose = vi.fn()
    await expect(exportBooklets(bookOf(40), settings, deps({ dispose }), null, (p) => { if (p.done === 7) stop.abort() }, { signal: stop.signal, download })).rejects.toThrow('Export cancelled')
    expect(download).not.toHaveBeenCalled()
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  test('missing photos are drawn as such and reported', async () => {
    const b = bookOf(4)
    b.photos = [{ id: 'p', relPath: 'a/p.jpg' } as unknown as Book['photos'][number]]
    b.pages[1].elements.push({ id: 'e', type: 'photo', box: { x: 0, y: 0, w: 50, h: 50 }, rotation: 0, photoId: 'p', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none' })
    expect((await exportBooklets(b, settings, deps(), null, () => {}, { download: () => {} })).missing).toEqual(['a/p.jpg'])
  })
})

describe('fronts and backs in a folder', () => {
  const byHand = { ...settings, turn: 'hand' as const }
  const folder = (fail?: string) => { const files = new Map([['exports/Trip - booklet 1 fronts.pdf', 'old'], ['exports/Trip - booklet 2 backs.pdf', 'old']])
    return { files, folder: { name: 't', canWrite: true, writeFile: async (n: string) => { if (fail && n.includes(fail)) throw new Error('no room'); files.set(n, 'new') } } as never } }

  test('cancelled while the backs are made: the old pair stays', async () => {
    for (const at of [3, 8, 9, 15, 16]) {
      const stop = new AbortController(), f = folder()
      await expect(exportBooklets(bookOf(16), byHand, deps(), f.folder, (p) => { if (p.done === at) stop.abort() }, { signal: stop.signal })).rejects.toThrow('Export cancelled')
      expect([...f.files.values()], `${at}`).toEqual(['old', 'old'])
    }
    const f = folder()
    await exportBooklets(bookOf(16), byHand, deps(), f.folder, () => {})
    expect([...f.files.values()]).toEqual(['new', 'new'])
  })

  test('when only the backs can not be written, it says that the fronts are new', async () => {
    await expect(exportBooklets(bookOf(8), byHand, deps(), folder('2 backs').folder, () => {})).rejects.toThrow("“Trip - booklet 1 fronts.pdf” is new, but “Trip - booklet 2 backs.pdf” could not be written. Don't print them together: make them again. (no room)")
    await expect(exportBooklets(bookOf(8), byHand, deps(), folder('1 fronts').folder, () => {})).rejects.toThrow(/^no room$/)
  })
})

describe('the test sheet', () => {
  const texts = (s: Partial<BookletSettings>) => { const t = bookletTest(bookOf(8), { ...settings, ...s }); return t.files[0].pages.map((p) => p.elements.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join(' | ')) }

  test('is one sheet with 1 to 4 for both sides, two sheets by hand', async () => {
    const trace: TraceEvent[] = []
    const one = await exportBookletTest(bookOf(8), settings, deps({ trace: (e) => trace.push(e) }), null, () => {}, { download: () => {} })
    expect(one.files.map((f) => [f.name, f.pages])).toEqual([['Trip - booklet test.pdf', 2]])
    for (const n of ['1', '2', '3', '4', 'Fold here']) expect(trace.filter((e) => e.text === n)).toHaveLength(1)
    const two = await exportBookletTest(bookOf(8), { ...settings, turn: 'hand' }, deps(), null, () => {}, { download: () => {} })
    expect(two.files.map((f) => [f.name, f.pages])).toEqual([['Trip - booklet test 1 fronts.pdf', 2], ['Trip - booklet test 2 backs.pdf', 2]])
  })

  test('names the other choice to take', () => {
    expect(texts({ turn: 'short' })[1]).toContain('Choose “Both sides, flip on long edge”')
    expect(texts({ turn: 'long' })[1]).toContain('Choose “Both sides, flip on short edge”')
    expect(texts({})[3]).toContain('142\u00a0×\u00a0142\u00a0mm')
  })

  test('the frame is as large as the pages of the book, on the last page, and the fold has its line', async () => {
    for (const turn of ['short', 'long', 'hand'] as const) for (const [w, h] of [[210, 297], [297, 210], [203.2, 203.2]]) {
      const files: Uint8Array[] = []
      await exportBookletTest(bookOf(8, { w, h }), { ...settings, turn }, deps(), { name: 't', canWrite: true, writeFile: async (_n: string, f: Blob) => { files.push(new Uint8Array(await f.arrayBuffer())) } } as never, () => {})
      const [front] = await readPdf(files[0]), at = placePage({ w, h }, 'A4'), W = mmToPt(297), H = mmToPt(210)
      const frames = front.strokes.filter((r) => r.y1 - r.y0 > 1 && r.x1 - r.x0 > 1), lines = front.strokes.filter((r) => r.x1 - r.x0 < 0.01)
      expect(frames).toHaveLength(1)
      expect([frames[0].x0, frames[0].x1, frames[0].y0, frames[0].y1].map((v) => Math.round(v * 10))).toEqual([W / 2 - mmToPt(at.w), W / 2, H / 2 - mmToPt(at.h) / 2, H / 2 + mmToPt(at.h) / 2].map((v) => Math.round(v * 10)))
      expect(lines.map((l) => l.x0)).toEqual([expect.closeTo(W / 2, 1)])
    }
  })
})
