import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

// A book kept only in the browser: the words beside Save, the one line that asks for a download, and the request to
// keep the storage, in a browser that opens folders read-only. Then a folder the app can write to, which gets none of it.
const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LINE = /^This book is kept in your browser, which can clear it/

const countRequests = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { asked: number }
  w.asked = 0
  navigator.storage.persist = async () => { w.asked++; return false }
})
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: number }).asked)
const status = (page: Page) => page.getByTestId('project-status')
const line = (page: Page) => page.getByTestId('backup-line')
/** On a phone, Add text and how the autosave stands are in drawers. */
const onPhone = async (page: Page) => (await page.locator('html').getAttribute('data-size')) === 'small'
const inBar = (page: Page, name: string) => page.getByRole('toolbar', { name: 'Editor' }).getByRole('button', { name, exact: true })
async function autosaved(page: Page) {
  const phone = await onPhone(page)
  if (phone) await inBar(page, 'More').click()
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })
  if (phone) await inBar(page, 'More').click()
}
const top = async (page: Page) => (await page.getByTestId('editor').boundingBox())!.y

async function open(page: Page) {
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}
async function cont(page: Page) {
  await open(page)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
}
async function edit(page: Page) {
  if (await onPhone(page)) {
    await inBar(page, 'Add').click()
    await page.locator('.tb-drawer').getByRole('button', { name: 'Text', exact: true }).click()
  } else await page.getByRole('button', { name: 'Add text' }).click()
  await page.keyboard.press('Escape')
}

for (const [name, viewport] of [['wide', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`read-only folder (${name}): the words are true, the line comes with a screen and never moves the page`, async ({ browser }) => {
    test.setTimeout(120_000)
    const ctx = await browser.newContext({ viewport })
    const page = await ctx.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
    await countRequests(page)
    const day = (d: number, h: number, m: number) => page.clock.setFixedTime(new Date(2026, 11, d, h, m))
    await day(1, 14, 5)

    await open(page)
    await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
    await expect(status(page)).toHaveText('Not backed up')
    await expect(line(page)).toHaveCount(0)
    expect(await asked(page)).toBe(0)
    await page.getByRole('button', { name: 'Build book' }).click()
    await expect(page.getByTestId('editor')).toBeVisible()
    await expect(line(page).getByRole('status')).toHaveText(LINE)
    expect(await asked(page)).toBe(1)

    // Saving from the line, and an edit after it, leave the page where it is.
    const y = await top(page)
    const download = page.waitForEvent('download')
    await line(page).getByRole('button').first().click()
    expect((await download).suggestedFilename()).toBe('travelbook.json')
    await expect(status(page)).toHaveText('Downloaded today at 14:05')
    await expect(line(page).getByRole('status')).toHaveText(/^A copy was downloaded at 14:05\./)
    expect(await top(page)).toBe(y)
    await edit(page)
    await expect(status(page)).toHaveText('Changed since your download')
    expect(await top(page)).toBe(y)
    await page.keyboard.press('Control+z')
    await expect(status(page)).toHaveText('Downloaded today at 14:05')
    await autosaved(page)

    // The next day it is still the downloaded book: no line. Then it changes.
    await day(2, 9, 0)
    await cont(page)
    await expect(status(page)).toHaveText('Downloaded yesterday at 14:05')
    await expect(line(page)).toHaveCount(0)
    expect(await asked(page)).toBe(1)
    const y2 = await top(page)
    await edit(page)
    await expect(status(page)).toHaveText('Changed since your download')
    expect(await top(page)).toBe(y2)
    await autosaved(page)
    await day(3, 9, 0)
    await cont(page)
    await expect(status(page)).toHaveText('Changed since your download')
    await expect(line(page)).toHaveCount(0) // the copy is two days old

    // Over three days: the line is back. Closed, it stays closed until the book changes again.
    await day(5, 9, 0)
    await cont(page)
    await expect(line(page).getByRole('status')).toHaveText(LINE)
    await page.getByRole('button', { name: 'Close this message' }).click()
    await expect(line(page)).toHaveCount(0)
    await autosaved(page)
    await day(6, 9, 0)
    await cont(page)
    await expect(line(page)).toHaveCount(0)
    await edit(page)
    await autosaved(page)
    await cont(page)
    await expect(line(page)).toBeVisible()
    expect(errors).toEqual([])
    await ctx.close()
  })
}

test('a folder Save writes into: the browser is asked once, and nothing else is new', async ({ page }) => {
  test.setTimeout(120_000)
  await countRequests(page)
  await page.addInitScript(() => {
    ;(window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-backup', { create: true })
  })
  await page.goto('/')
  await page.evaluate(async (files: Record<string, string>) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-backup', { create: true })
    for (const [name, b64] of Object.entries(files)) {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
      await w.close()
    }
  }, Object.fromEntries(['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG'].map((n) => [n, readFileSync(`${TRIP}/${n}`).toString('base64')])))
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  expect(await asked(page)).toBe(1)
  await expect(line(page)).toHaveCount(0)
  await expect(status(page)).toHaveText('Unsaved changes')
  await autosaved(page)
  await page.reload()
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(line(page)).toHaveCount(0)
  await expect(status(page)).toHaveText('Unsaved changes')
})
