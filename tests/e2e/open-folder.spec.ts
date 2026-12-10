import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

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
