// Golden record of the covers as they were before the cover styles project: the four old designs in the four book
// styles must keep building, switching, restyling and printing exactly as recorded in tests/fixtures/cover-golden.json.
// The record is hashes, one per book, step and page, so a failure names all three. It is never re-recorded to make
// a change pass. (It was written by running this file with RECORD_COVER_GOLDEN=1.) Only the friends' copies of Kraft and
// Illustrated were recorded anew, when the name on them got its paper label, and the dedication pages, when the sample
// author got an example name (the same code still passed the old record); every other entry is as first written.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFObject } from 'pdf-lib'
import sharp from 'sharp'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ILLUSTRATIONS } from '../../src/core/illustrations'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { applyStyle, setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type CoverDesign, type ExportSettings, type FontId, type Page, type StyleId } from '../../src/core/model'
import { setPagePaper } from '../../src/core/ops'
import { buildCoverPdf } from '../../src/core/pdf/coverSheet'
import { buildPdf, pagesForCopy, type ExportDeps } from '../../src/core/pdf/export'
import { volumePages } from '../../src/core/pdf/volumes'

const FILE = 'tests/fixtures/cover-golden.json'
const RECORD = process.env.RECORD_COVER_GOLDEN === '1'

type Golden = Record<string, Record<string, Record<string, string>>> // book -> step -> page -> hash
const golden: Golden = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}
const recorded: Golden = {}

const STYLE_IDS: StyleId[] = ['diary', 'minimal', 'vintage', 'scrapbook']
const OLD_DESIGNS: CoverDesign[] = ['kraft', 'cloth', 'photo', 'illustrated']
const BOOKS = STYLE_IDS.flatMap((style) => OLD_DESIGNS.map((design) => ({ name: `${style} ${design}`, style, design })))

// ---- fixed ids -------------------------------------------------------------------------------------
// Every step numbers its new ids from 1 under its own name, so the ids (and the tape colours picked from them) of
// one step never depend on how many another step made.
let step = '', n = 0
const startStep = (name: string) => { step = name; n = 0 }
beforeEach(() => {
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `id-${step}-${++n}-x` as ReturnType<typeof crypto.randomUUID>)
})
afterEach(() => { vi.restoreAllMocks() })

// ---- the book --------------------------------------------------------------------------------------
const p2 = (v: number) => String(v).padStart(2, '0')
/** Two days of four photos; every third is portrait, and the first (the cover photo) is landscape. */
const items: MediaItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-${p2(5 + Math.floor(i / 4))}T${p2(9 + (i % 4))}:00:00`,
  camera: 'cam', orientation: 1, ...(i % 3 === 2 ? { width: 3000, height: 4000 } : { width: 4000, height: 3000 }),
}))

function build(style: StyleId, design: CoverDesign): Book {
  const b: Book = {
    ...newBook('Goa 2024', 'Anita'), theme: style,
    cover: { design, ...(design === 'cloth' ? { clothColor: '#6e2a35' } : {}), ...(design === 'illustrated' ? { illustration: 'beach' as const } : {}) },
    crew: [{ id: 'c1', name: 'Asha' }, { id: 'c2', name: 'Ben' }],
    photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id),
  }
  startStep('build')
  return autoLayout(b, items)
}

// ---- hashes ----------------------------------------------------------------------------------------
const hashOf = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)

/** The value with sorted keys and numbers rounded to a millionth, so neither key order nor the last bit of a sine shows. */
function canonical(v: unknown): unknown {
  if (typeof v === 'number') return +v.toFixed(6) + 0
  if (Array.isArray(v)) return v.map(canonical)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canonical(x)]))
}

/** A page's JSON hash, its made-up ids replaced by the order they appear in. */
function pageHash(p: Page): string {
  const seen = new Map<string, number>()
  return hashOf(JSON.stringify(canonical(p)).replace(/id-[a-z ]+-\d+-x/g, (id) => {
    if (!seen.has(id)) seen.set(id, seen.size)
    return `#${seen.get(id)}`
  }))
}

const pageHashes = (b: Book) => Object.fromEntries(b.pages.map((p, i) => [`${i} ${p.kind}`, pageHash(p)]))
/** The cover's and the back's hashes, once the pages between are seen to be the very same objects as `before`'s. */
function switchedHashes(b: Book, before: Book): Record<string, string> {
  expect(b.pages.length).toBe(before.pages.length)
  b.pages.forEach((p, i) => { if (p.kind !== 'cover' && p.kind !== 'back') expect(p).toBe(before.pages[i]) })
  return { cover: pageHash(pageOf(b, 'cover')), back: pageHash(pageOf(b, 'back')) }
}
const pageOf = (b: Book, kind: Page['kind']) => b.pages.find((p) => p.kind === kind)!

// ---- the PDF ---------------------------------------------------------------------------------------
const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('public/fonts/Caveat-VariableFont_wght.ttf'), kalam: buf('public/fonts/Kalam-Regular.ttf'),
  'special-elite': buf('public/fonts/SpecialElite-Regular.ttf'), 'patrick-hand': buf('public/fonts/PatrickHand-Regular.ttf'),
  shadows: buf('public/fonts/ShadowsIntoLight-Regular.ttf'), amatic: buf('public/fonts/AmaticSC-Bold.ttf'),
  playfair: buf('public/fonts/PlayfairDisplay-VariableFont_wght.ttf'), nunito: buf('public/fonts/Nunito-VariableFont_wght.ttf'),
}
const SCREEN: ExportSettings = { quality: 'screen', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }
/** Read up front: a drawing that fails to load is quietly left out of the page. */
const illustrations = Object.fromEntries(ILLUSTRATIONS.map((id) => [id, readFileSync(`public/illustrations/${id}.svg`, 'utf8')]))
const jpeg = sharp({ create: { width: 4, height: 4, channels: 3, background: '#4a7' } }).jpeg().toBuffer()

const rounded = (text: string) => text.replace(/(?<![\w-])-?\d+\.\d+(?![\w-])/g, (x) => String(+(+x).toFixed(3) + 0))

/**
 * The operators of a page or an embedded page as text, numbers rounded to a thousandth. What an operator only names
 * is written out in its place: a graphics state's dictionary (that is where opacity is), and an embedded page's box,
 * matrix and own operators. Images are numbered in the order they are first drawn.
 */
function drawing(doc: PDFDocument, contents: PDFObject | undefined, resources: PDFDict, images: Map<string, number>): string {
  const list = contents instanceof PDFArray ? contents.asArray() : [contents]
  const text = list.map((ref) => {
    const s = doc.context.lookup(ref)
    if (!(s instanceof PDFRawStream)) throw new Error('a page has contents that are not a stream')
    return Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')
  }).join('\n')
  const named = (kind: string, name: string) => resources.lookup(PDFName.of(kind), PDFDict).lookup(PDFName.of(name))
  return rounded(text)
    .replace(/\/(\S+) gs\b/g, (_, name: string) => `${rounded(String(named('ExtGState', name) as PDFDict))} gs`)
    .replace(/\/(\S+) Do\b/g, (_, name: string) => {
      const x = named('XObject', name)
      if (!(x instanceof PDFRawStream)) throw new Error(`${name} is not a stream`)
      if (x.dict.get(PDFName.of('Subtype')) !== PDFName.of('Form')) {
        if (!images.has(name)) images.set(name, images.size)
        return `image ${images.get(name)} Do`
      }
      const frame = rounded(`${x.dict.lookup(PDFName.of('BBox'))} ${x.dict.lookup(PDFName.of('Matrix'))}`)
      return `form ${frame} {\n${drawing(doc, x, x.dict.lookup(PDFName.of('Resources'), PDFDict), images)}\n} Do`
    })
}

/** The hash of a one-page PDF: what is drawn, and which photos were asked for and how. */
async function pdfHash(make: (deps: ExportDeps) => Promise<Uint8Array>): Promise<string> {
  const asked: unknown[] = []
  const deps: ExportDeps = {
    fonts,
    loadImage: async (...args) => { asked.push(args); return new Uint8Array(await jpeg) },
    loadSticker: async (id) => ({ kind: 'svg', text: readFileSync(`public/stickers/${id.slice(3)}.svg`, 'utf8') }),
    loadIllustration: async (id) => illustrations[id],
    onMissing: (id) => { throw new Error(`photo ${id} was not drawn`) },
    onMissingSticker: (id) => { throw new Error(`sticker ${id} was not drawn`) },
  }
  const doc = await PDFDocument.load(await make(deps))
  expect(doc.getPageCount()).toBe(1)
  const { node } = doc.getPage(0)
  const text = drawing(doc, node.get(PDFName.of('Contents')), node.Resources()!, new Map())
  expect(text.length).toBeGreaterThan(200)
  return hashOf(text + JSON.stringify(canonical(asked)))
}

const pagePdf = (b: Book, page: Page) => pdfHash((deps) => buildPdf(b, SCREEN, deps, null, { pages: [page] }))
const pdfHashes = async (b: Book) => ({ cover: await pagePdf(b, pageOf(b, 'cover')), back: await pagePdf(b, pageOf(b, 'back')) })
/** Long enough a book for a title on the spine. */
const INSIDE_PAGES = 120
const sheetPdf = (b: Book) =>
  pdfHash((deps) => buildCoverPdf(b, SCREEN, deps, pageOf(b, 'cover'), pageOf(b, 'back'), INSIDE_PAGES, null, null))

describe('covers made before the cover styles', () => {
  it.each(BOOKS)('$name: builds, switches, restyles, copies, splits and prints as recorded', async ({ name, style, design }) => {
    const built = build(style, design)
    const steps: Golden[string] = { built: pageHashes(built), 'built, PDF': await pdfHashes(built) }
    for (const other of OLD_DESIGNS.filter((d) => d !== design)) {
      startStep('there')
      const there = setCoverDesign(other)(built)
      steps[`to ${other}`] = switchedHashes(there, built)
      startStep('back')
      const again = setCoverDesign(design)(there)
      steps[`to ${other} and back`] = switchedHashes(again, built)
      steps[`to ${other} and back, PDF`] = await pdfHashes(again)
    }
    for (const other of STYLE_IDS.filter((x) => x !== style)) {
      startStep('there')
      const there = applyStyle(other)(built)
      steps[`style ${other}`] = pageHashes(there)
      steps[`style ${other}, PDF`] = await pdfHashes(there)
      startStep('back')
      steps[`style ${other} and back`] = pageHashes(applyStyle(style)(there))
    }

    // Asha's copy, with a cover photo of her own.
    startStep('copy')
    const own: Book = { ...built, crew: built.crew.map((c) => (c.name === 'Asha' ? { ...c, coverPhotoId: 'p5' } : c)) }
    const copy: Book = { ...own, pages: pagesForCopy(own, own.crew[0]) }
    steps.copy = pageHashes(copy)
    steps['copy, PDF'] = await pdfHashes(copy)

    startStep('volumes')
    const volumes = volumePages(built, pagesForCopy(built, null), 2)
    expect(volumes).toHaveLength(2)
    for (const [i, pages] of volumes.entries()) {
      const b: Book = { ...built, pages }
      steps[`volume ${i + 1}`] = { cover: pageHash(pageOf(b, 'cover')), back: pageHash(pageOf(b, 'back')) }
      steps[`volume ${i + 1}, PDF`] = { cover: await pagePdf(b, pageOf(b, 'cover')) }
    }

    steps['print shop, PDF'] = { softcover: await sheetPdf(built), hardcover: await sheetPdf({ ...built, printShop: { binding: 'hardcover' } }) }

    // Photo paper with a white wash: the owner's own on the cover, the usual one on the back.
    if (design === 'photo') {
      const washed = setPagePaper(pageOf(built, 'cover').id, { background: 'photo', bgPhotoId: 'p0', bgFade: 0.4 })(built)
      steps['washed, PDF'] = await pdfHashes(setPagePaper(pageOf(built, 'back').id, { background: 'photo', bgPhotoId: 'p1' })(washed))
    }
    recorded[name] = steps
    if (!RECORD) expect(steps).toEqual(golden[name])
  }, 60_000)

  it('the record tells the books apart', () => {
    const record = RECORD ? recorded : golden
    expect(Object.keys(record).sort()).toEqual(BOOKS.map((b) => b.name).sort())
    expect(new Set(Object.values(record).map((s) => s['built, PDF'].cover)).size).toBe(BOOKS.length)
  })
})

afterAll(() => { if (RECORD) writeFileSync(FILE, JSON.stringify(recorded, null, 1) + '\n') })
