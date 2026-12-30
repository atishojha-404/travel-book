// Writing measured by the browser's own canvas: as many lines as the PDF makes of the same words, in every font.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { newBook, type FontId, type StyleId } from '../../src/core/model'
import { layoutText, type TextFonts } from '../../src/core/pdf/text'
import { STYLES } from '../../src/core/styles'
import { LINE_HEIGHT, PT_TO_MM } from '../../src/core/style'
import { FONT_STACK } from '../../src/ui/render/fonts'
import { openPrompts } from './writing'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const TRIP = at('../fixtures/trip')
const file = (name: string) => { const b = readFileSync(at(`../../public/fonts/${name}.ttf`)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const FILES: Record<FontId, ArrayBuffer> = {
  caveat: file('Caveat-VariableFont_wght'), kalam: file('Kalam-Regular'), 'special-elite': file('SpecialElite-Regular'), 'patrick-hand': file('PatrickHand-Regular'),
  shadows: file('ShadowsIntoLight-Regular'), amatic: file('AmaticSC-Bold'), playfair: file('PlayfairDisplay-VariableFont_wght'), nunito: file('Nunito-VariableFont_wght'),
}
const FONTS = Object.keys(FILES) as FontId[]

/** Different words again and again, so that lines end at many places. */
const mixed = (words: string, n: number) => { const w = words.split(' '); return Array.from({ length: n }, (_, i) => w[(i * 7 + Math.floor(i / 5) * 3) % w.length]).join(' ') }
const TEXTS: Record<string, string> = {
  English: mixed('We left the village before the sun was up and walked slowly down to the river, where the first of many long bridges swung in the wind. "Very AVERAGE tea," said Tom: 20 km, 1,350 m up! You\'ll never believe it (Yaks) — fine.', 400),
  Nepali: mixed('हामी भोलि बिहानै नदी किनारमा भेटौँला र सँगै चिया पिउनेछौँ। काठमाडौँबाट लुक्लासम्मको उडान ३५ मिनेटको थियो, त्यसपछि फाक्दिङतिर हिँड्यौँ। ठूलो क्षेत्र', 300),
  German: mixed('Frühmorgens überquerten wir die schwankende Hängebrücke; Straßenverkehrsgenossenschaft und Übernachtungsmöglichkeiten gab es keine. „Weiter“, sagte Änne. Öl', 300),
  mixed: `${mixed('Namaste नमस्ते 😀 👨‍👩‍👧 we ate 饺子和面条，then walked 20 km ★ to लुक्ला। Tea\u00a0house, half-way—up… ไปเที่ยวภูเขา Đà Привет', 300)}\n\n${'我们在日出之前离开了村庄，慢慢走到河边（那里有很多长长的桥）。'.repeat(8)}`,
}

/**
 * In Kalam, whose own letters both are, the PDF shapes Devanagari that follows Latin on a line as if it were Latin, with its
 * joined letters apart and so wider; no canvas does that. There the editor may count a little more, but never less.
 */
const roughly = (font: FontId, text: string) => font === 'kalam' && /[a-z]/i.test(text) && /[\u0900-\u097f]/.test(text)

interface Ui {
  loadWritingFonts(b: unknown): Promise<void>
  writingMeasure(b: unknown): { lineHeight?: number; lines(t: string, el: object, pt: number, w: number): number; cut(t: string, el: object, pt: number, w: number, n: number): number }
}
declare const measuring: Ui

/** Puts the editor's measure in the page. */
async function bring(page: Page) {
  const made = await build({
    configFile: false, logLevel: 'silent', root: at('../..'), publicDir: false,
    build: { write: false, target: 'es2022', lib: { entry: at('../../src/ui/measureWriting.ts'), formats: ['iife'], name: 'measuring' } },
  })
  const code = ([made].flat()[0] as { output: { code: string }[] }).output[0].code
  await page.route('**/fonts/*.ttf', (r) => r.fulfill({ path: at(`../../public/fonts/${r.request().url().split('/').pop()}`), contentType: 'font/ttf' }))
  await page.goto('/')
  await page.evaluate(`${code}; globalThis.measuring = measuring; undefined`)
}

/** The PDF's lines; the widths of the letters the fonts lack are asked of the page, as the export does. */
async function printed(page: Page, known: Map<string, number>, text: string, font: FontId, pt: number, wMm: number): Promise<string[]> {
  for (;;) {
    const unknown = new Set<string>()
    const fonts: TextFonts = { primary: FILES[font], fallback: FILES.kalam, device: { width: (t) => known.get(font + t) ?? (unknown.add(t), 1) } }
    const lines = layoutText(text, fonts, pt, wMm / PT_TO_MM, 'left').lines.map((l) => l.text)
    if (!unknown.size) return lines
    const got = await page.evaluate(([texts, css]) => {
      const x = document.createElement('canvas').getContext('2d')!
      x.font = css
      return texts.map((t) => x.measureText(t).width / 200)
    }, [[...unknown], `400 200px ${FONT_STACK[font]}`] as [string[], string])
    ;[...unknown].forEach((t, i) => known.set(font + t, got[i]))
  }
}

test('the editor counts the lines the PDF makes, in all fonts and styles', async ({ page }) => {
  test.setTimeout(120_000)
  await bring(page)
  const known = new Map<string, number>(), wrong: string[] = []
  const book = (font: FontId, theme: StyleId = 'diary') => ({
    ...newBook('Lake', 'A'), theme,
    pages: [{ id: 'd', kind: 'content', background: 'plain', day: 1, elements: [{ id: 'a', type: 'text', role: 'prompt-answer', text: 'x', font, sizePt: 12, color: '#000000', align: 'left', box: { x: 0, y: 0, w: 9, h: 9 }, rotation: 0 }] }],
  })
  const jobs = [
    ...FONTS.map((font) => ({ name: font as string, font, book: book(font), sizes: [[14, 170], [12, 118]] })),
    ...(Object.keys(STYLES) as StyleId[]).map((s) => ({ name: `style ${s}`, font: STYLES[s].bodyFont, book: book(STYLES[s].bodyFont, s), sizes: [[12, 170], [11, 170], [12, 61]] })),
  ]
  for (const { name, font, book: b, sizes } of jobs) for (const [language, text] of Object.entries(TEXTS)) for (const [pt, w] of sizes) {
    const seen = await page.evaluate(async ([b, text, font, pt, w]) => {
      await measuring.loadWritingFonts(b)
      const m = measuring.writingMeasure(b)
      return { guessed: m.lineHeight !== undefined, lines: m.lines(text, { font }, pt, w), cut: m.cut(text, { font }, pt, w, 20) }
    }, [b, text, font, pt, w] as const)
    const lines = await printed(page, known, text, font, pt, w)
    const cut = lines.slice(0, 20).reduce((from, l) => text.indexOf(l, from) + l.length, 0)
    if (roughly(font, text)) {
      if (seen.guessed || seen.lines < lines.length || seen.lines > Math.ceil(lines.length * 1.15) || seen.cut > cut) wrong.push(`${name} ${language} ${pt} pt ${w} mm: ${JSON.stringify(seen)}, printed ${lines.length} lines, ${cut}`)
    } else if (seen.guessed || seen.lines !== lines.length || text.slice(0, seen.cut).trimEnd() !== text.slice(0, cut).trimEnd()) wrong.push(`${name} ${language} ${pt} pt ${w} mm: ${JSON.stringify(seen)}, printed ${lines.length} lines, ${cut}`)
  }
  expect(wrong).toEqual([])
})

test('200,000 characters are measured in a moment', async ({ page }) => {
  await bring(page)
  const took = await page.evaluate(async ([b, words]) => {
    await measuring.loadWritingFonts(b)
    const out: Record<string, number> = {}
    for (const [name, one] of Object.entries({ words, 'no space': 'abc', Chinese: '旅行' })) {
      const text = one.repeat(Math.ceil(200_000 / one.length)), from = performance.now()
      const m = measuring.writingMeasure(b)
      m.lines(text, { font: 'kalam' }, 12, 150)
      out[name] = Math.round(performance.now() - from)
    }
    return out
  }, [newBook('Lake', 'A'), `${TEXTS.English} `] as const)
  for (const [name, ms] of Object.entries(took)) expect(ms, name).toBeLessThan(4000)
})

test('what is typed fills its box as it does in print', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await openPrompts(page)
  await page.getByRole('menuitem').first().click()
  await page.waitForFunction(() => document.fonts.status === 'loaded' && document.fonts.check("400 20px 'Kalam'"))
  await page.getByPlaceholder('Start writing…').fill(TEXTS.English.slice(0, 1200).trim())
  await page.getByTestId('spread').click({ position: { x: 5, y: 5 } })
  await page.addStyleTag({ content: '[data-testid=text] { text-rendering: geometricPrecision }' })
  const words = page.getByTestId('spread').getByTestId('text').filter({ hasText: TEXTS.English.slice(0, 40) })
  await expect(words).toBeVisible()
  const { box, text, line } = await words.evaluate((e) => ({ box: e.closest('[data-testid=el]')!.getBoundingClientRect().height, text: e.getBoundingClientRect().height, line: parseFloat(getComputedStyle(e).fontSize) }))
  expect(text / (line * LINE_HEIGHT)).toBeGreaterThan(5)
  expect(box / text).toBeCloseTo(1, 1)
})
