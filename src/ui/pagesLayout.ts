// The arithmetic of the view of all pages: where each small page is, in rows of the spreads they are printed in, and
// between which two a drag is. Lengths are CSS px.
import { pageSide, spreadOf } from '../core/layout/spreads'

export interface PagesGrid {
  /** One small page. */
  w: number; h: number
  /** Spreads side by side, and how far apart rows begin. */
  cols: number; rowH: number
  /** Where the first column begins. */
  left: number
  rows: number; height: number
}

export const SPREAD_GAP = 16
const ROW_GAP = 14
const PAD_TOP = 10
/** A page less wide than this has no room for its tick. */
const LEAST_W = 44
/** About how wide a page is before anyone makes it larger or smaller. */
const USUAL_W = { narrow: 80, wide: 104 }

const pageWidth = (width: number, cols: number) => Math.floor((width - SPREAD_GAP * cols) / cols / 2)
/** The most spreads side by side in this width. */
export const mostCols = (width: number): number => { let n = 1; while (pageWidth(width, n + 1) >= LEAST_W) n++; return n }
/** How many to begin with: as large as lets the whole book be seen, else of about the usual size. */
export function usualCols(count: number, trim: { w: number; h: number }, room: { width: number; height: number }, under: number): number {
  const w = room.width < 600 ? USUAL_W.narrow : USUAL_W.wide, most = mostCols(room.width)
  const usual = Math.max(1, Math.min(most, Math.round(room.width / (2 * w + SPREAD_GAP))))
  for (let cols = 1; cols < usual; cols++) {
    const g = gridFor(count, trim, room, cols, under)
    if (g.w <= LARGEST_W && g.height <= room.height) return cols
  }
  return usual
}

/** The view's pages are never larger than this to begin with. */
const LARGEST_W = 220

/** One spread never outgrows the height of the room. `under`: the height of what is under each page. */
export function gridFor(count: number, trim: { w: number; h: number }, room: { width: number; height: number }, wanted: number, under: number): PagesGrid {
  const cols = Math.max(1, Math.min(mostCols(room.width), wanted))
  const most = Math.max(LEAST_W, ((room.height - under - 2 * ROW_GAP) * trim.w) / trim.h)
  const w = Math.floor(Math.min(pageWidth(room.width, cols), most)), h = Math.round((w * trim.h) / trim.w)
  const rowH = h + under + ROW_GAP, rows = Math.ceil((spreadOf(count - 1) + 1) / cols)
  return { w, h, cols, rowH, left: Math.max(0, Math.floor((room.width - cols * 2 * w - (cols - 1) * SPREAD_GAP) / 2)), rows, height: PAD_TOP + rows * rowH }
}

const colX = (g: PagesGrid, col: number) => g.left + col * (2 * g.w + SPREAD_GAP)
export const rowOf = (g: PagesGrid, index: number): number => Math.floor(spreadOf(index) / g.cols)
export const rowTop = (g: PagesGrid, row: number): number => PAD_TOP + row * g.rowH

export function placeOf(g: PagesGrid, index: number): { x: number; y: number } {
  return { x: colX(g, spreadOf(index) % g.cols) + (pageSide(index) === 'right' ? g.w : 0), y: rowTop(g, rowOf(g, index)) }
}

/** The pages of the rows from `first` to `last`, as the first index and the one after the last. */
export function pagesInRows(g: PagesGrid, first: number, last: number, count: number): [number, number] {
  const from = Math.max(0, first) * g.cols, to = (Math.min(g.rows - 1, last) + 1) * g.cols
  return [Math.max(0, 2 * from - 1), Math.min(count, 2 * to - 1)]
}

/** The line between two pages, where a drag would land. */
export interface Gap { /** The page it is before. */ index: number; x: number; y: number }

/** The gap nearest to a point of the grid. */
export function gapAt(g: PagesGrid, count: number, x: number, y: number): Gap {
  const row = Math.min(g.rows - 1, Math.max(0, Math.floor((y - PAD_TOP) / g.rowH)))
  const col = Math.min(g.cols - 1, Math.max(0, Math.floor((x - g.left + SPREAD_GAP / 2) / (2 * g.w + SPREAD_GAP))))
  const part = Math.min(2, Math.max(0, Math.round((x - colX(g, col)) / g.w)))
  const index = 2 * (row * g.cols + col) - 1 + part
  if (index < 0 || index > count) return gapBefore(g, Math.min(count, Math.max(0, index)))
  return { index, x: colX(g, col) + part * g.w + (part - 1) * (SPREAD_GAP / 2), y: rowTop(g, row) }
}

/** The gap before a page: on the fold when it is a right one. */
export function gapBefore(g: PagesGrid, index: number): Gap {
  const { x, y } = placeOf(g, index)
  return { index, x: pageSide(index) === 'right' && index > 0 ? x : x - SPREAD_GAP / 2, y }
}

/** The page that an arrow key goes to from page `at`: up and down, the one in the same place of the next row. */
export function stepIn(g: PagesGrid, at: number, key: string, count: number, rowsSeen: number): number | null {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2 * g.cols, ArrowDown: 2 * g.cols, PageUp: -2 * g.cols * rowsSeen, PageDown: 2 * g.cols * rowsSeen, Home: -count, End: count }[key]
  return by === undefined ? null : Math.min(count - 1, Math.max(0, at + by))
}
