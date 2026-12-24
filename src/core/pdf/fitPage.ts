// A page made ready for a sheet with more around it, or a slightly other size, than the book has: the cover for a printer who
// wants 10 mm of bleed, or pages for one who wants 3 mm from a book with none.
import type { Book, Element, Mm, Page } from '../model'

const REACH_MM = 0.5

export interface PageFrame { w: Mm; h: Mm; bleed: Mm }

/**
 * `page` on a page of `to`'s size and bleed. What stands on it keeps its size and its distance from the middle; a photo
 * that runs off the page (to the book's bleed) is carried on to the new edge, or a strip of paper would show there. The
 * paper itself is drawn to the edge by whoever draws the page.
 */
export function fitPage(page: Page, book: Book, to: PageFrame): Page {
  const dx = (to.w - book.trim.w) / 2, dy = (to.h - book.trim.h) / 2, more = to.bleed - book.bleed
  if (dx === 0 && dy === 0 && more === 0) return page
  const fit = (e: Element): Element => {
    const { x, y, w, h } = e.box
    const box = { x: x + dx, y: y + dy, w, h }
    if (e.type === 'photo' && e.rotation === 0) {
      // By as much as the edge moves, so the two halves of a panorama, which run on over the fold, stay one picture.
      if (x <= -book.bleed + REACH_MM) { box.x -= dx + more; box.w += dx + more }
      if (x + w >= book.trim.w + book.bleed - REACH_MM) box.w += dx + more
      if (y <= -book.bleed + REACH_MM) { box.y -= dy + more; box.h += dy + more }
      if (y + h >= book.trim.h + book.bleed - REACH_MM) box.h += dy + more
    }
    return { ...e, box } as Element
  }
  return { ...page, elements: page.elements.map(fit) }
}

/** `book` as `fitPage` needs it to be drawn. */
export const fitBook = (book: Book, to: PageFrame): Book => ({ ...book, trim: { ...book.trim, w: to.w, h: to.h }, bleed: to.bleed })
