// Where the back cover's parts go: the area each design leaves free, and in it a place for the blurb, the strip of up to
// three polaroids, the facts line and the closing row ("Until the next trip", a decorative barcode with the year under
// it, "Made with Travel Book"). Also what the parts say.
import { LANGS, WORDS, say, type Said } from '../lang'
import { rendered } from '../language'
import type { BackChoice, BackLine, BackPart, Book, Box, CoverChoice, CoverDesign, DoodleEl, Element, StyleId } from '../model'
import { BACK_BAND_FRACTION } from '../paper'
import { PT_TO_MM } from '../style'
import { STYLES, roleDefault, sizeFactor } from '../styles'
import { widerBy } from '../textLook'
import { PAGE_PRESETS, near, safeBox, sameBox } from '../units'
import { evenBox, hasNoPhoto, photoBoxes, rows } from './coverLayout'
import { POLAROID_ASPECT, TAPE_H, estimateTextHeightMm } from './diary'
import { fitWidth } from './specialCommon'
import { tripCounts } from './specialPages'

export type Side = 'left' | 'right'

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
export const PARTS_H = 56
export const LEAST_SCALE = 0.7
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
export const BAR = { w: 30, h: 12, n: 28 }
const YEAR_H = 5
/** Gap between the left text and the barcode, and around "Made with Travel Book". */
const ROW_GAP = 2
/** Average glyph width (em) for one-line fitting: generous, as on the special pages. */
const EM = 0.55
/** The same (em) for the blurb, whose lines are counted. */
const BLURB_EM = 0.5
const PT = { blurb: 14, facts: 12, until: 12, year: 9, made: 8 }
const MIN_BLURB_PT = 6
/** "Made with Travel Book" may shrink to this between longer words than it was placed for. */
const MIN_MADE_PT = 5
const FACTS_H = PT.facts * PT_TO_MM * 1.6

/** How much bigger than its base size everything on the back is: the safe box width over 150 mm, from 1 to 1.5. */
export const scaleOf = (s: Box): number => Math.min(1.5, Math.max(1, s.w / 150))

/** Width (mm) one line of `t` takes at diary `pt`, an average glyph being `em` wide: the inverse of fitWidth. */
const widthAt = (t: string, pt: number, em: number): number => (Math.max(1, t.length) * em * pt * PT_TO_MM) / 0.92

export interface Line { box: Box; /** Diary size. */ pt: number }
/** The strip's row: how far down and how tall, its middle, the width of one cell and the greatest width of a polaroid. */
export interface Strip { y: number; h: number; cx: number; cw: number; w: number }
/** The places of the back's parts; null where the design has no room for one. The year goes with the barcode. */
export interface BackSpots {
  blurb: Line; photos: Strip | null; facts: Line | null; until: Line; barcode: Box; year: Line | null; made: Line | null
  /** For "Made with" already on the page when its usual place is too short for the words around it: the middle of what they leave. */
  tightMade: Line | null
}
/** One thing on the back: a part, or the year, which comes and goes with the barcode. */
export type Piece = BackPart | 'year'
export const partOfPiece = (p: Piece): BackPart => (p === 'year' ? 'barcode' : p)
/** The parts in the order they are made and stacked. */
export const ORDER: readonly BackPart[] = ['blurb', 'photos', 'facts', 'until', 'barcode', 'made']

export type Words = Record<BackLine, string>
/** How many times as wide as plain the letters of a line are, when they are (see widerBy). */
export type Wider = Partial<Record<BackLine, number>>
const saidOf = (book: Book): Record<keyof Words, Said> =>
  ({ blurb: blurbSaid(book), facts: factsSaid(book), until: { key: 'until' }, made: { key: 'madeWith' } })
/** The parts' words as the app writes them in the book's language. */
export function appWords(book: Book): Words {
  const s = saidOf(book)
  return { blurb: rendered(book, s.blurb), facts: rendered(book, s.facts), until: rendered(book, s.until), made: rendered(book, s.made) }
}

/** The closing row, its bottom on `s`'s: the barcode (and the year under it) on the right, the texts either side centred on the bars. */
function closingRow(book: Book, s: Box, k: number, words: Words, wider: Wider): Pick<BackSpots, 'until' | 'barcode' | 'year' | 'made' | 'tightMade'> & { rowTop: number } {
  const untilEm = EM * (wider.until ?? 1), madeEm = EM * (wider.made ?? 1)
  const bar = { w: BAR.w * k, h: BAR.h * k }
  const yearH = book.dateRange ? YEAR_H * k : 0
  const rowTop = s.y + s.h - (bar.h + yearH)
  const barX = s.x + s.w - bar.w
  const leftAvail = Math.max(1, barX - ROW_GAP - s.x)
  const untilPt = Math.min(PT.until * k, fitWidth(words.until, leftAvail, untilEm))
  const until = { x: s.x, y: rowTop, w: Math.min(leftAvail, widthAt(words.until, untilPt, untilEm)), h: bar.h }
  const madePt = PT.made * k
  const madeW = widthAt(words.made, madePt, madeEm)
  const made = { x: s.x + (s.w - madeW) / 2, y: rowTop, w: madeW, h: bar.h }
  const madeFits = made.x >= until.x + until.w + ROW_GAP && made.x + made.w <= barX - ROW_GAP
  const gapX = until.x + until.w + ROW_GAP, gapW = barX - ROW_GAP - gapX
  const tightPt = gapW > 0 ? Math.min(madePt, fitWidth(words.made, gapW, madeEm)) : 0
  const tightW = widthAt(words.made, tightPt, madeEm)
  return {
    tightMade: tightPt >= MIN_MADE_PT ? { box: { ...made, x: gapX + (gapW - tightW) / 2, w: tightW }, pt: tightPt } : null,
    rowTop, until: { box: until, pt: untilPt }, barcode: { x: barX, y: rowTop, ...bar },
    year: yearH ? { box: { x: barX, y: rowTop + bar.h, w: bar.w, h: yearH }, pt: PT.year * k } : null,
    made: madeFits ? { box: made, pt: madePt } : null,
  }
}

const factsPt = (t: string, w: number, k: number, wider = 1): number => Math.min(PT.facts * k, fitWidth(t, w, EM * wider))

/** The strip in a row of `s` as tall as `room` (mm) allows, centred between `top` and `bottom`; null when its polaroids would be too small. */
function stripIn(s: Box, room: number, top: number, bottom: number): Strip | null {
  const cap = Math.max(MIN_CAP, Math.min(MAX_CAP, POLAROID_SHARE * s.w))
  const w = Math.min(cap, (s.w - 2 * STRIP_GAP) / 3, (room - TAPE_ROOM) / ROT_H)
  if (w * POLAROID_ASPECT < MIN_ROW) return null
  const h = TAPE_ROOM + w * ROT_H
  return { y: top + (bottom - top - h) / 2, h, cx: s.x + s.w / 2, cw: Math.min(s.w / 3, w * ROT_W + STRIP_GAP), w }
}
/** The strip's cell for photo `i` of `n`. */
export const stripCell = (t: Strip, n: number, i: number): Box => ({ x: t.cx + (i - n / 2) * t.cw, y: t.y, w: t.cw, h: t.h })

/** The largest diary size, from 14k pt down, at which the blurb `t` is at most `maxH` high in a box w wide, its letters `wider` times as wide as usual. */
export function blurbPt(t: string, factor: number, w: number, maxH: number, k: number, wider = 1): number {
  let pt = PT.blurb * k
  while (pt > MIN_BLURB_PT && estimateTextHeightMm(t, pt * factor, w, BLURB_EM * wider) > maxH) pt -= 0.5
  return pt
}
/** The blurb's size and box height in a box w wide with its top at `top`: as large as the room above the row allows. */
export function fitBlurb(t: string, factor: number, w: number, top: number, rowTop: number, k: number, wider = 1): { pt: number; h: number } {
  const maxH = Math.max(1, rowTop - GAP - top)
  const pt = blurbPt(t, factor, w, maxH, k, wider)
  return { pt, h: Math.min(estimateTextHeightMm(t, pt * factor, w, BLURB_EM * wider), maxH) }
}

/** Whether a design leaves the parts only an area of the page: below its photo, on its band or above its picture. */
export const hasOwnArea = (c: CoverChoice): boolean => !hasNoPhoto(c.design, 'back') || c.design === 'illustrated'

/** The area `choice` leaves free for the parts, evened about the page's middle so they line up with a centred photo. */
export function ownArea(book: Book, choice: CoverChoice, side: Side): Box {
  const s = evenBox(book, safeBox(book, side)), H = book.trim.h
  if (choice.design === 'illustrated') return rows(s, 0, H / 3)
  if (choice.design === 'photo') return rows(s, (1 - BACK_BAND_FRACTION) * H + GAP, H)
  const { from, to } = photoBoxes(book, choice, 'back')
  return rows(s, from, to)
}

/**
 * The places in a design's own area. They depend on the page and the design only, never on how long the words are,
 * so a part that comes back always finds its place free. As on a whole page the facts sit just above the row, and the
 * strip, where it has room, goes between the blurb and the facts; without room for one the blurb has the rest.
 */
function ownSpots(book: Book, choice: CoverChoice, side: Side, words: Words, factor: number, wider: Wider): BackSpots {
  const a = ownArea(book, choice, side)
  const k = Math.max(LEAST_SCALE, Math.min(scaleOf(a), a.h / PARTS_H))
  const { rowTop, ...row } = closingRow(book, a, k, words, wider)
  const factsH = FACTS_H * k, room = rowTop - GAP - a.y
  const factsTop = rowTop - GAP - factsH
  const stripRoom = factsTop - (a.y + BLURB_H * k) - 2 * GAP
  // Half of what the strip leaves over goes to the blurb, which so stands clear of the photo.
  const most = stripIn(a, stripRoom, 0, 0)
  const blurbTall = BLURB_H * k + (most ? (stripRoom - most.h) / 2 : 0)
  const strip = most && stripIn(a, stripRoom, a.y + blurbTall, factsTop)
  const factsOn = strip !== null || room >= BLURB_LEAST * k + GAP + factsH
  const blurbH = strip ? blurbTall : Math.max(1, room - (factsOn ? GAP + factsH : 0))
  const blurbW = 0.8 * a.w
  return {
    ...row, photos: strip,
    blurb: { box: { x: a.x + 0.1 * a.w, y: a.y, w: blurbW, h: blurbH }, pt: blurbPt(words.blurb, factor, blurbW, blurbH, k, wider.blurb) },
    facts: factsOn ? { box: { x: a.x, y: factsTop, w: a.w, h: factsH }, pt: factsPt(words.facts, a.w, k, wider.facts) } : null,
  }
}

const blurbFactor = (style: StyleId): number => sizeFactor('back-blurb', STYLES[style].bodyFont)

/** Where the parts saying `words`, some in `wider` letters, go for `choice` on a back page on `side`, top to bottom, all inside the safe box. */
export function backSpots(book: Book, choice: CoverChoice, side: Side, words: Words, factor = blurbFactor(book.theme), wider: Wider = {}): BackSpots {
  if (hasOwnArea(choice)) return ownSpots(book, choice, side, words, factor, wider)
  const s = safeBox(book, side)
  const k = scaleOf(s)
  const { rowTop, ...row } = closingRow(book, s, k, words, wider)
  // The blurb, at 14k pt unless the page is too short for it.
  const blurbTop = s.y + 0.12 * s.h
  const blurbW = 0.8 * s.w
  const { pt, h } = fitBlurb(words.blurb, factor, blurbW, blurbTop, rowTop, k, wider.blurb)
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
    facts: factsOn ? { box: { x: s.x, y: factsTop, w: s.w, h: factsH }, pt: factsPt(words.facts, s.w, k, wider.facts) } : null,
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Knowing the app's own places

/** The place of a piece; for "Made with" the tight one when it has no usual one. */
export const spotOf = (spots: BackSpots, piece: Exclude<Piece, 'photos'>): { box: Box; pt?: number } | null =>
  (piece === 'barcode' ? { box: spots.barcode } : piece === 'made' ? spots.made ?? spots.tightMade : spots[piece])

/** One design for each of the different areas (a collage has the split's). */
export const AREAS: readonly CoverDesign[] = ['kraft', 'photo', 'illustrated', 'split', 'framed', 'window']
const STYLE_IDS = Object.keys(STYLES) as StyleId[]
/** How much bigger than Diary's the blurb is in each of the styles. */
export const BODY_FACTORS: readonly number[] = [...new Set(STYLE_IDS.map(blurbFactor))]
/** Texts of one line and more, for a blurb of any height. */
export const LINES: readonly string[] = Array.from({ length: 12 }, (_, i) => Array<string>(i + 1).fill('x').join('\n'))
export const otherSide = (side: Side): Side => (side === 'left' ? 'right' : 'left')

/** What the app says, or said, in a line in any language: by its own record and by the trip as it is now. */
export function appTexts(book: Book, line: BackLine, said: Said | undefined): string[] {
  const now = saidOf(book)[line]
  return [...new Set((said ? [said, now] : [now]).flatMap((s) => LANGS.map((l) => say(l, s))))]
}

/**
 * Whether a line, the year or the barcode is still where and as big as the app put it, in any design, language or
 * style, or where it `laid` the owner's words: its size over the diary size of that place, or null when the owner
 * moved, turned or resized it. `pages` are the book with each page it may have been laid out for. The first of them, the
 * design `first` and the page's side are the likeliest. With `anySize` only the place counts, not the size of the letters.
 * A bold line may have been placed plain or bold; one made plain since it was placed bold is known by `laid`.
 */
export function appFactor(pages: readonly Book[], e: Extract<Element, { type: 'text' }> | DoodleEl, piece: Exclude<Piece, 'photos'>, first: CoverChoice, side: Side, laid: BackChoice['laid'], anySize = false): number | null {
  if (!near(e.rotation, 0)) return null
  const [book] = pages
  const factors = [1]
  if (e.type === 'text') {
    // A font the owner chose keeps the size the line had in whichever style it was chosen, until a crew change fits the blurb to it.
    const usual = (style: StyleId) => roleDefault(style, first, e.role ?? null, 'back').font
    const fonts = e.font === usual(book.theme) ? [e.font] : [...new Set([...STYLE_IDS.map(usual), e.font])]
    factors.splice(0, 1, ...fonts.map((f) => sizeFactor(e.role ?? null, f)))
  }
  const match = (at: { box: Box; pt?: number } | null | undefined): number | undefined =>
    (at && sameBox(at.box, e.box) ? factors.find((f) => e.type !== 'text' || anySize || at.pt === undefined || near(e.sizePt, at.pt * f)) : undefined)

  const line = piece === 'barcode' || piece === 'year' ? null : piece
  const noted = line && match(laid?.[line])
  if (noted) return noted
  const says = line && e.type === 'text' ? [...new Set([e.text, ...appTexts(book, line, e.said)])] : ['']
  // Every line has its place whatever the others say, so they are left out here.
  const words = (t: string): Words => ({ blurb: '', facts: '-', until: '', made: '', ...(line ? { [line]: t } : {}) })
  const widths: Wider[] = e.type === 'text' && line && widerBy(e) !== 1 ? [{}, { [line]: widerBy(e) }] : [{}]
  const blurbFactors = new Set([blurbFactor(book.theme), ...BODY_FACTORS, ...(e.type === 'text' ? [sizeFactor('back-blurb', e.font)] : [])])
  for (const page of pages) for (const s of [side, otherSide(side)]) for (const choice of [first, ...AREAS.map((design) => ({ design }))]) {
    if (piece !== 'blurb') {
      for (const t of says) for (const w of widths) { const f = match(spotOf(backSpots(page, choice, s, words(t), undefined, w), piece)); if (f) return f }
      continue
    }
    const { box } = backSpots(page, choice, s, words('')).blurb
    if (!near(box.x, e.box.x) || !near(box.y, e.box.y) || !near(box.w, e.box.w)) continue
    // A re-worded blurb may have its height from words the trip no longer gives, so on a whole page any number of lines
    // will do. In a design's own area only the size tells, which the owner may have chosen.
    for (const t of hasOwnArea(choice) ? says : [...says, ...LINES]) for (const b of blurbFactors) for (const w of widths) { const f = match(backSpots(page, choice, s, words(t), b, w).blurb); if (f) return f }
  }
  return null
}

/**
 * The page a back that follows the front was laid out for, worked out from the barcode in its corner, for books from
 * before the back noted it: one on which the blurb and all the lines but one at most are in the app's places. Undefined when
 * there is none, as when the owner moved them.
 */
export function guessedPage(book: Book, lines: ReadonlyMap<Element, Exclude<Piece, 'photos'>>, side: Side): Book | undefined {
  const all = [...lines].filter((l): l is [Extract<Element, { type: 'text' }> | DoodleEl, Exclude<Piece, 'photos'>] => l[0].type === 'text' || l[0].type === 'doodle')
  const bars = all.find(([, p]) => p === 'barcode')?.[0].box, blurb = all.find(([, p]) => p === 'blurb')?.[0]
  if (!bars || !blurb) return undefined
  const foot = bars.y + bars.h + (book.dateRange ? (YEAR_H * bars.w) / BAR.w : 0)
  const mm = (v: number) => +v.toFixed(6)
  const lefts = new Set([book.gutterSafe, ...all.filter(([, p]) => p === 'until' || p === 'facts').map(([e]) => mm(e.box.x))])
  for (const trim of [book.trim, ...Object.values(PAGE_PRESETS)]) {
    const safe = mm(trim.h - foot), right = mm(trim.w - bars.x - bars.w)
    if (safe < 0 || right < 0) continue
    for (const s of [side, otherSide(side)]) for (const gutterSafe of s === 'left' ? [right] : near(right, safe) ? lefts : []) {
      const page: Book = { ...book, trim: { ...book.trim, w: trim.w, h: trim.h }, safe, gutterSafe }
      const is = ([e, p]: (typeof all)[number]) => appFactor([page], e, p, { design: 'kraft' }, s, undefined, true) !== null
      if (is([blurb, 'blurb']) && all.filter((l) => !is(l)).length <= 1) return page
    }
  }
  return undefined
}
