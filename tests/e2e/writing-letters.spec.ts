// Bold for an answer in a real browser: while its words are being typed, with a font that comes late, and when it moves
// the answer to another page.
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Book } from '../../src/core/model'
import { writingPagesOf, writtenAnswers } from '../../src/core/prompts'
import { writePhoto } from '../fixtures/chat-trip'

const words = (n: number) => Array.from({ length: n }, (_, i) => `river${i}`).join(' ')
const all = (b: Book) => writtenAnswers(b, 1).join(' ').split(/\s+/)
/** Where all writing stands, without the ids, which are new each time. */
const laid = (b: Book) => writingPagesOf(b, 1).map((p) => p.elements.flatMap((e) => (e.type === 'text' ? [{ text: e.text, bold: !!e.bold, sizePt: e.sizePt, y: e.box.y, h: e.box.h }] : [])))
const LONG = `5 Nov 2024: Long\n${words(1500)}`

const written = (page: Page, text: string) => page.locator('[data-testid=el]').filter({ hasText: text }).first()
const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' })
const leave = (field: Locator) => field.evaluate((el: HTMLElement) => el.blur())

/** A book with the diary in it, its first writing page in view. */
async function start(page: Page, info: TestInfo, diary: string) {
  const dir = info.outputPath('trip')
  mkdirSync(dir, { recursive: true })
  for (const [i, taken] of ['05 08:10', '05 13:30', '06 09:00'].entries()) await writePhoto(join(dir, `DSC_000${i + 1}.JPG`), i, `2024:11:${taken}:00`)
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  const write = page.getByRole('button', { name: 'Write', exact: true })
  if (await write.count()) { await write.click(); await page.getByRole('menuitem', { name: 'Paste in a diary…' }).click() }
  else { await page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name: 'Add', exact: true }).click(); await page.getByRole('button', { name: 'Paste in a diary…' }).click() }
  const dialog = page.getByRole('dialog', { name: 'Paste in a diary' })
  await page.getByRole('textbox', { name: 'Your diary' }).fill(diary)
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Add to the book' }).click()
  await expect(dialog).toHaveCount(0)
}
let saves = 0
async function save(page: Page, info: TestInfo): Promise<Book> {
  const to = info.outputPath(`book-${++saves}.json`), download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await (await download).saveAs(to)
  return JSON.parse(readFileSync(to, 'utf8')) as Book
}
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' }).click()
/** Bold for the one who types: the page is not laid out before the field is left. */
async function boldInside(page: Page, field: Locator) {
  await page.keyboard.press('Control+b')
  await expect(field).toHaveCSS('font-weight', '700')
  await expect(field).toBeFocused()
}

/** Two answers on one page, the second so long that a few words more in bold need another page. */
async function nearlyFull(page: Page, info: TestInfo): Promise<Book> {
  await start(page, info, '5 Nov 2024: One\nEggs first.\n\n5 Nov 2024: Two\nTea.')
  let before = await save(page, info), n = 400
  for (const step of [30, 5, 1]) for (;;) {
    await written(page, n === 400 ? 'Tea.' : 'river0 ').dblclick()
    const field = page.locator('[data-testid=el] textarea')
    await field.fill(words(n + step))
    await leave(field)
    const now = await save(page, info)
    if (writingPagesOf(now, 1).length > 1) { await undo(page); break }
    before = now
    n += step
  }
  return before
}
const moved = (b: Book) => writingPagesOf(b, 1).map((p) => p.elements.some((e) => e.type === 'text' && e.role === 'prompt-answer' && e.text.startsWith('river0 ')))

test('Ctrl + B while an answer is written on its page keeps the box open and every word', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const before = await nearlyFull(page, info)
  await written(page, 'river0 ').dblclick()
  const field = page.locator('[data-testid=el] textarea')
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' MYNEW')
  await boldInside(page, field)
  await page.keyboard.type('WORDS')
  await leave(field)
  const after = await save(page, info)
  expect(all(after)).toEqual([...all(before), 'MYNEWWORDS'])
  expect(moved(after)).toEqual([false, true])
  await expect(inspector(page).getByRole('textbox', { name: 'Text' })).toHaveValue(/^river0 .*MYNEWWORDS$/s)
  await undo(page)
  expect((await save(page, info)).pages).toEqual(before.pages)
})

test('Ctrl + B in a long part, on its page and in the panel, repeats no word', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await start(page, info, LONG)
  const before = await save(page, info)
  await written(page, 'river0 ').dblclick()
  await boldInside(page, page.locator('[data-testid=el] textarea'))
  await leave(page.locator('[data-testid=el] textarea'))
  const onPage = await save(page, info)
  expect(all(onPage)).toEqual(all(before))
  expect(laid(onPage)).not.toEqual(laid(before))
  await undo(page)
  expect((await save(page, info)).pages).toEqual(before.pages)

  const field = inspector(page).getByRole('textbox', { name: 'Text' })
  await field.click()
  await page.keyboard.press('Control+b')
  await expect(inspector(page).getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true')
  await leave(field)
  expect(laid(await save(page, info))).toEqual(laid(onPage))
})

test('Ctrl + B in a phone\'s drawer keeps what is typed before and after it', async ({ browser }, info) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage()
  await start(page, info, LONG)
  const before = await save(page, info)
  await written(page, 'river0 ').tap()
  await page.getByRole('button', { name: 'Edit text' }).tap()
  const field = page.getByRole('textbox', { name: 'Text' })
  await expect(field).toBeFocused()
  await page.keyboard.press('Control+Home')
  await page.keyboard.type('MY')
  await page.keyboard.press('Control+b')
  await page.keyboard.type('NEW ')
  await expect(field).toHaveValue(/^MYNEW river0 /)
  await page.locator('.tb-drawer').getByRole('button', { name: 'Close' }).tap()
  const after = await save(page, info)
  expect(all(after)).toEqual(['MYNEW', ...all(before)])
  expect(laid(after)[0].find((e) => e.text.startsWith('MYNEW'))).toMatchObject({ bold: true })
  await undo(page)
  expect((await save(page, info)).pages).toEqual(before.pages)
  await page.context().close()
})

test('the first Bold is laid out as any later one, however late its font comes', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  let come!: () => void
  const late = new Promise<void>((done) => { come = done })
  await page.route('**/Kalam-Bold*', async (route) => { await late; await route.continue() })
  await start(page, info, LONG)
  await written(page, 'river0 ').click()
  const bold = inspector(page).getByRole('button', { name: 'Bold' })
  await bold.click()
  setTimeout(come, 1000)
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  const first = await save(page, info)
  await page.waitForFunction(() => document.fonts.check("700 20px 'Kalam'"))
  await undo(page)
  await written(page, 'river0 ').click()
  await bold.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  expect(laid(first)).toEqual(laid(await save(page, info)))
  await undo(page)
  await undo(page) // the diary itself: the wait left no step of its own
  await expect(written(page, 'river0 ')).toHaveCount(0)
})

test('Bold does not wait for a font that cannot be had', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/Kalam-Bold*', (route) => route.abort())
  await start(page, info, LONG)
  await written(page, 'river0 ').click()
  const bold = inspector(page).getByRole('button', { name: 'Bold' })
  await bold.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
})

test('an answer that Bold moves to another page stays selected', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await nearlyFull(page, info)
  await written(page, 'river0 ').click()
  const bold = inspector(page).getByRole('button', { name: 'Bold' })
  await bold.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  await expect(inspector(page).getByRole('textbox', { name: 'Text' })).toHaveValue(/^river0 /)
  expect(moved(await save(page, info))).toEqual([false, true])
})

/** Holds the fonts back until the function it gives is called. */
async function late(page: Page, font: string) {
  let come!: () => void
  const there = new Promise<void>((done) => { come = done })
  await page.route(`**/${font}*`, async (route) => { await there; await route.continue() })
  return come
}

test('words and a Bold whose font comes after them are one undo step', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const come = await late(page, 'Kalam-Bold')
  await start(page, info, LONG)
  const before = await save(page, info)
  await written(page, 'river0 ').dblclick()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' ONE')
  await page.keyboard.press('Control+b')
  await page.keyboard.type('TWO')
  await leave(page.locator('[data-testid=el] textarea'))
  const bold = inspector(page).getByRole('button', { name: 'Bold' })
  await expect(bold).toHaveAttribute('aria-pressed', 'false')
  come()
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  expect(all(await save(page, info))).toContain('ONETWO')
  await undo(page)
  expect((await save(page, info)).pages).toEqual(before.pages)
})

test('Bold pressed twice before its font has come leaves the answer as it was', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const come = await late(page, 'Kalam-Bold')
  await start(page, info, LONG)
  const before = laid(await save(page, info))
  await written(page, 'river0 ').click()
  const bold = inspector(page).getByRole('button', { name: 'Bold' })
  await bold.click()
  await bold.click()
  come()
  await page.waitForFunction(() => document.fonts.check("700 20px 'Kalam'"))
  await page.waitForTimeout(300)
  await expect(bold).toHaveAttribute('aria-pressed', 'false')
  expect(laid(await save(page, info)).flat().some((e) => e.bold)).toBe(false)
  expect(laid(await save(page, info))[0][0]).toEqual(before[0][0])
})

test('a font that never comes holds up no plain text, and Bold for an answer only for a while', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/Kalam-*', () => {}) // no answer
  await start(page, info, '5 Nov 2024: One\nEggs first.')
  await written(page, 'Eggs first.').click()
  const bold = inspector(page).getByRole('button', { name: 'Bold' }), italic = inspector(page).getByRole('button', { name: 'Italic' })
  await italic.click()
  await expect(italic).toHaveAttribute('aria-pressed', 'true', { timeout: 1000 })
  await bold.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 })
  await page.getByRole('button', { name: 'Add text' }).click()
  await expect(bold).toHaveAttribute('aria-pressed', 'false')
  await bold.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'true', { timeout: 1000 })
})

test('the style pressed last is the one the book gets, however late the first one\'s font', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const come = await late(page, 'SpecialElite')
  await start(page, info, '5 Nov 2024: One\nEggs first.')
  await page.getByRole('button', { name: 'Book style' }).click()
  const panel = page.getByRole('dialog', { name: 'Book style' })
  await panel.getByRole('button', { name: 'Vintage' }).click()
  await panel.getByRole('button', { name: 'Diary' }).click()
  come()
  await page.waitForFunction(() => document.fonts.check("20px 'Special Elite'"))
  await page.waitForTimeout(300)
  await expect(panel.getByRole('button', { name: 'Diary' })).toHaveAttribute('aria-pressed', 'true')
})
