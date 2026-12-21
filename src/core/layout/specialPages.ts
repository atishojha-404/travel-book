// Special pages: Trip stats, Packing list, Best moments, Crew awards and the Route map (routeMap.ts). Each is built
// once, when added, from ordinary elements (text, photo, tape, sticker, stamp, doodle) with the same text() helper
// and roles as the generated pages, so it is fully editable, prints the same and follows a later style change.
// Stats and the map are snapshots.
import { groupByDay, type MediaItem } from '../media'
import { uid, type Book, type Box, type Element, type Page, type PieceKind } from '../model'
import type { Said, SpecialKind, StatKind } from '../lang'
import { rendered } from '../language'
import { insertIndex, insertPagesAfter, type Op } from '../ops'
import { sampleFields } from '../pieces'
import { LINE_HEIGHT, PT_TO_MM } from '../style'
import { STYLES } from '../styles'
import { safeBox } from '../units'
import { MAX_CREW, crewCell, crewFace, polaroid, saidText, text } from './diary'
import { STRAIGHT, layoutCells, layoutsFor, type LayoutId } from './pageLayouts'
import { routeMapPage, routePoints, routeUsable } from './routeMap'
import { HEAD_GAP, HEAD_H, belowTitle, fitWidth, specialPage, title as titleText } from './specialCommon'
import { pageSide } from './spreads'

export type { SpecialKind } from '../lang'
type Side = 'left' | 'right'

export const SPECIAL_LABEL: Record<SpecialKind, string> = {
  stats: 'Trip stats', packing: 'Packing list', moments: 'Best moments', awards: 'Crew awards', map: 'Route map',
}

export const PACKING_LINES = [
  'Passport and tickets', 'Phone and charger', 'Camera', 'Comfortable shoes', 'Rain jacket', 'Sunscreen',
  'Snacks for the road', 'Something to read',
]

export const AWARDS = [
  'Chief navigator', 'Snack keeper', 'Early riser', 'Photographer in chief', 'Best travel playlist',
  'Always lost, always happy', 'Bargain hunter', 'Last one to bed', 'Map reader', 'Keeper of the plan',
]

/**
 * Why a special page cannot be added to this book (shown as the menu item's description), or null. `items` are the
 * trip's media: Best moments needs picks among them, or the page would be a title alone.
 */
export function specialDisabled(kind: SpecialKind, book: Book, items: MediaItem[]): string | null {
  if (kind === 'moments' && !bestMoments(book, items).length) return 'Pick some photos first'
  if (kind === 'awards' && !book.crew.length) return 'Add your crew first'
  if (kind === 'map') {
    if (!book.picks.length) return 'Pick some photos first'
    if (!routeUsable(routePoints(book, items))) return 'Not enough photo locations'
  }
  return null
}

/** The menu item's description when the kind is enabled, or null. */
export function specialHint(kind: SpecialKind): string | null {
  return kind === 'map' ? "Drawn from your photos' locations — to leave a day out, delete its line, dot, number and any pin on it" : null
}

// ---------------------------------------------------------------------------------------------------------------
// Shared geometry

const MEMBERS_PER_PAGE = 9
/** Diary pt per mm of box height for one line of text that fills its box (line height 1.15, a little to spare). */
const FILL = 2.3

const other = (s: Side): Side => (s === 'left' ? 'right' : 'left')

/** The page title in the book's language, top-left of the safe box, `w` wide (all of it by default). */
const title = (book: Book, s: Box, kind: SpecialKind, w = s.w): Element => titleText(book, s, { key: 'specialTitle', args: [kind] }, w)

const page = specialPage

// ---------------------------------------------------------------------------------------------------------------
// Trip stats

/** A number of km: a comma before exactly three digits separates thousands ("1,200"); any other is a decimal ("8,5"). */
const KM = /(\d{1,3}(?:,\d{3})+(?!\d)|\d+(?:[.,]\d+)?)\s*km\b/gi
const PLACE_KINDS: readonly PieceKind[] = ['day', 'ticket', 'postcard']

/** Whole calendar days from a to b inclusive ('YYYY-MM-DD'). */
function calendarDays(a: string, b: string): number {
  const t = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) }
  return Math.round((t(b) - t(a)) / 86_400_000) + 1
}

/** The trip's counts, each 0 when unknown: calendar days, picked photos, distinct places and km from the pieces, crew. */
export function tripCounts(book: Book): { days: number; photos: number; places: number; km: number; crew: number } {
  const places = new Set<string>()
  let km = 0
  for (const p of book.pages) for (const e of p.elements) {
    if (e.type !== 'piece') continue
    if (PLACE_KINDS.includes(e.kind)) {
      const place = e.fields.place?.trim()
      const example = sampleFields(e.kind, book).place?.trim()
      if (place && place.toLowerCase() !== example?.toLowerCase()) places.add(place.toLowerCase())
    }
    if (e.kind === 'day' && e.fields.distance) {
      for (const m of e.fields.distance.matchAll(KM)) km += Number(/^\d{1,3}(,\d{3})+$/.test(m[1]) ? m[1].replace(/,/g, '') : m[1].replace(',', '.'))
    }
  }
  const picked = new Set(book.picks)
  for (const ph of book.photos) if (ph.place && picked.has(ph.id)) places.add(ph.place.trim().toLowerCase())
  const range = book.dateRange
  return {
    days: range ? calendarDays(range[0], range[1]) : 0,
    photos: book.picks.length,
    places: places.size,
    km: Math.round(km),
    crew: book.crew.length,
  }
}

/** The stats cards with what each label says, in the book's language. */
function statCards(book: Book): { label: string; value: string; said: Said }[] {
  const c = tripCounts(book)
  const range = book.dateRange
  const [y0, y1] = range ? [range[0].slice(0, 4), range[1].slice(0, 4)] : ['', '']
  const counts: [StatKind, number][] = [
    ['days', c.days], ['photos', c.photos], ['places', c.places], ['km', c.km], ['crew', c.crew],
  ]
  const card = (said: Said, value: string) => ({ label: rendered(book, said), value, said })
  const out = counts.filter(([, n]) => n > 0).map(([which, n]) => card({ key: 'statLabel', args: [which] }, String(n)))
  if (range) out.push(card({ key: 'range', args: [range[0], range[1]] }, y0 === y1 ? y0 : `${y0}–${y1}`))
  return out
}

/**
 * The Trip stats cards in order: Days, Photos, Places, Kilometres, Crew and the dates (the year range as the
 * number, the formatted range as the label), labelled in the book's language. Cards with 0 or no data are left out.
 */
export function tripStats(book: Book): { label: string; value: string }[] {
  return statCards(book).map(({ label, value }) => ({ label, value }))
}

const STAMP = { w: 30, h: 12, rot: -6, margin: 3 }

function statsPage(book: Book, side: Side): Page {
  const s = safeBox(book, side)
  const els: Element[] = [title(book, s, 'stats')]
  const cards = statCards(book)
  // The grid sits between the title and a band at the bottom kept for the stamp; 2 columns, up to 3 rows.
  const stampBand = STAMP.h + 2 * STAMP.margin
  const a = belowTitle(s)
  const grid = { ...a, h: a.h - stampBand }
  // Cards are as tall as two rows allow (three when needed) and at most 0.8 of their width: big, not stretched.
  const rows = Math.ceil(cards.length / 2)
  const cw = grid.w / 2, ch = Math.min(grid.h / Math.max(2, rows), cw * 0.8)
  const top = grid.y + (grid.h - ch * rows) / 2
  cards.forEach((c, i) => {
    const r = Math.floor(i / 2), col = i % 2
    const inRow = Math.min(2, cards.length - r * 2)
    const x = grid.x + (grid.w - cw * inRow) / 2 + col * cw, y = top + r * ch
    const numH = ch * 0.64, labelH = ch * 0.22
    // The number fills its box: as tall as one line allows, narrowed only when a long value (a year range) needs it.
    els.push(text(book, { x, y: y + ch * 0.04, w: cw, h: numH }, c.value, 'title', Math.min(120, numH * FILL, fitWidth(c.value, cw, 0.55))))
    els.push(saidText(book, { x, y: y + ch * 0.04 + numH, w: cw, h: labelH }, c.said, 'body', Math.min(20, labelH * FILL, fitWidth(c.label, cw, 0.5))))
  })
  // A wink in the bottom outer corner, kept clear of the binding: rotated bounds stay inside the safe box.
  const sx = side === 'right' ? s.x + s.w - STAMP.w - STAMP.margin : s.x + STAMP.margin
  const stamp: Said = { key: 'statsStamp' }
  els.push({
    id: uid(), type: 'stamp', box: { x: sx, y: s.y + s.h - STAMP.h - STAMP.margin, w: STAMP.w, h: STAMP.h },
    rotation: STAMP.rot, lines: rendered(book, stamp).split('\n'), color: STYLES[book.theme].stamp[0], said: stamp,
  })
  return page(book, els)
}

// ---------------------------------------------------------------------------------------------------------------
// Packing list

const STICKER_MM = 16

function packingPage(book: Book, side: Side): Page {
  const s = safeBox(book, side)
  const st = STICKER_MM, m = 2
  const els: Element[] = [
    title(book, s, 'packing', s.w - st - 2 * m),
    { id: uid(), type: 'sticker', stickerId: 'tw:1f392', rotation: 8, box: { x: s.x + s.w - st - m, y: s.y + m, w: st, h: st } },
  ]
  const top = s.y + Math.max(HEAD_H, st + m) + HEAD_GAP + 4
  // Eight lines at a size that reads like the diary's handwriting, shrunk only if the page is short. The 1.5 allows
  // for a restyle to the body font that runs largest (FONT_SCALE over Kalam's).
  const h = Math.min(110, s.y + s.h - top)
  const pt = Math.min(22, h / (PACKING_LINES.length * LINE_HEIGHT * PT_TO_MM * 1.5))
  els.push(saidText(book, { x: s.x + 6, y: top, w: s.w - 12, h }, { key: 'packing' }, 'body', pt, { align: 'left' }))
  return page(book, els)
}

// ---------------------------------------------------------------------------------------------------------------
// Best moments

/** A pick and its caption; `said` is what a dated caption says. */
interface Moment { item: MediaItem; caption: string; said?: Said }

/** `k` indices spread evenly over 0..n-1 (k <= n). */
const spread = (k: number, n: number): number[] => Array.from({ length: k }, (_, i) => (k === 1 ? 0 : Math.round((i * (n - 1)) / (k - 1))))

/**
 * Up to four picks: with 4 or more days, the first photo of days round(i × (D − 1) / 3); otherwise dated photos
 * spread evenly in time order. Undated picks fill in, uncaptioned, only when fewer than four are dated.
 */
export function bestMoments(book: Book, items: MediaItem[]): Moment[] {
  const picked = new Set(book.picks)
  const groups = groupByDay(items.filter(i => picked.has(i.id)), book.cameraOffsetsMin)
  const days = groups.filter(g => g.date !== 'undated')
  const undated = groups.find(g => g.date === 'undated')?.items ?? []
  const moment = (item: MediaItem, g: (typeof days)[number]): Moment => {
    const said: Said = { key: 'momentCaption', args: [g.day, g.date] }
    return { item, caption: rendered(book, said), said }
  }
  let dated: Moment[]
  if (days.length >= 4) {
    dated = spread(4, days.length).map(d => moment(days[d].items[0], days[d]))
  } else {
    const all = days.flatMap(g => g.items.map(item => moment(item, g)))
    dated = spread(Math.min(4, all.length), all.length).map(i => all[i])
  }
  return [...dated, ...undated.slice(0, 4 - dated.length).map(item => ({ item, caption: '' }))]
}

function momentsPage(book: Book, items: MediaItem[], side: Side): Page {
  const s = safeBox(book, side)
  const els: Element[] = [title(book, s, 'moments')]
  const picks = bestMoments(book, items)
  if (picks.length) {
    const id: LayoutId = picks.length === 4 ? 'grid4' : layoutsFor(picks.length)[0]
    const cells = layoutCells(id, belowTitle(s), picks.length, picks.map(p => p.item.id))
    // As applyLayout places polaroids: straight layouts at rotation 0, the one-photo layout as large as fits.
    const maxW = id === 'full' ? Infinity : 90
    picks.forEach((p, i) => {
      const rot = STRAIGHT.has(id) ? 0 : undefined
      const [photo, tape] = polaroid(book, cells[i].box, p.item, maxW, p.caption, rot)
      els.push(p.said ? { ...photo, captionSaid: p.said } : photo, tape)
    })
  }
  return page(book, els)
}

// ---------------------------------------------------------------------------------------------------------------
// Crew awards

/**
 * The grid area for `count` members: the crew page's grid area (below the title row), with rows no taller than a
 * face plus its name and award (crewCell's 40 mm face cap, 22 mm for the text), and the grid centred in it. A short
 * crew would otherwise get rows stretched to the full height, leaving most of the page empty below the text.
 */
function awardsArea(s: Box, count: number): Box {
  const full = { x: s.x, y: s.y + HEAD_H + 3, w: s.w, h: s.h - HEAD_H - 3 }
  const rows = Math.ceil(count / 3)
  const face = Math.min((full.w / 3) * 0.85, 40)
  const h = Math.min(full.h, rows * (face + 22))
  return { ...full, y: full.y + (full.h - h) / 2, h }
}

function awardsPages(book: Book, side: Side): Page[] {
  const crew = book.crew.slice(0, MAX_CREW)
  const out: Page[] = []
  for (let k = 0; k * MEMBERS_PER_PAGE < crew.length; k++) {
    const s = safeBox(book, k % 2 ? other(side) : side)
    const members = crew.slice(k * MEMBERS_PER_PAGE, (k + 1) * MEMBERS_PER_PAGE)
    const area = awardsArea(s, members.length)
    const els: Element[] = [title(book, s, 'awards')]
    const awardSaid = (i: number): Said => ({ key: 'award', args: [k * MEMBERS_PER_PAGE + i] })
    const awardOf = (i: number) => rendered(book, awardSaid(i))
    const cells = members.map((_, i) => crewCell(area, members.length, i, true))
    // An award gets the room left in its cell below the name (up to 8 mm), so it reads at diary scale. All awards
    // on a page share one size: the largest at which the longest still fits on one line.
    const boxes = cells.map(at => {
      const cellBottom = at.cell.y + at.cell.h
      return { ...at.second, h: Math.max(at.second.h, Math.min(8, cellBottom - at.second.y - 0.5)) }
    })
    const awardPt = Math.max(5, Math.min(16, ...boxes.map((b, i) => Math.min(b.h * 2, fitWidth(awardOf(i), b.w, 0.55)))))
    members.forEach((m, i) => {
      const at = cells[i]
      if (m.facePhotoId) els.push(crewFace({ ...m, facePhotoId: m.facePhotoId }, at.face))
      els.push(text(book, at.name, m.name, 'crew-name', Math.max(6, at.name.h * 2.2)))
      els.push(saidText(book, boxes[i], awardSaid(i), 'body', awardPt))
    })
    out.push(page(book, els))
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * The pages of a special page kind, built for a page on `side` (later pages, for a long crew, alternate sides
 * from there). Each is a `content` page with no day. `items` are the trip's media (Best moments and the Route map).
 */
export function buildSpecial(kind: SpecialKind, book: Book, items: MediaItem[], side: Side): Page[] {
  switch (kind) {
    case 'stats': return [statsPage(book, side)]
    case 'packing': return [packingPage(book, side)]
    case 'moments': return [momentsPage(book, items, side)]
    case 'awards': return awardsPages(book, side)
    case 'map': return [routeMapPage(book, items, side)]
  }
}

/** Add a special page (or pages) where Add page would, with its paper, as one op. A disabled kind changes nothing. */
export const insertSpecial = (kind: SpecialKind, afterIndex: number, items: MediaItem[]): Op => b => {
  if (specialDisabled(kind, b, items)) return b
  const side = pageSide(insertIndex(b, afterIndex))
  return insertPagesAfter(afterIndex, buildSpecial(kind, b, items, side))(b)
}
