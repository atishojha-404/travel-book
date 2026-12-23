// Letters the app's fonts lack (Chinese, Arabic, emoji): drawn by the device and placed in the PDF as pictures. The
// device is a stand-in here, whose every visible character is a square of one em on the baseline.
import { readFileSync } from 'node:fs'
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { graphemes } from '../../src/core/graphemes'
import { linePt } from '../../src/core/layout/coverLayout'
import { newBook, type Book, type Element, type ExportSettings, type FontId, type Page } from '../../src/core/model'
import { fitSlot } from '../../src/core/pieceText'
import { buildCoverPdf } from '../../src/core/pdf/coverSheet'
import { buildPdf, exportAll, type ExportDeps } from '../../src/core/pdf/export'
import { LETTER_MAX_PX, type DeviceLetters } from '../../src/core/pdf/letters'
import { spineText } from '../../src/core/pdf/printShop'
import { layoutText, lettersMissing, needsDevice, shapeToPath } from '../../src/core/pdf/text'
import { mmToPt } from '../../src/core/units'
import { deviceLetters } from '../../src/platform/letters'

const buf = (name: string) => { const b = readFileSync(`public/fonts/${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: Record<FontId, ArrayBuffer> = {
  caveat: buf('Caveat-VariableFont_wght'), kalam: buf('Kalam-Regular'), 'special-elite': buf('SpecialElite-Regular'), 'patrick-hand': buf('PatrickHand-Regular'),
  shadows: buf('ShadowsIntoLight-Regular'), amatic: buf('AmaticSC-Bold'), playfair: buf('PlayfairDisplay-VariableFont_wght'), nunito: buf('Nunito-VariableFont_wght'),
}
const FAMILY = '👨‍👩‍👧‍👦', FLAG = '🇳🇵', HAND = '👋🏽', KEY = '1️⃣', HEART = '❤️‍🔥'
const emoji = (s: string) => /\p{Extended_Pictographic}|\p{RI}|\u20e3/u.test(s)

function device<T extends Partial<DeviceLetters>>(over?: T) {
  return {
    ready: vi.fn(async () => true),
    width: vi.fn((text: string) => graphemes(text).length),
    draw: vi.fn((text: string, _font: FontId, px: number, color: string) => {
      const w = Math.round(px * graphemes(text).length), h = Math.round(px)
      const rgba = new Uint8ClampedArray(w * h * 4), ink = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
      for (let i = 0; i < rgba.length; i += 4) rgba.set(emoji(text) ? [255, (i / 4) % 256, 0, 255] : [...ink, i % 3 ? 128 : 255], i)
      return { rgba, w, h, left: 0, baseline: Math.round(px * 0.8) }
    }),
    lacks: vi.fn((_text: string, _font: FontId) => false), ...over,
  }
}
const depsOf = (letters?: DeviceLetters, more: Partial<ExportDeps> = {}): ExportDeps => ({ fonts, loadImage: async () => null, loadSticker: async () => null, ...(letters ? { letters } : {}), ...more })
const print: ExportSettings = { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }
const textEl = (text: string, more: Partial<Extract<Element, { type: 'text' }>> = {}): Element =>
  ({ id: text, type: 'text', box: { x: 20, y: 40, w: 120, h: 30 }, rotation: 0, text, font: 'caveat', sizePt: 20, color: '#2b3a67', align: 'left', ...more })
const pageOf = (...elements: Element[]): Page => ({ id: 'p', kind: 'content', background: 'plain', elements })
const book = (...elements: Element[]): Book => ({ ...newBook('Trip', 'Me'), pages: [{ id: 'c', kind: 'cover', background: 'plain', elements: [] }, pageOf(...elements), pageOf(), { id: 'b', kind: 'back', background: 'plain', elements: [] }] })
const make = (deps: ExportDeps, ...elements: Element[]) => buildPdf(newBook('Trip', 'Me'), print, deps, null, { pages: [pageOf(...elements)] })

/** Its pixels are unpacked only when a test reads them. */
interface Pic { w: number; h: number; readonly mask: Uint8Array; readonly rgb: Uint8Array; colourPixels: number }
async function look(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes), pics: Pic[] = [], code: string[] = []
  for (const [, o] of pdf.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream)) continue
    const n = (d: PDFDict, k: string) => (d.lookup(PDFName.of(k)) as PDFNumber).asNumber()
    if (o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) {
      const m = o.dict.lookup(PDFName.of('SMask'))
      if (!(m instanceof PDFRawStream)) continue
      const unpack = (x: PDFRawStream) => decodePDFRawStream(x).decode()
      pics.push({ w: n(m.dict, 'Width'), h: n(m.dict, 'Height'), get mask() { return unpack(m) }, get rgb() { return unpack(o) }, colourPixels: n(o.dict, 'Width') * n(o.dict, 'Height') })
    } else if (!o.dict.get(PDFName.of('Type'))) code.push(Buffer.from(decodePDFRawStream(o).decode()).toString('latin1'))
  }
  const text = code.join('\n')
  /** Where each picture is put: its box in the element's frame (pt). */
  const at = [...text.matchAll(/([-\d.]+) 0 0 ([-\d.]+) ([-\d.]+) ([-\d.]+) cm\s+\/Letters\S* Do/g)].map((m) => ({ w: +m[1], h: +m[2], x: +m[3], y: +m[4] }))
  return { pics, text, at }
}
const drawnTexts = (d: { draw: { mock: { calls: unknown[][] } } }) => d.draw.mock.calls.map((c) => c[0])

describe('which letters are the device\'s', () => {
  const f = (font: FontId) => ({ primary: fonts[font], fallback: fonts.kalam })
  test('none of a text the app can draw: Latin, accents of either kind, Devanagari, spaces and joiners', () => {
    for (const font of Object.keys(fonts) as FontId[]) for (const t of ["Asha's copy – “café” 24…", 'cafe\u0301', 'नमस्ते क्षत्रिय', 'a\u200db\u00a0c', '']) expect(lettersMissing(t, f(font)), `${font} ${t}`).toEqual([])
  })
  test('whole visible characters: families, flags, skin tones, keycaps', () => {
    expect(lettersMissing(`Hi ${FAMILY}${FLAG} ${HAND}${KEY} 1 你`, f('caveat'))).toEqual([FAMILY, FLAG, HAND, KEY, '你'])
  })
})

describe('text with letters the app\'s fonts lack', () => {
  test('text the app can draw never asks the device, and its PDF is the same byte for byte', async () => {
    const els = [textEl('Dear diary, नमस्ते'), { id: 's', type: 'stamp', box: { x: 10, y: 90, w: 40, h: 16 }, rotation: 3, lines: ['VISITED'], color: '#a23b2a' } as Element]
    vi.useFakeTimers({ now: 0, toFake: ['Date'] })
    try {
      const d = device()
      expect(Buffer.from(await make(depsOf(d), ...els)).equals(Buffer.from(await make(depsOf(), ...els)))).toBe(true)
      for (const fn of [d.ready, d.width, d.draw, d.lacks]) expect(fn).not.toHaveBeenCalled()
    } finally { vi.useRealTimers() }
  })

  test('Chinese beside Latin: a picture at 600 dpi in the ink\'s colour, after the word and on its baseline', async () => {
    const d = device(), { pics, at, text } = await look(await make(depsOf(d), textEl('Asha 你好')))
    expect(drawnTexts(d)).toEqual(['你', '好']) // each once, however often a book has it
    expect(d.draw.mock.calls[0][2]).toBeCloseTo((20 / 72) * 600, 5)
    expect(pics).toHaveLength(2)
    expect([pics[0].w, pics[0].h]).toEqual([167, 167])
    expect([...pics[0].rgb]).toEqual([0x2b, 0x3a, 0x67]) // one colour, once
    expect(new Set(pics[0].mask)).toEqual(new Set([128, 255]))
    const word = shapeToPath('Asha ', fonts.caveat, 20, fonts.kalam).width
    expect(at).toHaveLength(2)
    expect(at[0].x).toBeCloseTo(word, 2)
    expect(at[1].x).toBeCloseTo(word + 20, 2)
    expect(at[0].w).toBeCloseTo(20, 0)
    // The word's own path is put at the baseline; the picture's foot is 0.2 em below it.
    const l = layoutText('x', { primary: fonts.caveat }, 20, 500, 'left'), h = mmToPt(30)
    expect(at[0].y).toBeCloseTo(h - (h - l.lineHeight) / 2 - l.baseline - 4, 0)
    expect(text).toMatch(/ rg\n/)
  })

  test('stops and brackets are drawn with the letters beside them, whose font they take', async () => {
    const d = device()
    await make(depsOf(d), textEl('去北京。天气（好）', { sizePt: 12 }))
    expect(drawnTexts(d)).toEqual(['去', '北', '京。天', '气（好）'])
  })

  test('emoji keep their own colours, each family, flag and skin tone whole', async () => {
    const d = device(), { pics } = await look(await make(depsOf(d), textEl(`${FAMILY}${FLAG}${HAND}`), textEl(`${KEY} and ${HEART}`, { box: { x: 20, y: 90, w: 120, h: 30 } })))
    expect(drawnTexts(d)).toEqual([FAMILY, FLAG, HAND, KEY, HEART])
    expect(pics[0].colourPixels).toBe(pics[0].w * pics[0].h)
    expect(pics[0].rgb.length).toBe(3 * pics[0].colourPixels)
    expect([...pics[0].rgb.slice(0, 6)]).toEqual([255, 0, 0, 255, 1, 0])
  })

  test('a line with right-to-left letters is one picture; the lines beside it are not', async () => {
    const d = device()
    await make(depsOf(d), textEl('Dinner with سارة at 8\nthen home', { sizePt: 10 }))
    expect(drawnTexts(d)).toEqual(['Dinner with سارة at 8'])
  })

  test('Latin, Devanagari and Chinese in one line keep their fonts and their order', async () => {
    const d = device(), { at } = await look(await make(depsOf(d), textEl('Hi नमस्ते 你 ok 好')))
    expect(drawnTexts(d)).toEqual(['你', '好'])
    const w = (t: string) => shapeToPath(t, fonts.caveat, 20, fonts.kalam).width
    expect(at[0].x).toBeCloseTo(w('Hi नमस्ते '), 1)
    expect(at[1].x).toBeCloseTo(w('Hi नमस्ते ') + 20 + w(' ok '), 1)
  })

  test('a tab or a carriage return is a space, not a box, and no letter', async () => {
    const d = device({ draw: vi.fn(() => ({ rgba: new Uint8ClampedArray(0), w: 0, h: 0, left: 0, baseline: 0 })) }), missing: string[] = []
    const { pics } = await look(await make(depsOf(d, { onMissingLetters: (t) => missing.push(t) }), textEl('a\tb\r')))
    expect([pics.length, missing]).toEqual([0, []])
  })

  test('a stamp\'s letters are as faint as its words; the text of a turned element is drawn in its frame', async () => {
    const d = device()
    const { pics } = await look(await make(depsOf(d), { id: 's', type: 'stamp', box: { x: 10, y: 90, w: 60, h: 20 }, rotation: 30, lines: ['北京', 'VISITED'], color: '#a23b2a' }))
    expect(pics[0].mask.reduce((a, b) => Math.max(a, b))).toBeLessThan(255)
    expect(pics[0].mask.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(150)
  })

  test('the same text, size and colour is made once for every copy, and is in each PDF once', async () => {
    const d = device(), files: Blob[] = []
    const b = { ...book(textEl('你好'), textEl('你好', { id: 'again', box: { x: 20, y: 100, w: 100, h: 20 } }), textEl('你好', { id: 'red', color: '#ff0000' })), crew: [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ben' }] }
    const folder = { canWrite: true, writeFile: async (_: string, x: Blob) => { files.push(x) } } as unknown as Parameters<typeof exportAll>[3]
    const res = await exportAll(b, { ...print, perPerson: true }, depsOf(d), folder, () => {})
    expect(drawnTexts(d)).toEqual(['你', '好', '你', '好'])
    expect(res.missingLetters).toEqual([])
    for (const x of files) expect((await look(new Uint8Array(await x.arrayBuffer()))).pics).toHaveLength(4)
    expect(files).toHaveLength(3)
  })

  test('a very large title is made of no more pixels than the cap', async () => {
    const d = device({ draw: vi.fn((t: string, _f: FontId, px: number) => { const w = Math.round(px * t.length), h = Math.round(px); return { rgba: new Uint8ClampedArray(4 * w * h), w, h, left: 0, baseline: 0 } }) })
    const { pics, at } = await look(await make(depsOf(d), textEl('رحلة إلى مصر', { sizePt: 200, box: { x: 0, y: 0, w: 1000, h: 100 } })))
    expect(pics[0].w * pics[0].h).toBeLessThanOrEqual(LETTER_MAX_PX)
    expect(at[0].w).toBeCloseTo(12 * 200, 0)
  })
})

describe('wrapping and fitting go by the real widths', () => {
  const wide = { primary: fonts.caveat, fallback: fonts.kalam, device: { width: (t: string) => graphemes(t).length } }
  const lines = (t: string, em: number, size = 10) => layoutText(t, wide, size, em * size, 'left').lines.map((l) => l.text)

  test('Chinese breaks between any two characters, but not before a stop or after an opening bracket', () => {
    expect(lines('我们今天去了北京。', 4)).toEqual(['我们今天', '去了北', '京。'])
    expect(lines('一二三四五六', 4)).toEqual(['一二三四', '五六'])
    expect(lines('一二三四。五', 4)).toEqual(['一二三', '四。五'])
    expect(lines('一二三（四五', 4)).toEqual(['一二三', '（四五'])
  })
  test('a Chinese phrase after a Latin word starts on the same line, as on screen', () => {
    expect(lines('Hi 一二三四五', 4)).toEqual(['Hi 一二', '三四五'])
    expect(lines('一二abc三', 3.5)[0]).toMatch(/^一二/)
  })
  test('a row of emoji breaks between them, never inside one', () => {
    expect(lines(FAMILY.repeat(3) + FLAG, 2)).toEqual([FAMILY + FAMILY, FAMILY + FLAG])
  })
  test('words the app can draw wrap as they did', () => {
    const t = 'Around the mountains and well-known roads, नमस्ते from the valley'
    expect(layoutText(t, wide, 14, 120, 'center')).toEqual(layoutText(t, { primary: fonts.caveat, fallback: fonts.kalam }, 14, 120, 'center'))
  })

  test('a name is made smaller until its real width fits, on one line, label and all', async () => {
    const d = device({ width: vi.fn((t: string) => 3 * graphemes(t).length) })
    const el = textEl('王小明王小明', { role: 'copy-name', align: 'center', label: true, box: { x: 20, y: 40, w: 60, h: 12 } })
    const { at } = await look(await make(depsOf(d), el))
    expect(at).toHaveLength(6)
    expect(d.draw.mock.calls[0][2]).toBeLessThan((mmToPt(60) / 18 / 72) * 600)
  })

  test('a caption is cut between visible characters', async () => {
    const d = device(), b = newBook('Trip', 'Me')
    const bytes = await buildPdf(b, print, depsOf(d), null, { pages: [pageOf({ id: 'f', type: 'photo', box: { x: 10, y: 10, w: 40, h: 48 }, rotation: 0, photoId: 'x', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: FAMILY.repeat(12) })] })
    expect(drawnTexts(d)).toEqual([FAMILY])
    const { at } = await look(bytes)
    expect(at.length).toBeGreaterThan(1)
    expect(at.length).toBeLessThan(12)
  })

  test('a QR code\'s caption and a print shop\'s spine too', async () => {
    const d = device()
    await make(depsOf(d), { id: 'q', type: 'qr', box: { x: 10, y: 10, w: 30, h: 36 }, rotation: 0, url: 'https://example.org', caption: '看视频' })
    expect(drawnTexts(d)).toEqual(['看', '视', '频'])
    const cover = pageOf(), s = device()
    await buildCoverPdf({ ...newBook('北京之旅', 'Me') }, print, depsOf(s), { ...cover, kind: 'cover' }, { ...cover, kind: 'back' }, 160, 2, null)
    expect(drawnTexts(s)).toEqual(['北', '京', '之', '旅'])
  })

  test('a spine title in Chinese is made smaller before it is cut', () => {
    const t = '北'.repeat(40), r = spineText(t, null, 12, 203.2, 160)
    expect([r.text, r.reason]).toEqual([t, 'ok'])
    expect(r.sizePt * 40 * (25.4 / 72)).toBeLessThanOrEqual(183.2)
    expect(spineText('W'.repeat(20), null, 12, 203.2, 160)).toEqual({ text: 'W'.repeat(20), sizePt: 14, reason: 'ok' })
  })

  test('a name line\'s guess knows that Chinese is wide and a family is one picture', () => {
    const box = { x: 0, y: 0, w: 60, h: 12 }
    expect(linePt('王'.repeat(20), 'caveat', box, 22).pt).toBeLessThanOrEqual(60 / 20 / (25.4 / 72))
    expect(linePt(FAMILY.repeat(3), 'caveat', box, 22).pt).toBe(22)
  })
})

describe('travel pieces', () => {
  const slot = { shape: 'slot', key: 'k', box: { x: 0, y: 0, w: 30, h: 8 }, text: '东京', font: 'caveat', sizeMm: 5, color: '#112233', align: 'center', maxLines: 1 } as unknown as Parameters<typeof fitSlot>[0]
  test('a label is fitted by the device\'s widths and says where its letters go', () => {
    const fit = fitSlot(slot, fonts, { width: (t) => graphemes(t).length })!
    expect(fit.lines[0].width).toBeCloseTo(mmToPt(10), 5)
    expect(fit.lines[0].pics).toEqual([{ text: '东', x: 0, width: mmToPt(5) }, { text: '京', x: mmToPt(5), width: mmToPt(5) }])
    expect(fitSlot({ ...slot, text: 'Tokyo' }, fonts, { width: () => 99 })).toEqual(fitSlot({ ...slot, text: 'Tokyo' }, fonts))
  })
  test('is drawn on screen with the same font list', async () => {
    vi.resetModules()
    vi.doMock('../../src/ui/render/pieceFonts', () => ({ usePieceFonts: () => fonts, fitPieceSlot: (s: typeof slot, f: typeof fonts) => fitSlot(s, f, { width: (t) => graphemes(t).length }) }))
    const { PieceEl } = await import('../../src/ui/render/PieceEl')
    const el = { id: 'p', type: 'piece', kind: 'ticket', box: { x: 0, y: 0, w: 70, h: 32 }, rotation: 0, fields: { title: '东京', place: 'Kyoto' }, color: '#b5452f' } as unknown as Parameters<typeof PieceEl>[0]['el']
    const html = renderToStaticMarkup(createElement(PieceEl, { el, theme: 'diary', lang: 'en' }))
    expect(html).toMatch(/<text [^>]*font-family="[^"]*Kalam[^"]*"[^>]*>东<\/text>/)
    vi.doUnmock('../../src/ui/render/pieceFonts')
  })
})

describe('letters that can\'t be printed', () => {
  const b = book(textEl('Hi 你好'), textEl('fine'), textEl('😀'))
  const run = (deps: ExportDeps) => exportAll(b, print, deps, null, () => {}, { download: () => {} })
  test('with no canvas, or one that can\'t be used, the export finishes and names the texts', async () => {
    expect((await run(depsOf())).missingLetters).toEqual(['Hi 你好', '😀'])
    expect((await run(depsOf(device({ ready: async () => false })))).missingLetters).toEqual(['Hi 你好', '😀'])
    expect((await run(depsOf(device({ ready: async () => { throw new Error('no') } })))).missingLetters).toEqual(['Hi 你好', '😀'])
    expect((await run(depsOf(device({ draw: () => null })))).missingLetters).toEqual(['Hi 你好', '😀'])
  })
  test('a letter the device lacks as well is named by its text, once', async () => {
    const d = device({ lacks: vi.fn((t: string) => t.includes('好')) })
    expect((await run(depsOf(d))).missingLetters).toEqual(['Hi 你好'])
    expect(d.lacks).toHaveBeenCalledWith('你好', 'caveat')
  })
  test('a long text is shown by the part with the letter', async () => {
    const long = book(textEl(`${'word '.repeat(40)}你${' word'.repeat(40)}`))
    const [t] = (await exportAll(long, print, depsOf(), null, () => {}, { download: () => {} })).missingLetters
    expect(t).toMatch(/^….*你.*…$/)
    expect(t.length).toBeLessThanOrEqual(62)
  })
})

describe('a canvas that fails part-way', () => {
  const texts = ['Hi 你好', 'سارة and 王', 'fine 😀']
  const els = texts.map((t, i) => textEl(t, { role: i ? undefined : 'copy-name', label: i ? undefined : true, box: { x: 20, y: 20 + 40 * i, w: 120, h: 30 } }))
  /** `ok` for the first `n` calls, then `bad`. */
  const after = <A extends unknown[], R>(n: number, ok: (...a: A) => R, bad: () => R) => { let i = 0; return vi.fn((...a: A) => (i++ < n ? ok(...a) : bad())) }
  const boom = (): never => { throw new Error('the canvas is gone') }
  const nothing = (rgba: unknown, w = 4, h = 4, left = 0) => ({ rgba: rgba as Uint8ClampedArray, w, h, left, baseline: 3 })
  const WAYS: Record<string, (n: number) => Partial<DeviceLetters>> = {
    'lacks throws': (n) => ({ lacks: after(n, () => false, boom) }),
    'width throws': (n) => ({ width: after(n, (t: string) => t.length, boom) }),
    'width is not a number': (n) => ({ width: after(n, (t: string) => t.length, () => NaN) }),
    'width is null': (n) => ({ width: after(n, (t: string) => t.length, () => null as unknown as number) }),
    'no picture': (n) => ({ draw: after(n, device().draw, () => null as never) }),
    'the picture throws': (n) => ({ draw: after(n, device().draw, boom) }),
    'the picture has no size': (n) => ({ draw: after(n, device().draw, () => nothing(new Uint8ClampedArray(64), NaN)) }),
    'the picture has no place': (n) => ({ draw: after(n, device().draw, () => nothing(new Uint8ClampedArray(64), 4, 4, NaN)) }),
    'the picture is short of pixels': (n) => ({ draw: after(n, device().draw, () => nothing(new Uint8ClampedArray(3))) }),
    'the picture has no pixels': (n) => ({ draw: after(n, device().draw, () => nothing(null)) }),
  }
  test('at any step, at once or later: the export finishes, those texts are in the app\'s fonts and named', async () => {
    for (const [what, way] of Object.entries(WAYS)) for (const n of [0, 1, 2]) {
      const named: string[] = []
      const { text, pics } = await look(await make(depsOf({ ...device(), ...way(n) }, { onMissingLetters: (t) => named.push(t) }), ...els))
      expect(new Set(named).size, `${what} after ${n}`).toBe(named.length)
      if (n === 0) {
        expect(named, what).toEqual(texts)
        expect(pics, what).toEqual([])
        expect(text, what).toBe((await look(await make(depsOf(), ...els))).text)
      } else expect(named.at(-1), `${what} after ${n}`).toBe(texts[2])
    }
  })
  test('when the pictures can\'t be packed', async () => {
    const named: string[] = [], plain = (await look(await make(depsOf(), ...els))).text
    vi.stubGlobal('Blob', class { constructor() { throw new Error('no room') } })
    const bytes = await make(depsOf(device(), { onMissingLetters: (t) => named.push(t) }), ...els)
    vi.unstubAllGlobals()
    expect(named).toEqual(texts)
    expect((await look(bytes)).text).toBe(plain)
  })
  test('each text is traced once', async () => {
    const traced: unknown[] = []
    await make(depsOf(device({ draw: boom }), { trace: (e) => traced.push(e.text) }), ...els)
    expect(traced).toEqual(texts)
  })
  test('the browser\'s canvas failing after it was tried', async () => {
    for (const bad of ['measure', 'nan', 'read', 'null'] as const) {
      let live = true
      const ctx = {
        canvas: { width: 0, height: 0 }, fillRect() {}, fillText() {},
        measureText: (t: string) => {
          if (!live && bad === 'measure') throw new Error('gone')
          const v = !live && bad === 'nan' ? NaN : 10 * t.length
          return { width: v, actualBoundingBoxLeft: 0, actualBoundingBoxRight: v, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }
        },
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          if (!live && bad === 'read') throw new Error('gone')
          if (!live && bad === 'null') return null
          return { data: w === 2 ? Uint8ClampedArray.from([0x40, 0x80, 0xc0, 255, 0, 0, 0, 0]) : new Uint8ClampedArray(4 * w * h) }
        },
      }
      vi.stubGlobal('document', { createElement: (t: string) => (t === 'canvas' ? { getContext: () => ctx } : { dataset: {} }), head: { appendChild() {} }, fonts: { load: async () => { live = false } } })
      const named: string[] = [], letters = deviceLetters()
      const bytes = await make(depsOf(letters, { onMissingLetters: (t) => named.push(t) }), ...els)
      vi.unstubAllGlobals()
      expect(named, bad).toEqual(texts)
      expect((await look(bytes)).pics, bad).toEqual([])
    }
  })
})

describe('letters a font has', () => {
  const amatic = { primary: fonts.amatic, fallback: fonts.kalam }
  test('Hebrew in a font with Hebrew stays with the font; mixed with other words the device keeps them in order', () => {
    expect([needsDevice('שָׂרָה', amatic), needsDevice('שרה כהן', amatic)]).toEqual([false, false])
    expect(needsDevice('שרה כהן', { primary: fonts.caveat, fallback: fonts.kalam })).toBe(true)
    // HarfBuzz would turn the whole line round, Latin and numbers too.
    for (const t of ["שרה's copy", 'שרה 2024', 'שרה!', 'Hi שרה']) expect(needsDevice(t, amatic), t).toBe(true)
  })
  test('a character asked for as an emoji is one, as on screen; without a device it is no lost letter', async () => {
    const patrick = { font: 'patrick-hand' as const }
    const plain = device(), asked = device(), named: string[] = []
    await make(depsOf(plain), textEl('I ♥ Goa ™', patrick))
    await make(depsOf(asked), textEl('I ♥\ufe0f Goa ™\ufe0f', patrick))
    expect([drawnTexts(plain), drawnTexts(asked)]).toEqual([[], ['♥\ufe0f', '™\ufe0f']])
    await make(depsOf(undefined, { onMissingLetters: (t) => named.push(t) }), textEl('I ♥\ufe0f Goa', patrick))
    expect(named).toEqual([])
    expect(needsDevice('a\ufe0f नमस्ते\ufe0f', { primary: fonts.caveat, fallback: fonts.kalam })).toBe(false)
  })
})
