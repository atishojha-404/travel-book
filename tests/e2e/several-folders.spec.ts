// Friends' photos in a trip folder: copied in and named, found again the next day, picked, and their clocks corrected
// apart. The folders are real ones that can be written, in the browser's private file system. At the end the same for a
// trip kept in the browser, on a phone.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import piexif from 'piexifjs'
import sharp from 'sharp'
import { small, sticksOut } from './controls'

const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) }
const LOCAL = fileURLToPath(new URL('../../.local/', import.meta.url))

/** A photo with a date ('2024:11:05 10:00:00'), or without. */
async function photo(hue: number, date?: string, model = 'Pixel 7'): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="100%" height="100%" fill="hsl(${hue},45%,55%)"/><circle cx="${100 + ((hue * 7) % 440)}" cy="${120 + ((hue * 3) % 240)}" r="100" fill="hsl(${hue + 40},60%,80%)"/><path d="M0 480 L${80 + ((hue * 5) % 400)} 170 L450 340 L640 480Z" fill="hsl(${hue + 180},30%,30%)"/></svg>`
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer()
  if (!date) return jpeg
  const exif = piexif.dump({ '0th': { [piexif.ImageIFD.Model]: model }, Exif: { [piexif.ExifIFD.DateTimeOriginal]: date } })
  return Buffer.from(piexif.insert(exif, 'data:image/jpeg;base64,' + jpeg.toString('base64')).split(',')[1], 'base64')
}
const at = (day: number, h: number) => `2024:11:${String(day).padStart(2, '0')} ${String(h).padStart(2, '0')}:00:00`
type Files = Record<string, Buffer>
async function own(): Promise<Files> {
  return Object.fromEntries(await Promise.all([[4, 8], [4, 12], [4, 17], [5, 9], [5, 13], [5, 18]].map(async ([d, h], i) => [`IMG_${i + 1}.jpg`, await photo(i * 50, at(d, h))])))
}
/** Three from the days of the trip, one long before, one without a date, and one that is in the trip. */
async function ravis(trip: Files): Promise<Files> {
  return {
    'DCIM/IMG_1.jpg': await photo(15, at(4, 10)), 'DCIM/IMG_2.jpg': await photo(75, at(5, 11)), 'DCIM/IMG_3.jpg': await photo(135, at(5, 15)),
    'DCIM/old.jpg': await photo(195, '2021:03:03 10:00:00'), 'beach.jpg': await photo(255), 'sent.jpg': trip['IMG_1.jpg'],
  }
}

/** The app opens "Goa 2024", and "phone" where a friend's folder is asked for. */
async function start(page: Page, folders: Record<string, Files>) {
  await page.addInitScript(() => {
    ;(window as unknown as { showDirectoryPicker(o?: { id?: string }): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async (o) =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(o?.id === 'friend' ? 'phone' : 'Goa 2024')
  })
  await page.goto('/')
  for (const [name, files] of Object.entries(folders)) {
    await page.evaluate(async ([name, files]) => {
      const top = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })
      for (const [path, b64] of Object.entries(files)) {
        const segs = path.split('/'), file = segs.pop()!
        let dir = top
        for (const s of segs) dir = await dir.getDirectoryHandle(s, { create: true })
        const w = await (await dir.getFileHandle(file, { create: true })).createWritable()
        await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
        await w.close()
      }
    }, [name, Object.fromEntries(Object.entries(files).map(([p, b]) => [p, b.toString('base64')]))] as const)
  }
}
/** What is in the trip folder, with the size of each. */
const inTrip = (page: Page) => page.evaluate(async () => {
  const out: Record<string, number> = {}
  async function walk(dir: FileSystemDirectoryHandle, at: string) {
    for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (h.kind === 'file') out[at + h.name] = (await (h as FileSystemFileHandle).getFile()).size
      else await walk(h as FileSystemDirectoryHandle, `${at}${h.name}/`)
    }
  }
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('Goa 2024'), '')
  return out
})
const done = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
async function open(page: Page) {
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await done(page)
}
const dialog = (page: Page) => page.getByTestId('someone')
const notice = (page: Page) => page.getByTestId('someone-notice')
const people = (page: Page) => page.getByRole('group', { name: 'Whose photos to show' }).getByRole('button')
const clocks = (page: Page) => page.getByText('Camera clocks (2)').click()
async function ask(page: Page, name: string) {
  await page.getByRole('button', { name: "Add someone's photos" }).click()
  await dialog(page).getByLabel('Whose photos are they?').fill(name)
  await dialog(page).getByRole('button', { name: /^Choose .*'s folder$/ }).click()
}

test('a friend\'s photos are copied in, picked and corrected apart, and there again the next day', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  const trip = await own(), phone = await ravis(trip)
  await start(page, { 'Goa 2024': trip, phone })
  await open(page)
  await expect(page.getByTestId('pick-count')).toHaveText(/ of 6 photos picked/)
  await ask(page, 'Ravi')
  await expect(dialog(page)).toContainText("Ravi's folder has 6 photos, from 3 Mar 2021 to 5 Nov 2024. 1 is in your trip already. 3 are from the days of your trip (4 to 5 Nov, and a day before and after). 1 has no date.")
  await expect(dialog(page)).toContainText('They are copied into "Goa 2024/Ravi"')
  expect(Object.keys(await inTrip(page))).toHaveLength(6)
  await dialog(page).getByRole('button', { name: 'Copy the 3' }).click()
  await expect(notice(page)).toContainText('3 photos from Ravi. 1 was there already. None are picked yet.')
  const there = await inTrip(page)
  expect(there).toEqual(Object.fromEntries([...Object.entries(trip), ...['DCIM/IMG_1.jpg', 'DCIM/IMG_2.jpg', 'DCIM/IMG_3.jpg'].map((p) => [`Ravi/${p}`, phone[p]] as const)].map(([p, b]) => [p, b.length])))
  await done(page)
  await expect(page.getByTestId('thumb-error')).toHaveCount(0)

  // Whose is whose.
  await expect(people(page)).toHaveText(['Everyone 9', 'Ravi 3', 'No name 6', 'Change names'])
  await people(page).filter({ hasText: 'Ravi' }).click()
  await expect(page.locator('.tb-pick__tile')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Ravi/DCIM/IMG_1.jpg, from Ravi, not picked' })).toBeVisible()
  await notice(page).getByRole('button', { name: 'Pick the best again' }).click()
  await expect(notice(page)).toContainText('Picked again')
  await expect(page.getByRole('button', { name: /, from Ravi, picked$/ }).first()).toBeVisible()

  // His clock, and not the owner's of the same model.
  await clocks(page)
  await expect(page.getByLabel('Clock offset for Pixel 7', { exact: true })).toHaveValue('+0:00')
  const his = page.getByLabel('Clock offset for Pixel 7 (Ravi)')
  await his.fill('+24:00'); await his.press('Enter')
  await people(page).filter({ hasText: 'Ravi' }).click()
  await expect(page.locator('.tb-pick__day-title')).toHaveText(['Day 2 · 5 Nov 2024', 'Day 3 · 6 Nov 2024'])

  await page.waitForTimeout(1500) // until the draft is kept
  await page.reload()
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await page.getByRole('button', { name: 'Continue where you left off' }).click()
  await done(page)
  await expect(people(page)).toHaveText(['Everyone 9', 'Ravi 3', 'No name 6', 'Change names'])
  await clocks(page)
  await expect(page.getByLabel('Clock offset for Pixel 7 (Ravi)')).toHaveValue('+24:00')
  await expect(page.getByText(/in an earlier version of the app/)).toHaveCount(0)

  // The same folder once more: only what was left the first time is new.
  await ask(page, 'ravi')
  await expect(dialog(page)).toContainText('4 are in your trip already.')
  await dialog(page).getByRole('button', { name: /^Copy all 2/ }).click()
  await expect(notice(page)).toContainText('2 photos from Ravi. 4 were there already.')
  expect(Object.keys(await inTrip(page)).filter((p) => p.startsWith('Ravi'))).toEqual(expect.arrayContaining(['Ravi/beach.jpg', 'Ravi/DCIM/old.jpg']))
  expect(Object.keys(await inTrip(page)).filter((p) => !p.startsWith('Ravi/')).sort()).toEqual(Object.keys(trip).sort())
  expect(errors).toEqual([])
})

test('stopped midway keeps what was copied, and leaving the page asks first', async ({ page }) => {
  test.setTimeout(90_000)
  const trip = await own()
  await page.addInitScript(() => {
    const write = FileSystemWritableFileStream.prototype.write
    FileSystemWritableFileStream.prototype.write = async function (...a) { if ((window as { slow?: boolean }).slow) await new Promise((r) => setTimeout(r, 700)); return write.apply(this, a) }
  })
  await start(page, { 'Goa 2024': trip, phone: Object.fromEntries(await Promise.all(Array.from({ length: 12 }, async (_, i) => [`R${i}.jpg`, await photo(i * 29 + 3, at(5, 6 + i))]))) })
  await open(page)
  await page.evaluate(() => { (window as { slow?: boolean }).slow = true })
  await ask(page, 'Ravi')
  await dialog(page).getByRole('button', { name: 'Copy the 12' }).click()
  await expect(dialog(page).getByRole('status')).toContainText(/[1-9] of 12 photos copied/, { timeout: 15_000 })
  expect(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })).toBe(true)
  await dialog(page).getByRole('button', { name: 'Stop' }).click()
  await expect(notice(page)).toContainText('before you stopped. To copy the rest, add the same folder again.')
  expect(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented })).toBe(false)
  const came = Object.entries(await inTrip(page)).filter(([p]) => p.startsWith('Ravi/'))
  expect(came.length).toBeGreaterThan(0)
  expect(came.length).toBeLessThan(12)
  expect(came.every(([, size]) => size > 0)).toBe(true)
  await page.evaluate(() => { (window as { slow?: boolean }).slow = false })
  await done(page)
  await ask(page, 'Ravi')
  await dialog(page).getByRole('button', { name: `Copy the ${12 - came.length}` }).click()
  await expect(notice(page)).toContainText(`${12 - came.length} photos from Ravi.`)
  await expect(people(page).nth(1)).toHaveText('Ravi 12')
})

test('a trip that can only be read: how to do it by hand, and naming a folder that is inside', async ({ page }) => {
  test.setTimeout(90_000)
  const dir = `${LOCAL}e2e-several-folders/Goa 2024`
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(`${dir}/Ravi`, { recursive: true })
  for (const [name, data] of Object.entries(await own())) writeFileSync(`${dir}/${name}`, data)
  for (const [i, n] of ['a.jpg', 'b.jpg'].entries()) writeFileSync(`${dir}/Ravi/${n}`, await photo(i * 40 + 20, at(5, 10 + i)))
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(dir)
  await done(page)
  await page.getByRole('button', { name: "Add someone's photos" }).click()
  await expect(dialog(page)).toContainText('into "Goa 2024"')
  await dialog(page).getByRole('button', { name: 'Say whose photos are in Ravi' }).click()
  await page.keyboard.press('Escape') // only out of the name
  await expect(dialog(page).getByRole('button', { name: 'Say whose photos are in Ravi' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog(page).getByLabel(/^Whose photos are in/)).toHaveValue('Ravi')
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toContainText('The photos in "Ravi" are shown as Ravi\'s.')
  await page.keyboard.press('Escape')
  await expect(people(page)).toHaveText(['Everyone 8', 'Ravi 2', 'No name 6', 'Change names'])
  await clocks(page)
  await expect(page.getByLabel('Clock offset for Pixel 7 (Ravi)')).toBeVisible()
  rmSync(`${LOCAL}e2e-several-folders`, { recursive: true, force: true })
})

for (const [width, height] of [[320, 568], [390, 844], [1440, 900]] as const) {
  test(`every step fits at ${width} px`, async ({ browser }) => {
    test.setTimeout(90_000)
    const touch = width < 1200, ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
    const page = await ctx.newPage()
    const trip = await own(), phone = await ravis(trip)
    const fits = async () => { expect(await sticksOut(page)).toBeLessThanOrEqual(0); if (touch) expect(await small(page)).toEqual([]) }
    await start(page, { 'Goa 2024': { ...trip, 'Meera/m.jpg': await photo(300, at(4, 14)) }, phone })
    await open(page)
    await page.getByRole('button', { name: "Add someone's photos" }).click()
    await fits()
    await dialog(page).getByRole('button', { name: 'Say whose photos are in Meera' }).click()
    await fits()
    await dialog(page).getByRole('button', { name: 'Use this name' }).click()
    await dialog(page).getByLabel('Whose photos are they?').fill('Ravi')
    await dialog(page).getByRole('button', { name: "Choose Ravi's folder" }).click()
    await dialog(page).getByRole('checkbox', { name: 'Also the 1 without a date' }).check()
    await fits()
    await dialog(page).getByRole('button', { name: 'Copy the 4' }).click()
    await expect(notice(page)).toBeVisible()
    await done(page)
    await expect(people(page).filter({ hasText: 'Ravi' })).toHaveText('Ravi 4')
    await fits()
    // The words have the focus, and with one button left that stands beside them.
    await expect(notice(page).getByText(/^4 photos from Ravi/)).toBeFocused()
    await notice(page).getByRole('button', { name: 'Pick the best again' }).click()
    await expect(notice(page)).toContainText('Picked again')
    const [words, cross] = await Promise.all([notice(page).locator('p').boundingBox(), notice(page).getByRole('button', { name: 'Close this note' }).boundingBox()])
    expect(cross!.y).toBeLessThan(words!.y + words!.height)
    expect(cross!.x).toBeGreaterThanOrEqual(words!.x + words!.width - 1)
    await shot(page, `picked-${width}`)

    await page.getByText(/^Camera clocks/).click()
    await page.getByRole('button', { name: 'Wrong date? Pixel 7 (Ravi)' }).click()
    await fits()
    await shot(page, `clock-${width}`)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Wrong date? Pixel 7 (Ravi)' })).toBeFocused()

    // A name as long as names may be widens nothing.
    const long = 'Ravindranathan'.repeat(5).slice(0, 60), inside = async () => expect(await dialog(page).evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0)
    await people(page).filter({ hasText: 'Change names' }).click()
    await expect(dialog(page).getByRole('heading', { name: 'Folders in your trip' })).toBeInViewport()
    await shot(page, `names-${width}`)
    await dialog(page).getByRole('button', { name: 'Change the name Ravi' }).click()
    await dialog(page).getByLabel(/^Whose photos are in/).fill(long)
    await dialog(page).getByRole('button', { name: 'Use this name' }).click()
    await inside()
    await dialog(page).getByLabel('Whose photos are they?').fill(long)
    await inside()
    await fits()
    await shot(page, `long-${width}`)
    await page.keyboard.press('Escape')
    await expect(people(page).filter({ hasText: 'Change names' })).toBeFocused()

    // Nor the card of the camera clocks, which hides what sticks out of it.
    const card = page.locator('.tb-pick__panel').filter({ hasText: 'Camera clocks' })
    const cut = () => card.evaluate((c) => {
      const { left, right } = c.getBoundingClientRect(), side = Math.min(right, document.documentElement.clientWidth)
      return [...(right > document.documentElement.clientWidth ? ['the card'] : []), ...Array.from(c.querySelectorAll('label, input, button, .tb-pick__wrong')).filter((e) => { const r = e.getBoundingClientRect(); return r.right > side || r.left < left }).map((e) => e.getAttribute('aria-label') ?? e.textContent)]
    })
    expect(await cut()).toEqual([])
    await card.getByRole('button', { name: `Wrong date? Pixel 7 (${long})` }).click()
    await expect(card.getByLabel(/When was it taken\?/)).toBeFocused()
    expect(await cut()).toEqual([])
    await fits()
    await shot(page, `long-clock-${width}`)
    await ctx.close()
  })
}

test('a quick double click copies, and a camera whose year was wrong is put right by one of its photos', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    const write = FileSystemWritableFileStream.prototype.write
    FileSystemWritableFileStream.prototype.write = async function (...a) { if ((window as { slow?: boolean }).slow) await new Promise((r) => setTimeout(r, 200)); return write.apply(this, a) }
  })
  await start(page, { 'Goa 2024': await own(), phone: { 'a.jpg': await photo(20, '2021:11:04 10:00:00', 'Pixel 9'), 'b.jpg': await photo(80, '2021:11:05 11:00:00', 'Pixel 9'), 'c.jpg': await photo(140), 'd.jpg': await photo(200) } })
  await open(page)
  await page.evaluate(() => { (window as { slow?: boolean }).slow = true })
  await ask(page, 'Ravi')
  await expect(dialog(page)).toContainText("If Ravi's camera had the wrong date, copy all and correct it under Camera clocks.")
  await expect(dialog(page).getByRole('checkbox')).toHaveCount(0)
  await shot(page, 'wrong-date')
  const all = (await dialog(page).getByRole('button', { name: /^Copy all 4/ }).boundingBox())!, [x, y] = [all.x + all.width / 2, all.y + all.height / 2]
  await page.mouse.click(x, y)
  await page.waitForTimeout(150)
  await page.mouse.click(x, y, { clickCount: 2 })
  await expect(notice(page)).toContainText('4 photos from Ravi. None are picked yet.')
  await done(page)
  await clocks(page)
  await page.getByRole('button', { name: 'Wrong date? Pixel 9 (Ravi)' }).click()
  await page.getByLabel('Its photo "a.jpg" says 4 Nov 2021. When was it taken?').fill('2024-11-04')
  await shot(page, 'clock')
  await page.getByRole('button', { name: 'Use this date' }).click()
  await expect(page.getByLabel('Clock offset for Pixel 9 (Ravi)')).toHaveValue('+26304:00')
  await expect(page.locator('.tb-pick__day-title')).toHaveText(['Day 1 · 4 Nov 2024', 'Day 2 · 5 Nov 2024', 'No date'])
})

/** Of files made here, as a phone's chooser hands them over. */
const files = (all: Files) => Object.entries(all).map(([name, buffer]) => ({ name, mimeType: 'image/jpeg', buffer }))

test('a trip kept in the browser, on a phone: chosen photos and a folder, named, told apart and there again', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), page = await ctx.newPage(), errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const trip = await own(), phone = await ravis(trip)
  const fits = async () => { expect(await sticksOut(page)).toBeLessThanOrEqual(0); expect(await small(page)).toEqual([]) }
  await start(page, { phone })
  const choose = async (button: RegExp | string, all: Files) => { const c = page.waitForEvent('filechooser'); await page.getByRole('button', { name: button }).tap(); await (await c).setFiles(files(all)) }
  await choose('Choose photos', trip)
  await page.getByRole('dialog', { name: 'Name your trip' }).getByLabel('Name').fill('Goa 2024')
  await page.getByRole('button', { name: 'Make this trip' }).tap()
  await done(page)

  // Photos, of which one has a name the trip has and one is in it already.
  await page.getByRole('button', { name: "Add someone's photos" }).tap()
  await dialog(page).getByLabel('Whose photos are they?').fill('Ravi')
  await fits()
  await choose("Choose Ravi's photos", { 'IMG_1.jpg': await photo(15, at(4, 10)), 'IMG_9.jpg': await photo(75, at(5, 11)), 'sent.jpg': trip['IMG_1.jpg'] })
  await expect(notice(page)).toContainText('2 photos from Ravi. 1 was there already. None are picked yet.')
  await done(page)
  await fits()
  await expect(people(page)).toHaveText(['Everyone 8', 'Ravi 2', 'No name 6', 'Change names'])
  await expect(page.getByRole('button', { name: 'Ravi/IMG_1.jpg, from Ravi, not picked' })).toBeVisible()
  await notice(page).getByRole('button', { name: 'Pick the best again' }).tap()
  await expect(page.getByRole('button', { name: /, from Ravi, picked$/ }).first()).toBeVisible()

  // His folder: what is in it is said first, and nothing in it is changed.
  await page.getByRole('button', { name: "Add someone's photos" }).tap()
  await dialog(page).getByRole('button', { name: 'Ravi', exact: true }).tap()
  await dialog(page).getByRole('button', { name: "Choose Ravi's folder" }).tap()
  await expect(dialog(page)).toContainText("Ravi's folder has 6 photos")
  await expect(dialog(page)).toContainText('They are copied into this browser')
  await fits()
  await dialog(page).getByRole('button', { name: /^Copy the 1|^Copy the photo/ }).tap()
  await expect(notice(page)).toContainText('1 photo from Ravi. 3 were there already.')
  await done(page)
  await expect(people(page).nth(1)).toHaveText('Ravi 3')

  // His clock alone, and another name.
  await clocks(page)
  const his = page.getByLabel('Clock offset for Pixel 7 (Ravi)')
  await his.fill('+24:00'); await his.press('Enter')
  await people(page).filter({ hasText: 'Change names' }).tap()
  await dialog(page).getByRole('button', { name: 'Change the name Ravi' }).tap()
  await dialog(page).getByLabel(/^Whose photos are in/).fill('Ravi K')
  await dialog(page).getByRole('button', { name: 'Use this name' }).tap()
  await dialog(page).getByRole('button', { name: 'Close' }).tap()
  await page.waitForTimeout(1500) // until the draft is kept
  await page.reload()
  await page.getByRole('button', { name: 'Continue Goa 2024' }).tap()
  await done(page)
  await expect(people(page)).toHaveText(['Everyone 9', 'Ravi K 3', 'No name 6', 'Change names'])
  await clocks(page)
  await expect(page.getByLabel('Clock offset for Pixel 7 (Ravi K)')).toHaveValue('+24:00')
  await expect(page.getByLabel('Clock offset for Pixel 7', { exact: true })).toHaveValue('+0:00')
  expect(errors).toEqual([])
  await ctx.close()
})
