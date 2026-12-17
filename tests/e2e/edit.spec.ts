import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PDFDocument, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib'
import sharp from 'sharp'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const SHOT = fileURLToPath(new URL('../../.local/task-7-editor-spread.png', import.meta.url))
const COVER_SHOT = fileURLToPath(new URL('../../.local/task-7-editor-cover.png', import.meta.url))
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('build a book, edit a caption and add a sticker; autosave restores them after a reload', async ({ page }) => {
  // Read-only <input webkitdirectory> path: Playwright cannot drive the native directory picker.
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')

  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await expect(page.getByTestId('pick-screen')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled() // auto-picked
  await page.getByRole('button', { name: 'Build book' }).click()

  // First spread: page 1 alone on the right.
  const editor = page.getByTestId('editor')
  await expect(editor).toBeVisible()
  const pages = page.getByTestId('spread').getByTestId('page')
  await expect(pages).toHaveCount(1)
  await expect(pages.first()).toHaveAttribute('data-index', '0')
  await expect(pages.first()).toHaveAttribute('data-side', 'right')
  await expect(pages.first()).toHaveAttribute('data-kind', 'cover')

  // The cover's hero polaroid renders its thumbnail.
  const hero = pages.first().locator('[data-testid="el"][data-type="photo"]')
  await expect(hero.getByTestId('photo-img')).toBeVisible()

  // Change its caption through the inspector.
  await hero.click()
  const caption = page.getByRole('textbox', { name: 'Caption' })
  await caption.fill('Base camp at last')
  await caption.press('Enter')
  await expect(hero.getByTestId('caption')).toHaveText('Base camp at last')

  // Add the mountain sticker to the page.
  // The cover already carries one mountain sticker (the draft's cover stickers); this adds a second.
  const mountains = pages.first().locator('img[data-sticker-id="tw:1f3d4"]')
  await expect(mountains).toHaveCount(1)
  await page.getByRole('button', { name: 'Snow-capped mountain' }).click()
  await expect(mountains).toHaveCount(2)

  // Bundled fonts load from public/fonts.
  expect(await page.evaluate(() => Promise.all(["20px 'Caveat'", "20px 'Special Elite'", "20px 'Kalam'", "bold 20px 'Kalam'"]
    .map(async (f) => (await document.fonts.load(f)).map((x) => x.status)))))
    .toEqual([['loaded'], ['loaded'], ['loaded'], ['loaded']])

  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 5_000 })

  await page.screenshot({ path: COVER_SHOT })

  // Screenshot of a content spread for the report (git-ignored .local/).
  await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('button', { name: 'Next spread' }).click()
  await expect(pages).toHaveCount(2)
  await expect(pages.nth(1).locator('[data-testid="photo-img"]').first()).toBeVisible()
  await page.screenshot({ path: SHOT })

  // "How it will print" dims the page layer on screen only, and toggles back off.
  const printToggle = page.getByRole('button', { name: 'How it will print' })
  const paper = pages.first().locator('[data-print-dim="paper"]')
  await expect(printToggle).toHaveAttribute('aria-pressed', 'false')
  await expect(paper).toHaveCount(0)
  await printToggle.click()
  await expect(printToggle).toHaveAttribute('aria-pressed', 'true')
  await expect(paper).toHaveCSS('filter', 'brightness(0.88) saturate(0.9)')
  await expect(page.getByText('Roughly how it will look on paper')).toBeVisible()
  await printToggle.click()
  await expect(paper).toHaveCount(0)
  await expect(page.getByText('Roughly how it will look on paper')).toHaveCount(0)

  // Reload: reopening the same folder offers the autosaved book; continuing lands in the editor.
  await page.reload()
  await openTrip(page)
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await expect(editor).toBeVisible({ timeout: 20_000 })
  await expect(pages.first()).toHaveAttribute('data-index', '0')
  await expect(pages.first().locator('[data-testid="el"][data-type="photo"]').getByTestId('caption')).toHaveText('Base camp at last')
  await expect(pages.first().locator('img[data-sticker-id="tw:1f3d4"]')).toHaveCount(2)
  expect(errors).toEqual([])
})

test('restyle to Vintage, set a page to watercolour, export: the PDF downloads and its pages count is unchanged', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  const editor = page.getByTestId('editor')
  await expect(editor).toBeVisible()
  const pageCount = async () => Number(await editor.getAttribute('data-pages'))
  const start = await pageCount()

  // Restyle the whole book from the toolbar; the panel's Done returns focus to the button.
  const open = page.getByRole('button', { name: 'Book style', exact: true })
  await open.click()
  const panel = page.getByRole('dialog', { name: 'Book style' })
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: /Vintage/ }).click()
  await expect(panel.getByRole('button', { name: /Vintage/ })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: 'Done' }).click()
  await expect(panel).toHaveCount(0)
  await expect(open).toBeFocused()

  // A content spread: the right-hand page is active; give it watercolour paper.
  await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('button', { name: 'Next spread' }).click()
  const right = page.getByTestId('spread').getByTestId('page').nth(1)
  await expect(right).toHaveAttribute('data-kind', 'content')
  await page.getByRole('radiogroup', { name: 'Paper type' }).getByRole('radio', { name: 'Watercolour' }).click()
  await expect(page.getByRole('radiogroup', { name: 'Paper type' }).getByRole('radio', { name: 'Watercolour' })).toHaveAttribute('aria-checked', 'true')
  expect(await pageCount()).toBe(start)

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(page.getByTestId('export-plan')).toHaveText(new RegExp(`^1 PDF, ${start} pages each`))
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  await d.saveAs(LOCAL + 'e2e-book-style.pdf')
  const pdf = await PDFDocument.load(readFileSync(LOCAL + 'e2e-book-style.pdf'))
  expect(pdf.getPageCount()).toBe(start)
  expect(errors).toEqual([])
})

/** Mean R, G, B of the centre 40% (by width and height) of an image. */
async function centreMean(bytes: Buffer | Uint8Array): Promise<number[]> {
  const img = sharp(bytes)
  const { width = 0, height = 0 } = await img.metadata()
  const w = Math.max(1, Math.round(width * 0.4)), h = Math.max(1, Math.round(height * 0.4))
  const centre = await img.removeAlpha().extract({ left: Math.round((width - w) / 2), top: Math.round((height - h) / 2), width: w, height: h }).toBuffer()
  // stats() reads the input image, not the pipeline's result: take it from the extracted region's own buffer.
  const stats = await sharp(centre).stats()
  return stats.channels.slice(0, 3).map((c) => c.mean)
}

/** The JPEG image XObjects drawn directly on one PDF page, with their pixel sizes. */
function pageJpegs(pdf: PDFDocument, index: number): { w: number; h: number; bytes: Uint8Array }[] {
  const xobjects = pdf.getPage(index).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)
  if (!xobjects) return []
  const out: { w: number; h: number; bytes: Uint8Array }[] = []
  for (const [, ref] of xobjects.entries()) {
    const obj = pdf.context.lookup(ref as PDFRef)
    if (!(obj instanceof PDFRawStream)) continue
    const d = obj.dict
    if (d.get(PDFName.of('Subtype')) !== PDFName.of('Image') || d.get(PDFName.of('Filter')) !== PDFName.of('DCTDecode')) continue
    out.push({ w: (d.get(PDFName.of('Width')) as PDFNumber).asNumber(), h: (d.get(PDFName.of('Height')) as PDFNumber).asNumber(), bytes: obj.contents })
  }
  return out
}

test('sepia round photo exports and matches the screen', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(LOCAL, { recursive: true })
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  // The first content page's first photo.
  await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('button', { name: 'Next spread' }).click()
  const content = page.getByTestId('spread').locator('[data-testid="page"][data-kind="content"]').first()
  await expect(content).toBeVisible()
  const pageIndex = Number(await content.getAttribute('data-index'))
  const photo = content.locator('[data-testid="el"][data-type="photo"]').first()
  await photo.click()
  await page.getByRole('radiogroup', { name: 'Frame' }).getByRole('radio', { name: 'Round', exact: true }).click()
  await page.getByRole('radiogroup', { name: 'Filter' }).getByRole('radio', { name: 'Sepia' }).click()
  await expect(page.getByRole('radiogroup', { name: 'Filter' }).getByRole('radio', { name: 'Sepia' })).toHaveAttribute('aria-checked', 'true')
  const img = photo.getByTestId('photo-img')
  await expect(img).toBeVisible()
  await expect(img).toHaveCSS('filter', 'url("#tb-filter-sepia")')

  // The photo window on screen: the image's clipping box (the whole element for Round).
  const win = img.locator('..')
  const shot = await win.screenshot({ path: LOCAL + 'e2e-sepia-round-screen.png' })
  const screen = await centreMean(shot)
  // Unrotated sizes (the element may be tilted): the window in mm from the page's px per mm (8 in trim).
  const [winPx, pagePx] = await Promise.all([win.evaluate((n: HTMLElement) => ({ w: n.offsetWidth, h: n.offsetHeight })), content.evaluate((n: HTMLElement) => n.offsetWidth)])
  const winMm = { w: (winPx.w / pagePx) * 203.2, h: (winPx.h / pagePx) * 203.2 }

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('radio', { name: /Print/ }).check()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  await d.saveAs(LOCAL + 'e2e-sepia-round.pdf')
  const pdf = await PDFDocument.load(readFileSync(LOCAL + 'e2e-sepia-round.pdf'))

  // The window's JPEG is the window at 300 dpi, or smaller with the same shape when the photo has fewer pixels
  // (no upscaling): the image on that page whose aspect is closest to the window's.
  const want = { w: (winMm.w / 25.4) * 300, h: (winMm.h / 25.4) * 300 }
  const jpegs = pageJpegs(pdf, pageIndex)
  expect(jpegs.length).toBeGreaterThan(0)
  const off = (j: { w: number; h: number }) => Math.abs(Math.log((j.w / j.h) / (want.w / want.h)))
  const best = jpegs.reduce((a, b) => (off(b) < off(a) ? b : a))
  expect(off(best)).toBeLessThan(0.02)
  expect(best.w).toBeLessThanOrEqual(Math.round(want.w) + 1)
  writeFileSync(LOCAL + 'e2e-sepia-round-print.jpg', best.bytes)
  const print = await centreMean(best.bytes)
  writeFileSync(LOCAL + 'e2e-sepia-round.txt', `screen ${screen.map((v) => v.toFixed(1))}\nprint ${print.map((v) => v.toFixed(1))}\nwindow ${want.w.toFixed(1)}x${want.h.toFixed(1)} px, image ${best.w}x${best.h}\n`)
  for (let c = 0; c < 3; c++) expect(Math.abs(screen[c] - print[c])).toBeLessThanOrEqual(12)
  expect(errors).toEqual([])
})

test('a boarding pass and day details print with their text', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Next spread' }).click()
  await page.getByRole('button', { name: 'Next spread' }).click()
  const pieces = page.getByTestId('spread').locator('[data-testid="el"][data-type="piece"]')
  const inspector = page.getByRole('complementary', { name: 'Inspector' })

  // A boarding pass from the Add piece menu, then its From and To.
  const add = page.getByRole('button', { name: 'Add piece' })
  await add.click()
  await page.getByRole('menu', { name: 'Add piece' }).getByRole('menuitem', { name: 'Boarding pass' }).click()
  await expect(pieces).toHaveCount(1)
  await expect(inspector.getByRole('heading', { name: 'Boarding pass' })).toBeVisible()
  for (const [name, v] of [['From', 'KTM'], ['To', 'PKR']]) {
    const f = inspector.getByRole('textbox', { name, exact: true })
    await f.fill(v)
    await f.press('Enter')
  }
  // Its text is drawn once HarfBuzz and the fonts have loaded.
  await expect(pieces.first().locator('path[data-slot="from"]')).not.toHaveCount(0)

  // Day details, with keyboard: Arrow Up opens on the last item.
  await add.focus()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('menuitem', { name: 'Day details' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(pieces).toHaveCount(2)
  await expect(add).toBeFocused()
  const place = inspector.getByRole('textbox', { name: 'Place' })
  await place.fill('Pokhara')
  await place.press('Enter')
  await expect(pieces.nth(1).locator('path[data-slot="place"]')).not.toHaveCount(0)

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  await d.saveAs(LOCAL + 'e2e-pieces.pdf')
  const pdf = await PDFDocument.load(readFileSync(LOCAL + 'e2e-pieces.pdf'))
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(4)

  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: { type: string; text?: string }[] }).__tbTrace)
  const texts = trace.filter((e) => e.type === 'text').map((e) => e.text)
  expect(texts).toContain('KTM')
  expect(texts).toContain('PKR')
  expect(texts).toContain('Pokhara')
  expect(errors).toEqual([])
})

test('a chosen layout and special pages print', async ({ page }) => {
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

  // A crew member, so Crew awards can be chosen.
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  await page.getByRole('textbox', { name: 'New person name' }).fill('Asha')
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  // The first content page with photos: click its paper, then pick Grid of four (or the first layout it offers).
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  const layouts = inspector.getByRole('group', { name: 'Layout' })
  const next = page.getByRole('button', { name: 'Next spread' })
  let photoPage = null
  for (let i = 0; i < 6 && !photoPage; i++) {
    await next.click()
    const withPhotos = page.getByTestId('spread').locator('[data-testid="page"][data-kind="content"]')
      .filter({ has: page.locator('[data-testid="el"][data-type="photo"]') })
    if (await withPhotos.count()) photoPage = withPhotos.first()
  }
  expect(photoPage).not.toBeNull()
  await photoPage!.click({ position: { x: 4, y: 4 } })
  await expect(layouts).toBeVisible()
  const grid = layouts.getByRole('button', { name: 'Grid of four' })
  const choice = (await grid.count()) ? grid : layouts.getByRole('button').first()
  const photos = photoPage!.locator('[data-testid="el"][data-type="photo"]')
  const before = await photos.first().boundingBox()
  await choice.click()
  await expect.poll(async () => JSON.stringify(await photos.first().boundingBox())).not.toBe(JSON.stringify(before))

  // Trip stats, then Crew awards by keyboard (Arrow Up opens on the last item).
  const special = page.getByRole('button', { name: 'Special page' })
  const pagesBefore = Number(await page.getByTestId('editor').getAttribute('data-pages'))
  await special.click()
  await page.getByRole('menu', { name: 'Special page' }).getByRole('menuitem', { name: 'Trip stats' }).click()
  await expect(page.getByTestId('spread')).toContainText('Our trip in numbers')
  await special.focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('menuitem', { name: 'Crew awards' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(special).toBeFocused()
  await expect(page.getByTestId('spread')).toContainText('Chief navigator')
  expect(Number(await page.getByTestId('editor').getAttribute('data-pages'))).toBeGreaterThan(pagesBefore)

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  await d.saveAs(LOCAL + 'e2e-special-pages.pdf')
  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: { type: string; text?: string }[] }).__tbTrace)
  const texts = trace.filter((e) => e.type === 'text').map((e) => e.text)
  expect(texts).toContain('Our trip in numbers')
  expect(texts).toContain('Chief navigator')
  expect(errors).toEqual([])
})

test('a doodle prints', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Next spread' }).click()

  await page.getByRole('button', { name: 'Draw' }).click()
  const layers = page.locator('[data-testid="draw-layer"]')
  await expect(layers).toHaveCount(2)
  const box = (await layers.nth(1).boundingBox())!
  for (const [y0, y1] of [[0.3, 0.4], [0.6, 0.7]]) {
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * y0)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * y1, { steps: 8 })
    await page.mouse.up()
  }
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByTestId('spread').locator('[data-testid="el"][data-type="doodle"]')).toHaveCount(1)

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Export PDFs' }).click()
  const d = await download
  await d.saveAs(LOCAL + 'e2e-doodle.pdf')
  const trace = await page.evaluate(() => (window as unknown as { __tbTrace: { type: string; strokes?: number }[] }).__tbTrace)
  // The back cover's barcode prints as a doodle too, so look for the two-stroke one drawn here.
  expect(trace.filter((e) => e.type === 'doodle' && e.strokes === 2)).toEqual([expect.objectContaining({ type: 'doodle', strokes: 2 })])
  expect(errors).toEqual([])
})

test('draw mode in dark: swatches ringed, elements ignore the pointer, Done returns focus to Draw', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Next spread' }).click()

  const RING = 'rgb(177, 166, 149) 0px 0px 0px 1px inset' // --tb-muted (dark)
  await page.getByRole('button', { name: 'Draw' }).click()
  const bar = page.getByRole('toolbar', { name: 'Drawing' })
  for (const name of ['Ink', 'Black']) {
    await expect(bar.getByRole('radio', { name }).locator('.tb-paper__swatch')).toHaveCSS('box-shadow', RING)
  }
  // Every element on the spread lets the pointer through to the draw layer, even a part hanging past the page edge.
  const els = page.getByTestId('spread').locator('[data-testid="el"]')
  expect(await els.count()).toBeGreaterThan(0)
  for (const el of await els.all()) await expect(el).toHaveCSS('pointer-events', 'none')

  const layer = page.locator('[data-testid="draw-layer"]').nth(1)
  const box = (await layer.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.4, { steps: 8 })
  await page.mouse.up()
  await bar.getByRole('button', { name: 'Done' }).focus()
  await page.keyboard.press('Enter')
  await expect(bar).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Draw' })).toBeFocused()
  await expect(els.first()).not.toHaveCSS('pointer-events', 'none')

  await page.getByTestId('spread').locator('[data-testid="el"][data-type="doodle"]').click()
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  await expect(inspector.getByRole('radio', { name: 'Ink' }).locator('.tb-paper__swatch')).toHaveCSS('box-shadow', RING)
})
