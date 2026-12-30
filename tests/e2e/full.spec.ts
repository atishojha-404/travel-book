import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'

// Runs in both Playwright projects: the site at '/' and the build served under '/travel-book/'
// (as GitHub Pages does), which proves fonts, stickers and the WASM files load from a sub-path.
// The whole journey on the fixture trip, in a browser without folder write access (the download
// fallback): open → pick → crew → edit → Ctrl+S → reload → continue → export Print + plain copy.

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))

// As someone new.
test.use({ storageState: { cookies: [], origins: [] } })

interface Trace { page: number; type: string; text?: string }

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

async function fullJourney(page: Page, tag: string) {
  mkdirSync(LOCAL, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // The build ships a Content-Security-Policy; anything it blocks (a fetch, a worker, the WASM) is a failure.
  const cspViolations: string[] = []
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text()) })
  await page.addInitScript(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
    ;(window as { __tbTrace?: unknown[] }).__tbTrace = []
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('./') // relative to baseURL, so it also works under the /travel-book/ sub-path project
  await page.getByTestId('landing').getByRole('button', { name: 'Make your book' }).last().click()
  await page.evaluate(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`Content Security Policy violation: ${e.violatedDirective} ${e.blockedURI}`)))
  const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? null)
  expect(csp).toContain("connect-src 'self' data: blob:")
  expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'")

  // Open + pick.
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled()

  // Crew: two people, one with a Devanagari name and a note.
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  for (const name of ['Asha', 'सुमन']) {
    await page.getByRole('textbox', { name: 'New person name' }).fill(name)
    await page.getByRole('button', { name: 'Add person' }).click()
  }
  const NOTE = 'धन्यवाद for the long walks'
  await page.getByTestId('crew-member').nth(1).getByRole('textbox', { name: 'Dedication note' }).fill(NOTE)
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  const editor = page.getByTestId('editor')
  await expect(editor).toBeVisible()

  // Edit: a caption and a sticker on the cover.
  const pages = page.getByTestId('spread').getByTestId('page')
  const hero = pages.first().locator('[data-testid="el"][data-type="photo"]')
  await hero.click()
  const caption = page.getByRole('textbox', { name: 'Caption' })
  await caption.fill('Base camp at last')
  await caption.press('Enter')
  await expect(hero.getByTestId('caption')).toHaveText('Base camp at last')
  // The cover already carries one mountain sticker (the draft's cover stickers); this adds a second.
  const mountains = pages.first().locator('img[data-sticker-id="tw:1f3d4"]')
  await expect(mountains).toHaveCount(1)
  await page.getByRole('button', { name: 'Snow-capped mountain' }).click()
  await expect(mountains).toHaveCount(2)

  // Ctrl+S: no browser save dialog; the book is downloaded as travelbook.json.
  const download = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  expect((await download).suggestedFilename()).toBe('travelbook.json')
  await expect(page.getByTestId('project-status')).toHaveText(/^Downloaded today at/)
  // Wait until the browser's autosave record really holds the edited caption (not just a 'saved' label).
  await expect.poll(() => page.evaluate(() => new Promise<boolean>((resolve) => {
    const open = indexedDB.open('travel-book-autosave')
    open.onerror = () => resolve(false)
    open.onsuccess = () => {
      const db = open.result
      if (!db.objectStoreNames.contains('books')) { db.close(); resolve(false); return }
      const all = db.transaction('books').objectStore('books').getAll()
      all.onsuccess = () => { db.close(); resolve(JSON.stringify(all.result).includes('Base camp at last')) }
      all.onerror = () => { db.close(); resolve(false) }
    }
  })), { timeout: 10_000 }).toBe(true)

  // Reload → reopen the folder → continue where we left off.
  await page.reload()
  await openTrip(page)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(editor).toBeVisible({ timeout: 20_000 })
  await expect(pages.first().locator('[data-testid="el"][data-type="photo"]').getByTestId('caption')).toHaveText('Base camp at last')
  await expect(pages.first().locator('img[data-sticker-id="tw:1f3d4"]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  await expect(page.getByTestId('crew-member')).toHaveCount(2)

  // Credits: the in-app dialog shows the attribution as text, and the licence files are plain text.
  await page.getByRole('button', { name: 'Credits & licences' }).click()
  const dialog = page.getByTestId('credits-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId('credits-text')).toContainText('Twemoji')
  await expect(dialog.getByTestId('credits-text')).toContainText('CC-BY 4.0')
  for (const name of ['LGPL-3.0 licence text', 'libheif / libde265 source', 'npm package licence notices']) {
    const r = await page.request.get(new URL((await dialog.getByRole('link', { name }).getAttribute('href'))!, page.url()).href)
    expect(r.ok(), name).toBe(true)
    expect(r.headers()['content-type']).toContain('text/plain')
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Credits & licences' })).toBeFocused()

  // Export: Print quality, one copy per person plus the plain copy.
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('radio', { name: /Print/ }).check()
  await page.getByRole('checkbox', { name: /plain copy/i }).check()
  await expect(page.getByTestId('export-plan')).toHaveText(/^3 PDFs,/)
  const dl = page.waitForEvent('download', { timeout: 90_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await dl
  const zipPath = LOCAL + `full-${tag}.zip`
  await d.saveAs(zipPath)
  const zip = unzipSync(new Uint8Array(readFileSync(zipPath)))
  expect(Object.keys(zip)).toEqual(['trip - Asha.pdf', 'trip - सुमन.pdf', 'trip.pdf'])

  for (const [name, bytes] of Object.entries(zip)) {
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount(), name).toBeGreaterThanOrEqual(4)
    expect(pdf.getPageCount() % 4, name).toBe(0)
  }

  // Text is drawn as vector outlines, so the trace hook says what was drawn: copies run in order,
  // and page index 0 starts each one.
  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: Trace[] }).__tbTrace)
  const copies: Trace[][] = []
  for (const e of trace) {
    if (e.page === 0 && (copies.length === 0 || copies[copies.length - 1].some((x) => x.page > 0))) copies.push([])
    copies[copies.length - 1].push(e)
  }
  expect(copies).toHaveLength(3)
  const texts = copies.map((c) => c.filter((e) => e.type === 'text').map((e) => e.text ?? '').join('\n'))
  expect(texts[0]).toContain('Asha')
  expect(texts[1]).toContain('सुमन')
  expect(texts[1]).toContain('धन्यवाद')
  expect(texts[0]).not.toContain('धन्यवाद')
  expect(texts[2]).not.toContain('धन्यवाद') // the plain copy has no personal dedication
  expect(texts[0]).toContain('Base camp at last')
  expect(copies[0].filter((e) => e.type === 'sticker' && (e as { id?: string }).id === 'tw:1f3d4')).toHaveLength(2) // cover's + added
  expect(errors).toEqual([])
  expect(cspViolations).toEqual([])
}

test('full journey: open → pick → crew → edit → save → reload → continue → export 3 PDFs', async ({ page }) => {
  test.setTimeout(180_000)
  await fullJourney(page, test.info().project.name)
})
