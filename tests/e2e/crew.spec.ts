import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))
const PICK_SHOT = fileURLToPath(new URL('../../.local/task-8-pick.png', import.meta.url))
const CREW_SHOT = fileURLToPath(new URL('../../.local/task-8-crew.png', import.meta.url))

async function openTrip(page: Page) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
}

test('pick, add two crew members with a note, and see them on the crew page and the dedication placeholder', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  await openTrip(page)

  // Pick: days with auto-picked photos; undated photos and the video are dimmed, not pickable.
  await expect(page.getByTestId('status')).toHaveAttribute('data-phase', 'done', { timeout: 20_000 })
  await expect(page.getByTestId('pick-screen')).toBeVisible()
  await expect(page.getByRole('heading', { level: 3 }).first()).toContainText('Day 1 ·')
  await expect(page.getByTestId('pick-count')).toHaveText(/^[1-9]\d* of \d+ photos picked$/)
  await expect(page.getByRole('button', { name: /IMG_0008\.MOV/ })).toBeDisabled()
  await page.screenshot({ path: PICK_SHOT })

  // Crew: two people (one Nepali), a dedication note for the second.
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  const add = async (name: string) => {
    await page.getByRole('textbox', { name: 'New person name' }).fill(name)
    await page.getByRole('button', { name: 'Add person' }).click()
  }
  await add('Asha')
  await add('सुमन')
  // A face for Asha: choose a trip photo, accept the default square.
  const first = page.getByTestId('crew-member').first()
  await first.getByRole('button', { name: 'Choose face' }).click()
  await first.getByRole('button', { name: /IMG_0001\.JPG/ }).click()
  await expect(page.getByTestId('face-crop-image')).toBeVisible()
  await first.getByRole('button', { name: 'Use this face' }).click()
  await expect(page.getByTestId('crew-preview').getByTestId('photo-img')).toHaveCount(1)
  const second = page.getByTestId('crew-member').nth(1)
  await second.getByRole('textbox', { name: 'Dedication note' }).fill('धन्यवाद for the long walks')
  await expect(second.getByTestId('note-counter')).toHaveText('26 / 400')
  await expect(page.getByTestId('dedication-preview')).toContainText('This copy belongs to')
  await expect(page.getByTestId('dedication-preview')).toContainText('सुमन')
  await expect(page.getByTestId('crew-preview')).toContainText('Asha')
  await page.screenshot({ path: CREW_SHOT })

  // Build the book: the crew page (page 2) and the dedication placeholder (page 3) are on spread 2.
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Next spread' }).click()
  const pages = page.getByTestId('spread').getByTestId('page')
  await expect(pages).toHaveCount(2)
  const crewPage = page.locator('[data-testid="page"][data-kind="crew"]')
  await expect(crewPage).toContainText('Asha')
  await expect(crewPage).toContainText('सुमन')
  await expect(page.locator('[data-testid="page"][data-kind="dedication"]')).toContainText('This book belongs to the crew')

  // Crew edits after the build reach the existing crew page without a rebuild.
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  await page.getByRole('textbox', { name: 'New person name' }).fill('Ben')
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('[data-testid="page"][data-kind="crew"]')).toContainText('Ben') // same spread kept
  expect(errors).toEqual([])
})

test('Start fresh discards the saved book for the trip', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  await page.goto('/')
  await openTrip(page)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved', { timeout: 5_000 })

  // Pages in every autosaved book (the idb-keyval store the app writes to).
  const savedPages = () => page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('travel-book-autosave')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const get = open.result.transaction('books').objectStore('books').getAll()
      get.onsuccess = () => resolve((get.result as { book: { pages: unknown[] } }[]).reduce((n, r) => n + r.book.pages.length, 0))
    }
  }))
  expect(await savedPages()).toBeGreaterThan(0)

  await page.reload()
  await openTrip(page)
  await page.getByRole('button', { name: 'Start fresh' }).click()
  await page.getByRole('button', { name: 'Discard and start fresh' }).click()
  await expect(page.getByTestId('pick-screen')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled() // no pages: the old book is gone
  await expect.poll(savedPages).toBe(0) // cleared (a later autosave holds only the fresh, page-less draft)
  await page.reload()
  await openTrip(page)
  const prompt = page.getByRole('button', { name: 'Continue where you left off' })
  if (await prompt.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await prompt.click()
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled() // only the fresh draft was saved
  } else await expect(page.getByTestId('pick-screen')).toBeVisible()
})
