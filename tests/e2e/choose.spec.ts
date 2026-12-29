// Going through the photos one by one: with mouse, keys and finger, stopped and gone on with, to a book.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeChatTrip, writePhoto } from '../fixtures/chat-trip'
import { small, sticksOut } from './controls'

const HEIC = fileURLToPath(new URL('../fixtures/trip/pillow-heif-RGB_8__128x128.heic', import.meta.url))
type Dim = readonly [number, number]

let trip: string
test.beforeAll(async () => {
  trip = join(mkdtempSync(join(tmpdir(), 'tb-choose-')), 'Nepal')
  // 5 Nov: two from the camera, three of the same thing, a HEIC and two sent; 6, 7 and 8 Nov; three that say nothing.
  await writeChatTrip(trip, 3)
  for (const s of [1, 2, 3]) await writePhoto(join(trip, `DSC_010${s}.JPG`), 77, `2024:11:05 10:00:0${s}`)
  copyFileSync(HEIC, join(trip, 'IMG-20241105-WA0099.heic'))
})
test.afterAll(() => rmSync(join(trip, '..'), { recursive: true, force: true }))

async function start(browser: Browser, [width, height]: Dim): Promise<Page> {
  const touch = width < 1200, ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2, acceptDownloads: true })
  const page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  return page
}
const read = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
async function openFolder(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(trip); await read(page)
}
async function openOnDevice(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose photos' }).click()
  await (await chooser).setFiles(readdirSync(trip).map((n) => join(trip, n)))
  const d = page.getByRole('dialog', { name: 'Name your trip' })
  await d.getByLabel('Name').fill('Nepal'); await d.getByRole('button', { name: 'Make this trip' }).click(); await read(page)
}
const view = (page: Page) => page.getByTestId('choose')
/** A press right after the buttons changed doesn't count. */
const moment = (page: Page) => page.waitForTimeout(350)
const press = async (page: Page, name: string | RegExp) => { const b = view(page).getByRole('button', { name }); await expect(b).toBeVisible(); await moment(page); await b.click() }
const kept = (page: Page) => view(page).locator('.tb-choose__goal')
const title = (page: Page) => view(page).getByRole('heading')
const photo = (page: Page) => view(page).locator('.tb-choose__shot').first().getAttribute('data-photo')
/** The photos of the step are drawn, and have been for a moment. */
async function look(page: Page) {
  await expect.poll(() => view(page).evaluate((d) => { const s = Array.from(d.querySelectorAll('.tb-choose__shot')); return s.length > 0 && s.every((e) => { const i = e.querySelector('img'); return i ? i.complete && i.naturalWidth > 0 : !!e.textContent }) })).toBe(true)
  await page.waitForTimeout(350)
}
async function begin(page: Page, goal: number) {
  await page.getByRole('button', { name: 'Go through photos one by one' }).click()
  await view(page).getByRole('spinbutton').fill(String(goal))
  await press(page, 'Start'); await look(page)
}

test('with the mouse and the keys on a laptop, in two visits, to a book that is saved and opened again', async ({ browser }) => {
  test.setTimeout(120_000)
  const page = await start(browser, [1440, 900]), errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await openOnDevice(page)
  await begin(page, 10)
  await expect(title(page)).toHaveText('Day 1 · 5 Nov')
  expect(await photo(page)).toBe('DSC_0001.JPG')
  // A sharper picture than the thumbnail, for this screen, exactly over it.
  const sharp = view(page).locator('[data-sharp]')
  await expect(sharp).toBeVisible()
  await expect.poll(() => sharp.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200)
  await press(page, 'Keep'); await look(page)
  await expect(view(page)).toContainText('These 3 look alike. Keep the best?')
  await page.keyboard.press('1'); await page.keyboard.press('2'); await page.keyboard.press('3')
  const chosen = view(page).locator('[data-photo][aria-pressed=true]'), n = await chosen.count()
  await page.keyboard.press('Enter'); await look(page)
  await expect(kept(page)).toHaveText(`${1 + n} of 10 kept`)
  await page.keyboard.press('Backspace'); await look(page)
  await expect(chosen).toHaveCount(n)
  await press(page, 'Skip all'); await look(page)
  await page.keyboard.press('ArrowRight'); await look(page)
  await expect(kept(page)).toHaveText('2 of 10 kept')
  const next = await photo(page), left = await page.getByTestId('choose-left').textContent()

  // Stopped, and gone on with the next day.
  await page.keyboard.press('Escape'); await expect(view(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: `Go on choosing (${left})` })).toBeFocused()
  await page.waitForTimeout(1500)
  await page.reload()
  await page.getByRole('button', { name: 'Continue Nepal' }).click(); await read(page)
  await page.getByRole('button', { name: `Go on choosing (${left})` }).click(); await look(page)
  expect(await photo(page)).toBe(next)
  await expect(kept(page)).toHaveText('2 of 10 kept')

  // To the goal, past it, and to the poor ones: the HEIC, which is tiny.
  const onward = async () => { while (await view(page).locator('.tb-choose__in[data-view=step]').count()) { await look(page); await page.keyboard.press('k'); await page.waitForTimeout(50) } }
  await onward()
  await expect(title(page)).toHaveText('You have your 10 photos')
  await expect(view(page)).toContainText('photos have no date, so they are not in the book')
  await press(page, 'Keep going'); await onward()
  await expect(view(page)).toContainText('1 dark, small or screenshot photo. Look at it?')
  await press(page, 'Look at it'); await look(page)
  expect(await photo(page)).toBe('IMG-20241105-WA0099.heic')
  await expect(sharp).toBeVisible(); await expect(view(page)).toContainText('Date from the file name')
  await onward()
  await expect(title(page)).toHaveText('You have gone through all your photos')
  await press(page, 'Build book')
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('photo-missing')).toHaveCount(0)

  // Saved as a file, and what was decided is in it.
  const download = page.waitForEvent('download')
  await page.getByRole('banner').getByRole('button', { name: 'Save', exact: true }).click()
  const book = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  expect(book.version).toBe(1)
  expect(book.choosing).toEqual({ goal: 10, passed: 10 })
  const decided = book.photos.filter((p: { decided?: true }) => p.decided).map((p: { id: string }) => p.id)
  expect(decided.filter((id: string) => book.picks.includes(id))).toHaveLength(12)
  expect(decided.filter((id: string) => id.startsWith('DSC_010')).every((id: string) => !book.picks.includes(id))).toBe(true)
  expect(errors).toEqual([])
  await page.context().close()
})

test('a quick double press and a key held down decide one photo each', async ({ browser }) => {
  const page = await start(browser, [1440, 900])
  await openFolder(page); await begin(page, 10)
  const left = async () => Number((await page.getByTestId('choose-left').textContent())!.split(' ')[0]), all = await left()
  await view(page).getByRole('button', { name: 'Keep', exact: true }).dblclick()
  expect(await left()).toBe(all - 1)
  await look(page); await press(page, /^Skip/); await look(page)
  const now = await left()
  await view(page).getByRole('button', { name: /^Keep/ }).focus()
  for (let i = 0; i < 12; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(40) } // the first press, then repeats
  await page.keyboard.up('Enter')
  expect(await left()).toBe(now - 1)
  await look(page)
  for (let i = 0; i < 12; i++) { await page.keyboard.down('ArrowRight'); await page.waitForTimeout(40) }
  await page.keyboard.up('ArrowRight')
  expect(await left()).toBe(now - 2)
  await page.context().close()
})

test('by finger on a phone: a swipe right keeps, one left skips, from the edge nothing', async ({ browser }) => {
  const page = await start(browser, [390, 844])
  await openFolder(page)
  await page.getByRole('button', { name: 'Go through photos one by one' }).tap()
  await view(page).getByRole('spinbutton').fill('10'); await moment(page); await view(page).getByRole('button', { name: 'Start' }).tap(); await look(page)
  const cdp = await page.context().newCDPSession(page)
  const drag = async (x: number, x1: number, y = 420, y1 = y, release = true) => {
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: [number, number]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1], id: 1 }] : [] })
    await send('touchStart', [x, y])
    for (let i = 1; i <= 8; i++) await send('touchMove', [x + ((x1 - x) * i) / 8, y + ((y1 - y) * i) / 8])
    if (release) await send('touchEnd')
    return () => send('touchEnd')
  }
  const left = page.getByTestId('choose-left'), first = await left.textContent()
  await expect(view(page)).toContainText('Or swipe: left to skip, right to keep')
  await drag(6, 260); await drag(384, 100); await drag(180, 200, 500, 300)
  await expect(left).toHaveText(first!)
  const lift = await drag(120, 260, 420, 425, false)
  await expect(view(page).locator('.tb-choose__way')).toHaveText('Keep')
  const moved = await view(page).locator('.tb-choose__sheet').evaluate((e) => e.style.transform)
  expect(moved).toContain('translateX(140px)')
  await lift()
  await expect(kept(page)).toHaveText('1 of 10 kept')
  await look(page); await view(page).getByRole('button', { name: 'Skip all' }).tap(); await look(page)
  await drag(280, 120)
  await expect(kept(page)).toHaveText('1 of 10 kept')
  await expect(left).toHaveText(`${parseInt(first!) - 5} left`)
  // The tap right after a swipe counts.
  await view(page).getByRole('button', { name: 'Undo last' }).tap()
  await expect(left).toHaveText(`${parseInt(first!) - 4} left`)
  await page.context().close()
})

test('by finger with the page zoomed in: one finger looks around, and a pinch never decides', async ({ browser }) => {
  const page = await start(browser, [390, 844])
  await openFolder(page)
  await page.getByRole('button', { name: 'Go through photos one by one' }).tap()
  // The keyboard is not brought up at first.
  await expect(view(page).getByRole('spinbutton')).not.toBeFocused()
  await view(page).getByRole('spinbutton').fill('10'); await moment(page); await view(page).getByRole('button', { name: 'Start' }).tap(); await look(page)
  const cdp = await page.context().newCDPSession(page)
  type P = [number, number, number]
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: P[]) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) }); await page.waitForTimeout(16) }
  const seen = () => page.evaluate(() => { const v = visualViewport!; return { scale: v.scale, x: v.offsetLeft, y: v.offsetTop } })
  const left = page.getByTestId('choose-left'), first = await left.textContent()

  // A drag that becomes a pinch: the photo goes back, and the finger that stays doesn't move it.
  await touch('touchStart', [150, 420, 1])
  for (let i = 1; i <= 4; i++) await touch('touchMove', [150 + 15 * i, 420, 1])
  await expect(view(page).locator('.tb-choose__way')).toHaveText('Keep')
  await touch('touchStart', [210, 420, 1], [120, 420, 2])
  await expect(view(page).locator('.tb-choose__way')).toHaveCount(0)
  await touch('touchEnd', [120, 420, 2]) // the one lifted
  for (let i = 1; i <= 6; i++) await touch('touchMove', [210 + 20 * i, 420, 1])
  await touch('touchEnd')
  await expect(left).toHaveText(first!)

  // Zoomed in: dragged both ways, the view moves over the photo and nothing is decided.
  await touch('touchStart', [155, 420, 1], [235, 420, 2])
  let i = 0
  while ((await seen()).scale < 1.8 && i++ < 25) await touch('touchMove', [155 - 4 * i, 420, 1], [235 + 4 * i, 420, 2])
  await touch('touchEnd', [235 + 4 * i, 420, 2])
  for (let k = 1; k <= 6; k++) await touch('touchMove', [155 - 4 * i + 25 * k, 420, 1])
  await touch('touchEnd')
  await expect.poll(async () => (await seen()).scale).toBeGreaterThan(1.5)
  await expect(left).toHaveText(first!)
  await page.waitForTimeout(400)
  const drag = async (dx: number) => {
    const x = dx > 0 ? 60 : 330
    // It comes down on the photo.
    expect(await page.evaluate((x) => { const v = visualViewport!; return !!document.elementFromPoint(v.offsetLeft + x, v.offsetTop + 420)?.closest('.tb-choose__stage') }, x)).toBe(true)
    await touch('touchStart', [x, 420, 1])
    for (let i = 1; i <= 5; i++) await touch('touchMove', [x + (dx * i) / 5, 420, 1])
    await touch('touchEnd'); await page.waitForTimeout(500)
  }
  await drag(270)
  const one = await seen()
  await drag(-270)
  const other = await seen()
  expect(other.x - one.x).toBeGreaterThan(20)
  await drag(270)
  expect((await seen()).x).toBeLessThan(other.x - 20)
  await expect(left).toHaveText(first!)
  await page.context().close()
})

test('Enter in a group keeps what was chosen, though Skip was clicked before; the number\'s field keeps its keys', async ({ browser }) => {
  const page = await start(browser, [1440, 900])
  await openFolder(page); await begin(page, 10)
  await press(page, 'Skip'); await look(page)
  await expect(view(page)).toContainText('These 3 look alike')
  const chosen = view(page).locator('[data-photo][aria-pressed=true]')
  for (const k of ['1', '2', '3']) await page.keyboard.press(k)
  const n = await chosen.count()
  expect(n).toBeGreaterThan(0)
  await page.keyboard.press('Enter'); await look(page)
  await expect(kept(page)).toHaveText(`${n} of 10 kept`)
  // To the number and back.
  const left = await page.getByTestId('choose-left').textContent()
  await kept(page).click()
  const field = view(page).getByRole('spinbutton')
  await expect(field).toBeFocused()
  await page.keyboard.press('Backspace'); await expect(field).toHaveValue('')
  await page.keyboard.type('12'); await moment(page); await page.keyboard.press('Enter'); await look(page)
  await expect(kept(page)).toHaveText(`${n} of 12 kept`)
  await expect(page.getByTestId('choose-left')).toHaveText(left!)
  // Undone by a click, and not again by Enter.
  await press(page, 'Undo last'); await look(page)
  await expect(view(page).getByRole('button', { name: /^Keep/ })).toBeFocused()
  await page.context().close()
})

test('a double click where the buttons change does what its first press says, and no more', async ({ browser }) => {
  for (const dim of [[1440, 900], [390, 844]] as Dim[]) {
    const page = await start(browser, dim), all = () => page.getByTestId('choose-left').textContent()
    await openFolder(page); await begin(page, 10); await press(page, 'Skip'); await look(page)
    const left = await all()
    for (const part of [0.15, 0.45, 0.6]) {
      await press(page, 'Show DSC_0102.JPG large')
      const back = view(page).getByRole('button', { name: 'Back to all 3' }), box = (await back.boundingBox())!
      await moment(page)
      await back.dblclick({ position: { x: box.width / 2, y: box.height * part } })
      await expect(back).toHaveCount(0)
      expect(await all()).toBe(left)
    }
    await kept(page).click(); await moment(page)
    await view(page).getByRole('button', { name: 'Use this number' }).dblclick()
    expect(await all()).toBe(left)
    await page.context().close()
  }
})

test('a double click or tap on "Undo last" takes back one, and presses one after another one each', async ({ browser }) => {
  for (const dim of [[1440, 900], [390, 844]] as Dim[]) {
    const page = await start(browser, dim), left = async () => parseInt((await page.getByTestId('choose-left').textContent())!)
    await openFolder(page); await begin(page, 10)
    const counts = [await left()]
    for (let i = 0; i < 6; i++) { await press(page, /^Skip/); await look(page); counts.push(await left()) }
    const undo = view(page).getByRole('button', { name: 'Undo last' }), box = (await undo.boundingBox())!, at = [box.x + box.width / 2, box.y + box.height / 2] as const
    const twice = async (wait: number) => {
      if (dim[0] < 1200) { await page.touchscreen.tap(...at); await page.waitForTimeout(wait); await page.touchscreen.tap(...at); return }
      await page.mouse.click(...at); await page.waitForTimeout(wait); await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 })
    }
    await twice(80)
    expect(await left()).toBe(counts[5])
    // Enter then keeps the photo shown, and takes back no other.
    if (dim[0] >= 1200) await expect(view(page).getByRole('button', { name: /^Keep/ })).toBeFocused()
    await page.waitForTimeout(600); await twice(350)
    expect(await left()).toBe(counts[3])
    await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace')
    expect(await left()).toBe(counts[1])
    await page.context().close()
  }
})

test('Enter or Space pressed twice on a button that closes it reaches nothing behind it', async ({ browser }) => {
  test.setTimeout(120_000)
  const page = await start(browser, [1440, 900]), question = page.getByRole('alertdialog'), opener = page.getByRole('button', { name: /^(Go on choosing|Look again at your choices)/ })
  await openFolder(page)
  await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await begin(page, 10)
  const twice = async (name: string | RegExp, key: string, wait: number) => { await moment(page); await view(page).getByRole('button', { name }).focus(); await page.keyboard.press(key); await page.waitForTimeout(wait); await page.keyboard.press(key) }
  for (const key of ['Enter', 'Space']) {
    await twice(/^Close/, key, 100); await page.waitForTimeout(200)
    await expect(view(page)).toHaveCount(0)
    await expect(opener).toBeFocused()
    // A press of its own opens it.
    await page.waitForTimeout(400); await page.keyboard.press(key); await expect(view(page)).toBeVisible(); await look(page)
  }
  while (await view(page).locator('.tb-choose__in[data-view=step]').count()) { await look(page); await page.keyboard.press('k'); await page.waitForTimeout(50) }
  for (const [key, wait] of [['Enter', 100], ['Space', 100], ['Enter', 380]] as const) {
    await twice('Rebuild layout', key, wait)
    await expect(question).toBeVisible()
    await page.waitForTimeout(400)
    await expect(question).toBeVisible(); await expect(view(page)).toHaveCount(0)
    await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused()
    // Read, it is answered by the same key.
    await page.keyboard.press(key); await expect(question).toHaveCount(0)
    await opener.click()
  }
  await twice('Put them on a day', 'Enter', 100)
  await expect(view(page)).toHaveCount(0)
  await expect(page.getByTestId('date-bar')).toHaveCount(0)
  await page.context().close()
})

test('a quick second Enter on Pick\'s own "Rebuild layout" doesn\'t answer what it asks', async ({ browser }) => {
  const page = await start(browser, [1440, 900]), question = page.getByRole('alertdialog')
  await openFolder(page)
  await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Rebuild layout' }).focus()
  await page.keyboard.press('Enter'); await page.waitForTimeout(100); await page.keyboard.press('Enter'); await page.waitForTimeout(300)
  await expect(question).toBeVisible()
  await page.waitForTimeout(300); await page.keyboard.press('Enter'); await expect(question).toHaveCount(0)
  await page.context().close()
})

test('Enter held down on what asks for the number doesn\'t answer it', async ({ browser }) => {
  const page = await start(browser, [1440, 900]), field = view(page).getByRole('spinbutton')
  await openFolder(page)
  const hold = async () => { for (let i = 0; i < 12; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(50) } await page.keyboard.up('Enter') }
  await page.getByRole('button', { name: 'Go through photos one by one' }).focus(); await hold()
  await expect(field).toBeFocused()
  await page.keyboard.press('Enter'); await look(page)
  await kept(page).focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab'); await hold()
  await expect(field).toBeFocused()
  await page.context().close()
})

test('every part fits phones and tablets, and can be pressed by a finger', async ({ browser }) => {
  test.setTimeout(120_000)
  await Promise.all(([[320, 568], [390, 844], [844, 390], [568, 320], [820, 1180]] as Dim[]).map(async (dim) => {
    const page = await start(browser, dim), what = (s: string) => `${dim.join('x')}, ${s}`
    await openFolder(page)
    const check = async (s: string) => {
      expect(await sticksOut(page), what(s)).toBeLessThanOrEqual(0)
      expect(await small(page), what(s)).toEqual([])
      expect(await view(page).locator('.tb-choose__in').evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]), what(s)).toEqual([0, 0])
    }
    await page.getByRole('button', { name: 'Go through photos one by one' }).tap(); await check('the goal')
    await view(page).getByRole('spinbutton').fill('10'); await moment(page); await view(page).getByRole('button', { name: 'Start' }).tap(); await look(page)
    await check('one photo')
    const at = (await view(page).locator('.tb-choose__shot').boundingBox())!
    expect(Math.max(at.width / dim[0], at.height / dim[1]), what('the photo is large')).toBeGreaterThan(0.5)
    await view(page).getByRole('button', { name: 'Keep', exact: true }).tap(); await look(page); await check('alike ones')
    await view(page).getByRole('button', { name: /large$/ }).first().tap(); await check('one of them large'); await moment(page)
    await view(page).getByRole('button', { name: /^Back to/ }).tap(); await look(page)
    while (await view(page).locator('.tb-choose__in[data-view=step]').count()) { await look(page); await view(page).getByRole('button', { name: /^Keep/ }).tap(); await page.waitForTimeout(50) }
    await expect(title(page)).toHaveText('You have your 10 photos'); await check('the end')
    await expect(view(page).getByRole('button', { name: 'Change the number' })).toBeInViewport({ ratio: 1 })
    await page.context().close()
  }))
})
