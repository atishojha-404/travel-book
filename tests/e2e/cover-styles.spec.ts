// The cover sections of Book style in a real browser: choices for both covers are kept through an export and a reopened
// file, and every control works from the keyboard, on a phone-width screen too.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))

async function openTrip(page: Page, dir = TRIP) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
}
async function start(page: Page): Promise<string[]> {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // A request the content security policy stops, or a warning from React, shows up here.
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('/')
  return errors
}
async function build(page: Page) {
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
}
const panelOf = (page: Page) => page.getByRole('dialog', { name: 'Book style' })
const front = (page: Page) => panelOf(page).getByRole('region', { name: 'Front cover' })
const back = (page: Page) => panelOf(page).getByRole('region', { name: 'Back cover' })
const radio = (side: Locator, group: string, name: string) => side.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true })

test('designs chosen for both covers are kept through an export and a reopened book', async ({ page, browser }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1600, height: 900 })
  const errors = await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()

  await radio(front(page), 'Design', 'Plain colour').click()
  await radio(front(page), 'Ready-made', 'Sage').click()
  const spread = page.getByTestId('spread')
  await expect(spread.locator('[data-kind="cover"]')).toHaveCSS('background-color', 'rgb(185, 200, 171)')

  await radio(back(page), 'Design', 'Round photo').click()
  await back(page).getByRole('button', { name: 'Back cover photo' }).click()
  await page.getByRole('dialog', { name: 'Choose a photo' }).getByRole('button', { name: 'IMG_0004.JPG' }).click()
  await expect(back(page).getByRole('button', { name: 'Back cover photo' })).toBeFocused()
  await back(page).getByRole('checkbox', { name: 'Barcode and year' }).uncheck()
  // Read on this computer, under the built app's content security policy.
  await expect(back(page).getByRole('radiogroup', { name: 'From your photo' }).getByRole('radio').first()).toBeVisible()
  await panelOf(page).getByRole('button', { name: 'Done' }).click()

  const saved = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const copy = LOCAL + 'cover-styles-trip'
  rmSync(copy, { recursive: true, force: true })
  mkdirSync(LOCAL, { recursive: true })
  cpSync(TRIP, copy, { recursive: true })
  await (await saved).saveAs(copy + '/travelbook.json')
  const file = JSON.parse(readFileSync(copy + '/travelbook.json', 'utf8'))
  expect(file.cover).toMatchObject({ design: 'plain', color: '#b9c8ab' })
  expect(file.backCover).toMatchObject({ design: 'window', photoIds: ['IMG_0004.JPG'], off: ['barcode'] })

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const pdf = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  await pdf
  expect(errors).toEqual([])

  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } })
  const again = await ctx.newPage()
  const later = await start(again)
  await openTrip(again, copy)
  await again.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(again.getByTestId('editor')).toBeVisible({ timeout: 20_000 })
  const next = again.getByRole('button', { name: 'Next spread' })
  while (await next.isEnabled()) await next.click()
  await again.getByTestId('spread').locator('[data-kind="back"]').click({ position: { x: 4, y: 4 } })
  await again.getByRole('button', { name: 'Open Book style' }).click()
  await expect(back(again).getByRole('heading', { name: 'Back cover' })).toBeFocused()
  // The panel leaves the page it is about in view.
  const pageBox = (await again.getByTestId('spread').locator('[data-kind="back"]').boundingBox())!, panelBox = (await panelOf(again).boundingBox())!
  expect(panelBox.x).toBeGreaterThan(pageBox.x + pageBox.width)
  await expect(radio(front(again), 'Design', 'Plain colour')).toBeChecked()
  await expect(radio(front(again), 'Ready-made', 'Sage')).toBeChecked()
  await expect(radio(back(again), 'Design', 'Round photo')).toBeChecked()
  await expect(back(again).getByRole('checkbox', { name: 'Barcode and year' })).not.toBeChecked()
  await expect(back(again).getByRole('checkbox', { name: 'Trip facts' })).toBeChecked()
  expect(later).toEqual([])
  await ctx.close()
})

test('the panel works from the keyboard alone, on a phone-width screen', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 375, height: 812 })
  const errors = await start(page)
  await openTrip(page)
  await build(page)
  const open = page.getByRole('button', { name: 'Book style', exact: true })
  await open.focus()
  await page.keyboard.press('Enter')
  const panel = panelOf(page)
  await expect(panel).toBeFocused()

  // Designs by arrow key: Kraft, Cloth, Plain colour, Photo, Colour and photo, Framed, Round, Photo collage.
  await radio(front(page), 'Design', 'Kraft').focus()
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight')
  await expect(radio(front(page), 'Design', 'Photo collage')).toBeFocused()
  await expect(radio(front(page), 'Design', 'Photo collage')).toBeChecked()
  await expect(front(page).getByRole('radiogroup', { name: 'From your photo' })).toBeVisible()
  await radio(back(page), 'Design', 'Same as front').focus()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await expect(radio(back(page), 'Design', 'Pattern')).toBeChecked()

  // Tab goes once through every control: each has a name, shows its focus and is in view under the panel's heading.
  await panel.getByRole('button', { name: 'Done' }).focus()
  const seen: string[] = []
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement, box = el.getBoundingClientRect()
      const dialog = el.closest('[role="dialog"]')
      if (!dialog) return null
      const named = (id: string | null) => (id ? document.getElementById(id)?.textContent ?? '' : '')
      const name = el.getAttribute('aria-label') || (el as HTMLInputElement).labels?.[0]?.textContent || el.querySelector('.tb-paper__name')?.textContent || el.textContent || ''
      const group = named(el.closest('[role="radiogroup"]')?.getAttribute('aria-labelledby') ?? null)
      const region = named(el.closest('section')?.getAttribute('aria-labelledby') ?? null)
      const style = getComputedStyle(el), clip = dialog.getBoundingClientRect(), head = dialog.querySelector('.tb-bookstyle__head')!
      return {
        name: name.trim(), id: [region, group || name.trim()].filter(Boolean).join(' / '), done: el.textContent === 'Done',
        ring: (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none',
        inView: head.contains(el) || (box.top >= head.getBoundingClientRect().bottom - 1 && box.bottom <= clip.bottom + 1 && box.left >= clip.left && box.right <= clip.right),
      }
    })
    expect(at, seen.at(-1)).not.toBeNull()
    if (at!.done) break
    expect(at!.name, `after ${seen.at(-1)}`).not.toBe('')
    expect(at!.ring, at!.id).toBe(true)
    expect(at!.inView, at!.id).toBe(true)
    seen.push(at!.id)
  }
  expect(seen).toEqual(expect.arrayContaining([
    'Front cover / Design', 'Front cover / Ready-made', 'Front cover / From your photo', 'Front cover / Any colour', 'Front cover / Title place', 'Front cover / Number of photos',
    'Front cover / Cover photo', 'Front cover / Photo 2', 'Front cover / Photo 3',
    'Back cover / Design', 'Back cover / Ready-made', 'Back cover / Any colour', 'Back cover / Pattern', 'Back cover / Blurb', 'Back cover / Made with Travel Book', 'Back cover / Refill the back cover',
  ]))
  expect(new Set(seen).size).toBe(seen.length)

  // A tick box by the space bar, and one that can't be ticked says why and keeps focus.
  await back(page).getByRole('checkbox', { name: 'Blurb' }).focus()
  await page.keyboard.press('Space')
  await expect(back(page).getByRole('checkbox', { name: 'Blurb' })).not.toBeChecked()
  await radio(back(page), 'Design', 'Photo').click()
  const photos = back(page).getByRole('checkbox', { name: 'Photos' })
  await expect(photos).toHaveAccessibleDescription('No room with this design')
  await photos.focus()
  await page.keyboard.press('Space')
  await expect(photos).not.toBeChecked()
  await expect(photos).toBeFocused()

  // Nothing is wider than the panel.
  expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(open).toBeFocused()
  expect(errors).toEqual([])
})

const spreadPage = (page: Page, kind: 'cover' | 'back') => page.getByTestId('spread').locator(`[data-kind="${kind}"]`)
/** Whether the panel leaves the whole of the page in view. */
async function isClear(page: Page, kind: 'cover' | 'back') {
  const p = (await spreadPage(page, kind).boundingBox())!, panel = (await panelOf(page).boundingBox())!
  return panel.x >= p.x + p.width || panel.x + panel.width <= p.x
}
const scrolled = (page: Page) => panelOf(page).evaluate((e) => e.scrollTop)

test('using a cover\'s controls turns to that cover and leaves it in view', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const errors = await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()

  const plain = radio(back(page), 'Design', 'Plain colour')
  await plain.scrollIntoViewIfNeeded()
  const from = await scrolled(page)
  expect(from).toBeGreaterThan(0)
  await plain.click()
  await expect(spreadPage(page, 'back')).toBeVisible()
  await expect.poll(() => isClear(page, 'back')).toBe(true)
  await expect(plain).toBeFocused()
  expect(await scrolled(page)).toBe(from)

  // The front's colour box: the page turns at the first colour, and the panel moves once the box is done with.
  await radio(front(page), 'Design', 'Plain colour').click()
  await expect.poll(() => isClear(page, 'cover')).toBe(true)
  await plain.scrollIntoViewIfNeeded()
  const box = back(page).getByLabel('Any colour')
  await box.click()
  const pick = (value: string, change = false) => box.evaluate((el: HTMLInputElement, [v, c]) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    if (c) el.dispatchEvent(new Event('change', { bubbles: true }))
  }, [value, change] as const)
  const before = await panelOf(page).boundingBox()
  // As a browser does that says "changed" at each colour while its colour window stays open.
  for (const hex of ['#884422', '#b9c8ab', '#336699']) await pick(hex, true)
  await expect(spreadPage(page, 'back')).toHaveCSS('background-color', 'rgb(51, 102, 153)')
  expect(await panelOf(page).boundingBox()).toEqual(before)
  await page.keyboard.press('Escape') // closes the box that is really open
  await page.mouse.move(700, 860)
  await expect.poll(() => isClear(page, 'back')).toBe(true)
  await expect(box).toBeFocused()

  // The whole visit was one step.
  await panelOf(page).getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(spreadPage(page, 'back')).toHaveCSS('background-color', 'rgb(44, 62, 92)')

  // The toolbar's button on the back page.
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  await expect(panelOf(page)).toBeFocused()
  expect(await isClear(page, 'back')).toBe(true)
  expect(errors).toEqual([])
})

test('a double click on a design leaves the panel open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  await radio(back(page), 'Design', 'Pattern').dblclick()
  await expect.poll(() => isClear(page, 'back')).toBe(true)
  await expect(radio(back(page), 'Design', 'Pattern')).toBeChecked()
})

test('nothing in the panel is wider than a 320 px screen', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 320, height: 640 })
  await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  const wider = () => panelOf(page).evaluate((e) => e.scrollWidth - e.clientWidth)
  expect(await wider()).toBe(0)
  for (const design of ['Cloth', 'Photo collage', 'Pattern', 'Illustrated']) {
    await radio(front(page), 'Design', design).click()
    await radio(back(page), 'Design', design).click()
    expect(await wider(), design).toBe(0)
  }
})

/** Another colour from an open colour box, as the browser sends it. */
const sendColour = (box: Locator, value: string) => box.evaluate((el: HTMLInputElement, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}, value)
const atEnd = (page: Page) => page.locator('.tb-bookstyle-backdrop--end').count()

test('on a tablet the first tap after the colour box does what it is for', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).tap()
  await radio(back(page), 'Design', 'Plain colour').tap()
  const box = back(page).getByLabel('Any colour'), blurb = back(page).getByRole('checkbox', { name: 'Blurb' })
  const uses: [string, Locator, () => Promise<void>][] = [
    ['tick', blurb, () => expect(blurb).not.toBeChecked()],
    ['swatch', radio(back(page), 'Ready-made', 'Sage'), () => expect(radio(back(page), 'Ready-made', 'Sage')).toBeChecked()],
    ['done', panelOf(page).getByRole('button', { name: 'Done' }), () => expect(panelOf(page)).toBeHidden()],
  ]
  for (const [i, [name, control, worked]] of uses.entries()) {
    await radio(front(page), 'Design', i % 2 ? 'Cloth' : 'Kraft').tap()
    await expect.poll(() => atEnd(page), name).toBe(0)
    await box.scrollIntoViewIfNeeded()
    await box.focus()
    await sendColour(box, ['#884422', '#448822', '#224488'][i])
    await expect(spreadPage(page, 'back')).toBeVisible()
    await control.scrollIntoViewIfNeeded()
    expect(await atEnd(page), name).toBe(0)
    await control.tap()
    await worked()
    if (name !== 'done') await expect.poll(() => atEnd(page), name).toBe(1)
  }
  await ctx.close()
})

test('a second quick click does not land on what the move put under the pointer', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 600, height: 800 })
  await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  // On a narrow screen the panel moves by less than its width, so another tile comes under the pointer.
  await radio(back(page), 'Design', 'Round photo').dblclick()
  await expect.poll(() => atEnd(page)).toBe(1)
  await expect(radio(back(page), 'Design', 'Round photo')).toBeChecked()

  await page.setViewportSize({ width: 1440, height: 900 })
  await radio(front(page), 'Design', 'Cloth').click()
  const blurb = back(page).getByRole('checkbox', { name: 'Blurb' })
  await blurb.scrollIntoViewIfNeeded()
  const at = (await blurb.boundingBox())!, next = (await back(page).getByRole('checkbox', { name: 'Barcode' }).boundingBox())!
  await page.mouse.click(at.x + 5, at.y + 5)
  await page.mouse.click(next.x + 5, next.y + 5)
  await expect(blurb).not.toBeChecked()
  await expect.poll(() => isClear(page, 'back')).toBe(true)
  await expect(panelOf(page)).toBeVisible()
})

test("cancelling the browser's colour box lets the panel off the page at once", async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  await radio(back(page), 'Design', 'Plain colour').click()
  await radio(front(page), 'Design', 'Plain colour').click()
  await expect.poll(() => isClear(page, 'cover')).toBe(true)
  const box = back(page).getByLabel('Any colour'), was = await box.inputValue()
  const isOpen = () => box.evaluate((e) => e.matches(':open'))
  await box.focus()
  await page.keyboard.press('Enter')
  await expect.poll(isOpen).toBe(true)
  await expect.poll(async () => { await page.keyboard.press('ArrowRight'); return box.inputValue() }).not.toBe(was)
  await expect(spreadPage(page, 'back')).toBeVisible()
  await page.mouse.move(700, 860)
  expect(await atEnd(page)).toBe(0)
  // The first Escape gives the colour back, the second closes the box.
  await page.keyboard.press('Escape')
  await expect(box).toHaveValue(was)
  await page.keyboard.press('Escape')
  await expect.poll(isOpen).toBe(false)
  await expect.poll(() => isClear(page, 'back')).toBe(true)
  await expect(panelOf(page)).toBeVisible()
  await expect(box).toBeFocused()

  // Where a click does not focus the colour box, as in Safari, cancelling it does not hold the panel either.
  await page.evaluate(() => window.addEventListener('mousedown', (e) => { if ((e.target as HTMLInputElement).type === 'color') e.preventDefault() }, true))
  await back(page).getByRole('checkbox', { name: 'Blurb' }).focus()
  await box.click()
  await expect.poll(isOpen).toBe(true)
  await page.keyboard.press('Escape')
  await expect.poll(isOpen).toBe(false)
  await expect(box).not.toBeFocused()
  await radio(front(page), 'Design', 'Cloth').click()
  await expect.poll(() => isClear(page, 'cover')).toBe(true)
})

/** The title and the dates as drawn on the cover: how big, and from the top of their first line to the foot of the last, in screen pixels. */
async function coverWords(page: Page) {
  return spreadPage(page, 'cover').locator('[data-type="text"]').evaluateAll((els) => els.slice(0, 2).map((el) => {
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!, range = document.createRange()
    range.selectNodeContents(words)
    // A letter's box may be taller than its line, about the same middle.
    const { fontSize, lineHeight } = getComputedStyle(words.parentElement!), half = parseFloat(lineHeight) / 2
    const middles = Array.from(range.getClientRects()).map((r) => (r.top + r.bottom) / 2)
    return { text: el.textContent, top: Math.min(...middles) - half, bottom: Math.max(...middles) + half, size: parseFloat(fontSize) }
  }))
}
const LONG_TITLE = 'Three Weeks Across the Himalayas and Back'

test('renaming the trip on the Crew screen fits the title on the cover again', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  const errors = await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  await radio(front(page), 'Design', 'Plain colour').click()
  await panelOf(page).getByRole('button', { name: 'Done' }).click()

  const rename = async (title: string) => {
    await page.getByRole('button', { name: 'Crew', exact: true }).click()
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(spreadPage(page, 'cover')).toContainText(title)
    return coverWords(page)
  }
  const [short] = await rename('trip')
  const [title, dates] = await rename(LONG_TITLE)
  expect(title.text).toBe(LONG_TITLE)
  expect(title.bottom).toBeLessThanOrEqual(dates.top + 1)
  expect(title.size).toBeLessThan(short.size)
  const [again] = await rename('trip')
  expect(again.size).toBeCloseTo(short.size, 0)
  expect(errors).toEqual([])
})

test('typing a new title on the cover fits it, and one Undo brings the old one back', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  const errors = await start(page)
  await openTrip(page)
  await build(page)
  await page.getByRole('button', { name: 'Book style', exact: true }).click()
  await radio(front(page), 'Design', 'Plain colour').click()
  await panelOf(page).getByRole('button', { name: 'Done' }).click()

  const before = await coverWords(page)
  await spreadPage(page, 'cover').getByText(before[0].text!, { exact: true }).dblclick()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(LONG_TITLE)
  await page.mouse.click(5, 895)
  await expect(spreadPage(page, 'cover')).toContainText(LONG_TITLE)
  const [title, dates] = await coverWords(page)
  expect(title.text).toBe(LONG_TITLE)
  expect(title.bottom).toBeLessThanOrEqual(dates.top + 1)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(spreadPage(page, 'cover')).not.toContainText(LONG_TITLE)
  expect(await coverWords(page)).toEqual(before)
  expect(errors).toEqual([])
})
