import type { Book, CrewMember, Element, Page, PageKind } from './model'
import { uid } from './model'

/** A pure edit: returns a new Book (structurally shared), never mutates its input. */
export type Op = (b: Book) => Book

const HISTORY_LIMIT = 200
/** Applies sharing a mergeKey this close together collapse into one undo step (e.g. arrow nudges). */
export const MERGE_WINDOW_MS = 500

export interface ApplyOptions { mergeKey?: string }

/** Apply `fn` to one page; returns the same book if the page does not exist or fn returns the same page. */
function withPage(b: Book, pageId: string, fn: (p: Page) => Page): Book {
  const i = b.pages.findIndex(p => p.id === pageId)
  if (i < 0) return b
  const next = fn(b.pages[i])
  if (next === b.pages[i]) return b
  const pages = b.pages.slice()
  pages[i] = next
  return { ...b, pages }
}

export const updateElement = (pageId: string, elId: string, patch: Partial<Element>): Op => b =>
  withPage(b, pageId, p => {
    const i = p.elements.findIndex(e => e.id === elId)
    if (i < 0) return p
    const elements = p.elements.slice()
    elements[i] = { ...p.elements[i], ...patch } as Element
    return { ...p, elements }
  })

export const addElement = (pageId: string, el: Element): Op => b =>
  withPage(b, pageId, p => ({ ...p, elements: [...p.elements, el] }))

export const removeElement = (pageId: string, elId: string): Op => b =>
  withPage(b, pageId, p =>
    p.elements.some(e => e.id === elId) ? { ...p, elements: p.elements.filter(e => e.id !== elId) } : p)

export const moveElement = (pageId: string, elId: string, dx: number, dy: number): Op => b =>
  withPage(b, pageId, p => {
    const i = p.elements.findIndex(e => e.id === elId)
    if (i < 0) return p
    const el = p.elements[i]
    const elements = p.elements.slice()
    elements[i] = { ...el, box: { ...el.box, x: el.box.x + dx, y: el.box.y + dy } }
    return { ...p, elements }
  })

/** Insert an empty page after `afterIndex` (-1 = at the start). Does not re-pad; padding belongs to layout. */
export const addPage = (afterIndex: number, kind: PageKind): Op => b => {
  const page: Page = { id: uid(), kind, background: kind === 'cover' ? 'kraft' : 'lined', elements: [] }
  const at = Math.min(Math.max(afterIndex + 1, 0), b.pages.length)
  return { ...b, pages: [...b.pages.slice(0, at), page, ...b.pages.slice(at)] }
}

export const removePage = (pageId: string): Op => b =>
  b.pages.some(p => p.id === pageId) ? { ...b, pages: b.pages.filter(p => p.id !== pageId) } : b

export const setPicks = (ids: string[]): Op => b => ({ ...b, picks: ids })

export const addUserSticker = (s: { id: string; relPath: string }): Op => b =>
  b.userStickers.some(u => u.id === s.id) ? b : { ...b, userStickers: [...b.userStickers, s] }

/** Page (trim) size. Does not touch the layout; re-run autoLayout for pages already built. */
export const setTrim = (trim: Book['trim']): Op => b =>
  b.trim.w === trim.w && b.trim.h === trim.h && b.trim.preset === trim.preset ? b : { ...b, trim: { ...trim } }

export const setCrew = (crew: CrewMember[]): Op => b => ({ ...b, crew })

export class History {
  private past: Book[] = []
  private future: Book[] = []
  private cur: Book
  private last: { key: string; at: number } | null = null
  private readonly now: () => number

  constructor(b: Book, now: () => number = Date.now) { this.cur = b; this.now = now }

  get current(): Book { return this.cur }
  get canUndo(): boolean { return this.past.length > 0 }
  get canRedo(): boolean { return this.future.length > 0 }

  apply(op: Op, opts: ApplyOptions = {}): void {
    const next = op(this.cur)
    if (next === this.cur) return // no-op: nothing to undo
    const at = this.now()
    const merge = opts.mergeKey !== undefined && this.last?.key === opts.mergeKey && at - this.last.at <= MERGE_WINDOW_MS && this.past.length > 0
    if (!merge) {
      this.past.push(this.cur)
      if (this.past.length > HISTORY_LIMIT) this.past.shift()
    }
    this.cur = next
    this.future = []
    this.last = opts.mergeKey !== undefined ? { key: opts.mergeKey, at } : null
  }

  undo(): boolean {
    this.last = null
    const prev = this.past.pop()
    if (!prev) return false
    this.future.push(this.cur)
    this.cur = prev
    return true
  }

  redo(): boolean {
    this.last = null
    const next = this.future.pop()
    if (!next) return false
    this.past.push(this.cur)
    this.cur = next
    return true
  }
}

/** Camera clock correction in minutes; 0 removes the entry. */
export const setCameraOffset = (camera: string, minutes: number): Op => b => {
  if ((b.cameraOffsetsMin[camera] ?? 0) === minutes) return b
  const { [camera]: _drop, ...rest } = b.cameraOffsetsMin
  return { ...b, cameraOffsetsMin: minutes ? { ...rest, [camera]: minutes } : rest }
}

export const PRINT_MARGIN_LIMITS = { bleed: [0, 10], safe: [0, 30], gutterSafe: [0, 40] } as const
type Margins = { bleed: number; safe: number; gutterSafe: number }

/** Bleed and safe-zone sizes (mm), clamped to PRINT_MARGIN_LIMITS; unchanged values keep the same book. */
export const setPrintMargins = (m: Partial<Margins>): Op => b => {
  const next = { ...b }
  let changed = false
  for (const k of Object.keys(PRINT_MARGIN_LIMITS) as (keyof Margins)[]) {
    const v = m[k]
    if (v === undefined || !Number.isFinite(v)) continue
    const [lo, hi] = PRINT_MARGIN_LIMITS[k]
    const c = Math.min(hi, Math.max(lo, v))
    if (c !== b[k]) { next[k] = c; changed = true }
  }
  return changed ? next : b
}
