// Long texts: each letter stored once in a PDF, and every one where the outlines of a short text would have it.
import { readFileSync } from 'node:fs'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { newBook, type Book, type Element, type ExportSettings, type FontId, type Page } from '../../src/core/model'
import { bookletFiles, type BookletSettings } from '../../src/core/pdf/booklet'
import { buildBookletPdf } from '../../src/core/pdf/bookletPdf'
import { buildCoverPdf } from '../../src/core/pdf/coverSheet'
import { buildPdf, type ExportDeps } from '../../src/core/pdf/export'
import { layoutText } from '../../src/core/pdf/text'
import { readPdf } from './readSheets'

/** From how many characters on a text is long; the same page is drawn as outlines when it is out of reach. */
const limit = vi.hoisted(() => ({ at: 100 }))
vi.mock('../../src/core/pdf/stored', async (original) => ({ ...await original<object>(), get LONG_TEXT() { return limit.at } }))
beforeEach(() => { limit.at = 100 })

const buf = (name: string) => { const b = readFileSync(`public/fonts/${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('Caveat-VariableFont_wght'), kalam: buf('Kalam-Regular'), 'special-elite': buf('SpecialElite-Regular'), 'patrick-hand': buf('PatrickHand-Regular'),
  shadows: buf('ShadowsIntoLight-Regular'), amatic: buf('AmaticSC-Bold'), playfair: buf('PlayfairDisplay-VariableFont_wght'), nunito: buf('Nunito-VariableFont_wght'),
}
const deps: ExportDeps = { fonts, kalamBold: buf('Kalam-Bold'), loadImage: async () => null, loadSticker: async () => null }
const print: ExportSettings = { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }

type Text = Extract<Element, { type: 'text' }>
const textEl = (text: string, more: Partial<Text> = {}): Text =>
  ({ id: 't', type: 'text', box: { x: 20, y: 20, w: 100, h: 120 }, rotation: 0, text, font: 'special-elite', sizePt: 12, color: '#2b3a67', align: 'left', ...more })
const pageOf = (...elements: Element[]): Page => ({ id: 'p', kind: 'content', background: 'plain', elements })
const bookOf = (...pages: Page[]): Book => ({ ...newBook('Trip', 'Me'), pages })
const build = (...pages: Page[]) => buildPdf(bookOf(...pages), print, deps, null, { pages })
const LONG = 'We walked up the valley for three long days and slept under the stars by the river. Then Zoë, our guide, found 2 “quiet” huts & a café.\nHome, at last!'
const words = (n: number) => Array.from({ length: n }, (_, i) => LONG.split(/\s+/)[(i * 7) % 27]).join(' ')

type M = number[]
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
]
/** What one fill draws: its points on the page (pt), colour, line width there if it has an outline, and whether it is a stored letter. */
interface Shape { pts: { x: number; y: number }[]; color: string; line: number; stored: boolean }
/** A form that brings nothing with it is a letter; the others are whole pages. */
const isLetter = (form: PDFRawStream) => form.dict.lookup(PDFName.of('Resources'), PDFDict).keys().length === 0
/** Everything filled on a page, whether written there or in a form. */
function shapesOf(doc: PDFDocument, index = 0): Shape[] {
  const out: Shape[] = [], node = doc.getPage(index).node
  const text = (s: PDFRawStream) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')
  const run = (code: string, res: PDFDict, m: M, color: string, stored: boolean) => {
    const stack: [M, string, number][] = []
    let args: string[] = [], pts: Shape['pts'] = [], w = 1
    for (const t of code.split(/\s+/)) {
      if (/^[-\d.[]/.test(t) || t[0] === '/') { args.push(t); continue }
      const n = args.map(Number)
      if (t === 'q') stack.push([m, color, w])
      else if (t === 'Q') [m, color, w] = stack.pop()!
      else if (t === 'cm') m = mul(m, n)
      else if (t === 'rg') color = args.join(' ')
      else if (t === 'w') w = n[0]
      else if ('mlvc'.includes(t) && t) for (let i = 0; i < n.length; i += 2) pts.push({ x: m[0] * n[i] + m[2] * n[i + 1] + m[4], y: m[1] * n[i] + m[3] * n[i + 1] + m[5] })
      else if (t === 'f' || t === 'B') { out.push({ pts, color, line: t === 'B' ? w * Math.hypot(m[0], m[1]) : 0, stored }); pts = [] }
      else if (t === 'Do') {
        const form = res.lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of(args[0].slice(1))) as PDFRawStream
        const own = form.dict.lookup(PDFName.of('Matrix'), PDFArray).asArray().map((v) => (v as PDFNumber).asNumber())
        run(text(form), form.dict.lookup(PDFName.of('Resources'), PDFDict), mul(m, own), color, isLetter(form))
      }
      args = []
    }
  }
  const contents = node.Contents() as PDFArray
  run(contents.asArray().map((_, i) => text(contents.lookup(i) as PDFRawStream)).join('\n'), node.Resources()!, [1, 0, 0, 1, 0, 0], '', false)
  return out
}
const shapes = async (bytes: Uint8Array | Promise<Uint8Array>, index = 0) => shapesOf(await PDFDocument.load(await bytes), index)
/** The letters stored in a file. */
const forms = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).context.enumerateIndirectObjects()
  .filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Form') && isLetter(o))
/** The page drawn as it is, and as outlines. */
async function bothWays(make: () => Promise<Uint8Array>) {
  const now = await make()
  limit.at = Infinity
  const before = await make()
  limit.at = 100
  return { now, before }
}
const INK = '0.16862745098039217 0.22745098039215686 0.403921568627451'
const ink = (s: Shape[]) => s.filter((x) => x.color === INK)

describe('every letter', () => {
  const looks: [string, Partial<Text>][] = [['plain', {}], ['bold', { bold: true }], ['italic', { italic: true }], ['both', { bold: true, italic: true }], ['even edges', { justify: true }], ['turned', { rotation: 17, align: 'right' }]]
  test.each(looks)('%s: stands where its outline would, as large and in the same shape', async (_name, more) => {
    for (const font of Object.keys(fonts) as FontId[]) {
      const { now, before } = await bothWays(() => build(pageOf(textEl(LONG, { font, ...more }))))
      const a = ink(await shapes(now)), b = ink(await shapes(before))
      expect(a.length, font).toBeGreaterThan(80)
      expect(a.every((s) => s.stored), font).toBe(true)
      expect(b.some((s) => s.stored), font).toBe(false)
      const p = a.flatMap((s) => s.pts), q = b.flatMap((s) => s.pts)
      expect(p.length, font).toBe(q.length)
      // The outlines themselves are written to a thousandth.
      expect(Math.max(...p.map((v, i) => Math.max(Math.abs(v.x - q[i].x), Math.abs(v.y - q[i].y)))), font).toBeLessThan(0.00125)
      for (const s of a) expect(s.line, font).toBeCloseTo(b[0].line, 9)
    }
  })
  test('marks that stand off the baseline lean with their height', async () => {
    const { now, before } = await bothWays(() => build(pageOf(textEl('q\u0301\u0323 W\u0308\u0304 '.repeat(20), { font: 'nunito', italic: true }))))
    const p = ink(await shapes(now)).flatMap((s) => s.pts), q = ink(await shapes(before)).flatMap((s) => s.pts)
    expect(p.length).toBe(q.length)
    expect(Math.max(...p.map((v, i) => Math.hypot(v.x - q[i].x, v.y - q[i].y)))).toBeLessThan(0.002)
  })
  test('is stored once, over pages, sizes and colours, but apart for each look', async () => {
    const one = await forms(await build(pageOf(textEl(LONG))))
    // As many as there are different letters to see: spaces make none.
    expect(one).toHaveLength(new Set(LONG.replace(/\s/g, '')).size)
    const more = [{ sizePt: 30 }, { color: '#ff0000' }, { rotation: 5 }].map((m) => pageOf(textEl(LONG, m), textEl(LONG)))
    expect(await forms(await build(pageOf(textEl(LONG)), ...more))).toHaveLength(one.length)
    expect(await forms(await build(pageOf(textEl(LONG), textEl(LONG, { bold: true }), textEl(LONG, { italic: true }))))).toHaveLength(3 * one.length)
  })
})

describe('what stays outlines', () => {
  test('a text of 100 characters, and lines the export adds', async () => {
    const at = async (n: number, more: Partial<Text> = {}) => forms(await build(pageOf(textEl('a'.repeat(n), more))))
    expect(await at(100)).toHaveLength(0)
    expect(await at(101)).toHaveLength(1)
    expect(await at(101, { label: true })).toHaveLength(0)
    expect(await at(101, { role: 'copy-name' })).toHaveLength(0)
  })
  test('letters that join, all of a line in one shape, also among others', async () => {
    const text = `${LONG}\nHi नमस्ते कुर्सी there`
    for (const font of ['kalam', 'nunito'] as const) {
      const { now, before } = await bothWays(() => build(pageOf(textEl(text, { font }))))
      const a = ink(await shapes(now)), q = ink(await shapes(before)).flatMap((s) => s.pts), p = a.flatMap((s) => s.pts)
      expect(a.filter((s) => !s.stored), font).toHaveLength(1)
      expect(p.length, font).toBe(q.length)
      for (const v of p.slice(-1500)) expect(Math.min(...q.map((w) => Math.hypot(v.x - w.x, v.y - w.y))), font).toBeLessThan(0.002)
    }
    // Long dashes meet too.
    const dashes = ink(await shapes(await build(pageOf(textEl(LONG.replace('.', '———'), { font: 'nunito' }))))).filter((x) => !x.stored)
    expect(dashes).toHaveLength(1)
    expect(await forms(await build(pageOf(textEl('नमस्ते कुर्सी '.repeat(20)))))).toHaveLength(0)
  })
})

describe('every file', () => {
  /** That a file's ink is the same both ways, that its letters are stored, and that pdf.js finds them. */
  async function same(make: () => Promise<Uint8Array>, copies = 1) {
    const { now, before } = await bothWays(make)
    const a = ink(await shapes(now)), p = a.flatMap((s) => s.pts), q = ink(await shapes(before)).flatMap((s) => s.pts)
    expect(a.length).toBeGreaterThan(80)
    expect(a.every((s) => s.stored)).toBe(true)
    expect(p.length).toBe(q.length)
    expect(Math.max(...p.map((v, i) => Math.hypot(v.x - q[i].x, v.y - q[i].y)))).toBeLessThan(0.002)
    expect(await forms(now)).toHaveLength(copies * new Set(LONG.replace(/\s/g, '')).size)
    const [seen] = await readPdf(now)
    expect(seen.fills.filter((f) => f.color === '#2b3a67')).toHaveLength(a.length)
  }
  test('the home booklet, whose loose pages are deleted', async () => {
    const s: BookletSettings = { quality: 'print', perPerson: false, includePlainCopy: true, paper: 'A4', turn: 'short', stackAsItLies: false, booklets: 1 }
    const pages = Array.from({ length: 4 }, (_, i) => ({ ...pageOf(textEl(LONG)), id: String(i) }))
    await same(() => buildBookletPdf(bookOf(...pages), s, deps, bookletFiles(pages, s, null, () => '')[0]))
  })
  test('the cover sheet, whose two panels each bring their own', async () => {
    await same(() => buildCoverPdf(bookOf(), print, deps, pageOf(textEl(LONG)), pageOf(textEl(LONG)), 40, null, null), 2)
  })
})

test('a text of 10,000 words in the Vintage font is a small file, and its outlines are not made first', async () => {
  const text = words(10_000)
  const bytes = await build(pageOf(textEl(text)))
  expect(bytes.length).toBeLessThan(1_000_000)
  expect(layoutText(text.slice(0, 2000), { primary: fonts['special-elite'], fallback: fonts.kalam, apart: true }, 12, 300, 'left').lines.every((l) => l.d === '')).toBe(true)
}, 30_000)
