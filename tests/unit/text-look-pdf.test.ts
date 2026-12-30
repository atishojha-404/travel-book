// Bold, italic and even edges of a text box in the PDF: the letters' shapes, where they stand, and what is asked of the device.
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { graphemes } from '../../src/core/graphemes'
import { newBook, type Element, type ExportSettings, type FontId, type Page } from '../../src/core/model'
import { buildPdf, type ExportDeps } from '../../src/core/pdf/export'
import type { DeviceLetters } from '../../src/core/pdf/letters'
import { fontMetrics, layoutText, shapeToPath, type TextLine } from '../../src/core/pdf/text'
import { OUTLINE_EM, SLANT } from '../../src/core/textLook'
import { deviceLetters } from '../../src/platform/letters'

const buf = (name: string) => { const b = readFileSync(`public/fonts/${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('Caveat-VariableFont_wght'), kalam: buf('Kalam-Regular'), 'special-elite': buf('SpecialElite-Regular'), 'patrick-hand': buf('PatrickHand-Regular'),
  shadows: buf('ShadowsIntoLight-Regular'), amatic: buf('AmaticSC-Bold'), playfair: buf('PlayfairDisplay-VariableFont_wght'), nunito: buf('Nunito-VariableFont_wght'),
}
const kalamBold = buf('Kalam-Bold')
const WEIGHT: FontId[] = ['caveat', 'nunito', 'playfair'], OUTLINE: FontId[] = ['patrick-hand', 'shadows', 'special-elite']

type Text = Extract<Element, { type: 'text' }>
const textEl = (text: string, more: Partial<Text> = {}): Text =>
  ({ id: 't', type: 'text', box: { x: 20, y: 40, w: 100, h: 60 }, rotation: 0, text, font: 'caveat', sizePt: 20, color: '#2b3a67', align: 'left', ...more })
const print: ExportSettings = { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }
const depsOf = (more: Partial<ExportDeps> = {}): ExportDeps => ({ fonts, kalamBold, loadImage: async () => null, loadSticker: async () => null, ...more })
const pageOf = (...elements: Element[]): Page => ({ id: 'p', kind: 'content', background: 'plain', elements })
const code = async (deps: ExportDeps, ...els: Element[]) => {
  const pdf = await PDFDocument.load(await buildPdf(newBook('Trip', 'Me'), print, deps, null, { pages: [pageOf(...els)] })), out: string[] = []
  for (const [, o] of pdf.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream && !o.dict.get(PDFName.of('Type'))) out.push(Buffer.from(decodePDFRawStream(o).decode()).toString('latin1'))
  return out.join('\n')
}
/** The points of a path, y down. */
const points = (d: string) => [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }))
const pen = (l: TextLine) => l.x + l.width
const LONG = 'We walked up the valley for three long days and slept under the stars by the river'

describe('a bold weight', () => {
  test('is wider and of other shapes, and leaves the plain letters as they are, whichever is asked for first', () => {
    for (const id of WEIGHT) {
      const file = fonts[id].slice(0), bold = shapeToPath('Hello world', file, 100, undefined, undefined, { weight: 700 })
      const plain = shapeToPath('Hello world', file, 100)
      expect(plain, id).toEqual(shapeToPath('Hello world', fonts[id].slice(0), 100))
      expect(bold.d, id).not.toBe(plain.d)
      expect(bold.width, id).toBeGreaterThan(plain.width)
      expect(fontMetrics(file, 700)).toEqual(fontMetrics(file))
    }
  })
  test('breaks lines by its own widths', () => {
    const f = { primary: fonts.nunito, fallback: kalamBold, weight: 700 as const }
    for (const l of layoutText(LONG, f, 20, 200, 'left').lines) expect(l.width).toBeCloseTo(shapeToPath(l.text, fonts.nunito, 20, kalamBold, undefined, { weight: 700 }).width, 9)
  })
  test('draws Kalam from its bold file, also for the letters it lends the fonts with a weight', async () => {
    const lineOf = async (font: FontId, text: string, bold?: true) => code(depsOf(), textEl(text, { font, ...(bold ? { bold } : {}) }))
    const as = (kalam: ArrayBuffer) => ({ ...fonts, kalam })
    expect(await lineOf('kalam', 'Hi नमस्ते', true)).toBe(await code(depsOf({ fonts: as(kalamBold) }), textEl('Hi नमस्ते', { font: 'kalam' })))
    for (const id of WEIGHT) {
      expect(await lineOf(id, 'नमस्ते', true), id).toBe(await code(depsOf({ fonts: as(kalamBold) }), textEl('नमस्ते', { font: id })))
      expect(await lineOf(id, 'नमस्ते', true), id).not.toBe(await lineOf(id, 'नमस्ते'))
    }
    // An outlined font borrows the usual letters, and Amatic SC is as it was.
    expect((await lineOf('amatic', 'Hi नमस्ते', true))).toBe(await lineOf('amatic', 'Hi नमस्ते'))
  })
})

describe('an outline', () => {
  test('goes around the usual letters, borrowed ones too, with round joins, and moves nothing', async () => {
    for (const font of OUTLINE) {
      const plain = await code(depsOf(), textEl('Hi नमस्ते', { font })), bold = await code(depsOf(), textEl('Hi नमस्ते', { font, bold: true }))
      expect(bold, font).toMatch(/\n1 j\n/)
      expect(bold, font).toContain(`\n${OUTLINE_EM * 20} w\n`)
      expect(bold.match(/\nB\n/g), font).toHaveLength(1)
      expect(plain, font).not.toMatch(/\nB\n| RG\n|[1-9] w\n/)
      const curves = (s: string) => s.match(/^[-\d. ]+ [mlc]$/gm)
      expect(curves(bold), font).toEqual(curves(plain))
    }
  })
  test('is what makes Kalam bold where its bold file was not given', async () => {
    expect(await code(depsOf({ kalamBold: undefined }), textEl('Hi', { font: 'kalam', bold: true }))).toContain(`\n${OUTLINE_EM * 20} w\n`)
    expect(await code(depsOf(), textEl('Hi', { font: 'kalam', bold: true }))).not.toMatch(/\nB\n|[1-9] w\n/)
  })
})

describe('italic', () => {
  test('leans every point by its height, and changes no width or break', () => {
    const f = { primary: fonts.caveat, fallback: fonts.kalam }
    for (const t of ['Hello gypsy', 'र्कि कुर्सी']) {
      const plain = shapeToPath(t, fonts.caveat, 40, fonts.kalam), it = shapeToPath(t, fonts.caveat, 40, fonts.kalam, undefined, { slant: SLANT })
      const a = points(plain.d), b = points(it.d)
      expect(b).toHaveLength(a.length)
      b.forEach((p, i) => { expect(p.y).toBe(a[i].y); expect(p.x).toBeCloseTo(a[i].x - a[i].y * SLANT, 2) })
      expect(it.width).toBe(plain.width)
    }
    const at = (more: object) => layoutText(LONG, { ...f, ...more }, 20, 150, 'center').lines.map(({ text, x, width }) => ({ text, x, width }))
    expect(at({ slant: SLANT })).toEqual(at({}))
  })
  test('is drawn, alone and with bold', async () => {
    const seen = await Promise.all([{}, { italic: true }, { bold: true }, { bold: true, italic: true }].map((m) => code(depsOf(), textEl('Goa', m as Partial<Text>))))
    expect(new Set(seen).size).toBe(4)
  })
})

describe('even edges', () => {
  const f = { primary: fonts.caveat, fallback: fonts.kalam }
  const both = (t: string, w = 150, more: object = {}) => ({ left: layoutText(t, { ...f, ...more }, 20, w, 'left', undefined, 'screen').lines, even: layoutText(t, { ...f, ...more }, 20, w, 'justify').lines })
  test('every line but the last of a paragraph ends at the edge, the room shared equally among its spaces', () => {
    const { left, even } = both(`${LONG}\n${LONG}`)
    expect(even.map((l) => l.text)).toEqual(left.map((l) => l.text))
    const last = [left.length / 2 - 1, left.length - 1]
    expect(left.length).toBeGreaterThan(5)
    even.forEach((l, i) => {
      if (last.includes(i)) return expect(l).toEqual(left[i])
      expect(l.x).toBe(0)
      expect(pen(l)).toBeCloseTo(150, 6)
      const n = l.text.split(' ').length - 1, share = (150 - left[i].width) / n
      const a = points(left[i].d), b = points(l.d), steps = b.map((p, k) => (p.x - a[k].x) / share)
      for (const s of steps) expect(Math.abs(s - Math.round(s))).toBeLessThan(0.01)
      expect([...new Set(steps.map(Math.round))]).toEqual(Array.from({ length: n + 1 }, (_, k) => k))
    })
  })
  test('a line without spaces stays, and blank lines and an empty text are safe', () => {
    const { left, even } = both('Supercalifragilisticexpialidocious yes', 60)
    expect(even).toEqual(left)
    for (const t of ['', '\n\n', 'one\n\ntwo', '   ', ' \n ']) expect(both(t).even, JSON.stringify(t)).toEqual(both(t).left)
  })
  test('several spaces together each take their share, and those a line ends with take none', () => {
    const { left, even } = both('one  two three     four five six', 60)
    expect(even.length).toBeGreaterThan(2)
    even.slice(0, -1).forEach((l, i) => { if (left[i].text.trimEnd().includes(' ')) expect(Math.max(...points(l.d).map((p) => p.x))).toBeGreaterThan(55) })
    // Only spaces after it: still a paragraph's last line.
    const end = both(`one two${' '.repeat(40)}`, 60)
    expect(end.even).toEqual(end.left)
  })
  test('a no-break space takes its share, as on screen, and no line ends at it', () => {
    const { left, even } = both('a\u00a0b cc dddddddddddd', 60)
    const a = points(left[0].d), b = points(even[0].d)
    expect(left[0].text).toBe('a\u00a0b cc')
    const moved = new Set(b.map((p, i) => Math.round((p.x - a[i].x) * 100) / 100))
    expect(moved.size).toBe(3)
    expect(pen(even[0])).toBeCloseTo(60, 6)
    expect(both('Il faisait beau\u00a0: tout magnifique', 95).even.map((l) => l.text)).toEqual(['Il faisait', 'beau\u00a0: tout', 'magnifique'])
  })
  test('the device\'s letters stand in their place in the line', () => {
    const device = { width: (t: string) => graphemes(t).length }
    const { left, even } = both('Hi 😀 there and then on we went', 120, { device })
    const n = left[0].text.split(' ').length - 1
    expect(left[0].pics).toHaveLength(1)
    expect(even[0].pics![0].x).toBeCloseTo(left[0].pics![0].x + (120 - left[0].width) / n, 6)
    expect(even[0].pics![0].width).toBe(20)
    expect(pen(even[0])).toBeCloseTo(120, 6)
  })
  test('is drawn for a text that can have it, and any other is drawn from the left', async () => {
    const plain = await code(depsOf(), textEl(LONG))
    expect(await code(depsOf(), textEl(LONG, { justify: true }))).not.toBe(plain)
    for (const t of [`${LONG} שרה`, `${LONG} 東京`, `${LONG}\tx`]) expect(await code(depsOf(), textEl(t, { justify: true })), t).toBe(await code(depsOf(), textEl(t)))
  })
})

describe('lines break where the screen breaks them', () => {
  const f = { primary: fonts['patrick-hand'], fallback: fonts.kalam }, w = (62 * 72) / 25.4
  const lines = (t: string, width = w, align: 'left' | 'right' | 'center' = 'left') => layoutText(t, f, 12, width, align, undefined, 'screen').lines
  const HYPHENS = 'It was a three-day walk over the well-known half-forgotten mountain-side path to the lake-side tea-house and back again-slowly we went on.'
  test('after a hyphen and beside a long dash', () => {
    // As Chromium shows it.
    expect(lines(HYPHENS).map((l) => l.text)).toEqual([
      'It was a three-day walk over the well-', 'known half-forgotten mountain-side', 'path to the lake-side tea-house and back', 'again-slowly we went on.',
    ])
    expect(lines('early—very early', 45).map((l) => l.text)).toEqual(['early—', 'very early'])
  })
  test('the spaces a paragraph starts with stay, those a line ends with hang', () => {
    const [plain] = lines('We went'), [indented, next] = lines('   We went\n  home')
    expect(indented.text).toBe('   We went')
    expect(Math.min(...points(indented.d).map((p) => p.x))).toBeGreaterThan(Math.min(...points(plain.d).map((p) => p.x)) + 5)
    expect(next.text).toBe('  home')
    expect(lines(`home${' '.repeat(200)}`)).toHaveLength(1)
    // As in Chromium: they count up to the edge of the box, and the words never leave it.
    for (const align of ['right', 'center'] as const) {
      expect(lines(`home${' '.repeat(200)}`, w, align)[0].x, align).toBeCloseTo(0, 9)
      const [bare, spaced] = [lines('home', w, align)[0], lines('home  ', w, align)[0]]
      expect(spaced.x, align).toBeCloseTo(bare.x - (spaced.width - bare.width) / (align === 'right' ? 1 : 2), 9)
    }
    expect(lines(`one${' '.repeat(200)}two`, w, 'right').map((l) => l.text)).toEqual(['one', 'two'])
  })
  test('a soft hyphen shows only where a line ends at it', () => {
    const [a, b] = lines('extra\u00adordinary', 50)
    expect([a.text, b.text]).toEqual([expect.stringMatching(/^extra\u00ad[-\u2010]$/), 'ordinary'])
    expect(lines('extra\u00adordinary').map((l) => l.text)).toEqual(['extra\u00adordinary'])
  })
  test('in the PDF for each look, while a plain text prints as it always did', async () => {
    const box = { x: 20, y: 40, w: 62, h: 60 }, at = (text: string, more: Partial<Text> = {}) => code(depsOf(), textEl(text, { font: 'patrick-hand', sizePt: 12, box, ...more }))
    const broken = lines(HYPHENS).map((l) => l.text).join('\n')
    for (const more of [{ bold: true }, { italic: true }] as const) expect(await at(HYPHENS, more)).toBe(await at(broken, more))
    expect(await at(HYPHENS)).toBe(await at('It was a three-day walk over the\nwell-known half-forgotten\nmountain-side path to the lake-side\ntea-house and back again-slowly we went\non.'))
    expect(await at('   We went')).toBe(await at('We went'))
  })
})

describe('what stays as it is', () => {
  test('a line an export adds to a cover takes no look', async () => {
    for (const more of [{ label: true as const }, { role: 'copy-name' as const }]) {
      const el = textEl('Asha', { ...more, font: 'shadows' })
      expect(await code(depsOf(), { ...el, bold: true, italic: true, justify: true })).toBe(await code(depsOf(), el))
    }
  })
  test('a plain text needs no bold file and is drawn as before', async () => {
    const el = textEl(`Dear diary, नमस्ते ${LONG}`)
    expect(await code(depsOf({ kalamBold: undefined }), el)).toBe(await code(depsOf(), el))
  })
})

describe('letters the device draws', () => {
  const device = () => ({
    ready: vi.fn(async () => true), width: vi.fn((t: string) => graphemes(t).length), lacks: vi.fn(() => false),
    draw: vi.fn((_t: string, _f: FontId, px: number) => { const n = Math.round(px); return { rgba: new Uint8ClampedArray(4 * n * n).fill(255), w: n, h: n, left: 0, baseline: n } }),
  }) satisfies DeviceLetters
  const looks = async (more: Partial<Text>) => { const d = device(); await code(depsOf({ letters: d }), textEl('Hi 你', more)); return d }
  test('are asked for in the text\'s look, and a plain text asks as before', async () => {
    const plain = await looks({})
    expect(plain.ready.mock.calls).toEqual([['Hi 你', 'caveat']])
    for (const c of [...plain.width.mock.calls, ...plain.lacks.mock.calls]) expect(c).toHaveLength(2)
    expect(plain.draw.mock.calls[0]).toHaveLength(4)
    const cases: [Partial<Text>, object][] = [
      [{ bold: true }, { weight: 700 }], [{ italic: true }, { italic: true }], [{ font: 'shadows', bold: true, italic: true }, { outline: OUTLINE_EM, italic: true }],
    ]
    for (const [more, look] of cases) {
      const d = await looks(more)
      for (const fn of [d.ready, d.width, d.draw, d.lacks]) for (const c of fn.mock.calls as unknown[][]) expect(c.at(-1)).toEqual(look)
    }
    expect((await looks({ font: 'amatic', bold: true })).draw.mock.calls[0]).toHaveLength(4)
  })
  test('are made once for each look', async () => {
    const d = device()
    await code(depsOf({ letters: d }), textEl('你'), textEl('你', { bold: true }), textEl('你', { italic: true }), textEl('你', { bold: true }))
    expect(d.draw).toHaveBeenCalledTimes(3)
  })
})

describe('the browser\'s canvas', () => {
  afterEach(() => vi.unstubAllGlobals())
  const canvas = () => {
    const did: string[] = []
    const ctx = {
      canvas: { width: 0, height: 0 }, font: '', lineWidth: 0, lineJoin: '', fillRect() {},
      fillText(t: string) { did.push(`fill ${t} ${ctx.font.split(' ').slice(0, -1).join(' ').split('px')[0]}`) },
      strokeText(t: string) { did.push(`stroke ${t} ${ctx.lineWidth} ${ctx.lineJoin}`) },
      measureText: (t: string) => ({ width: (ctx.font.includes('700') ? 12 : 10) * t.length, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: w === 2 ? Uint8ClampedArray.from([0x40, 0x80, 0xc0, 255, 0, 0, 0, 0]) : new Uint8ClampedArray(4 * w * h) }),
    }
    const load = vi.fn(async (_font: string, _text: string) => {})
    vi.stubGlobal('document', { createElement: (t: string) => (t === 'canvas' ? { getContext: () => ctx } : { dataset: {} }), head: { appendChild() {} }, fonts: { load } })
    return { did, load, d: deviceLetters() }
  }
  test('writes in the weight and slant, and strokes the outline, but not of an emoji', async () => {
    const { did, load, d } = canvas()
    d.draw('你', 'caveat', 100, '#000000')
    d.draw('你', 'caveat', 100, '#000000', { weight: 700, italic: true })
    expect(did).toEqual([expect.stringMatching(/^fill 你 400 100/), expect.stringMatching(/^fill 你 italic 700 100/)])
    did.length = 0
    const plain = d.draw('你', 'shadows', 100, '#000000')!, wide = d.draw('你', 'shadows', 100, '#000000', { outline: 0.04 })!
    expect(did.filter((x) => x.startsWith('stroke'))).toEqual(['stroke 你 4 round'])
    // Room for the half of it that is outside, and the letters still at the pen.
    expect([wide.w - plain.w, wide.h - plain.h, wide.left - plain.left, wide.baseline - plain.baseline]).toEqual([4, 4, -2, 2])
    did.length = 0
    d.draw('😀', 'shadows', 100, '#000000', { outline: 0.04 })
    d.draw('❤\ufe0f', 'shadows', 100, '#000000', { outline: 0.04 })
    expect(did.filter((x) => x.startsWith('stroke'))).toEqual([])
    // A sign that is no picture unless asked for is outlined on screen, so here too.
    d.draw('☂', 'shadows', 100, '#000000', { outline: 0.04 })
    expect(did.filter((x) => x.startsWith('stroke'))).toEqual(['stroke ☂ 4 round'])
    await d.ready('你', 'caveat', { weight: 700 })
    expect(load.mock.calls[0][0]).toMatch(/^700 /)
  })
  test('keeps the widths of each look apart', () => {
    const { d } = canvas()
    expect([d.width('你', 'caveat'), d.width('你', 'caveat', { weight: 700 }), d.width('你', 'caveat')]).toEqual([0.05, 0.06, 0.05])
  })
})
