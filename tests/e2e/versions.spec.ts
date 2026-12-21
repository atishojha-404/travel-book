import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

/** Waits until the debounced autosave of the latest edit has landed in IndexedDB. */
const autosaved = (page: Page) => expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })

test('a rebuild keeps the book before it as a version; Versions restores it, and Undo goes back to the rebuilt book', async ({ page }) => {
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
  // The first autosave keeps the built book as the first automatic version; the edit below comes after it, so the
  // book kept before the rebuild differs from it (an identical one would not be kept twice).
  await autosaved(page)

  // An edit on the pages, which a rebuild lays out again without it.
  const hero = () => page.getByTestId('spread').getByTestId('page').first().locator('[data-testid="el"][data-type="photo"]')
  await hero().click()
  const caption = page.getByRole('textbox', { name: 'Caption' })
  await caption.fill('Before')
  await caption.press('Enter')
  await expect(hero().getByTestId('caption')).toHaveText('Before')
  await autosaved(page)

  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Rebuild layout' }).click()
  await page.getByRole('button', { name: 'Replace my layout' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(hero().getByTestId('caption')).not.toHaveText('Before')

  await page.getByRole('button', { name: 'Versions' }).click()
  const dialog = page.getByRole('dialog', { name: 'Earlier versions' })
  const row = dialog.getByTestId('version-row').filter({ hasText: 'Before rebuilding the layout' })
  await expect(row).toHaveCount(1)
  await row.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Your current book is kept as a version first.')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(hero().getByTestId('caption')).toHaveText('Before')
  await expect(page.getByTestId('relink-summary')).toHaveCount(0)

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(hero().getByTestId('caption')).not.toHaveText('Before')

  // The book from before the restore was kept too.
  await page.getByRole('button', { name: 'Versions' }).click()
  await expect(dialog.getByTestId('version-row').filter({ hasText: 'Before restoring a version' })).toHaveCount(1)
  expect(errors).toEqual([])
})
