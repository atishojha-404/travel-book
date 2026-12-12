import type { Box } from '../model'
import { hash } from '../styles'
import { cellsFor } from './diary'

export type LayoutId = 'full' | 'centre' | 'side' | 'stacked' | 'overlap' | 'big2' | 'row3' | 'grid4' | 'big3' | 'grid6' | 'scatter'
export interface Cell { box: Box; rotation?: number }

export const LAYOUT_LABEL: Record<LayoutId, string> = {
  full: 'Full page', centre: 'Framed centre', side: 'Side by side', stacked: 'Stacked', overlap: 'Overlapping',
  big2: 'One big, two small', row3: 'Three in a row', grid4: 'Grid of four', big3: 'One big, three small',
  grid6: 'Grid of six', scatter: 'Scattered',
}

/** Layouts whose polaroids are placed at rotation 0. */
export const STRAIGHT: ReadonlySet<LayoutId> = new Set<LayoutId>(['full', 'grid4', 'grid6'])

/** The layouts on offer for n layout photos, in display order, Scattered last. */
export function layoutsFor(n: number): LayoutId[] {
  if (n < 1) return []
  const out: LayoutId[] =
    n === 1 ? ['full', 'centre'] :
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
  // a box may overflow the area by at most 15% of the area on each side
  const mx = a.w * 0.15, my = a.h * 0.15
  return Array.from({ length: n }, (_, i) => {
    const b = base[i], id = ids[i]
    const w = b.w * 1.15, h = b.h * 1.15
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
    case 'side': return plain(grid(area, 2, 1))
    case 'stacked': return plain(grid(area, 1, 2))
    case 'overlap': {
      const w = area.w * 0.6
      const h = Math.min(area.h * 0.6, w * area.h / area.w)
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
