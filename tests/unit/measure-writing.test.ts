// Writing measured by a canvas: its lines are those the PDF makes of the same words. The canvas here is made up; its letters
// are as wide as HarfBuzz says, so that every difference is one in breaking lines.
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { newBook, type Book, type Element, type FontId, type Page } from '../../src/core/model'
import { layoutText, shapeToPath, type TextFonts } from '../../src/core/pdf/text'
import { addWriting, writingPagesOf } from '../../src/core/prompts'
import { PT_TO_MM } from '../../src/core/style'
import { mmToPt, safeBox } from '../../src/core/units'
import { guess, type Measure } from '../../src/core/writingFit'
import { FONT_STACK } from '../../src/ui/render/fonts'

const file = (n: string) => { const f = readFileSync(`public/fonts/${n}.ttf`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer }
const FILES: Record<FontId, ArrayBuffer> = {
  caveat: file('Caveat-VariableFont_wght'), kalam: file('Kalam-Regular'), 'special-elite': file('SpecialElite-Regular'), 'patrick-hand': file('PatrickHand-Regular'),
  shadows: file('ShadowsIntoLight-Regular'), amatic: file('AmaticSC-Bold'), playfair: file('PlayfairDisplay-VariableFont_wght'), nunito: file('Nunito-VariableFont_wght'),
}
const FONTS = Object.keys(FILES) as FontId[]
/** The device's letters: wide ones an em, others half of one. */
const device = { width: (t: string) => [...t].reduce((s, c) => s + (c > '\u2e7f' ? 1 : c < '\u0300' || c > '\u036f' ? 0.5 : 0), 0) }
const fontsFor = (font: FontId, bold?: boolean): TextFonts => ({ primary: FILES[font], fallback: FILES.kalam, device, ...(bold ? { weight: 700 as const } : {}) })
const printed = (t: string, font: FontId, pt: number, wMm: number) => layoutText(t, fontsFor(font), pt, mmToPt(wMm), 'left').lines

interface Made { asked: number; longest: number; set: string[]; load: ReturnType<typeof vi.fn> }
/** A browser whose canvas measures with the app's own fonts, once they are `loaded`. */
function browser({ loaded = () => true, canvas = true, width, shape = (t) => [t] }: { loaded?: (css: string) => boolean; canvas?: boolean; width?: number; shape?: (t: string) => string[] } = {}): Made {
  const made: Made = { asked: 0, longest: 0, set: [], load: vi.fn(async () => []) }
  let font: FontId = 'kalam', px = 1, bold = false, css = ''
  const ctx = {
    get font() { return css },
    set font(v: string) {
      css = v; made.set.push(v)
      const [, w, size, stack] = /^(\d+) ([\d.]+)px (.*)$/.exec(v)!
      bold = w === '700'; px = Number(size); font = FONTS.find((f) => FONT_STACK[f] === stack)!
    },
    measureText(t: string) {
      made.asked++; made.longest = Math.max(made.longest, t.length)
      return { width: width ?? shape(t).reduce((sum, run) => sum + shapeToPath(run, FILES[font], px, FILES.kalam, device, bold ? { weight: 700 } : {}).width, 0) }
    },
  }
  vi.stubGlobal('document', {
    createElement: (t: string) => (t === 'canvas' ? { getContext: () => (canvas ? ctx : null) } : { dataset: {} }),
    head: { appendChild() {} }, fonts: { load: made.load, check: (c: string) => loaded(c) },
  })
  return made
}
let ui: typeof import('../../src/ui/measureWriting')
beforeEach(async () => { vi.resetModules(); ui = await import('../../src/ui/measureWriting') })
afterEach(() => vi.unstubAllGlobals())

const pg = (id: string, kind: Page['kind'], elements: Element[] = [], day?: number): Page => ({ id, kind, background: 'plain', elements, ...(day ? { day } : {}) })
const book = (over: Partial<Book> = {}): Book => ({
  ...newBook('Nepal', 'Anita'),
  pages: [pg('cover', 'cover'), pg('d1', 'content', [], 1), pg('n1', 'notes'), pg('back', 'back')], ...over,
})
const answer = (font: FontId, over: object = {}): Element =>
  ({ id: `a-${font}`, type: 'text', role: 'prompt-answer', text: 'Tea.', font, sizePt: 12, color: '#000000', align: 'left', box: { x: 20, y: 20, w: 100, h: 10 }, rotation: 0, ...over }) as Element

const ENGLISH = 'We left the village before the sun was up and walked slowly down to the river, where the first of many long bridges swung in the wind. "Very AVERAGE tea," said Tom: 20 km, 1,350 m up! '
const TEXTS: Record<string, string> = {
  English: ENGLISH.repeat(3).trim(),
  paragraphs: `${ENGLISH}\n\n  Two spaces  in   front and between.\n${ENGLISH.repeat(3)}\n\n\n${ENGLISH}`,
  Nepali: 'हामी भोलि बिहानै नदी किनारमा भेटौँला र सँगै चिया पिउनेछौँ। काठमाडौँबाट लुक्लासम्मको उडान ३५ मिनेटको थियो, त्यसपछि हामी फाक्दिङतिर हिँड्यौँ। '.repeat(3).trim(),
  German: 'Frühmorgens überquerten wir die schwankende Hängebrücke; Straßenverkehrsgenossenschaft und Übernachtungsmöglichkeiten gab es keine. '.repeat(3).trim(),
  Chinese: '我们在日出之前离开了村庄，慢慢走到河边（那里有很多长长的桥）。“很冷！”他说。'.repeat(10),
  mixed: 'Namaste नमस्ते 😀👨‍👩‍👧 we ate 饺子和面条，then walked 20 km ★ to लुक्ला। ♥ Tea\u00a0house, half-way—up… ไปเที่ยวภูเขา '.repeat(3).trim(),
  'one long word': 'Wa'.repeat(150) + ' and ' + 'x'.repeat(300) + ' end',
  'spaces at the end': `${ENGLISH.repeat(3)}${' '.repeat(300)}`,
}

describe('lines', () => {
  test('are as many as the PDF makes, in every font', () => {
    browser()
    const m = ui.writingMeasure(book())
    for (const font of FONTS) for (const [name, t] of Object.entries(TEXTS)) for (const [pt, w] of [[14, 150], [12, 61.3]]) {
      expect(m.lines(t, { font }, pt, w), `${font} ${name} ${pt} ${w}`).toBe(printed(t, font, pt, w).length)
    }
  })
  test('are never fewer than the PDF makes of Devanagari behind Latin letters in Kalam, which it sets wider', () => {
    // The canvas shapes them as a browser does, each script by itself.
    const browsers = (t: string) => t.match(/[\u0900-\u097f\u200c\u200d]+|[^\u0900-\u097f\u200c\u200d]+/g) ?? []
    browser({ shape: browsers })
    const m = ui.writingMeasure(book())
    const t = 'Asha र Tom ले नमस्ते भन्दै क्षेत्र प्रत्येक यात्रुलाई Namche बजारमा सत्तु, मस्त चिया र स्वादिष्ट Momo ख्वाए, त्यसपछि विद्यार्थी Dudh Kosi को पुलमा उभिए। '.repeat(12).trim()
    for (const [pt, w] of [[14, 150], [12, 170], [12, 118], [12, 61.3]]) {
      const lines = printed(t, 'kalam', pt, w), n = m.lines(t, { font: 'kalam' }, pt, w)
      expect(n, `${pt} ${w}`).toBeGreaterThanOrEqual(lines.length)
      expect(n, `${pt} ${w}`).toBeLessThanOrEqual(Math.ceil(lines.length * 1.15))
    }
  })
  test('are as many at every width', () => {
    browser()
    const m = ui.writingMeasure(book())
    for (const font of ['kalam', 'playfair', 'caveat'] as const) for (let w = 5; w < 200; w *= 1.23) {
      const t = `${TEXTS.English.slice(0, 400)}\n${TEXTS.mixed.slice(0, 200)}`
      expect(m.lines(t, { font }, 12, w), `${font} ${w}`).toBe(printed(t, font, 12, w).length)
    }
  })
  test('are counted as drawn: as high as every text, and one for no words', () => {
    browser()
    const m = ui.writingMeasure(book())
    expect(m.lineHeight).toBeUndefined()
    for (const [t, n] of [['', 1], ['x', 1], ['a\n', 2], ['\n\n', 3], ['a\n\nb', 3]] as const) expect(m.lines(t, { font: 'kalam' }, 12, 150)).toBe(n)
  })
  test('bold letters are measured in their own weight, where the font has one', () => {
    const made = browser()
    const m = ui.writingMeasure(book())
    m.lines(TEXTS.English, { font: 'nunito', bold: true }, 12, 150)
    expect(made.set.at(-1)).toBe(`700 ${/ ([\d.]+px) /.exec(made.set.at(-1)!)![1]} ${FONT_STACK.nunito}`)
    m.lines(TEXTS.English, { font: 'patrick-hand', bold: true }, 12, 150)
    expect(made.set.at(-1)).toMatch(/^400 /)
  })
})

describe('cut', () => {
  /** Where the PDF's first `n` lines end in `t`. */
  const ends = (t: string, font: FontId, n: number) => printed(t, font, 12, 100).slice(0, n).reduce((at, l) => t.indexOf(l.text, at) + l.text.length, 0)
  test('ends where the last of the lines ends in print', () => {
    browser()
    const m = ui.writingMeasure(book())
    for (const font of ['kalam', 'playfair', 'patrick-hand'] as const) for (const name of ['English', 'Nepali', 'German', 'Chinese', 'mixed', 'one long word']) for (const n of [1, 2, 5]) {
      const t = TEXTS[name], at = m.cut(t, { font }, 12, 100, n)
      expect(t.slice(0, at).trimEnd(), `${font} ${name} ${n}`).toBe(t.slice(0, ends(t, font, n)).trimEnd())
      expect(m.lines(t.slice(0, at), { font }, 12, 100)).toBe(n)
    }
  })
  test('is all of the text exactly when there are no more lines than asked for', () => {
    browser()
    const m = ui.writingMeasure(book())
    for (const t of [...Object.values(TEXTS), 'a\n\n', 'a ', '\n\n\n']) {
      const n = m.lines(t, { font: 'kalam' }, 12, 100)
      expect(m.cut(t, { font: 'kalam' }, 12, 100, n)).toBe(t.length)
      if (n > 1) expect(m.cut(t, { font: 'kalam' }, 12, 100, n - 1)).toBeLessThan(t.length)
    }
  })
  test('takes at least one visible character, whole, on a page with no room', () => {
    browser()
    const m = ui.writingMeasure(book())
    for (const g of ['x', '旅', '👨‍👩‍👧', 'क्षि']) for (const w of [0, -5]) expect(m.cut(g.repeat(40), { font: 'kalam' }, 12, w, 1), g).toBeGreaterThanOrEqual(1)
    expect(m.cut('👨‍👩‍👧'.repeat(40), { font: 'kalam' }, 12, 0, 1)).toBe('👨‍👩‍👧'.length)
    expect(m.cut('\nTea', { font: 'kalam' }, 12, 100, 1)).toBe(1)
  })
  test('reads no further into a long text than it needs', () => {
    const made = browser()
    const m = ui.writingMeasure(book())
    m.cut('ab'.repeat(100_000), { font: 'kalam' }, 12, 150, 40)
    m.cut('旅行'.repeat(100_000), { font: 'kalam' }, 12, 150, 40)
    expect(made.longest).toBeLessThan(1000)
    expect(made.asked).toBeLessThan(1000)
  })
})

describe('the guess is used', () => {
  const same = (m: Measure, b: Book) => { const g = guess(b); expect(m.lineHeight).toBe(g.lineHeight); expect(m.lines(TEXTS.English, { font: 'kalam' }, 12, 150)).toBe(g.lines(TEXTS.English, { font: 'kalam' }, 12, 150)) }
  test('without a page, without a canvas, and with one that tells no widths', () => {
    same(ui.writingMeasure(book()), book())
    browser({ canvas: false }); same(ui.writingMeasure(book()), book())
    browser({ width: NaN }); same(ui.writingMeasure(book()), book())
    browser({ width: 0 }); same(ui.writingMeasure(book()), book())
  })
  test('until the fonts of the writing are there, and no longer', () => {
    let there = false
    browser({ loaded: () => there })
    same(ui.writingMeasure(book()), book())
    there = true
    expect(ui.writingMeasure(book()).lineHeight).toBeUndefined()
  })
  test('while a font that only one of the texts has is missing', () => {
    browser({ loaded: (css) => !css.includes('Playfair') })
    const b = book()
    expect(ui.writingMeasure(b).lineHeight).toBeUndefined()
    const c = { ...b, pages: b.pages.map((p) => (p.id === 'd1' ? { ...p, elements: [answer('playfair')] } : p)) }
    same(ui.writingMeasure(c), c)
  })
})

describe('loading the fonts', () => {
  test('asks for the style\'s writing font and those of the texts there are, in their weight', async () => {
    const made = browser()
    const b = book({ theme: 'minimal' })
    await ui.loadWritingFonts({ ...b, pages: b.pages.map((p) => (p.id === 'd1' ? { ...p, elements: [answer('caveat', { bold: true }), answer('nunito'), { ...answer('amatic'), role: 'body' } as Element] } : p)) })
    const asked = made.load.mock.calls.map(([css]) => css as string)
    expect(asked).toHaveLength(2)
    expect(asked[0]).toMatch(/^400 .*'Nunito'/)
    expect(asked[1]).toMatch(/^700 .*'Caveat'/)
  })
  test('ends when a font fails, where there are none to load, and after a while when nothing comes', async () => {
    await ui.loadWritingFonts(book())
    browser().load.mockRejectedValue(new Error('no'))
    await ui.loadWritingFonts(book())
    vi.useFakeTimers()
    try {
      browser().load.mockReturnValue(new Promise(() => {}))
      let done = false
      void ui.loadWritingFonts(book()).then(() => { done = true })
      await vi.advanceTimersByTimeAsync(1000)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(done).toBe(true)
    } finally { vi.useRealTimers() }
  })
})

describe('a change to letters whose font is still on its way', () => {
  const set = (over: object) => (b: Book) => ({ ...b, pages: b.pages.map((p) => (p.id === 'd1' ? { ...p, elements: [answer('kalam', over)] } : p)) })
  const plain = set({}), bold = set({ bold: true }), b = plain(book())
  const settled = () => new Promise((done) => setTimeout(done))
  test('waits for it, and those after it wait their turn', async () => {
    let there = false, come!: () => void
    const loaded = (css: string) => there || !css.startsWith('700')
    browser({ loaded }).load.mockImplementation((css: string) => new Promise<void>((done) => { if (loaded(css)) done(); else come = () => { there = true; done() } }))
    const did: string[] = []
    ui.withItsFonts(b, bold, () => did.push(ui.writingMeasure(bold(b)).lineHeight === undefined ? 'measured' : 'guessed'))
    ui.withItsFonts(b, plain, () => did.push('next'))
    await settled()
    expect(did).toEqual([])
    come()
    await vi.waitFor(() => expect(did).toEqual(['measured', 'next']))
    ui.withItsFonts(b, bold, () => did.push('at once'))
    expect(did).toHaveLength(3)
  })
  test('is made all the same when it fails to load, and at once without fonts to ask for', async () => {
    let done = 0
    ui.withItsFonts(b, bold, () => done++)
    expect(done).toBe(1)
    browser({ loaded: () => false }).load.mockRejectedValue(new Error('no'))
    ui.withItsFonts(b, bold, () => done++)
    expect(done).toBe(1)
    await vi.waitFor(() => expect(done).toBe(2))
  })
  test('is made after a while when nothing comes, however many wait', async () => {
    vi.useFakeTimers()
    try {
      browser({ loaded: () => false }).load.mockReturnValue(new Promise(() => {}))
      const did: number[] = []
      for (const i of [1, 2, 3]) ui.withItsFonts(b, set({ bold: true, sizePt: 12 + i }), () => did.push(i))
      await vi.advanceTimersByTimeAsync(1000)
      expect(did).toEqual([])
      await vi.advanceTimersByTimeAsync(5000)
      expect(did).toEqual([1, 2, 3])
    } finally { vi.useRealTimers() }
  })
  test('is rare: both weights are fetched before they are chosen', () => {
    const made = browser()
    ui.loadFontsToChoose()
    expect(made.load.mock.calls.map(([css]) => css)).toContainEqual(expect.stringMatching(/^700 .*'Kalam'/))
    ui.loadFontsToChoose(true)
    expect(made.load.mock.calls.map(([css]) => css)).toContainEqual(expect.stringMatching(/^700 .*'Caveat'/))
  })
})

test('a long diary fills its pages with 12 pt writing from top to bottom, within the safe area', () => {
  browser()
  const b0 = book(), b = addWriting([{ day: 1, line: 'Up', text: ENGLISH.repeat(80).trim() }], ui.writingMeasure(b0))(b0), pages = writingPagesOf(b, 1)
  expect(pages.length).toBeGreaterThan(2)
  const s = safeBox(b, 'right'), line = 12 * PT_TO_MM * 1.15
  pages.forEach((p, i) => {
    const e = p.elements.find((x) => x.type === 'text' && x.role === 'prompt-answer') as Extract<Element, { type: 'text' }>
    const h = printed(e.text, e.font, e.sizePt, e.box.w).length * line
    expect(e.box.h).toBeCloseTo(h, 5)
    expect(e.box.y + h).toBeLessThanOrEqual(s.y + s.h + 1e-6)
    if (i < pages.length - 1) expect(e.box.y + h).toBeGreaterThan(s.y + s.h - line - 1e-6)
  })
})

test('200,000 characters are laid out quickly, however they are shaped', () => {
  // Widths by the number of letters: what is timed is the measuring, not HarfBuzz.
  browser()
  const doc = document as unknown as { createElement(t: string): { getContext(): { measureText(t: string): { width: number }; font: string } } }
  const ctx = { font: '', measureText: (t: string) => ({ width: t.length * 0.5 * Number(/([\d.]+)px/.exec(ctx.font)![1]) }) }
  vi.stubGlobal('document', { ...doc, createElement: (t: string) => (t === 'canvas' ? { getContext: () => ctx } : { dataset: {} }) })
  const n = 200_000, b0 = book()
  const cases: Record<string, { day: number; line: string; text: string }[]> = {
    'one part': [{ day: 1, line: 'Up', text: ENGLISH.repeat(n / ENGLISH.length) }],
    '400 parts': Array.from({ length: 400 }, (_, i) => ({ day: 1, line: `Part ${i}`, text: ENGLISH.repeat(3).slice(0, n / 400) })),
    'no space': [{ day: 1, line: '', text: 'ab'.repeat(n / 2) }],
    'no space, in Chinese': [{ day: 1, line: '', text: '旅行'.repeat(n / 2) }],
    'no space, in Thai': [{ day: 1, line: '', text: 'ไปเที่ยวภูเขา'.repeat(n / 13) }],
  }
  for (const [name, parts] of Object.entries(cases)) {
    const from = performance.now()
    addWriting(parts, ui.writingMeasure(b0))(b0)
    const took = performance.now() - from
    if (process.env.TIMES) console.log(name, Math.round(took))
    expect(took, name).toBeLessThan(2000)
  }
})
