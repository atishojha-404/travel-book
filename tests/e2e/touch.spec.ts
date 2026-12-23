// Editing by finger, with real touches (Chrome's own, several at once), on phones and tablets.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'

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

/** The selected element's box in shares of its page's width, and its turn. */
const state = (page: Page) => selected(page).evaluate((e: HTMLElement) => {
  const w = e.closest('[data-testid=page]')!.getBoundingClientRect().width, n = (v: string) => Math.round((parseFloat(v) / w) * 1000) / 1000
  return { x: n(e.style.left), y: n(e.style.top), w: n(e.style.width), h: n(e.style.height), turn: Number(/rotate\((-?[\d.]+)deg/.exec(e.style.transform)?.[1] ?? 0) }
})
async function dragHandle(page: Page, f: Awaited<ReturnType<typeof fingers>>, name: string, dx: number, dy: number) {
  const [x, y] = await middle(selected(page).locator(`[data-handle="${name}"]`))
  await f.drag(x, y, x + dx, y + dy)
}

for (const dim of [[320, 640], PHONE] as Dim[]) {
  test(`a tiny sticker is moved, resized and turned by finger at ${dim[0]} px, in the corner and askew`, async ({ browser }) => {
    const page = await openAt(browser, dim), f = await fingers(page)
    const bar = (name: string) => page.getByRole('toolbar').getByRole('button', { name, exact: true })
    for (let i = 0; i < 2; i++) await f.drag(250, dim[1] - 120, 60, dim[1] - 120) // the dedication page, nearly empty
    await bar('Stickers').tap()
    await page.locator('.tb-drawer').getByRole('button', { name: 'Snow-capped mountain' }).tap()
    await expect(selected(page)).toHaveCount(1)
    // 24 mm made tiny: by its corner, towards its middle.
    const s0 = await state(page), px = (await sheetBox(page)).width
    await dragHandle(page, f, 'se', -s0.w * px * 0.75, -s0.w * px * 0.75)
    const tiny = await state(page)
    expect(tiny.w * 203).toBeLessThan(8); expect(tiny.w / tiny.h).toBeCloseTo(1, 1)
    // To the page's corner, by its middle.
    const p = await sheetBox(page), [x, y] = await middle(selected(page))
    await f.drag(x, y, p.x + 12, p.y + 12)
    const corner = await state(page)
    expect(corner.x).toBeLessThan(0.05); expect(corner.y).toBeLessThan(0.05); expect(corner.w).toBe(tiny.w)
    // Larger and turned there, a step each.
    await dragHandle(page, f, 'se', 40, 40)
    const larger = await state(page)
    expect(larger.w).toBeGreaterThan(corner.w * 1.5); expect(larger.x).toBeCloseTo(corner.x, 2)
    const [cx, cy] = await middle(selected(page)), [hx, hy] = await middle(selected(page).locator('[data-handle="rotate"]'))
    expect(hy).toBeGreaterThan(cy) // under it, as above it there is no page
    const r = Math.hypot(hx - cx, hy - cy)
    await f.down(1, hx, hy); await f.move({ 1: [cx + r * Math.SQRT1_2, cy + r * Math.SQRT1_2] }); await f.up(1)
    const askew = await state(page)
    expect(Math.abs(askew.turn + 45)).toBeLessThan(3); expect(askew.w).toBe(larger.w)
    // Askew it is moved and resized as well.
    const [mx, my] = await middle(selected(page))
    await f.drag(mx, my, mx + 90, my + 90)
    const moved = await state(page)
    expect((moved.x - askew.x) * px).toBeCloseTo(90, -1); expect(moved.turn).toBe(askew.turn)
    await dragHandle(page, f, 'se', 40, 0)
    expect((await state(page)).w).toBeGreaterThan(moved.w)
    for (const back of [moved, askew, larger, corner, tiny]) { await undo(page).tap(); await expect.poll(() => state(page)).toEqual(back) }
    await page.context().close()
  })
}

test('all that can be done with a photo fits one bar, on the smallest phone and tablet', async ({ browser }) => {
  await Promise.all(([[320, 640], [700, 900], [740, 900]] as Dim[]).map(async (dim) => {
    const page = await openAt(browser, dim), f = await fingers(page)
    const before = (await page.getByRole('toolbar', { name: 'Editor' }).boundingBox())!
    const [x, y] = await middle(photos(page).first())
    await f.tap(x, y)
    const bar = page.getByRole('toolbar', { name: 'Selected' })
    await expect(bar.getByRole('button', { name: 'Keep shape' })).toBeVisible()
    const b = (await bar.boundingBox())!
    expect(Math.abs(b.height - before.height), `${dim[0]}`).toBeLessThanOrEqual(1)
    expect(await bar.evaluate((e) => e.scrollWidth - e.clientWidth), `${dim[0]}`).toBeLessThanOrEqual(0)
    const cut = await bar.getByRole('button').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth || e.getBoundingClientRect().right > innerWidth).map((e) => e.textContent))
    expect(cut, `${dim[0]}`).toEqual([])
    await page.context().close()
  }))
})

test('drawing: one finger draws where it is, also zoomed in, and two zoom', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  await toDay(page, f)
  await page.getByRole('toolbar').getByRole('button', { name: 'Add', exact: true }).tap()
  await page.locator('.tb-drawer').getByRole('button', { name: 'Draw' }).tap()
  const doodle = page.getByTestId('spread').locator('[data-type=doodle]')
  // Two fingers first: no line, and the page is larger.
  const b0 = await sheetBox(page)
  await f.down(1, 150, 500); await f.move({ 1: [160, 500] }); await f.down(2, 250, 500); await f.move({ 1: [105, 500], 2: [305, 500] }); await f.up(2); await f.move({ 1: [140, 540] }); await f.up(1)
  await expect(doodle).toHaveCount(0)
  const b = await sheetBox(page)
  expect(b.width / b0.width).toBeGreaterThan(1.9)
  // One finger: a line from (100, 450) to (260, 520), not a page turned nor a view moved.
  await f.drag(100, 450, 260, 520, 16)
  await expect(doodle).toHaveCount(1)
  expect(await sheetBox(page)).toEqual(b)
  await expect(label(page)).toHaveText(/^Page 4 of 8/)
  const d = (await doodle.boundingBox())!, mm = b.width / 203.2
  expect(Math.abs(d.x + d.width / 2 - 180) / mm).toBeLessThan(0.5); expect(Math.abs(d.y + d.height / 2 - 485) / mm).toBeLessThan(0.5)
  await undo(page).tap()
  await expect(doodle).toHaveCount(0)
  await page.context().close()
})

test('a large tablet held sideways has the laptop layout, and all the gestures', async ({ browser }) => {
  const page = await openAt(browser, [1366, 1024]), f = await fingers(page)
  await expect(page.locator('html')).toHaveAttribute('data-size', 'wide')
  const s = (await stage(page).boundingBox())!, mid = [s.x + s.width / 2, s.y + s.height - 60] as const
  const before = (await sheetBox(page))
  for (let i = 0; i < 2; i++) await f.drag(mid[0] + 100, mid[1], mid[0] - 100, mid[1])
  await expect(label(page)).toHaveText(/3\/5$/)
  const [x, y] = await middle(photos(page).first())
  await f.tap(x, y)
  const touch = page.getByRole('toolbar', { name: 'Touch' })
  await expect(touch.getByRole('button', { name: 'Keep shape' })).toBeInViewport({ ratio: 1 })
  expect((await stage(page).boundingBox())!).toEqual(s) // it floats: nothing moved for it
  await f.drag(x, y, x + 60, y + 30)
  const [x1] = await middle(photos(page).first())
  expect(Math.abs(x1 - x - 60)).toBeLessThan(2)
  await pinch(f, s.x + s.width / 2, s.y + s.height / 2, 100, 220)
  expect((await sheetBox(page)).width / before.width).toBeGreaterThan(2)
  for (let i = 0; i < 6; i++) await f.drag(s.x + 150, s.y + 200, s.x + s.width - 40, s.y + 600)
  const p = await sheetBox(page)
  expect(p.x).toBeGreaterThanOrEqual(s.x); expect(p.y).toBeGreaterThanOrEqual(s.y) // the left page's corner can be reached
  await page.context().close()
})

/** Every control seen now that is too small for a finger: under 44 px high, or under 44 wide with only an icon. */
const small = (page: Page) => page.evaluate(() => {
  const out: string[] = []
  const all = document.querySelectorAll<HTMLElement>('button, a[href], select, summary, textarea, input:not([type=hidden]), [role=menuitem], [role=radio]')
  const top = [...Array.from(document.querySelectorAll<HTMLElement>('[role=dialog], [role=alertdialog]'))].at(-1)
  for (const e of Array.from(all)) {
    if (top && !top.contains(e)) continue
    if (e.closest('[data-testid=page]') || (e.matches('a') && e.closest('p'))) continue
    // A box to tick, a slider or a hidden file field is pressed by its label.
    const label = e.matches('input[type=checkbox], input[type=radio], input[type=file], input[type=range]') ? e.closest('label') ?? (e.id ? document.querySelector<HTMLElement>(`label[for="${e.id}"]`) : null) : null
    const r = (label ?? e).getBoundingClientRect()
    if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden') continue
    const name = (e.getAttribute('aria-label') ?? (label ?? e).textContent ?? '').trim().slice(0, 40)
    const icon = e.matches('button') && !e.textContent!.trim()
    if (r.height < 43.5 || (icon && r.width < 43.5)) out.push(`${e.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`)
  }
  return Array.from(new Set(out))
})

for (const dim of [PHONE, [844, 390], [820, 1180]] as Dim[]) {
  test(`every control is big enough for a finger at ${dim.join('x')}`, async ({ browser }) => {
    test.setTimeout(90_000)
    const ctx = await browser.newContext({ viewport: { width: dim[0], height: dim[1] }, hasTouch: true, isMobile: true }), first = await ctx.newPage()
    const found: Record<string, string[]> = {}
    const look = async (p: Page, where: string) => { await p.waitForTimeout(150); const s = await small(p); if (s.length) found[where] = s }
    await first.goto('/'); await look(first, 'Start'); await ctx.close()

    const page = await openAt(browser, dim), phone = dim[0] < 700 || dim[1] < 500
    const goTo = async (step: string) => {
      if (phone) { await page.getByRole('button', { name: /^Step: / }).tap(); await look(page, 'Step menu'); await page.getByRole('menuitem', { name: step }).tap() }
      else await page.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name: step }).tap()
    }
    const bar = (name: string) => page.getByRole('toolbar').getByRole('button', { name, exact: true })
    const close = () => page.keyboard.press('Escape')
    await look(page, 'Edit')
    for (const d of ['Add', 'Stickers', 'Page', 'More']) { await bar(d).tap(); await look(page, d); await close() }
    await bar('Book style').tap(); await look(page, 'Book style'); await close()
    for (const [item, name] of [['Versions', 'Versions'], ['Credits & licences', 'Credits']]) {
      await page.getByRole('button', { name: 'More options' }).tap(); await look(page, 'More options')
      await page.getByRole('menuitem', { name: item }).tap(); await look(page, name); await close()
    }
    for (let i = 0; i < (phone && dim[0] < dim[1] ? 3 : 2); i++) await page.getByRole('button', { name: /^Next (page|spread)$/ }).tap()
    await bar('Page').tap(); await look(page, 'Page of a day'); await page.getByRole('button', { name: /^Delete page/ }).tap(); await look(page, 'Question'); await page.getByRole('button', { name: 'Cancel' }).tap(); await close()
    await bar('Add').tap(); await page.locator('.tb-drawer').getByRole('button', { name: 'QR code' }).tap(); await look(page, 'QR code'); await close()
    await bar('Add').tap(); await page.locator('.tb-drawer').getByRole('button', { name: 'More prompts…' }).tap(); await look(page, 'Prompts'); await close()
    await bar('Add').tap(); await page.locator('.tb-drawer').getByRole('button', { name: 'Draw' }).tap(); await look(page, 'Draw'); await page.getByRole('button', { name: 'Done' }).tap()
    await photos(page).first().tap(); await look(page, 'Selected')
    for (const d of ['Caption', 'Look', 'Crop']) { await bar(d).tap(); await look(page, d) }
    await bar('Replace').tap(); await look(page, 'Photo picker'); await close()
    await bar('Done').tap()
    await goTo('Pick')
    if (phone) for (const s of await page.locator('summary').all()) await s.tap()
    await look(page, 'Pick')
    await page.getByRole('button', { name: 'Put them on a day' }).tap(); await page.getByRole('button', { name: /no date/ }).first().tap(); await look(page, 'Dates')
    await goTo('Crew')
    await page.getByRole('textbox', { name: 'New person name' }).fill('Asha'); await page.getByRole('button', { name: 'Add person' }).tap(); await look(page, 'Crew')
    await page.getByRole('button', { name: 'Choose face' }).tap(); await page.getByRole('button', { name: 'IMG_0001.JPG' }).tap(); await look(page, 'Face'); await close()
    await goTo('Export')
    await page.getByRole('radio', { name: 'Separate cover for a print shop' }).check(); await expect(page.getByTestId('print-issue').first()).toBeVisible(); await look(page, 'Export')
    expect(found).toEqual({})
    await page.context().close()
  })
}

test('why something cannot be used is written where there is no mouse to point with', async ({ browser }) => {
  for (const coarse of [true, false]) {
    const page = coarse ? await openAt(browser, [1366, 1024]) : await (async () => {
      const p = await (await browser.newContext({ viewport: { width: 1366, height: 1024 } })).newPage()
      await p.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
      await p.goto('/')
      const chooser = p.waitForEvent('filechooser')
      await p.getByRole('button', { name: 'Open trip folder' }).click(); await (await chooser).setFiles(TRIP)
      await p.getByRole('button', { name: 'Build book' }).click()
      await expect(p.getByTestId('editor')).toBeVisible()
      return p
    })()
    const says = async (text: string | RegExp) => { const t = page.locator('.tb-why', { hasText: text }).first(); await (coarse ? expect(t).toBeVisible() : expect(t).toBeHidden()) }
    await says('The cover, crew, dedication and back pages stay in the book')
    await says("Go to a day's pages to write about it")
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next spread' }).click()
    await page.getByRole('radio', { name: 'Lined' }).click()
    await says(/^All .* already use this paper/)
    await page.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name: 'Pick' }).click()
    await page.getByTestId('photo-grid').evaluate((g) => { g.scrollTop = g.scrollHeight })
    await says('To link to one, add a QR code')
    await page.context().close()
  }
})

for (const dim of [PHONE, [820, 1180]] as Dim[]) {
  test(`a whole book by finger at ${dim.join('x')}`, async ({ browser }) => {
    test.setTimeout(90_000)
    const page = await openAt(browser, dim), f = await fingers(page), phone = dim[0] < 700
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const s = (await stage(page).boundingBox())!, foot = s.y + s.height - 30, bar = (name: string) => page.getByRole('toolbar').getByRole('button', { name, exact: true })
    const swipe = async () => { await f.drag(s.x + s.width * 0.75, foot, s.x + s.width * 0.25, foot) }
    for (let i = 0; i < (phone ? 3 : 2); i++) await swipe()
    // A photo: moved, made smaller, turned.
    const photo = photos(page).first(), [x, y] = await middle(photo)
    await f.tap(x, y)
    const s0 = await state(page)
    await f.drag(x, y, x + 20, y + 40)
    await dragHandle(page, f, 'se', -40, -40)
    const s1 = await state(page)
    expect(s1.w).toBeLessThan(s0.w); expect(s1.w / s1.h).toBeCloseTo(s0.w / s0.h, 1); expect(s1.y).toBeGreaterThan(s0.y)
    const [cx, cy] = await middle(selected(page)), [hx, hy] = await middle(selected(page).locator('[data-handle="rotate"]')), r = Math.hypot(hx - cx, hy - cy)
    await f.down(1, hx, hy); await f.move({ 1: [cx + r * Math.sin(0.02), cy - r * Math.cos(0.02)] }); await f.up(1)
    const kept = await state(page), id = await selected(page).getAttribute('data-id')
    expect(kept.turn).toBe(0) // settled upright
    await bar('Done').tap()
    // Zoomed in, a line; then a sticker, pulled to a corner.
    await pinch(f, s.x + s.width / 2, s.y + s.height / 2, 100, 200)
    await bar('Add').tap(); await page.locator('.tb-drawer').getByRole('button', { name: 'Draw' }).tap()
    await f.drag(s.x + s.width / 2 + 20, s.y + s.height / 2, s.x + s.width / 2 + 120, s.y + s.height / 2 + 40, 12)
    await page.getByRole('button', { name: 'Done' }).tap()
    await page.getByRole('button', { name: 'Fit' }).tap()
    await expect(page.locator('[data-type=doodle]')).toHaveCount(1)
    await bar('Stickers').tap(); await page.locator('.tb-drawer').getByRole('button', { name: 'Snow-capped mountain' }).tap()
    const [sx, sy] = await middle(selected(page)), p = (await page.getByTestId('page').last().boundingBox())!
    await f.drag(sx, sy, p.x + p.width - 40, p.y + 40)
    const sticker = await state(page)
    expect(sticker.x).toBeGreaterThan(0.6); expect(sticker.y).toBeLessThan(0.2)
    await undo(page).tap(); await page.getByRole('button', { name: 'Redo' }).tap()
    await expect.poll(() => state(page)).toEqual(sticker)
    await bar('Done').tap()
    // The PDF, twice, with looking about in between.
    const pages = Number(await page.getByTestId('editor').getAttribute('data-pages'))
    const goTo = async (step: string) => {
      if (phone) { await page.getByRole('button', { name: /^Step: / }).tap(); await page.getByRole('menuitem', { name: step }).tap() }
      else await page.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name: step }).tap()
    }
    const pdf = async () => {
      const download = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Export PDFs' }).tap()
      return readFileSync(await (await download).path())
    }
    await page.clock.setFixedTime(new Date('2026-12-23T10:00:00'))
    await goTo('Export'); await page.getByRole('radio', { name: /^Screen/ }).check()
    const one = await pdf()
    expect((await PDFDocument.load(one)).getPageCount()).toBe(pages)
    await goTo('Edit')
    await pinch(f, s.x + s.width / 2, s.y + s.height / 2, 100, 250); await f.drag(s.x + 100, foot, s.x + 200, foot - 100)
    await page.getByRole('button', { name: 'Fit' }).tap()
    await photos(page).first().tap(); await swipe()
    await goTo('Export')
    expect((await pdf()).equals(one)).toBe(true)
    // And the photo is where it was left.
    await goTo('Edit')
    const el = page.locator(`[data-testid=el][data-id="${id}"]`)
    for (let i = 0; i < 3 && !(await el.count()); i++) await page.getByRole('button', { name: /^Previous (page|spread)$/ }).tap()
    await el.tap()
    expect(await state(page)).toEqual(kept)
    expect(errors).toEqual([])
    await page.context().close()
  })
}

test('a tap selects and does nothing else, though a bar comes up under the finger', async ({ browser }) => {
  const page = await openAt(browser, [1366, 1024]), f = await fingers(page)
  await page.getByRole('button', { name: 'Snow-capped mountain' }).tap()
  const s = (await stage(page).boundingBox())!, sticker = selected(page), id = await sticker.getAttribute('data-id')
  await f.tap(...await middle(sticker))
  await page.getByRole('button', { name: 'Zoom in' }).tap(); await page.getByRole('button', { name: 'Zoom in' }).tap()
  const n = await page.getByTestId('spread').getByTestId('el').count()
  // Where each of the bar's buttons will be: the sticker is pulled there, let go of, and tapped.
  for (const name of ['Delete', 'Done']) {
    const el = page.locator(`[data-testid=el][data-id="${id}"]`), [bx, by] = await middle(page.getByRole('toolbar', { name: 'Touch' }).getByRole('button', { name }))
    const [x, y] = await middle(el)
    await f.drag(x, y, bx, by - 40); await f.drag(bx, by - 40, bx, by - 40 + 12)
    await page.getByRole('toolbar', { name: 'Touch' }).getByRole('button', { name: 'Done' }).tap()
    await expect(selected(page)).toHaveCount(0)
    await page.waitForTimeout(400) // no double tap
    const b = (await el.boundingBox())!
    expect(b.y + b.height, 'the sticker lies where the bar comes').toBeGreaterThan(by - 14)
    await f.tap(bx, Math.min(by, b.y + b.height - 4))
    await page.waitForTimeout(400)
    await expect(sticker, name).toHaveAttribute('data-id', id!)
    await expect(page.getByTestId('spread').getByTestId('el'), name).toHaveCount(n)
  }
  expect(s.width).toBeGreaterThan(0)
  await page.context().close()
})

test('words typed on the page are kept when a swipe turns it', async ({ browser }) => {
  const page = await openAt(browser, [1366, 1024]), f = await fingers(page)
  const s = (await stage(page).boundingBox())!, foot = s.y + s.height - 100
  await page.getByRole('button', { name: 'Add text' }).tap()
  await page.getByRole('toolbar', { name: 'Editor' }).waitFor()
  const [x, y] = await middle(selected(page)), id = await selected(page).getAttribute('data-id')
  await f.tap(x, y)
  await page.getByRole('toolbar', { name: 'Touch' }).getByRole('button', { name: 'Edit text' }).tap()
  await page.keyboard.press('Control+a'); await page.keyboard.type('My long memory')
  await f.drag(s.x + 500, foot, s.x + 200, foot)
  await expect(label(page)).toHaveText(/2\/5$/)
  await f.drag(s.x + 200, foot, s.x + 500, foot)
  await expect(page.locator(`[data-id="${id}"]`)).toContainText('My long memory')
  await page.context().close()
})

test('a page is swiped though something on it reaches over the edge, or two fingers rested on it', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  await toDay(page, f)
  const photo = photos(page).first(), [x, y] = await middle(photo), p = await sheetBox(page)
  await f.tap(x, y); await f.drag(x, y, p.x + p.width - 5, y)
  await f.drag(200, 720, 60, 720) // still selected, its handles over the edge
  await expect(label(page)).toHaveText(/^Page 5 of 8/)
  await f.drag(100, 720, 260, 720)
  await expect(label(page)).toHaveText(/^Page 4 of 8/)
  await f.drag(200, 720, 60, 720)
  await expect(label(page)).toHaveText(/^Page 5 of 8/)
  await pinch(f, 200, 700, 200, 207)
  await expect(page.getByRole('button', { name: 'Fit' })).toHaveCount(0)
  await f.drag(100, 720, 260, 720)
  await expect(label(page)).toHaveText(/^Page 4 of 8/)
  await page.context().close()
})

test('an interrupted pinch, and one during a turn of the device, leave the page fitted', async ({ browser }) => {
  const page = await openAt(browser, PHONE), f = await fingers(page)
  const cdp = await page.context().newCDPSession(page)
  const one = { id: 1, x: 150, y: 400 }, two = { id: 2, x: 250, y: 400 }
  const send = (type: string, touchPoints: object[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: touchPoints as never })
  const b = await sheetBox(page)
  await send('touchStart', [one]); await send('touchStart', [one, two]); await send('touchMove', [{ ...one, x: 80 }, { ...two, x: 320 }])
  await send('touchCancel', [])
  await expect.poll(() => sheetBox(page)).toEqual(b)
  await expect(page.getByRole('button', { name: 'Fit' })).toHaveCount(0)
  await f.down(1, 150, 300); await f.down(2, 250, 300); await f.move({ 1: [80, 300], 2: [320, 300] })
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(page.locator('html')).toHaveAttribute('data-sideways', '')
  await f.up(1); await f.up(2)
  await expect(page.getByRole('button', { name: 'Fit' })).toHaveCount(0)
  await page.context().close()
})

test('zoomed in where scrollbars take room, the page stands still', async ({ playwright, baseURL }) => {
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, hasTouch: true, baseURL })).newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click(); await (await chooser).setFiles(TRIP)
  await page.getByRole('button', { name: 'Build book' }).click(); await page.getByRole('button', { name: 'Close this message' }).click()
  const f = await fingers(page), s = (await stage(page).boundingBox())!, x = s.x + s.width / 2, y = s.y + s.height / 2
  for (const by of [150, 158, 160, 162, 164, 166, 170, 180]) {
    await pinch(f, x, y, 100, by)
    const widths = await page.evaluate(async () => {
      const out = new Set<number>()
      for (let i = 0; i < 15; i++) { await new Promise(requestAnimationFrame); if (i > 4) out.add(document.querySelector('[data-testid=page]')!.getBoundingClientRect().width) }
      return Array.from(out)
    })
    expect(widths, `${by}%`).toHaveLength(1)
    await page.getByRole('button', { name: 'Fit' }).tap()
  }
  await browser.close()
})
