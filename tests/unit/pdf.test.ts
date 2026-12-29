import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFPage, PDFRawStream, decodePDFRawStream, rgb, type PDFContentStream } from 'pdf-lib'
import sharp from 'sharp'
import { describe, expect, test, vi } from 'vitest'
import { layoutDedicationPage } from '../../src/core/layout/diary'
import { routeMapPage } from '../../src/core/layout/routeMap'
import type { MediaItem } from '../../src/core/media'
import { strokePath } from '../../src/core/doodle'
import { PATTERN_IDS, newBook, type Book, type DoodleEl, type Element, type ExportSettings, type FontId, type Page, type PieceEl } from '../../src/core/model'
import { drawBackground, drawElement, newAssetCache, type DrawContext } from '../../src/core/pdf/draw'
import { buildPdf, exportAll, fileNameFor, plannedCopies, type ExportDeps, type TraceEvent } from '../../src/core/pdf/export'
import { paperSpec } from '../../src/core/paper'
import { patternShapes } from '../../src/core/pattern'
import { PIECE_SIZE, pieceParts, type Part } from '../../src/core/pieces'
import { fitSlot } from '../../src/core/pieceText'
import { parseProject } from '../../src/core/serialize'
import { planImage } from '../../src/core/pdf/image'
import { mmToPt, pxForMm } from '../../src/core/units'
import { FILM, INK_BLUE, PHOTO_MISSING_BG, POLAROID_CAPTION_MM, POLAROID_CARD, POLAROID_INSET, filmHoles } from '../../src/core/style'
import { FONT_SCALE } from '../../src/core/styles'
import { layoutText } from '../../src/core/pdf/text'
import type { TripFolder } from '../../src/platform/folder'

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
const print: ExportSettings = { quality: 'print', coverMode: 'same-pdf', perPerson: true, includePlainCopy: true }
const screen: ExportSettings = { ...print, quality: 'screen' }

const full = { x: 0, y: 0, w: 1, h: 1 }
const photo = (id: string, photoId: string, box: Element['box'], extra: Partial<Extract<Element, { type: 'photo' }>> = {}): Element =>
  ({ id, type: 'photo', box, rotation: 0, photoId, crop: full, frame: 'none', ...extra })

/** Cover, dedication placeholder (plus a user sticker), a busy content page and the back: 4 pages. */
function sampleBook(): Book {
  const b = newBook('Langtang 2024', 'Anita')
  b.photos = [
    { id: 'p1', relPath: 'IMG_0001.JPG', size: 1, takenAt: null },
    { id: 'p2', relPath: 'IMG_0002.JPG', size: 1, takenAt: null },
    { id: 'gone', relPath: 'RAW_0007.DNG', size: 1, takenAt: null },
  ]
  b.crew = [{ id: 'c1', name: 'Sita', note: 'धन्यवाद for the long walks' }, { id: 'c2', name: 'Ram' }, { id: 'c3', name: 'Ben/Jr?' }]
  b.userStickers = [{ id: 'u1', relPath: 'stickers/u1.png' }]
  const ded = layoutDedicationPage(b, null)
  ded.elements.push({ id: 'heart', type: 'sticker', box: { x: 90, y: 150, w: 20, h: 20 }, rotation: 10, stickerId: 'user:u1' })
  const cover: Page = { id: 'cover', kind: 'cover', background: 'kraft', elements: [
    { id: 't', type: 'text', box: { x: 20, y: 20, w: 160, h: 25 }, rotation: 0, text: 'Langtang 2024', font: 'caveat', sizePt: 48, color: '#fdf6e3', align: 'center', role: 'title' },
    photo('hero', 'p1', { x: 30, y: 60, w: 140, h: 105 }, { role: 'cover-hero', rotation: -2 }),
  ] }
  const content: Page = { id: 'c', kind: 'content', background: 'lined', elements: [
    photo('pol', 'p1', { x: 20, y: 20, w: 56, h: 67.2 }, { frame: 'polaroid', caption: 'Kyanjin Gompa', rotation: 3 }),
    photo('wide', 'p2', { x: 90, y: 20, w: 50, h: 40 }),
    photo('lost', 'gone', { x: 20, y: 110, w: 60, h: 45 }),
    { id: 'tape', type: 'tape', box: { x: 30, y: 15, w: 30, h: 8 }, rotation: -6, color: '#f4d03f' },
    { id: 'stamp', type: 'stamp', box: { x: 120, y: 120, w: 36, h: 16 }, rotation: -4, lines: ['VISITED', '2024'], color: '#a23b2a' },
    { id: 'mtn', type: 'sticker', box: { x: 150, y: 70, w: 20, h: 20 }, rotation: 0, stickerId: 'tw:1f3d4' },
    { id: 'note', type: 'text', box: { x: 90, y: 160, w: 90, h: 20 }, rotation: 0, text: 'नमस्ते from the valley', font: 'caveat', sizePt: 18, color: '#2b3a67', align: 'left' },
  ] }
  const back: Page = { id: 'back', kind: 'back', background: 'plain', elements: [] }
  b.pages = [cover, ded, content, back]
  return b
}

let png: Uint8Array | null = null
async function pngBytes() {
  png ??= new Uint8Array(await sharp({ create: { width: 64, height: 64, channels: 4, background: '#e33' } }).png().toBuffer())
  return png
}

function fakeDeps(trace?: (e: TraceEvent) => void) {
  const loadImage = vi.fn(async (photoId: string, _crop: unknown, px: { w: number; h: number }, _q: number, _filter?: string, _brighten?: boolean) =>
    photoId === 'gone' ? null : new Uint8Array(await sharp({ create: { width: px.w, height: px.h, channels: 3, background: '#4a7' } }).jpeg().toBuffer()))
  const loadSticker = vi.fn(async (id: string) => id.startsWith('tw:')
    ? { kind: 'svg' as const, text: readFileSync(`public/stickers/${id.slice(3)}.svg`, 'utf8') }
    : { kind: 'png' as const, bytes: await pngBytes() })
  const deps: ExportDeps = { loadImage, loadSticker, fonts, trace }
  return { deps, loadImage, loadSticker }
}

/** Pixel sizes of every image XObject in the file. */
function images(pdf: PDFDocument): { w: number; h: number }[] {
  const out: { w: number; h: number }[] = []
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFRawStream ? obj.dict : obj instanceof PDFDict ? obj : null
    if (dict?.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue
    const n = (k: string) => (dict.lookup(PDFName.of(k)) as PDFNumber).asNumber()
    if (dict.get(PDFName.of('SMask')) !== undefined || dict.get(PDFName.of('ColorSpace')) !== PDFName.of('DeviceGray')) out.push({ w: n('Width'), h: n('Height') })
  }
  return out
}

describe('buildPdf', () => {
  test('page size is trim + bleed on every side, with TrimBox and BleedBox set', async () => {
    const pdf = await PDFDocument.load(await buildPdf(sampleBook(), print, fakeDeps().deps, null))
    for (const page of pdf.getPages()) {
      const { width, height } = page.getSize()
      expect(width).toBeCloseTo(mmToPt(203.2 + 6))
      expect(height).toBeCloseTo(mmToPt(203.2 + 6))
      const trim = page.getTrimBox(), bleed = page.getBleedBox(), media = page.getMediaBox()
      expect([trim.x, trim.y, trim.width, trim.height].map((v) => +v.toFixed(3))).toEqual([mmToPt(3), mmToPt(3), mmToPt(203.2), mmToPt(203.2)].map((v) => +v.toFixed(3)))
      expect(bleed).toEqual(media)
      expect([media.x, media.y]).toEqual([0, 0])
    }
  })

  test('page count is padded to a multiple of 4 (blank pages before the back)', async () => {
    const b = sampleBook()
    b.pages.splice(2, 0, { id: 'x', kind: 'content', background: 'lined', elements: [] })
    const pdf = await PDFDocument.load(await buildPdf(b, print, fakeDeps().deps, null))
    expect(pdf.getPageCount()).toBe(8)
    expect((await PDFDocument.load(await buildPdf(sampleBook(), print, fakeDeps().deps, null))).getPageCount()).toBe(4)
  })

  test('requests each photo at 300 dpi (print) or 150 dpi (screen) of its printed window', async () => {
    const f = fakeDeps()
    await buildPdf(sampleBook(), print, f.deps, null)
    const req = (id: string) => f.loadImage.mock.calls.find((c) => c[0] === id && c[2].w < 1000)?.[2]
    expect(req('p2')).toEqual({ w: 591, h: 472 }) // 50 × 40 mm
    // Polaroid: the picture window is the card minus 3 mm sides/top and the 12 mm caption strip.
    expect(f.loadImage.mock.calls.find((c) => c[0] === 'p1' && c[2].w === 591)?.[2]).toEqual({ w: 591, h: Math.round((67.2 - 15) / 25.4 * 300) })
    expect(f.loadImage.mock.calls.every((c) => c[3] === 0.92)).toBe(true)

    const s = fakeDeps()
    await buildPdf(sampleBook(), screen, s.deps, null)
    expect(s.loadImage.mock.calls.find((c) => c[0] === 'p2')?.[2]).toEqual({ w: 295, h: 236 })
    expect(s.loadImage.mock.calls.every((c) => c[3] === 0.8)).toBe(true)
  })

  test('embeds one image per placed photo, no larger than its window at the export dpi', async () => {
    const f = fakeDeps()
    const pdf = await PDFDocument.load(await buildPdf(sampleBook(), print, f.deps, null))
    const imgs = images(pdf)
    const requested = f.loadImage.mock.calls.filter((c) => c[0] !== 'gone').map((c) => c[2])
    // 3 placed photos that exist + the user's PNG sticker (the Twemoji sticker is vector).
    expect(imgs).toHaveLength(4)
    const photos = imgs.filter((i) => i.w !== 64)
    expect(photos).toHaveLength(3)
    for (const i of photos) expect(requested).toContainEqual(i)
    const maxPx = (mm: number) => Math.round(mm / 25.4 * 300)
    for (const i of photos) expect(i.w).toBeLessThanOrEqual(maxPx(140))
  })

  test('draws a missing photo as a "Photo missing" box and reports it', async () => {
    const events: TraceEvent[] = []
    const f = fakeDeps((e) => events.push(e))
    const missing: string[] = []
    await buildPdf(sampleBook(), print, { ...f.deps, onMissing: (id) => missing.push(id) }, null)
    expect(missing).toEqual(['gone'])
    expect(events).toContainEqual({ page: 2, type: 'text', text: 'Photo missing' })
  })

  test('the dedication page names the recipient; the plain copy says it belongs to the crew', async () => {
    const book = sampleBook()
    const run = async (who: Book['crew'][number] | null) => {
      const events: TraceEvent[] = []
      const bytes = await buildPdf(book, print, fakeDeps((e) => events.push(e)).deps, who)
      return { events: events.filter((e) => e.page === 1), pdf: await PDFDocument.load(bytes) }
    }
    const sita = await run(book.crew[0])
    const texts = sita.events.filter((e) => e.type === 'text').map((e) => e.text)
    expect(texts).toContain('This copy belongs to')
    expect(texts).toContain('Sita')
    expect(texts).toContain('धन्यवाद for the long walks')
    expect(texts).not.toContain('This book belongs to the crew')
    expect(sita.events).toContainEqual({ page: 1, type: 'sticker', id: 'user:u1' }) // the user's sticker is kept
    expect(sita.pdf.getTitle()).toBe('Langtang 2024 - Sita')

    const plain = await run(null)
    expect(plain.events.filter((e) => e.type === 'text').map((e) => e.text)).toContain('This book belongs to the crew')
    expect(plain.events).toContainEqual({ page: 1, type: 'sticker', id: 'user:u1' })
    expect(plain.pdf.getTitle()).toBe('Langtang 2024')
  })

  test('a friend\'s copy draws their cover photo and name', async () => {
    const book = { ...sampleBook(), crew: [{ id: 'a', name: 'Asha', coverPhotoId: 'p2' }] }
    const run = async (who: Book['crew'][number] | null) => {
      const events: TraceEvent[] = []
      const f = fakeDeps((e) => events.push(e))
      await buildPdf(book, print, f.deps, who)
      return { events, first: f.loadImage.mock.calls[0][0] } // page 0 is drawn first
    }
    const asha = await run(book.crew[0])
    expect(asha.first).toBe('p2')
    expect(asha.events).toContainEqual({ page: 0, type: 'text', text: "Asha's copy" })

    const plain = await run(null)
    expect(plain.first).toBe('p1')
    expect(plain.events.some((e) => e.type === 'text' && e.text?.includes("'s copy"))).toBe(false)
  })

  test('draws the Twemoji sticker as vector paths, not an image', async () => {
    const events: TraceEvent[] = []
    const f = fakeDeps((e) => events.push(e))
    await buildPdf(sampleBook(), print, f.deps, null)
    expect(events).toContainEqual({ page: 2, type: 'sticker', id: 'tw:1f3d4', vector: true })
  })
})

describe('route map', () => {
  test('a route map page prints its doodles', async () => {
    const KM_LAT = 1 / 111.195
    const gps = (id: string, day: number, h: number, lat: number): MediaItem => ({
      id, relPath: `${id}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-0${day}T${h}:00:00`, camera: null,
      orientation: 1, width: 400, height: 300, gps: [27.7 + lat * KM_LAT, 85.3],
    })
    const items = [gps('a', 1, 10, 0), gps('b', 1, 11, 1), gps('c', 2, 10, 2), gps('d', 2, 11, 3), gps('e', 3, 10, 4)]
    const book = { ...sampleBook(), picks: items.map((i) => i.id) }
    book.pages = [...book.pages]
    book.pages[2] = routeMapPage(book, items, 'right')
    const events: TraceEvent[] = []
    await buildPdf(book, print, fakeDeps((e) => events.push(e)).deps, null)
    const onPage = events.filter((e) => e.page === 2)
    // 3 day lines + 3 dots + north arrow + scale bar
    expect(onPage.filter((e) => e.type === 'doodle')).toHaveLength(3 + 3 + 2)
    const stickers = onPage.filter((e) => e.type === 'sticker').map((e) => e.id)
    expect(stickers).toEqual(['tw:1f4cd', 'tw:1f3c1'])
  })
})

describe('planImage', () => {
  test('never upscales beyond the source pixels in the visible part of the photo', () => {
    // 1000×800 photo, full crop, shown in a 4:3 window wanting 3000×2250 px: only 1000×750 exist.
    const p = planImage({ x: 0, y: 0, w: 1, h: 1 }, { w: 1000, h: 800 }, { w: 3000, h: 2250 })
    expect(p.src).toEqual({ x: 0, y: 25, w: 1000, h: 750 })
    expect(p.out).toEqual({ w: 1000, h: 750 })
  })
  test('downsamples to the target when the source is larger', () => {
    const p = planImage({ x: 0.5, y: 0, w: 0.5, h: 1 }, { w: 6000, h: 4000 }, { w: 591, h: 787 })
    expect(p.out).toEqual({ w: 591, h: 787 })
    expect(p.src.x).toBeGreaterThanOrEqual(3000)
    expect(p.src.x + p.src.w).toBeLessThanOrEqual(6000 + 1e-6)
  })
})

function memFolder(canWrite: boolean) {
  const written = new Map<string, Blob | string>()
  const folder: TripFolder = {
    name: 'trip', canWrite, listVersionFiles: async () => [], removeVersionFile: async () => {},
    async *list() { /* nothing */ },
    readText: async () => null,
    getFile: async () => null,
    writeFile: async (rel, data) => { if (!canWrite) throw new Error('read-only'); written.set(rel, data) },
  }
  return { folder, written }
}

describe('exportAll', () => {
  test('per-person copies plus the plain copy, written to exports/ with safe names', async () => {
    const book = sampleBook()
    expect(plannedCopies(book, print).map((c) => c.fileName)).toEqual([
      'Langtang 2024 - Sita.pdf', 'Langtang 2024 - Ram.pdf', 'Langtang 2024 - Ben-Jr.pdf', 'Langtang 2024.pdf',
    ])
    const { folder, written } = memFolder(true)
    const f = fakeDeps()
    const progress = vi.fn()
    const res = await exportAll(book, print, f.deps, folder, progress)
    expect([...written.keys()]).toEqual([
      'exports/Langtang 2024 - Sita.pdf', 'exports/Langtang 2024 - Ram.pdf', 'exports/Langtang 2024 - Ben-Jr.pdf', 'exports/Langtang 2024.pdf',
    ])
    expect(res.target).toBe('folder')
    expect(res.files.map((x) => x.pages)).toEqual([4, 4, 4, 4])
    expect(res.files.every((x) => x.size > 1000)).toBe(true)
    expect(res.missing).toEqual(['RAW_0007.DNG'])
    // Each photo window is encoded once per run and reused by all four copies.
    expect(f.loadImage).toHaveBeenCalledTimes(4)
    const titles = await Promise.all([...written.values()].map(async (blob) => (await PDFDocument.load(await (blob as Blob).arrayBuffer())).getTitle()))
    expect(titles).toEqual(['Langtang 2024 - Sita', 'Langtang 2024 - Ram', 'Langtang 2024 - Ben/Jr?', 'Langtang 2024'])
    const last = progress.mock.calls.at(-1)![0]
    expect(last.done).toBe(last.total)
    expect(last.total).toBe(16)
  })

  test('only the copies asked for', () => {
    const book = sampleBook()
    expect(plannedCopies(book, { ...print, includePlainCopy: false })).toHaveLength(3)
    expect(plannedCopies(book, { ...print, perPerson: false }).map((c) => c.fileName)).toEqual(['Langtang 2024.pdf'])
    // Nothing selected (or no crew) still makes the plain copy rather than nothing.
    expect(plannedCopies(book, { ...print, perPerson: false, includePlainCopy: false })).toHaveLength(1)
    expect(plannedCopies({ ...book, crew: [] }, { ...print, includePlainCopy: false })).toHaveLength(1)
  })

  test('file names are filesystem-safe and unique', () => {
    expect(fileNameFor('Trip: "A/B"', 'Ana*')).toBe('Trip A-B - Ana.pdf')
    expect(fileNameFor('...', 'CON')).toBe('Travel Book - CON.pdf')
    expect(fileNameFor('  ', null)).toBe('Travel Book.pdf')
    const b = sampleBook()
    b.crew = [{ id: 'a', name: 'Sam' }, { id: 'b', name: 'Sam' }]
    expect(plannedCopies(b, print).map((c) => c.fileName)).toEqual(['Langtang 2024 - Sam.pdf', 'Langtang 2024 - Sam (2).pdf', 'Langtang 2024.pdf'])
  })

  test('names that share their first 60 characters still get unique files (no hang)', () => {
    const b = sampleBook()
    const long = 'Shree '.repeat(10) + 'Bahadur' // 67 code points, the first 60 shared
    b.crew = [{ id: 'a', name: `${long} Gurung` }, { id: 'b', name: `${long} Thapa` }, { id: 'c', name: `${long} Rai` }]
    const names = plannedCopies(b, print).map((c) => c.fileName)
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(4)
    expect(names[1]).toMatch(/ \(2\)\.pdf$/)
    expect(names[2]).toMatch(/ \(3\)\.pdf$/)
    for (const n of names) expect(Array.from(n.replace(/\.pdf$/, '').split(' - ')[1] ?? '').length).toBeLessThanOrEqual(60)
  })

  test('a long title keeps the (k) suffix of a plain copy whose name is taken', () => {
    const b = sampleBook()
    b.title = 'T'.repeat(100)
    expect(fileNameFor(b.title, null, 'pdf', ' (2)')).toBe(`${'T'.repeat(76)} (2).pdf`)
    expect(fileNameFor('CON', null)).toBe('CON_.pdf') // reserved on Windows
  })

  test('a sticker that cannot be found is reported in the result (not silently left out)', async () => {
    const f = fakeDeps()
    f.loadSticker.mockImplementation(async (id: string) => (id.startsWith('tw:') ? { kind: 'svg' as const, text: readFileSync(`public/stickers/${id.slice(3)}.svg`, 'utf8') } : null) as never)
    const res = await exportAll(sampleBook(), { ...print, perPerson: false }, f.deps, memFolder(true).folder, () => {})
    expect(res.missingStickers).toEqual(['stickers/u1.png'])
    const ok = await exportAll(sampleBook(), { ...print, perPerson: false }, fakeDeps().deps, memFolder(true).folder, () => {})
    expect(ok.missingStickers).toEqual([])
  })

  test('papers and illustrations of the app that cannot be had are reported in the result, each once', async () => {
    const b = sampleBook(), of = (id: string, more: Partial<Page>): Page => ({ id, kind: 'content', background: 'plain', elements: [], ...more })
    b.pages = [of('c', { kind: 'cover', illustration: 'mountains' }), of('a', { background: 'watercolour' }), of('b', { background: 'map' }), of('d', { background: 'map' })]
    b.crew = [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Bina' }]
    const gone = { loadPaper: async () => null, loadIllustration: async () => null }
    const res = await exportAll(b, print, { ...fakeDeps().deps, ...gone }, memFolder(true).folder, () => {})
    expect(res.missingArt).toEqual(['Mountains illustration', 'Watercolour paper', 'Old map paper'])
    const ok = await exportAll(b, print, { ...fakeDeps().deps, loadPaper: async () => new Uint8Array(readFileSync('public/papers/map.jpg')), loadIllustration: async () => readFileSync('public/illustrations/mountains.svg', 'utf8') }, memFolder(true).folder, () => {})
    expect(ok.missingArt).toEqual([])
  })

  test('read-only folder: several files are downloaded as one zip', async () => {
    const { folder, written } = memFolder(false)
    const download = vi.fn()
    const res = await exportAll(sampleBook(), print, fakeDeps().deps, folder, () => {}, { download })
    expect(written.size).toBe(0)
    expect(res.target).toBe('download')
    expect(download).toHaveBeenCalledTimes(1)
    const [name, blob] = download.mock.calls[0] as [string, Blob]
    expect(name).toBe('Langtang 2024.zip')
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    expect(Object.keys(entries)).toEqual(['Langtang 2024 - Sita.pdf', 'Langtang 2024 - Ram.pdf', 'Langtang 2024 - Ben-Jr.pdf', 'Langtang 2024.pdf'])
    expect((await PDFDocument.load(entries['Langtang 2024.pdf'])).getPageCount()).toBe(4)
  })

  test('separate cover: an inside file with the book’s pages and a one-page cover file', async () => {
    const book = { ...sampleBook(), crew: [] }
    const { folder, written } = memFolder(true)
    const progress = vi.fn()
    const res = await exportAll(book, { ...print, coverMode: 'separate' }, fakeDeps().deps, folder, progress)
    expect(res.files.map((f) => [f.name, f.pages])).toEqual([['Langtang 2024 - inside.pdf', 4], ['Langtang 2024 - cover.pdf', 1]])
    const inside = await PDFDocument.load(await (written.get('exports/Langtang 2024 - inside.pdf') as Blob).arrayBuffer())
    expect(inside.getPageCount()).toBe(4)
    const cover = await PDFDocument.load(await (written.get('exports/Langtang 2024 - cover.pdf') as Blob).arrayBuffer())
    expect(cover.getPageCount()).toBe(1)
    const last = progress.mock.calls.at(-1)![0]
    expect([last.done, last.total, last.copies]).toEqual([6, 6, 2])
  })

  test('default settings: the same files, page counts and boxes as before', async () => {
    const { folder, written } = memFolder(true)
    const res = await exportAll(sampleBook(), print, fakeDeps().deps, folder, () => {})
    expect(res.files.map((f) => [f.name, f.pages])).toEqual([
      ['Langtang 2024 - Sita.pdf', 4], ['Langtang 2024 - Ram.pdf', 4], ['Langtang 2024 - Ben-Jr.pdf', 4], ['Langtang 2024.pdf', 4],
    ])
    for (const blob of written.values()) {
      const pdf = await PDFDocument.load(await (blob as Blob).arrayBuffer())
      for (const page of pdf.getPages()) {
        const t = page.getTrimBox(), m = page.getMediaBox()
        expect([m.width, m.height].map((v) => +v.toFixed(3))).toEqual([mmToPt(209.2), mmToPt(209.2)].map((v) => +v.toFixed(3)))
        expect([t.x, t.y, t.width].map((v) => +v.toFixed(3))).toEqual([mmToPt(3), mmToPt(3), mmToPt(203.2)].map((v) => +v.toFixed(3)))
        expect(page.getBleedBox()).toEqual(m)
      }
    }
  })

  test('a single file is downloaded as the PDF itself', async () => {
    const download = vi.fn()
    await exportAll(sampleBook(), { ...print, perPerson: false }, fakeDeps().deps, null, () => {}, { download })
    expect(download.mock.calls[0][0]).toBe('Langtang 2024.pdf')
    expect((download.mock.calls[0][1] as Blob).type).toBe('application/pdf')
  })

  test('cancel stops the export and writes nothing', async () => {
    const { folder, written } = memFolder(true)
    const ac = new AbortController()
    const run = exportAll(sampleBook(), print, fakeDeps().deps, folder, (p) => { if (p.done === 2) ac.abort() }, { signal: ac.signal })
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(written.size).toBe(0)
  })
})

describe('stickers', () => {
  test('every bundled Twemoji sticker but the even-odd one reads as vector shapes', async () => {
    const { parseSvg } = await import('../../src/core/pdf/svg')
    const { readdirSync } = await import('node:fs')
    const raster = readdirSync('public/stickers').filter((f) => f.endsWith('.svg') && !parseSvg(readFileSync(`public/stickers/${f}`, 'utf8')))
    expect(raster).toEqual(['1f60e.svg']) // fill-rule="evenodd": rasterised instead
  })

  test('an SVG the reader cannot handle is rasterised at the export dpi', async () => {
    const b = sampleBook()
    b.pages[2].elements = [{ id: 'cool', type: 'sticker', box: { x: 10, y: 10, w: 25.4, h: 25.4 }, rotation: 0, stickerId: 'tw:1f60e' }]
    const f = fakeDeps()
    const rasterizeSvg = vi.fn(async () => pngBytes())
    const pdf = await PDFDocument.load(await buildPdf(b, print, { ...f.deps, rasterizeSvg }, null))
    expect(rasterizeSvg).toHaveBeenCalledWith(expect.stringContaining('evenodd'), { w: 300, h: 300 })
    expect(images(pdf).filter((i) => i.w === 64).length).toBe(2) // that one plus the dedication page's PNG
  })

  test('user stickers come from <trip>/stickers/ first, else from IndexedDB', async () => {
    const { createExportDeps } = await import('../../src/platform/exportDeps')
    const book = sampleBook()
    book.userStickers.push({ id: 'u2', relPath: 'stickers/u2.svg' })
    const fileBlob = new Blob([(await pngBytes()) as BlobPart], { type: 'image/png' })
    const folder: TripFolder = {
      name: 'trip', canWrite: false, listVersionFiles: async () => [], removeVersionFile: async () => {},
      async *list() { throw new Error('the export must not list the whole folder') },
      getFile: async (rel) => (rel === 'stickers/u1.png' ? fileBlob as File : null),
      readText: async () => null, writeFile: async () => {},
    }
    const getSticker = vi.fn(async (_k: string, id: string) => id === 'u2' ? new Blob(['<svg viewBox="0 0 1 1"/>'], { type: 'image/svg+xml' }) : null)
    const deps = await createExportDeps({ book, items: [], folder, folderKey: 'k', getSticker, fonts })
    const u1 = await deps.loadSticker('user:u1')
    expect(u1?.kind).toBe('png')
    expect(getSticker).not.toHaveBeenCalled()
    expect(await deps.loadSticker('user:u2')).toEqual({ kind: 'svg', text: '<svg viewBox="0 0 1 1"/>' })
    expect(getSticker).toHaveBeenCalledWith('k', 'u2')
    expect(await deps.loadSticker('user:nope')).toBeNull()
  })
})

describe('pdf paper backgrounds', () => {
  const pageOf = (background: Page['background'], paperColor?: string): Page => ({ id: 'x', kind: 'content', background, elements: [], ...(paperColor ? { paperColor } : {}) })
  async function stream(background: Page['background'], paperColor?: string): Promise<string> {
    const book = sampleBook()
    const doc = await PDFDocument.create()
    const page = doc.addPage([mmToPt(book.trim.w + 2 * book.bleed), mmToPt(book.trim.h + 2 * book.bleed)])
    const p = pageOf(background, paperColor)
    await drawBackground({ doc, page, pageIndex: 0, book, deps: {} as ExportDeps, dpi: 100, quality: 0.8, cache: newAssetCache(), embedded: new Map() }, p)
    const contents = page.node.normalizedEntries().Contents
    return contents.asArray().map((ref) => Buffer.from((doc.context.lookup(ref) as PDFContentStream).getUnencodedContents()).toString('latin1')).join('\n')
  }
  const rg = (hex: string) => [1, 3, 5].map((i) => +(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ') + ' rg'
  const colours = (s: string) => new Set(s.match(/[\d.]+ [\d.]+ [\d.]+ rg/g))

  test('dotted, grid and cloth pages fill the bleed box with the base colour and draw pattern rectangles or circles in the ink colour', async () => {
    const dotted = await stream('dotted', '#e6edf5')
    expect(dotted).toContain(' c\n') // circles are Bezier curves
    expect(colours(dotted).size).toBe(2)
    const grid = await stream('grid')
    expect((grid.match(/\nf\n/g) ?? []).length).toBeGreaterThan(40) // rectangles are filled paths
    expect(colours(grid).size).toBe(2)
    const cloth = await stream('cloth', '#2c3e5c')
    expect(colours(cloth).size).toBe(2)
    expect((cloth.match(/\nf\n/g) ?? []).length).toBeGreaterThan(400)
    // Dots are 0.9 mm across: a circle starts at (cx - r, cy) and its first curve ends at (cx, cy - r).
    const m = dotted.match(/([\d.-]+) [\d.-]+ m\n(?:[\d.-]+ ){4}([\d.-]+) [\d.-]+ c\n/)!
    expect(+m[2] - +m[1]).toBeCloseTo(mmToPt(0.45), 6)
    // Base and ink are the paper spec's colours.
    for (const [text, base, ink] of [[dotted, '#e6edf5', paperSpec(pageOf('dotted', '#e6edf5'), sampleBook()).ink], [cloth, '#2c3e5c', paperSpec(pageOf('cloth', '#2c3e5c'), sampleBook()).ink]]) {
      expect(colours(text)).toEqual(new Set([rg(base), rg(ink)]))
    }
  })

  test('a cover pattern is drawn as the shapes the screen shows, in trim mm and the same ink', async () => {
    for (const pattern of PATTERN_IDS) {
      const book = sampleBook()
      const W = mmToPt(book.trim.w + 2 * book.bleed), H = mmToPt(book.trim.h + 2 * book.bleed)
      const doc = await PDFDocument.create()
      const page = doc.addPage([W, H])
      const p: Page = { ...pageOf('plain', '#e3d3b4'), kind: 'cover', pattern }
      await drawBackground({ doc, page, pageIndex: 0, book, deps: {} as ExportDeps, dpi: 100, quality: 0.8, cache: newAssetCache(), embedded: new Map() }, p)
      const contents = page.node.normalizedEntries().Contents
      const text = contents.asArray().map((ref) => Buffer.from((doc.context.lookup(ref) as PDFContentStream).getUnencodedContents()).toString('latin1')).join('\n')
      const [before, after] = text.split(/(?<=\bcm)\n(?=[\d.]+ [\d.]+ [\d.]+ rg\n[\d.]+ [\d.]+ [\d.]+ RG)/)
      expect(before).toMatch(/re\nW\nn\n[^\n]+cm$/) // cut off at the page box
      // The frame: trim mm with y down, from the trim's top-left corner.
      const m = before.split('\n').pop()!.split(' ').slice(0, 6).map(Number)
      const s = mmToPt(1)
      ;[s, 0, 0, -s, mmToPt(book.bleed), H - mmToPt(book.bleed)].forEach((v, i) => expect(m[i]).toBeCloseTo(v, 6))
      const ink = rg(paperSpec(p, book).ink)
      expect(after.startsWith(`${ink}\n${ink.replace('rg', 'RG')}\n`)).toBe(true)
      expect(colours(text)).toEqual(new Set([rg('#e3d3b4'), ink]))
      const nums = (l: string) => l.split(' ').slice(0, -1).map(Number)
      const drawn: number[][] = []
      let width = 0, path: number[] = []
      for (const line of after.split('\n')) {
        if (line.endsWith(' re')) drawn.push(nums(line))
        else if (line.endsWith(' w')) width = nums(line)[0]
        else if (line.endsWith(' m')) path = nums(line)
        else if (line.endsWith(' l') || line.endsWith(' c')) path.push(...nums(line))
        else if (line === 'S') drawn.push([width, ...path])
        else if (line === 'f' && path.length) { drawn.push([path[6], path[1], path[0] - path[6]].map((v) => +v.toFixed(6))); path = [] }
      }
      expect(drawn).toEqual(patternShapes(pattern, book.trim, book.bleed)
        .map((sh) => (sh.kind === 'rect' ? [sh.box.x, sh.box.y, sh.box.w, sh.box.h] : sh.kind === 'dot' ? [sh.x, sh.y, sh.r] : [sh.width, ...sh.pts])))
      expect((await doc.save()).length, pattern).toBeLessThan(60_000)
    }
  })

  describe('textures', () => {
    const loadPaper = () => readFileSync('public/papers/watercolour.jpg')
    async function build(deps: Partial<ExportDeps>, pages: Page[]) {
      const book = sampleBook()
      book.pages = pages
      return PDFDocument.load(await buildPdf(book, print, { ...fakeDeps().deps, ...deps }, null))
    }
    const wc = (id: string): Page => ({ id, kind: 'content', background: 'watercolour', elements: [] })

    test('a watercolour page embeds the texture once per document, cover-fitted to the bleed box', async () => {
      const load = vi.fn(async () => new Uint8Array(loadPaper()))
      const pdf = await build({ loadPaper: load }, [wc('a'), wc('b')])
      expect(images(pdf)).toEqual([{ w: 2400, h: 2400 }])
      // Cover-fit and clip, read from an unsaved page's content stream.
      const book = sampleBook()
      const W = mmToPt(book.trim.w + 2 * book.bleed), H = mmToPt(book.trim.h + 2 * book.bleed)
      const doc = await PDFDocument.create()
      const page = doc.addPage([W, H])
      await drawBackground({ doc, page, pageIndex: 0, book, deps: { loadPaper: load } as unknown as ExportDeps, dpi: 100, quality: 0.8, cache: newAssetCache(), embedded: new Map() }, wc('a'))
      const contents = page.node.normalizedEntries().Contents
      const text = contents.asArray().map((ref) => Buffer.from((doc.context.lookup(ref) as PDFContentStream).getUnencodedContents()).toString('latin1')).join('\n')
      // pdf-lib emits translate, scale (with identity matrices between) then Do.
      const m = /1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm\n(?:1 0 0 1 0 0 cm\n)?([\d.]+) 0 0 ([\d.]+) 0 0 cm\n(?:1 0 0 1 0 0 cm\n)?\/\S+ Do/.exec(text)!
      const [dx, dy, dw, dh] = [+m[1], +m[2], +m[3], +m[4]]
      expect(dw).toBeGreaterThanOrEqual(W - 0.01)
      expect(dh).toBeGreaterThanOrEqual(H - 0.01)
      expect(dx).toBeLessThanOrEqual(0.01)
      expect(dy).toBeLessThanOrEqual(0.01)
      expect(dx + dw).toBeGreaterThanOrEqual(W - 0.01)
      expect(dy + dh).toBeGreaterThanOrEqual(H - 0.01)
      expect(Math.abs(dw / dh - 1)).toBeLessThan(1e-6)
      expect(text).toMatch(/re\nW\nn/) // clipped to the page box
      expect(load).toHaveBeenCalledTimes(2) // once for the built PDF (two pages), once for the direct draw
    })

    test('a texture that fails to load falls back to the base colour', async () => {
      for (const loadPaper of [async () => null, async () => { throw new Error('nope') }, undefined]) {
        const pdf = await build({ loadPaper }, [wc('a')])
        expect(images(pdf)).toEqual([])
      }
    })
  })

  describe('photo paper', () => {
    const ph = (extra: Partial<Page> = {}, bgPhotoId = 'p1'): Page => ({ id: 'a', kind: 'content', background: 'photo', bgPhotoId, elements: [], ...extra })
    async function draw(page: Page, deps: Partial<ExportDeps>, covers: Pick<Book, 'cover' | 'backCover'> = {}) {
      const book = { ...sampleBook(), ...covers }
      const W = mmToPt(book.trim.w + 2 * book.bleed), H = mmToPt(book.trim.h + 2 * book.bleed)
      const doc = await PDFDocument.create()
      const pg = doc.addPage([W, H])
      const rects: { x: number; y: number; width: number; height: number; opacity?: number; color?: { red: number } }[] = []
      const orig = pg.drawRectangle.bind(pg)
      pg.drawRectangle = (o) => { rects.push(o as never); return orig(o) }
      await drawBackground({ doc, page: pg, pageIndex: 0, book, deps: { ...fakeDeps().deps, ...deps } as ExportDeps, dpi: 100, quality: 0.8, cache: newAssetCache(), embedded: new Map() }, page)
      return { rects, W, H, book, doc }
    }

    test('a photo page requests the photo at the bleed box size and draws the fade as a white rectangle with opacity', async () => {
      const { deps } = fakeDeps()
      const { rects, W, H, book, doc } = await draw(ph({ bgFade: 0.4 }), { loadImage: deps.loadImage })
      const pxW = Math.round(((book.trim.w + 2 * book.bleed) / 25.4) * 100), pxH = Math.round(((book.trim.h + 2 * book.bleed) / 25.4) * 100)
      expect(images(await PDFDocument.load(await doc.save()))).toEqual([{ w: pxW, h: pxH }])
      const fade = rects.find((r) => r.opacity === 0.4)!
      expect([fade.x, fade.y, fade.width, fade.height]).toEqual([0, 0, W, H])
      expect(fade.color!.red).toBe(1)
    })

    test('a photo cover also draws the 35% black band over the top of the bleed box', async () => {
      const { rects, W, H, book } = await draw(ph({ kind: 'cover' }), {})
      expect(rects.some((r) => r.opacity === undefined && r.width === W && r.height === H)).toBe(true) // base only; fade 0 is skipped
      const band = rects.find((r) => r.opacity === 0.35)!
      const bh = mmToPt(book.bleed + 0.32 * book.trim.h)
      expect(band.width).toBe(W)
      expect(band.height).toBeCloseTo(bh, 6)
      expect(band.y + band.height).toBeCloseTo(H, 6)
      expect(band.color!.red).toBe(0)
      expect(rects.filter((r) => r.opacity === 1 || (r.opacity !== undefined && r.opacity !== 0.35)).length).toBe(0)
    })

    test('the band moves with the title to the middle or the foot, and lies over the lower 45% of a back with its own photo', async () => {
      const at = async (kind: Page['kind'], covers: Pick<Book, 'cover' | 'backCover'>) => {
        const { rects, W, H, book } = await draw(ph({ kind }), {}, covers)
        const band = rects.find((r) => r.opacity === (kind === 'back' ? 0.6 : 0.35))!
        expect([band.x, band.width]).toEqual([0, W])
        // The band's top and bottom, from the top of the trim in shares of its height.
        const share = (y: number) => ((H - y) / mmToPt(1) - book.bleed) / book.trim.h
        return { top: share(band.y + band.height), bottom: share(band.y), foot: band.y }
      }
      const middle = await at('cover', { cover: { design: 'photo', titleAt: 'middle' } })
      expect(middle.top).toBeCloseTo(0.34)
      expect(middle.bottom).toBeCloseTo(0.66)
      const bottom = await at('cover', { cover: { design: 'photo', titleAt: 'bottom' } })
      expect(bottom.top).toBeCloseTo(0.68)
      expect(bottom.foot).toBeCloseTo(0, 6) // to the bleed's edge
      const back = await at('back', { backCover: { design: 'photo' } })
      expect(back.top).toBeCloseTo(0.55)
      expect(back.foot).toBeCloseTo(0, 6)
    })

    test('a photo cover whose photo is missing falls back to charcoal', async () => {
      const { rects } = await draw(ph({ kind: 'cover' }, 'nope'), { onMissing: () => {} })
      expect(rects).toHaveLength(1)
      expect(rects[0].color).toMatchObject({ red: 0x3a / 255, green: 0x3a / 255, blue: 0x3c / 255 })
    })

    test('a missing background photo falls back to the tint and is reported through onMissing', async () => {
      for (const [id, loadImage] of [['p1', async () => null], ['nope', undefined]] as const) {
        const onMissing = vi.fn()
        const { rects, doc } = await draw(ph({ paperColor: '#e8d9b5', bgFade: 0.4 }, id), { onMissing, ...(loadImage ? { loadImage } : {}) })
        expect(images(await PDFDocument.load(await doc.save()))).toEqual([])
        expect(rects.length).toBe(1) // the base only: no fade over nothing
        expect(onMissing).toHaveBeenCalledTimes(1)
        expect(onMissing).toHaveBeenCalledWith(id)
      }
    })
  })

  describe('illustration', () => {
    const cover: Page = { id: 'c', kind: 'cover', background: 'plain', paperColor: '#f3ead8', illustration: 'mountains', elements: [] }
    async function draw(deps: Partial<ExportDeps>, page: Page = cover) {
      const book = sampleBook()
      const W = mmToPt(book.trim.w + 2 * book.bleed), H = mmToPt(book.trim.h + 2 * book.bleed)
      const doc = await PDFDocument.create()
      const pg = doc.addPage([W, H])
      await drawBackground({ doc, page: pg, pageIndex: 0, book, deps: deps as ExportDeps, dpi: 100, quality: 0.8, cache: newAssetCache(), embedded: new Map() }, page)
      const contents = pg.node.normalizedEntries().Contents
      const text = contents.asArray().map((ref) => Buffer.from((doc.context.lookup(ref) as PDFContentStream).getUnencodedContents()).toString('latin1')).join('\n')
      return { text, doc, book, W, H }
    }

    test('an illustrated cover draws the illustration as vector paths, not an image', async () => {
      const { parseSvg } = await import('../../src/core/pdf/svg')
      const svgText = readFileSync('public/illustrations/mountains.svg', 'utf8')
      const loadIllustration = vi.fn(async () => svgText)
      const { text, doc } = await draw({ loadIllustration })
      expect(loadIllustration).toHaveBeenCalledWith('mountains')
      expect(images(await PDFDocument.load(await doc.save()))).toEqual([])
      expect(text).not.toContain(' Do')
      const shapes = parseSvg(svgText)!.shapes
      expect((text.match(/\nf\n/g) ?? []).length).toBeGreaterThanOrEqual(shapes.length + 1) // + the base
      for (const sh of shapes) expect(text).toContain(rg(sh.fill))
      // Through the whole buildPdf too, once per document even when two pages share it.
      const book = sampleBook()
      book.pages = [cover, { ...cover, id: 'c2' }]
      const load2 = vi.fn(async () => svgText)
      const pdf = await PDFDocument.load(await buildPdf(book, print, { ...fakeDeps().deps, loadIllustration: load2 }, null))
      expect(images(pdf)).toEqual([])
      expect(load2).toHaveBeenCalledTimes(1)
    })

    test('the illustration sits on the bleed bottom, capped at two thirds of the trim tall and centred, on a square trim', async () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 300 200"><rect x="10" y="20" width="300" height="200" fill="#123456"/></svg>'
      const { text, book, H } = await draw({ loadIllustration: async () => svg })
      const m = /(-?[\d.]+) 0 0 (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) cm\n1 0 0 -1 0 0 cm/.exec(text)!
      const [a, d, e, f] = [+m[1], +m[2], +m[3], +m[4]]
      // The bleed width (209.2 mm) at 3:2 would be taller than 2/3 of the 203.2 mm trim, so it is capped at
      // that height: 2/3 trim tall, trim wide, centred in the bleed box (so on the trim's sides).
      const hMm = (2 / 3) * book.trim.h
      const s = mmToPt(hMm) / 200
      expect(a).toBeCloseTo(s, 4)
      expect(d).toBeCloseTo(-s, 4)
      // SVG (10, 20), the top-left, lands at the trim's left edge, 2/3 trim height above the bleed bottom.
      expect(e + 10 * a).toBeCloseTo(mmToPt(book.bleed), 3)
      expect(f + 20 * d).toBeCloseTo(mmToPt(hMm), 3)
      expect(H - (f + 20 * d)).toBeGreaterThan(0)
      // SVG (310, 220), the bottom-right, lands on the bleed box's bottom edge at the trim's right edge.
      expect(e + 310 * a).toBeCloseTo(mmToPt(book.bleed + book.trim.w), 3)
      expect(f + 220 * d).toBeCloseTo(0, 3)
      expect(text).toContain(rg('#123456'))
    })

    test('an illustration that is absent, null, failing or unreadable is skipped silently', async () => {
      for (const loadIllustration of [undefined, async () => null, async () => { throw new Error('nope') }, async () => '<svg viewBox="0 0 3 2"><text>x</text></svg>']) {
        const { text } = await draw({ loadIllustration })
        expect((text.match(/\nf\n/g) ?? []).length).toBe(1) // the base only
      }
      const { text } = await draw({ loadIllustration: async () => { throw new Error('not called') } }, { ...cover, illustration: undefined })
      expect((text.match(/\nf\n/g) ?? []).length).toBe(1)
    })
  })
})

describe('photo frames and filters', () => {
  const rg = (hex: string) => [1, 3, 5].map((i) => +(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ') + ' rg'
  const contentOf = (doc: PDFDocument, page: ReturnType<PDFDocument['addPage']>) =>
    page.node.normalizedEntries().Contents.asArray().map((ref) => Buffer.from((doc.context.lookup(ref) as PDFContentStream).getUnencodedContents()).toString('latin1')).join('\n')

  /** Draws one element on a fresh page (300 dpi, quality 0.8) and returns its content stream and what was asked for. */
  async function drawOne(el: Element, theme: Book['theme'] = 'diary') {
    const book = sampleBook()
    book.theme = theme
    const doc = await PDFDocument.create()
    const page = doc.addPage([mmToPt(book.trim.w + 2 * book.bleed), mmToPt(book.trim.h + 2 * book.bleed)])
    const events: TraceEvent[] = []
    const missing: string[] = []
    const f = fakeDeps((e) => events.push(e))
    const ctx: DrawContext = { doc, page, pageIndex: 0, book, deps: { ...f.deps, onMissing: (id) => missing.push(id) }, dpi: 300, quality: 0.8, cache: newAssetCache(), embedded: new Map() }
    await drawElement(ctx, el)
    return { text: contentOf(doc, page), loadImage: f.loadImage, cache: ctx.cache, events, missing }
  }

  /** The path operators of `text` shaped in `font` at `sizePt`, as drawSvgPath writes them for a caption line. */
  async function glyphOps(text: string, font: FontId, sizePt: number, wPt: number): Promise<string> {
    const layout = layoutText(text, { primary: fonts[font], fallback: fonts.kalam }, sizePt, wPt, 'center', 1, false)
    const doc = await PDFDocument.create()
    const page = doc.addPage([100, 100])
    page.drawSvgPath(layout.lines[0].d, { x: 0, y: 0, color: rgb(0, 0, 0) })
    const ops = contentOf(doc, page).split('\n')
    // Between the transform/colour set-up and the fill.
    return ops.slice(ops.findIndex((l) => / m$/.test(l)), ops.lastIndexOf('f')).join('\n')
  }

  const before = (text: string, a: RegExp | string, b: string) => {
    const i = typeof a === 'string' ? text.indexOf(a) : text.search(a)
    return i >= 0 && i < text.indexOf(b)
  }
  const box = { x: 40, y: 40, w: 40, h: 60 }

  test('an unfiltered photo keeps today\'s image cache key and loadImage gets no filter argument', async () => {
    const { loadImage, cache } = await drawOne(photo('a', 'p1', box))
    const px = `${Math.round(pxForMm(40, 300))}x${Math.round(pxForMm(60, 300))}`
    expect([...cache.images.keys()]).toEqual([`p1|0,0,1,1|${px}|0.8`])
    expect(loadImage.mock.calls).toHaveLength(1)
    expect(loadImage.mock.calls[0]).toHaveLength(4)
  })

  test('a frameless photo on the bleed box is drawn from the PDF page\'s corner at the page\'s size', async () => {
    const book = sampleBook()
    const bb = book.bleed
    const { text } = await drawOne(photo('a', 'p1', { x: -bb, y: -bb, w: book.trim.w + 2 * bb, h: book.trim.h + 2 * bb }))
    const W = mmToPt(book.trim.w + 2 * bb), H = mmToPt(book.trim.h + 2 * bb)
    const cm = text.split('\n').filter((o) => / cm$/.test(o)).map((o) => o.split(' ').slice(0, 6).map(Number))
    const m = cm.find((n) => Math.abs(n[0] - W) < 0.01 && Math.abs(n[3] - H) < 0.01)
    expect(m, text).toBeDefined()
    expect(m![4]).toBeCloseTo(0, 2)
    expect(m![5]).toBeCloseTo(0, 2)
  })

  test('loadImage receives the filter', async () => {
    const { loadImage, cache } = await drawOne(photo('a', 'p1', box, { filter: 'sepia' }))
    expect(loadImage.mock.calls[0][4]).toBe('sepia')
    expect([...cache.images.keys()][0]).toMatch(/\|sepia$/)
  })

  test('loadImage receives brighten as its 6th argument and the cache key differs', async () => {
    const plain = await drawOne(photo('a', 'p1', box))
    const bright = await drawOne(photo('a', 'p1', box, { brighten: true }))
    expect(bright.loadImage.mock.calls).toHaveLength(1)
    expect(bright.loadImage.mock.calls[0]).toHaveLength(6)
    expect(bright.loadImage.mock.calls[0][4]).toBeUndefined()
    expect(bright.loadImage.mock.calls[0][5]).toBe(true)
    const key = [...bright.cache.images.keys()][0]
    expect(key).not.toBe([...plain.cache.images.keys()][0])
    const both = await drawOne(photo('a', 'p1', box, { filter: 'sepia', brighten: true }))
    expect(both.loadImage.mock.calls[0].slice(4)).toEqual(['sepia', true])
    const sepia = await drawOne(photo('a', 'p1', box, { filter: 'sepia' }))
    expect(sepia.loadImage.mock.calls[0]).toHaveLength(5)
    expect(new Set([key, [...both.cache.images.keys()][0], [...sepia.cache.images.keys()][0]]).size).toBe(3)
  })

  test('same photo, two filters, two images', async () => {
    const b = newBook('T', '')
    b.photos = [{ id: 'p1', relPath: 'a.jpg', size: 1, takenAt: null }]
    b.pages = [{ id: 'c', kind: 'content', background: 'plain', elements: [
      photo('a', 'p1', { x: 10, y: 10, w: 50, h: 40 }, { filter: 'bw' }),
      photo('b', 'p1', { x: 10, y: 80, w: 50, h: 40 }),
    ] }]
    const f = fakeDeps()
    const pdf = await PDFDocument.load(await buildPdf(b, print, f.deps, null))
    const calls = f.loadImage.mock.calls.filter((c) => c[0] === 'p1')
    expect(calls).toHaveLength(2)
    expect(calls.map((c) => c[4])).toEqual(expect.arrayContaining(['bw', undefined]))
    expect(images(pdf)).toHaveLength(2)
  })

  test('round frame clips with an ellipse in the rotated element frame', async () => {
    const { text } = await drawOne(photo('a', 'p1', box, { frame: 'round', rotation: 17 }))
    expect(text).toContain(' Do')
    expect(before(text, 'W\nn', ' Do')).toBe(true)
    // The clip comes after the three frame transforms (centre, rotation, back), so it rotates with the photo.
    const head = text.slice(0, text.indexOf('W\nn'))
    expect((head.match(/ cm\n/g) ?? []).length).toBe(3)
    expect((head.match(/ c\n/g) ?? []).length).toBe(4) // four quarter Béziers
    const c = Math.cos((-17 * Math.PI) / 180)
    expect(head).toMatch(new RegExp(`^${c.toFixed(4)}\\d* -?[\\d.]+ -?[\\d.]+ ${c.toFixed(4)}\\d* 0 0 cm$`, 'm')) // the rotation
  })

  test('rounded frame clips with a rounded rectangle', async () => {
    const { text } = await drawOne(photo('a', 'p1', box, { frame: 'rounded', rotation: -5 }))
    expect(before(text, 'W\nn', ' Do')).toBe(true)
    const head = text.slice(0, text.indexOf('W\nn'))
    expect((head.match(/ c\n/g) ?? []).length).toBe(4)
    expect((head.match(/ l\n/g) ?? []).length).toBe(4)
  })

  test('film draws the strip and the rounded holes, then the image', async () => {
    const { text } = await drawOne(photo('a', 'p1', box, { frame: 'film' }))
    const head = text.slice(0, text.indexOf(' Do'))
    const holes = filmHoles(box.w, box.h)
    expect(holes.length).toBeGreaterThan(0)
    expect((head.match(/\nf\n/g) ?? []).length).toBe(1 + holes.length) // strip, then one fill per hole
    expect(before(text, rg(FILM.color), rg(FILM.hole))).toBe(true)
    expect((head.match(/ c\n/g) ?? []).length).toBe(4 * holes.length) // rounded holes
  })

  test('border draws the card, then the image in the window', async () => {
    const { text, loadImage } = await drawOne(photo('a', 'p1', box, { frame: 'border' }))
    expect(before(text, rg(POLAROID_CARD), ' Do')).toBe(true)
    expect(loadImage.mock.calls[0][2]).toEqual({ w: Math.round(pxForMm(35, 300)), h: Math.round(pxForMm(55, 300)) })
  })

  test('a Diary polaroid caption is still Caveat in INK_BLUE at POLAROID_CAPTION_MM', async () => {
    const pol = { x: 20, y: 20, w: 56, h: 67.2 }
    const { text, events } = await drawOne(photo('a', 'p1', pol, { frame: 'polaroid', caption: 'Kyanjin' }))
    expect(text).toContain(rg(INK_BLUE))
    expect(text).toContain(await glyphOps('Kyanjin', 'caveat', mmToPt(POLAROID_CAPTION_MM), mmToPt(pol.w - 2 * POLAROID_INSET.side)))
    expect(events).toContainEqual({ page: 0, type: 'text', text: 'Kyanjin' })
  })

  test('minimal caption uses nunito in its colour and size', async () => {
    const pol = { x: 20, y: 20, w: 56, h: 67.2 }
    const { text, events } = await drawOne(photo('a', 'p1', pol, { frame: 'polaroid', caption: 'Kyanjin' }), 'minimal')
    expect(events).toContainEqual({ page: 0, type: 'text', text: 'Kyanjin' })
    expect(text).toContain(rg('#222222'))
    expect(text).not.toContain(rg(INK_BLUE))
    const wPt = mmToPt(pol.w - 2 * POLAROID_INSET.side)
    expect(text).toContain(await glyphOps('Kyanjin', 'nunito', mmToPt(POLAROID_CAPTION_MM * FONT_SCALE.nunito), wPt))
    expect(text).not.toContain(await glyphOps('Kyanjin', 'caveat', mmToPt(POLAROID_CAPTION_MM), wPt))
  })

  test('a polaroid too small for its window prints the card and caption but no picture', async () => {
    for (const [b, id] of [[{ x: 20, y: 20, w: 5, h: 10 }, 'p1'], [{ x: 20, y: 20, w: 5, h: 10 }, 'gone'], [{ x: 20, y: 20, w: 5, h: 40 }, 'p1'], [{ x: 20, y: 20, w: 30, h: 14 }, 'p1']] as const) {
      const { text, events, missing, loadImage } = await drawOne(photo('a', id, b, { frame: 'polaroid', caption: 'Hi', filter: 'sepia' }))
      expect(loadImage).not.toHaveBeenCalled()
      expect(missing).toEqual([])
      expect(text).not.toContain(' Do')
      expect(text).not.toContain(rg(PHOTO_MISSING_BG))
      expect(events).not.toContainEqual({ page: 0, type: 'text', text: 'Photo missing' })
      expect(text).toContain(rg(POLAROID_CARD))
      expect(events).toContainEqual({ page: 0, type: 'text', text: 'Hi' })
    }
  })

  test('no frame prints a picture into a window with no room', async () => {
    for (const [frame, b] of [['border', { x: 20, y: 20, w: 4, h: 20 }], ['film', { x: 20, y: 20, w: 2, h: 20 }], ['none', { x: 20, y: 20, w: 0, h: 20 }], ['round', { x: 20, y: 20, w: 10, h: 0 }]] as const) {
      const { text, missing, loadImage } = await drawOne(photo('a', 'gone', b, { frame }))
      expect(loadImage).not.toHaveBeenCalled()
      expect(missing).toEqual([])
      expect(text).not.toContain(rg(PHOTO_MISSING_BG))
    }
  })

  test('missing round photo is clipped and unfiltered', async () => {
    const { text, events, missing, loadImage } = await drawOne(photo('a', 'gone', box, { frame: 'round', filter: 'sepia', rotation: 10 }))
    expect(loadImage).toHaveBeenCalled()
    expect(missing).toEqual(['gone'])
    expect(events).toContainEqual({ page: 0, type: 'text', text: 'Photo missing' })
    expect(text).not.toContain(' Do')
    expect(before(text, 'W\nn', rg(PHOTO_MISSING_BG))).toBe(true)
  })
})

describe('travel pieces', () => {
  const contentOf = (doc: PDFDocument, page: ReturnType<PDFDocument['addPage']>) =>
    page.node.normalizedEntries().Contents.asArray().map((ref) => Buffer.from((doc.context.lookup(ref) as PDFContentStream).getUnencodedContents()).toString('latin1')).join('\n')
  const boarding = (extra: Partial<PieceEl> = {}): PieceEl => ({
    id: 'bp', type: 'piece', kind: 'boarding', rotation: 0, color: '#2a8c82',
    box: { x: 20, y: 30, w: PIECE_SIZE.boarding.w, h: PIECE_SIZE.boarding.h },
    fields: { from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A', date: '3 Nov', name: 'Anita' }, ...extra,
  })

  async function drawOne(el: Element, theme: Book['theme'] = 'diary') {
    const book = sampleBook()
    book.theme = theme
    const doc = await PDFDocument.create()
    const page = doc.addPage([mmToPt(book.trim.w + 2 * book.bleed), mmToPt(book.trim.h + 2 * book.bleed)])
    const events: TraceEvent[] = []
    const f = fakeDeps((e) => events.push(e))
    const ctx: DrawContext = { doc, page, pageIndex: 0, book, deps: f.deps, dpi: 300, quality: 0.8, cache: newAssetCache(), embedded: new Map() }
    await drawElement(ctx, el)
    return { text: contentOf(doc, page), events, loadSticker: f.loadSticker }
  }

  test('a boarding pass on a content page traces each of its values', async () => {
    const b = sampleBook()
    b.pages[2].elements.push(boarding())
    const events: TraceEvent[] = []
    await buildPdf(b, print, fakeDeps((e) => events.push(e)).deps, null)
    const texts = events.filter((e) => e.page === 2 && e.type === 'text').map((e) => e.text)
    for (const t of ['KTM', 'PKR', 'YT 671', '12A', '3 Nov', 'Anita', 'BOARDING PASS', 'FLIGHT']) expect(texts).toContain(t)
  })

  test('the plane is the bundled 2708 sticker, loaded once and drawn as vectors', async () => {
    const { events, loadSticker } = await drawOne(boarding())
    expect(loadSticker.mock.calls.map((c) => c[0])).toEqual(['tw:2708'])
    expect(events).toContainEqual({ page: 0, type: 'sticker', id: 'tw:2708', vector: true })
  })

  test('a long value is traced whole even when it prints cut', async () => {
    const long = 'Kathmandu '.repeat(30).trim()
    const { events } = await drawOne(boarding({ fields: { from: long } }))
    expect(events).toContainEqual({ page: 0, type: 'text', text: long })
  })

  test('slot lines are the glyph paths fitSlot gives the screen, at its offsets flipped to y-up', async () => {
    const el = boarding()
    const spy = vi.spyOn(PDFPage.prototype, 'drawSvgPath')
    try {
      await drawOne(el)
      const calls = spy.mock.calls.map(([d, o]) => ({ d, x: o?.x ?? 0, y: o?.y ?? 0 }))
      const h = mmToPt(el.box.h)
      const slots = pieceParts(el, 'diary').filter((p): p is Extract<Part, { shape: 'slot' }> => p.shape === 'slot')
      expect(slots.length).toBeGreaterThan(6)
      for (const s of slots) {
        const fit = fitSlot(s, fonts)!
        expect(fit.lines.length).toBeGreaterThan(0)
        fit.lines.forEach((l, i) => {
          const c = calls.find((k) => k.d === l.d)
          expect(c, `${s.text} line ${i}`).toBeTruthy()
          expect(c!.x).toBeCloseTo(mmToPt(s.box.x) + l.x, 6)
          expect(c!.y).toBeCloseTo(h - (mmToPt(s.box.y + fit.top) + fit.baselinePt + i * fit.lineHeightPt), 6)
        })
      }
    } finally { spy.mockRestore() }
  })

  test('draws the band in the accent, white text on it, and dashed perforations', async () => {
    const { text } = await drawOne(boarding())
    const rg = (hex: string) => [1, 3, 5].map((i) => +(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ') + ' rg'
    expect(text).toContain(rg('#2a8c82'))
    expect(text).toContain('1 1 1 rg')
    expect(text).toMatch(/\[[\d.]+ [\d.]+\] 0 d/) // a dash array
  })

  test('a rotated piece draws everything inside its rotation', async () => {
    const { text } = await drawOne(boarding({ rotation: 17 }))
    const ops = text.split('\n').filter((o) => o !== '')
    const c = Math.cos((-17 * Math.PI) / 180)
    expect(ops[2]).toMatch(new RegExp(`^${c.toFixed(4)}\\d* -?[\\d.]+ -?[\\d.]+ ${c.toFixed(4)}\\d* 0 0 cm$`))
    // The frame's q is only closed by the last Q: every paint operator runs inside the rotation.
    let depth = 0
    ops.forEach((op, i) => {
      if (op === 'q') depth++
      else if (op === 'Q') depth--
      else if (/^(f|S|B)$| Do$/.test(op)) expect(depth, `op ${i}`).toBeGreaterThan(0)
      if (i < ops.length - 1) expect(depth, `op ${i}`).toBeGreaterThan(0)
    })
    expect(depth).toBe(0)
    expect(ops.filter((o) => /^(f|B|S)$/.test(o)).length).toBeGreaterThan(20)
  })

  test('every kind draws, with icons through loadSticker', async () => {
    for (const kind of ['ticket', 'boarding', 'postcard', 'tag', 'day'] as const) {
      const el: PieceEl = { id: kind, type: 'piece', kind, rotation: 0, color: '#a23b2a', box: { x: 10, y: 10, ...PIECE_SIZE[kind] },
        fields: { title: 'Train', place: 'Pokhara', date: '3 Nov', number: '042', message: 'Hi', to: 'Home', name: 'Anita', from: 'KTM', weather: 'rain', mood: 'tired', distance: '12 km' } }
      const { events, text } = await drawOne(el)
      expect(text, kind).toMatch(/\nf\n|\nB\n/)
      expect(events.some((e) => e.type === 'text'), kind).toBe(true)
      if (kind === 'day') expect(events.filter((e) => e.type === 'sticker').map((e) => e.id)).toEqual(['tw:1f4cd', 'tw:1f327', 'tw:1f634', 'tw:1f97e'])
    }
  })

  test('a piece on the cover and on the crew page is drawn there too', async () => {
    const b = sampleBook()
    const crew: Page = { id: 'crew', kind: 'crew', background: 'lined', elements: [boarding({ id: 'b2', fields: { from: 'CREW' } })] }
    b.pages.splice(1, 0, crew)
    b.pages[0].elements.push(boarding({ fields: { from: 'COVER' } }))
    const events: TraceEvent[] = []
    await buildPdf(b, print, fakeDeps((e) => events.push(e)).deps, null)
    expect(events).toContainEqual({ page: 0, type: 'text', text: 'COVER' })
    expect(events).toContainEqual({ page: 1, type: 'text', text: 'CREW' })
    expect(events).toContainEqual({ page: 1, type: 'sticker', id: 'tw:2708', vector: true })
  })

  test('a legacy Diary book prints exactly as before (same trace, same content streams)', async () => {
    const { book } = parseProject(readFileSync('tests/fixtures/legacy-diary.travelbook.json', 'utf8'))
    const events: TraceEvent[] = []
    const pdf = await PDFDocument.load(await buildPdf(book, print, fakeDeps((e) => events.push(e)).deps, null))
    const streams = pdf.getPages().map((p) => p.node.normalizedEntries().Contents.asArray().map((ref) => {
      const s = pdf.context.lookup(ref)
      return Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : (s as PDFContentStream).getUnencodedContents()).toString('latin1')
    }).join('\n'))
    const hash = createHash('sha256').update(streams.join('\n--page--\n')).digest('hex')
    expect({ events, hash }).toEqual(LEGACY_PRINT)
  })
})

describe('doodles', () => {
  const contentOf = (doc: PDFDocument, page: ReturnType<PDFDocument['addPage']>) =>
    page.node.normalizedEntries().Contents.asArray().map((ref) => Buffer.from((doc.context.lookup(ref) as PDFContentStream).getUnencodedContents()).toString('latin1')).join('\n')
  const doodle = (rotation = 0): DoodleEl => ({
    id: 'dd', type: 'doodle', rotation, box: { x: 20, y: 30, w: 50, h: 40 },
    strokes: [{ color: '#c0392b', width: 0.02, pts: [0.1, 0.2, 0.5, 0.9, 1, 0.1] }, { color: '#2f6fd6', width: 0.04, pts: [0.5, 0.5] }],
  })
  async function drawOne(el: Element) {
    const book = sampleBook()
    const doc = await PDFDocument.create()
    const page = doc.addPage([mmToPt(book.trim.w + 2 * book.bleed), mmToPt(book.trim.h + 2 * book.bleed)])
    const events: TraceEvent[] = []
    const ctx: DrawContext = { doc, page, pageIndex: 0, book, deps: fakeDeps((e) => events.push(e)).deps, dpi: 300, quality: 0.8, cache: newAssetCache(), embedded: new Map() }
    await drawElement(ctx, el)
    return { text: contentOf(doc, page), events }
  }

  test('traces one event per doodle and strokes each path with a round cap and no fill', async () => {
    const el = doodle()
    const { text, events } = await drawOne(el)
    expect(events).toEqual([{ page: 0, type: 'doodle', strokes: 2 }])
    const ops = text.split('\n').filter((o) => o !== '')
    expect(ops.filter((o) => o === 'S')).toHaveLength(2)
    expect(ops.filter((o) => /^(f|F|B|b|f\*|B\*)$/.test(o))).toHaveLength(0)
    expect(ops.filter((o) => o === '1 J')).toHaveLength(2)
    expect(ops.filter((o) => o === '1 j').length).toBeGreaterThan(0)
    // pdf-lib writes the width after the mm → pt scale matrix, so the printed width is `w` × that scale.
    const widths = ops.filter((o) => / w$/.test(o)).map((o) => parseFloat(o) * mmToPt(1))
    expect(widths[0]).toBeCloseTo(mmToPt(0.02 * 50), 3)
    expect(widths[1]).toBeCloseTo(mmToPt(0.04 * 50), 3)
    expect(ops).toContain('0.7529411764705882 0.2235294117647059 0.16862745098039217 RG')
  })

  /** The numeric operands of each `cm` and `m` operator, in order. */
  const nums = (o: string) => o.split(' ').slice(0, -1).map(Number)
  const opsOf = (text: string) => text.split('\n').filter((o) => o !== '')

  test('each path starts where the screen draws it: box mm from the top-left, y down, in pt', async () => {
    const el = doodle()
    const ops = opsOf((await drawOne(el)).text)
    const k = mmToPt(1), H = mmToPt(el.box.h)
    const moves = ops.map((o, i) => [o, i] as const).filter(([o]) => / m$/.test(o))
    expect(moves).toHaveLength(el.strokes.length)
    el.strokes.forEach((s, n) => {
      const [, i] = moves[n]
      // strokePath's first point, in box mm.
      const [, x0, y0] = /^M(\S+) (\S+?)(?=[A-Za-z])/.exec(strokePath(s.pts, el.box.w, el.box.h))!.map(Number)
      expect(x0).toBeCloseTo(s.pts[0] * el.box.w, 3)
      expect(y0).toBeCloseTo(s.pts[1] * el.box.h, 3)
      const [mx, my] = nums(moves[n][0])
      expect(mx).toBeCloseTo(x0, 3)
      expect(my).toBeCloseTo(y0, 3)
      // The path's own cm (after its q, inside the frame): to the box's top edge, then mm → pt with y flipped.
      const q = ops.slice(0, i).lastIndexOf('q')
      const cms = ops.slice(q, i).filter((o) => / cm$/.test(o)).map(nums)
      expect(cms.length).toBeGreaterThan(0)
      let [px, py] = [mx, my] // the last cm applies first
      for (const [a, b, c, d, e, f] of cms.reverse()) [px, py] = [a * px + c * py + e, b * px + d * py + f]
      expect(px).toBeCloseTo(mmToPt(x0), 3) // x0 mm right of the box's left edge
      expect(py).toBeCloseTo(H - mmToPt(y0), 3) // y0 mm down from its top edge (the frame's origin is the bottom-left)
      expect(px / k).toBeCloseTo(x0, 3)
    })
  })

  test('a rotated doodle draws inside its rotation', async () => {
    const { text } = await drawOne(doodle(20))
    const r = (-20 * Math.PI) / 180
    const rot = opsOf(text).filter((o) => / cm$/.test(o)).map(nums)
      .find(([a, b, c, d, e, f]) => Math.abs(a - Math.cos(r)) < 1e-9 && Math.abs(b - Math.sin(r)) < 1e-9 && Math.abs(c + Math.sin(r)) < 1e-9 && Math.abs(d - Math.cos(r)) < 1e-9 && e === 0 && f === 0)
    expect(rot).toBeDefined()
    // It comes before the strokes.
    const ops = opsOf(text)
    expect(ops.findIndex((o) => / cm$/.test(o) && nums(o)[1] !== 0)).toBeLessThan(ops.findIndex((o) => / m$/.test(o)))
  })

  test('a doodle on a page of a built book is traced', async () => {
    const b = sampleBook()
    b.pages[2].elements.push(doodle(20))
    const events: TraceEvent[] = []
    await buildPdf(b, print, fakeDeps((e) => events.push(e)).deps, null)
    expect(events).toContainEqual({ page: 2, type: 'doodle', strokes: 2 })
  })
})

/** Captured from the exporter before pieces were printed (commit c0ddf57): a book without pieces must not change. */
const LEGACY_PRINT = {
  events: [
    { page: 0, type: 'text', text: 'Goa with the gang' },
    { page: 1, type: 'text', text: 'Who was on this trip' },
    { page: 1, type: 'text', text: 'CREW' },
    { page: 1, type: 'text', text: '2024' },
    { page: 2, type: 'text', text: 'For the sunrise swim. नमस्ते' },
    { page: 3, type: 'text', text: 'Day 1 · Saturday' },
    { page: 3, type: 'text', text: 'Morning' },
    { page: 3, type: 'sticker', id: 'tw:1f3d6', vector: true },
  ],
  hash: '894e35529a5007232548edf1c7b193088663326d92a59e3342a861c25f88ff2f',
}
