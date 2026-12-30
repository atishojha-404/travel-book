// The page numbers: what stands in a page's bottom outside corner, worked out when it is drawn, the same for the screen and
// the PDF. They are no elements: nothing of them is saved but that the book has them.
import { meets } from '../arrange'
import { inkOn, inkOnCloth } from '../coverColour'
import type { Book, Box, FontId, Page } from '../model'
import { paperBase } from '../paper'
import { LINE_HEIGHT, PT_TO_MM } from '../style'
import { STYLES, sizeFactor } from '../styles'
import { safeBox } from '../units'
import { pageSide } from './spreads'

/** A page's number as it is drawn: one line in `box` (trim mm), at the side of it that is outside. */
export interface PageMark { text: string; box: Box; align: 'left' | 'right'; font: FontId; sizePt: number; color: string }

const SIZE_PT = 9

/** How wide each font draws the figures 0 to 9, in thousandths of the letter size, rounded up (a test holds the body fonts' to the files). */
const FIGURES: Record<FontId, readonly number[]> = {
  caveat: [450, 450, 450, 450, 450, 450, 450, 450, 450, 450],
  kalam: [500, 314, 581, 571, 551, 537, 556, 461, 602, 488],
  'special-elite': [611, 570, 574, 558, 613, 538, 589, 556, 599, 585],
  'patrick-hand': [448, 363, 468, 448, 375, 423, 399, 495, 433, 367],
  shadows: [309, 113, 513, 462, 504, 479, 375, 458, 333, 476],
  amatic: [321, 269, 343, 334, 303, 330, 283, 300, 314, 281],
  playfair: [600, 370, 479, 451, 494, 415, 517, 406, 520, 509],
  nunito: [600, 600, 600, 600, 600, 600, 600, 600, 600, 600],
}

/**
 * The number of the page at `index` of its copy or volume, the front cover being 0; null where it has none: in a book
 * without them, on the covers, on a photo, and where something on the page lies in its place.
 */
export function pageMark(book: Book, page: Page, index: number): PageMark | null {
  if (!book.pageNumbers || page.kind === 'cover' || page.kind === 'back' || (page.background === 'photo' && page.bgPhotoId)) return null
  const { bodyFont: font, ink } = STYLES[book.theme]
  // The style's ink where it reads; on a dark paper, such as kraft or cloth, the light or dark one a cover's words would take.
  const color = (page.background === 'cloth' ? inkOnCloth : inkOn)(paperBase(page.background, page.paperColor), ink)
  const text = String(index + 1), sizePt = SIZE_PT * sizeFactor('body', font), side = pageSide(index), s = safeBox(book, side)
  const w = ([...text].reduce((n, d) => n + FIGURES[font][+d], 0) / 1000) * sizePt * PT_TO_MM, h = sizePt * PT_TO_MM * LINE_HEIGHT
  const box = { x: side === 'left' ? s.x : s.x + s.w - w, y: s.y + s.h - h, w, h }
  if (page.elements.some((e) => meets(e, { box, rotation: 0 }))) return null
  return { text, box, align: side, font, sizePt, color }
}

const NONE: ReadonlyMap<string, PageMark> = new Map()

/**
 * The numbers of a copy's or volume's pages, by page id. Taken from these before a file is put together, and going with the
 * pages into it: a page's place in a file is not its number where a printer wants blanks before it.
 */
export function pageMarks(book: Book, pages: Page[]): ReadonlyMap<string, PageMark> {
  if (!book.pageNumbers) return NONE
  return new Map(pages.flatMap((p, i) => { const m = pageMark(book, p, i); return m ? [[p.id, m] as const] : [] }))
}
