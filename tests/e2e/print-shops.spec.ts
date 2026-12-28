import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))
const pt = (mm: number) => (mm * 72) / 25.4

async function toExport(page: Page) {
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
}
async function make(page: Page, saveAs: string): Promise<{ name: string; bytes: Uint8Array }> {
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  await d.saveAs(LOCAL + saveAs)
  return { name: d.suggestedFilename(), bytes: new Uint8Array(readFileSync(LOCAL + saveAs)) }
}

test('a real trip for each printer: the page size is changed by the app’s own question, and the files are what was asked for', async ({ page }) => {
  test.setTimeout(150_000)
  const errors: string[] = [], outside: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => { if (/^https?:/.test(r.url()) && !/^http:\/\/localhost/.test(r.url())) outside.push(r.url()) })
  await page.setViewportSize({ width: 1440, height: 900 })
  await toExport(page)
  const card = page.getByRole('region', { name: 'Where will you print this?' })
  await expect(card.getByRole('radio', { name: /Another printer/ })).toBeChecked()

  await card.getByRole('radio', { name: /^Prodigi/ }).check()
  await card.getByRole('radio', { name: 'Hardcover', exact: true }).check()
  await expect(card.getByTestId('printer-size')).toBeVisible()
  await card.getByRole('button', { name: 'Set the safe margin to 10 mm' }).click()
  await card.getByRole('combobox', { name: 'Sizes Prodigi lists' }).selectOption('A4 portrait')
  await card.getByRole('button', { name: 'Change page size…' }).click()
  await page.getByRole('button', { name: 'Change size and replace my layout' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(card.getByRole('radio', { name: 'Hardcover', exact: true })).toBeChecked()
  await expect(card.getByTestId('printer-size')).toHaveCount(0)

  await expect(card.getByTestId('printer-edge')).toHaveCount(0) // laid out with the printer's margin
  const one = await make(page, 'prodigi.pdf')
  expect(one.name).toBe('trip - Prodigi.pdf')
  const pdf = await PDFDocument.load(one.bytes)
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(24)
  expect(pdf.getPageCount() % 2).toBe(0)
  for (const p of pdf.getPages()) { expect(p.getWidth()).toBeCloseTo(pt(210), 1); expect(p.getHeight()).toBeCloseTo(pt(297), 1) }

  await card.getByRole('radio', { name: /^WhiteWall/ }).check()
  // A4 is no size of theirs, until the person says that it is.
  await expect(card.getByTestId('printer-size')).toBeVisible()
  const tick = card.getByRole('checkbox', { name: '210 × 297 mm is the size on WhiteWall’s own page' })
  await tick.focus(); await page.keyboard.press('Space')
  await expect(tick).toBeChecked(); await expect(tick).toBeFocused()
  await expect(card.getByTestId('printer-size')).toHaveCount(0)
  await card.getByRole('spinbutton', { name: 'Spine width (mm)' }).fill('11')
  await expect(card.getByTestId('printer-spine')).toHaveCount(0)
  const zip = await make(page, 'whitewall.zip')
  expect(zip.name).toBe('trip - WhiteWall.zip')
  const files = unzipSync(zip.bytes)
  expect(Object.keys(files)).toEqual(['trip - WhiteWall inside.pdf', 'trip - WhiteWall cover.pdf'])
  const inside = await PDFDocument.load(files['trip - WhiteWall inside.pdf']), cover = await PDFDocument.load(files['trip - WhiteWall cover.pdf'])
  expect(inside.getPageCount()).toBeGreaterThanOrEqual(28)
  expect(inside.getPageCount() % 4).toBe(0)
  expect(inside.getPage(0).getWidth()).toBeCloseTo(pt(213), 1)
  expect(cover.getPageCount()).toBe(1)
  expect(cover.getPage(0).getWidth()).toBeCloseTo(pt(2 * 210 + 11 + 20), 1)

  await card.getByRole('radio', { name: /^At home/ }).check()
  await card.getByRole('button', { name: 'Go to the booklet' }).click()
  await expect(page.getByRole('region', { name: 'Booklet to print at home' })).toBeInViewport()
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('what is too near the edge is named, shown in Edit, and gone when the pages are laid out again', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await toExport(page)
  const card = page.getByRole('region', { name: 'Where will you print this?' }), edge = card.getByTestId('printer-edge')
  await card.getByRole('radio', { name: /^Prodigi/ }).check()
  await expect(edge).toContainText('nearer than 10 mm')
  await edge.getByRole('button', { name: 'Set the safe margin to 10 mm' }).click()
  await expect(edge).toContainText('still too near')
  await expect(edge.getByRole('listitem').first()).toBeVisible()
  await edge.getByRole('listitem').getByRole('button').first().click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Rebuild layout' }).click()
  await page.getByRole('button', { name: 'Replace my layout' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(card.getByRole('radio', { name: /^Prodigi/ })).toBeChecked()
  await expect(edge).toHaveCount(0)
})

test('on a small phone the card fits, and works by keyboard', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await toExport(page)
  await page.setViewportSize({ width: 320, height: 568 })
  const card = page.getByRole('region', { name: 'Where will you print this?' })
  await card.getByRole('radio', { name: /Another printer/ }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(card.getByRole('radio', { name: /^Prodigi/ })).toBeChecked()
  await page.keyboard.press('ArrowDown')
  await expect(card.getByRole('radio', { name: /^WhiteWall/ })).toBeChecked()
  for (const el of await card.locator('*').all()) {
    const box = await el.boundingBox()
    if (box && box.width > 1) expect(box.x + box.width, await el.evaluate((e) => e.outerHTML.slice(0, 80))).toBeLessThanOrEqual(320)
  }
  const wide = await page.getByTestId('export-screen').evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(wide).toBeLessThanOrEqual(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('under a finger everything of a chosen printer is big enough', async ({ browser }) => {
  test.setTimeout(90_000)
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }), page = await ctx.newPage()
  await toExport(page)
  const card = page.getByRole('region', { name: 'Where will you print this?' })
  await card.getByText(/^Looking for/).tap()
  for (const who of [/^Prodigi/, /^WhiteWall/]) {
    await card.getByRole('radio', { name: who }).check()
    const small = await card.locator('a, button, select, summary, input:not([type=radio], [type=checkbox]), label:has(input:is([type=radio], [type=checkbox]))').evaluateAll((all) =>
      all.flatMap((e) => { const { width: w, height: h } = e.getBoundingClientRect(); return w < 43.5 || h < 43.5 ? [`${e.textContent} ${w}x${h}`] : [] }))
    expect(small).toEqual([])
  }
  await ctx.close()
})
