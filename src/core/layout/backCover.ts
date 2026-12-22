// The back cover's parts: a blurb, a strip of up to three polaroids, a facts line and a closing row ("Until the next
// trip", a decorative barcode with the year under it, "Made with Travel Book"), built from the trip as ordinary
// elements in the area its design leaves free. Each carries a back role (the photos' tapes an id convention), so a
// part can be found again: to untick it, to move it when the design changes, or to replace it in a refill.
import { isBackElement, isBackPhoto, isBackText } from '../backRoles'
import { autoBackPhoto, collagePhotos, coverHeroId, coverPhotoEls, coverPhotoIds, isCoverPhoto } from '../coverPhotos'
import { WORDS, say, type Said } from '../lang'
import { rendered } from '../language'
import type { MediaItem } from '../media'
import { uid, type BackChoice, type BackPart, type Book, type Box, type CoverChoice, type DoodleEl, type Element, type Stroke, type TextRole } from '../model'
import type { Op } from '../ops'
import { BACK_BAND_FRACTION } from '../paper'
import { PT_TO_MM } from '../style'
import { STYLES, effectiveBack, hash, pickTapeColor, restyleText, roleDefault, sizeFactor, type StyledCover } from '../styles'
import { safeBox } from '../units'
import { coverPhotoEl, evenBox, hasNoPhoto, photoBoxes, rows } from './coverLayout'
import { POLAROID_ASPECT, TAPE_H, estimateTextHeightMm, polaroid, polaroidFit, saidText, tapeFit, text } from './diary'
import { fitWidth } from './specialCommon'
import { bestMoments, tripCounts } from './specialPages'
import { pageSide } from './spreads'

export { isBackElement }
type Side = 'left' | 'right'
type TextEl = Extract<Element, { type: 'text' }>
type PhotoEl = Extract<Element, { type: 'photo' }>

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

/** The least height of a blurb box (mm at scale 1) beside a facts line in a design's own area, and its height with room to spare. */
const BLURB_LEAST = 9
const BLURB_H = 26
/** What the parts but the strip take at scale 1: in a shorter area they are made smaller, down to LEAST_SCALE. */
const PARTS_H = 56
const LEAST_SCALE = 0.7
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

interface Line { box: Box; /** Diary size. */ pt: number }
/** The strip's row: how far down and how tall, its middle, the width of one cell and the greatest width of a polaroid. */
interface Strip { y: number; h: number; cx: number; cw: number; w: number }
/** The places of the back's parts; null where the design has no room for one. The year goes with the barcode. */
interface BackSpots {
  blurb: Line; photos: Strip | null; facts: Line | null; until: Line; barcode: Box; year: Line | null; made: Line | null
}
/** One thing on the back: a part, or the year, which comes and goes with the barcode. */
type Piece = BackPart | 'year'
const partOfPiece = (p: Piece): BackPart => (p === 'year' ? 'barcode' : p)
/** The parts in the order they are made and stacked. */
const ORDER: readonly BackPart[] = ['blurb', 'photos', 'facts', 'until', 'barcode', 'made']

type Words = Record<'blurb' | 'facts' | 'until' | 'made', string>
const saidOf = (book: Book): Record<keyof Words, Said> =>
  ({ blurb: blurbSaid(book), facts: factsSaid(book), until: { key: 'until' }, made: { key: 'madeWith' } })
/** The parts' words as the app writes them in the book's language. */
function appWords(book: Book): Words {
  const s = saidOf(book)
  return { blurb: rendered(book, s.blurb), facts: rendered(book, s.facts), until: rendered(book, s.until), made: rendered(book, s.made) }
}

/** The closing row, its bottom on `s`'s: the barcode (and the year under it) on the right, the texts either side centred on the bars. */
function closingRow(book: Book, s: Box, k: number, words: Words): Pick<BackSpots, 'until' | 'barcode' | 'year' | 'made'> & { rowTop: number } {
  const bar = { w: BAR.w * k, h: BAR.h * k }
  const yearH = book.dateRange ? YEAR_H * k : 0
  const rowTop = s.y + s.h - (bar.h + yearH)
  const barX = s.x + s.w - bar.w
  const leftAvail = Math.max(1, barX - ROW_GAP - s.x)
  const untilPt = Math.min(PT.until * k, fitWidth(words.until, leftAvail, EM))
  const until = { x: s.x, y: rowTop, w: Math.min(leftAvail, widthAt(words.until, untilPt)), h: bar.h }
  const madePt = PT.made * k
  const madeW = widthAt(words.made, madePt)
  const made = { x: s.x + (s.w - madeW) / 2, y: rowTop, w: madeW, h: bar.h }
  const madeFits = made.x >= until.x + until.w + ROW_GAP && made.x + made.w <= barX - ROW_GAP
  return {
    rowTop, until: { box: until, pt: untilPt }, barcode: { x: barX, y: rowTop, ...bar },
    year: yearH ? { box: { x: barX, y: rowTop + bar.h, w: bar.w, h: yearH }, pt: PT.year * k } : null,
    made: madeFits ? { box: made, pt: madePt } : null,
  }
}

const factsPt = (t: string, w: number, k: number): number => Math.min(PT.facts * k, fitWidth(t, w, EM))

/** The strip in a row of `s` as tall as `room` (mm) allows, centred between `top` and `bottom`; null when its polaroids would be too small. */
function stripIn(s: Box, room: number, top: number, bottom: number): Strip | null {
  const cap = Math.max(MIN_CAP, Math.min(MAX_CAP, POLAROID_SHARE * s.w))
  const w = Math.min(cap, (s.w - 2 * STRIP_GAP) / 3, (room - TAPE_ROOM) / ROT_H)
  if (w * POLAROID_ASPECT < MIN_ROW) return null
  const h = TAPE_ROOM + w * ROT_H
  return { y: top + (bottom - top - h) / 2, h, cx: s.x + s.w / 2, cw: Math.min(s.w / 3, w * ROT_W + STRIP_GAP), w }
}
/** The strip's cell for photo `i` of `n`. */
const stripCell = (t: Strip, n: number, i: number): Box => ({ x: t.cx + (i - n / 2) * t.cw, y: t.y, w: t.cw, h: t.h })

/** The largest diary size, from 14k pt down, at which the blurb `t` is at most `maxH` high in a box w wide. */
function blurbPt(t: string, factor: number, w: number, maxH: number, k: number): number {
  let pt = PT.blurb * k
  while (pt > MIN_BLURB_PT && estimateTextHeightMm(t, pt * factor, w) > maxH) pt -= 0.5
  return pt
}
/** The blurb's size and box height in a box w wide with its top at `top`: as large as the room above the row allows. */
function fitBlurb(t: string, factor: number, w: number, top: number, rowTop: number, k: number): { pt: number; h: number } {
  const maxH = Math.max(1, rowTop - GAP - top)
  const pt = blurbPt(t, factor, w, maxH, k)
  return { pt, h: Math.min(estimateTextHeightMm(t, pt * factor, w), maxH) }
}

/** Whether a design leaves the parts only an area of the page: below its photo, on its band or above its picture. */
const hasOwnArea = (c: CoverChoice): boolean => !hasNoPhoto(c.design, 'back') || c.design === 'illustrated'

/** The area `choice` leaves free for the parts, evened about the page's middle so they line up with a centred photo. */
function ownArea(book: Book, choice: CoverChoice, side: Side): Box {
  const s = evenBox(book, safeBox(book, side)), H = book.trim.h
  if (choice.design === 'illustrated') return rows(s, 0, H / 3)
  if (choice.design === 'photo') return rows(s, (1 - BACK_BAND_FRACTION) * H + GAP, H)
  const { from, to } = photoBoxes(book, choice, 'back')
  return rows(s, from, to)
}

/**
 * The places in a design's own area. They depend on the page and the design only, never on how long the words are,
 * so a part that comes back always finds its place free. The strip, where it has room, goes between the facts and
 * the row; without room for one, the facts sit just above the row and the blurb has the rest.
 */
function ownSpots(book: Book, choice: CoverChoice, side: Side, words: Words, factor: number): BackSpots {
  const a = ownArea(book, choice, side)
  const k = Math.max(LEAST_SCALE, Math.min(scaleOf(a), a.h / PARTS_H))
  const { rowTop, ...row } = closingRow(book, a, k, words)
  const factsH = FACTS_H * k, room = rowTop - GAP - a.y
  const underBlurb = a.y + BLURB_H * k + GAP + factsH
  const strip = stripIn(a, rowTop - underBlurb - 2 * GAP, underBlurb, rowTop)
  const factsOn = strip !== null || room >= BLURB_LEAST * k + GAP + factsH
  const blurbH = strip ? BLURB_H * k : Math.max(1, room - (factsOn ? GAP + factsH : 0))
  const blurbW = 0.8 * a.w
  return {
    ...row, photos: strip,
    blurb: { box: { x: a.x + 0.1 * a.w, y: a.y, w: blurbW, h: blurbH }, pt: blurbPt(words.blurb, factor, blurbW, blurbH, k) },
    facts: factsOn ? { box: { x: a.x, y: a.y + blurbH + GAP, w: a.w, h: factsH }, pt: factsPt(words.facts, a.w, k) } : null,
  }
}

/** Where the parts saying `words` go for `choice` on a back page on `side`, top to bottom, all inside the safe box. */
function backSpots(book: Book, choice: CoverChoice, side: Side, words: Words): BackSpots {
  const factor = sizeFactor('back-blurb', STYLES[book.theme].bodyFont)
  if (hasOwnArea(choice)) return ownSpots(book, choice, side, words, factor)
  const s = safeBox(book, side)
  const k = scaleOf(s)
  const { rowTop, ...row } = closingRow(book, s, k, words)
  // The blurb, at 14k pt unless the page is too short for it.
  const blurbTop = s.y + 0.12 * s.h
  const blurbW = 0.8 * s.w
  const { pt, h } = fitBlurb(words.blurb, factor, blurbW, blurbTop, rowTop, k)
  const blurbBottom = blurbTop + h
  // Between the blurb and the row: the facts line a gap above the row if it fits, then the strip centred in what is
  // left above it.
  const factsH = FACTS_H * k
  const space = rowTop - blurbBottom
  const factsOn = !!words.facts && space >= factsH + 2 * GAP
  const factsTop = rowTop - GAP - factsH
  return {
    ...row,
    blurb: { box: { x: s.x + 0.1 * s.w, y: blurbTop, w: blurbW, h }, pt },
    photos: stripIn(s, space - (factsOn ? factsH + GAP : 0) - 2 * GAP, blurbBottom, factsOn ? factsTop : rowTop),
    facts: factsOn ? { box: { x: s.x, y: factsTop, w: s.w, h: factsH }, pt: factsPt(words.facts, s.w, k) } : null,
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Making the parts

/**
 * Bars across a w x h box, their widths fixed by the title so a book keeps its bars. Each bar is inset by
 * its own half-width at both ends, so with its round caps every bar is exactly h long.
 */
function barStrokes(book: Book, { w, h }: Box): Omit<Stroke, 'color'>[] {
  const widths = Array.from({ length: BAR.n }, (_, i) => BAR_WIDTHS[hash(book.title + i) % BAR_WIDTHS.length])
  // Across, the bars sit half the widest bar in from each side so the outer ones stay in the box.
  const pad = Math.max(...widths) / 2
  const step = (w - 2 * pad) / (BAR.n - 1)
  return widths.map((widthMm, i) => {
    const fx = (pad + i * step) / w
    return { width: widthMm / Math.max(w, h), pts: [fx, widthMm / 2 / h, fx, 1 - widthMm / 2 / h] }
  })
}
const barcode = (book: Book, box: Box, color: string): DoodleEl =>
  ({ id: uid(), type: 'doodle', box, rotation: 0, strokes: barStrokes(book, box).map((st) => ({ color, ...st })), role: 'back-barcode' })

/** Whether a design shows a photo of the back's own, beside which the strip starts unticked. */
const showsPhoto = (c: CoverChoice): boolean => !hasNoPhoto(c.design, 'back')

/** The strip's photos: the best moments that are not the front's cover photo or in the back's design, which fills up with other picks. */
function stripPhotos(book: Book, choice: CoverChoice, items: MediaItem[]): MediaItem[] {
  const used = new Set([coverHeroId(book), ...coverPhotoIds(book, 'back')])
  const best = bestMoments(book, items).map((m) => m.item)
  const picks = new Set(book.picks)
  const all = showsPhoto(choice) ? [...new Set([...best, ...items.filter((i) => picks.has(i.id))])] : best
  return all.filter((i) => !used.has(i.id)).slice(0, 3)
}

/** The elements of one part in its place; none when it has no place or nothing to show. */
function makePart(book: Book, choice: CoverChoice, part: BackPart, spots: BackSpots, items: MediaItem[]): Element[] {
  const color = roleDefault(book.theme, choice, 'back-line', 'back').color
  const line = (at: Line, said: Said, role: Extract<TextRole, 'back-blurb' | 'back-line'>, extra: Partial<TextEl> = {}) => [saidText(book, at.box, said, role, at.pt, { color, ...extra })]
  switch (part) {
    case 'blurb': return line(spots.blurb, blurbSaid(book), 'back-blurb')
    case 'photos': {
      const strip = spots.photos, picks = strip ? stripPhotos(book, choice, items) : []
      return picks.flatMap((item, i): Element[] => {
        const [photo, tape] = polaroid(book, stripCell(strip!, picks.length, i), item, strip!.w)
        const tapeId = `${photo.id}.tape`
        return [{ ...photo, role: 'back-photo' }, { ...tape, id: tapeId, color: pickTapeColor(book.theme, tapeId) }]
      })
    }
    case 'facts': return spots.facts && backFacts(book) ? line(spots.facts, factsSaid(book), 'back-line') : []
    case 'until': return line(spots.until, { key: 'until' }, 'back-line', { align: 'left' })
    case 'barcode': {
      const { year } = spots
      const bars = barcode(book, spots.barcode, color)
      return year && book.dateRange ? [bars, text(book, year.box, book.dateRange[0].slice(0, 4), 'back-line', year.pt, { color })] : [bars]
    }
    case 'made': return spots.made ? line(spots.made, { key: 'madeWith' }, 'back-line') : []
  }
}

/** Whether a build or refill makes a part: not one the owner unticked, nor a strip beside the back's own photo unless the owner has it. */
const isWanted = (book: Book, choice: CoverChoice, part: BackPart): boolean =>
  !book.backCover?.off?.includes(part) && (part !== 'photos' || !showsPhoto(choice) || !!book.backCover?.strip)

/** The parts a build or refill puts on a back page on `side`, each in its place. */
export function backElements(book: Book, items: MediaItem[], side: Side): Element[] {
  const choice = effectiveBack(book)
  const spots = backSpots(book, choice, side, appWords(book))
  return ORDER.filter((part) => isWanted(book, choice, part)).flatMap((part) => makePart(book, choice, part, spots, items))
}

// ---------------------------------------------------------------------------------------------------------------
// Finding the parts on a page

const FACTS_EN = /^\d+ (days?|photos?|places?|km)( · \d+ (days?|photos?|places?|km))*$/

/** Which line of the back a text is, by its record or, from before there were any, its English words; null when neither says. */
function pieceOfLine(e: TextEl): Piece | null {
  switch (e.said?.key) {
    case 'facts': return 'facts'
    case 'until': return 'until'
    case 'madeWith': return 'made'
  }
  if (e.text === UNTIL) return 'until'
  if (e.text === MADE_WITH) return 'made'
  if (/^\d{4}$/.test(e.text)) return 'year'
  return FACTS_EN.test(e.text) ? 'facts' : null
}

const middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

/**
 * What each app-made element of the back is. A line whose words were changed and that has no record is taken for the
 * line that is missing and whose place it is nearest to.
 */
function piecesOf(book: Book, els: readonly Element[], side: Side): Map<Element, Piece> {
  const out = new Map<Element, Piece>()
  const unknown: TextEl[] = []
  const strip = new Set(els.filter(isBackPhoto).map((e) => `${e.id}.tape`))
  for (const e of els) {
    if (isBackPhoto(e) || (e.type === 'tape' && strip.has(e.id))) out.set(e, 'photos')
    else if (e.type === 'doodle' && e.role === 'back-barcode') out.set(e, 'barcode')
    else if (isBackText(e)) {
      const piece = e.role === 'back-blurb' ? 'blurb' : pieceOfLine(e)
      if (piece) out.set(e, piece)
      else unknown.push(e)
    }
  }
  if (!unknown.length) return out
  const spots = backSpots(book, effectiveBack(book), side, appWords(book))
  for (const e of unknown) {
    const found = new Set(out.values()), at = middle(e.box)
    const far = (p: 'facts' | 'until' | 'made' | 'year') => { const to = middle(spots[p]!.box); return Math.hypot(to.x - at.x, to.y - at.y) }
    const missing = (['facts', 'until', 'made', 'year'] as const).filter((p) => spots[p] && !found.has(p))
    if (missing.length) out.set(e, missing.reduce((a, p) => (far(p) < far(a) ? p : a)))
  }
  return out
}

/** The words on the page, the owner's included, and the app's for the parts that are not there. */
function pageWords(book: Book, pieces: Map<Element, Piece>): Words {
  const words = appWords(book)
  for (const [e, p] of [...pieces].reverse()) if (e.type === 'text' && p in words) words[p as keyof Words] = e.text
  return words
}

/** `made`, the elements of `part`, put among `els` where a fill would stack them. */
function withPart(els: readonly Element[], pieces: Map<Element, Piece>, part: BackPart, made: Element[]): Element[] {
  const rank = (e: Element) => { const p = pieces.get(e); return p ? ORDER.indexOf(partOfPiece(p)) : isCoverPhoto(e) ? -1 : null }
  const mine = ORDER.indexOf(part)
  let at = -1
  els.forEach((e, i) => { const r = rank(e); if (r !== null && r <= mine) at = i + 1 })
  if (at < 0) at = Math.max(0, els.findIndex((e) => rank(e) !== null))
  return [...els.slice(0, at), ...made, ...els.slice(at)]
}

// ---------------------------------------------------------------------------------------------------------------
// The parts as the owner sees them

/** The book with its back's saved choice changed; one that says nothing is left out altogether. */
export function withBackChoice(b: Book, choice: BackChoice): Book {
  const kept = Object.fromEntries(Object.entries(choice).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as BackChoice
  const { backCover: _old, ...rest } = b
  void _old
  return Object.keys(kept).length ? { ...rest, backCover: kept } : rest
}

const without = (list: readonly BackPart[] | undefined, part: BackPart): BackPart[] => (list ?? []).filter((p) => p !== part)

interface BackPage { i: number; els: Element[]; side: Side; pieces: Map<Element, Piece> }
function backPage(b: Book): BackPage | null {
  const i = b.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return null
  const els = b.pages[i].elements, side = pageSide(i)
  return { i, els, side, pieces: piecesOf(b, els, side) }
}
const withElements = (b: Book, i: number, elements: Element[]): Book => ({ ...b, pages: b.pages.map((p, j) => (j === i ? { ...p, elements } : p)) })

export type BackParts = Record<BackPart, { on: boolean; problem: string | null }>

/** For each part, whether it is on the back page and, when it isn't, why it can't be. */
export function backParts(book: Book, items: MediaItem[]): BackParts {
  const page = backPage(book), choice = effectiveBack(book)
  const on = new Set([...page?.pieces.values() ?? []])
  const spots = backSpots(book, choice, page?.side ?? 'left', page ? pageWords(book, page.pieces) : appWords(book))
  const problem = (part: BackPart): string | null => {
    if ((part === 'facts' && !backFacts(book)) || (part === 'photos' && !stripPhotos(book, choice, items).length)) return 'Nothing to show yet'
    return spots[part] ? null : 'No room with this design'
  }
  return Object.fromEntries(ORDER.map((part) => [part, on.has(part) ? { on: true, problem: null } : { on: false, problem: problem(part) }])) as BackParts
}

/** Take a part off the back, or put it in its usual place; nothing else on the page changes. What is so already returns the same book. */
export const setBackPart = (part: BackPart, on: boolean, items: MediaItem[]): Op => b => {
  const page = backPage(b)
  if (!page) return b
  const now = backParts(b, items)[part]
  if (now.on === on || (on && now.problem)) return b
  const { i, els, side, pieces } = page
  const isPart = (e: Element) => { const p = pieces.get(e); return p !== undefined && partOfPiece(p) === part }
  const saved = b.backCover ?? {}, choice = effectiveBack(b)
  if (!on) {
    const next = withBackChoice(b, { ...saved, off: [...without(saved.off, part), part], taken: without(saved.taken, part), ...(part === 'photos' ? { strip: undefined } : {}) })
    return withElements(next, i, els.filter((e) => !isPart(e)))
  }
  const next = withBackChoice(b, { ...saved, off: without(saved.off, part), taken: without(saved.taken, part), ...(part === 'photos' && showsPhoto(choice) ? { strip: true as const } : {}) })
  // The year may still be there without its bars.
  const made = makePart(b, choice, part, backSpots(b, choice, side, pageWords(b, pieces)), items)
  return withElements(next, i, withPart(els.filter((e) => !isPart(e)), pieces, part, made))
}

// ---------------------------------------------------------------------------------------------------------------
// Another design

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
const sameBox = (a: Box, b: Box) => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h)
const sameColour = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** An app-made text or barcode of the back moved from one style's and cover's colours and fonts to another's; the owner's own stay. */
export function restyleBackElement(e: Element, from: StyledCover, to: StyledCover): Element {
  if (isBackText(e)) return restyleText(e, from, to, 'back')
  if (e.type !== 'doodle' || e.role !== 'back-barcode') return e
  const was = roleDefault(from.style, from.cover, 'back-line', 'back').color, now = roleDefault(to.style, to.cover, 'back-line', 'back').color
  if (sameColour(was, now) || !e.strokes.some((st) => sameColour(st.color, was))) return e
  return { ...e, strokes: e.strokes.map((st) => (sameColour(st.color, was) ? { ...st, color: now } : st)) }
}

/** The bars for a box of another size, each as thick as before; the owner's own strokes just stretch with it. */
function movedBars(book: Book, strokes: Stroke[], from: Box | null, to: Box): Stroke[] {
  const was = from ? barStrokes(book, from) : []
  const own = strokes.length !== was.length || strokes.some((st, i) => !near(st.width, was[i].width) || st.pts.some((v, j) => !near(v, was[i].pts[j])))
  return own ? strokes : barStrokes(book, to).map((st, i) => ({ ...st, color: strokes[i].color }))
}

/** Whether the strip's photos and tapes are as the app makes them, wherever that was: their crop, frame, tilt and tape, in an even row. */
function isAppStrip(book: Book, strip: readonly Element[], expected: number, items: MediaItem[]): boolean {
  const photos = strip.filter(isBackPhoto)
  if (photos.length !== expected) return false
  const centres = photos.map((e) => middle(e.box))
  if (centres.some((c, i) => !near(c.y, centres[0].y) || (i > 1 && !near(c.x - centres[i - 1].x, centres[1].x - centres[0].x)))) return false
  return photos.every((e, i) => {
    const item = items.find((x) => x.id === e.photoId) ?? { id: e.photoId }
    const [made] = polaroid(book, e.box, item, e.box.w)
    const at = tapeFit(centres[i].x, centres[i].y, e.box.w, e.box.h, e.rotation)
    const tape = strip.find((t) => t.id === `${e.id}.tape`)
    return near(e.rotation, made.rotation) && near(e.box.h, e.box.w * POLAROID_ASPECT) && sameBox(e.crop, made.crop) && e.frame === made.frame
      && !e.caption && !e.filter && !e.brighten && !!tape && near(tape.rotation, at.rotation) && sameBox(tape.box, at.box)
  })
}

/** Whether a line still says and looks as the app made it for `cover`. */
function isAppLine(book: Book, e: TextEl, cover: CoverChoice): boolean {
  const { font, color } = roleDefault(book.theme, cover, e.role ?? null, 'back')
  return e.font === font && sameColour(e.color, color) && (e.said ? e.text === rendered(book, e.said) : pieceOfLine(e) !== null)
}

/**
 * The back page, laid out in `old`, with its parts moved to the places the choice of `b` gives them and recoloured,
 * and `photos` (when given) in place of the photos its design showed. Only a part whose place differs moves; wording,
 * fonts, colours and sizes the owner set stay, and so does everything the owner added. An untouched part the design
 * leaves out goes and is noted as taken; one taken earlier comes back when there is a place for it again.
 */
export function relayBack(old: Book, b: Book, photos: Element[] | null, items: MediaItem[]): Book {
  const page = backPage(old)
  if (!page) return b
  const { i, side, pieces } = page
  const from = effectiveBack(old), to = effectiveBack(b)
  const words = pageWords(b, pieces)
  const was = backSpots(b, from, side, words), now = backSpots(b, to, side, words)
  const saved = b.backCover ?? {}
  const taken = new Set(saved.taken)
  let keepStrip = !!saved.strip

  let els = page.els
  if (photos) {
    const at = els.findIndex(isCoverPhoto)
    els = els.filter((e) => !isCoverPhoto(e))
    els.splice(Math.max(0, at), 0, ...photos)
  }

  const strip = els.filter((e) => pieces.get(e) === 'photos')
  if (strip.length) {
    const own = !isAppStrip(b, strip, stripPhotos(old, from, items).length, items)
    if (own && showsPhoto(to)) keepStrip = true
    if (!own && (!now.photos || (showsPhoto(to) && !keepStrip))) { taken.add('photos'); els = els.filter((e) => !strip.includes(e)) }
  }

  const factor = (e: TextEl) => sizeFactor(e.role ?? null, roleDefault(b.theme, from, e.role ?? null, 'back').font)
  const stripIds = strip.filter(isBackPhoto).map((e) => e.id)
  const placed = new Set<Piece>()
  /** The changed element, still known as the piece it is. */
  const keep = (e: Element, piece: Piece): Element[] => { pieces.set(e, piece); return [e] }
  els = els.flatMap((e): Element[] => {
    const piece = pieces.get(e)
    if (!piece) return [e]
    if (piece === 'photos') {
      const a = was.photos, z = now.photos
      if (!z || (a && near(a.y, z.y) && near(a.w, z.w) && near(a.cx, z.cx))) return [e]
      const photo = isBackPhoto(e) ? e : strip.find((p) => `${p.id}.tape` === e.id)!
      const { box, cx, cy } = polaroidFit(stripCell(z, stripIds.length, stripIds.indexOf(photo.id)), photo.rotation, z.w)
      return keep(e.type === 'photo' ? { ...e, box } : { ...e, ...tapeFit(cx, cy, box.w, box.h, photo.rotation) } as Element, piece)
    }
    // A second copy the owner made stays where it is.
    const first = !placed.has(piece)
    placed.add(piece)
    const a = was[piece], z = now[piece]
    let out = e
    if (first && !z && e.type === 'text' && isAppLine(b, e, from) && (!a || !('pt' in a) || near(e.sizePt, a.pt * factor(e)))) { taken.add(partOfPiece(piece)); return [] }
    if (first && z) {
      const box = 'box' in z ? z.box : z, old = a && ('box' in a ? a.box : a)
      if (!old || !sameBox(old, box)) out = out.type === 'doodle' ? { ...out, box, strokes: movedBars(b, out.strokes, old, box) } : { ...out, box }
      if (out.type === 'text' && a && 'pt' in a && 'pt' in z && a.pt !== z.pt && near(out.sizePt, a.pt * factor(out))) out = { ...out, sizePt: z.pt * factor(out) }
    }
    return keep(restyleBackElement(out, { style: b.theme, cover: from }, { style: b.theme, cover: to }), piece)
  })

  let next = withBackChoice(b, { ...saved, strip: keepStrip || undefined })
  next = withElements(next, i, els)
  for (const part of ORDER) {
    if (!taken.has(part) || !now[part] || !isWanted(next, to, part) || els.some((e) => pieces.get(e) === part)) continue
    const made = makePart(next, to, part, now, items)
    if (!made.length) continue
    taken.delete(part)
    els = withPart(els, pieces, part, made)
    for (const e of made) pieces.set(e, part)
  }
  if (els.length === page.els.length && els.every((e, j) => e === page.els[j])) els = page.els
  next = withBackChoice(next, { ...next.backCover, taken: ORDER.filter((p) => taken.has(p)) })
  return els === page.els ? { ...next, pages: b.pages } : withElements(next, i, els)
}

// ---------------------------------------------------------------------------------------------------------------
// Keeping up with the trip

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
  const side = pageSide(i), choice = effectiveBack(after)
  const own = hasOwnArea(choice)
  const s = own ? ownArea(after, choice, side) : safeBox(after, side)
  const k = own ? Math.max(LEAST_SCALE, Math.min(scaleOf(s), s.h / PARTS_H)) : scaleOf(s)
  const rowTop = backSpots(after, choice, side, appWords(after)).barcode.y
  const elements = page.elements.map((e): Element => {
    if (!stale(e)) return e
    const factor = sizeFactor('back-blurb', e.font)
    // In a design's own area the blurb's place has a fixed height, and only its size follows its length.
    const { pt, h } = own ? { pt: blurbPt(now, factor, e.box.w, e.box.h, k), h: e.box.h } : fitBlurb(now, factor, e.box.w, e.box.y, rowTop, k)
    return { ...e, text: now, said, sizePt: pt * factor, box: { ...e.box, h } }
  })
  return withElements(after, i, elements)
}

/** The photos the back's design places, in their boxes: those on the page as the owner left them, and the app's where one is missing. */
function designPhotos(b: Book, choice: CoverChoice, els: readonly PhotoEl[], items: MediaItem[]): PhotoEl[] {
  const { photos } = photoBoxes(b, choice, 'back')
  const heroId = photos.length ? els[0]?.photoId ?? autoBackPhoto(b, items) : null
  if (!heroId) return []
  const ids = choice.design === 'collage' ? collagePhotos(b, { ...choice, photoIds: els.map((e) => e.photoId) }, heroId, items, 'back') : [heroId]
  return ids.map((id, i) => {
    const e = els.find((x) => x.photoId === id)
    return e ? { ...e, box: photos[i], rotation: 0 } : coverPhotoEl(choice.design, id, photos[i], i, 'back')
  })
}

/**
 * Fill the back page from the trip, as one op: what an earlier fill made (back roles, the tapes of the back photos
 * it removes and any back tape left without its photo) goes, and a fresh set of every part the owner has not
 * unticked goes in beneath the owner's elements, which stay as they are. The photos of the back's design stay too.
 * No back page returns the same book.
 */
export const fillBackCover = (items: MediaItem[]): Op => b => {
  const i = b.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return b
  const page = b.pages[i], choice = effectiveBack(b)
  // Back tapes go with their back photos, and so does one whose photo is no longer on the page (the owner deleted
  // it); a tape whose photo stays is kept with it.
  const staying = new Set(page.elements.filter((e) => e.type === 'photo' && !isBackPhoto(e)).map((e) => `${e.id}.tape`))
  const kept = page.elements.filter((e) => (e.type === 'tape' ? !isBackElement(e) || staying.has(e.id) : !isBackElement(e)))
  const own = !!b.backCover?.design
  const photos = own ? designPhotos(b, choice, coverPhotoEls(page), items) : []
  const withPhotos = withElements(b, i, [...photos, ...kept])
  const parts = backElements(withPhotos, items, pageSide(i))
  const filled = withElements(b, i, [...photos, ...parts, ...kept])
  if (!own) return filled
  // What a design leaves out may come back with another; a part with nothing to show was not taken.
  const missing = backParts(filled, items), off = b.backCover?.off ?? []
  const taken = ORDER.filter((p) => !off.includes(p) && !missing[p].on && missing[p].problem !== 'Nothing to show yet')
  return withBackChoice(filled, { ...b.backCover, taken })
}
