import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

/** Clicks Export PDFs and returns the downloaded zip's entries. */
async function exportZip(page: Page, saveAs: string): Promise<Record<string, Uint8Array>> {
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  const path = LOCAL + saveAs
  await d.saveAs(path)
  expect(d.suggestedFilename()).toBe('trip.zip')
  return unzipSync(new Uint8Array(readFileSync(path)))
}

test('crew of 2 → Export print with per-person copies → 2 PDFs, plus the plain copy when ticked', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })

  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  for (const name of ['Asha', 'सुमन']) {
    await page.getByRole('textbox', { name: 'New person name' }).fill(name)
    await page.getByRole('button', { name: 'Add person' }).click()
  }
  await page.getByTestId('crew-member').nth(1).getByRole('textbox', { name: 'Dedication note' }).fill('धन्यवाद for the long walks')
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  // The cover as the editor shows it, for comparison with the PDF's page 1.
  const cover = page.getByTestId('spread').getByTestId('page').first()
  await expect(cover).toHaveAttribute('data-kind', 'cover')
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete))
  await page.evaluate(() => document.fonts.ready)
  await cover.screenshot({ path: LOCAL + 'task-9-screen-page.png' })

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(page.getByTestId('export-plan')).toHaveText(/^3 PDFs, \d+ pages each, 8 in square \+ 3 mm bleed$/)
  await page.getByRole('radio', { name: /Print/ }).check()
  await page.getByRole('checkbox', { name: /plain copy/i }).uncheck()
  await expect(page.getByTestId('export-plan')).toHaveText(/^2 PDFs,/)

  const two = await exportZip(page, 'task-9-export-2.zip')
  expect(Object.keys(two)).toEqual(['trip - Asha.pdf', 'trip - सुमन.pdf'])
  await expect(page.getByTestId('export-result')).toContainText('2 PDFs downloaded as trip.zip')
  await expect(page.getByTestId('export-file')).toHaveCount(2)

  await page.getByRole('checkbox', { name: /plain copy/i }).check()
  const three = await exportZip(page, 'task-9-export-3.zip')
  expect(Object.keys(three)).toEqual(['trip - Asha.pdf', 'trip - सुमन.pdf', 'trip.pdf'])
  await expect(page.getByTestId('export-result')).toContainText('3 PDFs downloaded as trip.zip')
  // Timing and JS heap of this run, for the task report.
  const heapMB = await page.evaluate(() => Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 2 ** 20))
  writeFileSync(LOCAL + 'task-9-fixture-export.txt', `${await page.getByTestId('export-result').textContent()}\nJS heap after export: ${heapMB} MB\n`)

  for (const [name, bytes] of Object.entries(three)) {
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount() % 4).toBe(0)
    expect(pdf.getTitle()).toBe(name.replace(/\.pdf$/, ''))
    const p = pdf.getPage(0)
    expect(p.getSize().width).toBeCloseTo(((203.2 + 6) * 72) / 25.4, 2)
    expect(p.getTrimBox().x).toBeCloseTo((3 * 72) / 25.4, 2)
  }
  expect(three['trip.pdf'].byteLength).toBeGreaterThan(20_000) // photos are in it

  // Page 1 of the plain copy as a PNG (needs poppler's pdftoppm; skipped quietly without it).
  writeFileSync(LOCAL + 'task-9-export.pdf', three['trip.pdf'])
  try {
    execFileSync('pdftoppm', ['-png', '-r', '96', '-f', '1', '-l', '1', '-singlefile', LOCAL + 'task-9-export.pdf', LOCAL + 'task-9-pdf-page'])
  } catch { /* no pdftoppm */ }
  expect(errors).toEqual([])
})

test("each friend's copy has their name on the cover, the plain copy has none", async ({ page }) => {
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

  // Crew after the build, so the book has photos to choose a cover from.
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  for (const name of ['Asha', 'सुमन']) {
    await page.getByRole('textbox', { name: 'New person name' }).fill(name)
    await page.getByRole('button', { name: 'Add person' }).click()
  }
  await page.getByTestId('crew-member').first().getByRole('button', { name: 'Choose cover photo' }).click()
  await page.getByRole('group', { name: 'Photos to choose a cover from' }).getByRole('button').nth(1).click()
  await expect(page.getByTestId('copy-cover-preview')).toContainText("Asha's copy")

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('radio', { name: /Screen/ }).check()
  await page.getByRole('checkbox', { name: /plain copy/i }).check()
  const three = await exportZip(page, 'personal-copies-3.zip')
  expect(Object.keys(three)).toEqual(['trip - Asha.pdf', 'trip - सुमन.pdf', 'trip.pdf'])

  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: { type: string; text?: string }[] }).__tbTrace)
  const texts = trace.filter((e) => e.type === 'text').map((e) => e.text)
  expect(texts.filter((t) => t === "Asha's copy")).toHaveLength(1)
  expect(texts.filter((t) => t === "सुमन's copy")).toHaveLength(1)
  expect(errors).toEqual([])
})

test('a separate cover for a print shop exports an inside file and a cover file', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('radio', { name: /Screen/ }).check()
  await page.getByRole('radio', { name: 'Separate cover for a print shop' }).check()
  const zip = await exportZip(page, 'print-shop-cover.zip')
  expect(Object.keys(zip)).toEqual(['trip - inside.pdf', 'trip - cover.pdf'])
})
