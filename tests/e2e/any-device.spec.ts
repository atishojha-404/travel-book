// The app on phones, tablets and laptops: how each screen fits, and a whole book made at every size.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { cpSync } from 'node:fs'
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

/** Nothing reaches past the window's sides. */
const fits = async (page: Page, what: string) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), what).toBeLessThanOrEqual(0)

test('the header is one row on phones and tablets, whatever the folder is called', async ({ browser }, info) => {
  const trip = info.outputPath('A very long name for the folder of a trip to the mountains 2024')
  cpSync(TRIP, trip, { recursive: true })
  await Promise.all(([[320, 640], PHONE, PHONE_SIDEWAYS, [700, 900], TABLET, TABLET_SIDEWAYS] as Dim[]).map(async (dim) => {
    const page = await openAt(browser, dim, trip)
    const box = (await page.getByRole('banner').boundingBox())!
    expect(box.height, dims(dim)).toBeLessThanOrEqual(56)
    await fits(page, dims(dim))
    const right = await page.getByRole('button', { name: 'More options' }).evaluate((b) => b.getBoundingClientRect().right)
    expect(right, dims(dim)).toBeLessThanOrEqual(dim[0])
    await page.getByRole('button', { name: 'More options' }).click()
    await fits(page, `${dims(dim)} with the menu open`)
    await expect(page.getByRole('menuitem', { name: 'Change folder' })).toBeInViewport({ ratio: 1 })
    await page.context().close()
  }))
})

async function build(page: Page) {
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Close this message' }).click() // the reminder to keep a copy
  await expect(page.getByTestId('backup-line')).toHaveCount(0)
}
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Editor' })
const drawer = (page: Page) => page.locator('.tb-drawer')
const boxOf = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!

test('the book is the biggest thing on the Edit screen', async ({ browser }) => {
  await Promise.all(([[PHONE, 'width', 340], [PHONE_SIDEWAYS, 'height', 280], [TABLET, 'width', 740], [TABLET_SIDEWAYS, 'width', 1000]] as const).map(async ([dim, side, least]) => {
    const page = await openAt(browser, dim)
    await build(page)
    await page.getByRole('button', { name: /^Next (page|spread)$/ }).click()
    await expect.poll(async () => (await boxOf(page, 'spread'))[side], { message: dims(dim) }).toBeGreaterThanOrEqual(least)
    const spread = await boxOf(page, 'spread')
    expect(spread.x, dims(dim)).toBeGreaterThanOrEqual(0)
    expect(spread.x + spread.width, dims(dim)).toBeLessThanOrEqual(dim[0])
    await fits(page, dims(dim))
    await page.context().close()
  }))
})

test('no drawer makes a 320 px screen scroll sideways, whatever the page size', async ({ browser }) => {
  await Promise.all(['8 in square', '12 in square', 'A4 landscape'].map(async (size) => {
    const page = await openAt(browser, [320, 640])
    await page.getByLabel('Page size').selectOption({ label: size })
    await build(page)
    await page.getByRole('button', { name: 'Next page' }).click()
    const spread = await boxOf(page, 'spread')
    expect(spread.x + spread.width, size).toBeLessThanOrEqual(320)
    for (const name of ['Add', 'Stickers', 'Page', 'More']) {
      await bar(page).getByRole('button', { name, exact: true }).click()
      await fits(page, `${size}, ${name}`)
      expect(await drawer(page).locator('.tb-drawer__body').evaluate((e) => e.scrollWidth - e.clientWidth), `${size}, ${name}`).toBeLessThanOrEqual(0)
    }
    await page.context().close()
  }))
})
