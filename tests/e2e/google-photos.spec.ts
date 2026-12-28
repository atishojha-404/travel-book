// Photos from Google Photos: the guide, zips chosen or dropped as they are, and an unpacked download opened as a folder.
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { writePhoto } from '../fixtures/chat-trip'
import { takeout } from '../fixtures/takeout'
import { makeZip, type Entry } from '../fixtures/zip'
import { small, sticksOut } from './controls'

const SIZES = [[320, 568], [390, 844], [844, 390], [820, 1180], [1440, 900]] as const
type Dim = readonly [number, number]
const SHOTS = process.env.SHOTS // where to put pictures of the screens, when someone wants to look at them
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }) }

// Another part of the world, so that a day told by this computer's clock would be wrong.
async function start(browser: Browser, [width, height]: Dim = [1440, 900], colorScheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const touch = width < 1200, ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, timezoneId: 'America/Los_Angeles', colorScheme })
  const page = await ctx.newPage()
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  return page
}
async function download(info: TestInfo): Promise<{ one: Entry[]; two: Entry[] }> {
  const shots: Uint8Array[] = []
  for (let i = 0; i < 7; i++) { const to = info.outputPath(`shot-${i}.jpg`); await writePhoto(to, i); shots.push(new Uint8Array(readFileSync(to))) }
  return takeout((n) => shots[n])
}
async function zips(info: TestInfo): Promise<string[]> {
  const { one, two } = await download(info)
  return [['takeout-20250110T101500Z-1-001.zip', makeZip(one, { zip64: true })] as const, ['takeout-20250110T101500Z-1-002.zip', makeZip(two)] as const]
    .map(([name, bytes]) => { const to = info.outputPath(name); writeFileSync(to, bytes); return to })
}
const opened = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
async function chooseZips(page: Page, files: string[], button = 'Choose the zip') {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button }).click()
  await (await chooser).setFiles(files)
}
const guide = async (page: Page) => { await page.getByRole('button', { name: 'Photos in Google Photos?' }).click(); return page.getByRole('dialog', { name: 'Photos in Google Photos?' }) }
const chooseGuide = async (page: Page, files: string[]) => { await guide(page); await chooseZips(page, files) }
/** The days on Pick with how many photos each has. */
const days = (page: Page) => page.locator('.tb-pick__day', { hasText: /^Day/ }).allTextContents().then((all) => all.map((t) => t.replace(/ \d+\/(\d+) picked$/, ': $1')))
const NEPAL = ['Day 1 · 5 Nov 2024: 1', 'Day 2 · 6 Nov 2024: 2', 'Day 3 · 7 Nov 2024: 2']

test('two parts of a download, as they are, become a book on the right days that is there the next time', async ({ browser }, info) => {
  test.setTimeout(120_000)
  const page = await start(browser), errors: string[] = [], outside: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => { if (!/^(http:\/\/localhost|blob:|data:)/.test(r.url())) outside.push(r.url()) })
  const files = await zips(info)
  await guide(page)
  await chooseZips(page, files)
  const d = page.getByRole('dialog', { name: 'Name your trip' })
  await expect(d.getByLabel('Name')).toHaveValue('Nepal 2024')
  await expect(d).toContainText('5 photos')
  await d.getByRole('button', { name: 'Make this trip' }).click()
  await opened(page)
  await expect(page.getByTestId('copy-notice')).toContainText('5 photos added. Of 1 photo edited in Google Photos the edited copy is used.')
  // 18:30 in world time on the 5th is already the 6th in Nepal, and still the 5th in Los Angeles.
  await expect.poll(() => days(page)).toEqual(NEPAL)
  await expect(page.getByTestId('dates')).toContainText('Date from Google Photos (5)')
  await expect(page.getByText(/came without the places/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.waitForTimeout(1500)
  await page.reload()
  await page.getByRole('button', { name: 'Continue Nepal 2024' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await opened(page)
  await expect(page.getByTestId('photo-missing')).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name: 'Pick' }).click()
  await expect.poll(() => days(page)).toEqual(NEPAL)
  expect(errors).toEqual([]); expect(outside).toEqual([])
  await page.context().close()
})

test('a part that came first alone gets its dates when the other is added', async ({ browser }, info) => {
  const page = await start(browser), [one, two] = await zips(info)
  await guide(page); await chooseZips(page, [two])
  const d = page.getByRole('dialog', { name: 'Name your trip' })
  await expect(d).toContainText('part 1 seems to be missing')
  await d.getByRole('button', { name: 'Make this trip' }).click(); await opened(page)
  await expect(page.getByTestId('dates-text')).toHaveText('4 photos have no date')
  await chooseZips(page, [one, two], 'Add from a zip')
  await page.getByRole('dialog', { name: 'Add from a zip' }).getByRole('button', { name: 'Add these photos' }).click()
  await expect(page.getByTestId('copy-notice')).toContainText('1 photo added. 4 were there already. 4 of them now have their dates or places from Google Photos.')
  await opened(page)
  await expect.poll(() => days(page)).toEqual(NEPAL)
  await page.context().close()
})

test('a copy from zips that was cut short names the button that goes on, and that button does', async ({ browser }, info) => {
  const page = await start(browser), files = await zips(info)
  await page.addInitScript(() => { // from the next load on each photo takes a while, as on a slow phone
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function (this: Blob) { if (this.size <= 16) await new Promise((ok) => setTimeout(ok, 700)); return read.call(this) }
  })
  await page.reload()
  await guide(page); await chooseZips(page, files)
  await page.getByRole('button', { name: 'Make this trip' }).click()
  await expect(page.getByText(/^[1-4] of 5 photos copied/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click(); await opened(page)
  const note = page.getByText('Not all photos of this trip were copied.')
  await expect(note).toHaveText('Not all photos of this trip were copied. Press Add from a zip and choose it again: those already here are skipped.')
  await chooseZips(page, files, 'Add from a zip')
  await page.getByRole('dialog', { name: 'Add from a zip' }).getByRole('button', { name: 'Add these photos' }).click()
  await expect(page.getByTestId('copy-notice')).toContainText(/(was|were) there already/, { timeout: 15_000 })
  await expect(note).toHaveCount(0)
  await opened(page)
  await expect.poll(() => days(page)).toEqual(NEPAL)
  await page.context().close()
})

/** Drops files on the page as they are; a name in `folders` is a folder's. */
async function dropFiles(page: Page, files: { name: string; path?: string }[], folders: string[] = []) {
  const data = await page.evaluateHandle(({ all, folders }) => {
    const t = new DataTransfer()
    for (const f of all) t.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.name.endsWith('.zip') ? 'application/zip' : f.name.endsWith('.jpg') ? 'image/jpeg' : '' }))
    const entry = DataTransferItem.prototype.webkitGetAsEntry
    DataTransferItem.prototype.webkitGetAsEntry = function () { const name = this.getAsFile()?.name; return name && folders.includes(name) ? { isDirectory: true, name } as FileSystemEntry : entry.call(this) }
    return t
  }, { all: files.map((f) => ({ name: f.name, b64: f.path ? readFileSync(f.path).toString('base64') : '' })), folders })
  await page.dispatchEvent('body', 'dragover', { dataTransfer: data })
  await page.dispatchEvent('body', 'drop', { dataTransfer: data })
}
/** Makes a trip of the zips, breaking off by a reload when so many photos were copied, and opens it. */
async function cutShort(page: Page, files: string[], at: RegExp) {
  await page.addInitScript(() => { // from the next load on each photo takes a while, as on a slow phone
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function (this: Blob) { if (this.size <= 16) await new Promise((ok) => setTimeout(ok, 500)); return read.call(this) }
  })
  await page.reload()
  await guide(page); await chooseZips(page, files)
  await page.getByRole('button', { name: 'Make this trip' }).click()
  await expect(page.getByText(at)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click(); await opened(page)
}
const addNow = (page: Page) => page.getByRole('dialog', { name: 'Add from a zip' }).getByRole('button', { name: 'Add these photos' }).click()

test('a part added by itself dates the photos that are here, and one of only JSON files does so too', async ({ browser }, info) => {
  const page = await start(browser), [one, two] = await zips(info)
  await guide(page); await chooseZips(page, [two])
  const d = page.getByRole('dialog', { name: 'Name your trip' })
  await expect(d).toContainText('You can also add it later, with Add from a zip on Pick.'); await shot(page, 'missing-part-1440')
  await d.getByRole('button', { name: 'Make this trip' }).click(); await opened(page)
  await chooseZips(page, [one], 'Add from a zip'); await addNow(page)
  await expect(page.getByTestId('copy-notice')).toContainText('1 photo added. 4 photos of this trip now have their dates or places from Google Photos.')
  await opened(page)
  await expect.poll(() => days(page)).toEqual(NEPAL)
  await page.context().close()

  const next = await start(browser), only = info.outputPath('takeout-20250110T101500Z-1-003.zip')
  writeFileSync(only, makeZip((await download(info)).one.filter((e) => !(e.name as string).endsWith('.jpg'))))
  await chooseGuide(next, [only])
  await expect(next.getByRole('alert')).toContainText('only the small files that say when and where photos were taken'); await shot(next, 'json-only-1440')
  await chooseGuide(next, [two])
  await next.getByRole('button', { name: 'Make this trip' }).click(); await opened(next)
  await chooseZips(next, [only], 'Add from a zip')
  await expect(next.getByTestId('copy-notice')).toContainText('4 photos of this trip now have their dates or places from Google Photos.'); await shot(next, 'dated-later-1440')
  await expect.poll(async () => (await days(next)).length).toBe(3)
  await next.context().close()
})

test('a trip cut short goes on from the same zip with room for only what lacks', async ({ browser }, info) => {
  const page = await start(browser), files = await zips(info)
  await cutShort(page, files, /^4 of 5 photos copied/)
  // As full as can be: room for one of these photos, not for all, and none to spare.
  await page.evaluate(() => { navigator.storage.estimate = async () => ({ quota: 100_000, usage: 0 }) })
  await chooseZips(page, files, 'Add from a zip')
  await expect(page.getByRole('dialog', { name: 'Add from a zip' })).toContainText('There is little room left'); await shot(page, 'little-room-1440')
  await addNow(page)
  await expect(page.getByTestId('copy-notice')).toContainText('1 photo added. 4 were there already.', { timeout: 15_000 })
  await expect(page.getByText('Not all photos of this trip were copied.')).toHaveCount(0)
  await opened(page)
  await expect.poll(() => days(page)).toEqual(NEPAL)
  await page.context().close()
})

test('another part does not clear the mark of one that was cut short', async ({ browser }, info) => {
  const page = await start(browser), { two } = await download(info), dir = 'Takeout/Google Photos/Trek/'
  const pics = two.filter((e) => (e.name as string).endsWith('.jpg')).slice(0, 5).map((e) => e.data!)
  const zip = (part: number, some: typeof pics) => { const to = info.outputPath(`takeout-20250110T101500Z-1-00${part}.zip`); writeFileSync(to, makeZip(some.map((data, i) => ({ name: `${dir}p${part}-${i}.jpg`, data })))); return to }
  const first = zip(1, pics.slice(0, 3)), second = zip(2, pics.slice(3))
  await cutShort(page, [first], /^1 of 3 photos copied/)
  const note = page.getByText('Not all photos of this trip were copied.')
  await expect(note).toBeVisible()
  await chooseZips(page, [second], 'Add from a zip'); await addNow(page)
  await expect(page.getByTestId('copy-notice')).toContainText('2 photos added.', { timeout: 15_000 })
  await opened(page); await expect(note).toBeVisible()
  await chooseZips(page, [first], 'Add from a zip'); await addNow(page)
  await expect(page.getByTestId('copy-notice')).toContainText(/[12] photos? added\./, { timeout: 15_000 })
  await opened(page); await expect(note).toHaveCount(0)
  await page.context().close()
})

test('chosen photos cut short are complete when they come again under other names, as phones give them', async ({ browser }, info) => {
  const page = await start(browser), shots = (await download(info)).two.filter((e) => /^Takeout.Google Photos.Nepal.*\.jpg$/.test(e.name as string))
  const under = (from: number) => shots.map((e, i) => ({ name: `${from + i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(e.data as Uint8Array) }))
  const choose = async (button: string, from: number) => { const c = page.waitForEvent('filechooser'); await page.getByRole('button', { name: button, exact: true }).click(); await (await c).setFiles(under(from)) }
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function (this: Blob) { if (this.size <= 16) await new Promise((ok) => setTimeout(ok, 500)); return read.call(this) }
  })
  await page.reload()
  await choose('Choose photos', 100000010); await page.getByRole('button', { name: 'Make this trip' }).click()
  await expect(page.getByText(/^2 of 5 photos copied/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click(); await opened(page)
  const note = page.getByText('Not all photos of this trip were copied.')
  await expect(note).toBeVisible()
  await choose('Add photos', 100000020)
  await expect(page.getByTestId('copy-notice')).toContainText('there already', { timeout: 15_000 })
  await opened(page); await expect(note).toHaveCount(0)
  await page.context().close()
})

for (const dim of [[390, 844], [1440, 900]] as const) {
  test(`dates alone can be had from a zip whose photos are not wanted (${dim.join('x')})`, async ({ browser }, info) => {
    const page = await start(browser, dim), { one, two } = await download(info), at = (n: number) => info.outputPath(`takeout-20250110T101500Z-1-00${n}.zip`)
    const album = (e: Entry) => (e.name as string).includes('/Nepal 2024/')
    writeFileSync(at(2), makeZip(two.filter(album)))
    const [pic] = two.filter((e) => (e.name as string).endsWith('.jpg'))
    writeFileSync(at(1), makeZip([...one.filter((e) => album(e) && (e.name as string).endsWith('.json')), ...['Oslo', 'Rome'].map((n) => ({ name: `Takeout/Google Photos/${n}/${n}.jpg`, data: pic.data }))]))
    await chooseGuide(page, [at(2)])
    await page.getByRole('button', { name: 'Make this trip' }).click(); await opened(page)
    await chooseZips(page, [at(1)], 'Add from a zip')
    const d = page.getByRole('dialog', { name: 'Add from a zip' })
    await expect(d).toContainText('The zip also says when or where 4 photos of this trip were taken.'); await shot(page, `dates-also-${dim.join('x')}`)
    for (const b of await d.getByRole('checkbox').all()) await b.uncheck()
    await expect(d).toContainText('No folder is chosen, but the zip says when or where 4 photos of this trip were taken.'); await shot(page, `dates-only-${dim.join('x')}`)
    expect(await sticksOut(page)).toBeLessThanOrEqual(0)
    await d.getByRole('button', { name: 'Use the dates and places' }).click()
    await expect(page.getByTestId('copy-notice')).toContainText('4 photos of this trip now have their dates or places from Google Photos.')
    await expect.poll(async () => (await days(page)).length).toBe(3)
    await page.context().close()
  })
}

test('the book of a trip from zips opens on the same download unpacked, with every photo', async ({ browser }, info) => {
  test.setTimeout(120_000)
  const page = await start(browser), files = await zips(info), { one, two } = await download(info), dir = info.outputPath('Unpacked')
  await chooseGuide(page, files)
  await page.getByRole('button', { name: 'Make this trip' }).click(); await opened(page)
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  const saved = page.waitForEvent('download'), json = info.outputPath('travelbook.json')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await (await saved).saveAs(json)
  await page.context().close()
  for (const e of [...one, ...two]) { const to = join(dir, e.name as string); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, e.data!) }
  const next = await start(browser), chooser = next.waitForEvent('filechooser')
  await next.getByTestId('project-input').setInputFiles(json)
  await next.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await next.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(next.getByText('5 renamed or moved photos found again automatically')).toBeVisible({ timeout: 30_000 })
  await expect(next.getByText(/could not be matched/)).toHaveCount(0)
  await next.context().close()
})

test('a folder dropped with photos is named, and more can be dropped on the dialog', async ({ browser }, info) => {
  const page = await start(browser), [one, two] = await zips(info), d = page.getByRole('dialog', { name: 'Name your trip' })
  await dropFiles(page, [{ name: 'takeout-20250110T101500Z-1-002.zip', path: two }, { name: 'My trip' }], ['My trip'])
  await expect(d).toContainText('The folder "My trip" was left out: open it with Open trip folder, or drop the photos in it.')
  await expect(d).toContainText('part 1 seems to be missing')
  await dropFiles(page, [{ name: 'takeout-20250110T101500Z-1-001.zip', path: one }])
  await expect(d).toContainText('5 photos'); await expect(d).not.toContainText('missing')
  await expect(page.getByText('Drop the zip or the photos here')).toHaveCount(0)
  await shot(page, 'folder-left-1440')
  await d.getByRole('button', { name: 'Make this trip' }).click(); await opened(page)
  await expect(page.getByTestId('copy-notice')).toContainText('The folder "My trip" was left out')
  await page.context().close()
})

test('parts unpacked beside each other open as a folder, without a copy; originals are offered apart', async ({ browser }, info) => {
  const page = await start(browser), { one, two } = await download(info), dir = info.outputPath('My download')
  for (const [part, entries] of [['part 1', one], ['part 2', two]] as const) for (const e of entries) {
    const to = join(dir, part, e.name as string)
    mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, e.data!)
  }
  const chooser = page.waitForEvent('filechooser')
  await (await guide(page)).getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await opened(page)
  await expect.poll(() => days(page)).toEqual(NEPAL)
  await expect(page.getByRole('heading', { name: /^Other versions 6 not used/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Videos 1 not used/ })).toHaveCount(1)
  await shot(page, 'folder-pick-1440')
  await page.getByRole('button', { name: /Nepal 2024\/lake\.jpg,.* not picked/ }).click()
  await expect(page.getByRole('heading', { name: /^Other versions 5 not used/ })).toBeVisible()
  await expect.poll(async () => (await days(page))[2]).toBe('Day 3 · 7 Nov 2024: 3')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('heading', { name: /^Other versions 6 not used/ })).toBeVisible()
  await page.context().close()
})

test('a folder with only zips in it says what to do', async ({ browser }, info) => {
  const page = await start(browser), dir = info.outputPath('Downloads')
  mkdirSync(dir); writeFileSync(join(dir, 'takeout-001.zip'), makeZip([{ name: 'a.jpg', data: 'a' }]))
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await expect(page.getByRole('alert')).toContainText('no photos, only zip files')
  await page.context().close()
})

test('a zip dropped on the start screen is taken', async ({ browser }, info) => {
  const page = await start(browser), [, two] = await zips(info)
  const data = await page.evaluateHandle((b64) => {
    const t = new DataTransfer()
    t.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'Nepal-001.zip', { type: 'application/zip' }))
    return t
  }, readFileSync(two).toString('base64'))
  await page.dispatchEvent('main', 'dragover', { dataTransfer: data })
  await expect(page.getByText('Drop the zip or the photos here')).toBeVisible()
  await shot(page, 'drop-1440')
  await page.dispatchEvent('main', 'drop', { dataTransfer: data })
  await expect(page.getByText('Drop the zip or the photos here')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Name your trip' })).toContainText('4 photos')
  await page.context().close()
})

for (const scheme of ['light', 'dark'] as const) {
  test(`every screen fits every size, with controls for a finger (${scheme})`, async ({ browser }, info) => {
    test.setTimeout(240_000)
    const files = await zips(info), { one, two } = await download(info), dir = info.outputPath('My download')
    // A part that lacks, and a folder with nothing for us in it: all that the dialog can have to say.
    const odd = info.outputPath('takeout-20250110T101500Z-1-004.zip'); writeFileSync(odd, makeZip([{ name: 'Takeout/Hampi/b.webp', data: 'x' }, { name: 'Takeout/Hampi/more.zip', data: 'x' }]))
    for (const e of [...one, ...two]) { const to = join(dir, e.name as string); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, e.data!) }
    for (const dim of SIZES) {
      const page = await start(browser, dim, scheme), name = `${dim.join('x')}-${scheme}`
      const look = async (where: string) => {
        await page.waitForTimeout(150)
        await shot(page, `${where}-${name}`)
        if (dim[0] < 1200) expect(await small(page), `${where} ${name}`).toEqual([])
        expect(await sticksOut(page), `${where} ${name}`).toBeLessThanOrEqual(0)
      }
      await look('start')
      const g = await guide(page); await look('guide')
      await expect(g.getByRole('button', { name: 'Choose the zip' })).toBeInViewport()
      await g.getByText('For a whole album').scrollIntoViewIfNeeded(); await look('guide-end')
      await page.keyboard.press('Escape'); await expect(g).toHaveCount(0)
      await chooseGuide(page, [...files, odd])
      const d = page.getByRole('dialog', { name: 'Name your trip' })
      await expect(d).toContainText('Which folders of the zip?'); await expect(d).toContainText('part 3 seems to be missing'); await look('name')
      await d.getByRole('button', { name: 'Make this trip' }).click(); await opened(page)
      await look('pick')
      await page.context().close()

      const next = await start(browser, dim, scheme), chooser = next.waitForEvent('filechooser')
      await (await guide(next)).getByRole('button', { name: 'Open trip folder' }).click()
      await (await chooser).setFiles(dir); await opened(next)
      const words = next.getByText('Used instead is the copy edited in Google Photos')
      // Only what is near the screen is drawn.
      await expect.poll(async () => { if (!await words.count()) await next.evaluate(() => { for (const e of [document.scrollingElement!, ...Array.from(document.querySelectorAll('*'))]) if (e.scrollHeight > e.clientHeight + 1) e.scrollTop += 250 }); return words.count() }, { intervals: [80] }).toBe(1)
      await words.scrollIntoViewIfNeeded(); await expect(words).toBeVisible(); await next.waitForTimeout(200)
      await shot(next, `others-${name}`)
      // The words are clear of the photos above and below them.
      expect(await words.evaluate((p) => {
        const a = p.closest('.tb-pick__others')!.getBoundingClientRect()
        return Array.from(document.querySelectorAll('.tb-pick [aria-pressed]')).filter((t) => { const b = t.getBoundingClientRect(); return b.width > 60 && b.top < a.bottom - 1 && b.bottom > a.top + 1 && b.left < a.right && b.right > a.left }).length
      }), `others ${name}`).toBe(0)
      await next.context().close()
    }
  })
}
