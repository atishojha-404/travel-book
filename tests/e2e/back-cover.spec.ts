import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('the back cover is filled and prints', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
    ;(window as { __tbTrace?: unknown[] }).__tbTrace = []
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  const next = page.getByRole('button', { name: 'Next spread' })
  while (await next.isEnabled()) await next.click()
  const spread = page.getByTestId('spread')
  await expect(spread.getByText('Until the next trip')).toBeVisible()
  await expect(spread.getByText("Every page is a day we don't want to forget.")).toBeVisible()

  // A part goes with its tick box, comes back with it, and the page behind the panel shows both.
  await spread.locator('[data-kind="back"]').click({ position: { x: 4, y: 4 } })
  await page.getByRole('button', { name: 'Open Book style' }).click()
  const back = page.getByRole('dialog', { name: 'Book style' }).getByRole('region', { name: 'Back cover' })
  await back.getByRole('checkbox', { name: 'Until the next trip' }).uncheck()
  await expect(spread.getByText('Until the next trip')).toHaveCount(0)
  await back.getByRole('checkbox', { name: 'Until the next trip' }).check()
  await expect(spread.getByText('Until the next trip')).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  await download
  type Ev = { page: number; type: string; text?: string }
  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: Ev[] }).__tbTrace)
  const last = Math.max(...trace.map((e) => e.page))
  const onLast = trace.filter((e) => e.page === last)
  expect(onLast).toContainEqual(expect.objectContaining({ type: 'text', text: 'Until the next trip' }))
  expect(onLast.some((e) => e.type === 'doodle')).toBe(true)
  expect(errors).toEqual([])
})
