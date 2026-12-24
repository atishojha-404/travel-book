// The order of the pages: moving, copying and deleting several at once, for the view of all pages. What stays where it
// is, and what the order means for the days, is in docs/superpowers/specs/2026-12-24-page-view-design.md.
import { fillForPanoramas, repairPanoramas, startsPair } from './layout/panorama'
import { repad } from './layout/spreads'
import { markUsed, uid, type Book, type Element, type Page } from './model'
import { FIXED_PAGE_KINDS, canDeletePage, dropFillers, isBlankNotes, isEmptyContent, keepSides, paperAfter, type Op } from './ops'
import { stylePaper } from './styles'

const isFixed = (p: Page) => FIXED_PAGE_KINDS.includes(p.kind)

/** Where pages may be put: from `start`, after the cover, crew and dedication, up to `end`, before the blank notes pages that pad the book and the back. */
export function bodyOf(pages: Page[]): { start: number; end: number } {
  let end = pages.length && pages[pages.length - 1].kind === 'back' ? pages.length - 1 : pages.length
  let start = 0
  for (let i = 0; i < end; i++) if (isFixed(pages[i])) start = i + 1
  while (end > start && isBlankNotes(pages[end - 1])) end--
  return { start, end }
}

/** The app's own blank page that keeps the panorama after it on one spread. */
const servesPair = (pages: Page[], i: number): boolean => !!pages[i]?.filler && isEmptyContent(pages[i]) && startsPair(pages, i + 1)

/** What the app's blank page before a panorama is for. */
export const SERVES = 'This blank page keeps the photo across both pages on one spread'

/** Why the page can't be moved, or null when it can. */
export function whyStays(b: Book, pageId: string): string | null {
  const i = b.pages.findIndex((p) => p.id === pageId)
  if (i < 0 || isFixed(b.pages[i])) return 'The cover, crew, dedication and back pages stay in their place'
  return servesPair(b.pages, i) ? SERVES : null
}

/** Those of the pages that can be moved, in book order, each half of a panorama with the other. */
export function withPartners(b: Book, ids: readonly string[]): string[] {
  const { pages } = b, asked = new Set(ids)
  return pages.filter((p, i) => (asked.has(p.id) || (startsPair(pages, i) && asked.has(pages[i + 1].id)) || (i > 0 && startsPair(pages, i - 1) && asked.has(pages[i - 1].id)))
    && !isFixed(p) && !servesPair(pages, i)).map((p) => p.id)
}

/**
 * The book with its pages in the order of `next`: each panorama gets its blank page back where it needs one, the count is a
 * multiple of 4 again, and contents keep their place in the safe area. `from` says which page a new one is a copy of.
 */
function arranged(b: Book, next: Page[], from: ReadonlyMap<string, string> = new Map()): Book {
  const known = new Set(b.pages.map((p) => p.id))
  const serving = new Map(b.pages.flatMap((p, i) => (servesPair(b.pages, i) ? [[b.pages[i + 1].id, p] as const] : [])))
  const fillers = new Set([...serving.values()].map((p) => p.id))
  const bare = dropFillers(next.filter((p) => !fillers.has(p.id)))
  const filled = fillForPanoramas(bare, (before) => paperAfter(b, before))
    // The filler a pair had is used again, so that a page there and back leaves the same book.
    .map((p, i, all) => (p.filler && !known.has(p.id) && serving.get(all[i + 1]?.id)) || p)
  const pages = repad(filled, stylePaper(b.theme, 'notes'))
  if (pages.length === b.pages.length && pages.every((p, i) => p.id === b.pages[i].id)) return b
  return repairPanoramas({ ...b, pages: keepSides(b, b.pages, pages, from) })
}

/** The place in `rest` (the pages that stay) that `before` stands for: never in front of the fixed pages, in the padding or between a panorama's halves. */
function landing(b: Book, rest: Page[], moved: ReadonlySet<string>, before: string | null): number {
  const { start, end } = bodyOf(rest)
  let i = before === null ? -1 : b.pages.findIndex((p) => p.id === before)
  while (i >= 0 && i < b.pages.length && moved.has(b.pages[i].id)) i++
  const at = i < 0 || i >= b.pages.length ? end : rest.indexOf(b.pages[i])
  const free = at > 0 && startsPair(rest, at - 1) ? at + 1 : at
  return Math.min(end, Math.max(start, free))
}

/**
 * Where pages dropped before index `at` (up to the number of pages) land: the index they come before. In front of a panorama is
 * also in front of its blank page.
 */
export function dropIndex(b: Book, at: number): number {
  const { start, end } = bodyOf(b.pages)
  let i = Math.min(end, Math.max(start, at))
  if (i > start && startsPair(b.pages, i - 1)) i++
  if (i > start && servesPair(b.pages, i - 1)) i--
  return i
}

/** Moves pages, in their order and side by side, to just before the page `before`, or to the end of the book for null. The same book when that changes nothing. */
export const movePages = (ids: readonly string[], before: string | null): Op => (b) => {
  const moved = new Set(withPartners(b, ids))
  if (!moved.size) return b
  const rest = b.pages.filter((p) => !moved.has(p.id)), at = landing(b, rest, moved, before)
  return arranged(b, [...rest.slice(0, at), ...b.pages.filter((p) => moved.has(p.id)).map(markUsed), ...rest.slice(at)])
}

/** Where Move earlier takes the pages (see movePages): past one page or panorama; undefined when there is none before them. */
export function earlierPlace(b: Book, ids: readonly string[]): string | null | undefined {
  const { pages } = b, { start, end } = bodyOf(pages), moved = new Set(withPartners(b, ids))
  const first = pages.findIndex((p) => moved.has(p.id))
  let i = Math.min(first, end) - 1 // the padding is passed in one step
  while (i >= start && servesPair(pages, i)) i--
  if (first < 0 || i < start) return undefined
  return pages[startsPair(pages, i - 1) ? i - 1 : i].id
}

/** Where Move later takes them. */
export function laterPlace(b: Book, ids: readonly string[]): string | null | undefined {
  const { pages } = b, { start, end } = bodyOf(pages), moved = new Set(withPartners(b, ids))
  const last = pages.reduce((at, p, i) => (moved.has(p.id) ? i : at), -1)
  if (last < 0) return undefined
  if (last < start) return pages[start]?.id ?? null
  let i = last + 1
  while (i < end && servesPair(pages, i)) i++
  if (i >= end) return undefined
  const next = i + (startsPair(pages, i) ? 2 : 1)
  return next < end ? pages[next].id : null
}

/** The place for the first of the pages to become page `n` (from 1), or as near to it as it can stand; undefined when they can't be moved. */
export function placeForNumber(b: Book, ids: readonly string[], n: number): string | null | undefined {
  const moved = withPartners(b, ids)
  if (!moved.length) return undefined
  const { start, end } = bodyOf(b.pages)
  const stay = b.pages.slice(start, end).filter((p) => !moved.includes(p.id))
  // Blank pages come and go with panoramas, so those around it are tried: nearest first.
  const guess = Math.max(0, Math.min(stay.length, n - 1 - start))
  let best: string | null | undefined, off = Infinity
  for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
    if (guess + d < 0 || guess + d > stay.length) continue
    const place = stay[guess + d]?.id ?? null
    const miss = Math.abs(movePages(moved, place)(b).pages.findIndex((p) => p.id === moved[0]) - (n - 1))
    if (miss < off) { best = place; off = miss }
  }
  return best
}

/** Whether a copy of the page can be made: not of the fixed ones, nor of blank pages the app adds as it needs them. */
export function canCopy(b: Book, pageId: string): boolean {
  const i = b.pages.findIndex((p) => p.id === pageId), { end } = bodyOf(b.pages)
  return i >= 0 && !isFixed(b.pages[i]) && !servesPair(b.pages, i) && i < end
}

/** A copy of the page with new ids throughout; `anew` gives one id for each old one, so what was joined is joined in the copy. */
function copyOf(p: Page, anew: (id: string) => string): Page {
  return markUsed({ ...p, id: uid(), elements: p.elements.map((e): Element => ({
    ...e, id: uid(),
    ...(e.type === 'photo' && e.panorama ? { panorama: { ...e.panorama, id: anew(e.panorama.id) } } : {}),
    ...(e.type === 'text' && e.block !== undefined ? { block: anew(e.block) } : {}),
  })) })
}

/** Copies of the pages, in their order, right after the last of them. */
export const duplicatePages = (ids: readonly string[]): Op => (b) => {
  const chosen = new Set(withPartners(b, ids).filter((id) => canCopy(b, id)))
  if (!chosen.size) return b
  const given = new Map<string, string>()
  const anew = (id: string) => { if (!given.has(id)) given.set(id, uid()); return given.get(id)! }
  const from = new Map<string, string>()
  const copies = b.pages.filter((p) => chosen.has(p.id)).map((p) => { const c = copyOf(p, anew); from.set(c.id, p.id); return c })
  const last = b.pages.reduce((at, p, i) => (chosen.has(p.id) ? i : at), -1), at = Math.max(last + 1, bodyOf(b.pages).start)
  return arranged(b, [...b.pages.slice(0, at), ...copies, ...b.pages.slice(at)], from)
}

/**
 * Those of the pages that deletePages takes away: not the fixed ones, nor blank pages the app would only put back. A blank page
 * the person made before a panorama can go; one of the app's takes its place if the panorama stays and needs it.
 */
export const deletable = (b: Book, ids: readonly string[]): string[] =>
  b.pages.filter((p, i) => ids.includes(p.id) && !isFixed(p) && !servesPair(b.pages, i) && (!isBlankNotes(p) || canDeletePage(b, p.id))).map((p) => p.id)

export const deletePages = (ids: readonly string[]): Op => (b) => {
  const gone = new Set(deletable(b, ids))
  return gone.size ? arranged(b, b.pages.filter((p) => !gone.has(p.id))) : b
}

/** What about the order doesn't follow the days, in a sentence without its full stop; null when it does. */
export function dayOrder(pages: Page[]): string | null {
  let last: number | undefined
  for (const { day } of pages) {
    if (day === undefined) continue
    if (last !== undefined && day < last) return `A page of Day ${day} comes after Day ${last}`
    last = day
  }
  const has = (p: Page, role: 'day-heading' | 'chapter-title') => p.elements.some((e) => e.type === 'text' && e.role === role)
  const begun = new Set<number>()
  for (const p of pages) {
    if (p.day === undefined || has(p, 'chapter-title')) continue // a chapter's own page comes before its first day
    if (begun.has(p.day)) continue
    begun.add(p.day)
    if (!has(p, 'day-heading') && pages.some((q) => q.day === p.day && has(q, 'day-heading'))) return `Day ${p.day} no longer starts with its heading`
  }
  return null
}
