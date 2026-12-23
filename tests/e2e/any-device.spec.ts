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

const selected = (page: Page) => page.getByRole('toolbar', { name: 'Selected' })
/** Whether the selected element is inside the part of the stage that is seen, by its middle. */
const inStage = (page: Page) => page.evaluate(() => {
  const s = document.querySelector('.tb-editor__stage')!.getBoundingClientRect(), e = document.querySelector('[data-testid=el][data-selected]')!.getBoundingClientRect()
  const x = e.x + e.width / 2, y = e.y + e.height / 2
  return x > s.left && x < s.right && y > s.top && y < s.bottom
})
/** A day's page with photos on it, and one of them selected. */
async function selectPhoto(page: Page, which: 'first' | 'last' = 'first') {
  const photo = page.getByTestId('spread').locator('[data-testid=el][data-type=photo]')
  for (let i = 0; i < 3 || (await photo.count()) === 0; i++) await page.getByRole('button', { name: /^Next (page|spread)$/ }).click()
  await photo[which]().click()
  await expect(selected(page)).toBeVisible()
}

for (const dim of [PHONE, PHONE_SIDEWAYS]) {
  test(`a photo is changed from the bar at ${dims(dim)}, in view all the while`, async ({ browser }) => {
    const page = await openAt(browser, dim)
    await build(page)
    await selectPhoto(page, 'last')
    const press = (name: string) => selected(page).getByRole('button', { name, exact: true }).click()
    await press('Look')
    await expect.poll(() => inStage(page)).toBe(true)
    await drawer(page).getByRole('radio', { name: 'Sepia' }).click()
    await press('Caption')
    await expect(drawer(page).getByRole('textbox', { name: 'Caption' })).toBeFocused()
    await page.keyboard.press('Control+a')
    await page.keyboard.type('Up we go')
    await expect(page.locator('[data-selected]').getByTestId('caption')).toHaveText('Up we go')
    await expect.poll(() => inStage(page)).toBe(true)
    await press('Crop')
    await expect(drawer(page).getByTestId('crop-frame')).toBeInViewport({ ratio: 0.9 })
    await press('Replace')
    await page.getByRole('dialog', { name: 'Choose a photo' }).getByRole('button').nth(1).click()
    await fits(page, dims(dim))
    const n = await page.getByTestId('spread').getByTestId('el').count()
    await press('Delete')
    await expect(page.getByTestId('spread').getByTestId('el')).toHaveCount(n - 1)
    await expect(bar(page)).toBeVisible()
    await page.context().close()
  })
}

test('turning the phone keeps the page, the selection and the drawer', async ({ browser }) => {
  const page = await openAt(browser, PHONE)
  await build(page)
  await selectPhoto(page)
  const id = await page.locator('[data-selected]').getAttribute('data-id')
  await selected(page).getByRole('button', { name: 'Caption' }).click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Half')
  for (const [width, height] of [PHONE_SIDEWAYS, PHONE]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('[data-selected]')).toHaveAttribute('data-id', id!)
    await expect(drawer(page).getByRole('textbox', { name: 'Caption' })).toHaveValue('Half')
    await expect.poll(() => inStage(page)).toBe(true)
  }
  await page.context().close()
})

test('every drawer stays open on a tablet, either way up', async ({ browser }) => {
  await Promise.all([TABLET, TABLET_SIDEWAYS].map(async (dim) => {
    const page = await openAt(browser, dim)
    await build(page)
    const stays = async (name: string) => {
      await page.getByRole('toolbar').getByRole('button', { name, exact: true }).click()
      await page.waitForTimeout(400) // the slide, and any change of the window it brings
      await expect(drawer(page), `${dims(dim)}, ${name}`).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-size', 'medium')
    }
    for (const name of ['Add', 'Stickers', 'Page', 'More']) await stays(name)
    await selectPhoto(page)
    for (const name of ['Caption', 'Look', 'Crop']) await stays(name)
    await page.context().close()
  }))
})
