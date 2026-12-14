import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))
const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url))

async function openAndBuild(page: Page, dir: string) {
  await page.addInitScript(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
    ;(window as { __tbTrace?: unknown[] }).__tbTrace = []
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(fixture(dir))
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
}

test('a route map from photo GPS prints', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openAndBuild(page, 'trip-gps')

  await page.getByRole('button', { name: 'Special page' }).click()
  const item = page.getByRole('menuitem', { name: 'Route map' })
  await expect(item).not.toHaveAttribute('aria-disabled', 'true')
  await expect(item).toContainText("Drawn from your photos' locations — to leave a day out, delete its line, dot, number and any pin on it")
  await item.click()
  const spread = page.getByTestId('spread')
  await expect(spread.getByText('Our route')).toBeVisible()
  await expect(spread.getByText(/^About /)).toBeVisible()

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  await (await download).saveAs(LOCAL + 'e2e-route-map.pdf')
  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: { type: string; id?: string }[] }).__tbTrace)
  expect(trace.filter((e) => e.type === 'doodle').length).toBeGreaterThanOrEqual(2)
  expect(trace.filter((e) => e.type === 'sticker' && e.id === 'tw:1f4cd').length).toBeGreaterThanOrEqual(1)
  expect(trace.filter((e) => e.type === 'sticker' && e.id === 'tw:1f3c1').length).toBeGreaterThanOrEqual(1)
  expect(errors).toEqual([])
})

test('a trip without GPS cannot make a route map', async ({ page }) => {
  await openAndBuild(page, 'trip')
  await page.getByRole('button', { name: 'Special page' }).click()
  const item = page.getByRole('menuitem', { name: 'Route map' })
  await expect(item).toHaveAttribute('aria-disabled', 'true')
  await expect(item).toContainText('Not enough photo locations')
})
