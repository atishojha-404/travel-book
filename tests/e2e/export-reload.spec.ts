// An export that lacks a part of the app: the button beside the words loads the page anew, and leads back to Export. And
// what the server does not have is named, not left out without a word.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const NAMES = ['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG', 'IMG_0004.JPG']
const PART = '**/assets/{export,bookletPdf}-*.js'
type Kind = 'kept on the device' | 'in a folder' | 'in a folder that is only read'

async function open(page: Page, kind: Kind) {
  if (kind === 'in a folder') { await page.getByRole('button', { name: 'Open trip folder' }).click(); return }
  const device = kind === 'kept on the device', chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: device ? 'Choose photos' : 'Open trip folder' }).click()
  await (await chooser).setFiles(device ? NAMES.map((n) => `${TRIP}/${n}`) : TRIP)
  if (!device) return
  const d = page.getByRole('dialog', { name: 'Name your trip' })
  await d.getByLabel('Name').fill('Goa'); await d.getByRole('button', { name: 'Make this trip' }).click()
}
async function start(page: Page, kind: Kind) {
  await page.addInitScript((folder) => {
    if (!folder) delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
    else (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Goa', { create: true })
  }, kind === 'in a folder')
  await page.goto('/')
  if (kind === 'in a folder') await page.evaluate(async (files) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Goa', { create: true })
    for (const [name, b64] of files) {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); await w.close()
    }
  }, NAMES.map((n) => [n, readFileSync(`${TRIP}/${n}`).toString('base64')] as const))
  await open(page, kind)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
}
const step = (page: Page, name: string) => page.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name }).click()

for (const kind of ['kept on the device', 'in a folder', 'in a folder that is only read'] as const) {
  test(`after "reload the page" a trip ${kind} is back at Export with its last change`, async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message))
    await page.route(PART, (r) => r.abort())
    await start(page, kind); await step(page, 'Export')
    await page.getByRole('button', { name: 'Export PDFs' }).click()
    await expect(page.getByTestId('export-status')).toHaveText('A newer version of the app is out. Your book is safe: reload the page, then export again.')
    await page.getByRole('spinbutton', { name: 'Safe margin (mm)', exact: true }).fill('9') // a moment old
    await page.unroute(PART)
    const loaded = page.waitForEvent('load'); await page.getByRole('button', { name: 'Reload the page' }).click(); await loaded
    if (kind !== 'kept on the device') { await open(page, kind); await page.getByRole('button', { name: 'Continue where you left off' }).click() }
    await expect(page.getByRole('heading', { name: 'Export PDFs' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('spinbutton', { name: 'Safe margin (mm)', exact: true })).toHaveValue('9')
    await page.getByRole('button', { name: 'Export PDFs' }).click(); await expect(page.getByTestId('export-result')).toBeVisible({ timeout: 30_000 })
    // Only that once: another reload starts as always.
    await page.reload(); await expect(page.getByRole('button', { name: 'Open trip folder' })).toBeVisible(); await page.waitForTimeout(500)
    await expect(page.getByRole('heading', { name: 'Export PDFs' })).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('a paper the server does not have is named after the export', async ({ page }) => {
  await start(page, 'kept on the device')
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('radiogroup', { name: 'Paper type' }).getByRole('radio', { name: 'Watercolour' }).click()
  await page.route('**/papers*/**', (r) => r.fulfill({ status: 404, body: 'not found' }))
  await step(page, 'Export'); await page.getByRole('button', { name: 'Export PDFs' }).click()
  await expect(page.getByTestId('export-missing-art')).toHaveText(['Watercolour paper'], { timeout: 30_000 })
})

const margin = (p: Page) => p.getByRole('spinbutton', { name: 'Safe margin (mm)', exact: true })
for (const kind of ['kept on the device', 'in a folder'] as const) {
  test(`a window that changed nothing does not put its old book over the newer one of another window: a trip ${kind}`, async ({ page, context }) => {
    await page.route(PART, (r) => r.abort())
    await start(page, kind); await step(page, 'Export')
    await margin(page).fill('4'); await page.waitForTimeout(1500) // kept: nothing is unsaved here any more
    await page.getByRole('button', { name: 'Export PDFs' }).click(); await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible()

    const two = await context.newPage()
    if (kind === 'in a folder') await two.addInitScript(() => { (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Goa', { create: true }) })
    await two.goto('/')
    if (kind === 'in a folder') { await two.getByRole('button', { name: 'Open trip folder' }).click(); await two.getByRole('button', { name: 'Continue where you left off' }).click() }
    else await two.getByRole('button', { name: 'Continue Goa' }).click()
    await expect(two.getByTestId('editor')).toBeVisible(); await step(two, 'Export')
    await margin(two).fill('9'); await margin(two).blur(); await two.waitForTimeout(1500); await two.close()

    const loaded = page.waitForEvent('load'); await page.getByRole('button', { name: 'Reload the page' }).click(); await loaded
    if (kind === 'in a folder') { await open(page, kind); await page.getByRole('button', { name: 'Continue where you left off' }).click() }
    await expect(margin(page)).toHaveValue('9', { timeout: 15_000 })
  })
}

test('a book from a travelbook.json chosen by hand is still there after "reload the page"', async ({ page, browser }, info) => {
  const kind = 'in a folder that is only read'
  await start(page, kind); await step(page, 'Export'); await margin(page).fill('9'); await margin(page).blur()
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: /^(Save|Download)/ }).first().click()
  const file = info.outputPath('travelbook.json'); await (await dl).saveAs(file)
  // Another browser, which knows nothing of it.
  const other = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage()
  await other.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await other.route(PART, (r) => r.abort()); await other.goto('/')
  await other.getByTestId('project-input').setInputFiles(file); await expect(other.getByText('Using travelbook.json.')).toBeVisible()
  await open(other, kind); await other.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(other.getByTestId('editor')).toBeVisible(); await step(other, 'Export')
  await other.getByRole('button', { name: 'Export PDFs' }).click()
  const loaded = other.waitForEvent('load'); await other.getByRole('button', { name: 'Reload the page' }).click(); await loaded
  await open(other, kind); await other.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(other.getByRole('heading', { name: 'Export PDFs' })).toBeVisible({ timeout: 15_000 }); await expect(margin(other)).toHaveValue('9')
  await other.context().close()
})
