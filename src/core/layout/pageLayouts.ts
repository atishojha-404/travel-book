import type { Book, Box, Element, Page } from '../model'
import { markUsed } from '../model'
import type { MediaItem } from '../media'
import { FULL_CROP, type Op } from '../ops'
import { hash } from '../styles'
import { bleedBox, safeBox } from '../units'
import { containBox } from './hero'
import { cellsFor, polaroidFit, tapeFit, tiltFor, topCentre } from './diary'
import { pageSide } from './spreads'

type PhotoEl = Extract<Element, { type: 'photo' }>

export type LayoutId = 'full' | 'centre' | 'edge' | 'side' | 'stacked' | 'overlap' | 'big2' | 'row3' | 'grid4' | 'big3' | 'grid6' | 'scatter'
export interface Cell { box: Box; rotation?: number }

export const LAYOUT_LABEL: Record<LayoutId, string> = {
  full: 'Full page', centre: 'Framed centre', edge: 'Edge to edge', side: 'Side by side', stacked: 'Stacked', overlap: 'Overlapping',
  big2: 'One big, two small', row3: 'Three in a row', grid4: 'Grid of four', big3: 'One big, three small',
  grid6: 'Grid of six', scatter: 'Scattered',
}

/** Layouts whose polaroids are placed at rotation 0. */
export const STRAIGHT: ReadonlySet<LayoutId> = new Set<LayoutId>(['full', 'edge', 'grid4', 'grid6'])

/** The layouts on offer for n layout photos, in display order, Scattered last. */
export function layoutsFor(n: number): LayoutId[] {
  if (n < 1) return []
  const out: LayoutId[] =
    n === 1 ? ['full', 'centre', 'edge'] :
    n === 2 ? ['side', 'stacked', 'overlap'] :
    n === 3 ? ['big2', 'row3'] :
    n === 4 ? ['grid4', 'big3'] :
    n <= 6 ? ['grid6'] : []
  return [...out, 'scatter']
}

/** Stable tilt for a Scattered photo: 3..8 degrees, sign and size from the id. */
export function scatterTilt(id: string): number {
  const h = hash(id)
  return (h & 1 ? 1 : -1) * (3 + ((h >>> 1) % 5000) / 1000)
}

/** Split an area into cols x rows equal cells, row by row. */
function grid(a: Box, cols: number, rows: number): Box[] {
  const w = a.w / cols, h = a.h / rows, out: Box[] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: a.x + c * w, y: a.y + r * h, w, h })
  return out
}

/** Jitter in -1..1, stable for an id and an axis. */
const jitter = (id: string, axis: string): number => ((hash(id + axis) >>> 0) % 2001) / 1000 - 1

function scatterCells(a: Box, n: number, ids: string[]): Cell[] {
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols)
  const base = grid(a, cols, rows)
  // Cells stay inside the area (the page's safe box): a cell that overflowed it sent rotated photos past the safe line
  // and gave the print check edge and fold warnings. Photos still overlap, jitter and tilt. applyLayout shrinks each
  // photo so its rotated bounds stay inside its cell.
  const mx = 0, my = 0
  return Array.from({ length: n }, (_, i) => {
    const b = base[i], id = ids[i]
    const w = Math.min(b.w * 1.15, a.w + 2 * mx), h = Math.min(b.h * 1.15, a.h + 2 * my)
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
    const cx = clamp(b.x + b.w / 2 + jitter(id, 'x') * 0.12 * b.w, a.x - mx + w / 2, a.x + a.w + mx - w / 2)
    const cy = clamp(b.y + b.h / 2 + jitter(id, 'y') * 0.12 * b.h, a.y - my + h / 2, a.y + a.h + my - h / 2)
    return { box: { x: cx - w / 2, y: cy - h / 2, w, h }, rotation: scatterTilt(id) }
  })
}

/** The cells (mm, unrotated boxes) a layout puts n photos in. `ids` are the photo ids in assignment order. */
export function layoutCells(id: LayoutId, area: Box, n: number, ids: string[]): Cell[] {
  const plain = (boxes: Box[]): Cell[] => boxes.slice(0, n).map(box => ({ box }))
  switch (id) {
    case 'full': return plain([area])
    case 'centre': {
      const w = area.w * 0.7, h = area.h * 0.7
      return plain([{ x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h }])
    }
    case 'edge': return plain([area])
    case 'side': return plain(grid(area, 2, 1))
    case 'stacked': return plain(grid(area, 1, 2))
    case 'overlap': {
      const w = area.w * 0.6, h = area.h * 0.6
      return [
        { box: { x: area.x, y: area.y, w, h }, rotation: -4 },
        { box: { x: area.x + area.w - w, y: area.y + area.h - h, w, h }, rotation: 5 },
      ]
    }
    case 'big2': return plain(cellsFor(3, area))
    case 'row3': return plain(grid(area, 3, 1))
    case 'grid4': return plain(grid(area, 2, 2))
    case 'big3': {
      const th = area.h * 0.6
      return plain([{ ...area, h: th }, ...grid({ x: area.x, y: area.y + th, w: area.w, h: area.h - th }, 3, 1)])
    }
    case 'grid6': return plain(area.h >= area.w ? grid(area, 2, 3) : grid(area, 3, 2))
    case 'scatter':
      if (ids.length !== n) throw new Error('scatter needs one id per photo')
      return scatterCells(area, n, ids)
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Applying a layout to a page

/** Box centres this close in y (mm) count as one row in reading order. */
const ROW_MM = 10
/** Tape whose centre is this close (mm) to a photo's rotated top-centre belongs to that photo. */
const TAPE_MM = 6
/** Non-polaroid frames fill their cell inset by this much (mm) on each side. */
const INSET_MM = 2

/**
 * A non-polaroid photo in its cell: the cell inset by INSET_MM, then, when tilted, scaled about its centre so its
 * rotated bounds fit the cell (a tilted photo that fills its cell would poke out of it, past the trim on Scattered).
 */
function insetFit(c: Box, rotation: number): Box {
  const w = c.w - 2 * INSET_MM, h = c.h - 2 * INSET_MM
  const t = (Math.abs(rotation) * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t)
  const k = rotation ? Math.min(1, c.w / (w * cos + h * sin), c.h / (w * sin + h * cos)) : 1
  return { x: c.x + c.w / 2 - (w * k) / 2, y: c.y + c.h / 2 - (h * k) / 2, w: w * k, h: h * k }
}

const sameCrop = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

/** The photos a layout moves (those with no role, and not a panorama half), in reading order: rows top to bottom, then left to right. */
export function layoutPhotos(page: Page): PhotoEl[] {
  const photos = page.elements.filter((e): e is PhotoEl => e.type === 'photo' && !e.role && !e.panorama)
  const byY = photos.slice().sort((a, b) => mid(a.box).y - mid(b.box).y)
  const rows: PhotoEl[][] = []
  for (const p of byY) {
    const row = rows.at(-1)
    if (row && mid(p.box).y - mid(row[0].box).y <= ROW_MM) row.push(p)
    else rows.push([p])
  }
  return rows.flatMap(r => r.sort((a, b) => mid(a.box).x - mid(b.box).x))
}

/** The bottom (mm) of the page's heading band, if it has one: the lowest-bottomed day-heading, day-line or title text,
 * or day-map doodle, whose top lies in the top quarter of the safe box. */
export function headingBottom(page: Page, s: Box): number | undefined {
  let bottom: number | undefined
  for (const e of page.elements) {
    const band = e.type === 'text' ? e.role === 'day-heading' || e.role === 'day-line' || e.role === 'title' : e.type === 'doodle' && e.role === 'day-map'
    if (!band) continue
    if (e.box.y <= s.y + s.h / 4) bottom = Math.max(bottom ?? -Infinity, e.box.y + e.box.h)
  }
  return bottom
}

/**
 * The area a layout fills: the page's safe box, starting 2 mm below its heading band (see headingBottom: heading,
 * day line, small map or title).
 */
export function layoutArea(book: Book, page: Page, pageIndex: number): Box {
  const s = safeBox(book, pageSide(pageIndex))
  const bottom = headingBottom(page, s)
  if (bottom === undefined) return s
  const y = Math.max(s.y, bottom + 2)
  return { x: s.x, y, w: s.w, h: Math.max(1, s.y + s.h - y) }
}

/**
 * The area Edge to edge fills: the bleed box, with its top moved down to 2 mm below the page's heading (found by the
 * same rule as layoutArea) when there is one. The photo runs off the trim on the other three sides.
 */
export function edgeArea(book: Book, page: Page, pageIndex: number): Box {
  const bb = bleedBox(book)
  const bottom = headingBottom(page, safeBox(book, pageSide(pageIndex)))
  if (bottom === undefined) return bb
  const top = bottom + 2 // no floor: a heading in the margin still pushes the photo's top to its bottom + 2
  return { ...bb, y: top, h: Math.max(1, bb.y + bb.h - top) }
}

/** The area a layout fills: edgeArea for Edge to edge, layoutArea for the rest. */
export function layoutAreaFor(id: LayoutId, book: Book, page: Page, pageIndex: number): Box {
  return id === 'edge' ? edgeArea(book, page, pageIndex) : layoutArea(book, page, pageIndex)
}

/** The photo whose rotated top-centre is nearest a tape's centre, if within TAPE_MM. */
export function tapeOwner(tape: Box, photos: PhotoEl[]): PhotoEl | undefined {
  const c = mid(tape)
  let best: PhotoEl | undefined, bestD = TAPE_MM
  for (const p of photos) {
    const m = mid(p.box)
    const t = topCentre(m.x, m.y, p.box.h, p.rotation)
    const d = Math.hypot(t.x - c.x, t.y - c.y)
    if (d <= bestD) { best = p; bestD = d }
  }
  return best
}

/**
 * Rearrange a content page's layout photos into a layout. Only the photos' boxes and rotations change, and their
 * own tape moves with them (or goes, for a frame other than polaroid). Everything else on the page, and every photo's
 * crop, filter and caption, are kept, as is the element order and each photo's frame. Edge to edge is the exception:
 * it sets the frame to none and moves the photo to the start of the list, so everything else is drawn over it.
 * Full page and Framed centre fit a frameless photo whose crop is the whole photo at its own shape (centred, never
 * cropped), when `items` has its size; Edge to edge fills and crops.
 */
export const applyLayout = (pageId: string, id: LayoutId, items: readonly MediaItem[] = []): Op => b => {
  const pi = b.pages.findIndex(p => p.id === pageId)
  const page = b.pages[pi]
  if (!page || page.kind !== 'content') return b
  const photos = layoutPhotos(page)
  if (!layoutsFor(photos.length).includes(id)) return b

  // Overlap assigns by array order (later is drawn on top, so it gets the lower-right cell); the rest by reading order.
  const order = id === 'overlap' ? page.elements.filter((e): e is PhotoEl => photos.includes(e as PhotoEl)) : photos
  const cells = layoutCells(id, layoutAreaFor(id, b, page, pi), order.length, order.map(p => p.id))
  const fit = id === 'full' || id === 'centre' ? Infinity : 90

  const placed = new Map<string, { box: Box; rotation: number; tape?: { box: Box; rotation: number } }>()
  order.forEach((p, i) => {
    const cell = cells[i]
    if (id === 'edge') placed.set(p.id, { box: cell.box, rotation: 0 })
    else if (p.frame === 'polaroid') {
      const rot = cell.rotation ?? (STRAIGHT.has(id) ? 0 : tiltFor(p.id))
      const { box, cx, cy } = polaroidFit(cell.box, rot, fit)
      placed.set(p.id, { box, rotation: rot, tape: tapeFit(cx, cy, box.w, box.h, rot) })
    } else {
      const item = (id === 'full' || id === 'centre') && p.frame === 'none' && sameCrop(p.crop, FULL_CROP) ? items.find(i => i.id === p.photoId) : undefined
      placed.set(p.id, { box: item ? containBox(item, insetFit(cell.box, 0)) : insetFit(cell.box, cell.rotation ?? 0), rotation: cell.rotation ?? 0 })
    }
  })

  // Tape ownership is decided where the photos are now, before the move; role photos can own tape too (it stays).
  const allPhotos = page.elements.filter((e): e is PhotoEl => e.type === 'photo')
  const elements: Element[] = []
  for (const e of page.elements) {
    if (e.type === 'photo') {
      const at = placed.get(e.id)
      if (!at) elements.push(e)
      else {
        const moved = { ...e, box: at.box, rotation: at.rotation }
        elements.push(id === 'edge' ? { ...moved, frame: 'none' } : moved)
      }
    } else if (e.type === 'tape') {
      const owner = tapeOwner(e.box, allPhotos)
      const at = owner && placed.get(owner.id)
      if (!at) elements.push(e)
      else if (at.tape) elements.push({ ...e, ...at.tape })
      // else: the photo is not a polaroid, so its tape goes
    } else elements.push(e)
  }

  if (id === 'edge') {
    const i = elements.findIndex(e => e.id === order[0].id)
    // after any leading panorama half (halves stay first, or the photo would hide under one)
    let at = 0
    while (at < elements.length && (elements[at].type === 'photo' && (elements[at] as PhotoEl).panorama !== undefined)) at++
    elements.splice(at, 0, ...elements.splice(i, 1))
  }

  const same = elements.length === page.elements.length && elements.every((e, i) => {
    const o = page.elements[i]
    return e === o || (e.id === o.id && (e.type !== 'photo' || e.frame === (o as PhotoEl).frame) && e.box.x === o.box.x && e.box.y === o.box.y && e.box.w === o.box.w && e.box.h === o.box.h && e.rotation === o.rotation)
  })
  if (same) return b
  const pages = b.pages.slice()
  pages[pi] = markUsed({ ...page, elements })
  return { ...b, pages }
}
