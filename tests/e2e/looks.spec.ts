import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url))

async function chooseFolder(page: Page, button: string, dir: string) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button }).click()
  await (await chooser).setFiles(fixture(dir))
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
}

test('a look carries to the next trip', async ({ page }) => {
  test.setTimeout(120_000)
  // Read-only <input webkitdirectory> path: Playwright cannot drive the native directory picker.
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')

  // Trip A: build, then Scrapbook with a cloth cover, saved as a look.
  await chooseFolder(page, 'Open trip folder', 'trip')
  // Nothing saved yet: only another book's file is offered.
  await expect(page.getByRole('button', { name: 'Use the look of another book…' })).toBeVisible()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Book style' })
  await panel.getByRole('button', { name: /Scrapbook/ }).click()
  await panel.getByRole('region', { name: 'Front cover' }).getByRole('radiogroup', { name: 'Design' }).getByRole('radio', { name: 'Cloth' }).click()
  await panel.getByRole('button', { name: 'Save this look' }).click()
  await panel.getByRole('textbox', { name: 'Name of the look' }).fill('Mountain scrapbook')
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(panel.getByText('Saved "Mountain scrapbook".')).toBeVisible()
  await panel.getByRole('button', { name: 'Done' }).click()

  // Trip B: start from the look on the Pick screen, then build.
  await chooseFolder(page, 'Change folder', 'trip-gps')
  const look = page.getByRole('combobox', { name: 'Start from a look:' })
  await expect(look).toHaveValue(/.+/)
  await expect(look.locator('option').first()).toHaveText('Mountain scrapbook')
  await page.getByRole('button', { name: 'Use it' }).click()
  await expect(page.getByText('Using "Mountain scrapbook".')).toBeVisible()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  await expect(panel.getByRole('button', { name: /Scrapbook/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByRole('region', { name: 'Front cover' }).getByRole('radiogroup', { name: 'Design' }).getByRole('radio', { name: 'Cloth' })).toBeChecked()

  // The saved-look menu at the bottom of the panel opens fully in view, and Escape closes only the menu.
  await panel.getByRole('button', { name: 'Use a saved look' }).click()
  await expect(panel.getByRole('menuitem', { name: "From another book's file…" })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(panel.getByRole('menu')).toHaveCount(0)
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  expect(errors).toEqual([])
})
