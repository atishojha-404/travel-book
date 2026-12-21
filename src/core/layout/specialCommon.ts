// Geometry shared by the special pages (specialPages.ts) and the route map (routeMap.ts), kept apart so neither
// imports the other's module for it.
import type { Said } from '../lang'
import { uid, type Book, type Box, type Element, type Page } from '../model'
import { PT_TO_MM } from '../style'
import { stylePaper } from '../styles'
import { saidText } from './diary'

/** Height (mm) of the title row; the crew page's heading uses the same. */
export const HEAD_H = 12
/** Gap (mm) between the title and what is below it: the gap layoutArea leaves under a heading. */
export const HEAD_GAP = 2

/** A page title in the book's language, top-left of the safe box, `w` wide (all of it by default), recording what it said. */
export const title = (book: Book, s: Box, said: Said, w = s.w): Element =>
  saidText(book, { x: s.x, y: s.y, w, h: HEAD_H }, said, 'title', 26, { align: 'left' })

/** The safe box below the title row. */
export const belowTitle = (s: Box): Box => ({ x: s.x, y: s.y + HEAD_H + HEAD_GAP, w: s.w, h: s.h - HEAD_H - HEAD_GAP })

/**
 * A special page: a content page with the style's content paper. When it is inserted, insertPagesAfter replaces
 * that paper with the paper Add page would give, so the builder's paper only matters for a page used on its own.
 */
export const specialPage = (book: Book, elements: Element[]): Page =>
  ({ id: uid(), kind: 'content', ...stylePaper(book.theme, 'content'), elements })

/**
 * The largest diary pt at which `t` fits on one line `w` mm wide, taking an average glyph as `em` of the font size
 * (generous for the hand fonts, so a restyled font that runs wider still fits).
 */
export const fitWidth = (t: string, w: number, em: number): number => (w * 0.92) / (Math.max(1, t.length) * em * PT_TO_MM)
