import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { openPrompts } from './writing'

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

test('write about a day from a prompt', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()

  await openPrompts(page)
  const best = page.getByRole('menuitem', { name: 'Best thing we ate' })
  const prompt = (await best.count()) ? 'Best thing we ate' : ((await page.getByRole('menuitem').first().textContent()) ?? '')
  await page.getByRole('menuitem', { name: prompt, exact: true }).click()
  const box = page.getByPlaceholder('Start writing…')
  await expect(box).toBeFocused()
  await box.fill('Momos by the lake')
  await page.getByTestId('spread').click({ position: { x: 5, y: 5 } }) // click away
  await expect(box).toBeHidden()

  const spread = page.getByTestId('spread')
  await expect(spread.getByText(prompt, { exact: true })).toBeVisible()
  await expect(spread.getByText('Momos by the lake')).toBeVisible()
  expect(Number(await page.getByTestId('editor').getAttribute('data-pages')) % 4).toBe(0)
  expect(errors).toEqual([])
})
