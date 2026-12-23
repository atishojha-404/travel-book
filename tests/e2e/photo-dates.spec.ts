import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeChatTrip } from '../fixtures/chat-trip'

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

  // Reopen with one of them moved: its date follows it.
  mkdirSync(join(trip, 'lake'))
  renameSync(join(trip, 'photo 11.jpg'), join(trip, 'lake', 'photo 11.jpg'))
  await page.reload()
  await openTrip(page)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toHaveAttribute('data-pages', String(book.pages.length))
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
  await page.getByTestId('photo-grid').evaluate((g) => { g.scrollTop += 500 }) // the grid holds only the rows near the view
  await tile(19).tap()
  await expect(page.getByTestId('date-bar')).toContainText('11 selected') // 1, 10-19: name order
  await page.getByLabel('Put on').selectOption({ label: 'Day 1 · 5 Nov 2024' })
  await page.getByRole('button', { name: 'Put on this day' }).tap()
  await expect(page.getByTestId('dates')).toContainText('11 photos put on Day 1 · 5 Nov 2024 and picked.')
  await ctx.close()
})
