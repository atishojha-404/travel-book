// What every screen on a phone is held to, shared by the specs.
import type { Page } from '@playwright/test'

/** Every control seen now that is too small for a finger: under 44 px high, or under 44 wide with only an icon. */
export const small = (page: Page) => page.evaluate(() => {
  const out: string[] = []
  const all = document.querySelectorAll<HTMLElement>('button, a[href], select, summary, textarea, input:not([type=hidden]), [role=menuitem], [role=radio]')
  const top = [...Array.from(document.querySelectorAll<HTMLElement>('[role=dialog], [role=alertdialog]'))].at(-1)
  for (const e of Array.from(all)) {
    if (top && !top.contains(e)) continue
    if (e.closest('[data-testid=page]') || (e.matches('a') && e.closest('p'))) continue
    // A box to tick, a slider or a hidden file field is pressed by its label.
    const label = e.matches('input[type=checkbox], input[type=radio], input[type=file], input[type=range]') ? e.closest('label') ?? (e.id ? document.querySelector<HTMLElement>(`label[for="${e.id}"]`) : null) : null
    const r = (label ?? e).getBoundingClientRect()
    if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden') continue
    const name = (e.getAttribute('aria-label') ?? (label ?? e).textContent ?? '').trim().slice(0, 40)
    const icon = e.matches('button') && !e.textContent!.trim()
    if (r.height < 43.5 || (icon && r.width < 43.5)) out.push(`${e.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`)
  }
  return Array.from(new Set(out))
})

/** How far the page reaches past the window's side. */
export const sticksOut = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
