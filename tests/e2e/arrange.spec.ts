// Lining up, ordering, selecting several and copying in a real browser: by mouse, keys and finger.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newBook, type Book, type Element, type Page as BookPage } from '../../src/core/model'
import { toJson } from '../../src/core/serialize'
import { writeChatTrip } from '../fixtures/chat-trip'
import { small, sticksOut } from './controls'

const SHOT = 'DSC_0001.JPG'
const photo = (id: string, x: number, y: number, w = 60, h = 45, rotation = 0): Element => ({ id, type: 'photo', photoId: SHOT, box: { x, y, w, h }, rotation, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', caption: 'Lunch' })
const words = (id: string, x: number, y: number): Element => ({ id, type: 'text', text: 'By the lake', font: 'kalam', sizePt: 16, color: '#222222', align: 'left', box: { x, y, w: 50, h: 10 }, rotation: 0 })
const sticker = (id: string, x: number, y: number): Element => ({ id, type: 'sticker', stickerId: 'tw:1f3d4', box: { x, y, w: 24, h: 24 }, rotation: 0 })
const pg = (id: string, kind: BookPage['kind'], elements: Element[] = [], day?: number): BookPage => ({ id, kind, background: 'lined', elements, ...(day ? { day } : {}) })
const A = [photo('p', 30, 30), words('w', 34, 95), sticker('s', 130, 121)]

/** Opens a saved book at pages 4 (a, with `on`) and 5 (b, empty). */
async function openAt(browser: Browser, dir: string, [width, height]: readonly [number, number], on: Element[] = A, dark = false): Promise<Page> {
  await writeChatTrip(dir, 0)
  const book: Book = { ...newBook('Lake', 'A'), photos: [{ id: SHOT, relPath: SHOT, size: readFileSync(join(dir, SHOT)).length, takenAt: null }], picks: [SHOT],
    pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg('a', 'content', on, 1), pg('b', 'content', [], 1), pg('c', 'content', [], 1), pg('n', 'notes'), pg('back', 'back')] }
  writeFileSync(join(dir, 'travelbook.json'), toJson(book))
  const touch = width < 1200
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, colorScheme: dark ? 'dark' : 'light' }), page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await page.getByRole('button', { name: /^Continue where/ }).click()
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 })
  const shown = page.locator('[data-page-id="a"]')
  for (let i = 0; i < 4 && !(await shown.count()); i++) await page.getByRole('button', { name: /^Next (page|spread)$/ }).click()
  await expect(shown).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  // Just opened, the page is still fitted to its room, as it was before there was anything to line up: a press aimed before that would miss.
  await page.evaluate(() => new Promise<void>((done) => {
    let was = '', still = 0
    const see = () => {
      const b = document.querySelector('[data-page-id="a"]')!.getBoundingClientRect(), now = `${b.x} ${b.y} ${b.width}`
      still = now === was ? still + 1 : 0; was = now
      if (still < 15) requestAnimationFrame(see); else done()
    }
    see()
  }))
  return page
}
const el = (page: Page, id: string) => page.locator(`[data-testid=el][data-id="${id}"]`)
const box = async (page: Page, id: string) => (await el(page, id).boundingBox())!
const middle = async (page: Page, id: string): Promise<[number, number]> => { const b = await box(page, id); return [b.x + b.width / 2, b.y + b.height / 2] }
const selected = (page: Page) => page.locator('[data-testid=el][data-selected]')
const said = (page: Page) => page.getByTestId('editor-said')
const pageEl = (page: Page, id: string) => page.locator(`[data-page-id="${id}"]`)
/** px of the screen for a mm of the page. */
const perMm = async (page: Page) => (await box(page, 's')).width / 24

test('the mouse: things catch while they are dragged, and Ctrl lets them go freely', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1440, 900]), k = await perMm(page)
  const [x, y] = await middle(page, 'w'), left = (await box(page, 'p')).x
  await page.mouse.move(x, y); await page.mouse.down()
  await page.mouse.move(x - 4 * k + 2, y + 7 * k, { steps: 6 }) // 2 px beside the photo's side
  await expect(page.locator('.tb-marks__line').first()).toBeVisible()
  expect((await box(page, 'w')).x).toBeCloseTo(left, 1)
  await page.keyboard.down('Control')
  await page.mouse.move(x - 4 * k + 5, y + 7 * k)
  await expect(page.locator('.tb-marks__line')).toHaveCount(0)
  expect((await box(page, 'w')).x).toBeCloseTo(left + 5, 1)
  await page.keyboard.up('Control')
  await page.mouse.move(x - 4 * k + 2, y + 7 * k); await page.mouse.up()
  expect((await box(page, 'w')).x).toBeCloseTo(left, 1)
  await page.keyboard.press('ArrowRight')
  expect((await box(page, 'w')).x).toBeCloseTo(left + k, 1)
  await page.context().close()
})

test('the mouse: a box, a drag of all, then a copy on the other page, kept while another screen is shown', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1440, 900]), k = await perMm(page), errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const a = (await pageEl(page, 'a').boundingBox())!
  await page.mouse.move(a.x + 20 * k, a.y + 110 * k); await page.mouse.down()
  await page.mouse.move(a.x + 60 * k, a.y + 60 * k, { steps: 5 })
  await expect(page.locator('.tb-marks__lasso')).toBeVisible()
  await page.mouse.up()
  await expect(selected(page)).toHaveCount(2)
  await expect(said(page)).toHaveText('2 selected')
  const before = [await box(page, 'p'), await box(page, 'w')], [x, y] = await middle(page, 'p')
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 37, y + 21, { steps: 5 }); await page.mouse.up()
  const after = [await box(page, 'p'), await box(page, 'w')]
  expect(after[0].x - before[0].x).toBeGreaterThan(28)
  expect(after[1].x - before[1].x).toBeCloseTo(after[0].x - before[0].x, 1); expect(after[1].y - before[1].y).toBeCloseTo(after[0].y - before[0].y, 1)
  await page.keyboard.press('Control+c')
  await expect(said(page)).toHaveText('2 items copied')
  const steps = page.getByRole('navigation', { name: 'Book steps' })
  await steps.getByRole('button', { name: 'Pick' }).click(); await steps.getByRole('button', { name: 'Edit' }).click()
  await pageEl(page, 'b').click({ position: { x: 200, y: 200 } })
  await page.keyboard.press('Control+v')
  await expect(pageEl(page, 'b').getByTestId('el')).toHaveCount(2)
  await expect(pageEl(page, 'b').getByTestId('photo-img')).toBeVisible()
  await expect(said(page)).toHaveText('2 items pasted on page 5')
  await page.keyboard.press('Control+z')
  await expect(pageEl(page, 'b').getByTestId('el')).toHaveCount(0)
  expect(errors).toEqual([])
  await page.context().close()
})

test('a selected thing is seen behind what covers it, and can still be taken by its handles and its middle', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1440, 900], [photo('p', 40, 40, 70, 60, 20), sticker('s', 60, 55)])
  const [x, y] = await middle(page, 's'), b = await box(page, 'p'), [x0] = await middle(page, 'p')
  await page.mouse.click(b.x + b.width * 0.75, b.y + b.height * 0.6)
  await expect(el(page, 'p')).toHaveAttribute('data-selected', 'true')
  if (process.env.ARRANGE_SHOTS) await page.screenshot({ path: join(process.env.ARRANGE_SHOTS, 'behind.png') })
  expect(await page.evaluate(() => { const at = (id: string) => document.querySelector<HTMLElement>(`[data-id="${id}"]`)!; return at('p').style.zIndex + at('s').style.zIndex })).toBe('')
  // By its middle, where the sticker lies over it.
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 90, y + 50, { steps: 5 }); await page.mouse.up()
  expect(Math.abs((await middle(page, 'p'))[0] - x0 - 90)).toBeLessThan(8)
  const h = (await el(page, 'p').locator('[data-handle=rotate]').boundingBox())!
  await page.mouse.move(h.x + 7, h.y + 7); await page.mouse.down(); await page.mouse.move(h.x + 80, h.y + 30, { steps: 5 }); await page.mouse.up()
  const turned = await el(page, 'p').evaluate((e) => (e as HTMLElement).innerHTML.match(/rotate\(([\d.]+)deg/)?.[1] ?? (e as HTMLElement).style.transform)
  expect(turned).not.toBe('20')
  await page.context().close()
})

// The words and the sticker lie on the photo, which is chosen first.
const ON_IT = [photo('p', 30, 30, 120, 90, 6), words('w', 50, 60), sticker('s', 110, 50)]
const freePart = async (page: Page): Promise<[number, number]> => { const [x, y] = await middle(page, 'p'), k = await perMm(page); return [x - 10 * k, y + 20 * k] }

test('the mouse: what lies on a selected photo is added to it, and is what a press takes', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1440, 900], ON_IT)
  for (const key of ['Shift', 'Control']) {
    await page.mouse.click(...(await freePart(page)))
    await expect(selected(page)).toHaveCount(1)
    await page.keyboard.down(key)
    await page.mouse.click(...(await middle(page, 'w'))); await expect(selected(page)).toHaveCount(2)
    await page.mouse.click(...(await middle(page, 's'))); await expect(selected(page)).toHaveCount(3)
    await page.mouse.click(...(await middle(page, 'w'))); await expect(selected(page)).toHaveCount(2)
    await expect(el(page, 'w')).not.toHaveAttribute('data-selected', 'true')
    await page.mouse.click(...(await freePart(page))); await expect(el(page, 'p')).not.toHaveAttribute('data-selected', 'true')
    await page.keyboard.up(key)
    await page.keyboard.press('Escape')
  }
  // With several selected a plain click takes what is seen there.
  await page.mouse.click(...(await freePart(page)))
  await page.keyboard.down('Shift'); await page.mouse.click(...(await middle(page, 's'))); await page.keyboard.up('Shift')
  await page.mouse.click(...(await middle(page, 'w')))
  await expect(selected(page)).toHaveCount(1); await expect(el(page, 'w')).toHaveAttribute('data-selected', 'true')
  await page.context().close()
})

test('the mouse: a drag with Ctrl or Shift of what lies on a selected photo moves that alone', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1440, 900], ON_IT)
  for (const key of ['Control', 'Shift']) {
    await page.mouse.click(...(await freePart(page)))
    const seen = async () => (await el(page, 'p').getByTestId('el-clip').boundingBox())!
    const p = await seen(), s = await box(page, 's'), [x, y] = await middle(page, 's')
    await page.keyboard.down(key)
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 17, y - 33, { steps: 6 }); await page.mouse.up()
    await page.keyboard.up(key)
    const s1 = await box(page, 's'), p1 = await seen()
    expect(s1.x - s.x).toBeCloseTo(17, 0); expect(s1.y - s.y).toBeCloseTo(-33, 0)
    expect(Math.abs(p1.x - p.x) + Math.abs(p1.y - p.y)).toBeLessThan(0.1)
    await expect(selected(page)).toHaveCount(1); await expect(el(page, 's')).toHaveAttribute('data-selected', 'true')
  }
  await page.context().close()
})

test('by finger: with Select several, what lies on a selected photo is added to it', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [390, 844], ON_IT), bar = page.getByRole('toolbar')
  await page.touchscreen.tap(...(await freePart(page)))
  await expect(selected(page)).toHaveCount(1)
  await bar.getByRole('button', { name: 'Arrange' }).tap()
  await page.getByRole('button', { name: 'Select several' }).tap()
  await page.touchscreen.tap(...(await middle(page, 'w'))); await expect(selected(page)).toHaveCount(2)
  await page.touchscreen.tap(...(await middle(page, 's'))); await expect(selected(page)).toHaveCount(3)
  await page.touchscreen.tap(...(await middle(page, 'w'))); await expect(selected(page)).toHaveCount(2)
  await page.context().close()
})

test('the browser\'s marked words don\'t stand in for the selected things', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1440, 900])
  const bar = page.getByRole('toolbar', { name: 'Editor' })
  await bar.getByRole('button', { name: 'Draw' }).click()
  await page.keyboard.press('Control+a')
  expect(await page.evaluate(() => String(getSelection()).length)).toBeGreaterThan(100)
  await page.keyboard.press('Escape')
  await page.mouse.click(...(await middle(page, 's')))
  await page.keyboard.press('Control+c')
  await expect(said(page)).toHaveText('1 item copied')
  await page.context().close()
})

test('nor do those marked in a dialog while a photo is selected', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1440, 900])
  await page.mouse.click(...(await middle(page, 'p')))
  await page.getByRole('button', { name: 'Replace photo' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Control+a')
  expect(await page.evaluate(() => String(getSelection()).length)).toBeGreaterThan(100)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Control+c')
  await expect(said(page)).toHaveText('1 item copied')
  await page.context().close()
})

test('the keyboard keeps its place on a phone and a tablet when what it was on goes', async ({ browser }, info) => {
  for (const [n, size] of ([[390, 844], [820, 1180]] as const).entries()) {
    const page = await openAt(browser, info.outputPath(`trip${n}`), size), focused = () => page.evaluate(() => document.activeElement?.closest('.tb-bar') ? document.activeElement.textContent : document.activeElement?.tagName)
    await el(page, 'p').focus(); await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Arrange' }).focus(); await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Cut' }).focus(); await page.keyboard.press('Enter')
    await expect(selected(page)).toHaveCount(0)
    await expect.poll(focused, `${size} cut`).toMatch(/Add/)
    await page.getByRole('toolbar').getByRole('button', { name: 'Page', exact: true }).click()
    await page.getByRole('button', { name: 'Select several' }).click()
    for (const what of ['delete', 'cut']) {
      await page.getByRole('button', { name: 'Select all' }).click()
      if (what === 'delete') { await page.getByRole('button', { name: 'Delete' }).focus(); await page.keyboard.press('Enter') }
      else { await page.getByRole('button', { name: 'Arrange' }).focus(); await page.keyboard.press('Enter'); await page.getByRole('button', { name: 'Cut' }).focus(); await page.keyboard.press('Enter') }
      await expect(selected(page)).toHaveCount(0)
      await expect.poll(focused, `${size} several, ${what}`).toBe('All')
      await page.keyboard.press('Control+z')
    }
    await page.context().close()
  }
})

test('Delete and Done are whole and in one place beside a photo chosen by finger, on a phone held sideways', async ({ browser }, info) => {
  for (const [n, size] of ([[844, 390], [667, 375], [896, 414], [740, 360]] as const).entries()) for (const dark of n ? [false] : [false, true]) {
    const page = await openAt(browser, info.outputPath(`trip${n}${dark}`), size, A, dark), bar = page.getByRole('toolbar', { name: 'Selected' })
    const foot = () => Promise.all(['Delete', 'Done'].map((name) => bar.getByRole('button', { name }).boundingBox()))
    await page.touchscreen.tap(...(await middle(page, 's')))
    await expect(el(page, 's')).toHaveAttribute('data-selected', 'true')
    const beside = await foot()
    await page.touchscreen.tap(...(await middle(page, 'p')))
    await expect(bar.getByRole('button', { name: 'Keep shape' })).toBeAttached()
    if (process.env.ARRANGE_SHOTS) await page.screenshot({ path: join(process.env.ARRANGE_SHOTS, `finger-${size.join('x')}-${dark ? 'dark' : 'light'}.png`) })
    for (const name of ['Delete', 'Done']) await expect(bar.getByRole('button', { name }), `${size} ${name}`).toBeInViewport({ ratio: 1 })
    expect(await foot(), `${size}`).toEqual(beside)
    expect(await small(page), `${size}`).toEqual([])
    // All the others can be come to.
    for (const name of ['Caption', 'Replace', 'Look', 'Crop', 'Arrange', 'Keep shape']) {
      const b = bar.getByRole('button', { name }); await b.scrollIntoViewIfNeeded()
      await expect(b, `${size} ${name}`).toBeInViewport({ ratio: 0.99 })
      const [x, y] = await b.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.bottom - 6] })
      expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('button')?.textContent, [x, y]), `${size} ${name}`).toBe(await b.textContent())
    }
    await page.touchscreen.tap(...(await bar.getByRole('button', { name: 'Done' }).evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] as [number, number] })))
    await expect(selected(page)).toHaveCount(0); await expect(pageEl(page, 'a').getByTestId('el')).toHaveCount(3)
    await page.context().close()
  }
})

test('on a phone held sideways the bar shows that there is more to scroll to', async ({ browser }, info) => {
  test.setTimeout(120_000)
  for (const [n, size] of ([[667, 375], [568, 320], [640, 360], [740, 360], [844, 390], [932, 430], [390, 844], [320, 568], [820, 1180]] as const).entries()) for (const dark of n < 2 || size[0] < 400 ? [false, true] : [false]) {
    const page = await openAt(browser, info.outputPath(`trip${n}${dark}`), size, A, dark), bar = page.getByRole('toolbar', { name: 'Selected' }), more = page.getByTestId('more-below')
    const shot = async (what: string) => { if (process.env.ARRANGE_SHOTS) await page.screenshot({ path: join(process.env.ARRANGE_SHOTS, `more-${what}-${size.join('x')}-${dark ? 'dark' : 'light'}.png`) }) }
    await page.touchscreen.tap(...(await middle(page, 'p')))
    const shape = bar.getByRole('button', { name: 'Keep shape' })
    await expect(shape).toBeAttached()
    const [room, all] = await bar.evaluate((e) => [e.clientHeight, e.scrollHeight])
    if (all > room + 1) {
      await expect(more, `${size}`).toBeVisible()
      await expect(more, `${size}`).toBeInViewport({ ratio: 0.99 })
      // It lies in the bar, on the line above Delete, covers no word and takes no press.
      const m = (await more.boundingBox())!, d = (await bar.getByRole('button', { name: 'Delete' }).boundingBox())!, b = (await bar.boundingBox())!
      expect(m.x).toBeGreaterThanOrEqual(b.x); expect(m.x + m.width).toBeLessThanOrEqual(b.x + b.width)
      expect(Math.abs(m.y + m.height / 2 - d.y), `${size}`).toBeLessThan(3)
      const words = await bar.evaluate((e) => Array.from(e.querySelectorAll('.tb-bar__btn')).map((x) => [x.textContent, x.querySelector('span')!.getBoundingClientRect(), x.querySelector('svg')!.getBoundingClientRect()] as const).map(([t, w, i]) => [t, w.bottom, i.top] as const))
      if (size[0] === 667) expect(words.find(([t]) => t === 'Arrange')![1]).toBeLessThanOrEqual(m.y + 1.5)
      expect(words.find(([t]) => t === 'Delete')![2]).toBeGreaterThanOrEqual(m.y + m.height - 1)
      expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('button'), [m.x + m.width / 2, m.y + m.height / 2])).toBe(true)
      expect(await small(page), `${size}`).toEqual([])
      await shot('start')
    } else await expect(more, `${size}`).toHaveCount(0)
    await bar.evaluate((e) => e.scrollTo(0, e.scrollHeight))
    await expect(more, `${size}, at the end`).toHaveCount(0)
    await expect(shape, `${size}`).toBeInViewport({ ratio: 0.99 })
    await shot('end')
    if (size[0] === 667) {
      expect(all).toBeGreaterThan(room + 1)
      await page.setViewportSize({ width: 375, height: 667 }); await expect(more).toHaveCount(0)
      await page.setViewportSize({ width: 667, height: 375 }); await bar.evaluate((e) => e.scrollTo(0, 0)); await expect(more).toBeVisible()
    }
    await page.context().close()
  }
})

test('a finger on Done after the mouse chose a photo lets it go and deletes nothing', async ({ browser }, info) => {
  for (const [n, size] of ([[844, 390], [667, 375], [740, 360], [390, 844], [320, 568], [820, 1180], [1024, 768], [1180, 820]] as const).entries()) {
    const page = await openAt(browser, info.outputPath(`trip${n}`), size), done = page.getByRole('toolbar', { name: 'Selected' }).getByRole('button', { name: 'Done' })
    await page.mouse.click(...(await middle(page, 'p')))
    await expect(el(page, 'p')).toHaveAttribute('data-selected', 'true')
    const b = (await done.boundingBox())!
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    await expect(selected(page), `${size}`).toHaveCount(0)
    await expect(pageEl(page, 'a').getByTestId('el'), `${size}`).toHaveCount(3)
    await page.context().close()
  }
})

test('the count is whole in the side bar', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [844, 390], Array.from({ length: 120 }, (_, i) => sticker(i ? `s${i}` : 's', 20 + (i % 12) * 12, 20 + Math.floor(i / 12) * 12)))
  await page.touchscreen.tap(...(await middle(page, 's')))
  await page.keyboard.press('Control+a')
  await expect(selected(page)).toHaveCount(120)
  const [text, bar] = await page.locator('.tb-bar__count').evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return [r.getBoundingClientRect(), e.closest('.tb-bar')!.getBoundingClientRect()].map((b) => [b.left, b.right]) })
  expect(text[0]).toBeGreaterThanOrEqual(bar[0]); expect(text[1]).toBeLessThanOrEqual(bar[1])
  if (process.env.ARRANGE_SHOTS) await page.screenshot({ path: join(process.env.ARRANGE_SHOTS, 'count.png') })
  await page.context().close()
})

test('the pages stay where they are when the print view comes on, on the usual laptops', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [1366, 768]), tops: Record<string, number[]> = {}
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')
  for (const width of [1200, 1280, 1320, 1366, 1440]) {
    await page.setViewportSize({ width, height: 768 })
    const top = async () => (await page.locator('.tb-editor__stage').boundingBox())!.y, print = page.getByRole('button', { name: 'How it will print' })
    const off = await top(); await print.click(); const on = await top()
    if (process.env.ARRANGE_SHOTS) await page.screenshot({ path: join(process.env.ARRANGE_SHOTS, `print-${width}.png`) })
    await print.click()
    tops[width] = [off, on]
  }
  for (const width of [1280, 1320, 1366, 1440]) expect(tops[width][1], `${width}`).toBe(tops[width][0])
  // Narrower they moved before too, by a row's 21.4 px.
  expect(tops[1200][1] - tops[1200][0]).toBeLessThan(22)
  await page.context().close()
})

test('a flat thing beside a photo is made longer evenly, by mouse and by finger', async ({ browser }, info) => {
  const flat = (type: 'doodle' | 'tape'): Element => ({ id: 'f', type, rotation: 0, box: { x: 30, y: 21, w: 60, h: 6 }, ...(type === 'doodle' ? { strokes: [{ color: '#222222', width: 0.02, pts: [0, 0.5, 1, 0.5] }] } : { color: '#f4d03f' }) } as Element)
  for (const [n, size] of ([[1440, 900], [390, 844]] as const).entries()) {
    const page = await openAt(browser, info.outputPath(`trip${n}`), size, [photo('p', 30, 30, 120, 90), flat(n ? 'tape' : 'doodle'), sticker('s', 150, 150)])
    if (n) await page.touchscreen.tap(...(await middle(page, 'f'))); else await page.mouse.click(...(await middle(page, 'f')))
    const h = (await el(page, 'f').locator('[data-handle=se]').boundingBox())!, x = h.x + h.width / 2, y = h.y + h.height / 2, w = (await box(page, 'f')).width
    const cdp = await page.context().newCDPSession(page), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: at, y }] })
    if (n) await touch('touchStart', x); else { await page.mouse.move(x, y); await page.mouse.down() }
    for (let d = 4; d <= 60; d += 4) {
      if (n) await touch('touchMove', x + d); else await page.mouse.move(x + d, y)
      expect(Math.abs((await box(page, 'f')).width - w - d), `${size} ${d}`).toBeLessThanOrEqual(8)
    }
    if (n) await touch('touchEnd'); else await page.mouse.up()
    await page.context().close()
  }
})

test('by finger: Select several, taps, a drag of all, and a copy from the bar', async ({ browser }, info) => {
  const page = await openAt(browser, info.outputPath('trip'), [390, 844]), bar = page.getByRole('toolbar')
  await bar.getByRole('button', { name: 'Page', exact: true }).tap()
  await page.getByRole('button', { name: 'Select several' }).tap()
  await expect(said(page)).toHaveText('Tap things to select them')
  for (const id of ['p', 'w']) await page.touchscreen.tap(...(await middle(page, id)))
  await expect(selected(page)).toHaveCount(2)
  const b = (await pageEl(page, 'a').boundingBox())!
  await page.touchscreen.tap(b.x + b.width * 0.8, b.y + 30)
  await expect(selected(page)).toHaveCount(2)
  const cdp = await page.context().newCDPSession(page), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: [number, number]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
  const [x, y] = await middle(page, 'p'), w = await box(page, 'w')
  await touch('touchStart', [x, y]); for (let i = 1; i <= 8; i++) await touch('touchMove', [x + 5 * i, y + 4 * i]); await touch('touchEnd')
  expect(Math.abs((await box(page, 'w')).x - w.x - 40)).toBeLessThan(9)
  await expect(selected(page)).toHaveCount(2)
  await bar.getByRole('button', { name: 'Duplicate' }).tap()
  await expect(pageEl(page, 'a').getByTestId('el')).toHaveCount(5)
  await bar.getByRole('button', { name: 'Done' }).tap()
  await expect(selected(page)).toHaveCount(0)
  await page.context().close()
})

for (const dim of [[320, 568], [390, 844], [844, 390], [820, 1180], [1440, 900]] as const) for (const dark of [false, true]) {
  test(`everything fits and can be pressed at ${dim.join('x')}, ${dark ? 'dark' : 'light'}`, async ({ browser }, info) => {
    const page = await openAt(browser, info.outputPath('trip'), dim, A, dark), compact = dim[0] < 1200
    const shots = process.env.ARRANGE_SHOTS
    const held = async (what: string) => {
      await page.waitForTimeout(250)
      if (shots) await page.screenshot({ path: join(shots, `${dim.join('x')}-${dark ? 'dark' : 'light'}-${what}.png`) })
      expect(await sticksOut(page), what).toBeLessThanOrEqual(0)
      if (compact) expect(await small(page), what).toEqual([])
      // On a phone held sideways only Delete and Done are always in view; the others scroll.
      if (compact) for (const b of await page.getByRole('toolbar', { name: 'Selected' }).getByRole('button', dim[1] < 500 ? { name: /^(Delete|Done)$/ } : {}).all()) await expect(b, what).toBeInViewport({ ratio: 1 })
    }
    await page.mouse.click(...(await middle(page, 'p')))
    if (compact) { await page.touchscreen.tap(...(await middle(page, 'p'))); await page.getByRole('button', { name: 'Arrange' }).tap() }
    const copy = page.getByRole('button', { name: 'Copy', exact: true })
    await (compact ? copy.tap() : copy.click())
    await held('one')
    await page.keyboard.press('Escape')
    if (compact) await page.getByRole('toolbar').getByRole('button', { name: 'Done' }).tap()
    await page.keyboard.press('Control+a')
    await expect(selected(page)).toHaveCount(3)
    await held('several')
    if (compact) { await page.getByRole('button', { name: 'Arrange' }).tap(); await held('arrange') }
    else await page.getByRole('button', { name: 'Line up on the left' }).click()
    if (compact) await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(selected(page)).toHaveCount(0)
    if (compact) { await page.getByRole('toolbar').getByRole('button', { name: 'Add' }).tap(); await expect(page.locator('.tb-drawer').getByRole('button', { name: 'Paste', exact: true })).toBeVisible(); await held('add') }
    else await held('none')
    await page.context().close()
  })
}
