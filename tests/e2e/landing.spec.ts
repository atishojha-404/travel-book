// The page new visitors meet first.
import { expect, test, type Page } from '@playwright/test'
import { small, sticksOut } from './controls'

test.use({ storageState: { cookies: [], origins: [] } })
const landing = (p: Page) => p.getByTestId('landing'), start = (p: Page) => p.getByRole('heading', { name: 'Travel Book', exact: true })

test('someone new meets the landing page once, and is in the app with one press', async ({ page, baseURL }) => {
  const asked: string[] = []
  page.on('request', (r) => { if (/^https?:/.test(r.url())) asked.push(r.url()) })
  await page.goto('./')
  await expect(landing(page)).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(asked.filter((u) => new URL(u).origin !== new URL(baseURL!).origin)).toEqual([])
  await page.getByRole('button', { name: 'Make your book' }).first().click()
  await expect(start(page)).toBeFocused()
  await expect(page.getByRole('button', { name: 'Choose photos' })).toBeVisible()
  await page.reload()
  await expect(start(page)).toBeVisible(); await expect(landing(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'About Travel Book' }).click()
  await expect(landing(page)).toBeVisible()
  await page.reload(); await expect(start(page)).toBeVisible()
})

test('an app that does not come is said so without moving the page, and a press tries again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let lost = true; await page.route('**/AppPart-*.js', (r) => (lost ? r.abort() : r.continue()))
  await page.goto('./'); await page.waitForLoadState('networkidle'); await expect(page.getByRole('alert')).toHaveCount(0)
  const book = () => page.locator('.tb-land__stage').boundingBox(), before = await book()
  await page.getByRole('button', { name: 'Make your book' }).first().click()
  await expect(page.getByRole('alert')).toContainText('The app could not be loaded'); expect(await book()).toEqual(before)
  expect(await sticksOut(page)).toBe(0)
  lost = false; await page.getByRole('button', { name: 'Try again' }).click(); await expect(start(page)).toBeVisible()
})

test('a shared link has words and a picture', async ({ page, request }) => {
  await page.goto('./')
  const said = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`).getAttribute('content')
  expect(await page.title()).toBe('Travel Book')
  expect(await said('description')).toContain('your photos never leave your device')
  expect(await said('og:title')).toContain('Travel Book')
  expect(await said('og:image')).toMatch(/^https:\/\/.+\/preview\.png$/)
  const picture = await (await request.get('./preview.png')).body()
  expect(picture.length).toBeLessThan(100_000)
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1200, 630])
})

test('someone with only the book of a folder here never sees it', async ({ page }) => {
  await page.goto('./#start'); await expect(start(page)).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('travel-book-autosave'); r.onupgradeneeded = () => r.result.createObjectStore('books'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    await new Promise<void>((ok) => { const t = db.transaction('books', 'readwrite'); t.objectStore('books').put({ savedAt: '2026-01-01T00:00:00.000Z', book: {} }, 'Goa|1|1'); t.oncomplete = () => ok() })
    db.close(); localStorage.clear()
  })
  await page.addInitScript(() => {
    new MutationObserver(() => { if (document.querySelector('[data-testid=landing]')) (window as { sawIt?: boolean }).sawIt = true }).observe(document, { childList: true, subtree: true })
  })
  await page.reload(); await expect(start(page)).toBeVisible()
  expect(await page.evaluate(() => [(window as { sawIt?: boolean }).sawIt, localStorage.getItem('travel-book-started')])).toEqual([undefined, '1'])
})

const at = (p: Page) => p.locator('.tb-book3d').first().getAttribute('data-at')
/** Scrolls part `n` to the middle of what the book and the bar leave of the window. */
const goTo = (p: Page, n: number) => p.evaluate((n) => {
  const r = document.querySelector(`[data-part="${n}"]`)!.getBoundingClientRect(), stage = document.querySelector<HTMLElement>('.tb-land__stage')!
  const covered = document.querySelector('header')!.offsetHeight + (stage.offsetWidth > innerWidth * 0.8 ? stage.offsetHeight : 0)
  scrollTo(0, scrollY + r.top + r.height / 2 - (covered + innerHeight) / 2)
}, n)
/** How far each leaf has turned. */
const turns = (p: Page) => p.locator('.tb-book3d').first().evaluate((b) => Array.from(b.querySelectorAll<HTMLElement>('.tb-book3d__leaf')).map((l) => l.style.getPropertyValue('--turn')))
const open = (n: number) => Array.from({ length: 6 }, (_, i) => (i < n ? '-180deg' : '0deg'))

for (const [w, h] of [[1280, 800], [390, 844], [1440, 1300]]) {
  test(`the book turns with the page, to the step that is read (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await page.goto('./')
    expect(await at(page)).toBe('0')
    for (const n of [1, 2, 3, 4, 5]) {
      await goTo(page, n); await expect.poll(() => turns(page)).toEqual(open(n)); expect(await at(page)).toBe(String(n))
      await expect(page.locator(`[data-part="${n}"] h2`)).toBeInViewport({ ratio: 1 })
    }
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await expect.poll(() => turns(page)).toEqual(open(6))
    await page.evaluate(() => scrollTo(0, 0)); await expect.poll(() => turns(page)).toEqual(open(0))
    await goTo(page, 3); await expect.poll(() => at(page)).toBe('3')
    // Wherever the browser puts a page that is loaded anew, the book is at that place.
    await page.reload(); await expect(landing(page)).toBeVisible()
    const top = await page.evaluate(() => scrollY < 10); await expect.poll(() => turns(page)).toEqual(open(top ? 0 : 3))
  })
}

test('with less motion asked for, nothing moves and every step has its picture', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('./')
  const all = () => page.evaluate(() => Array.from(document.querySelectorAll('.tb-book3d, .tb-book3d *')).map((e) => getComputedStyle(e).transform).join())
  await expect(page.locator('.tb-book3d')).toHaveCount(7)
  expect(await page.locator('.tb-book3d').evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.at))).toEqual(['0', '1', '2', '3', '4', '5', '6'])
  const before = await all()
  await page.mouse.move(100, 100); await page.mouse.move(900, 500); await page.mouse.wheel(0, 1500); await page.waitForTimeout(300)
  expect(await all()).toBe(before)
  // Also when it is asked for while the page is open.
  await page.emulateMedia({ reducedMotion: 'no-preference' }); await expect(page.locator('.tb-book3d')).toHaveCount(1)
  await page.emulateMedia({ reducedMotion: 'reduce' }); await expect(page.locator('.tb-book3d')).toHaveCount(7)
})

test('with less motion the books can be seen in every arrangement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const [width, height] of [[1280, 800], [768, 1024], [844, 390], [390, 844], [320, 180]]) {
    await page.setViewportSize({ width, height }); await page.goto('./'); await expect(page.locator('.tb-book3d')).toHaveCount(7)
    const least = await page.locator('.tb-book3d__body').evaluateAll((b) => Math.min(...b.map((x) => (x as HTMLElement).offsetWidth)))
    expect(least, `${width}×${height}`).toBeGreaterThan(Math.min(width, 500) * 0.4)
  }
})

test('nothing of the book is under the bar on a phone, at rest or on its way', async ({ browser, baseURL }) => {
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [844, 390]]) {
    const c = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: true, isMobile: true, storageState: { cookies: [], origins: [] } }), page = await c.newPage()
    await page.goto('./'); await expect(landing(page)).toBeVisible()
    for (const place of [0.4, 0.5, 0.6, 1, 2.5, 3, 5.4, 6]) {
      const under = await page.evaluate(async (place) => {
        const parts = Array.from(document.querySelectorAll('[data-part]')), mid = (i: number) => { const r = parts[i].getBoundingClientRect(); return r.top + scrollY + r.height / 2 }
        const stage = document.querySelector<HTMLElement>('.tb-land__stage')!, bar = document.querySelector('header')!, i = Math.min(5, Math.floor(place))
        const covered = bar.offsetHeight + (stage.offsetWidth > innerWidth * 0.8 ? stage.offsetHeight : 0)
        scrollTo(0, mid(i) + (mid(i + 1) - mid(i)) * (place - i) - (covered + innerHeight) / 2)
        await new Promise((ok) => setTimeout(ok, 120))
        const tops = Array.from(document.querySelectorAll<HTMLElement>('.tb-book3d__leaf')).filter((l) => l.style.visibility !== 'hidden').map((l) => l.getBoundingClientRect().top)
        return bar.getBoundingClientRect().bottom - Math.min(...tops)
      }, place)
      expect(under, `${width}×${height} at ${place}`).toBeLessThanOrEqual(1)
    }
    await c.close()
  }
})

test('turning the device keeps the step that is read', async ({ page }) => {
  for (const [a, b] of [[[390, 844], [844, 390]], [[844, 390], [390, 844]], [[768, 1024], [1024, 768]]]) {
    for (const n of [3, 6]) {
      await page.setViewportSize({ width: a[0], height: a[1] }); await page.goto('./'); await expect(landing(page)).toBeVisible()
      await goTo(page, n); await expect.poll(() => at(page)).toBe(String(n))
      await page.setViewportSize({ width: b[0], height: b[1] }); await page.waitForTimeout(400)
      expect(await at(page), `${a} to ${b}`).toBe(String(n))
    }
  }
})

test('the book leans to the mouse, and the keys pass it by', async ({ page }) => {
  await page.goto('./'); await expect(landing(page)).toBeVisible()
  await page.mouse.move(1200, 100)
  await expect.poll(() => page.locator('.tb-book3d__tilt').evaluate((b) => parseFloat((b as HTMLElement).style.getPropertyValue('--lean-y')))).toBeGreaterThan(3)
  const met: string[] = []
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); met.push(await page.evaluate(() => document.activeElement === document.body ? '' : document.activeElement!.textContent!.trim())) }
  expect(met.filter(Boolean)).toEqual(['Make your book', 'Make your book', 'Make your book', 'Atish Ojha', 'Credits & licences'])
})

for (const scale of [100, 200]) {
  test(`everything fits on every screen (text at ${scale} %)`, async ({ browser, baseURL }) => {
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 800], [1440, 900]]) {
      const c = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: width < 1000, storageState: { cookies: [], origins: [] } }), page = await c.newPage()
      await page.addInitScript((s) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${s}%` }), scale)
      await page.goto('./'); await expect(landing(page)).toBeVisible()
      expect(await sticksOut(page), `${width}`).toBeLessThanOrEqual(0)
      if (width < 1000) expect(await small(page), `${width}`).toEqual([])
      // No part's words are under the book when they are scrolled to.
      for (const n of [1, 3, 5]) {
        await page.evaluate((n) => document.querySelector(`[data-part="${n}"] h2`)!.scrollIntoView({ block: 'center' }), n)
        const under = await page.evaluate((n) => {
          const h = document.querySelector(`[data-part="${n}"] h2`)!.getBoundingClientRect(), stage = document.querySelector('.tb-land:not(.tb-land--still) .tb-land__stage')?.getBoundingClientRect()
          return !!stage && h.left < stage.right && h.right > stage.left && h.top < stage.bottom && h.bottom > stage.top
        }, n)
        expect(under, `${width}, step ${n}`).toBe(false)
      }
      await c.close()
    }
  })
}
