import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import jsQR from 'jsqr'
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))
const LINK = 'https://example.com/trip-video?t=42'

// A sharper screenshot, so a small rotated code has enough pixels per module to decode.
test.use({ deviceScaleFactor: 3 })

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('add a QR code on kraft paper, rotate it, decode it from a screenshot, and export it', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
    ;(window as { __tbTrace?: unknown[] }).__tbTrace = []
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  // A content spread: the right-hand page is active; give it kraft paper.
  await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('button', { name: 'Next spread' }).click()
  const right = page.getByTestId('spread').getByTestId('page').nth(1)
  await expect(right).toHaveAttribute('data-kind', 'content')
  const paper = page.getByRole('radiogroup', { name: 'Paper type' }).getByRole('radio', { name: 'Kraft' })
  await paper.click()
  await expect(paper).toHaveAttribute('aria-checked', 'true')

  // The form: a bad link keeps Add off, a good one adds a code with the default caption.
  await page.getByRole('button', { name: 'Add QR code' }).click()
  const form = page.getByRole('dialog', { name: 'Add QR code' })
  await form.getByRole('textbox', { name: 'Link' }).fill('example.com')
  await form.getByRole('textbox', { name: 'Caption' }).focus() // the message shows once the field loses focus
  await expect(form.getByText('Paste a link that starts with https:// (200 characters at most).')).toBeVisible()
  await expect(form.getByRole('button', { name: 'Add', exact: true })).toBeDisabled()
  await form.getByRole('textbox', { name: 'Link' }).fill(LINK)
  await expect(form.getByRole('textbox', { name: 'Caption' })).toHaveValue('Scan to watch')
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(form).toHaveCount(0)

  const code = right.locator('[data-testid="el"][data-type="qr"]')
  await expect(code).toHaveCount(1)
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  await expect(inspector.getByRole('heading', { name: 'QR code' })).toBeVisible()
  const rotation = inspector.getByRole('spinbutton', { name: 'Rotation (°)' })
  await rotation.fill('8')
  await rotation.press('Enter')
  await expect(code).toHaveCSS('transform', /matrix/)

  // Deselect (click the paper away from the code) so no handles sit on it, then photograph the code.
  await right.click({ position: { x: 4, y: 4 } })
  await expect(inspector.getByRole('heading', { name: 'QR code' })).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  const shot = await code.getByTestId('qr').screenshot({ path: LOCAL + 'e2e-qr.png' })
  const { data, info } = await sharp(shot).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const found = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height)
  expect(found?.data).toBe(LINK)

  // Export: the PDF draws it, and the trace names its link and caption.
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  await (await download).saveAs(LOCAL + 'e2e-qr.pdf')
  expect((await PDFDocument.load(readFileSync(LOCAL + 'e2e-qr.pdf'))).getPageCount()).toBeGreaterThanOrEqual(4)
  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: { type: string; url?: string; caption?: string }[] }).__tbTrace)
  expect(trace).toContainEqual({ page: expect.any(Number), type: 'qr', url: LINK, caption: 'Scan to watch' })
  expect(errors).toEqual([])
})
