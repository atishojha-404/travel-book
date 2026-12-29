// Trips made of chosen photos, whose copies the browser keeps: made, continued, added to and deleted.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { small, sticksOut } from './controls'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const P = (n: string) => `${TRIP}/${n}`
const SIX = ['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG', 'IMG_0004.JPG', 'IMG_0005.jpeg', 'IMG_0006.JPG'].map(P)
const PHONE = [390, 844] as const, LAPTOP = [1440, 900] as const
type Dim = readonly [number, number]

async function start(browser: Browser, [width, height]: Dim = PHONE): Promise<Page> {
  const touch = width < 1200, ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  return page
}
async function choose(page: Page, files: string[], button = 'Choose photos') {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button }).click()
  await (await chooser).setFiles(files)
}
const make = async (page: Page, name?: string) => {
  const d = page.getByRole('dialog', { name: 'Name your trip' })
  if (name) await d.getByLabel('Name').fill(name)
  await d.getByRole('button', { name: 'Make this trip' }).click()
}
const opened = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
const trips = (page: Page) => page.getByRole('region', { name: 'Trips on this device' })
const trip = (page: Page, name: string) => trips(page).getByRole('listitem', { name, exact: true })
async function goTo(page: Page, step: string) {
  const menu = page.getByRole('button', { name: /^Step: / })
  if (await menu.count()) { await menu.click(); await page.getByRole('menuitem', { name: step }).click() }
  else await page.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name: step }).click()
}
/** Back to the start screen, from the header or its menu. */
async function yourTrips(page: Page) {
  const more = page.getByRole('button', { name: 'More options' })
  if (await more.count()) { await more.click(); await page.getByRole('menuitem', { name: 'Your trips' }).click() }
  else await page.getByRole('button', { name: 'Your trips' }).click()
  await expect(page.getByRole('button', { name: 'Choose photos' })).toBeVisible()
}
/** From the next load on, each photo takes a while to be read, as on a slow phone. */
const slow = (p: Page) => p.addInitScript(() => {
  const read = Blob.prototype.arrayBuffer
  Blob.prototype.arrayBuffer = async function (this: Blob) {
    if (this.size <= 16) await new Promise((ok) => setTimeout(ok, 500)) // the look at its first bytes
    return read.call(this)
  }
})
/** To the last photos on Pick: those far out of view are not in the page. */
const toEnd = (page: Page) => page.getByTestId('pick-screen').evaluate((e) => { e.scrollTop = e.scrollHeight })
/** Waits for the draft to be kept. */
const settled = (page: Page) => page.waitForTimeout(1500)

for (const dim of [PHONE, LAPTOP]) {
  test(`a book from chosen photos at ${dim[0]} px, there again the next day`, async ({ browser }) => {
    test.setTimeout(90_000)
    const page = await start(browser, dim), errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await choose(page, SIX); await make(page, 'Goa'); await opened(page)
    await goTo(page, 'Crew')
    await page.getByRole('textbox', { name: 'New person name' }).fill('Asha'); await page.getByRole('button', { name: 'Add person' }).click()
    await goTo(page, 'Pick')
    await page.getByRole('button', { name: 'Build book' }).click()
    await expect(page.getByTestId('editor')).toBeVisible()
    const pages = await page.getByTestId('editor').getAttribute('data-pages')
    await settled(page)

    await page.reload()
    await expect(trip(page, 'Goa')).toContainText('6 photos')
    await trip(page, 'Goa').getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByTestId('editor')).toHaveAttribute('data-pages', pages!) // no question asked
    await opened(page)
    await expect(page.getByTestId('photo-missing')).toHaveCount(0)
    await expect(page.getByTestId('relink-summary')).toHaveCount(0)
    await goTo(page, 'Crew'); await expect(page.getByTestId('crew-member')).toHaveCount(1)
    await goTo(page, 'Export')
    await page.getByRole('radio', { name: /^Screen/ }).check()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export PDFs' }).click()
    const zip = unzipSync(readFileSync(await (await download).path()))
    expect((await PDFDocument.load(Object.values(zip)[0])).getPageCount()).toBe(Number(pages))
    await expect(page.getByTestId('export-missing')).toHaveCount(0)
    expect(errors).toEqual([])
    await page.context().close()
  })
}

test('cancelling leaves nothing; a page closed half-way leaves what was copied', async ({ browser }) => {
  const page = await start(browser)
  await slow(page); await page.reload()
  await choose(page, SIX); await make(page)
  await expect(page.getByRole('progressbar')).toBeVisible()
  await expect(page.getByText(/^[1-5] of 6 photos copied/)).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Choose photos' })).toBeVisible()
  await expect(trips(page)).toHaveCount(0)
  expect(await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('travel-book-trip-photos'); r.onsuccess = () => ok(r.result) })
    return new Promise((ok) => { const r = db.transaction('photos').objectStore('photos').count(); r.onsuccess = () => ok(r.result) })
  })).toBe(0)

  await choose(page, SIX); await make(page)
  await expect(page.getByText(/^[2-5] of 6 photos copied/)).toBeVisible()
  await page.reload()
  await expect(trip(page, 'My trip')).toContainText('Not all photos were copied')
  await trip(page, 'My trip').getByRole('button', { name: 'Continue' }).click()
  await opened(page)
  expect(await page.getByTestId('thumb').count()).toBeGreaterThanOrEqual(2)
  await page.context().close()
})

test('too little room is said before anything is copied', async ({ browser }) => {
  const page = await start(browser)
  await page.evaluate(() => { navigator.storage.estimate = async () => ({ quota: 60_000, usage: 20_000 }) })
  await choose(page, SIX)
  await expect(page.getByRole('dialog', { name: 'Name your trip' })).toContainText(/These photos need [\d.]+ [KM]B, and this browser has room for [\d.]+ KB/)
  await expect(page.getByRole('button', { name: 'Make this trip' })).toHaveCount(0)
  await page.context().close()
})

// Chrome says there is room for 10 GB whatever there is, so what fits is only found out by trying.
test('a store that fills up keeps what is in, and names the rest', async ({ browser }, info) => {
  const page = await start(browser), cdp = await page.context().newCDPSession(page), origin = new URL(page.url()).origin
  await expect(page.getByRole('button', { name: 'Choose photos' })).toBeVisible()
  const { usage } = await cdp.send('Storage.getUsageAndQuota', { origin })
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: usage + 12_000_000 })
  // Two megabytes each: what follows a picture's end is not looked at.
  const large = SIX.map((f, i) => { const to = info.outputPath(`IMG_${i}.JPG`); writeFileSync(to, Buffer.concat([readFileSync(f), Buffer.alloc(2_000_000, i)])); return to })
  await choose(page, large); await make(page); await opened(page)
  const said = await page.getByTestId('copy-notice').textContent()
  const added = Number(/^(\d) photos? added\. There was no room for (\d) more: IMG_/.exec(said!)?.[1])
  expect(added).toBeGreaterThan(0); expect(added).toBeLessThan(6)
  await expect(page.getByTestId('thumb')).toHaveCount(added)
  // The book of them can be kept all the same.
  await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
  await settled(page); await expect(page.getByText('Autosave failed')).toHaveCount(0)
  await page.reload()
  await expect(trip(page, 'My trip')).toContainText('Not all photos were copied')
  await trip(page, 'My trip').getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.context().close()
})

test('Your trips keeps the draft; a deleted trip is gone, and the others are not', async ({ browser }) => {
  for (const dim of [PHONE, LAPTOP]) {
    const page = await start(browser, dim)
    await choose(page, SIX.slice(0, 3)); await make(page, 'Goa'); await opened(page)
    await page.getByRole('button', { name: 'Build book' }).click()
    await yourTrips(page) // at once: the draft is not yet kept by itself
    await choose(page, SIX.slice(3)); await make(page, 'Goa'); await opened(page)
    await yourTrips(page)
    await expect(trip(page, 'Goa 2')).toContainText('3 photos')
    await trip(page, 'Goa 2').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('button', { name: 'Delete trip' }).click()
    await expect(trip(page, 'Goa 2')).toHaveCount(0)
    await page.reload()
    await expect(trip(page, 'Goa 2')).toHaveCount(0)
    await trip(page, 'Goa').getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByTestId('editor')).toBeVisible()
    await page.context().close()
  }
})

test('starting fresh in a folder of the same name and photos leaves the trip on the device as it was', async ({ browser }, info) => {
  const page = await start(browser, LAPTOP), dir = info.outputPath('My trip')
  mkdirSync(dir); for (const f of SIX) copyFileSync(f, `${dir}/${f.split('/').pop()}`)
  const openFolder = async () => { const c = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Open trip folder' }).click(); await (await c).setFiles(dir) }
  await choose(page, SIX); await make(page); await opened(page)
  await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible(); await settled(page)
  await yourTrips(page)
  await openFolder(); await opened(page) // no draft offered: the one here is not of this folder
  await expect(page.getByTestId('pick-screen')).toBeVisible()
  await page.getByRole('button', { name: 'Build book' }).click(); await settled(page)
  await page.reload()
  await openFolder(); await page.getByRole('button', { name: 'Start fresh' }).click(); await page.getByRole('button', { name: 'Discard and start fresh' }).click(); await opened(page)
  await page.reload()
  await trip(page, 'My trip').getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.context().close()
})

test('photos added to a trip that is open leave its book as it is', async ({ browser }) => {
  test.setTimeout(90_000)
  for (const dim of [PHONE, LAPTOP]) {
    const page = await start(browser, dim)
    await choose(page, SIX.slice(0, 3)); await make(page, 'Goa'); await opened(page)
    const count = page.getByTestId('pick-count'), picks = await count.textContent()
    expect(picks).toMatch(/ of 3 photos/)
    await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
    const pages = await page.getByTestId('editor').getAttribute('data-pages'), undo = page.getByRole('button', { name: 'Undo' })
    await goTo(page, 'Pick')
    await choose(page, [...SIX.slice(2), P('RAW_0007.DNG')], 'Add photos')
    await expect(page.getByTestId('copy-notice')).toContainText('4 photos added. 1 was there already.')
    await opened(page)
    await expect(count).toHaveText(picks!.replace(' of 3 ', ' of 6 ')) // on their days, not picked; the DNG has none
    await expect(page.getByTestId('photo-missing')).toHaveCount(0)
    await goTo(page, 'Edit')
    await expect(page.getByTestId('editor')).toHaveAttribute('data-pages', pages!)
    // Back before the build, and forward again: the new photos are known all along.
    await undo.click(); await expect(count).toContainText(' of 6 ')
    await page.getByRole('button', { name: 'Redo' }).click()
    await goTo(page, 'Pick'); await toEnd(page); await page.getByRole('button', { name: /^IMG_0006\.JPG/ }).click(); await settled(page)
    await page.reload()
    await expect(trip(page, 'Goa')).toContainText('7 photos')
    await trip(page, 'Goa').getByRole('button', { name: 'Continue' }).click(); await opened(page)
    await expect(page.getByTestId('relink-summary')).toHaveCount(0)
    await goTo(page, 'Pick'); await toEnd(page)
    await expect(page.getByRole('button', { name: /^IMG_0006\.JPG, picked/ })).toBeVisible()
    await choose(page, SIX.slice(0, 2), 'Add photos')
    await expect(page.getByTestId('copy-notice')).toContainText('No photos added. 2 were there already.')
    await page.context().close()
  }
})

test('photos can be added while the first are still being read, and stopping keeps those that are in', async ({ browser }) => {
  const page = await start(browser)
  await slow(page)
  await page.reload()
  await choose(page, SIX.slice(0, 2)); await make(page)
  await expect(page.getByTestId('pick-screen')).toBeVisible()
  await choose(page, SIX.slice(2), 'Add photos')
  const d = page.getByRole('dialog', { name: 'Adding photos' })
  await expect(d).toContainText(/^.*[1-3] of 4 photos copied/)
  await d.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByTestId('copy-notice')).toContainText(/^[1-3] photos? added before you stopped/)
  await opened(page)
  const n = Number((await page.getByTestId('copy-notice').textContent())![0]) + 2
  await expect(page.getByTestId('pick-count')).toContainText(` of ${n} photos`)
  await page.context().close()
})

test('photos that came without their places are spoken of once, unless one has its place', async ({ browser }) => {
  const NOTE = /These photos came without the places they were taken at/
  const page = await start(browser)
  await choose(page, SIX.slice(0, 2)); await make(page, 'Goa'); await opened(page)
  await expect(page.getByText(NOTE)).toBeVisible()
  await page.getByRole('button', { name: 'Close the note about places' }).click()
  await expect(page.getByText(NOTE)).toHaveCount(0)
  await page.reload(); await trip(page, 'Goa').getByRole('button', { name: 'Continue' }).click(); await opened(page); await goTo(page, 'Pick')
  await expect(page.getByText(NOTE)).toHaveCount(0)
  await yourTrips(page)
  const gps = fileURLToPath(new URL('../fixtures/trip-gps', import.meta.url))
  await choose(page, readdirSync(gps).filter((f) => /jpe?g$/i.test(f)).slice(0, 4).map((f) => `${gps}/${f}`)); await make(page, 'Nepal'); await opened(page)
  await expect(page.getByText(NOTE)).toHaveCount(0)
  await page.context().close()
})

test('the start screen, its questions and the copying fit a phone, with controls for a finger', async ({ browser }) => {
  for (const dim of [[320, 640], PHONE, [844, 390]] as Dim[]) {
    const page = await start(browser, dim)
    const look = async (where: string) => {
      await page.waitForTimeout(150)
      expect(await small(page), `${where} ${dim}`).toEqual([])
      expect(await sticksOut(page), `${where} ${dim}`).toBeLessThanOrEqual(0)
    }
    await look('Start')
    await choose(page, SIX); await look('Name'); await make(page, 'A very long name for a trip to the mountains and back 2024'); await opened(page)
    await look('Pick'); await page.getByRole('button', { name: 'Close the note about places' }).click()
    await yourTrips(page); await expect(trips(page)).toBeVisible(); await look('Trips')
    await trips(page).getByRole('button', { name: /^Delete/ }).click(); await look('Delete')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await slow(page); await page.reload()
    await choose(page, SIX.slice(0, 2)); await make(page); await look('Copying'); await opened(page)
    await choose(page, SIX.slice(2), 'Add photos'); await look('Adding')
    await page.context().close()
  }
})

test('small photos fill the store up, and the book can be kept all the same', async ({ browser }, info) => {
  const page = await start(browser), cdp = await page.context().newCDPSession(page), origin = new URL(page.url()).origin
  await expect(page.getByRole('button', { name: 'Choose photos' })).toBeVisible()
  const { usage } = await cdp.send('Storage.getUsageAndQuota', { origin })
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: usage + 9_000_000 })
  const many = Array.from({ length: 80 }, (_, i) => { const to = info.outputPath(`IMG_${100 + i}.JPG`); writeFileSync(to, Buffer.concat([readFileSync(SIX[i % 6]), Buffer.alloc(130_000, i)])); return to })
  await choose(page, many); await make(page); await opened(page)
  await expect(page.getByTestId('copy-notice')).toContainText(/^\d+ photos added\. There was no room for \d+ more/)
  await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
  await settled(page); await expect(page.getByText('Autosave failed')).toHaveCount(0)
  await page.reload(); await trip(page, 'My trip').getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.context().close()
})

test('leaving a book that could not be kept is asked about first', async ({ browser }) => {
  const page = await start(browser)
  await choose(page, SIX); await make(page, 'Goa'); await opened(page)
  await page.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (this: IDBObjectStore, v: unknown, k?: IDBValidKey) { if (this.name === 'books') throw new DOMException('', 'QuotaExceededError'); return put.call(this, v, k) } })
  await page.getByRole('button', { name: 'Build book' }).click()
  await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('menuitem', { name: 'Your trips' }).click()
  const q = page.getByRole('alertdialog', { name: 'Leave without keeping your changes?' })
  await expect(q).toContainText("could not be kept in this browser")
  await q.getByRole('button', { name: 'Stay' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.context().close()
})

test('a trip cut short says how to go on; one deleted in another tab stops being copied into', async ({ browser }) => {
  const page = await start(browser)
  await slow(page); await page.reload()
  await choose(page, SIX); await make(page, 'Goa')
  await expect(page.getByText(/^[2-5] of 6 photos copied/)).toBeVisible()
  await page.reload()
  await trip(page, 'Goa').getByRole('button', { name: 'Continue' }).click(); await opened(page)
  await expect(page.getByText('Not all photos of this trip were copied.')).toBeVisible()
  await choose(page, SIX, 'Add photos')
  await expect(page.getByTestId('copy-notice')).toContainText('were there already', { timeout: 15_000 })
  await expect(page.getByText('Not all photos of this trip were copied.')).toHaveCount(0)
  await yourTrips(page); await expect(trip(page, 'Goa')).toContainText('6 photos'); await expect(trip(page, 'Goa')).not.toContainText('Not all')

  const other = await page.context().newPage(); await other.goto('/')
  await choose(page, SIX); await make(page, 'Nepal')
  await expect(page.getByText(/^[1-4] of 6 photos copied/)).toBeVisible()
  await other.reload(); await trip(other, 'Nepal').getByRole('button', { name: 'Delete' }).click(); await other.getByRole('button', { name: 'Delete trip' }).click()
  await expect(page.getByRole('alert')).toContainText('was deleted in another tab')
  await expect(trip(page, 'Nepal')).toHaveCount(0)
  expect(await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('travel-book-trip-photos'); r.onsuccess = () => ok(r.result) })
    return new Promise((ok) => { const r = db.transaction('photos').objectStore('photos').count(); r.onsuccess = () => ok(r.result) })
  })).toBe(6)
  await page.context().close()
})

const SHOTS = process.env.SHOTS // a folder to put pictures of the new questions in
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  for (const colorScheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme }); await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()!.width}-${colorScheme}.png` }) }
}
const fits = async (page: Page, where: string) => { expect(await small(page), where).toEqual([]); expect(await sticksOut(page), where).toBeLessThanOrEqual(0) }

test('leaving a book while its files are made is asked about first', async ({ browser }) => {
  test.setTimeout(90_000)
  for (const dim of [[320, 568], PHONE, LAPTOP] as Dim[]) {
    const page = await start(browser, dim)
    await choose(page, SIX.slice(0, 3)); await make(page, 'Goa'); await opened(page)
    await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
    await goTo(page, 'Export')
    let go!: () => void
    const held = new Promise<void>((ok) => { go = ok })
    await page.route(/\.(js|ttf|woff2?|wasm)$/, async (r) => { await held; await r.continue() }) // its parts are slow to come
    await page.getByRole('radio', { name: /^Screen/ }).check()
    await page.getByRole('button', { name: 'Export PDFs' }).click()
    await expect(page.getByTestId('export-status')).toBeVisible()
    const out = async () => {
      const more = page.getByRole('button', { name: 'More options' })
      if (await more.count()) { await more.click(); await page.getByRole('menuitem', { name: 'Your trips' }).click() }
      else await page.getByRole('button', { name: 'Your trips' }).click()
    }
    await out()
    const q = page.getByRole('alertdialog', { name: 'Leave this book?' })
    await expect(q).toContainText('still being made'); await shot(page, 'leave-export'); if (dim !== LAPTOP) await fits(page, `Leave ${dim}`)
    const download = page.waitForEvent('download')
    await q.getByRole('button', { name: 'Stay' }).click(); go(); await download // it went on
    await out(); await expect(trip(page, 'Goa')).toBeVisible()
    await page.context().close()
  }
})

for (const [how, dim] of [['is told', [320, 568]], ['is told', PHONE], ['looks when it comes to the front', LAPTOP], ['finds out as it saves', LAPTOP]] as [string, Dim][]) {
  test(`a trip deleted in another tab ends here, which ${how}, at ${dim[0]} px`, async ({ browser }) => {
    const page = await start(browser, dim), errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    if (how !== 'is told') { await page.addInitScript(() => { delete (window as { BroadcastChannel?: unknown }).BroadcastChannel }); await page.reload() }
    await choose(page, SIX.slice(0, 3)); await make(page, 'Goa'); await opened(page)
    await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible(); await settled(page)
    const other = await page.context().newPage(); await other.goto('/')
    await trip(other, 'Goa').getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await other.getByRole('button', { name: 'Delete trip' }).click(); await expect(trip(other, 'Goa')).toHaveCount(0)
    const d = page.getByRole('dialog', { name: '"Goa" was deleted' })
    if (how !== 'is told') { await other.waitForTimeout(300); await expect(d).toHaveCount(0) }
    if (how.startsWith('looks')) await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    if (how.startsWith('finds')) await page.getByRole('button', { name: 'Undo' }).click()
    await expect(d).toBeVisible(); await shot(page, 'deleted'); if (dim !== LAPTOP) await fits(page, `Deleted ${dim}`)
    const download = page.waitForEvent('download')
    await d.getByRole('button', { name: 'Download the book' }).click()
    expect(JSON.parse(readFileSync(await (await download).path(), 'utf8'))).toBeTruthy()
    await expect(d).toContainText('was downloaded'); await shot(page, 'deleted-kept')
    await d.getByRole('button', { name: 'Your trips' }).click()
    await expect(page.getByRole('button', { name: 'Choose photos' })).toBeVisible(); await settled(page)
    // Nothing of it came back, in any store.
    expect(await page.evaluate(async () => {
      let n = 0
      for (const { name } of await indexedDB.databases()) {
        if (!/trips|trip-photos|autosave|stickers|versions$/.test(name!)) continue
        const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result) })
        for (const s of Array.from(db.objectStoreNames)) n += await new Promise<number>((ok) => { const r = db.transaction(s).objectStore(s).count(); r.onsuccess = () => ok(r.result) })
      }
      return n
    })).toBe(0)
    expect(errors).toEqual([])
    await page.context().close()
  })
}

test('on Android there is a way to photos the gallery does not show', async ({ browser }) => {
  for (const [width, height] of [[320, 568], PHONE]) {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/145 Mobile Safari/537.36' }), page = await ctx.newPage()
    await page.goto('/')
    await choose(page, SIX.slice(0, 2)); await make(page, 'Goa'); await opened(page)
    await choose(page, [SIX[2], P('RAW_0007.DNG')], 'Add from files')
    await expect(page.getByTestId('copy-notice')).toContainText('2 photos added')
    await opened(page); await page.getByRole('button', { name: 'Add from files' }).scrollIntoViewIfNeeded(); await fits(page, `Pick ${width}`); await shot(page, 'pick-files')
    await ctx.close()
  }
})
