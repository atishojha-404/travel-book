// Pasting in a diary, in a real browser: from the box to the printed pages.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newBook, type Book, type Element, type Page as BookPage, type StyleId } from '../../src/core/model'
import { writingPagesOf, writtenAnswers } from '../../src/core/prompts'
import { toJson } from '../../src/core/serialize'
import { LINE_HEIGHT, PT_TO_MM } from '../../src/core/style'
import { STYLES } from '../../src/core/styles'
import { mmToPt, safeBox } from '../../src/core/units'
import { writePhoto } from '../fixtures/chat-trip'
import { readPdf } from '../unit/readSheets'
import { small, sticksOut } from './controls'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
type Text = Extract<Element, { type: 'text' }>
interface Seen { width: number; height: number; density?: number; touch?: boolean }

/** Different words again and again, so that lines end at many places. */
const many = (n: number) => {
  const w = 'We left the village before the sun was up and walked slowly down to the river, where the first of many long bridges swung in the wind. "Very AVERAGE tea," said Tom: 20 km and 1,350 m up! You\'ll never believe it (Yaks) — fine.'.split(' ')
  return Array.from({ length: n }, (_, i) => w[(i * 7 + Math.floor(i / 5) * 3) % w.length]).join(' ')
}
const LONG = [many(800), many(500), many(500)].join('\n\n')
const FLIGHT = 'The plane was so small that everyone was weighed.\nIt landed uphill.'
const HOME = '12 Nov: the day we fly home, if the clouds let us'
const REST = 'Slept until nine and washed all the socks.'
const TEA = 'Tea with the monks, and snow on the roof.'
/** Photos are of 5, 6 and 8 November: the 7th has none, and what is the diary's third day must be asked. */
const DIARY = `5 November 2024: Flight to Lukla
${FLIGHT}

6 Nov - Namche
${LONG}

${HOME}
Nobody wants to think of it yet.

7 Nov: Rest day
${REST}

Day 3: Tengboche
${TEA}
`

async function writeTrip(dir: string) {
  mkdirSync(dir, { recursive: true })
  for (const [i, taken] of ['05 08:10', '05 13:30', '06 09:00', '06 17:45', '08 07:20', '08 12:00'].entries()) await writePhoto(join(dir, `DSC_000${i + 1}.JPG`), i, `2024:11:${taken}:00`)
}
const newPage = async (browser: Browser, { width, height, density, touch }: Seen) =>
  (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: density, hasTouch: touch, isMobile: touch })).newPage()
async function openFolder(page: Page, dir: string) {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
}
async function carryOn(page: Page, dir: string) {
  await openFolder(page, dir)
  await page.getByRole('button', { name: /^Continue where/ }).click()
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 })
}
async function build(page: Page, dir: string) {
  await openFolder(page, dir)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
}
const press = (page: Page, touch: boolean | undefined, name: string | RegExp) => {
  const button = page.getByRole('button', { name, exact: true })
  return touch ? button.tap() : button.click()
}
const theWindow = (page: Page) => page.getByRole('dialog', { name: 'Paste in a diary' })
async function openWindow(page: Page, touch?: boolean) {
  if (touch) {
    await page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name: 'Add', exact: true }).tap()
    await press(page, touch, 'Paste in a diary…')
  } else {
    await press(page, touch, 'Write')
    await page.getByRole('menuitem', { name: 'Paste in a diary…' }).click()
  }
  await expect(theWindow(page)).toBeVisible()
}
/** What will happen, once it is worked out with the fonts that are there. */
async function plan(page: Page): Promise<string> {
  await page.waitForFunction(() => document.fonts.status === 'loaded')
  const line = theWindow(page).getByText(/^\d+ parts? on \d+ pages?\. The book /)
  await expect(line).toBeVisible()
  await expect(line).not.toHaveAttribute('data-stale')
  return (await line.textContent())!
}
/** Turns to the page `id` and waits until it stands still with its fonts. */
async function turnTo(page: Page, id: string) {
  const shown = page.locator(`[data-page-id="${id}"]`)
  for (let i = 0; i < 40 && !(await shown.count()); i++) await page.getByRole('button', { name: /^Next (page|spread)$/ }).click()
  await expect(shown).toBeVisible()
  await page.evaluate((id) => new Promise<void>((done) => {
    let was = '', still = 0
    const see = () => {
      const b = document.querySelector(`[data-page-id="${id}"]`)!.getBoundingClientRect(), now = `${b.x} ${b.y} ${b.width}`
      still = now === was && document.fonts.status === 'loaded' ? still + 1 : 0; was = now
      if (still < 15) requestAnimationFrame(see); else done()
    }
    see()
  }), id)
}
async function save(page: Page, to: string): Promise<Book> {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await (await download).saveAs(to)
  return JSON.parse(readFileSync(to, 'utf8')) as Book
}
async function exportPdf(page: Page, to: string) {
  const step = page.getByRole('button', { name: /^Step: / }) // a phone keeps the steps in a menu
  if (await step.count()) { await step.click(); await page.getByRole('menuitem', { name: /Export/ }).click() }
  else await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('radio', { name: /^Screen/ }).check()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  await (await download).saveAs(to)
  return readPdf(new Uint8Array(readFileSync(to)))
}

const answersOn = (p: BookPage) => p.elements.filter((e): e is Text => e.type === 'text' && e.role === 'prompt-answer')
const linesOver = (book: Book, day: number) => writingPagesOf(book, day).flatMap((p) => p.elements.flatMap((e) => (e.type === 'text' && e.role === 'prompt' ? [e.text] : [])))
const bare = (text: string) => text.replace(/\s+/g, '')

/**
 * Where the letters of each writing page are drawn in the PDF, in mm from the page's corner: all of them inside the safe
 * area, and as many lines as fill the boxes. By page: the top of the first letters and the foot of the last.
 */
function inPrint(book: Book, pdf: Awaited<ReturnType<typeof readPdf>>): { index: number; top: number; foot: number }[] {
  expect(pdf).toHaveLength(book.pages.length)
  const mm = (pt: number) => (pt * 25.4) / 72, SLACK = 0.5 // a swash may lean over the edge by a hair
  return book.pages.flatMap((p, index) => {
    const texts = p.elements.filter((e): e is Text => e.type === 'text' && (e.role === 'prompt' || e.role === 'prompt-answer'))
    if (!texts.length) return []
    const { w, h, fills } = pdf[index], s = safeBox(book, index % 2 ? 'left' : 'right')
    const x0 = (w - mmToPt(book.trim.w)) / 2, y0 = (h - mmToPt(book.trim.h)) / 2 // the bleed around the trim, if any
    const colors = new Set(texts.map((e) => e.color.toLowerCase()))
    const ink = fills.filter((f) => colors.has(f.color.toLowerCase())).map((f) => ({ left: mm(f.x0 - x0), right: mm(f.x1 - x0), top: mm(h - f.y1 - y0), foot: mm(h - f.y0 - y0) }))
    const lines = texts.reduce((n, e) => n + Math.round(e.box.h / (e.sizePt * PT_TO_MM * LINE_HEIGHT)), 0), blank = texts.reduce((n, e) => n + e.text.trimEnd().split('\n\n').length, 0)
    expect(ink.length, `page ${index + 1}`).toBeGreaterThanOrEqual(lines - blank)
    const out = { index, left: Math.min(...ink.map((i) => i.left)), right: Math.max(...ink.map((i) => i.right)), top: Math.min(...ink.map((i) => i.top)), foot: Math.max(...ink.map((i) => i.foot)) }
    expect(out.left, `left, page ${index + 1}`).toBeGreaterThan(s.x - SLACK)
    expect(out.right, `right, page ${index + 1}`).toBeLessThan(s.x + s.w + SLACK)
    expect(out.top, `top, page ${index + 1}`).toBeGreaterThan(s.y - SLACK)
    expect(out.foot, `foot, page ${index + 1}`).toBeLessThan(s.y + s.h + SLACK)
    return [out]
  })
}

for (const seen of [{ width: 1440, height: 900 }, { width: 390, height: 844, density: 2, touch: true }] as Seen[]) {
  test(`a diary is pasted, corrected, added, undone, added again, saved, opened and printed, at ${seen.width} px`, async ({ browser }, info) => {
    test.setTimeout(120_000)
    const { touch } = seen, dir = info.outputPath('trip'), errors: string[] = []
    await writeTrip(dir)
    let page = await newPage(browser, seen)
    page.on('pageerror', (e) => errors.push(e.message))
    await build(page, dir)
    const pages = async () => Number(await page.getByTestId('editor').getAttribute('data-pages')), start = await pages()

    // On the cover, which belongs to no day.
    await openWindow(page, touch)
    await page.getByRole('textbox', { name: 'Your diary' }).fill(DIARY)
    await press(page, touch, 'Next')
    const part = (name: string) => page.getByRole('group', { name, exact: true }), goes = (name: string) => part(name).getByRole('combobox', { name: 'Goes to' })
    const chosen = (name: string) => goes(name).locator('option:checked')
    await expect(theWindow(page).getByRole('group')).toHaveCount(5)
    await expect(chosen('5 November 2024: Flight to Lukla')).toHaveText(/^Day 1 · 5 Nov/)
    await expect(chosen('6 Nov - Namche')).toHaveText(/^Day 2 · 6 Nov/)
    await expect(chosen('7 Nov: Rest day')).toHaveText(/^Day 2 · 6 Nov/)
    await expect(part('7 Nov: Rest day')).toContainText('7 Nov is not in the book, so it goes with the day before.')

    // The line about the flight home is no heading, and the diary's third day is the book's.
    await part(HOME).getByRole('button', { name: 'Join to the part above' })[touch ? 'tap' : 'click']()
    await expect(theWindow(page).getByRole('group')).toHaveCount(4)
    await expect(chosen('Day 3: Tengboche')).toHaveText('Choose a day…')
    await press(page, touch, 'Add to the book')
    await expect(theWindow(page).getByText('1 part still needs a day.')).toBeVisible()
    await expect(goes('Day 3: Tengboche')).toBeFocused()
    const ask = page.getByRole('radiogroup', { name: "Your diary counts days. Is its Day 3 the 7 Nov (counting every day) or 8 Nov (the book's Day 3)?" })
    await ask.getByRole('radio', { name: "8 Nov, the book's Day 3" }).check()
    await expect(chosen('Day 3: Tengboche')).toHaveText(/^Day 3 · 8 Nov/)
    const will = await plan(page)
    expect(will).toMatch(new RegExp(`^4 parts on \\d+ pages\\. The book grows from ${start} to \\d+ pages\\.$`))
    if (touch) { expect(await small(page)).toEqual([]); expect(await sticksOut(page)).toBe(0) }

    const words = (text: string) => page.getByTestId('text').filter({ hasText: text })
    await press(page, touch, 'Add to the book')
    await expect(theWindow(page)).toHaveCount(0)
    await expect(page.getByText('Added 4 parts of your diary.')).toBeAttached()
    await expect(words('It landed uphill.')).toBeVisible() // the first page that got words
    const grown = await pages()
    expect(will).toContain(`to ${grown} pages.`)
    expect(grown % 4).toBe(0)

    // One step back takes all of it away, and nothing need be pasted again.
    await press(page, touch, 'Undo')
    await expect(page.getByTestId('editor')).toHaveAttribute('data-pages', String(start))
    await expect(words('It landed uphill.')).toHaveCount(0)
    await openWindow(page, touch)
    await expect(theWindow(page).getByRole('group')).toHaveCount(4)
    expect(await plan(page)).toBe(will)
    await press(page, touch, 'Add to the book')
    await expect(page.getByTestId('editor')).toHaveAttribute('data-pages', String(grown))

    const book = await save(page, join(dir, 'travelbook.json'))
    expect(book.version).toBe(1)
    expect(writtenAnswers(book, 1)).toEqual([FLIGHT])
    expect(bare(writtenAnswers(book, 2).join(''))).toBe(bare(`${LONG}${HOME}Nobody wants to think of it yet.${REST}`))
    expect(writtenAnswers(book, 3)).toEqual([TEA])
    expect([1, 2, 3].map((d) => linesOver(book, d))).toEqual([['Flight to Lukla'], ['Namche', '7 Nov · Rest day'], ['Tengboche']])
    expect(writingPagesOf(book, 2).length).toBeGreaterThan(2)
    await page.context().close()

    // Another browser, which knows only the file.
    page = await newPage(browser, seen)
    page.on('pageerror', (e) => errors.push(e.message))
    await carryOn(page, dir)
    for (const p of [1, 2, 3].flatMap((d) => writingPagesOf(book, d))) {
      await turnTo(page, p.id)
      const on = page.locator(`[data-page-id="${p.id}"]`)
      for (const a of answersOn(p)) await expect(on.locator(`[data-id="${a.id}"] [data-testid=text]`)).toHaveText(a.text)
    }
    const pdf = await exportPdf(page, info.outputPath('book.pdf'))
    expect(inPrint(book, pdf)).toHaveLength([1, 2, 3].reduce((n, d) => n + writingPagesOf(book, d).length, 0))
    expect(errors).toEqual([])
    await page.context().close()
  })
}

test('a text file goes under what is in the box, and a file that is not text is refused', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await build(page, TRIP)
  await openWindow(page)
  const box = page.getByRole('textbox', { name: 'Your diary' })
  await box.fill('Written at home')
  const choose = async (name: string, buffer: Buffer) => {
    const chooser = page.waitForEvent('filechooser')
    await theWindow(page).getByText('Open a text file…').click()
    await (await chooser).setFiles({ name, mimeType: 'text/plain', buffer })
  }
  await choose('letter.txt', Buffer.from('PK\u0003\u0004\0\0word/document.xml', 'latin1'))
  await expect(page.getByRole('alert')).toHaveText("This file isn't plain text. Open it, copy the words and paste them here.")
  await expect(box).toHaveValue('Written at home')
  // As an old Windows program writes it.
  await choose('diary.txt', Buffer.from('2 Nov: Caf\u00e9 by the lake\r\nCr\u00eapes for breakfast \x96 \x805.', 'latin1'))
  await expect(box).toHaveValue('Written at home\n\n2 Nov: Café by the lake\nCrêpes for breakfast – €5.')
  await expect(page.getByText('Added the words of diary.txt.')).toBeVisible()
  await press(page, false, 'Next')
  await expect(theWindow(page).getByRole('group')).toHaveCount(2)
  await expect(page.getByRole('group', { name: '2 Nov: Café by the lake' })).toContainText('Crêpes for breakfast – €5.')
})

/** The words stand in the middle of their box, so a line that ends elsewhere on screen than in print, which a hair's width decides, moves them by half a line. */
const NEAR = (12 * PT_TO_MM * LINE_HEIGHT) / 2 + 1
for (const theme of Object.keys(STYLES) as StyleId[]) {
  test(`full pages of writing start at the top in the ${theme} style, on screen and in print`, async ({ browser }, info) => {
    test.setTimeout(120_000)
    const dir = info.outputPath('trip'), pg = (id: string, kind: BookPage['kind'], day?: number): BookPage => ({ id, kind, background: 'plain', elements: [], ...(day ? { day } : {}) })
    await writeTrip(dir)
    writeFileSync(join(dir, 'travelbook.json'), toJson({ ...newBook('Lake', 'A'), theme, pages: [pg('cover', 'cover'), pg('a', 'content', 1), pg('b', 'content', 1), pg('back', 'back')],
      photos: [{ id: 'DSC_0001.JPG', relPath: 'DSC_0001.JPG', size: readFileSync(join(dir, 'DSC_0001.JPG')).length, takenAt: null }], picks: ['DSC_0001.JPG'] }))
    const page = await newPage(browser, { width: 1440, height: 900, density: 2 })
    await carryOn(page, dir)
    await openWindow(page)
    await page.getByRole('textbox', { name: 'Your diary' }).fill(`5 Nov 2024: The long walk\n${LONG}`)
    await press(page, false, 'Next')
    await plan(page)
    await press(page, false, 'Add to the book')
    await expect(theWindow(page)).toHaveCount(0)
    const book = await save(page, info.outputPath('travelbook.json')), written = writingPagesOf(book, 1), s = safeBox(book, 'right')
    expect(written.length).toBeGreaterThan(2)
    // As print sets it: this browser rounds the widths of letters otherwise.
    await page.addStyleTag({ content: '[data-testid=text] { text-rendering: geometricPrecision }' })
    for (const [i, p] of written.entries()) {
      await turnTo(page, p.id)
      const paper = page.locator(`[data-page-id="${p.id}"]`)
      await paper.screenshot({ path: info.outputPath(`${theme}-${i + 1}.png`) })
      const { top, foot } = await paper.evaluate((el, h) => {
        const page = el.getBoundingClientRect(), k = page.height / h, rects = Array.from(el.querySelectorAll('[data-testid=text]')).flatMap((t) => { const r = document.createRange(); r.selectNodeContents(t); return Array.from(r.getClientRects()) })
        return { top: (Math.min(...rects.map((r) => r.top)) - page.top) / k, foot: (Math.max(...rects.map((r) => r.bottom)) - page.top) / k }
      }, book.trim.h)
      expect(Math.abs(top - s.y), `top of page ${i + 1}`).toBeLessThan(NEAR)
      expect(foot, `foot of page ${i + 1}`).toBeLessThan(s.y + s.h + NEAR)
      if (i < written.length - 1) expect(foot, `foot of page ${i + 1}`).toBeGreaterThan(s.y + s.h - 15)
    }
    const drawn = inPrint(book, await exportPdf(page, info.outputPath('book.pdf')))
    expect(drawn).toHaveLength(written.length)
    for (const { top, index } of drawn) expect(top, `printed top of page ${index + 1}`).toBeLessThan(s.y + 4)

    // The letters of another style take other room: the same words, still on their pages.
    // Only one changes to Vintage: its rough letters make by far the largest files, and four at once starve the tests beside them.
    const other: StyleId = theme === 'diary' ? 'vintage' : theme === 'minimal' ? 'scrapbook' : theme === 'scrapbook' ? 'minimal' : 'diary'
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByRole('button', { name: 'Book style' }).click()
    await page.getByRole('dialog', { name: 'Book style' }).getByRole('button', { name: STYLES[other].label, exact: true }).click()
    await page.getByRole('dialog', { name: 'Book style' }).getByRole('button', { name: 'Done' }).click()
    const later = await save(page, info.outputPath('other.json'))
    expect(later.theme).toBe(other)
    expect(bare(writtenAnswers(later, 1).join(''))).toBe(bare(writtenAnswers(book, 1).join('')))
    inPrint(later, await exportPdf(page, info.outputPath('other.pdf')))
    await page.context().close()
  })
}

test('words typed in a phone\'s drawer push down what stands under them, in print too', async ({ browser }, info) => {
  test.setTimeout(120_000)
  const dir = info.outputPath('trip')
  await writeTrip(dir)
  const page = await newPage(browser, { width: 390, height: 844, density: 2, touch: true })
  await build(page, dir)
  await openWindow(page, true)
  await page.getByRole('textbox', { name: 'Your diary' }).fill('5 Nov 2024: The morning\nEggs.\n\n5 Nov 2024: The evening\nWe slept.')
  await press(page, true, 'Next')
  await plan(page)
  await press(page, true, 'Add to the book')
  await expect(theWindow(page)).toHaveCount(0)
  await page.locator('[data-testid=el]').filter({ hasText: 'Eggs.' }).tap()
  await press(page, true, 'Edit text')
  await page.getByRole('textbox', { name: 'Text' }).fill(many(140))
  await page.locator('.tb-drawer').getByRole('button', { name: 'Close' }).tap()
  const book = await save(page, info.outputPath('travelbook.json'))
  expect(writtenAnswers(book, 1)).toEqual([many(140), 'We slept.'])
  const els = writingPagesOf(book, 1)[0].elements.filter((e) => e.type === 'text').sort((a, b) => a.box.y - b.box.y)
  expect(els[1].box.h).toBeGreaterThan(30)
  els.slice(1).forEach((e, i) => expect(e.box.y).toBeGreaterThan(els[i].box.y + els[i].box.h))
  inPrint(book, await exportPdf(page, info.outputPath('book.pdf')))
  await page.context().close()
})
