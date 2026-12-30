// A text box's bold, italic and even edges, and the page numbers, in a real browser: what the screen shows is what the PDF prints.
import { expect, test, type Browser, type Download, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newBook, type Book, type Element, type FontId, type Page as BookPage } from '../../src/core/model'
import { layoutText, shapeToPath, type TextFonts } from '../../src/core/pdf/text'
import { toJson } from '../../src/core/serialize'
import { LINE_HEIGHT, PT_TO_MM } from '../../src/core/style'
import { SLANT, boldKind, hasLook, justifies } from '../../src/core/textLook'
import { writeChatTrip } from '../fixtures/chat-trip'

type Text = Extract<Element, { type: 'text' }>
const SHOT = 'DSC_0001.JPG'
const PUBLIC = fileURLToPath(new URL('../../public/fonts/', import.meta.url))
const PDFJS = fileURLToPath(new URL('../../node_modules/pdfjs-dist/build/', import.meta.url))
const file = (name: string) => { const b = readFileSync(`${PUBLIC}${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const FILES: Record<FontId, ArrayBuffer> = {
  caveat: file('Caveat-VariableFont_wght'), kalam: file('Kalam-Regular'), 'special-elite': file('SpecialElite-Regular'), 'patrick-hand': file('PatrickHand-Regular'),
  shadows: file('ShadowsIntoLight-Regular'), amatic: file('AmaticSC-Bold'), playfair: file('PlayfairDisplay-VariableFont_wght'), nunito: file('Nunito-VariableFont_wght'),
}
const KALAM_BOLD = file('Kalam-Bold')
const FONTS = Object.keys(FILES) as FontId[]
type Look = Pick<Text, 'bold' | 'italic' | 'justify'>
const on = (bold: boolean, italic: boolean, justify: boolean): Look => ({ ...(bold ? { bold } : {}), ...(italic ? { italic } : {}), ...(justify ? { justify } : {}) } as Look)
const LOOKS = [false, true].flatMap((j) => [false, true].flatMap((i) => [false, true].map((b) => on(b, i, j))))
const nameOf = (el: Text) => [el.font, el.bold && 'bold', el.italic && 'italic', el.justify && 'even'].filter(Boolean).join(' ')

const textEl = (id: string, font: FontId, text: string, box: Text['box'], sizePt: number, look: Look = {}): Text =>
  ({ id, type: 'text', text, font, sizePt, color: '#000000', align: 'left', box, rotation: 0, ...look })
const pg = (id: string, kind: BookPage['kind'], elements: Element[] = [], day?: number): BookPage => ({ id, kind, background: 'plain', elements, ...(day ? { day } : {}) })

interface Seen { width: number; height: number; density?: number; touch?: boolean }
/** Opens a saved book whose inside pages are `pages`. */
async function openBook(browser: Browser, dir: string, pages: BookPage[], { width, height, density = 1, touch = false }: Seen): Promise<Page> {
  await writeChatTrip(dir, 0)
  const book: Book = { ...newBook('Lake', 'A'), photos: [{ id: SHOT, relPath: SHOT, size: readFileSync(join(dir, SHOT)).length, takenAt: null }], picks: [SHOT],
    pages: [pg('cover', 'cover'), ...pages, pg('back', 'back')] }
  writeFileSync(join(dir, 'travelbook.json'), toJson(book))
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: density, hasTouch: touch, isMobile: touch }), page = await ctx.newPage()
  await openFolder(page, dir)
  return page
}
async function openFolder(page: Page, dir: string) {
  await page.addInitScript(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
    ;(window as { __tbTrace?: unknown[] }).__tbTrace = []
  })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await page.getByRole('button', { name: /^Continue where/ }).click()
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 })
}
/** Turns to the page `id` and waits until it has its size and its fonts. */
async function turnTo(page: Page, id: string) {
  const shown = page.locator(`[data-page-id="${id}"]`)
  for (let i = 0; i < 20 && !(await shown.count()); i++) await page.getByRole('button', { name: /^Next (page|spread)$/ }).click()
  await expect(shown).toBeVisible()
  await page.evaluate((id) => new Promise<void>((done) => {
    let was = '', still = 0
    const see = () => {
      const b = document.querySelector(`[data-page-id="${id}"]`)!.getBoundingClientRect(), now = `${b.x} ${b.y} ${b.width} ${document.fonts.status}`
      still = now === was && document.fonts.status === 'loaded' ? still + 1 : 0; was = now
      if (still < 15) requestAnimationFrame(see); else done()
    }
    see()
  }), id)
}

/** The parts of a text that are looked at: words, cut where a line may end inside one. */
const PARTS = /[^ \u00a0\n—-]+-?|[—-]/g
interface Word { text: string; from: number; to: number }
/** The lines of a text on screen, each word with its place as shares of the box's width. */
const screenLines = (page: Page, id: string): Promise<Word[][]> => page.locator(`[data-testid=el][data-id="${id}"] [data-testid=text]`).evaluate((div, parts) => {
  const node = div.firstChild as globalThis.Text, box = div.getBoundingClientRect(), range = document.createRange()
  const lines: { text: string; from: number; to: number }[][] = []
  let bottom = -Infinity
  for (const m of node.data.matchAll(new RegExp(parts, 'g'))) {
    range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length)
    const rects = range.getClientRects(), first = rects[0], last = rects[rects.length - 1]
    if (first.top + first.height / 2 > bottom) lines.push([])
    bottom = last.bottom
    lines[lines.length - 1].push({ text: m[0], from: (first.left - box.left) / box.width, to: (last.right - box.left) / box.width })
  }
  return lines
}, PARTS.source)

/** The same lines as the PDF is given them. The widths of the device's own letters are asked of the page, as the export does. */
async function printLines(page: Page, el: Text): Promise<Word[][]> {
  const weight = boldKind(el.font, el.bold) === 'weight', kalam = weight ? KALAM_BOLD : FILES.kalam
  const family = await page.locator(`[data-testid=el][data-id="${el.id}"] [data-testid=text]`).evaluate((e) => getComputedStyle(e).fontFamily)
  const known = new Map<string, number>()
  for (;;) {
    const unknown = new Set<string>()
    const fonts: TextFonts = {
      primary: el.font === 'kalam' ? kalam : FILES[el.font], fallback: kalam, ...(weight ? { weight: 700 } : {}), ...(el.italic ? { slant: SLANT } : {}),
      device: { width: (t) => known.get(t) ?? (unknown.add(t), 1) },
    }
    const w = el.box.w / PT_TO_MM
    const width = (t: string) => shapeToPath(t, fonts.primary, el.sizePt, fonts.fallback, fonts.device, fonts).width
    const lines = layoutText(el.text, fonts, el.sizePt, w, justifies(el) ? 'justify' : el.align, undefined, hasLook(el) ? 'screen' : true).lines.map((l) => {
      const spaces = (t: string) => t.split(/[ \u00a0]/).length - 1, gap = (l.width - width(l.text)) / Math.max(1, spaces(l.text))
      return [...l.text.matchAll(PARTS)].map(({ 0: text, index }) => {
        const head = l.text.slice(0, index), before = l.x + width(head) + gap * spaces(head)
        return { text, from: before / w, to: (before + width(text)) / w }
      })
    })
    if (!unknown.size) return lines
    const got = await page.evaluate(([texts, font]) => {
      const x = document.createElement('canvas').getContext('2d')!
      x.font = font
      return texts.map((t) => x.measureText(t).width / 200)
    }, [[...unknown], `${el.italic ? 'italic ' : ''}${weight ? 700 : 400} 200px ${family}`] as [string[], string])
    ;[...unknown].forEach((t, i) => known.set(t, got[i]))
  }
}
const wordsOf = (lines: Word[][]) => lines.map((l) => l.map((w) => w.text).join(' '))
/** The furthest a word stands from where it is printed, as a share of the box's width. */
const furthest = (a: Word[][], b: Word[][]) => Math.max(...a.flatMap((l, i) => l.flatMap((w, j) => [Math.abs(w.from - b[i][j].from), Math.abs(w.to - b[i][j].to)])))

const LONG = 'We walked up the valley for three days ★ and slept under the stars 🏕️ by the cold river. हामी भोलि बिहानै नदी किनारमा भेटौँला र सँगै चिया पिउनेछौँ।\nThen home.'
/** Lines that may end inside a word, no-break spaces and a paragraph that starts with spaces. Plain texts break at spaces only, as they always did. */
const INSIDE = 'By the well-known half-forgotten lake-side path—very early—we went. Il faisait beau\u00a0: quelle belle après-midi de 20\u00a0km\u00a0!\n   Then a three-day walk home by the well-lit road, again-slowly.'
const looksPage = (id: string, font: FontId, text: string, looks: Look[]) =>
  pg(id, 'content', looks.map((look, i) => textEl(`${id}-${i}`, font, text, { x: 16 + (i % 2) * 90, y: 8 + Math.floor(i / 2) * 47, w: 80, h: 44 }, 12, look)), 1)
/** Two pages for each font, with a text of each look. */
const ALL = FONTS.flatMap((font) => [looksPage(font, font, LONG, LOOKS), looksPage(`${font}-inside`, font, INSIDE, LOOKS.filter(hasLook))])

  
/** A browser that rounds the widths of letters to whole pixels, as this one does and others on Linux, sets a text differently at each size. */
const UNROUNDED = '[data-testid=text] { text-rendering: geometricPrecision }'

for (const seen of [{ width: 1440, height: 900 }, { width: 390, height: 844, density: 3, touch: true }]) {
  test(`every font in every look has its lines and words where they are printed, at ${seen.width} px`, async ({ browser }, info) => {
    test.setTimeout(120_000)
    const page = await openBook(browser, info.outputPath('trip'), ALL, seen)
    for (const p of ALL) {
      await turnTo(page, p.id)
      const els = p.elements as Text[]
      const check = async (el: Text) => {
        const shown = await screenLines(page, el.id), printed = await printLines(page, el)
        expect.soft(wordsOf(shown), nameOf(el)).toEqual(wordsOf(printed))
        expect(shown.length, nameOf(el)).toBeGreaterThan(3)
        if (JSON.stringify(wordsOf(shown)) === JSON.stringify(wordsOf(printed))) expect.soft(furthest(shown, printed), nameOf(el)).toBeLessThan(0.005)
      }
      for (const el of els.filter((e) => e.bold || e.italic || e.justify)) await check(el)
      // Books made before must look as they did, so a plain text keeps the rounding of a browser that rounds, and may
      // then break elsewhere than in print. Without the rounding it does not.
      const style = await page.addStyleTag({ content: UNROUNDED })
      for (const el of els.filter((e) => !e.bold && !e.italic && !e.justify)) await check(el)
      await style.evaluate((e) => (e as HTMLElement).remove())
    }
    await page.context().close()
  })
}

test('even edges: both edges are straight but for the last line of each paragraph', async ({ browser }, info) => {
  const page = await openBook(browser, info.outputPath('trip'), ALL, { width: 1440, height: 900 })
  await turnTo(page, 'nunito')
  const lines = await screenLines(page, `nunito-${LOOKS.findIndex((l) => l.justify && !l.bold && !l.italic)}`)
  for (const [i, l] of lines.entries()) {
    expect(l[0].from).toBeCloseTo(0, 2)
    if (i < lines.length - 2) expect(l[l.length - 1].to).toBeCloseTo(1, 2); else expect(l[l.length - 1].to).toBeLessThan(0.97)
  }
  await page.context().close()
})

async function exportPdf(page: Page, to: string): Promise<Buffer> {
  const step = page.getByRole('button', { name: /^Step: / }) // a phone keeps the steps in a menu
  if (await step.count()) { await step.click(); await page.getByRole('menuitem', { name: /Export/ }).click() }
  else await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('radio', { name: /^Screen/ }).check()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  await (await download).saveAs(to)
  return readFileSync(to)
}

const BIG = { w: 90, h: 42 }
const PICTURES: Text[] = [
  textEl('weight', 'caveat', 'Walked', { x: 14, y: 8, ...BIG }, 70, { bold: true }),
  textEl('outline', 'patrick-hand', 'Walked', { x: 108, y: 8, ...BIG }, 70, { bold: true }),
  textEl('slant', 'nunito', 'Walked', { x: 14, y: 54, ...BIG }, 60, { italic: true }),
  textEl('both', 'special-elite', 'Rivers', { x: 108, y: 54, ...BIG }, 56, { bold: true, italic: true }),
  textEl('lent-outline', 'patrick-hand', 'नदी की', { x: 14, y: 100, ...BIG }, 64, { bold: true }),
  textEl('lent-weight', 'nunito', 'नदी की', { x: 108, y: 100, ...BIG }, 64, { bold: true, italic: true }),
  textEl('device', 'shadows', '★ and ☂', { x: 14, y: 146, ...BIG }, 50, { bold: true, italic: true }),
  textEl('even', 'shadows', 'We slept under the stars by the cold river and woke early to walk', { x: 108, y: 146, ...BIG }, 26, { bold: true, justify: true }),
]
/** Letters only the device has, in the fonts with a bold weight: it may have no bold for them, and the browser makes one. */
const DEVICE_BOLD: Text[] = [
  textEl('han', 'nunito', '東京', { x: 14, y: 8, ...BIG }, 64, { bold: true }),
  textEl('thai', 'nunito', 'สวัสดี', { x: 108, y: 8, ...BIG }, 64, { bold: true }),
  textEl('arabic', 'kalam', 'مرحبا', { x: 14, y: 54, ...BIG }, 64, { bold: true }),
  textEl('signs', 'caveat', '★ ✓ ☂', { x: 108, y: 54, ...BIG }, 56, { bold: true }),
  textEl('han-slant', 'playfair', '東京', { x: 14, y: 100, ...BIG }, 64, { bold: true, italic: true }),
  textEl('nbsp', 'caveat', 'Il faisait beau\u00a0: tout magnifique ici', { x: 108, y: 100, ...BIG }, 34, { bold: true, justify: true }),
]
/** Where each line of a text is; one line fills its box. */
// Caveat chooses among shapes of a letter by those before it, which on screen may be in the line above: only the first line of its text is compared.
const linesOf = ({ id, box, text, sizePt }: Text): { id: string; box: Text['box'] }[] => {
  const n = id === 'even' ? 3 : id === 'nbsp' ? 2 : 1, h = sizePt * PT_TO_MM * LINE_HEIGHT
  return n === 1 ? [{ id: `${id}: ${text}`, box }] : Array.from({ length: n }, (_, i) => ({ id: `${id}, line ${i + 1}`, box: { ...box, y: box.y + box.h / 2 + (i - n / 2) * h, h } })).slice(0, id === 'nbsp' ? 1 : n)
}
for (const [what, pictures] of [['bold, outlined, slanted and evened words', PICTURES], ['bold letters of the device, and no-break spaces', DEVICE_BOLD]] as const) test(`${what} are the same pictures on screen and in the PDF`, async ({ browser }, info) => {
  test.setTimeout(120_000)
  const page = await openBook(browser, info.outputPath('trip'), [pg('b', 'content', [], 1), pg('a', 'content', [...pictures], 1), pg('c', 'content', [], 1)], { width: 1440, height: 900, density: 3 })
  await turnTo(page, 'a')
  // The whole window, as the page need not start or end at a whole pixel.
  const at = (await page.locator('[data-page-id=a]').boundingBox())!, shot = await page.screenshot({ path: info.outputPath('screen.png') })
  const pdf = await exportPdf(page, info.outputPath('book.pdf'))
  await page.context().close()

  // The PDF is drawn by pdf.js on a page of its own; nothing leaves this computer.
  const ctx = await browser.newContext(), look = await ctx.newPage()
  await look.route('http://pictures.test/**', (r) => {
    const name = new URL(r.request().url()).pathname.slice(1)
    if (name === 'book.pdf') return r.fulfill({ body: pdf, contentType: 'application/pdf' })
    if (name === 'screen.png') return r.fulfill({ body: shot, contentType: 'image/png' })
    if (/^pdf(\.worker)?\.mjs$/.test(name)) return r.fulfill({ body: readFileSync(PDFJS + name), contentType: 'text/javascript' })
    return r.fulfill({ body: '<!doctype html>', contentType: 'text/html' })
  })
  await look.goto('http://pictures.test/')
  const { shares, drawn } = await look.evaluate(async ({ boxes, trim, at, density }) => {
    const img = new Image(); img.src = '/screen.png'; await img.decode()
    const k = (at.width * density) / trim, [X, Y] = [at.x * density, at.y * density]
    const canvas = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; return c.getContext('2d', { willReadFrequently: true })! }
    const a = canvas(); a.drawImage(img, 0, 0)
    const url = '/pdf.mjs', pdfjs = await import(url)
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.mjs'
    const pdf = await pdfjs.getDocument({ url: '/book.pdf' }).promise, p = await pdf.getPage(3)
    const pt = (trim * 72) / 25.4, one = p.getViewport({ scale: 1 }), scale = (k * trim) / pt, b = canvas()
    // The page may show the bleed around the trim.
    await p.render({ canvas: null, canvasContext: b, viewport: p.getViewport({ scale, offsetX: X - ((one.width - pt) / 2) * scale, offsetY: Y - ((one.height - pt) / 2) * scale }) }).promise
    const shares: Record<string, { share: number; dx: number; dy: number; ink: number }> = {}
    const PAST = 6
    for (const { id, box } of boxes) {
      const x = Math.round(X + box.x * k), y = Math.round(Y + box.y * k), w = Math.round(box.w * k), h = Math.round(box.h * k)
      const s = a.getImageData(x, y, w, h).data, t = b.getImageData(x - PAST, y - PAST, w + 2 * PAST, h + 2 * PAST).data
      shares[id] = { share: 0, dx: 0, dy: 0, ink: 0 }
      for (let dx = -PAST; dx <= PAST; dx++) for (let dy = -PAST; dy <= PAST; dy++) {
        let both = 0, any = 0, ink = 0
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const on = s[4 * (j * w + i)] < 128, off = t[4 * ((j + PAST + dy) * (w + 2 * PAST) + i + PAST + dx)] < 128
          if (on) ink++
          if (on && off) both++
          if (on || off) any++
        }
        if (both / any > shares[id].share) shares[id] = { share: both / any, dx: dx / density, dy: dy / density, ink }
      }
    }
    return { shares, drawn: b.canvas.toDataURL() }
  }, { boxes: pictures.flatMap(linesOf), trim: newBook('', '').trim.w, at, density: 3 })
  writeFileSync(info.outputPath('print.png'), Buffer.from(drawn.split(',')[1], 'base64'))
  for (const [id, { share, dx, ink }] of Object.entries(shares)) {
    expect(ink, id).toBeGreaterThan(1000)
    expect.soft(share, id).toBeGreaterThan(0.9)
    // Up and down the browser puts a line at a whole pixel of its own; sideways nothing may move.
    expect.soft(Math.abs(dx), id).toBeLessThan(0.5)
  }
  await ctx.close()
})

const START = textEl('t', 'caveat', 'By the lake', { x: 20, y: 30, w: 80, h: 40 }, 18)
const WORDS = 'We walked all day along the lake and slept in a small tent under the trees'
for (const seen of [{ width: 1440, height: 900 }, { width: 390, height: 844, density: 3, touch: true }]) {
  test(`typed, made bold, italic and even, numbered, saved, opened again and exported, at ${seen.width} px`, async ({ browser }, info) => {
    test.setTimeout(120_000)
    const errors: string[] = [], dir = info.outputPath('trip')
    let page = await openBook(browser, dir, [pg('a', 'content', [], 1), pg('b', 'content', [START], 1), pg('c', 'content', [], 1), pg('d', 'content', [], 1)], seen)
    page.on('pageerror', (e) => errors.push(e.message))
    const el = () => page.locator('[data-testid=el][data-id=t]'), style = (name: string) => page.getByRole('group', { name: 'Style' }).getByRole('button', { name })
    await turnTo(page, 'b')
    if (seen.touch) {
      const bar = page.getByRole('toolbar', { name: 'Selected' }), drawer = page.locator('.tb-drawer')
      await el().tap()
      await bar.getByRole('button', { name: 'Edit text' }).tap()
      await drawer.getByRole('textbox', { name: 'Text' }).fill(WORDS)
      await bar.getByRole('button', { name: 'Look' }).tap()
      await style('Bold').tap(); await style('Italic').tap()
      await expect(style('Bold')).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('combobox', { name: 'Align' }).selectOption({ label: 'Even edges' })
      await bar.getByRole('button', { name: 'Done' }).tap()
      await page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name: 'Book style' }).tap()
    } else {
      await el().dblclick()
      const typing = el().locator('textarea')
      await page.keyboard.press('Control+a'); await page.keyboard.type(WORDS.slice(0, 30))
      await page.keyboard.press('Control+b'); await page.keyboard.press('Control+i')
      await page.keyboard.type(WORDS.slice(30))
      await expect(typing).toHaveValue(WORDS)
      await expect(typing).toHaveCSS('font-weight', '700')
      await page.keyboard.press('Control+Enter')
      await expect(typing).toHaveCount(0)
      await page.getByRole('combobox', { name: 'Align' }).selectOption({ label: 'Even edges' })
      await expect(style('Bold')).toHaveAttribute('aria-pressed', 'true'); await expect(style('Italic')).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: 'Book style' }).first().click()
    }
    await page.getByRole('checkbox', { name: 'Show page numbers' }).check()
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
    /** All of it, as the page shows it. */
    const all = async () => {
      const text = el().getByTestId('text')
      await expect(text).toHaveText(WORDS)
      for (const [k, v] of [['font-weight', '700'], ['font-style', 'italic'], ['text-align', 'justify']]) await expect(text).toHaveCSS(k, v)
      await expect(page.locator('[data-page-id=b]').getByTestId('page-number')).toHaveText('3')
      return screenLines(page, 't')
    }
    const before = await all()
    const saving: Promise<Download> = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await (await saving).saveAs(join(dir, 'travelbook.json'))
    await page.context().close()

    // Another browser, which knows only the file.
    page = await (await browser.newContext({ viewport: { width: seen.width, height: seen.height }, deviceScaleFactor: seen.density, hasTouch: seen.touch, isMobile: seen.touch })).newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    await openFolder(page, dir)
    await turnTo(page, 'b')
    const after = await all()
    expect(wordsOf(after)).toEqual(wordsOf(before))
    const saved = JSON.parse(readFileSync(join(dir, 'travelbook.json'), 'utf8')) as Book, kept = saved.pages[2].elements[0] as Text
    expect(kept).toEqual({ ...START, text: WORDS, bold: true, italic: true, justify: true })
    expect(wordsOf(await printLines(page, kept))).toEqual(wordsOf(after))
    await exportPdf(page, info.outputPath('book.pdf'))
    const trace = await page.evaluate(() => (window as unknown as { __tbTrace: { page: number; type: string; text?: string }[] }).__tbTrace.map((e) => [e.page, e.text]))
    // Every inside page has its number, the covers have none.
    expect(trace).toContainEqual([2, WORDS])
    expect(trace.filter(([, t]) => /^\d+$/.test(String(t)))).toEqual(expect.arrayContaining([[1, '2'], [2, '3'], [3, '4'], [4, '5']]))
    expect(trace.filter(([i, t]) => i === 0 && t === '1')).toEqual([])
    expect(errors).toEqual([])
    await page.context().close()
  })
}
