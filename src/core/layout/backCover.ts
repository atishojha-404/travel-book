// The back cover: a blurb, a strip of up to three polaroids, a facts line and a closing row ("Until the next trip",
// a decorative barcode with the year under it, "Made with Travel Book"), built from the trip as ordinary elements.
// Each carries a back role (the photos' tapes an id convention), so a refill replaces exactly what it made.
import { isBackText } from '../backRoles'
import { WORDS, say, type Said } from '../lang'
import { rendered } from '../language'
import { coverHeroId } from '../look'
import type { MediaItem } from '../media'
import { uid, type Book, type Box, type DoodleEl, type Element, type TextRole } from '../model'
import type { Op } from '../ops'
import { PT_TO_MM } from '../style'
import { STYLES, currentCover, hash, pickTapeColor, roleDefault, sizeFactor } from '../styles'
import { safeBox } from '../units'
import { POLAROID_ASPECT, TAPE_H, estimateTextHeightMm, polaroid, saidText, text } from './diary'
import { fitWidth } from './specialCommon'
import { bestMoments, tripCounts } from './specialPages'
import { pageSide } from './spreads'

type Side = 'left' | 'right'
type TextEl = Extract<Element, { type: 'text' }>

export const CLOSING = WORDS.en.closing
export const UNTIL = WORDS.en.until
export const MADE_WITH = WORDS.en.madeWith

/** What the blurb says: the days and dates, the crew (one person by name), then the closing sentence. */
export function blurbSaid(book: Book): Said {
  const { days } = tripCounts(book)
  const crew = book.crew.length
  const single = crew === 1 ? book.crew[0].name.trim() || null : null
  return { key: 'blurb', args: [days, book.dateRange?.[0] ?? null, book.dateRange?.[1] ?? null, crew, single] }
}

/** What the facts line says: the trip's days, photos, places and km. */
export function factsSaid(book: Book): Said {
  const c = tripCounts(book)
  return { key: 'facts', args: [c.days, c.photos, c.places, c.km] }
}

/** The blurb in English: a sentence whose fact is missing is left out. The back writes it in the book's language. */
export const backBlurb = (book: Book): string => say('en', blurbSaid(book))

/** "3 days · 248 photos · 12 places · 86 km" in English, each count only when above 0; '' when none is. */
export const backFacts = (book: Book): string => say('en', factsSaid(book))

// ---------------------------------------------------------------------------------------------------------------
// Geometry (mm). Sizes are given for a 150 mm wide safe box and scale with the page (see scaleOf).

/** Smallest gap between the parts; also the gap between the facts line and the closing row. */
const GAP = 4
/** Gap between polaroids in the strip. */
const STRIP_GAP = 4
/** Polaroids may be POLAROID_SHARE of the safe box width, but never capped below MIN_CAP nor above MAX_CAP mm. */
const MIN_CAP = 40
const MAX_CAP = 60
const POLAROID_SHARE = 0.22
/** The strip is dropped when its polaroids would be shorter than this. */
const MIN_ROW = 25
/** polaroid()'s largest tilt (tiltFor gives 2..6 degrees). */
const MAX_TILT = (6 * Math.PI) / 180
/** Rotated bounds of a polaroid w wide at the largest tilt, per mm of w. */
const ROT_W = Math.cos(MAX_TILT) + POLAROID_ASPECT * Math.sin(MAX_TILT)
const ROT_H = Math.sin(MAX_TILT) + POLAROID_ASPECT * Math.cos(MAX_TILT)
/** Room polaroidFit keeps above a polaroid for its tape. */
const TAPE_ROOM = TAPE_H / 2 + 1
const BAR = { w: 30, h: 12, n: 28 }
const BAR_WIDTHS = [0.35, 0.7, 1.1]
const YEAR_H = 5
/** Gap between the left text and the barcode, and around "Made with Travel Book". */
const ROW_GAP = 2
/** Average glyph width (em) for one-line fitting: generous, as on the special pages. */
const EM = 0.55
const PT = { blurb: 14, facts: 12, until: 12, year: 9, made: 8 }
const MIN_BLURB_PT = 6
const FACTS_H = PT.facts * PT_TO_MM * 1.6

/** How much bigger than its base size everything on the back is: the safe box width over 150 mm, from 1 to 1.5. */
const scaleOf = (s: Box): number => Math.min(1.5, Math.max(1, s.w / 150))

/** Width (mm) one line of `t` takes at diary `pt`: the inverse of fitWidth. */
const widthAt = (t: string, pt: number): number => (Math.max(1, t.length) * EM * pt * PT_TO_MM) / 0.92

/** Back text saying `said` in the book's language: the role's font from the style, and the colour the back gives it
 * (cream on dark backs, else ink). */
function backText(book: Book, box: Box, said: Said, role: Extract<TextRole, 'back-blurb' | 'back-line'>, pt: number, extra: Partial<TextEl> = {}): TextEl {
  const { color } = roleDefault(book.theme, currentCover(book), role, 'back')
  return saidText(book, box, said, role, pt, { color, ...extra })
}

/**
 * Bars across a w x h box at (x, y), their widths fixed by the title so a book keeps its bars. Each bar is inset by
 * its own half-width at both ends, so with its round caps every bar is exactly h long.
 */
function barcode(book: Book, x: number, y: number, w: number, h: number): DoodleEl {
  const color = roleDefault(book.theme, currentCover(book), 'back-line', 'back').color
  const widths = Array.from({ length: BAR.n }, (_, i) => BAR_WIDTHS[hash(book.title + i) % BAR_WIDTHS.length])
  // Across, the bars sit half the widest bar in from each side so the outer ones stay in the box.
  const pad = Math.max(...widths) / 2
  const step = (w - 2 * pad) / (BAR.n - 1)
  const box = { x, y, w, h }
  const strokes = widths.map((widthMm, i) => {
    const fx = (pad + i * step) / w
    return { color, width: widthMm / Math.max(w, h), pts: [fx, widthMm / 2 / h, fx, 1 - widthMm / 2 / h] }
  })
  return { id: uid(), type: 'doodle', box, rotation: 0, strokes, role: 'back-barcode' }
}

/** The safe box, the scale and the closing row's top for the back page on `side`. */
function frame(book: Book, side: Side) {
  const s = safeBox(book, side)
  const k = scaleOf(s)
  const year = book.dateRange?.[0].slice(0, 4)
  const blockH = BAR.h * k + (year ? YEAR_H * k : 0)
  return { s, k, year, rowTop: s.y + s.h - blockH }
}

/** The blurb's diary size and box height in a box w wide with its top at `top`: 14k pt unless the room above the row is too short. */
function fitBlurb(t: string, factor: number, w: number, top: number, rowTop: number, k: number): { pt: number; h: number } {
  const maxH = Math.max(1, rowTop - GAP - top)
  const height = (pt: number) => estimateTextHeightMm(t, pt * factor, w)
  let pt = PT.blurb * k
  while (pt > MIN_BLURB_PT && height(pt) > maxH) pt -= 0.5
  return { pt, h: Math.min(height(pt), maxH) }
}

/** The back cover's elements for a back page on `side`, top to bottom, all inside the safe box. */
export function backElements(book: Book, items: MediaItem[], side: Side): Element[] {
  const { s, k, year, rowTop } = frame(book, side)

  // The closing row, its bottom on the safe box's: the barcode (and the year under it) on the right, the texts
  // either side centred on the bars.
  const bar = { w: BAR.w * k, h: BAR.h * k }
  const barX = s.x + s.w - bar.w
  const leftAvail = Math.max(1, barX - ROW_GAP - s.x)
  const untilSaid: Said = { key: 'until' }, madeSaid: Said = { key: 'madeWith' }
  const untilText = rendered(book, untilSaid), madeText = rendered(book, madeSaid)
  const untilPt = Math.min(PT.until * k, fitWidth(untilText, leftAvail, EM))
  const until = { x: s.x, y: rowTop, w: Math.min(leftAvail, widthAt(untilText, untilPt)), h: bar.h }
  const madePt = PT.made * k
  const madeW = widthAt(madeText, madePt)
  const made = { x: s.x + (s.w - madeW) / 2, y: rowTop, w: madeW, h: bar.h }
  const madeFits = made.x >= until.x + until.w + ROW_GAP && made.x + made.w <= barX - ROW_GAP

  // The blurb, at 14k pt unless the page is too short for it.
  const blurbRec = blurbSaid(book)
  const blurb = rendered(book, blurbRec)
  const blurbTop = s.y + 0.12 * s.h
  const blurbW = 0.8 * s.w
  const { pt: blurbPt, h: bh } = fitBlurb(blurb, sizeFactor('back-blurb', STYLES[book.theme].bodyFont), blurbW, blurbTop, rowTop, k)
  const blurbBottom = blurbTop + bh

  // Between the blurb and the row: the facts line a gap above the row if it fits, then the strip centred in what is
  // left above it.
  const factsH = FACTS_H * k
  const space = rowTop - blurbBottom
  const factsRec = factsSaid(book)
  const factsText = rendered(book, factsRec)
  const factsOn = !!factsText && space >= factsH + 2 * GAP
  const factsTop = rowTop - GAP - factsH
  const forStrip = space - (factsOn ? factsH + GAP : 0) - 2 * GAP
  const heroId = coverHeroId(book)
  const picks = bestMoments(book, items).map((m) => m.item).filter((i) => i.id !== heroId).slice(0, 3)
  const cap = Math.max(MIN_CAP, Math.min(MAX_CAP, POLAROID_SHARE * s.w))
  const pw = Math.min(cap, (s.w - 2 * STRIP_GAP) / 3, (forStrip - TAPE_ROOM) / ROT_H)
  const stripOn = picks.length > 0 && pw * POLAROID_ASPECT >= MIN_ROW

  const els: Element[] = [backText(book, { x: s.x + 0.1 * s.w, y: blurbTop, w: blurbW, h: bh }, blurbRec, 'back-blurb', blurbPt)]
  if (stripOn) {
    const stripH = TAPE_ROOM + pw * ROT_H
    const y = blurbBottom + ((factsOn ? factsTop : rowTop) - blurbBottom - stripH) / 2
    const cw = Math.min(s.w / 3, pw * ROT_W + STRIP_GAP)
    const x0 = s.x + (s.w - cw * picks.length) / 2
    picks.forEach((item, i) => {
      const [photo, tape] = polaroid(book, { x: x0 + i * cw, y, w: cw, h: stripH }, item, pw)
      const tapeId = `${photo.id}.tape`
      els.push({ ...photo, role: 'back-photo' }, { ...tape, id: tapeId, color: pickTapeColor(book.theme, tapeId) })
    })
  }
  if (factsOn) {
    const pt = Math.min(PT.facts * k, fitWidth(factsText, s.w, EM))
    els.push(backText(book, { x: s.x, y: factsTop, w: s.w, h: factsH }, factsRec, 'back-line', pt))
  }
  els.push(backText(book, until, untilSaid, 'back-line', untilPt, { align: 'left' }))
  els.push(barcode(book, barX, rowTop, bar.w, bar.h))
  if (year) {
    const { color } = roleDefault(book.theme, currentCover(book), 'back-line', 'back')
    els.push(text(book, { x: barX, y: rowTop + bar.h, w: bar.w, h: YEAR_H * k }, year, 'back-line', PT.year * k, { color }))
  }
  if (madeFits) els.push(backText(book, made, madeSaid, 'back-line', madePt))
  return els
}

/**
 * After a crew edit (`before` to `after`): each blurb on the back still as the app wrote it for `before` (its record
 * renders to its text; unrecorded, it reads as `before`'s English blurb) takes `after`'s in the book's language,
 * recorded and refitted in its own box as a fill would. A blurb the owner re-worded stays as it is.
 */
export function refreshBackBlurb(before: Book, after: Book): Book {
  const i = after.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return after
  const said = blurbSaid(after), now = rendered(after, said)
  const english = backBlurb(before)
  // An app-written blurb that does not already read as the new one.
  const stale = (e: Element): e is TextEl =>
    isBackText(e) && e.role === 'back-blurb' && e.text !== now && (e.said ? e.text === rendered(before, e.said) : e.text === english)
  const page = after.pages[i]
  if (!page.elements.some(stale)) return after
  const { k, rowTop } = frame(after, pageSide(i))
  const elements = page.elements.map((e): Element => {
    if (!stale(e)) return e
    const factor = sizeFactor('back-blurb', e.font)
    const { pt, h } = fitBlurb(now, factor, e.box.w, e.box.y, rowTop, k)
    return { ...e, text: now, said, sizePt: pt * factor, box: { ...e.box, h } }
  })
  const pages = after.pages.slice()
  pages[i] = { ...page, elements }
  return { ...after, pages }
}

const isBackPhoto = (e: Element): boolean => e.type === 'photo' && e.role === 'back-photo'

/** Whether the back cover's fill made this element: a back role, or the tape of a back photo (`<photo id>.tape`). */
export const isBackElement = (e: Element): boolean =>
  isBackText(e)
  || isBackPhoto(e)
  || (e.type === 'doodle' && e.role === 'back-barcode')
  || (e.type === 'tape' && e.id.endsWith('.tape'))

/**
 * Fill the back page from the trip, as one op: what an earlier fill made (back roles, the tapes of the back photos
 * it removes and any back tape left without its photo) goes, and a fresh set goes in beneath the owner's elements,
 * which stay as they are. No back page returns the same book.
 */
export const fillBackCover = (items: MediaItem[]): Op => b => {
  const i = b.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return b
  const page = b.pages[i]
  // Back tapes go with their back photos, and so does one whose photo is no longer on the page (the owner deleted
  // it); a tape whose photo stays is kept with it.
  const staying = new Set(page.elements.filter((e) => e.type === 'photo' && !isBackPhoto(e)).map((e) => `${e.id}.tape`))
  const kept = page.elements.filter((e) => (e.type === 'tape' ? !isBackElement(e) || staying.has(e.id) : !isBackElement(e)))
  const pages = b.pages.slice()
  pages[i] = { ...page, elements: [...backElements(b, items, pageSide(i)), ...kept] }
  return { ...b, pages }
}
