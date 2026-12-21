import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('Book language rewrites the day headings, and Undo brings English back', async ({ page }) => {
  test.setTimeout(120_000)
  // Read-only <input webkitdirectory> path: Playwright cannot drive the native directory picker.
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  // Go to the spread with the first day heading.
  const spread = page.getByTestId('spread')
  const english = spread.getByText(/^Day 1\b/)
  for (let i = 0; i < 20 && !(await english.count()); i++) await page.getByRole('button', { name: 'Next spread' }).click()
  await expect(english.first()).toBeVisible()

  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Book style' })
  await panel.getByRole('combobox', { name: 'Book language' }).selectOption({ label: 'हिन्दी (Hindi)' })
  // A fresh build is marked, so no rebuild note.
  await expect(panel.getByText(/Pages built before this version/)).toHaveCount(0)
  await expect(spread.getByText(/^दिन 1\b/).first()).toBeVisible()
  await expect(english).toHaveCount(0)
  await panel.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(english.first()).toBeVisible()
  await expect(spread.getByText(/^दिन 1\b/)).toHaveCount(0)
  expect(errors).toEqual([])
})
