import { uid, type Page } from '../model'
import type { PaperPatch } from '../ops'

const LINED: PaperPatch = { background: 'lined' }

/** Page 1 (index 0) is a right-hand page; sides alternate from there. */
export const pageSide = (index: number): 'left' | 'right' => (index % 2 === 0 ? 'right' : 'left')

/** Spread that shows page `i` (page 1 alone on spread 0, then pairs). */
export const spreadOf = (i: number): number => (i <= 0 ? 0 : Math.floor((i + 1) / 2))

/** Pad to a multiple of 4 by inserting blank `notes` pages, with the given paper, before the final (back) page. */
export function padToMultipleOf4(pages: Page[], notesPaper: PaperPatch = LINED): Page[] {
  const missing = (4 - (pages.length % 4)) % 4
  if (missing === 0 || pages.length === 0) return pages
  const notes: Page[] = Array.from({ length: missing }, () => ({ id: uid(), kind: 'notes', ...notesPaper, elements: [] }))
  return [...pages.slice(0, -1), ...notes, pages[pages.length - 1]]
}

const isEmptyNotes = (p: Page) => p.kind === 'notes' && p.elements.length === 0

/**
 * After pages were added or deleted: back to a multiple of 4 using blank notes pages. Empty notes pages at the
 * end (before the back page) are dropped first; only as many new ones as needed are added. Unchanged when the
 * count is already right.
 */
export function repad(pages: Page[], notesPaper: PaperPatch = LINED): Page[] {
  const back = pages.length && pages[pages.length - 1].kind === 'back' ? 1 : 0
  const end = pages.length - back
  let cut = end
  while (cut > 0 && isEmptyNotes(pages[cut - 1])) cut--
  const avail = end - cut
  const keep = Math.min(avail, (4 - ((cut + back) % 4)) % 4)
  if (keep === avail && pages.length % 4 === 0) return pages
  return padToMultipleOf4([...pages.slice(0, cut + keep), ...pages.slice(end)], notesPaper)
}
