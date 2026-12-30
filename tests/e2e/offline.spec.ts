// Opening without internet, on real builds that follow one another at the same address: at the root of a site and under
// /travel-book/, as GitHub Pages serves it. The only spec that runs with the service worker.
import { devices, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import piexif from 'piexifjs'
import { Site, build } from './offline-site'

test.describe.configure({ mode: 'default', timeout: 120_000 })
const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url)), GPS = fileURLToPath(new URL('../fixtures/trip-gps', import.meta.url))
const HEIC = `${TRIP}/pillow-heif-RGB_8__128x128.heic`
const SIX = ['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG', 'IMG_0004.JPG', 'IMG_0005.jpeg', 'IMG_0006.JPG'].map((n) => `${TRIP}/${n}`)
const FIVE = ['1', '2', '3', '4', '5'].map((n) => `${GPS}/IMG_010${n}.JPG`)

const SUB = '/travel-book/'
type Name = 'A' | 'B' | 'broken' | 'withdrawn' | 'rootA' | 'rootB'
const builds = {} as Record<Name, string>
test.beforeAll(async ({}, info) => {
  test.setTimeout(300_000)
  const at = (n: string) => `${info.project.outputDir}/releases/${n}`
  await Promise.all((['A', 'B', 'broken'] as const).map(async (n) => { builds[n] = await build(at(n), n, SUB) }))
  await Promise.all([build(at('withdrawn'), 'W', SUB, true).then((d) => { builds.withdrawn = d }), ...(['A', 'B'] as const).map(async (n) => { builds[`root${n}`] = await build(at(`root${n}`), n, './') })])
})

let site: Site, contexts: BrowserContext[] = []
test.afterEach(async () => { for (const c of contexts) await c.close(); contexts = []; await site?.stop() })
async function serve(release: Name): Promise<Site> { site = await new Site(release.startsWith('root') ? '/' : SUB).start(); site.dir = builds[release]; return site }
/** `fresh`: the browser knows nothing of them; else they get the start screen at once. */
async function person(browser: Browser, o: Parameters<Browser['newContext']>[0] = {}, fresh = false): Promise<BrowserContext> {
  const c = await browser.newContext({ acceptDownloads: true, ...o }); contexts.push(c)
  if (!fresh) await c.addInitScript(() => { try { localStorage.setItem('travel-book-started', '1') } catch { /* a page that is not the app's */ } })
  await c.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  return c
}
/** Release B as from before there was a worker: its page has no version, and at sw.js there is nothing, or the site's page for what is not there. */
async function serveBefore(there: 'nothing' | 'a page'): Promise<void> {
  site.dir = builds.B
  const page = readFileSync(`${builds.B}/index.html`, 'utf8').replace(/<meta name="travel-book-version"[^>]*>/, '')
  site.meddle = (p) => (p === '' ? page : p !== 'sw.js' ? undefined : there === 'nothing' ? 'missing' : '<h1>Not here</h1>')
}
const line = (p: Page) => p.getByTestId('offline-line')
const ready = (p: Page) => expect(line(p)).toHaveText('Ready to use without internet', { timeout: 30_000 })
const shows = (p: Page, v: 'A' | 'B' | 'W') => expect(p.getByText(`printable diary book, ${v}`)).toBeVisible()
async function visit(c: BrowserContext): Promise<Page> { const p = await c.newPage(); await p.goto(site.url); return p }
/** A visit until all is kept. */
async function kept(c: BrowserContext, release: Name): Promise<Page> { await serve(release); const p = await visit(c); await ready(p); return p }
const cut = async (c: BrowserContext, off = true) => { site.down = off; await c.setOffline(off) }
const stores = (p: Page) => p.evaluate(async () => (await caches.keys()).sort())

async function choose(page: Page, files: string[]) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose photos' }).click()
  await (await chooser).setFiles(files)
}
async function makeTrip(page: Page, name: string, files: string[]) {
  await choose(page, files)
  const d = page.getByRole('dialog', { name: 'Name your trip' })
  await d.getByLabel('Name').fill(name); await d.getByRole('button', { name: 'Make this trip' }).click()
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 })
}
const step = (p: Page, name: string) => p.getByRole('navigation', { name: 'Book steps' }).getByRole('button', { name }).click()
/** The line that a book is only in the browser goes before the one about a new version. */
const closeBackup = async (p: Page) => { await expect(p.getByTestId('update-line')).toHaveCount(0); await p.getByTestId('backup-line').getByRole('button', { name: 'Close this message' }).click() }
async function buildBook(page: Page) { await page.getByRole('button', { name: 'Build book' }).click(); await expect(page.getByTestId('editor')).toBeVisible({ timeout: 15_000 }) }
/** Whether a book the browser keeps has the name of a place. */
const namesPlaces = async () => {
  const wait = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  const db = await wait(indexedDB.open('travel-book-autosave'))
  const books = await wait(db.transaction('books').objectStore('books').getAll())
  db.close()
  return JSON.stringify(books).includes('"place":"Kathmandu"')
}
/** A photo taken in Kathmandu; those of the fixture trip were in the hills, out of reach of any place. */
function inKathmandu(to: string): string {
  const jpeg = 'data:image/jpeg;base64,' + readFileSync(FIVE[0]).toString('base64'), exif = piexif.load(jpeg)
  Object.assign(exif.GPS, { [piexif.GPSIFD.GPSLatitude]: [[27, 1], [42, 1], [0, 1]], [piexif.GPSIFD.GPSLongitude]: [[85, 1], [19, 1], [0, 1]] })
  writeFileSync(to, Buffer.from(piexif.insert(piexif.dump(exif), jpeg).split(',')[1], 'base64'))
  return to
}
async function exportPdf(page: Page) {
  await step(page, 'Export'); await page.getByRole('radio', { name: /^Screen/ }).check()
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export PDFs' }).click()
  // An export that fails says why, and no download comes of it.
  const words = page.getByRole('alert').getByTestId('export-status')
  const failed = words.waitFor({ timeout: 0 }).then(async () => { throw new Error(`The export failed: ${await words.textContent()}`) })
  dl.catch(() => {}); failed.catch(() => {})
  return PDFDocument.load(readFileSync(await (await Promise.race([dl, failed])).path())) // one copy: not zipped
}

for (const [where, A, B] of [['at the root', 'rootA', 'rootB'], ['under /travel-book/', 'A', 'B']] as const) {
  test(`after one visit the whole app works without internet, ${where}`, async ({ browser }, info) => {
    test.setTimeout(180_000)
    const c = await person(browser), page = await kept(c, A), errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errors.push(m.text()) })
    await cut(c); site.asked = []
    await expect(line(page)).toHaveText('No internet. Everything still works.')
    // In the very window of the first visit, which was loaded without the worker: HEIC, place names, PDF and flipbook.
    const fromElsewhere: string[] = []
    page.on('response', (r) => { if (r.url().startsWith('http') && !r.fromServiceWorker()) fromElsewhere.push(r.url()) })
    const heic = info.outputPath('IMG-20241103-WA0001.heic'); copyFileSync(HEIC, heic) // its name gives it a day of the trip
    await makeTrip(page, 'Goa', [inKathmandu(info.outputPath('IMG_0100.JPG')), ...FIVE, ...SIX, heic])
    await expect(page.getByTestId('thumb-error')).toHaveCount(0); await expect(page.getByTestId('thumb')).toHaveCount(13)
    const picture = page.getByRole('button', { name: /^IMG-20241103-WA0001\.heic/ })
    if (await picture.getAttribute('aria-pressed') !== 'true') await picture.click()
    await expect(picture).toHaveAttribute('aria-pressed', 'true')
    // One by one, with sharper pictures than the grid's. The first two are the same picture.
    await page.getByRole('button', { name: 'Go through photos one by one' }).click(); await page.waitForTimeout(350); await page.getByRole('button', { name: 'Start' }).click(); await page.waitForTimeout(350)
    await page.getByRole('button', { name: /^Show .* large$/ }).first().click()
    await expect(page.getByTestId('choose').locator('[data-sharp]')).toBeVisible()
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
    await buildBook(page)
    expect(await page.evaluate(async () => (await document.fonts.load('20px Kalam')).length)).toBe(1)
    await expect(page.getByRole('button', { name: /^Snow-capped mountain/ })).toBeVisible()
    await expect.poll(() => page.evaluate(() => Array.from(document.images).filter((i) => i.complete && !i.naturalWidth).length)).toBe(0)
    expect((await exportPdf(page)).getPageCount() % 4).toBe(0)
    await expect(page.getByTestId('export-missing')).toHaveCount(0) // the HEIC photo is in it too
    const flip = page.waitForEvent('download'); await page.getByRole('button', { name: 'Make flipbook' }).click()
    expect((await flip).suggestedFilename()).toMatch(/\.html$/); await expect(page.getByTestId('share-result')).toBeVisible()
    await page.waitForTimeout(1500)

    // The next day, still without: another window finds the trip, with the places its photos were taken at.
    const next = await visit(c)
    await shows(next, 'A'); await expect(line(next)).toHaveText('No internet. Everything still works.')
    await next.getByRole('button', { name: 'Continue Goa' }).click(); await expect(next.getByTestId('editor')).toBeVisible()
    await expect.poll(() => next.evaluate(namesPlaces)).toBe(true)
    await next.getByRole('button', { name: 'Credits & licences' }).click(); await expect(next.getByTestId('credits-text')).toContainText('Twemoji')
    const text = next.waitForEvent('popup'); await next.getByRole('link', { name: 'LGPL-3.0 licence text' }).click()
    await expect((await text).locator('body')).toContainText('GNU LESSER GENERAL PUBLIC LICENSE')
    expect(site.asked).toEqual([]); expect(fromElsewhere).toEqual([]); expect(errors).toEqual([])
  })

  test(`a new version leaves the open book alone, and is used when the person says so, ${where}`, async ({ browser }) => {
    const c = await person(browser); await (await kept(c, A)).close()
    site.dir = builds[B]
    const page = await visit(c), loads: string[] = []
    await shows(page, 'A') // at once, from what is kept
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads.push(f.url()) })
    await makeTrip(page, 'Goa', SIX)
    // Two whole ones: the store is there from the first file on, and the page knows of the version a moment after the last.
    await expect.poll(() => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).some((r) => r.url.endsWith('?complete'))))).filter(Boolean).length), { timeout: 60_000 }).toBe(2)
    await page.waitForTimeout(1000)
    await expect(page.getByTestId('update-line')).toHaveCount(0) // not while someone looks at the page
    await buildBook(page); await closeBackup(page)
    const offer = page.getByTestId('update-line')
    await expect(offer).toContainText('A new version is ready')
    // Parts it never loaded before come from its own version, which the server no longer has.
    const said: string[] = []; page.on('console', (m) => said.push(m.text())); page.on('worker', (w) => w.on('console', (m) => said.push(m.text())))
    await expect(page.getByRole('button', { name: 'Snow-capped mountain A' })).toBeVisible()
    expect((await exportPdf(page)).getPageCount() % 4).toBe(0)
    expect(said.filter((s) => s.startsWith('variant')).length).toBeGreaterThan(0); expect(said).not.toContain('variant B')
    expect(loads).toEqual([])

    // The last edit is a moment old, and still in its field.
    await step(page, 'Crew')
    await page.getByRole('textbox', { name: 'New person name' }).fill('Asha'); await page.getByRole('button', { name: 'Add person' }).click()
    await page.getByRole('textbox', { name: 'Dedication note' }).fill('To the hills')
    await offer.getByRole('button', { name: 'Use it now' }).click()
    await shows(page, 'B')
    await page.getByRole('button', { name: 'Continue Goa' }).click(); await expect(page.getByTestId('editor')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Snow-capped mountain B' })).toBeVisible()
    await step(page, 'Crew'); await expect(page.getByRole('textbox', { name: 'Dedication note' })).toHaveValue('To the hills')
    await expect.poll(async () => (await stores(page)).length, { timeout: 15_000 }).toBe(1) // no window uses A
    await cut(c); await page.reload(); await shows(page, 'B')
  })
}

test('without a trip open, a new version is there at the next start, with no reload', async ({ browser }) => {
  const c = await person(browser); await (await kept(c, 'A')).close(); site.dir = builds.B
  const page = await visit(c); await shows(page, 'A')
  await expect(line(page)).toContainText('A new version is ready', { timeout: 30_000 }); await page.close()
  site.asked = []; const next = await c.newPage(); let loads = 0
  next.on('framenavigated', () => loads++); await next.goto(site.url); await shows(next, 'B'); await ready(next)
  expect(loads).toBe(1); expect(site.asked.filter((p) => p !== 'sw.js')).toEqual([])
  site.dir = builds.A // and back, as when a release is undone
  const again = await visit(c); await expect(line(again)).toContainText('A new version is ready', { timeout: 30_000 })
  await again.getByRole('button', { name: 'Use it now' }).click(); await shows(again, 'A')
})

test('someone new has it kept once they are in the app, and opens the app without internet', async ({ browser }) => {
  const c = await person(browser, {}, true); await serve('A')
  const page = await visit(c); await expect(page.getByTestId('landing')).toBeVisible(); await page.waitForLoadState('networkidle')
  expect(site.asked).not.toContain('sw.js')
  await page.getByRole('button', { name: 'Make your book' }).first().click(); await ready(page); await page.close()
  await cut(c); const next = await visit(c); await shows(next, 'A')
  await next.getByRole('button', { name: 'About Travel Book' }).click(); await expect(next.getByTestId('landing')).toBeVisible()
})

test('someone from before the landing page gets the start screen, without internet too', async ({ browser }) => {
  const c = await person(browser, {}, true); await serve('A'); const page = await c.newPage()
  await page.goto(`${site.url}#start`); await ready(page)
  expect(await page.evaluate(() => localStorage.getItem('travel-book-started'))).toBeNull(); await page.close()
  site.dir = builds.B; const one = await visit(c); await shows(one, 'A')
  await expect(line(one)).toContainText('A new version is ready', { timeout: 30_000 })
  await one.evaluate(() => localStorage.clear()); await one.close()
  await cut(c); const next = await visit(c); await shows(next, 'B'); await expect(next.getByTestId('landing')).toHaveCount(0)
})

test('two windows stay on their two versions', async ({ browser }) => {
  const c = await person(browser), one = await kept(c, 'A'); await makeTrip(one, 'Goa', SIX); await buildBook(one)
  site.dir = builds.B
  const first = await visit(c); await expect(line(first)).toContainText('A new version is ready', { timeout: 30_000 }); await first.close()
  const two = await visit(c); await shows(two, 'B'); await ready(two); await makeTrip(two, 'Hills', FIVE); await buildBook(two)
  await two.waitForTimeout(500); expect(await stores(two)).toHaveLength(2)
  await cut(c)
  for (const [p, v] of [[one, 'A'], [two, 'B']] as const) {
    const said: string[] = []; p.on('console', (m) => said.push(m.text()))
    expect((await exportPdf(p)).getPageCount() % 4).toBe(0)
    expect([...new Set(said.filter((s) => s.startsWith('variant')))]).toEqual([`variant ${v}`])
  }
  await cut(c, false); await one.close(); await two.reload(); await ready(two)
  await expect.poll(async () => (await stores(two)).length).toBe(1)
})

test('a download that is cut short goes on at the next visit, and is not used before', async ({ browser }) => {
  const c = await person(browser); await serve('A')
  let worker = false, failed = 0
  site.meddle = (p, n) => { if (p === 'sw.js') worker = true; return worker && p !== 'sw.js' && n > 60 ? (failed++, 'fail') : undefined }
  const page = await visit(c)
  await expect.poll(() => failed, { timeout: 15_000 }).toBeGreaterThan(0); await expect(line(page)).toHaveText('', { timeout: 30_000 }) // tried twice more
  await shows(page, 'A'); await makeTrip(page, 'Goa', SIX.slice(0, 2)) // it works all the same
  // What came of the parts that no start screen loads.
  const got = await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map((r) => new URL(r.url).pathname.slice(13)).filter((p) => p.startsWith('illustrations')))
  expect(got.length).toBeGreaterThan(0)
  await cut(c); await expect(page.reload()).rejects.toThrow(/ERR_/) // no half version
  await cut(c, false); site.asked = []; site.meddle = () => undefined
  const next = await visit(c); await ready(next)
  expect(site.asked.filter((p) => got.includes(p))).toEqual([])
  await cut(c); await next.reload(); await shows(next, 'A')
})

test('a file that is not what the release says is never used', async ({ browser }) => {
  const c = await person(browser); await serve('A')
  let seen = 0
  site.meddle = (p) => (p.startsWith('fonts') && p.includes('Amatic') && p.endsWith('.ttf') ? (seen++, 'from another release') : undefined)
  const page = await visit(c); await expect.poll(() => seen, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect(line(page)).toHaveText('', { timeout: 30_000 }); await page.close()
  site.meddle = () => undefined; await ready(await visit(c))
})

test('a release that does not start is left as soon as there is a better one', async ({ browser }) => {
  const c = await person(browser); await (await kept(c, 'A')).close(); site.dir = builds.broken
  const page = await visit(c); await expect(line(page)).toContainText('A new version is ready', { timeout: 30_000 }); await page.close()
  const bad = await visit(c); await expect(bad.locator('#root')).toBeEmpty(); await bad.waitForTimeout(500); await bad.close()
  site.dir = builds.B
  const good = await visit(c); await shows(good, 'B'); await ready(good)
})

for (const net of ['none', 'slow'] as const) {
  test(`after a release that does not start, the one before it opens where the internet is ${net}`, async ({ browser }) => {
    const c = await person(browser), first = await kept(c, 'A'); await first.reload(); await ready(first); await first.close() // it has started from what is kept
    site.dir = builds.broken
    const page = await visit(c); await expect(line(page)).toContainText('A new version is ready', { timeout: 30_000 }); await page.close()
    if (net === 'none') await cut(c)
    else site.meddle = (p) => (p === '' ? 'hang' : undefined)
    const bad = await visit(c); await expect(bad.locator('#root')).toBeEmpty(); await bad.waitForTimeout(500); await bad.close()
    for (let i = 0; i < 2; i++) { const p = await visit(c); await shows(p, 'A'); await p.waitForTimeout(500); await expect(line(p)).not.toContainText('new version'); await p.close() }
    await cut(c, false); site.meddle = () => undefined; site.dir = builds.B; const good = await visit(c); await shows(good, 'B')
  })
}

for (const how of ['nothing', 'a page'] as const) {
  test(`a release with ${how} where the worker was does not hold anyone to the version before`, async ({ browser }) => {
    const c = await person(browser); await (await kept(c, 'A')).close(); await serveBefore(how)
    const page = await visit(c); await shows(page, 'A'); await expect(line(page)).toHaveText(/^Ready/); await page.waitForTimeout(2500); await page.close()
    for (let i = 0; i < 2; i++) { const p = await visit(c); await shows(p, 'B'); await p.close() }
    await cut(c); await shows(await visit(c), 'A') // better than nothing
  })
}

test('after a single visit the app opens though the internet hangs', async ({ browser }) => {
  const c = await person(browser); await (await kept(c, 'A')).close()
  const short = await c.newPage(); await short.route('**/assets/index-*.js', () => {}); await short.goto(site.url, { waitUntil: 'commit' }); await short.close() // a start cut short
  site.meddle = () => 'hang'
  const page = await visit(c); await shows(page, 'A'); await expect(line(page)).toHaveText(/^Ready/)
})

test('a login page never takes the place of what is kept', async ({ browser }) => {
  const c = await person(browser), page = await kept(c, 'A')
  site.meddle = (p) => (p === '' || p === 'sw.js' ? '<h1>Welcome to the hotel</h1>' : undefined)
  // As after a start that was cut short: the internet is asked first.
  await page.evaluate(async () => { const s = await caches.open((await caches.keys())[0]); for (const r of await s.keys()) if (r.url.endsWith('?trusted')) await s.delete(r) })
  await page.reload(); await shows(page, 'A'); await page.waitForTimeout(2500)
  await page.reload(); await shows(page, 'A') // though the worker was in doubt by then
  const other = await person(browser), p = await visit(other); await expect(p.getByText('Welcome to the hotel')).toBeVisible()
})

test('a tab opened before all this still finds its fonts and stickers, and a link with something added opens offline', async ({ browser }) => {
  const c = await person(browser), page = await kept(c, 'A')
  for (const f of ['fonts/Kalam-Bold.ttf', 'stickers/index.json', 'papers/map.jpg', 'places/places.bin.gz', 'illustrations/city.svg', 'licenses/SOURCES.txt']) expect(await page.evaluate(async (p) => (await fetch(p)).status, f), f).toBe(200)
  expect(await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).filter((r) => /\/(fonts|stickers)\//.test(r.url)).length)).toBe(0)
  await cut(c); const p = await c.newPage(); await p.goto(`${site.url}?fbclid=1`); await shows(p, 'A'); expect(p.url()).toBe(`${site.url}?fbclid=1`)
  await makeTrip(p, 'Goa', [HEIC, ...SIX.slice(0, 1)]); await expect(p.getByTestId('thumb-error')).toHaveCount(0)
})

test('files damaged in the store are found and loaded again', async ({ browser }) => {
  const c = await person(browser), page = await kept(c, 'A')
  await page.evaluate(async () => { const s = await caches.open((await caches.keys())[0]); for (const r of await s.keys()) if (/assets\/index-.*js/.test(r.url)) await s.put(r, new Response('damaged', { headers: { 'Content-Type': 'text/javascript' } })) })
  await page.reload(); await expect(page.locator('#root')).toBeEmpty()
  await page.reload(); await shows(page, 'A'); await ready(page)
  await cut(c); await page.reload(); await shows(page, 'A')
})

test('withdrawn, it is all gone, and what other sites here have is not', async ({ browser }) => {
  const c = await person(browser); await serve('A')
  const other = await c.newPage(); await other.goto(`${site.origin}/other-site/`)
  await other.evaluate(async () => { await (await caches.open('their things')).put('/x', new Response('x')); await navigator.serviceWorker.register('/other-site/sw.js', { scope: '/other-site/' }) })
  const page = await visit(c); await ready(page); await makeTrip(page, 'Goa', SIX); await buildBook(page)
  site.dir = builds.withdrawn
  const next = await visit(c); await expect.poll(async () => { await next.reload(); return next.getByText('printable diary book, W').count() }, { timeout: 20_000, intervals: [1000] }).toBe(1)
  await expect(line(next)).toHaveCount(0)
  expect((await exportPdf(page)).getPageCount() % 4).toBe(0) // the book that was open has all its parts
  await page.close(); await next.reload()
  await expect.poll(() => stores(next)).toEqual(['their things']); await next.reload(); await shows(next, 'W')
  expect(await next.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname))).toEqual(['/other-site/'])
  await expect(next.getByRole('button', { name: 'Continue Goa' })).toBeVisible()
})

test('an export whose worker is lost on the way starts another, and one that gets no answer can be cancelled', async ({ browser }) => {
  const c = await person(browser)
  // The request of the first worker is never answered, as Chrome can do while one version takes over from another.
  await c.addInitScript(() => {
    const Real = Worker; let lost = false
    window.Worker = class extends Real { constructor(url: string | URL, o?: WorkerOptions) { const lose = o?.name === 'export' && !lost; if (lose) lost = true; super(lose ? 'never.js' : url, o) } }
  })
  const page = await kept(c, 'A'); site.meddle = (p) => (p === 'never.js' ? 'hang' : undefined)
  await makeTrip(page, 'Goa', SIX.slice(0, 2)); await buildBook(page)
  expect((await exportPdf(page)).getPageCount() % 4).toBe(0); expect(site.asked).toContain('never.js')
  // Now nothing is kept, and the server takes the connection and says nothing.
  await page.reload(); await page.getByRole('button', { name: 'Continue Goa' }).click(); await expect(page.getByTestId('editor')).toBeVisible(); await step(page, 'Export')
  await page.evaluate(async () => { for (const n of await caches.keys()) { const s = await caches.open(n); for (const r of await s.keys()) await s.delete(r) } })
  site.meddle = () => 'hang'
  await page.getByRole('button', { name: 'Export PDFs' }).click(); await expect(page.getByTestId('export-status')).toHaveText('Loading fonts and the PDF writer…')
  await page.getByRole('button', { name: 'Cancel' }).click(); await expect(page.getByTestId('export-status')).toHaveText('Export cancelled.')
})

test('with the data saver on it waits for a press', async ({ browser }) => {
  const c = await person(browser); await c.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }))
  await serve('A'); const page = await visit(c), ask = page.getByRole('button', { name: /^Keep the app on this device \(6(\.\d)? MB\)$/ })
  await expect(ask).toBeVisible({ timeout: 15_000 }); expect(site.asked.filter((p) => p.endsWith('.gz'))).toEqual([])
  await ask.click(); await ready(page)
})

test('where it does not fit, the app works as before and takes up nothing', async ({ browser }) => {
  const c = await person(browser); await serve('A'); const page = await c.newPage(), cdp = await c.newCDPSession(page)
  const room = (quotaSize: number) => cdp.send('Storage.overrideQuotaForOrigin', { origin: site.origin, quotaSize })
  // Chrome does not say how much room there really is: it is found out half-way, too fast to watch, and noted.
  await room(5_000_000); await page.goto(site.url)
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('|full'))), { timeout: 15_000 }).toBe(true)
  // It did begin: this is among the first files the worker asks for. Which others come before the room is used up differs.
  expect(site.asked).toContain('apple-touch-icon.png'); await expect(line(page)).toHaveText('')
  expect(await stores(page)).toEqual([])
  await makeTrip(page, 'Goa', SIX); await buildBook(page); await page.waitForTimeout(1500)
  // And once there is room it is kept.
  await room(500_000_000); await page.reload(); await page.waitForTimeout(2000); await expect(line(page)).toHaveText(''); expect(await stores(page)).toEqual([]) // not for a day
  await page.evaluate(() => localStorage.clear()); await page.reload(); await ready(page); await expect(page.getByRole('button', { name: 'Continue Goa' })).toBeVisible()
})

test('photos that do not fit cost nobody the app while there is no internet, and choosing some costs nothing at all', async ({ browser }, info) => {
  // Room for the app and little more. Chrome looks again only once what it found free at first is used up: hence so many.
  const c = await person(browser); await serve('A'); const page = await c.newPage(), cdp = await c.newCDPSession(page)
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: site.origin, quotaSize: 14_000_000 }); await page.goto(site.url); await ready(page)
  await makeTrip(page, 'Goa', SIX.slice(0, 2)); await buildBook(page); await page.waitForTimeout(1500); await cut(c)
  const large = [...SIX.slice(2), ...FIVE].map((f, i) => { const to = info.outputPath(`IMG_${i}.JPG`); writeFileSync(to, Buffer.concat([readFileSync(f), Buffer.alloc(2_000_000, i)])); return to })
  await step(page, 'Pick'); const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Add photos' }).click(); await (await chooser).setFiles(large)
  await expect(page.getByTestId('copy-notice')).toContainText(/no room for/, { timeout: 15_000 }); expect(await stores(page)).toHaveLength(1)
  expect((await exportPdf(page)).getPageCount() % 4).toBe(0)
  await page.reload(); await shows(page, 'A'); await expect(line(page)).toHaveText(/^Ready|Everything still works/) // the emulation can say either after a reload
  await choose(page, large); const d = page.getByRole('dialog', { name: 'Name your trip' }); await expect(d).toContainText(/MB/); await page.waitForTimeout(500); await d.getByRole('button', { name: 'Cancel' }).click()
  expect(await stores(page)).toHaveLength(1)
})

test('without internet and without its files, a part that is lacking is said so, and works when connected again', async ({ browser }) => {
  const c = await person(browser), page = await kept(c, 'A'); await makeTrip(page, 'Goa', [...SIX.slice(0, 2)]); await buildBook(page); await step(page, 'Export')
  await page.evaluate(async () => { for (const n of await caches.keys()) { const s = await caches.open(n); for (const r of await s.keys()) await s.delete(r); await caches.delete(n) } }); await cut(c)
  const said = 'This part of the app needs internet. Your book is safe: keep this window open, and try again when you are connected.'
  await page.getByRole('button', { name: 'Export PDFs' }).click(); await expect(page.getByTestId('export-status')).toHaveText(said)
  await page.getByRole('button', { name: 'Make flipbook' }).click(); await expect(page.getByTestId('share-notice')).toHaveText(said)
  await cut(c, false); expect((await exportPdf(page)).getPageCount() % 4).toBe(0)
  // Reading photos needs a part too, and HEIC another.
  await cut(c); await page.getByRole('button', { name: 'Your trips' }).click(); await makeTrip(page, 'Hills', [SIX[0], HEIC])
  await page.locator('summary', { hasText: 'could not be read' }).click(); await expect(page.getByTestId('thumb-error').filter({ hasText: '.heic' })).toContainText(said)
})

test('an export that lacks only the HEIC part makes no book with holes', async ({ browser }, info) => {
  const c = await person(browser), page = await kept(c, 'A'), heic = info.outputPath('IMG-20241102-WA0001.heic'); copyFileSync(HEIC, heic)
  await makeTrip(page, 'Goa', [SIX[0], heic]); const picture = page.getByRole('button', { name: /^IMG-20241102-WA0001\.heic/ })
  if (await picture.getAttribute('aria-pressed') !== 'true') await picture.click()
  await buildBook(page); await step(page, 'Export')
  expect(await page.evaluate(async () => { let n = 0; for (const name of await caches.keys()) { const s = await caches.open(name); for (const r of await s.keys()) if (/assets\/(lib)?heic|assets\/libheif/.test(r.url)) { await s.delete(r); n++ } } return n })).toBeGreaterThan(1)
  await cut(c); await page.getByRole('button', { name: 'Export PDFs' }).click()
  await expect(page.getByTestId('export-status')).toContainText('This part of the app needs internet', { timeout: 15_000 }); await expect(page.getByTestId('export-result')).toHaveCount(0)
})

test('on a network with no internet behind it photos cost nobody the app either, and nobody is told to load it anew', async ({ browser }, info) => {
  const c = await person(browser); await serve('A'); const page = await c.newPage(), cdp = await c.newCDPSession(page)
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: site.origin, quotaSize: 14_000_000 }); await page.goto(site.url); await ready(page)
  await makeTrip(page, 'Goa', SIX.slice(0, 2)); await buildBook(page); await page.waitForTimeout(1500)
  // The browser says it is connected, but nothing comes: a hotel cannot answer for an address that begins with https.
  site.meddle = () => 'fail'; expect(await page.evaluate(() => navigator.onLine)).toBe(true)
  const large = [...SIX.slice(2), ...FIVE].map((f, i) => { const to = info.outputPath(`IMG_${i}.JPG`); writeFileSync(to, Buffer.concat([readFileSync(f), Buffer.alloc(2_000_000, i)])); return to })
  await step(page, 'Pick'); const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Add photos' }).click(); await (await chooser).setFiles(large)
  await expect(page.getByTestId('copy-notice')).toContainText(/no room for/, { timeout: 15_000 }); expect(await stores(page)).toHaveLength(1)
  // Should its files be gone all the same, it says what is so.
  await page.evaluate(async () => { for (const n of await caches.keys()) { const s = await caches.open(n); for (const r of await s.keys()) await s.delete(r) } })
  await step(page, 'Export'); await page.getByRole('button', { name: 'Export PDFs' }).click()
  await expect(page.getByTestId('export-status')).toContainText('keep this window open')
  site.meddle = () => undefined; expect((await exportPdf(page)).getPageCount() % 4).toBe(0) // with internet again, without loading anew
})

test('an export is finished before a new version is used', async ({ browser }) => {
  const c = await person(browser); await (await kept(c, 'A')).close(); site.dir = builds.B
  const page = await visit(c); await expect(line(page)).toContainText('A new version is ready', { timeout: 30_000 })
  await makeTrip(page, 'Goa', SIX); await buildBook(page); await closeBackup(page); await step(page, 'Export')
  const use = page.getByTestId('update-line').getByRole('button', { name: 'Use it now' }); await expect(use).toBeEnabled()
  await page.getByRole('button', { name: 'Export PDFs' }).click(); await expect(use).toBeDisabled()
  await expect(page.getByTestId('update-line')).toContainText('when this is done')
  await expect(page.getByTestId('export-result')).toBeVisible({ timeout: 60_000 }); await expect(use).toBeEnabled()
})

test('the worker is always asked of the server, and what is not the app\'s own is left alone', async ({ browser }) => {
  const c = await person(browser), page = await kept(c, 'A'); await page.reload(); await shows(page, 'A')
  const from = async (path: string) => { const r = page.waitForResponse((x) => x.url() === new URL(path, site.url).href); await page.evaluate((p) => fetch(p).catch(() => {}), path); return (await r).fromServiceWorker() }
  expect(await from('sw.js')).toBe(false); expect(await from('nothing.json')).toBe(false); expect(await from('favicon.svg?x=1')).toBe(false); expect(await from('favicon.svg')).toBe(true)
  await cut(c); site.asked = []; await expect(page.goto(`${site.origin}/other-site/`)).rejects.toThrow(/ERR_/)
})

test('nothing on the start screen moves as the line changes', async ({ browser }) => {
  for (const [width, height, touch] of [[320, 640, true], [390, 844, true], [1440, 900, false]] as const) {
    const c = await person(browser, { viewport: { width, height }, hasTouch: touch, isMobile: touch }); await serve('A')
    let go = false; site.meddle = (p) => (!go && p.startsWith('licenses') ? 'hang' : undefined)
    const page = await visit(c), boxes = () => page.evaluate(() => Array.from(document.querySelectorAll('main *')).filter((e) => !e.closest('[data-testid=offline-line]') || e.matches('[data-testid=offline-line]')).map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)].join() }))
    await expect(line(page)).toBeAttached(); const was = await boxes()
    await expect(line(page)).toHaveText(/^Getting/, { timeout: 15_000 }); expect(await boxes()).toEqual(was)
    await cut(c); expect(await boxes()).toEqual(was); await cut(c, false)
    await c.close(); await site.stop()
    const d = await person(browser, { viewport: { width, height }, hasTouch: touch, isMobile: touch }), p = await kept(d, 'A'); expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await d.close(); await site.stop()
  }
})

test('it can be installed: the browser finds nothing missing, and the button is there when it says so', async ({ browser }) => {
  for (const release of ['A', 'rootA'] as const) {
    const c = await person(browser), page = await kept(c, release), cdp = await c.newCDPSession(page)
    const found = await cdp.send('Page.getAppManifest')
    expect(found.errors).toEqual([]); expect(found.url).toBe(`${site.url}manifest.webmanifest`)
    // A window of a test is a private one; that is the only thing in the way.
    expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito')).toEqual([])
    for (const n of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) expect((await page.request.get(site.url + n)).ok(), n).toBe(true)
    const top = () => page.getByRole('heading', { name: 'Travel Book' }).boundingBox(), was = await top()
    await page.evaluate(() => { dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { document.title = 'asked' }, userChoice: Promise.resolve() })) })
    await expect(page.getByRole('button', { name: 'Install app' })).toBeVisible(); expect(await top()).toEqual(was)
    await page.getByRole('button', { name: 'Install app' }).click(); await expect(page).toHaveTitle('asked'); await expect(page.getByRole('button', { name: 'Install app' })).toHaveCount(0)
    await c.close(); await site.stop()
  }
})

test('on an iPhone it says how, and that trips do not come along; installed, there is a way back from a folder', async ({ browser }) => {
  await serve('A')
  const phone = await person(browser, { ...devices['iPhone 13'], defaultBrowserType: undefined } as never)
  await phone.addInitScript(() => { delete (window as { onbeforeinstallprompt?: unknown }).onbeforeinstallprompt })
  const page = await visit(phone); await expect(page.getByText('To install: Share, then Add to Home Screen.')).toBeVisible(); await expect(page.getByText('keeps its own trips')).toHaveCount(0)
  await makeTrip(page, 'Goa', SIX.slice(0, 2)); await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('menuitem', { name: 'Your trips' }).click()
  await expect(page.getByText('keeps its own trips')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  const c = await person(browser)
  await c.addInitScript(() => { const real = matchMedia.bind(window); window.matchMedia = (q) => (q.includes('display-mode') ? { ...real('all'), matches: true, addEventListener() {}, removeEventListener() {} } as MediaQueryList : real(q)) })
  const own = await visit(c); await expect(own.getByRole('button', { name: 'Install app' })).toHaveCount(0)
  const chooser = own.waitForEvent('filechooser'); await own.getByRole('button', { name: 'Open trip folder' }).click(); await (await chooser).setFiles(GPS)
  await expect(own.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 30_000 }); await buildBook(own)
  await own.getByRole('button', { name: 'Start screen' }).click(); await shows(own, 'A')
  const again = own.waitForEvent('filechooser'); await own.getByRole('button', { name: 'Open trip folder' }).click(); await (await again).setFiles(GPS)
  await expect(own.getByRole('button', { name: 'Continue where you left off' })).toBeVisible() // kept, though left at once
  await own.getByRole('button', { name: 'Back to the start screen' }).click(); await shows(own, 'A')
})
