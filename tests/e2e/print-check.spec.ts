import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('the print check lists problems and "Show me" opens the element in Edit', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  // Two blank pages: the first stays empty, the second gets a text pushed up past the top edge (Shift+Up is 5 mm).
  await page.getByRole('button', { name: 'Add page' }).click()
  await page.getByRole('button', { name: 'Add page' }).click()
  await page.getByRole('button', { name: 'Add text' }).click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  await expect(inspector.getByRole('textbox', { name: 'Text', exact: true })).toHaveValue('Dear diary…')
  for (let i = 0; i < 25; i++) await page.keyboard.press('Shift+ArrowUp')

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const check = page.getByRole('region', { name: 'Check before printing' })
  await expect(check).toBeVisible()
  await expect(check.getByTestId('print-check-status')).toHaveText(/^\d+ things? to look at$/, { timeout: 20_000 })
  const rows = check.getByTestId('print-issue')
  await expect(rows.filter({ hasText: 'This page is empty' }).first()).toBeVisible()
  const edge = rows.filter({ hasText: '“Dear diary…” runs into the edge and may be trimmed' })
  await expect(edge).toHaveCount(1)
  await expect(edge).toContainText('Fix before printing')

  await edge.getByRole('button', { name: 'Show me' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(inspector.getByRole('textbox', { name: 'Text', exact: true })).toHaveValue('Dear diary…')
  await expect(page.getByTestId('spread').locator('[data-testid="el"][data-type="text"][data-selected]')).toHaveCount(1)

  // Export is never held up by the check.
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  await download
  expect(errors).toEqual([])
})
