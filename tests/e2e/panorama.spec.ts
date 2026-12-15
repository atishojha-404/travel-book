import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('Across both pages makes one photo over the spread, and it stays together when a page is added earlier', async ({ page }) => {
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

  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  const across = inspector.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Across both pages' })
  const spread = page.getByTestId('spread')
  const next = page.getByRole('button', { name: 'Next spread' })
  const prev = page.getByRole('button', { name: 'Previous spread' })

  // Find a one-photo content page on the left of a spread, then add a blank page after the previous spread: the blank
  // lands on the left and the photo page moves to the right, facing it.
  const edge = inspector.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Edge to edge' })
  let found = false
  for (let i = 0; i < 12 && !found; i++) {
    const first = spread.locator('[data-testid="page"]').first()
    if ((await first.and(page.locator('[data-kind="content"]')).count()) > 0) {
      await first.click({ position: { x: 4, y: 4 } })
      found = (await edge.count()) > 0
    }
    if (!found && (await next.isEnabled())) await next.click()
  }
  expect(found).toBe(true)
  await prev.click()
  await page.getByRole('button', { name: 'Add page' }).click()
  await spread.locator('[data-testid="page"]').last().click({ position: { x: 4, y: 4 } })
  await expect(across).toBeVisible()
  await across.click()

  const halves = spread.locator('[data-testid="el"][data-type="photo"]')
  await expect(halves).toHaveCount(2)
  await expect(spread.getByTestId('fold-line')).toHaveCount(1)
  await halves.first().click({ position: { x: 30, y: 30 } })
  await expect(halves.first()).toHaveAttribute('data-selected', /.*/)
  await expect(halves.first().locator('[data-handle]')).toHaveCount(0)
  await expect(inspector.getByRole('button', { name: 'Back to one page' })).toBeVisible()

  // Add a page earlier in the book: go back to the first spread, click a content page, Add page.
  while (await prev.isEnabled()) await prev.click()
  const early = spread.locator('[data-testid="page"][data-kind="content"]').first()
  if (await early.count()) {
    await early.click({ position: { x: 4, y: 4 } })
    await page.getByRole('button', { name: 'Add page' }).click()
  }

  // The panorama's spread still has both halves and its fold line.
  let ok = false
  while (await prev.isEnabled()) await prev.click()
  for (let i = 0; i < 20 && !ok; i++) {
    if (await spread.getByTestId('fold-line').count()) {
      await expect(spread.locator('[data-testid="el"][data-type="photo"]')).toHaveCount(2)
      ok = true
    } else if (await next.isEnabled()) await next.click()
    else break
  }
  expect(ok).toBe(true)
  expect(errors).toEqual([])
})
