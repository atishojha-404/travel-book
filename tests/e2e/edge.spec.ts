import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('Edge to edge runs a photo past the page, clipped at the trim, with handles and no edge warning', async ({ page }) => {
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

  // A content page that offers Edge to edge (one photo): click its paper, then the layout.
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  const layouts = inspector.getByRole('group', { name: 'Layout' })
  const edgeButton = layouts.getByRole('button', { name: 'Edge to edge' })
  const next = page.getByRole('button', { name: 'Next spread' })
  let target = null
  for (let i = 0; i < 12 && !target; i++) {
    const pages = page.getByTestId('spread').locator('[data-testid="page"][data-kind="content"]')
    for (let j = 0; j < (await pages.count()) && !target; j++) {
      await pages.nth(j).click({ position: { x: 4, y: 4 } })
      if (await edgeButton.count()) target = pages.nth(j)
    }
    if (!target) await next.click()
  }
  expect(target).not.toBeNull()
  await edgeButton.click()

  const photo = target!.locator('[data-testid="el"][data-type="photo"]').first()
  const pageBox = (await target!.boundingBox())!
  await expect.poll(async () => (await photo.boundingBox())!.width).toBeGreaterThan(pageBox.width)
  const pb = (await photo.boundingBox())!
  expect(pb.x).toBeLessThan(pageBox.x)
  expect(pb.x + pb.width).toBeGreaterThan(pageBox.x + pageBox.width)
  expect(pb.y + pb.height).toBeGreaterThan(pageBox.y + pageBox.height)

  // The drawing is cut off at the trim; the element's own box and handles are not.
  await expect(photo.locator('[data-testid="el-clip"]')).toHaveCSS('clip-path', /polygon/)
  await photo.click()
  await expect(photo).toHaveAttribute('data-selected', /.*/)
  for (const h of ['nw', 'ne', 'sw', 'se', 'rotate']) await expect(photo.locator(`[data-handle="${h}"]`)).toBeVisible()

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const check = page.getByRole('region', { name: 'Check before printing' })
  await expect(check.getByTestId('print-check-status')).toHaveText(/^(\d+ things? to look at|All clear.*)$/, { timeout: 20_000 })
  await expect(check.getByTestId('print-issue').filter({ hasText: 'runs into the edge' })).toHaveCount(0)
  expect(errors).toEqual([])
})
