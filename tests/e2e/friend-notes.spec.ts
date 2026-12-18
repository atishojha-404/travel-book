import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  expect(errors).toEqual([])
})
