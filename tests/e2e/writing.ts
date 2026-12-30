// Getting to a page that can be written on, shared by the specs.
import type { Page } from '@playwright/test'

/** Turns the pages of the laptop's editor until the Write menu has prompts, and leaves the menu open. */
export async function openPrompts(page: Page) {
  const write = page.getByRole('button', { name: 'Write', exact: true })
  for (let i = 0; i < 40; i++) {
    await write.click()
    if (await page.getByRole('menuitem', { name: 'More prompts…' }).count()) return
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Next spread' }).click()
  }
}
