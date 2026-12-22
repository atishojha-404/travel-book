import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import sharp from 'sharp'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

async function buildSampleBook(page: Page): Promise<number> {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const plan = await page.getByTestId('export-plan').textContent()
  return Number(/(\d+) pages each/.exec(plan ?? '')![1])
}

async function share(page: Page, button: string, dir: string): Promise<{ path: string; name: string }> {
  const download = page.waitForEvent('download', { timeout: 120_000 })
  await page.getByRole('button', { name: button }).click()
  const d = await download
  const path = join(dir, d.suggestedFilename())
  await d.saveAs(path)
  return { path, name: d.suggestedFilename() }
}

test('make a flipbook and spread images from the sample book; open the flipbook as a friend would', async ({ page, browser }) => {
  test.setTimeout(240_000)
  const dir = mkdtempSync(join(tmpdir(), 'tb-flipbook-'))
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const n = await buildSampleBook(page)
  expect(n % 2).toBe(0)
  const spreadCount = n / 2 + 1

  const flip = await share(page, 'Make flipbook', dir)
  expect(flip.name).toBe('trip - flipbook.html')
  await expect(page.getByTestId('share-result')).toContainText('Flipbook made: trip - flipbook.html (')

  const friendErrors: string[] = []
  const friend = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  friend.on('pageerror', (e) => friendErrors.push(e.message))
  await friend.goto('file://' + flip.path)
  await expect(friend.locator('.spread img')).toHaveCount(spreadCount)
  await expect(friend.locator('#counter')).toHaveText('Cover')
  await friend.getByRole('button', { name: 'Next' }).click()
  await expect(friend.locator('#counter')).toHaveText(`Pages 2–3 of ${n}`)
  await friend.keyboard.press('ArrowRight')
  await expect(friend.locator('#counter')).toHaveText(`Pages 4–5 of ${n}`)

  // The visible spread fits the window on a phone, upright and sideways; no vertical scroll.
  for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await friend.setViewportSize(size)
    await friend.keyboard.press('ArrowLeft') // a spread is shown, whatever the size
    const fit = await friend.evaluate(() => {
      const on = document.querySelector('.spread.on')!.getBoundingClientRect()
      return { bottom: on.bottom, right: on.right, left: on.left, scrollH: document.documentElement.scrollHeight, innerH: window.innerHeight, innerW: window.innerWidth }
    })
    expect(fit.bottom).toBeLessThanOrEqual(fit.innerH)
    expect(fit.right).toBeLessThanOrEqual(fit.innerW + 0.5)
    expect(fit.left).toBeGreaterThanOrEqual(-0.5)
    expect(fit.scrollH).toBeLessThanOrEqual(fit.innerH)
  }

  // A browser shortcut (Alt+Right is "forward") must not turn the page; a plain arrow does.
  const before = await friend.locator('#counter').textContent()
  await friend.keyboard.press('Alt+ArrowRight')
  await expect(friend.locator('#counter')).toHaveText(before!)
  await friend.keyboard.press('ArrowRight')
  await expect(friend.locator('#counter')).not.toHaveText(before!)
  expect(friendErrors).toEqual([])
  await friend.close()

  // With JavaScript off, every spread is there to scroll through.
  const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1000, height: 700 } })
  const plain = await noJs.newPage()
  await plain.goto('file://' + flip.path)
  const imgs = plain.locator('.spread img')
  await expect(imgs).toHaveCount(spreadCount)
  for (let i = 0; i < spreadCount; i++) await expect(imgs.nth(i)).toBeVisible()
  await noJs.close()

  // Spread images.
  const zip = await share(page, 'Make spread images', dir)
  expect(zip.name).toBe('trip - spreads.zip')
  await expect(page.getByTestId('share-result')).toContainText('Spread images made: trip - spreads.zip (')
  const files = unzipSync(new Uint8Array(readFileSync(zip.path)))
  const names = Object.keys(files)
  expect(names).toHaveLength(spreadCount)
  expect(names[0]).toBe('01 Cover.jpg')
  expect(names[1]).toBe('02 Pages 2-3.jpg')
  expect(names.every((x) => /^\d\d .+\.jpg$/.test(x))).toBe(true)
  expect((await sharp(Buffer.from(files['02 Pages 2-3.jpg'])).metadata()).width).toBe(2000)
  expect((await sharp(Buffer.from(files['01 Cover.jpg'])).metadata()).width).toBe(1000)
  expect(errors).toEqual([])
})

test('without Promise.withResolvers, as in an older Firefox or Safari, two flipbooks in a row can be made', async ({ page }) => {
  test.setTimeout(240_000)
  const dir = mkdtempSync(join(tmpdir(), 'tb-flipbook-old-'))
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // This takes it from the page only. The pdf.js worker has its own Promise, which an init script cannot reach, so the
  // worker's stand-in is not exercised here: only a real old browser does that (checked by hand in Firefox 115).
  await page.addInitScript(() => {
    delete (Promise as { withResolvers?: unknown }).withResolvers
    ;(window as unknown as { hadNone: boolean }).hadNone = !('withResolvers' in Promise)
  })
  await buildSampleBook(page)
  expect(await page.evaluate(() => (window as unknown as { hadNone: boolean }).hadNone)).toBe(true)
  for (let i = 0; i < 2; i++) {
    const flip = await share(page, 'Make flipbook', dir)
    expect(readFileSync(flip.path, 'utf8')).toContain('data:image/jpeg')
    await expect(page.getByTestId('share-result')).toContainText('Flipbook made: trip - flipbook.html (')
    // Each flipbook's pdf.js worker is ended.
    await expect.poll(() => page.workers().filter((w) => w.url().includes('pdfjsWorker')).length).toBe(0)
  }
  expect(errors).toEqual([])
})
