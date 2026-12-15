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

  // Find a one-photo content page on the left of a spread (spread 2 or later, so a spread of content can come before it)
  // and clear the photos off the page facing it: then "Across both pages" is offered on the left page.
  const edge = inspector.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Edge to edge' })
  const pages = spread.locator('[data-testid="page"]')
  const photosOn = (p: ReturnType<typeof pages.nth>) => p.locator('[data-testid="el"][data-type="photo"]')
  let found = false
  for (let i = 0; i < 14 && !found; i++) {
    if (i >= 2 && (await pages.count()) === 2 && (await pages.first().and(page.locator('[data-kind="content"]')).count()) > 0
      && (await pages.last().and(page.locator('[data-kind="content"]')).count()) > 0) {
      await pages.first().click({ position: { x: 4, y: 4 } })
      found = (await edge.count()) > 0
    }
    if (!found) {
      expect(await next.isEnabled()).toBe(true) // ran out of spreads without a candidate
      await next.click()
    }
  }
  expect(found).toBe(true)
  const right = pages.last()
  for (let n = 0; n < 12 && (await photosOn(right).count()) > 0; n++) {
    await photosOn(right).first().dispatchEvent('pointerdown', { button: 0, pointerId: 1 })
    await page.keyboard.press('Delete')
  }
  await expect(photosOn(right)).toHaveCount(0)
  await pages.first().click({ position: { x: 4, y: 4 } })
  await expect(across).toBeVisible()
  const indexBefore = Number(await pages.first().getAttribute('data-index'))
  await across.click()

  const halves = spread.locator('[data-testid="el"][data-type="photo"]')
  await expect(halves).toHaveCount(2)
  await expect(spread.getByTestId('fold-line')).toHaveCount(1)
  await halves.first().click({ position: { x: 30, y: 30 } })
  await expect(halves.first()).toHaveAttribute('data-selected', /.*/)
  await expect(halves.first().locator('[data-handle]')).toHaveCount(0)
  await expect(halves.first().getByTestId('half-ring')).toBeVisible()
  await expect(inspector.getByRole('button', { name: 'Back to one page' })).toBeVisible()

  // Add a page before the panorama: go to spread 1 (the crew and dedication pages, before any content) and Add page.
  while (await prev.isEnabled()) await prev.click()
  await next.click()
  await expect(spread).toHaveAttribute('data-spread', '1')
  await page.getByRole('button', { name: 'Add page' }).click()

  // Find the panorama's spread again: both halves still there, on a left page that moved by two (one page added, one blank to keep the sides).
  while (await prev.isEnabled()) await prev.click()
  let indexAfter = -1
  for (let i = 0; i < 20 && indexAfter < 0; i++) {
    if (await spread.getByTestId('fold-line').count()) indexAfter = Number(await pages.first().getAttribute('data-index'))
    else if (await next.isEnabled()) await next.click()
    else break
  }
  expect(indexAfter).toBe(indexBefore + 2)
  await expect(spread.locator('[data-testid="el"][data-type="photo"]')).toHaveCount(2)
  expect(errors).toEqual([])
})
