import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

test('opens a trip folder through the <input webkitdirectory> fallback and shows thumbnails', async ({ page }) => {
  // Force the read-only fallback used by browsers without the File System Access API.
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')

  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)

  // 6 JPG + 1 HEIC + 1 DNG; the MOV and AAE are ignored.
  const thumbs = page.getByTestId('thumb')
  await expect(thumbs).toHaveCount(8, { timeout: 20_000 })
  for (const t of await thumbs.all()) await expect(t).toBeVisible()
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done')
  await expect(page.getByTestId('thumb-error')).toHaveCount(0)

  // Poll until each image has actually loaded, so natural sizes are never read as 0x0.
  const size = (id: string) => page.locator(`[data-id="${id}"]`).evaluate((img: HTMLImageElement) =>
    img.complete && img.naturalWidth > 0 ? [img.naturalWidth, img.naturalHeight] : null)
  await expect.poll(() => size('IMG_0001.JPG')).toEqual([512, 384])
  await expect.poll(() => size('IMG_0003.JPG')).toEqual([384, 512]) // EXIF orientation 6 applied
  await expect.poll(() => size('pillow-heif-RGB_8__128x128.heic')).toEqual([128, 128]) // decoded by libheif WASM
  await expect.poll(() => size('RAW_0007.DNG')).toEqual([512, 384]) // embedded JPEG preview
  expect(errors).toEqual([])
})

test('a folder the browser refuses opens read-only from the link, and a saved travelbook.json is offered', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // showDirectoryPicker stays defined, but the browser would refuse the folder.
  await page.addInitScript(() => {
    ;(window as unknown as { showDirectoryPicker: () => Promise<never> }).showDirectoryPicker = async () => { throw new DOMException('refused', 'SecurityError') }
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const open = async (dir: string) => {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: "Can't choose your folder? Open it read-only" }).click()
    await (await chooser).setFiles(dir)
  }

  await open(TRIP)
  await expect(page.getByTestId('thumb')).toHaveCount(8, { timeout: 20_000 })
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click() // read-only folder: downloads
  const d = await download
  expect(d.suggestedFilename()).toBe('travelbook.json')

  // The same photos with that file inside: opening it read-only offers to continue.
  const tmp = mkdtempSync(join(tmpdir(), 'tb-readonly-'))
  try {
    const copy = join(tmp, 'trip')
    cpSync(TRIP, copy, { recursive: true })
    await d.saveAs(join(copy, 'travelbook.json'))
    await page.reload()
    await open(copy)
    await expect(page.getByText(/saved book for this trip \(travelbook\.json\)/)).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Continue where you left off' }).click()
    await expect(page.getByTestId('editor')).toBeVisible()
    await expect(page.getByTestId('project-status')).toHaveText(/^Downloaded today at/) // this browser knows it for its own download
  } finally { rmSync(tmp, { recursive: true, force: true }) }
  expect(errors).toEqual([])
})

test('Change folder offers both ways in; cancelling keeps the book, and read-only opens another trip', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // The browser can write to folders, but the person always cancels its picker.
  await page.addInitScript(() => {
    ;(window as unknown as { showDirectoryPicker: () => Promise<never> }).showDirectoryPicker = async () => { throw new DOMException('cancelled', 'AbortError') }
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const readOnly = "Can't choose your folder? Open it read-only"
  const first = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: readOnly }).click()
  await (await first).setFiles(TRIP)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  const change = page.getByRole('button', { name: 'Change folder' })
  const dialog = page.getByRole('dialog', { name: 'Change folder' })
  await change.click()
  await dialog.getByRole('button', { name: 'Open trip folder' }).click()
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('editor')).toBeVisible()
  await expect(change).toBeFocused()

  await change.click()
  const second = page.waitForEvent('filechooser') // the real picker: it opens only for a click
  await dialog.getByRole('button', { name: readOnly }).click()
  await (await second).setFiles(fileURLToPath(new URL('../fixtures/trip-gps', import.meta.url)))
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('editor')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  expect(errors).toEqual([])
})
