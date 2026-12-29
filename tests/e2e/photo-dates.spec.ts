import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeChatTrip, writePhoto } from '../fixtures/chat-trip'

let trip: string
test.beforeEach(async () => { trip = join(mkdtempSync(join(tmpdir(), 'tb-dates-')), 'Nepal'); await writeChatTrip(trip, 30) })
test.afterEach(() => rmSync(join(trip, '..'), { recursive: true, force: true }))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(trip)
}
const heads = (page: Page) => page.getByRole('heading', { level: 3 }).allTextContents()

test('photos sent by WhatsApp and photos without a date are picked, built, saved and found again', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })

  // Those sent during the trip are on their days, with no camera photo needed; the one from December is only offered.
  await expect(page.getByTestId('dates')).toContainText('31 photos have no date')
  expect((await heads(page)).slice(0, 3).map((h) => h.split(' ').slice(0, 6).join(' '))).toEqual(['Day 1 · 5 Nov 2024', 'Day 2 · 6 Nov 2024', 'Day 3 · 7 Nov 2024'])
  await expect(page.getByRole('button', { name: /^IMG-20241107-WA0003\.jpg, date from the file name/ })).toBeVisible()

  // Keyboard only: to the photos, all of them in a range, onto a day.
  await page.getByRole('button', { name: 'Put them on a day' }).focus()
  await page.keyboard.press('Enter')
  const first = page.getByRole('button', { name: /^IMG-20241201-WA0005\.jpg, no date, its name says 1 Dec 2024/ })
  await expect(first).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+End')
  await expect(page.getByTestId('date-bar')).toContainText('30 selected')
  const lastTile = page.getByRole('button', { name: /^photo 9\.jpg, no date/ })
  await expect(lastTile).toBeFocused()
  await expect(lastTile).toBeInViewport({ ratio: 0.9 })
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Clear the selection' })).toBeFocused() // straight to the bar
  await page.getByLabel('Put on').selectOption({ label: 'Day 3 · 7 Nov 2024' })
  await page.getByRole('button', { name: 'Put on this day' }).press('Enter')
  await expect(page.getByTestId('dates')).toContainText('30 photos put on Day 3 · 7 Nov 2024 and picked. 1 photo still has no date.')
  await expect(first).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect(page.getByTestId('dates')).toContainText('31 photos have no date')

  // By mouse: a few of them.
  await page.getByRole('button', { name: /^photo 10\.jpg, no date/ }).click()
  await page.getByRole('button', { name: /^photo 12\.jpg, no date/ }).click({ modifiers: ['Shift'] })
  await expect(page.getByTestId('date-bar')).toContainText('3 selected')
  await page.getByLabel('Put on').selectOption({ label: 'Day 3 · 7 Nov 2024' })
  await page.getByRole('button', { name: 'Put on this day' }).click()

  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const book = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  const placed = (day: number) => book.pages.filter((p: { day?: number }) => p.day === day).flatMap((p: { elements: { type: string; photoId: string }[] }) => p.elements.filter((e) => e.type === 'photo').map((e) => e.photoId))
  expect(placed(3)).toEqual(expect.arrayContaining(['photo 10.jpg', 'photo 11.jpg', 'photo 12.jpg']))
  expect(placed(3).some((id: string) => id.includes('WA') || id.startsWith('WhatsApp'))).toBe(true)
  expect(book.dateRange).toEqual(['2024-11-05', '2024-11-08'])
  expect(book.photos.filter((p: { setDay?: string }) => p.setDay).map((p: { id: string; setDay: string; takenAt: null }) => [p.id, p.setDay, p.takenAt])).toEqual([
    ['photo 10.jpg', '2024-11-07', null], ['photo 11.jpg', '2024-11-07', null], ['photo 12.jpg', '2024-11-07', null]])

  // Reopen with one of them moved and another renamed: their dates follow them.
  renameSync(join(trip, 'photo 12.jpg'), join(trip, 'bridge.jpg'))
  mkdirSync(join(trip, 'lake'))
  renameSync(join(trip, 'photo 11.jpg'), join(trip, 'lake', 'photo 11.jpg'))
  await page.reload()
  await openTrip(page)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toHaveAttribute('data-pages', String(book.pages.length))
  await expect(page.getByTestId('relinked')).toHaveCount(2)
  await expect(page.getByTestId('relink-missing')).toHaveCount(0)
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await expect(page.getByTestId('dates')).toContainText('Date set by you (3)')
  await expect(page.getByTestId('dates')).toContainText('28 photos have no date')
  expect(errors).toEqual([])
})

test('by touch: tap one, Select a range, tap another', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Put them on a day' }).tap()
  const tile = (n: number) => page.getByRole('button', { name: new RegExp(`^photo ${n}\\.jpg, no date`) })
  await tile(1).tap()
  await page.getByRole('button', { name: 'Select a range' }).tap()
  await expect(page.getByTestId('photo-grid')).toBeInViewport()
  await page.getByTestId('pick-screen').evaluate((g) => { g.scrollTop += 500 }) // only the rows near the view are there
  await tile(19).tap()
  await expect(page.getByTestId('date-bar')).toContainText('11 selected') // 1, 10-19: name order
  await page.getByLabel('Put on').selectOption({ label: 'Day 1 · 5 Nov 2024' })
  await page.getByRole('button', { name: 'Put on this day' }).tap()
  await expect(page.getByTestId('dates')).toContainText('11 photos put on Day 1 · 5 Nov 2024 and picked.')
  await ctx.close()
})

test('a scan, another chat and a foreign screenshot leave the trip as long as it was; a chat book keeps its days when a camera photo comes', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.setViewportSize({ width: 1440, height: 900 })
  const ready = () => expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  const days = async () => (await heads(page)).filter((h) => h.startsWith('Day')).map((h) => /\d+ \w{3} \d{4}/.exec(h)![0])
  rmSync(trip, { recursive: true }); await writeChatTrip(trip, 0)
  for (const [i, n] of ['Bildschirmfoto 2024-10-05 um 10.23.45.jpg', 'Scan_20250110.jpg', 'viber_image_2024-12-24_10-23-45-123.jpg'].entries()) await writePhoto(join(trip, n), 50 + i)
  await page.goto('/')
  await openTrip(page); await ready()
  expect((await days())[0]).toBe('5 Nov 2024')
  await expect(page.getByTestId('dates')).toContainText('4 photos have no date')
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('spread')).toContainText('5 – 8 November 2024')

  trip = join(trip, '..', 'Chat'); mkdirSync(trip)
  for (const [i, d] of [5, 6, 7, 8, 9].entries()) for (const k of [0, 1]) await writePhoto(join(trip, `IMG-2024110${d}-WA00${i}${k}.jpg`), 60 + 2 * i + k)
  await page.goto('/')
  await openTrip(page); await ready()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })
  await writePhoto(join(trip, 'DSC_1.JPG'), 80, '2024:11:07 10:00:00')
  await page.goto('/')
  await openTrip(page); await ready()
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  expect(await days()).toEqual(['5 Nov 2024', '6 Nov 2024', '7 Nov 2024', '8 Nov 2024', '9 Nov 2024'])
  await page.getByRole('button', { name: 'Rebuild layout' }).click()
  await expect(page.getByRole('alertdialog')).not.toContainText('no date')
  await page.getByRole('button', { name: 'Replace my layout' }).click()
  await expect(page.getByTestId('spread')).toContainText('5 – 9 November 2024')
})

test('a double tap or Enter on what is done with the selected photos reaches nothing that comes under it', async ({ browser }) => {
  test.setTimeout(90_000)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  rmSync(trip, { recursive: true }); await writeChatTrip(trip, 4)
  await page.goto('/'); await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  const bar = page.getByTestId('date-bar'), pick = page.getByTestId('pick-screen'), said = page.getByTestId('dates-text'), named = 'IMG-20241201-WA0005\\.jpg'
  const tile = (re: string) => pick.getByRole('button', { name: new RegExp(`^${re}`) })
  const twice = async (name: string) => {
    const b = (await bar.getByRole('button', { name }).boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2
    await page.waitForTimeout(600); await page.touchscreen.tap(x, y); await page.waitForTimeout(100); await page.touchscreen.tap(x, y); await page.waitForTimeout(300)
    // On the Pick screen still, with "Build book" where the bar was, and nothing selected.
    await expect(pick.getByRole('button', { name: 'Build book' })).toBeVisible(); await expect(bar).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Put them on a day' }).focus()
  await page.keyboard.press('Enter'); await page.waitForTimeout(100); await page.keyboard.press('Enter'); await page.waitForTimeout(100)
  await expect(bar).toHaveCount(0)
  await expect(tile(`${named}, no date`)).toBeFocused()
  await tile(`${named}, no date`).tap(); await twice('Clear the selection')
  await tile(`${named}, no date`).tap(); await twice('Use the date in the name')
  await expect(said).toContainText('4 photos still have no date')
  await tile('photo 1\\.jpg, no date').tap(); await page.getByLabel('Put on').selectOption({ label: 'Day 1 · 5 Nov 2024' }); await twice('Put on this day')
  await expect(said).toContainText('3 photos still have no date')
  await tile('Change the date of photo 1\\.jpg').tap(); await twice('Take the date away')
  await expect(said).toContainText('4 photos have no date')

  // By key the focus goes on to the next photo without a date: the second press doesn't select it.
  await tile('photo 1\\.jpg, no date').tap(); await page.getByLabel('Put on').selectOption({ label: 'Day 1 · 5 Nov 2024' }); await page.waitForTimeout(600)
  await bar.getByRole('button', { name: 'Put on this day' }).focus()
  await page.keyboard.press('Enter'); await page.waitForTimeout(100); await page.keyboard.press('Enter'); await page.waitForTimeout(100)
  await expect(bar).toHaveCount(0)
  await page.waitForTimeout(500); await page.keyboard.press('Enter'); await expect(bar).toContainText('1 selected')
  await ctx.close()
})

test('a double click on a photo that loses its day with its pick doesn\'t reach the one that takes its place', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.setViewportSize({ width: 1440, height: 1300 }) // nothing scrolls: the next photo comes right under it
  const ready = () => expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  // A chat book, whose days count only while they are picked once a camera photo has come.
  rmSync(trip, { recursive: true }); mkdirSync(trip)
  for (const [i, d] of [5, 6, 7].entries()) for (const k of [0, 1, 2]) await writePhoto(join(trip, `IMG-2024110${d}-WA00${i}${k}.jpg`), 60 + 3 * i + k)
  await page.goto('/'); await openTrip(page); await ready()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })
  await writePhoto(join(trip, 'DSC_1.JPG'), 80, '2024:11:07 10:00:00')
  await page.goto('/'); await openTrip(page); await ready()
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  const count = page.getByTestId('pick-count'), n = parseInt((await count.textContent())!)
  await page.getByRole('button', { name: /^IMG-20241105-WA0001\.jpg, date from the file name, picked/ }).dblclick({ delay: 30 })
  await expect(page.getByRole('button', { name: /^IMG-20241105-WA0001\.jpg, no date/ })).toBeVisible()
  expect(parseInt((await count.textContent())!)).toBe(n - 1)
  await expect(page.getByTestId('date-bar')).toHaveCount(0)
})

test('a double tap on a photo without a date selects it, and doesn\'t press the bar that comes up over it', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }), page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/'); await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  const bar = page.getByTestId('date-bar'), use = bar.getByRole('button', { name: 'Use the date in the name' })
  const tile = page.getByRole('button', { name: /^IMG-20241201-WA0005\.jpg, no date/ })
  await page.getByRole('button', { name: 'Put them on a day' }).tap(); await tile.tap()
  const over = (await use.boundingBox())!, x = over.x + over.width / 2, y = over.y + over.height / 2
  await bar.getByRole('button', { name: 'Clear the selection' }).tap(); await page.waitForTimeout(600)
  // The photo is scrolled to where that button will be.
  const at = (await tile.boundingBox())!
  await page.getByTestId('photo-grid').evaluate((g, by) => { g.scrollTop += by }, at.y + at.height / 2 - y)
  const now = (await tile.boundingBox())!
  expect(x > now.x && x < now.x + now.width && y > now.y && y < now.y + now.height).toBe(true)
  await page.touchscreen.tap(x, y); await page.waitForTimeout(100); await page.touchscreen.tap(x, y); await page.waitForTimeout(300)
  await expect(page.getByTestId('dates-text')).toHaveText('31 photos have no date')
  await expect(bar).toContainText('1 selected')
  // A moment later it is let go again by another tap.
  await page.waitForTimeout(400); await tile.tap(); await expect(bar).toHaveCount(0)
  await ctx.close()
})
