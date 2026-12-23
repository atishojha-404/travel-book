// Friends whose names the app's own fonts can't write: the real export draws them with the device's fonts.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from 'pdf-lib'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))

async function exportFor(page: Page, names: string[], saveAs: string) {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = [], asked: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('request', (r) => { if (!/^(http:\/\/localhost:\d+\/|data:|blob:)/.test(r.url())) asked.push(r.url()) })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  for (const name of names) {
    await page.getByRole('textbox', { name: 'New person name' }).fill(name)
    await page.getByRole('button', { name: 'Add person' }).click()
  }
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('radio', { name: /Screen/ }).check()
  await page.getByRole('checkbox', { name: /plain copy/i }).uncheck()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  mkdirSync(LOCAL, { recursive: true })
  await (await download).saveAs(LOCAL + saveAs)
  await expect(page.getByTestId('export-result')).toBeVisible()
  expect(asked).toEqual([])
  expect(errors).toEqual([])
  return new Uint8Array(readFileSync(LOCAL + saveAs))
}

/** The pictures of letters on the cover: size, ink share, and whether they have colours of their own. */
async function coverLetters(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes)
  const xs = pdf.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const n = (d: PDFDict, k: string) => (d.lookup(PDFName.of(k)) as PDFNumber).asNumber()
  return xs.keys().filter((k) => k.asString().startsWith('/Letters')).map((k) => {
    const image = xs.lookup(k) as PDFRawStream, mask = image.dict.lookup(PDFName.of('SMask')) as PDFRawStream
    const alpha = decodePDFRawStream(mask).decode()
    return { w: n(mask.dict, 'Width'), h: n(mask.dict, 'Height'), ink: alpha.filter((a) => a > 128).length / alpha.length, coloured: n(image.dict, 'Width') > 1 }
  })
}

test('a friend named in Chinese, one in Arabic and one with an emoji have their names on their covers', async ({ page }) => {
  test.setTimeout(120_000)
  const names = ['王小明', 'سارة', 'Mia 👩‍🚀']
  const zip = unzipSync(await exportFor(page, names, 'letters.zip'))
  expect(Object.keys(zip)).toEqual(names.map((n) => `trip - ${n}.pdf`))
  const [chinese, arabic, emoji] = await Promise.all(Object.values(zip).map(coverLetters))
  expect([chinese.length, arabic.length, emoji.length]).toEqual([3, 1, 1])
  for (const pic of [...chinese, ...arabic, ...emoji]) {
    expect(pic.ink).toBeGreaterThan(0.03)
    expect(pic.h).toBeGreaterThan(80) // about 20 pt at 600 dpi
  }
  expect([chinese[0].coloured, arabic[0].coloured, emoji[0].coloured]).toEqual([false, false, true])
  await expect(page.getByTestId('missing-letters')).toHaveCount(0)
})

test('a letter nothing on this computer can draw is named after the export', async ({ page }) => {
  test.setTimeout(120_000)
  // U+0378 is no letter at all, so no font has it.
  await exportFor(page, ['Al\u0378'], 'letters-missing.pdf')
  await expect(page.getByTestId('missing-letters')).toContainText("Some letters can't be printed: ")
  await expect(page.getByTestId('missing-letters')).toContainText("Al\u0378's copy")
})
