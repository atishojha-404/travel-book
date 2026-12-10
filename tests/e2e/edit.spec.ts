import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const SHOT = fileURLToPath(new URL('../../.local/task-7-editor-spread.png', import.meta.url))
const COVER_SHOT = fileURLToPath(new URL('../../.local/task-7-editor-cover.png', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('build a book, edit a caption and add a sticker; autosave restores them after a reload', async ({ page }) => {
  // Read-only <input webkitdirectory> path: Playwright cannot drive the native directory picker.
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')

  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await expect(page.getByTestId('pick-screen')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled() // auto-picked
  await page.getByRole('button', { name: 'Build book' }).click()

  // First spread: page 1 alone on the right.
  const editor = page.getByTestId('editor')
  await expect(editor).toBeVisible()
  const pages = page.getByTestId('spread').getByTestId('page')
  await expect(pages).toHaveCount(1)
  await expect(pages.first()).toHaveAttribute('data-index', '0')
  await expect(pages.first()).toHaveAttribute('data-side', 'right')
  await expect(pages.first()).toHaveAttribute('data-kind', 'cover')

  // The cover's hero polaroid renders its thumbnail.
  const hero = pages.first().locator('[data-testid="el"][data-type="photo"]')
  await expect(hero.getByTestId('photo-img')).toBeVisible()

  // Change its caption through the inspector.
  await hero.click()
  const caption = page.getByRole('textbox', { name: 'Caption' })
  await caption.fill('Base camp at last')
  await caption.press('Enter')
  await expect(hero.getByTestId('caption')).toHaveText('Base camp at last')

  // Add the mountain sticker to the page.
  // The cover already carries one mountain sticker (the draft's cover stickers); this adds a second.
  const mountains = pages.first().locator('img[data-sticker-id="tw:1f3d4"]')
  await expect(mountains).toHaveCount(1)
  await page.getByRole('button', { name: 'Snow-capped mountain' }).click()
  await expect(mountains).toHaveCount(2)

  // Bundled fonts load from public/fonts.
  expect(await page.evaluate(() => Promise.all(["20px 'Caveat'", "20px 'Special Elite'", "20px 'Kalam'", "bold 20px 'Kalam'"]
    .map(async (f) => (await document.fonts.load(f)).map((x) => x.status)))))
    .toEqual([['loaded'], ['loaded'], ['loaded'], ['loaded']])

  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 5_000 })

  await page.screenshot({ path: COVER_SHOT })

  // Screenshot of a content spread for the report (git-ignored .local/).
  await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('button', { name: 'Next spread' }).click()
  await expect(pages).toHaveCount(2)
  await expect(pages.nth(1).locator('[data-testid="photo-img"]').first()).toBeVisible()
  await page.screenshot({ path: SHOT })

  // Reload: reopening the same folder offers the autosaved book; continuing lands in the editor.
  await page.reload()
  await openTrip(page)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(editor).toBeVisible({ timeout: 20_000 })
  await expect(pages.first()).toHaveAttribute('data-index', '0')
  await expect(pages.first().locator('[data-testid="el"][data-type="photo"]').getByTestId('caption')).toHaveText('Base camp at last')
  await expect(pages.first().locator('img[data-sticker-id="tw:1f3d4"]')).toHaveCount(2)
  expect(errors).toEqual([])
})
