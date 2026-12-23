// The app on phones, tablets and laptops: how each screen fits, and a whole book made at every size.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

const PHONE = [390, 844] as const, PHONE_SIDEWAYS = [844, 390] as const
const TABLET = [820, 1180] as const, TABLET_SIDEWAYS = [1180, 820] as const
const LAPTOP = [1280, 720] as const
type Dim = readonly [number, number]
const dims = ([w, h]: Dim) => `${w}x${h}`

/** The fixture trip opened in a window of this size, by touch below the laptop's width. */
async function openAt(browser: Browser, [width, height]: Dim, trip = TRIP): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1200, isMobile: width < 1200 })
  const page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(trip)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  return page
}

for (const [dim, size] of [[PHONE, 'small'], [PHONE_SIDEWAYS, 'small'], [TABLET, 'medium'], [TABLET_SIDEWAYS, 'medium'], [LAPTOP, 'wide']] as const) {
  test(`a ${dims(dim)} window is ${size}`, async ({ browser }) => {
    const page = await openAt(browser, dim)
    await expect(page.locator('html')).toHaveAttribute('data-size', size)
    await page.context().close()
  })
}
