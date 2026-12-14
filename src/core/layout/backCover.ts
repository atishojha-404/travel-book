// The back cover: a blurb, a strip of up to three polaroids, a facts line and a closing row ("Until the next trip",
// a decorative barcode with the year under it, "Made with Travel Book"), built from the trip as ordinary elements.
// Each carries a back role (the photos' tapes an id convention), so a refill replaces exactly what it made.
import { doodleFromStrokes } from '../doodle'
import { coverHeroId } from '../look'
import type { MediaItem } from '../media'
import { uid, type Book, type Box, type DoodleEl, type Element, type TextRole } from '../model'
import type { Op } from '../ops'
import { PT_TO_MM } from '../style'
import { STYLES, currentCover, hash, pickTapeColor, roleDefault, sizeFactor } from '../styles'
import { safeBox } from '../units'
import { POLAROID_ASPECT, TAPE_H, estimateTextHeightMm, formatRange, polaroid, text } from './diary'
import { fitWidth } from './specialCommon'
import { bestMoments, tripCounts } from './specialPages'
import { pageSide } from './spreads'

type Side = 'left' | 'right'
type TextEl = Extract<Element, { type: 'text' }>

export const CLOSING = "Every page is a day we don't want to forget."
export const UNTIL = 'Until the next trip'
export const MADE_WITH = 'Made with Travel Book'

const WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
/** A count as a capitalised word for 1–12, digits otherwise. */
const spell = (n: number): string => (n >= 1 && n <= 12 ? WORDS[n - 1] : String(n))
const counted = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** The blurb: the days and dates, the crew, then the closing sentence; a sentence whose fact is missing is left out. */
export function backBlurb(book: Book): string {
  const out: string[] = []
  const { days } = tripCounts(book)
  if (book.dateRange && days >= 1) out.push(`${spell(days)} ${days === 1 ? 'day' : 'days'}, ${formatRange(book.dateRange)}.`)
  if (book.crew.length >= 2) out.push(`${spell(book.crew.length)} friends, one trip.`)
  else if (book.crew.length === 1 && book.crew[0].name.trim()) out.push(`${book.crew[0].name.trim()}'s trip.`)
  out.push(CLOSING)
  return out.join(' ')
}

/** "3 days · 248 photos · 12 places · 86 km", each count only when above 0; '' when none is. */
export function backFacts(book: Book): string {
  const c = tripCounts(book)
  const parts = [
    c.days > 0 ? counted(c.days, 'day') : '',
    c.photos > 0 ? counted(c.photos, 'photo') : '',
    c.places > 0 ? counted(c.places, 'place') : '',
    c.km > 0 ? `${c.km} km` : '',
  ]
  return parts.filter(Boolean).join(' · ')
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry (mm)

/** Smallest gap between the parts; leftover height is shared evenly between them. */
const GAP = 4
/** Gap between polaroids in the strip. */
const STRIP_GAP = 4
const MAX_POLAROID = 40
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

/** Width (mm) one line of `t` takes at diary `pt`: the inverse of fitWidth. */
const widthAt = (t: string, pt: number): number => (Math.max(1, t.length) * EM * pt * PT_TO_MM) / 0.92

/** Back text: the role's font from the style, and the colour the back gives it (cream on dark backs, else ink). */
function backText(book: Book, box: Box, t: string, role: Extract<TextRole, 'back-blurb' | 'back-line'>, pt: number, extra: Partial<TextEl> = {}): TextEl {
  const { color } = roleDefault(book.theme, currentCover(book), role, 'back')
  return text(book, box, t, role, pt, { color, ...extra })
}

/** 28 vertical bars across a 30 x 12 mm box at (x, y), their widths fixed by the title so a book keeps its bars. */
function barcode(book: Book, x: number, y: number): DoodleEl {
  const color = roleDefault(book.theme, currentCover(book), 'back-line', 'back').color
  const widths = Array.from({ length: BAR.n }, (_, i) => BAR_WIDTHS[hash(book.title + i) % BAR_WIDTHS.length])
  // The doodle box is the points padded by half the widest bar: inset the points by that to get exactly 30 x 12.
  const pad = Math.max(...widths) / 2
  const step = (BAR.w - 2 * pad) / (BAR.n - 1)
  const strokes = widths.map((widthMm, i) => {
    const bx = x + pad + i * step
    return { color, widthMm, pts: [bx, y + pad, bx, y + BAR.h - pad] }
  })
  return { ...doodleFromStrokes(uid(), strokes, { simplify: false }), role: 'back-barcode' }
}

/** The back cover's elements for a back page on `side`, top to bottom, all inside the safe box. */
export function backElements(book: Book, items: MediaItem[], side: Side): Element[] {
  const s = safeBox(book, side)

  // The closing row, its bottom on the safe box's: the barcode (and the year under it) on the right.
  const year = book.dateRange?.[0].slice(0, 4)
  const blockH = BAR.h + (year ? YEAR_H : 0)
  const rowTop = s.y + s.h - blockH
  const barX = s.x + s.w - BAR.w
  const leftAvail = Math.max(1, barX - ROW_GAP - s.x)
  const untilPt = Math.min(PT.until, fitWidth(UNTIL, leftAvail, EM))
  const until = { x: s.x, y: rowTop, w: Math.min(leftAvail, widthAt(UNTIL, untilPt)), h: blockH }
  const madeW = widthAt(MADE_WITH, PT.made)
  const made = { x: s.x + (s.w - madeW) / 2, y: rowTop, w: madeW, h: blockH }
  const madeFits = made.x >= until.x + until.w + ROW_GAP && made.x + made.w <= barX - ROW_GAP

  // The blurb, at 14 pt unless the page is too short for it.
  const blurb = backBlurb(book)
  const blurbTop = s.y + 0.12 * s.h
  const blurbW = 0.8 * s.w
  const maxBlurbH = Math.max(1, rowTop - GAP - blurbTop)
  const factor = sizeFactor('back-blurb', STYLES[book.theme].bodyFont)
  const blurbH = (pt: number) => estimateTextHeightMm(blurb, pt * factor, blurbW)
  let blurbPt = PT.blurb
  while (blurbPt > MIN_BLURB_PT && blurbH(blurbPt) > maxBlurbH) blurbPt -= 0.5
  const bh = Math.min(blurbH(blurbPt), maxBlurbH)

  // Between the blurb and the row: the facts line if it fits, then the strip in what is left.
  const space = rowTop - (blurbTop + bh)
  const factsText = backFacts(book)
  const factsOn = !!factsText && space >= FACTS_H + 2 * GAP
  const forStrip = space - (factsOn ? FACTS_H + GAP : 0) - 2 * GAP
  const heroId = coverHeroId(book)
  const picks = bestMoments(book, items).map((m) => m.item).filter((i) => i.id !== heroId).slice(0, 3)
  const pw = Math.min(MAX_POLAROID, (s.w - 2 * STRIP_GAP) / 3, (forStrip - TAPE_ROOM) / ROT_H)
  const stripOn = picks.length > 0 && pw * POLAROID_ASPECT >= MIN_ROW
  const stripH = stripOn ? TAPE_ROOM + pw * ROT_H : 0
  const parts = (stripOn ? 1 : 0) + (factsOn ? 1 : 0)
  const gap = (space - stripH - (factsOn ? FACTS_H : 0)) / (parts + 1)

  const els: Element[] = [backText(book, { x: s.x + 0.1 * s.w, y: blurbTop, w: blurbW, h: bh }, blurb, 'back-blurb', blurbPt)]
  let y = blurbTop + bh + gap
  if (stripOn) {
    const cw = Math.min(s.w / 3, pw * ROT_W + STRIP_GAP)
    const x0 = s.x + (s.w - cw * picks.length) / 2
    picks.forEach((item, i) => {
      const [photo, tape] = polaroid(book, { x: x0 + i * cw, y, w: cw, h: stripH }, item, pw)
      const tapeId = `${photo.id}.tape`
      els.push({ ...photo, role: 'back-photo' }, { ...tape, id: tapeId, color: pickTapeColor(book.theme, tapeId) })
    })
    y += stripH + gap
  }
  if (factsOn) {
    const pt = Math.min(PT.facts, fitWidth(factsText, s.w, EM))
    els.push(backText(book, { x: s.x, y, w: s.w, h: FACTS_H }, factsText, 'back-line', pt))
  }
  els.push(backText(book, until, UNTIL, 'back-line', untilPt, { align: 'left' }))
  els.push(barcode(book, barX, rowTop))
  if (year) els.push(backText(book, { x: barX, y: rowTop + BAR.h, w: BAR.w, h: YEAR_H }, year, 'back-line', PT.year))
  if (madeFits) els.push(backText(book, made, MADE_WITH, 'back-line', PT.made))
  return els
}

const isBackPhoto = (e: Element): boolean => e.type === 'photo' && e.role === 'back-photo'

/** Whether the back cover's fill made this element: a back role, or the tape of a back photo (`<photo id>.tape`). */
export const isBackElement = (e: Element): boolean =>
  (e.type === 'text' && (e.role === 'back-blurb' || e.role === 'back-line'))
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
