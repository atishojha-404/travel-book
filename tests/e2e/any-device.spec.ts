// The app on phones, tablets and laptops: how each screen fits, and a whole book made at every size.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { cpSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'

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
    await page.getByText('Book settings').click()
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

/** To a step, by its menu on phones and its button elsewhere: by the window's size, as the page may not have followed it yet. */
async function goTo(page: Page, step: 'Pick' | 'Crew' | 'Edit' | 'Export') {
  const { width, height } = page.viewportSize()!
  if (width < 700 || height < 500) { await page.getByRole('button', { name: /^Step: / }).click(); await page.getByRole('menuitem', { name: step }).click() }
  else await page.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name: step }).click()
}
/** No box that scrolls on this screen scrolls sideways. */
const nothingSticksOut = async (page: Page, what: string) => {
  await fits(page, what)
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('.tb-pick, .tb-crew, .tb-crew__main, .tb-crew__previews, .tb-export, [role=dialog]'))
    .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className} ${e.scrollWidth} > ${e.clientWidth}`)), what).toEqual([])
}
const SMALLEST = [320, 640] as const

test('Pick, Crew and Export fit the width on every size', async ({ browser }) => {
  test.setTimeout(90_000)
  await Promise.all([SMALLEST, PHONE, PHONE_SIDEWAYS, TABLET].map(async (dim) => {
    const page = await openAt(browser, dim), at = dims(dim), small = dim !== TABLET
    if (dim === PHONE) await expect(page.getByRole('button', { name: 'Build book' })).toBeInViewport({ ratio: 1 })
    await nothingSticksOut(page, `Pick ${at}`)
    if (small) await page.getByText('Book settings').click()
    await page.getByLabel('Page size').selectOption({ label: 'A4 landscape' })
    await goTo(page, 'Crew')
    await page.getByRole('textbox', { name: 'New person name' }).fill('Asha')
    await page.getByRole('button', { name: 'Add person' }).click()
    await page.getByLabel('Dedication note').fill('For the long way up, and the longer way down.')
    await nothingSticksOut(page, `Crew ${at}`)
    for (const id of ['crew-preview', 'dedication-preview']) {
      await page.getByTestId(id).scrollIntoViewIfNeeded()
      const b = await boxOf(page, id)
      expect(b.x, `${id} ${at}`).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width, `${id} ${at}`).toBeLessThanOrEqual(dim[0])
      expect(b.width, `${id} ${at}`).toBeGreaterThan(Math.min(dim[0] * 0.35, 280))
    }
    await goTo(page, 'Pick')
    await build(page)
    await goTo(page, 'Export')
    await page.getByRole('radio', { name: 'Separate cover for a print shop' }).check()
    await expect(page.getByTestId('print-issue').first()).toBeVisible()
    await nothingSticksOut(page, `Export ${at}`)
    await page.context().close()
  }))
})

test('dialogs fill a phone, with the way out in view', async ({ browser }) => {
  test.setTimeout(90_000)
  await Promise.all([SMALLEST, PHONE_SIDEWAYS].map(async (dim) => {
    const page = await openAt(browser, dim), at = dims(dim)
    await build(page)
    const check = async (name: string | RegExp, out: string) => {
      const dialog = page.getByRole('dialog', { name })
      const b = (await dialog.boundingBox())!
      expect([b.x, b.y, b.width, b.height], `${name} ${at}`).toEqual([0, 0, dim[0], dim[1]])
      await expect(dialog.getByRole('button', { name: out, exact: true }), `${name} ${at}`).toBeInViewport({ ratio: 1 })
      await nothingSticksOut(page, `${name} ${at}`)
      await dialog.getByRole('button', { name: out, exact: true }).click()
      await expect(dialog).toHaveCount(0)
    }
    const add = async (what: string) => { await bar(page).getByRole('button', { name: 'Add' }).click(); await drawer(page).getByRole('button', { name: what, exact: true }).click() }
    await add('Photo'); await check('Choose a photo', 'Cancel')
    await add('QR code'); await check('Add QR code', 'Cancel')
    await bar(page).getByRole('button', { name: 'Book style' }).click(); await check('Book style', 'Done')
    for (const [item, name] of [['Versions', 'Earlier versions'], ['Credits & licences', 'Credits & licences']]) {
      await page.getByRole('button', { name: 'More options' }).click()
      await page.getByRole('menuitem', { name: item }).click()
      await check(name, 'Close')
    }
    for (let i = 0; i < (dim === SMALLEST ? 3 : 2); i++) await page.getByRole('button', { name: /^Next (page|spread)$/ }).click() // to a day
    await add('More prompts…'); await check('More prompts', 'Cancel')
    await goTo(page, 'Crew')
    await page.getByRole('textbox', { name: 'New person name' }).fill('Asha')
    await page.getByRole('button', { name: 'Add person' }).click()
    await page.getByRole('button', { name: 'Choose face' }).click()
    await page.getByRole('button', { name: 'IMG_0001.JPG' }).click()
    await check('Choose a face', 'Cancel')
    await page.context().close()
  }))
})

async function exportPdf(page: Page): Promise<Buffer> {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('trip.pdf')
  return readFileSync(await file.path())
}

for (const dim of [PHONE, PHONE_SIDEWAYS, TABLET, TABLET_SIDEWAYS]) {
  test(`a whole book at ${dims(dim)}, from the photos to the PDF`, async ({ browser }) => {
    test.setTimeout(90_000)
    const page = await openAt(browser, dim)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const next = () => page.getByRole('button', { name: /^Next (page|spread)$/ }).tap()
    const open = (name: string) => bar(page).getByRole('button', { name, exact: true }).tap()
    const pages = async () => Number(await page.getByTestId('editor').getAttribute('data-pages'))

    await goTo(page, 'Crew')
    await page.getByRole('textbox', { name: 'New person name' }).fill('Asha')
    await page.getByRole('button', { name: 'Add person' }).tap()
    await page.getByLabel('Dedication note').fill('For the long way up')
    await goTo(page, 'Pick')
    await build(page)

    const spread = page.getByTestId('spread'), photos = spread.locator('[data-testid=el][data-type=photo]')
    for (let i = 0; i < 2 || (await photos.count()) === 0; i++) await next()
    await open('Add')
    await drawer(page).getByRole('button', { name: 'Text', exact: true }).tap()
    await selected(page).getByRole('button', { name: 'Edit text' }).tap()
    await drawer(page).getByRole('textbox', { name: 'Text' }).fill('Tea at every stop')
    await expect(spread).toContainText('Tea at every stop')
    await selected(page).getByRole('button', { name: 'Done' }).tap()
    await open('Stickers')
    const stickers = await spread.locator('[data-type=sticker]').count()
    await drawer(page).getByRole('button', { name: 'Snow-capped mountain' }).tap()
    await expect(spread.locator('[data-type=sticker]')).toHaveCount(stickers + 1)
    await selected(page).getByRole('button', { name: 'Done' }).tap()
    await open('Page')
    await drawer(page).getByRole('radio', { name: 'Grid' }).tap()
    await expect(drawer(page).getByRole('radio', { name: 'Grid' })).toBeChecked()
    await drawer(page).getByRole('button', { name: /^Delete page/ }).tap()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete page' }).tap()
    await page.getByRole('button', { name: 'Undo' }).tap()

    // The words are in the book again after the undo, on their page.
    if (!(await spread.textContent())!.includes('Tea at every stop')) await page.getByRole('button', { name: /^Previous (page|spread)$/ }).tap()
    await expect(spread).toContainText('Tea at every stop')
    const n = await pages()
    await goTo(page, 'Export')
    await page.getByRole('radio', { name: /^Screen/ }).check()
    await page.getByRole('checkbox', { name: /One copy per crew member/ }).uncheck()
    const pdf = await PDFDocument.load(await exportPdf(page))
    expect(pdf.getPageCount()).toBe(n)
    expect(errors).toEqual([])
    await page.context().close()
  })
}

test('the size of the screen changes nothing in the PDF', async ({ browser }) => {
  test.setTimeout(90_000)
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00')) // a PDF says when it was made
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  await build(page)
  await goTo(page, 'Export')
  await page.getByRole('radio', { name: /^Screen/ }).check()
  const wide = await exportPdf(page)
  expect((await exportPdf(page)).equals(wide)).toBe(true) // it can be told

  await page.setViewportSize({ width: PHONE[0], height: PHONE[1] })
  await goTo(page, 'Edit')
  await page.getByRole('button', { name: 'Next page' }).click()
  await bar(page).getByRole('button', { name: 'More' }).click()
  await drawer(page).getByRole('checkbox', { name: 'Both pages' }).check()
  await goTo(page, 'Export')
  expect((await exportPdf(page)).equals(wide)).toBe(true)
  await page.context().close()
})

test('by keyboard on a phone: every button has a name and shows its focus, and drawers give it back', async ({ browser }) => {
  const page = await openAt(browser, PHONE)
  await build(page)
  await page.getByRole('button', { name: /^Step: / }).focus()
  const seen: string[] = []
  for (let i = 0; i < 30 && !seen.includes('More'); i++) {
    await page.keyboard.press('Tab')
    seen.push(await page.evaluate(() => {
      const e = document.activeElement as HTMLElement, cs = getComputedStyle(e)
      const name = e.getAttribute('aria-label') ?? e.textContent!.trim()
      const shown = cs.outlineStyle !== 'none' || cs.boxShadow !== 'none'
      return e.matches('button') && !(name && shown) ? `NOT SHOWN OR NAMED: ${e.outerHTML.slice(0, 120)}` : name
    }))
  }
  expect(seen.filter((n) => n.startsWith('NOT'))).toEqual([])
  for (const n of ['Save', 'More options', 'Next page', 'Add', 'Stickers', 'Page', 'Book style', 'More']) expect(seen).toContain(n)
  for (const n of ['Add', 'Stickers', 'Page', 'More']) {
    const button = bar(page).getByRole('button', { name: n, exact: true })
    await button.focus()
    await page.keyboard.press('Enter')
    await expect(drawer(page).getByRole('heading', { level: 2 })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(drawer(page)).toHaveCount(0)
    await expect(button).toBeFocused()
  }
  await page.context().close()
})

for (const dim of [[667, 375], PHONE_SIDEWAYS, [932, 430], PHONE, SMALLEST] as Dim[]) {
  test(`drawing at ${dims(dim)}: there is a page to draw on, and Done is in reach`, async ({ browser }) => {
    const page = await openAt(browser, dim)
    await build(page)
    const drawings = page.locator('[data-testid=el][data-type=doodle]')
    await bar(page).getByRole('button', { name: 'Add' }).click()
    await drawer(page).getByRole('button', { name: 'Draw' }).click()
    const done = page.getByRole('toolbar', { name: 'Drawing' }).getByRole('button', { name: 'Done' })
    await expect(done).toBeInViewport({ ratio: 1 })
    await fits(page, dims(dim))
    expect(await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)).toBeLessThanOrEqual(0)
    await expect.poll(async () => (await boxOf(page, 'page')).height, { message: 'the page' }).toBeGreaterThan(Math.min(dim[0], dim[1]) * 0.6)
    const b = await boxOf(page, 'page')
    await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.3)
    await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5, { steps: 5 }); await page.mouse.up()
    await expect(drawings).toHaveCount(1)
    await done.click()
    await expect(bar(page)).toBeVisible()
    await page.context().close()
  })
}

test('a failed autosave is said on every phone, and pushes nothing off it', async ({ browser }) => {
  await Promise.all([SMALLEST, PHONE_SIDEWAYS].map(async (dim) => {
    const page = await openAt(browser, dim)
    await build(page)
    await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new Error('full') } })
    await bar(page).getByRole('button', { name: 'Add' }).click()
    await drawer(page).getByRole('button', { name: 'Text', exact: true }).click()
    await expect(page.getByText('Autosave failed'), dims(dim)).toBeInViewport({ ratio: 1, timeout: 10_000 })
    await expect(selected(page).getByRole('button', { name: 'Done' }), dims(dim)).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight), dims(dim)).toBeLessThanOrEqual(0)
    await page.context().close()
  }))
})

test('half of a panorama shown alone stays on the screen when it is selected', async ({ browser }) => {
  const page = await openAt(browser, PHONE)
  await build(page)
  // Page 4 has one photo; it is offered across both pages once page 5 has none.
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next page' }).click()
  const photos = page.getByTestId('spread').locator('[data-testid=el][data-type=photo]')
  while (await photos.count()) { await photos.first().click(); await selected(page).getByRole('button', { name: 'Delete' }).click() }
  await page.getByRole('button', { name: 'Previous page' }).click()
  await bar(page).getByRole('button', { name: 'Page' }).click()
  await drawer(page).getByRole('button', { name: 'Across both pages' }).click()
  await page.keyboard.press('Escape')
  const before = await boxOf(page, 'page')
  await page.mouse.click(before.x + before.width * 0.6, before.y + before.height / 2)
  await selected(page).getByRole('button', { name: 'Look' }).click()
  await expect(drawer(page).getByRole('button', { name: 'Back to one page' })).toBeVisible()
  await page.waitForTimeout(600) // a smooth scroll, if there is one
  expect(Math.abs((await boxOf(page, 'page')).x - before.x)).toBeLessThan(2)
  expect(await page.locator('.tb-editor__stage').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
  await page.context().close()
})
