import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { notesFileHtml, readNotesFile, type NotesFile } from '../../src/core/friendNotes'

const FILE: NotesFile = {
  memberId: 'm1', memberName: 'Priya', title: 'Nepal',
  days: [{ date: '2024-11-03', label: 'Day 1 · 3 Nov · Kathmandu' }, { date: '2024-11-04', label: 'Day 2 · 4 Nov' }],
  notes: {}, other: '',
}

test('a friend fills in the notes file, saves it, and the saved file reads back and reopens filled', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tb-notes-'))
  const path = join(dir, 'notes-for-Priya.html')
  writeFileSync(path, notesFileHtml(FILE))
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('file://' + path)
  await expect(page.getByText('Day 1 · 3 Nov · Kathmandu')).toBeVisible()
  const tricky = 'Loved the temple </script><img src=x onerror="document.title=\'pwned\'"> & "tea" 🎉\nsecond line'
  await page.getByLabel('Day 1 · 3 Nov · Kathmandu').fill(tricky)
  await page.getByLabel('Anything else').fill('Thanks for everything')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save my notes' }).click()
  const d = await download
  expect(d.suggestedFilename()).toBe('notes-from-Priya.html')
  const saved = join(dir, d.suggestedFilename())
  await d.saveAs(saved)
  const read = readNotesFile(readFileSync(saved, 'utf8'))
  expect(read).toEqual({ ...FILE, notes: { '2024-11-03': tricky }, other: 'Thanks for everything' })

  await page.goto('file://' + saved)
  await expect(page.getByLabel('Day 1 · 3 Nov · Kathmandu')).toHaveValue(tricky)
  await expect(page.getByLabel('Day 2 · 4 Nov')).toHaveValue('')
  await expect(page.getByLabel('Anything else')).toHaveValue('Thanks for everything')
  expect(await page.title()).not.toBe('pwned')
  expect(await page.locator('img').count()).toBe(0)
  await expect(page.getByText(/^Saved\./)).toBeHidden()

  // Save a second time from the reopened copy: the re-saved copy opens without the "Saved" message too.
  const again = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save my notes' }).click()
  const saved2 = join(dir, 'second-' + (await again).suggestedFilename())
  await (await again).saveAs(saved2)
  await page.goto('file://' + saved2)
  await expect(page.getByLabel('Anything else')).toHaveValue('Thanks for everything')
  await expect(page.getByText(/^Saved\./)).toBeHidden()
  expect(errors).toEqual([])
})

const TRIP = fileURLToPath(new URL('../fixtures/trip', import.meta.url))

test('save the notes file from the crew screen, fill it in, bring it back, and see the friends\' notes page', async ({ page, context }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open trip folder' }).click()
  await (await chooser).setFiles(TRIP)
  await expect(page.getByRole('button', { name: 'Build book' })).toBeEnabled({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Crew', exact: true }).click()
  await page.getByRole('textbox', { name: 'New person name' }).fill('Priya')
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.getByRole('button', { name: 'Build book' }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  await page.getByRole('button', { name: 'Crew', exact: true }).click()

  const dir = mkdtempSync(join(tmpdir(), 'tb-notes-'))
  const sent = page.waitForEvent('download')
  await page.getByTestId('crew-member').first().getByRole('button', { name: 'Notes file' }).click()
  const d1 = await sent
  expect(d1.suggestedFilename()).toBe('notes-for-Priya.html')
  const forPath = join(dir, d1.suggestedFilename())
  await d1.saveAs(forPath)

  const friend = await context.newPage()
  await friend.goto('file://' + forPath)
  await friend.getByLabel(/^Day 1 · /).fill('We ate momos by the lake')
  await friend.getByLabel('Anything else').fill('Best trip ever')
  const back = friend.waitForEvent('download')
  await friend.getByRole('button', { name: 'Save my notes' }).click()
  const d2 = await back
  const fromPath = join(dir, d2.suggestedFilename())
  await d2.saveAs(fromPath)
  await friend.close()

  await page.getByLabel('Add notes from a friend').setInputFiles(fromPath)
  await expect(page.getByRole('status').filter({ hasText: "Added Priya's notes: 1 day and a closing note." })).toBeVisible()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByTestId('editor')).toBeVisible()
  const spread = page.getByTestId('spread')
  for (let i = 0; i < 40 && !(await spread.getByText('Notes from friends · Day 1').count()); i++) await page.getByRole('button', { name: 'Next spread' }).click()
  await expect(spread.getByText('Notes from friends · Day 1')).toBeVisible()
  await expect(spread.getByText('We ate momos by the lake')).toBeVisible()
  expect(errors).toEqual([])
})
