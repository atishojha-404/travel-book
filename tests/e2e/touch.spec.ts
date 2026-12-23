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
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points = Array.from(at, ([id, p]) => ({ id, ...p }))) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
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
    /** Lifts one: Chrome is told of that one while others stay, and of none when it is the last. */
    async up(id: number) { const p = at.get(id)!; at.delete(id); await send('touchEnd', at.size ? [{ id, ...p }] : []) },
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

const stage = (page: Page) => page.locator('.tb-editor__stage')
const sheetBox = async (page: Page) => (await page.getByTestId('page').first().boundingBox())!
/** Swipes to page 4, a day with one photo. */
async function toDay(page: Page, f: Awaited<ReturnType<typeof fingers>>) {
  for (let i = 0; i < 3; i++) await f.drag(300, 700, 120, 700)
  await expect(label(page)).toHaveText(/^Page 4 of 8/)
}
/** Two fingers around (x, y), from `a` px apart to `b`. */
async function pinch(f: Awaited<ReturnType<typeof fingers>>, x: number, y: number, a: number, b: number) {
  await f.down(1, x - a / 2, y); await f.down(2, x + a / 2, y)
  await f.move({ 1: [x - b / 2, y], 2: [x + b / 2, y] })
  await f.up(1); await f.up(2)
}

test('two fingers zoom about the point between them, from Fit to four times', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  await toDay(page, f)
  const b0 = await sheetBox(page), at = { x: 220, y: 430 }
  const part = (b: typeof b0) => [(at.x - b.x) / b.width, (at.y - b.y) / b.height]
  const [u, v] = part(b0)
  await pinch(f, at.x, at.y, 100, 200)
  const b1 = await sheetBox(page)
  expect(b1.width / b0.width).toBeGreaterThan(1.9); expect(b1.width / b0.width).toBeLessThan(2.1)
  const [u1, v1] = part(b1)
  expect(Math.abs(u1 - u) * b1.width).toBeLessThan(4); expect(Math.abs(v1 - v) * b1.height).toBeLessThan(4)
  await pinch(f, 200, 430, 60, 340)
  expect((await sheetBox(page)).width / b0.width).toBeCloseTo(4, 1)
  await pinch(f, 200, 430, 340, 40)
  const b2 = await sheetBox(page)
  expect(Math.abs(b2.width - b0.width)).toBeLessThan(1); expect(Math.abs(b2.x - b0.x)).toBeLessThan(1)
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1)
  await page.context().close()
})

test('zoomed in, the view goes where the fingers take it, to every side of the page', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  await toDay(page, f)
  await pinch(f, 200, 430, 100, 300) // well past the stage's own size, so that there is somewhere to go
  const a = await sheetBox(page)
  await f.down(1, 150, 400); await f.down(2, 250, 400); await f.move({ 1: [110, 370], 2: [210, 370] }); await f.up(2); await f.up(1)
  const b = await sheetBox(page)
  expect(Math.abs(b.x - a.x + 40)).toBeLessThan(4); expect(Math.abs(b.y - a.y + 30)).toBeLessThan(4)
  const s = (await stage(page).boundingBox())!
  for (let i = 0; i < 4; i++) await f.drag(100, 300, 360, 600)
  let p = await sheetBox(page)
  expect(p.x).toBeGreaterThanOrEqual(s.x); expect(p.y).toBeGreaterThanOrEqual(s.y)
  for (let i = 0; i < 4; i++) await f.drag(300, 600, 40, 300)
  p = await sheetBox(page)
  expect(p.x + p.width).toBeLessThanOrEqual(s.x + s.width); expect(p.y + p.height).toBeLessThanOrEqual(s.y + s.height)
  await expect(label(page)).toHaveText(/^Page 4 of 8/)
  await page.context().close()
})

test('a second finger puts back what the first was dragging; the one left over does nothing', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  await toDay(page, f)
  const photo = photos(page).first(), [x, y] = await middle(photo)
  await f.tap(x, y)
  const place = () => photo.evaluate((e) => [parseFloat(e.style.left) / parseFloat(e.style.width), parseFloat(e.style.top) / parseFloat(e.style.width)].map((n) => n.toFixed(3)).join())
  const was = await place(), wide = (await sheetBox(page)).width
  await f.down(1, x, y); await f.move({ 1: [x + 50, y] })
  expect(await place()).not.toBe(was)
  await f.down(2, x + 50, y + 100)
  expect(await place()).toBe(was)
  await f.move({ 1: [x + 50, y - 50], 2: [x + 50, y + 150] })
  await f.up(2)
  const after = await sheetBox(page)
  expect(after.width).toBeGreaterThan(wide * 1.5)
  await f.move({ 1: [x - 50, y - 50] })
  expect(await sheetBox(page)).toEqual(after)
  await f.up(1)
  expect(await sheetBox(page)).toEqual(after)
  expect(await place()).toBe(was)
  await expect(label(page)).toHaveText(/^Page 4 of 8/)
  await page.context().close()
})

test('zoomed in, what is selected or added is brought into view', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  await toDay(page, f)
  const inView = () => page.evaluate(() => {
    const s = document.querySelector('.tb-editor__stage')!.getBoundingClientRect(), e = document.querySelector('[data-testid=el][data-selected]')!.getBoundingClientRect()
    const x = e.x + e.width / 2, y = e.y + e.height / 2
    return x > s.left && x < s.right && y > s.top && y < s.bottom
  })
  const bar = (name: string) => page.getByRole('toolbar').getByRole('button', { name, exact: true })
  const [x, y] = await middle(photos(page).first())
  await f.tap(x, y)
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom in' }).tap()
  for (const what of ['Look', 'Caption']) {
    await bar(what).tap()
    await expect.poll(inView, { message: what }).toBe(true)
    await page.keyboard.press('Escape')
  }
  await bar('Done').tap()
  for (let i = 0; i < 5; i++) await f.drag(100, 300, 360, 600) // to the corner
  await bar('Add').tap()
  await page.locator('.tb-drawer').getByRole('button', { name: 'Text', exact: true }).tap()
  await expect.poll(inView, { message: 'text' }).toBe(true)
  await page.context().close()
})
