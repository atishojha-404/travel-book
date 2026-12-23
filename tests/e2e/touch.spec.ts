// Editing by finger, with real touches (Chrome's own, several at once), on phones and tablets.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const PHONE = [390, 844] as const
type Dim = readonly [number, number]

async function openAt(browser: Browser, [width, height]: Dim): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).tap()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Build book' }).tap()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Close this message' }).tap()
  await page.evaluate(() => document.fonts.ready)
  return page
}

/** Fingers on the glass. Each call says where every finger that is down now is. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const at = new Map<number, { x: number; y: number }>()
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd') =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : Array.from(at, ([id, p]) => ({ id, ...p })) })
  const f = {
    async down(id: number, x: number, y: number) { at.set(id, { x, y }); await send('touchStart') },
    /** Several fingers at once, each to its place, in small steps. */
    async move(to: Record<number, [number, number]>, steps = 8) {
      const from = new Map(at)
      for (let i = 1; i <= steps; i++) {
        for (const [id, [x, y]] of Object.entries(to)) {
          const p = from.get(Number(id))!
          at.set(Number(id), { x: p.x + ((x - p.x) * i) / steps, y: p.y + ((y - p.y) * i) / steps })
        }
        await send('touchMove')
      }
    },
    async up(id: number) { at.delete(id); await send(at.size ? 'touchMove' : 'touchEnd') },
    async drag(x: number, y: number, x1: number, y1: number, steps = 8) { await f.down(1, x, y); await f.move({ 1: [x1, y1] }, steps); await f.up(1) },
    async tap(x: number, y: number) { await f.down(1, x, y); await f.up(1) },
  }
  return f
}
const middle = async (l: Locator): Promise<[number, number]> => { const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] }
const label = (page: Page) => page.getByTestId('spread-label')
const photos = (page: Page) => page.getByTestId('spread').locator('[data-testid=el][data-type=photo]')
const selected = (page: Page) => page.locator('[data-testid=el][data-selected]')
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' })

test('a swipe turns the page, and moves nothing it starts on', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  const left = () => f.drag(300, 400, 120, 410), right = () => f.drag(100, 400, 290, 395)
  await right(); await expect(label(page)).toHaveText(/^Page 1 of 8/)
  await left(); await expect(label(page)).toHaveText(/^Page 2 of 8/)
  await left(); await left(); await expect(label(page)).toHaveText(/^Page 4 of 8/)
  await right(); await expect(label(page)).toHaveText(/^Page 3 of 8/)
  await left()
  const before = await photos(page).first().getAttribute('style')
  const [x, y] = await middle(photos(page).first())
  await f.drag(x, y, x - 120, y)
  await expect(label(page)).toHaveText(/^Page 5 of 8/)
  await right()
  expect(await photos(page).first().getAttribute('style')).toBe(before)
  await expect(selected(page)).toHaveCount(0)
  for (let i = 0; i < 6; i++) await left()
  await expect(label(page)).toHaveText(/^Page 8 of 8/)
  // From the side of the screen the browser goes back.
  await f.drag(10, 400, 200, 400)
  await expect(label(page)).toHaveText(/^Page 8 of 8/)
  await page.context().close()
})

test('a tap selects, a drag moves, and Undo puts it back', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  for (let i = 0; i < 3; i++) await f.drag(300, 700, 120, 700)
  const photo = photos(page).first(), [x, y] = await middle(photo)
  await f.tap(x, y)
  await expect(selected(page)).toHaveCount(1)
  await f.drag(x, y, x + 40, y + 60)
  const [x1, y1] = await middle(photo)
  expect(Math.abs(x1 - x - 40)).toBeLessThan(2); expect(Math.abs(y1 - y - 60)).toBeLessThan(2)
  await undo(page).tap()
  await expect.poll(async () => { const [x2, y2] = await middle(photo); return Math.hypot(x2 - x, y2 - y) }).toBeLessThan(2)
  await page.context().close()
})

test('behind a drawer the page is scrolled by a finger', async ({ browser }) => {
  const page = await openAt(browser, [320, 640]), f = await fingers(page)
  await page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name: 'More' }).tap()
  const top = () => page.locator('.tb-editor__stage').evaluate((e) => e.scrollTop)
  await page.locator('.tb-editor__stage').evaluate((e) => { e.scrollTop = 0 })
  await f.drag(160, 260, 160, 180)
  expect(await top()).toBeGreaterThan(40)
  await expect(page.locator('.tb-drawer')).toBeVisible()
  await expect(label(page)).toHaveText(/^Page 1 of 8/)
  await page.context().close()
})
