// Editing a built book later: replace a photo, add a page, delete a page; the export stays a multiple of 4 pages.
import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))

test('replace a photo, add a page, delete a page: the exported PDF is still a multiple of 4 pages', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  const editor = page.getByTestId('editor')
  await expect(editor).toBeVisible()
  const pageCount = async () => Number(await editor.getAttribute('data-pages'))
  const start = await pageCount()
  expect(start % 4).toBe(0)

  // Replace the first photo of the first content spread.
  await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('button', { name: 'Next spread' }).click()
  const photoEl = page.getByTestId('spread').locator('[data-testid="el"][data-type="photo"]').first()
  const img = photoEl.getByTestId('photo-img')
  await expect(img).toBeVisible()
  const before = await img.getAttribute('src')
  await photoEl.click()
  await page.getByRole('button', { name: 'Replace photo' }).click()
  const picker = page.getByRole('dialog', { name: 'Choose a photo' })
  await expect(picker).toBeVisible()
  await picker.locator('button[aria-label]:not([aria-current])').filter({ has: page.getByTestId('thumb') }).first().click()
  await expect(picker).toHaveCount(0)
  await expect(img).not.toHaveAttribute('src', before!)

  // Add a page after this spread: a blank content page, still a multiple of 4.
  await page.getByRole('button', { name: 'Add page' }).click()
  const added = await pageCount()
  expect(added % 4).toBe(0)
  expect(added).toBeGreaterThanOrEqual(start)
  const blank = page.getByTestId('spread').locator('[data-testid="page"][data-active]')
  await expect(blank).toHaveAttribute('data-kind', 'content')
  await expect(blank.locator('[data-testid="el"]')).toHaveCount(0)

  // Delete it again (it is the current page), after confirming.
  await page.getByRole('button', { name: 'Delete page' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete page' }).click()
  const after = await pageCount()
  expect(after % 4).toBe(0)

  // Export the plain copy and count its pages.
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(page.getByTestId('export-plan')).toHaveText(new RegExp(`^1 PDF, ${after} pages each`))
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  await d.saveAs(LOCAL + 'e2e-pages.pdf')
  const pdf = await PDFDocument.load(readFileSync(LOCAL + 'e2e-pages.pdf'))
  expect(pdf.getPageCount()).toBe(after)
  expect(pdf.getPageCount() % 4).toBe(0)
  expect(errors).toEqual([])
})
