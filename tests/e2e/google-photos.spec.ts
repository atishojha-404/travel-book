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
    test.setTimeout(180_000)
    const files = await zips(info)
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
      await guide(page); await chooseZips(page, files)
      const d = page.getByRole('dialog', { name: 'Name your trip' })
      await expect(d).toContainText('Which folders of the zip?'); await look('name')
      await d.getByRole('button', { name: 'Make this trip' }).click(); await opened(page)
      await look('pick')
      await page.context().close()
    }
  })
}
