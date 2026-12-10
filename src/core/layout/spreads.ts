import { uid, type Page } from '../model'

/** Page 1 (index 0) is a right-hand page; sides alternate from there. */
export const pageSide = (index: number): 'left' | 'right' => (index % 2 === 0 ? 'right' : 'left')

/** Pad to a multiple of 4 by inserting blank `notes` pages before the final (back) page. */
export function padToMultipleOf4(pages: Page[]): Page[] {
  const missing = (4 - (pages.length % 4)) % 4
  if (missing === 0 || pages.length === 0) return pages
  const notes: Page[] = Array.from({ length: missing }, () => ({ id: uid(), kind: 'notes', background: 'lined', elements: [] }))
  return [...pages.slice(0, -1), ...notes, pages[pages.length - 1]]
}
