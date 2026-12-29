// Moving, removing, ordering, lining up and spacing several things of a page at once: each is one op, so one undo step.
// A half of a photo across both pages has its place and its order from its pair, and is left out of all but removing.
import { withTapeNoted } from './coverTape'
import { rotatedBounds } from './layout/diary'
import { isPanoramaHalf, repairPanoramas } from './layout/panorama'
import { tapeOwner } from './layout/pageLayouts'
import { markUsed, type Book, type Box, type Element, type Mm, type Page } from './model'
import { removeElement, type Op } from './ops'

type PhotoEl = Extract<Element, { type: 'photo' }>
/** A thing as it is seen: its box, turned about its middle. */
export type Placed = Pick<Element, 'box' | 'rotation'>

/** The bounds of a thing as it is turned. */
export const seenBox = (e: Placed): Box => (e.rotation ? rotatedBounds(e.box, e.rotation) : e.box)

/** The bounds of several boxes together. */
export function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}

function corners({ box: b, rotation }: Placed): [number, number][] {
  const r = (rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), cx = b.x + b.w / 2, cy = b.y + b.h / 2
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => { const x = (sx * b.w) / 2, y = (sy * b.h) / 2; return [cx + x * c - y * s, cy + x * s + y * c] })
}

/** Whether two things meet as they are turned. Touching sides don't. */
export function meets(a: Placed, z: Placed): boolean {
  const p = corners(a), q = corners(z)
  // They are apart when they are along a side of one of them.
  return [[p, 0], [p, 1], [q, 0], [q, 1]].every(([of, i]) => {
    const [from, to] = [(of as typeof p)[i as number], (of as typeof p)[(i as number) + 1]], x = to[0] - from[0], y = to[1] - from[1], len = Math.hypot(x, y) || 1
    const along = (c: [number, number][]) => c.map(([cx, cy]) => (cx * x + cy * y) / len)
    const u = along(p), v = along(q)
    return Math.min(...u) < Math.max(...v) - 1e-6 && Math.min(...v) < Math.max(...u) - 1e-6
  })
}

/** `fn` on the elements of one page; the same book when it gives back the same list. */
function onPage(b: Book, pageId: string, fn: (els: Element[], page: Page) => Element[]): Book {
  const i = b.pages.findIndex((p) => p.id === pageId)
  if (i < 0) return b
  const p = b.pages[i], elements = fn(p.elements, p)
  if (elements === p.elements) return b
  const pages = b.pages.slice()
  pages[i] = markUsed(withTapeNoted(b, p, { ...p, elements }))
  return { ...b, pages }
}

/** Each of the things moved by what `by` says; those it says nothing of stay. */
function shift(els: Element[], by: ReadonlyMap<string, { dx: Mm; dy: Mm }>): Element[] {
  let any = false
  const out = els.map((e) => {
    const d = by.get(e.id)
    if (!d || isPanoramaHalf(e) || (!d.dx && !d.dy)) return e
    any = true
    return { ...e, box: { ...e.box, x: e.box.x + d.dx, y: e.box.y + d.dy } }
  })
  return any ? out : els
}

export const moveElements = (pageId: string, ids: readonly string[], dx: Mm, dy: Mm): Op => (b) =>
  onPage(b, pageId, (els) => shift(els, new Map(ids.map((id) => [id, { dx, dy }]))))

/** Removes them; half of a photo across both pages takes the other with it. */
export const removeElements = (pageId: string, ids: readonly string[]): Op => (b) => {
  const page = b.pages.find((p) => p.id === pageId), gone = new Set(ids)
  const halves = page?.elements.filter((e) => gone.has(e.id) && isPanoramaHalf(e)) ?? []
  const rest = onPage(b, pageId, (els) => (els.some((e) => gone.has(e.id) && !isPanoramaHalf(e)) ? els.filter((e) => !gone.has(e.id) || isPanoramaHalf(e)) : els))
  return halves.length ? repairPanoramas(halves.reduce((book, e) => removeElement(pageId, e.id)(book), rest)) : rest
}

export type Order = 'front' | 'back' | 'forward' | 'backward'

/** The things together with the tape on the photos among them. */
function withTape(els: Element[], ids: ReadonlySet<string>): Set<string> {
  const photos = els.filter((e): e is PhotoEl => e.type === 'photo')
  const out = new Set(ids)
  for (const e of els) {
    if (e.type !== 'tape' || out.has(e.id)) continue
    const owner = tapeOwner(e.box, photos)
    if (owner && ids.has(owner.id)) out.add(e.id)
  }
  return out
}

/** Moves the marked ones one step up a list: past the first of the others that lies over one of them, or else past the next. */
function up(els: Element[], ids: ReadonlySet<string>): Element[] {
  const under: Element[] = []
  let next = -1, over = -1
  for (let i = 0; i < els.length && over < 0; i++) {
    if (ids.has(els[i].id)) { under.push(els[i]); continue }
    if (!under.length) continue
    if (next < 0) next = i
    if (under.some((e) => meets(e, els[i]))) over = i
  }
  const at = over < 0 ? next : over
  if (at < 0) return els
  const head = els.slice(0, at + 1)
  return [...head.filter((e) => !ids.has(e.id)), ...head.filter((e) => ids.has(e.id)), ...els.slice(at + 1)]
}

/** In front or behind, in the order they have among themselves. */
export const orderElements = (pageId: string, ids: readonly string[], to: Order): Op => (b) => onPage(b, pageId, (all) => {
  // Photos across both pages are behind everything, on both pages.
  const halves = all.filter(isPanoramaHalf), els = all.filter((e) => !isPanoramaHalf(e))
  const asked = new Set(ids.filter((id) => els.some((e) => e.id === id)))
  if (!asked.size) return all
  const set = withTape(els, asked)
  const mine = els.filter((e) => set.has(e.id)), rest = els.filter((e) => !set.has(e.id))
  const next = to === 'front' ? [...rest, ...mine] : to === 'back' ? [...mine, ...rest] : to === 'forward' ? up(els, set) : up(els.slice().reverse(), set).slice().reverse()
  return next.every((e, i) => e === els[i]) ? all : [...halves, ...next]
})

export type Align = 'left' | 'middle' | 'right' | 'top' | 'centre' | 'bottom'

/** The movable ones of the page's things, in the order of the page. */
const movable = (els: Element[], ids: readonly string[]): Element[] => els.filter((e) => ids.includes(e.id) && !isPanoramaHalf(e))

/** Lines them up with each other: on the outermost side, or on the middle of them all. */
export const alignElements = (pageId: string, ids: readonly string[], to: Align): Op => (b) => onPage(b, pageId, (els) => {
  const mine = movable(els, ids)
  if (mine.length < 2) return els
  const all = around(mine.map(seenBox))
  const by = (s: Box): { dx: Mm; dy: Mm } => {
    switch (to) {
      case 'left': return { dx: all.x - s.x, dy: 0 }
      case 'middle': return { dx: all.x + all.w / 2 - s.x - s.w / 2, dy: 0 }
      case 'right': return { dx: all.x + all.w - s.x - s.w, dy: 0 }
      case 'top': return { dx: 0, dy: all.y - s.y }
      case 'centre': return { dx: 0, dy: all.y + all.h / 2 - s.y - s.h / 2 }
      case 'bottom': return { dx: 0, dy: all.y + all.h - s.y - s.h }
    }
  }
  return shift(els, whole(mine.map((e) => [e.id, by(seenBox(e))])))
})

/** Without the shifts that are only a rounding: a second press then changes nothing. */
const whole = (all: [string, { dx: Mm; dy: Mm }][]) => new Map(all.filter(([, d]) => Math.abs(d.dx) > 1e-9 || Math.abs(d.dy) > 1e-9))

/** The same distance between each and the next; the outer two stay where they are. */
export const spaceElements = (pageId: string, ids: readonly string[], way: 'across' | 'down'): Op => (b) => onPage(b, pageId, (els) => {
  const across = way === 'across'
  const row = movable(els, ids).map((e) => { const s = seenBox(e); return across ? { id: e.id, at: s.x, size: s.w } : { id: e.id, at: s.y, size: s.h } })
    .sort((a, z) => a.at + a.size / 2 - z.at - z.size / 2)
  if (row.length < 3) return els
  const last = row[row.length - 1], gap = (last.at + last.size - row[0].at - row.reduce((sum, r) => sum + r.size, 0)) / (row.length - 1)
  let at = row[0].at
  return shift(els, whole(row.map((r, i) => {
    const d = i === row.length - 1 ? 0 : at - r.at
    at += r.size + gap
    return [r.id, across ? { dx: d, dy: 0 } : { dx: 0, dy: d }]
  })))
})
