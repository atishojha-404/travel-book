import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))
const A4 = { width: (297 * 72) / 25.4, height: (210 * 72) / 25.4 }

test.use({ timezoneId: 'Asia/Kathmandu' })

async function toExport(page: Page, crew: string[] = [], language?: string) {
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  if (crew.length) await page.getByRole('button', { name: 'Crew', exact: true }).click()
  for (const name of crew) {
    await page.getByRole('textbox', { name: 'New person name' }).fill(name)
    await page.getByRole('button', { name: 'Add person' }).click()
  }
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  if (language) {
    await page.getByRole('button', { name: 'Book style', exact: true }).click()
    const panel = page.getByRole('dialog', { name: 'Book style' })
    await panel.getByRole('combobox', { name: 'Book language' }).selectOption({ label: language })
    await panel.getByRole('button', { name: 'Done' }).click()
  }
  await page.getByRole('button', { name: 'Export', exact: true }).click()
}
async function make(page: Page, button: string, saveAs: string): Promise<{ name: string; bytes: Uint8Array }> {
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: button }).click()
  const d = await download
  await d.saveAs(LOCAL + saveAs)
  return { name: d.suggestedFilename(), bytes: new Uint8Array(readFileSync(LOCAL + saveAs)) }
}

test('a test sheet, then the booklet, from a real trip; the choices are remembered with the book', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  await toExport(page)
  const card = page.getByRole('region', { name: 'Booklet to print at home' })
  await expect(card.getByRole('radio', { name: 'A4' })).toBeChecked()
  await expect(card.getByRole('radio', { name: /flip on short edge/ })).toBeChecked()

  const one = await make(page, 'Make test sheet', 'booklet-test.pdf')
  expect(one.name).toBe('trip - booklet test.pdf')
  const sheet = await PDFDocument.load(one.bytes)
  expect(sheet.getPageCount()).toBe(2)
  expect(sheet.getPage(0).getWidth()).toBeCloseTo(A4.width, 1)
  expect(sheet.getPage(0).getHeight()).toBeCloseTo(A4.height, 1)

  const all = await make(page, 'Make booklet', 'booklet.pdf')
  expect(all.name).toBe('trip - booklet.pdf')
  const sheets = Number(/^(\d+) sheets? of A4/.exec((await page.getByTestId('booklet-plan').textContent())!)![1])
  expect((await PDFDocument.load(all.bytes)).getPageCount()).toBe(2 * sheets)
  expect(all.bytes.byteLength).toBeGreaterThan(20_000) // photos are in it
  await expect(page.getByTestId('booklet-file')).toContainText(`${sheets} sheets`)

  await card.getByRole('radio', { name: 'Letter' }).check()
  await card.getByRole('radio', { name: /flip on long edge/ }).check()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(card.getByRole('radio', { name: 'Letter' })).toBeChecked()
  const long = await make(page, 'Make booklet', 'booklet-long.pdf')
  expect((await PDFDocument.load(long.bytes)).getPage(1).getWidth()).toBeCloseTo(11 * 72, 1)
  // For a look at them (needs poppler; skipped quietly without it).
  try { for (const f of ['booklet-test', 'booklet', 'booklet-long']) execFileSync('pdftoppm', ['-png', '-r', '60', `${LOCAL}${f}.pdf`, LOCAL + f]) } catch { /* no pdftoppm */ }
  expect(errors).toEqual([])
})

test("one side at a time, for friends, in Nepali: fronts and backs of everyone's own copy", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => { (window as { __tbTrace?: unknown[] }).__tbTrace = [] })
  await toExport(page, ['Asha', 'सुमन'], 'नेपाली (Nepali)')
  const card = page.getByRole('region', { name: 'Booklet to print at home' })
  await card.getByRole('radio', { name: /One side at a time/ }).check()
  await page.getByRole('checkbox', { name: /plain copy/i }).uncheck()
  await page.getByRole('radio', { name: /Screen/ }).check()
  const { name, bytes } = await make(page, 'Make booklets', 'booklets.zip')
  expect(name).toBe('trip - booklet.zip')
  const files = unzipSync(bytes)
  expect(Object.keys(files)).toEqual(['Asha', 'सुमन'].flatMap((n) => [`trip - ${n} - booklet 1 fronts.pdf`, `trip - ${n} - booklet 2 backs.pdf`]))
  const counts = await Promise.all(Object.values(files).map(async (f) => (await PDFDocument.load(f)).getPageCount()))
  expect(new Set(counts).size).toBe(1)
  writeFileSync(LOCAL + 'booklet-fronts.pdf', Object.values(files)[2])
  // Their own covers, and the days in the book's language.
  const texts = await page.evaluate(() => (window as unknown as { __tbTrace: { type: string; text?: string }[] }).__tbTrace.map((e) => e.text ?? ''))
  for (const n of ['Asha', 'सुमन']) expect(texts.some((t) => t.includes(n))).toBe(true)
  expect(texts.filter((t) => t.startsWith('दिन')).length).toBeGreaterThan(0)
  expect(texts.filter((t) => t.startsWith('Day '))).toEqual([])
})

test('fits a small phone, and every choice works by keyboard', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await toExport(page)
  await page.setViewportSize({ width: 320, height: 568 })
  const card = page.getByRole('region', { name: 'Booklet to print at home' })
  await card.getByRole('radio', { name: /flip on short edge/ }).focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(card.getByRole('radio', { name: /One side at a time/ })).toBeChecked()
  await page.keyboard.press('Tab')
  await expect(card.getByRole('checkbox', { name: /without turning it over/ })).toBeFocused()
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})
