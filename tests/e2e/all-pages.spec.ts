// The view of all pages, in a real browser: by mouse, keys and finger, with a panorama that has to stay whole, and what
// comes out in the PDF after it.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { newBook, type Book, type Element, type Page as BookPage } from '../../src/core/model'
import { toJson } from '../../src/core/serialize'
import { writeChatTrip } from '../fixtures/chat-trip'
import { small, sticksOut } from './controls'

const photo = (id: string, photoId: string, half?: 'left' | 'right'): Element => ({
  id, type: 'photo', photoId, box: half ? { x: half === 'left' ? 10 : 0, y: 40, w: 200, h: 130 } : { x: 40, y: 50, w: 120, h: 90 }, rotation: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'none',
  ...(half ? { panorama: { id: 'P', half } } : {}),
})
const page_ = (id: string, kind: BookPage['kind'], elements: Element[] = [], day?: number): BookPage => ({ id, kind, background: 'lined', elements, ...(day ? { day } : {}) })

/** A trip of three days in a folder with its saved book: pages a, b (day 1), a panorama l and r (day 2), c and d (day 3), and more of day 3 up to `count` pages. */
async function openBook(browser: Browser, dir: string, [width, height]: readonly [number, number], count = 12): Promise<Page> {
  await writeChatTrip(dir, 0)
  const shot = (n: number) => `DSC_000${n}.JPG`
  const book: Book = {
    ...newBook('Three days', 'A'), photos: [1, 2, 3, 4, 5].map((n) => ({ id: shot(n), relPath: shot(n), size: readFileSync(join(dir, shot(n))).length, takenAt: null })), picks: [1, 2, 3, 4, 5].map(shot),
    pages: [page_('cover', 'cover'), page_('crew', 'crew'), page_('ded', 'dedication'), page_('a', 'content', [photo('ea', shot(1))], 1), page_('b', 'content', [photo('eb', shot(2))], 1),
      page_('l', 'content', [photo('el', shot(3), 'left')], 2), page_('r', 'content', [photo('er', shot(3), 'right')], 2), page_('c', 'content', [photo('ec', shot(4))], 3), page_('d', 'content', [photo('ed', shot(5))], 3),
      ...Array.from({ length: count - 12 }, (_, i) => page_(`x${i}`, 'content', [1, 2, 3].map((n) => photo(`x${i}-${n}`, shot(((i + n) % 5) + 1))), 3)),
      page_('n1', 'notes'), page_('n2', 'notes'), page_('back', 'back')],
  }
  writeFileSync(join(dir, 'travelbook.json'), toJson(book))
  const touch = width < 1200
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await page.getByRole('button', { name: /^Continue where/ }).click()
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 })
  return page
}
async function openAll(page: Page): Promise<Locator> {
  const editor = page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name: 'Page', exact: true })
  if (await editor.count()) await editor.click()
  await page.getByRole('button', { name: 'All pages' }).click()
  const view = page.getByTestId('pages-view')
  await expect(view).toBeVisible()
  await expect(view.getByTestId('small-page').first()).toBeVisible()
  return view
}
/** The pages by id; those the book added itself as '-'. */
const order = (view: Locator) => view.locator('.tb-pages__tile').evaluateAll((all) => all.map((e) => (e.getAttribute('data-page')!.length > 8 ? '-' : e.getAttribute('data-page'))).join(' '))
const START = 'cover crew ded a b l r c d n1 n2 back'
const go = (view: Locator, id: string) => view.locator(`[data-page="${id}"] > .tb-pages__go`)
const at = async (l: Locator, dx: number): Promise<[number, number]> => { const b = (await l.boundingBox())!; return [b.x + b.width * dx, b.y + b.height / 2] }
const said = (page: Page) => page.getByTestId('pages-said')

test('the mouse: drag a page, never into a panorama; undo; the PDF has the pages in their new order', async ({ browser }, info) => {
  test.setTimeout(120_000)
  const page = await openBook(browser, info.outputPath('trip'), [1440, 900]), errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const view = await openAll(page)
  expect(await order(view)).toBe(START)
  // To the fold of the panorama: the mark goes beside the spread instead.
  await page.mouse.move(...(await at(go(view, 'd'), 0.5))); await page.mouse.down()
  await page.mouse.move(...(await at(go(view, 'r'), 0.05)), { steps: 8 })
  await expect(view.getByTestId('drop-mark')).toHaveAttribute('data-before', '7')
  await page.keyboard.press('Escape'); await page.waitForTimeout(100); await page.mouse.up()
  await expect(view).toBeVisible()
  await page.mouse.move(...(await at(go(view, 'c'), 0.5))); await page.mouse.down()
  await page.mouse.move(...(await at(go(view, 'a'), 0.1)), { steps: 8 })
  await expect(view.getByTestId('drop-mark')).toHaveAttribute('data-before', '3')
  await expect(said(page)).toHaveText('Lands after page 3')
  await page.mouse.up()
  await expect(view).toBeVisible()
  // One page more before it: a blank page keeps the panorama on one spread.
  expect(await order(view)).toMatch(/^cover crew ded c a b - l r d /)
  await expect(said(page)).toContainText('Page 8 is now page 4.')
  await expect(said(page)).toContainText('Headings and dates stay on their pages.')
  await view.getByRole('button', { name: 'Undo' }).click()
  expect(await order(view)).toBe(START)
  await view.getByRole('button', { name: 'Redo' }).click()
  expect(await order(view)).toMatch(/^cover crew ded c a b - l r d /)
  const count = await view.locator('.tb-pages__tile').count()
  await go(view, 'd').click()
  await expect(view).toHaveCount(0)
  await expect(page.locator('[data-testid=page][data-active]')).toHaveAttribute('data-page-id', 'd')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDF' }).first().click()
  const pdf = await PDFDocument.load(readFileSync(await (await download).path()))
  expect(pdf.getPageCount()).toBe(count)
  expect(errors).toEqual([])
})

test('the keyboard alone: go about, select a run, move, copy, delete, and come back to the button', async ({ browser }, info) => {
  const page = await openBook(browser, info.outputPath('trip'), [1440, 900])
  await page.getByRole('button', { name: 'All pages' }).focus(); await page.keyboard.press('Enter')
  const view = page.getByTestId('pages-view')
  await expect(go(view, 'cover')).toBeFocused()
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight')
  await expect(go(view, 'c')).toBeFocused()
  await page.keyboard.press('Shift+ArrowRight')
  await expect(said(page)).toHaveText('Pages 8 and 9 selected')
  await page.keyboard.press('Alt+ArrowLeft')
  expect(await order(view)).toMatch(/^cover crew ded a b c d l r /)
  await expect(go(view, 'c')).toBeFocused()
  await page.keyboard.press('Control+z')
  expect(await order(view)).toBe(START)
  await page.keyboard.press('Escape') // the ticks
  await page.keyboard.press('Delete')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(view).toBeVisible()
  await expect(page.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await expect(view).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'All pages' })).toBeFocused()
})

test('a finger: a swipe scrolls, a hold takes the page up, and the buttons do it without', async ({ browser }, info) => {
  const page = await openBook(browser, info.outputPath('trip'), [320, 568]), view = await openAll(page)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: [number, number]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
  const scroller = view.locator('.tb-pages__scroll'), top = () => scroller.evaluate((e) => e.scrollTop)
  const from = await at(go(view, 'b'), 0.5)
  await touch('touchStart', from)
  for (let i = 1; i <= 10; i++) await touch('touchMove', [from[0], from[1] - 12 * i])
  await touch('touchEnd')
  await expect.poll(top).toBeGreaterThan(40)
  expect(await order(view)).toBe(START)
  // The page glides on after a swipe, and would go on over a scroll set meanwhile.
  await scroller.evaluate((e) => new Promise<void>((done) => { let last = -1, still = 0; const look = () => { still = e.scrollTop === last ? still + 1 : 0; last = e.scrollTop; if (still > 20) done(); else requestAnimationFrame(look) }; look() }))
  await scroller.evaluate((e) => { e.scrollTop = 0 })
  await expect.poll(top).toBe(0)
  const a = await at(go(view, 'a'), 0.5), to = await at(go(view, 'l'), 0.1)
  await touch('touchStart', a)
  await expect(view.locator('.tb-pages__ghost > div')).toBeVisible()
  for (let i = 1; i <= 8; i++) await touch('touchMove', [a[0] + ((to[0] - a[0]) * i) / 8, a[1] + ((to[1] - a[1]) * i) / 8])
  await expect(view.getByTestId('drop-mark')).toHaveAttribute('data-before', '5')
  await touch('touchEnd')
  expect(await order(view)).toBe('cover crew ded b a l r c d n1 n2 back')
  await expect(view).toBeVisible()
  await view.getByRole('button', { name: 'Move later' }).tap()
  expect(await order(view)).toMatch(/^cover crew ded b - l r a c d /)
  await view.getByRole('button', { name: 'Move to…' }).tap()
  await page.getByRole('button', { name: 'To the start' }).tap()
  expect(await order(view)).toMatch(/^cover crew ded a b l r c d /)
})

for (const dim of [[320, 568], [390, 844], [844, 390], [820, 1180], [1440, 900]] as const) {
  test(`everything fits and can be pressed at ${dim.join('x')}`, async ({ browser }, info) => {
    const page = await openBook(browser, info.outputPath('trip'), dim), view = await openAll(page)
    const held = async () => { expect(await sticksOut(page)).toBe(0); if (dim[0] < 1200) expect(await small(page)).toEqual([]) }
    await held()
    await view.getByRole('checkbox', { name: 'Select page 4', exact: true }).click()
    await view.getByRole('button', { name: 'Duplicate' }).click()
    await expect(said(page)).toContainText('The copy is page 5.')
    await view.getByRole('button', { name: 'Add page after' }).click()
    await expect(said(page)).toContainText('Blank page added. It is page 6.')
    for (const b of await view.getByRole('toolbar').getByRole('button').all()) await expect(b).toBeInViewport({ ratio: 1 })
    await held()
    await view.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete page' }).click()
    await view.getByRole('checkbox', { name: 'Select page 5', exact: true }).click()
    await view.getByRole('button', { name: 'Move to…' }).click()
    await held()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(view).toBeVisible()
  })
}

test('a second click or tap belongs to the first: what comes under it is not pressed', async ({ browser }, info) => {
  test.setTimeout(150_000)
  for (const dim of [[1440, 900], [1366, 768], [390, 844], [820, 1180]] as const) {
    const page = await openBook(browser, info.outputPath(`trip${dim[0]}`), dim), finger = dim[0] < 1200
    const undo = page.getByRole('button', { name: 'Undo' })
    const twice = async (l: Locator) => {
      const [x, y] = await at(l, 0.5)
      if (finger) { await page.touchscreen.tap(x, y); await page.waitForTimeout(80); await page.touchscreen.tap(x, y) } else await page.mouse.dblclick(x, y, { delay: 20 })
      await page.waitForTimeout(700)
    }
    const view = page.getByTestId('pages-view')
    for (const id of ['cover', 'crew', 'a', 'c', 'd', 'n2', 'back', null]) {
      const drawer = page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name: 'Page', exact: true })
      if (await drawer.count()) await drawer.click()
      await twice(page.getByRole('button', { name: 'All pages' }))
      await expect(view).toBeVisible()
      await expect(view.locator('[aria-checked=true]')).toHaveCount(0)
      await twice(id ? go(view, id) : view.getByRole('button', { name: 'Close' }))
      await expect(view).toHaveCount(0)
      await expect(undo).toBeDisabled()
      await expect(page.locator('[data-testid=el][data-selected]')).toHaveCount(0)
      await expect(page.locator('[role=dialog], [role=alertdialog]')).toHaveCount(0)
    }
    await page.context().close()
  }
})

test('after a double click the keys and assistive tools still press', async ({ browser }, info) => {
  const page = await openBook(browser, info.outputPath('trip'), [1440, 900]), view = page.getByTestId('pages-view')
  const twice = async (l: Locator) => { const [x, y] = await at(l, 0.5); await page.mouse.dblclick(x, y, { delay: 20 }) }
  await twice(page.getByRole('button', { name: 'All pages' }))
  await expect(view).toBeVisible()
  await page.waitForTimeout(700)
  await go(view, 'a').focus()
  await page.keyboard.press('Enter')
  await expect(view).toHaveCount(0)
  await page.getByRole('button', { name: 'All pages' }).focus()
  await page.keyboard.press('Enter')
  await twice(go(view, 'a'))
  await expect(view).toHaveCount(0)
  // Straight away, with no press of the mouse between: what a screen reader sends.
  await page.getByRole('button', { name: 'All pages' }).evaluate((b) => (b as HTMLElement).click())
  await expect(view).toBeVisible()
})

test('held, slipped or let go after Escape: nothing moves, and nothing opens', async ({ browser }, info) => {
  const page = await openBook(browser, info.outputPath('trip'), [1440, 900]), view = await openAll(page), ticks = view.locator('[aria-checked=true]')
  for (const n of [4, 9]) await view.getByRole('checkbox', { name: `Select page ${n}`, exact: true }).click()
  const [x, y] = await at(go(view, 'd'), 0.5)
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 7, y); await page.waitForTimeout(300); await page.mouse.up()
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 300, y, { steps: 5 }); await page.keyboard.press('Escape'); await page.waitForTimeout(600); await page.mouse.move(x, y); await page.mouse.up()
  await page.waitForTimeout(300)
  await expect(view).toBeVisible()
  expect(await order(view)).toBe(START)
  await expect(ticks).toHaveCount(2)
  await page.context().close()

  const phone = await openBook(browser, info.outputPath('trip2'), [390, 844]), small = await openAll(phone)
  for (const n of [4, 5]) await small.getByRole('checkbox', { name: `Select page ${n}`, exact: true }).tap()
  const cdp = await phone.context().newCDPSession(phone), p = await at(go(small, 'a'), 0.5)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p[0], y: p[1] }] })
  await expect(small.locator('.tb-pages__ghost > div')).toBeVisible()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await phone.waitForTimeout(300)
  await expect(small).toBeVisible()
  expect(await order(small)).toBe(START)
  await expect(small.locator('[aria-checked=true]')).toHaveCount(2)
})

test('Enter held down opens the view once, and a page once', async ({ browser }, info) => {
  const page = await openBook(browser, info.outputPath('trip'), [1440, 900]), view = page.getByTestId('pages-view')
  const hold = async () => { for (let i = 0; i < 6; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(60) } }
  await page.getByRole('button', { name: 'All pages' }).focus()
  await hold(); await expect(view).toBeVisible()
  await page.keyboard.up('Enter')
  await hold(); await expect(view).toHaveCount(0)
  await page.keyboard.up('Enter')
  await page.keyboard.press('Enter'); await expect(view).toBeVisible()
})

test('every page in sight of a long book is drawn, on every size of screen, each time', async ({ browser }, info) => {
  test.setTimeout(240_000)
  for (const count of [80, 256]) {
    const page = await openBook(browser, info.outputPath(`trip${count}`), [1440, 900], count), errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    for (const [width, height] of [[820, 1180], [1366, 768], [1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height })
      for (let k = 0; k < 4; k++) {
        const drawer = page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name: 'Page', exact: true })
        await expect(drawer).toHaveCount(width < 1200 ? 1 : 0)
        if (width < 1200) await drawer.click()
        await page.getByRole('button', { name: 'All pages' }).click()
        const view = page.getByTestId('pages-view'), tiles = view.locator('.tb-pages__tile')
        await expect(tiles.nth(20)).toBeAttached()
        // The fault this is for left pages blank for good. How long drawing takes is the computer's: a busy one took over 4 s.
        await expect(tiles.filter({ hasNot: page.getByTestId('small-page') }), `${count} pages at ${width}x${height}`).toHaveCount(0, { timeout: 20_000 })
        await view.getByRole('button', { name: 'Close' }).click()
        await page.waitForTimeout(550)
      }
    }
    expect(errors).toEqual([])
    await page.context().close()
  }
})
