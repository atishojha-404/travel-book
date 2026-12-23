import { expect, test, type Page } from '@playwright/test'
import { copyFileSync, cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))
const FIXTURES = ['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG', 'IMG_0004.JPG', 'IMG_0005.jpeg', 'IMG_0006.JPG']

const readOnly = (page: Page) => page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })

async function openFolder(page: Page, dir: string) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
}

/** Waits until the debounced autosave of the latest edit has landed in IndexedDB. */
const autosaved = (page: Page) => expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })

async function buildBook(page: Page) {
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
}

test('read-only browser: Save downloads travelbook.json; a reload offers the autosave; the file can be chosen by hand', async ({ browser }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await readOnly(page)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openFolder(page, TRIP)
  await buildBook(page)

  await expect(page.getByTestId('project-status')).toHaveText('Not backed up')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const d = await download
  expect(d.suggestedFilename()).toBe('travelbook.json')
  const saved = LOCAL + 'task-10-downloaded-travelbook.json'
  await d.saveAs(saved)
  await expect(page.getByTestId('project-status')).toHaveText(/^Downloaded today at \d\d:\d\d$/)
  const json = JSON.parse(readFileSync(saved, 'utf8'))
  expect(json.version).toBe(1)
  expect(json.pages.length).toBeGreaterThan(4)
  expect(typeof json.savedAt).toBe('string')

  // Reload: the browser's autosave is offered, and the book is back with its pages.
  await expect.poll(() => page.getByTestId('project-status').textContent()).toMatch(/^Downloaded today/)
  await autosaved(page)
  await page.reload()
  await openFolder(page, TRIP)
  await expect(page.getByText(/book in progress/)).toBeVisible()
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(page.getByTestId('relink-summary')).toHaveCount(0)
  await expect(page.getByTestId('project-status')).toHaveText(/^Downloaded today/) // still the downloaded book

  // A friend with the same photos and the downloaded file: choose the file, then the folder.
  const friend = await browser.newContext()
  const fp = await friend.newPage()
  await readOnly(fp)
  await fp.goto('/')
  await fp.getByTestId('project-input').setInputFiles(saved)
  await expect(fp.getByText('Using task-10-downloaded-travelbook.json.')).toBeVisible()
  await openFolder(fp, TRIP)
  await expect(fp.getByText(/saved book for this trip \(travelbook\.json\)/)).toBeVisible()
  await fp.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(fp.getByTestId('editor')).toBeVisible()
  await expect(fp.getByTestId('project-status')).toHaveText('Matches travelbook.json')
  expect(errors).toEqual([])
  await ctx.close(); await friend.close()
})

test('a renamed photo is relinked and a deleted one is reported and shown as a placeholder', async ({ browser }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  // Save a book from the pristine fixture folder.
  const first = await (await browser.newContext()).newPage()
  await readOnly(first)
  await first.setViewportSize({ width: 1600, height: 900 })
  await first.goto('/')
  await openFolder(first, TRIP)
  await buildBook(first)
  const download = first.waitForEvent('download')
  await first.getByRole('button', { name: 'Save', exact: true }).click()
  const copy = LOCAL + 'e2e-relink-trip'
  rmSync(copy, { recursive: true, force: true })
  cpSync(TRIP, copy, { recursive: true })
  await (await download).saveAs(copy + '/travelbook.json')

  // Rename one photo and delete another, as if the folder had been tidied up.
  renameSync(copy + '/IMG_0002.JPG', copy + '/Goa_sunrise.JPG')
  rmSync(copy + '/IMG_0004.JPG')

  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await readOnly(page)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openFolder(page, copy)
  await expect(page.getByText(/saved book for this trip \(travelbook\.json\)/)).toBeVisible()
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  const summary = page.getByTestId('relink-summary')
  await expect(summary).toContainText('1 renamed or moved photo found again automatically')
  await expect(summary).toContainText('1 photo still missing')
  await expect(page.getByTestId('relinked')).toHaveText('IMG_0002.JPG → Goa_sunrise.JPG')
  await expect(page.getByTestId('relink-missing')).toHaveText('IMG_0004.JPG')
  // Relinking changed the book, so it differs from the file until saved again.
  await expect(page.getByTestId('project-status')).toHaveText('Changed since travelbook.json')

  // The missing photo is a grey placeholder somewhere in the book; the relinked one shows its picture.
  const next = page.getByRole('button', { name: /Next/ })
  let missing = 0
  for (let i = 0; i < 12 && !missing; i++) {
    await page.waitForFunction(() => Array.from(document.images).every((im) => im.complete))
    // Every photo on the spread has settled: a picture or a placeholder.
    const photos = page.getByTestId('spread').locator('[data-testid="el"][data-type="photo"]')
    await expect.poll(async () => (await photos.count()) === (await page.getByTestId('spread').locator('[data-testid="photo-img"], [data-testid="photo-missing"]').count())).toBe(true)
    missing = await page.getByTestId('photo-missing').count()
    if (!missing) { if (await next.isDisabled()) break; await next.click() }
  }
  expect(missing).toBeGreaterThan(0)

  // Export lists it too.
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  expect(errors).toEqual([])
  await ctx.close()
})

test('writable folder: Save and Ctrl+S write travelbook.json into the folder, and a reload reopens it', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  // A real File System Access folder, in the browser's private file system, filled with the fixture photos.
  await page.addInitScript(() => {
    ;(window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-trip', { create: true })
  })
  await page.goto('/')
  await page.evaluate(async (files: Record<string, string>) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-trip', { create: true })
    for (const [name, b64] of Object.entries(files)) {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
      await w.close()
    }
  }, Object.fromEntries(FIXTURES.map((n) => [n, readFileSync(`${TRIP}/${n}`).toString('base64')])))

  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await buildBook(page)
  await expect(page.getByTestId('project-status')).toHaveText('Unsaved changes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByTestId('project-status')).toHaveText('Saved to folder')

  const read = () => page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-trip')
    try { return await (await (await dir.getFileHandle('travelbook.json')).getFile()).text() } catch { return null }
  })
  const first = JSON.parse((await read())!)
  expect(first.version).toBe(1)
  expect(first.pages.length).toBeGreaterThan(4)

  // Change the book (add a crew member), which makes the saved file out of date.
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  await page.getByRole('textbox', { name: 'New person name' }).fill('Asha')
  await page.getByRole('button', { name: 'Add person' }).click()
  await expect(page.getByTestId('project-status')).toHaveText('Unsaved changes')
  await page.keyboard.press('Control+s') // no browser save dialog; the app saves
  await expect(page.getByTestId('project-status')).toHaveText('Saved to folder')
  expect(JSON.parse((await read())!).crew.map((c: { name: string }) => c.name)).toEqual(['Asha'])

  // Saving did not change the folder key: the reload finds the same autosave and file, identical, so one choice.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await autosaved(page)
  await page.reload()
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await expect(page.getByText(/saved book for this trip \(travelbook\.json\)/)).toBeVisible()
  await expect(page.getByRole('button', { name: /instead/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(page.getByTestId('project-status')).toHaveText('Saved to folder')
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  await expect(page.getByTestId('crew-member')).toHaveCount(1)
  expect(errors).toEqual([])
  await ctx.close()
})

test('a damaged travelbook.json is reported, left alone, and only replaced after a confirmation', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.addInitScript(() => {
    ;(window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-bad', { create: true })
  })
  await page.goto('/')
  await page.evaluate(async (files: Record<string, string>) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-bad', { create: true })
    for (const [name, b64] of Object.entries(files)) {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable()
      await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
      await w.close()
    }
  }, { ...Object.fromEntries(FIXTURES.map((n) => [n, readFileSync(`${TRIP}/${n}`).toString('base64')])), 'travelbook.json': Buffer.from('{"version": 1, oops').toString('base64') })

  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await expect(page.getByRole('alert')).toContainText('not valid JSON')
  await expect(page.getByRole('button', { name: 'Continue where you left off' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Start a new book' }).click()
  await buildBook(page)

  const read = () => page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('opfs-bad')
    return (await (await dir.getFileHandle('travelbook.json')).getFile()).text()
  })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Saving replaces it')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId('project-status')).toHaveText('Unsaved changes') // declined: no error, nothing written
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(await read()).toBe('{"version": 1, oops')

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Replace travelbook.json' }).click()
  await expect(page.getByTestId('project-status')).toHaveText('Saved to folder')
  expect(JSON.parse(await read()).version).toBe(1)
  expect(errors).toEqual([])
  await ctx.close()
})

test('the autosave survives OS clutter and a photo added to the folder later; the new photo joins the book', async ({ browser }) => {
  test.setTimeout(120_000)
  // Same folder name ("trip") as the fixture, so this is the same trip to the app.
  const copy = LOCAL + 'e2e-c2/trip'
  rmSync(LOCAL + 'e2e-c2', { recursive: true, force: true })
  mkdirSync(copy, { recursive: true })
  for (const f of FIXTURES) copyFileSync(`${TRIP}/${f}`, `${copy}/${f}`)
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await readOnly(page)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openFolder(page, copy)
  await buildBook(page)
  // An edit that exists only in the autosave (never saved to a file).
  const hero = page.getByTestId('spread').locator('[data-testid="el"][data-type="photo"]').first()
  await hero.click()
  await page.getByRole('textbox', { name: 'Caption' }).fill('Only in the autosave')
  await page.getByRole('textbox', { name: 'Caption' }).press('Enter')
  await autosaved(page)

  // Finder writes .DS_Store, a friend sends one more photo.
  writeFileSync(`${copy}/.DS_Store`, 'finder clutter')
  writeFileSync(`${copy}/Thumbs.db`, 'windows clutter')
  copyFileSync(`${TRIP}/IMG_0003.JPG`, `${copy}/IMG_0099.JPG`)

  await page.reload()
  await openFolder(page, copy)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(hero.getByTestId('caption')).toHaveText('Only in the autosave')
  // The new photo is in the book's photo list: the picker offers it.
  await hero.click()
  await page.getByRole('button', { name: 'Replace photo' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose a photo' }).getByRole('button', { name: 'IMG_0099.JPG' })).toBeVisible()
  expect(errors).toEqual([])
  await ctx.close()
})
