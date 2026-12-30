// The covers' geometry: the photos a design places on the front or the back, and on the front also the title, the
// dates, the lines an export adds and the app's corner stickers, and the cover page a build makes from them.
// (The back's words are in backPlaces.ts.)
import type { MediaItem } from '../media'
import { uid, type Book, type Box, type CoverChoice, type CoverDesign, type Element, type FontId, type FrameId, type Page, type StyleId, type TitlePlace } from '../model'
import { paperOf } from '../ops'
import { graphemes, wideEm } from '../graphemes'
import { rendered } from '../language'
import type { Said } from '../lang'
import { BAND_FRACTION } from '../paper'
import { isColourDesign } from '../coverColour'
import { CLOTH_COLOURS, LINE_HEIGHT, PT_TO_MM } from '../style'
import { FONT_SCALE, STYLES, coverPaper, patternOf, sizeFactor } from '../styles'
import { widerBy } from '../textLook'
import { near, safeBox, sameBox } from '../units'
import { estimateTextHeightMm, polaroid, saidText, text } from './diary'

type PhotoEl = Extract<Element, { type: 'photo' }>
/** The two covers, which share the designs. */
export type CoverSide = 'front' | 'back'
type StickerEl = Extract<Element, { type: 'sticker' }>
type TapeEl = Extract<Element, { type: 'tape' }>
/** What a cover needs of a photo: its id, and its size when known (for a polaroid's centre-square crop). */
type CoverPhoto = Pick<MediaItem, 'id'> & Partial<Pick<MediaItem, 'width' | 'height' | 'orientation'>>

/** Size of the cover's corner stickers, and their inset from the safe box's corners (mm). */
export const COVER_STICKER_MM = 18
export const COVER_STICKER_MARGIN_MM = 3

// ---- Title places --------------------------------------------------------------------------------

const TOP: readonly TitlePlace[] = ['top']
const ENDS: readonly TitlePlace[] = ['top', 'bottom']
const ALL: readonly TitlePlace[] = ['top', 'middle', 'bottom']

/** The places a design can put its title, top to bottom. */
export function titlePlaces(design: CoverDesign): readonly TitlePlace[] {
  switch (design) {
    case 'illustrated': return TOP
    case 'photo': case 'plain': case 'pattern': return ALL
    default: return ENDS
  }
}

const usualPlace = (design: CoverDesign): TitlePlace =>
  !isColourDesign(design) ? 'top' : design === 'plain' || design === 'pattern' ? 'middle' : 'bottom'

/** Where a cover's title is: the owner's choice when the design has that place, else the design's usual one. */
export const titleAtOf = (choice: CoverChoice): TitlePlace =>
  choice.titleAt && titlePlaces(choice.design).includes(choice.titleAt) ? choice.titleAt : usualPlace(choice.design)

// ---- The designs' photos -------------------------------------------------------------------------

/** Whether a design shows the cover photo as a polaroid with tape on it. */
export const hasPolaroid = (design: CoverDesign): boolean => design === 'kraft' || design === 'cloth' || design === 'illustrated'
/** Whether a design shows no photo at all. Only the front has the polaroid of the designs with one. */
export const hasNoPhoto = (design: CoverDesign, side: CoverSide = 'front'): boolean =>
  design === 'plain' || design === 'pattern' || (side === 'back' && hasPolaroid(design))
/** The frame of the photos a colour design places. */
const coverFrame = (design: CoverDesign): FrameId => (design === 'window' ? 'round' : 'none')

/** How many photos a collage has: the owner's number, else three, and never more than the book has. */
export const collageCount = (book: Book, choice: CoverChoice): 2 | 3 | 4 =>
  Math.max(2, Math.min(choice.photoCount ?? 3, book.photos.length)) as 2 | 3 | 4

/** The photos' sizes: the share of the trim height that Colour and photo and Photo collage fill, a framed photo's shares and a round one's width. */
const SIZES: Record<CoverSide, { share: number; framed: { w: number; h: number }; round: (trim: Book['trim']) => number }> = {
  front: { share: 0.62, framed: { w: 0.76, h: 0.58 }, round: ({ w, h }) => Math.min(0.66 * w, 0.56 * h) },
  back: { share: 0.5, framed: { w: 0.76, h: 0.42 }, round: ({ w, h }) => 0.44 * Math.min(w, h) },
}
const COLLAGE_GAP = 3
/** The share of a collage of three its wide photo takes: more than half, as a wide photo loses most of its top and foot. */
const WIDE_SHARE = 0.58
/** Least colour outside a framed or round photo, as a share of the trim height. */
const EDGE_SHARE = 0.08
/** Least dark band (mm) above and below the words of a photo cover. */
const BAND_INSET = 3
/** Gap (mm) between the photos and the words. */
const TEXT_GAP = 4

/** A box on the trim, run out by the bleed on every trim edge it touches. */
function toBleed(b: Box, { trim, bleed }: Book): Box {
  const l = b.x < 1e-6 ? bleed : 0, t = b.y < 1e-6 ? bleed : 0
  const r = b.x + b.w > trim.w - 1e-6 ? bleed : 0, d = b.y + b.h > trim.h - 1e-6 ? bleed : 0
  return { x: b.x - l, y: b.y - t, w: b.w + l + r, h: b.h + t + d }
}

/** A collage's cells over `a`: two side by side, one wide above two, or two by two. */
function collageCells(n: 2 | 3 | 4, a: Box): Box[] {
  const w = (a.w - COLLAGE_GAP) / 2, x2 = a.x + w + COLLAGE_GAP
  if (n === 2) return [{ ...a, w }, { ...a, x: x2, w }]
  const top = (a.h - COLLAGE_GAP) * (n === 3 ? WIDE_SHARE : 0.5), y2 = a.y + top + COLLAGE_GAP, h = a.y + a.h - y2
  const low = [{ x: a.x, y: y2, w, h }, { x: x2, y: y2, w, h }]
  return n === 3 ? [{ ...a, h: top }, ...low] : [{ x: a.x, y: a.y, w, h: top }, { x: x2, y: a.y, w, h: top }, ...low]
}

/**
 * The photo boxes of a colour design, and the strip of the trim (top and bottom, mm) they leave for the words. The
 * back's photos are always at the top. `textH`: the height of words that share a tall page's spare room with the photo.
 */
export function photoBoxes(book: Book, choice: CoverChoice, side: CoverSide, textH = Infinity): { photos: Box[]; from: number; to: number } {
  const { w: W, h: H } = book.trim
  const sizes = SIZES[side]
  const below = side === 'back' || titleAtOf(choice) === 'bottom'
  const strip = (top: number, h: number) => (below ? { from: top + h + TEXT_GAP, to: H } : { from: 0, to: top - TEXT_GAP })
  if (choice.design === 'split' || choice.design === 'collage') {
    const h = sizes.share * H
    const area = { x: 0, y: below ? 0 : H - h, w: W, h }
    const cells = choice.design === 'split' ? [area] : collageCells(collageCount(book, choice), area)
    return { photos: cells.map((c) => toBleed(c, book)), ...strip(area.y, h) }
  }
  if (choice.design !== 'framed' && choice.design !== 'window') return { photos: [], from: 0, to: H }
  const d = sizes.round(book.trim)
  const { w, h } = choice.design === 'framed' ? { w: sizes.framed.w * W, h: sizes.framed.h * H } : { w: d, h: d }
  // The colour left over on a tall page is shared out above the photo, between it and the words, and below them.
  const edge = Math.max(EDGE_SHARE * H, (H - h - textH) / 3)
  const y = below ? edge : H - edge - h
  return { photos: [{ x: (W - w) / 2, y, w, h }], ...strip(y, h) }
}

// ---- Where everything goes -----------------------------------------------------------------------

interface CoverSpots {
  title: Box
  dates: Box
  /** The lines an export may add: a friend's name on a personal copy, and which volume this is. */
  copyName: Box
  volume: Box
  /** The polaroid of the designs that have one: the cell it is fitted in, and its greatest width. */
  hero: { cell: Box; maxW: number } | null
  /** A colour design's photos, the cover photo first. */
  photos: Box[]
}

/** One line's drawn height at `pt` (both renderers centre a LINE_HEIGHT-em line in its box). */
const lineMm = (pt: number) => pt * PT_TO_MM * LINE_HEIGHT

/** How much bigger the title is on a cover with nothing else on it. */
const ALONE = 1.4
/** The dates grow by this share of what the title does, so that a long title still leads. */
const DATES_GROWTH = 0.25
const datesScale = (scale: number): number => 1 + DATES_GROWTH * (scale - 1)
/** The share of the room beside a photo that the words fill at the most when they are made bigger. */
const WORDS_SHARE = 0.9
/** How many times its usual size the title is, and the dates with it: bigger alone, and beside a photo as far as a tall page has room. */
function textScale(book: Book, choice: CoverChoice, hasDates: boolean): number {
  if (hasNoPhoto(choice.design)) return ALONE
  if (!isColourDesign(choice.design)) return 1
  const s = safeBox(book, 'right'), { from, to } = photoBoxes(book, choice, 'front'), h = textHeights(s.h, hasDates)
  return Math.min(ALONE, Math.max(1, (WORDS_SHARE * rows(s, from, to).h - h.all) / (h.title + DATES_GROWTH * h.dates) + 1))
}

/** The heights of the title, the dates (the title `scale` times its usual) and the two lines an export may add, at their full size. */
function textHeights(sh: number, hasDates: boolean, scale = 1) {
  const title = scale * Math.min(30, sh * 0.16), dates = hasDates ? datesScale(scale) * Math.min(12, sh * 0.07) : 0
  const copyName = Math.min(9, sh * 0.06), volume = Math.min(7, sh * 0.045)
  return { title, dates, copyName, volume, all: title + dates + copyName + volume }
}

/**
 * The title, the dates and the two export lines under each other in `area`, made smaller together when it is too
 * short for them. `middle` centres the title and the dates, which are all that most copies show, as far as the two
 * lines still fit below.
 */
function textBlock(area: Box, sh: number, hasDates: boolean, at: TitlePlace, scale = 1): Pick<CoverSpots, 'title' | 'dates' | 'copyName' | 'volume'> {
  const h = textHeights(sh, hasDates, scale)
  const k = h.all > 0 ? Math.min(1, area.h / h.all) : 1
  const spare = area.h - k * h.all
  let y = area.y + (at === 'top' ? 0 : at === 'bottom' ? spare : Math.min(spare, (area.h - k * (h.title + h.dates)) / 2))
  const row = (height: number): Box => { const b = { x: area.x, y, w: area.w, h: k * height }; y += b.h; return b }
  return { title: row(h.title), dates: row(h.dates), copyName: row(h.copyName), volume: row(h.volume) }
}

/** The part of `s` between `from` and `to` (page heights). */
export function rows(s: Box, from: number, to: number): Box {
  const y = Math.min(Math.max(s.y, from), s.y + s.h)
  return { ...s, y, h: Math.max(0, Math.min(s.y + s.h, to) - y) }
}

/** The safe box made even about the page's middle, so words sit centred under a centred photo; the safe box itself on a page too narrow. */
export function evenBox(book: Book, s: Box): Box {
  const m = Math.max(book.safe, book.gutterSafe), w = book.trim.w - 2 * m
  return w >= 0.6 * s.w ? { ...s, x: m, w } : s
}

/** Where the old designs put things with the title at the top: exactly as before the other places existed. */
function oldTopSpots(book: Book, design: CoverDesign, hasDates: boolean): CoverSpots {
  const s = safeBox(book, 'right')
  const titleH = Math.min(30, s.h * 0.16)
  const dh = hasDates ? Math.min(12, s.h * 0.07) : 0
  const block = titleH + dh
  // The block's top: kraft just below the edge; cloth near the top; photo centred in the band; illustrated centred in the top third.
  let y = s.y + 2
  if (design === 'cloth') y = s.y + Math.max(2, s.h * 0.06)
  else if (design === 'photo' || design === 'illustrated') {
    const bottom = Math.max(s.y + block, Math.min(s.y + s.h, book.trim.h * (design === 'photo' ? BAND_FRACTION : 1 / 3)) - 2)
    y = s.y + Math.max(0, (bottom - s.y - block) / 2)
  }
  const title = { x: s.x, y, w: s.w, h: titleH }
  const dates = { x: s.x, y: y + titleH, w: s.w, h: Math.min(12, s.h * 0.07) }
  const top = y + block
  const volume = { x: s.x, y: top, w: s.w, h: lineMm(Math.min(16, Math.max(9, Math.min(48, titleH * 2.2) * 0.4))) }
  if (design === 'photo') {
    // The name goes under the words, at most 10 mm, ending 1 mm above the band's foot; on a page too short, one 7 pt line there.
    const bottom = Math.min(top + 10, BAND_FRACTION * book.trim.h - 1)
    const h = bottom - top < lineMm(7) ? lineMm(7) : bottom - top
    return { title, dates, copyName: { x: s.x, y: bottom - h, w: s.w, h }, volume, hero: null, photos: [] }
  }
  const gap = design === 'kraft' ? 2 : 4
  const cell = { x: s.x, y: top + gap, w: s.w, h: s.y + s.h - top - gap }
  return { title, dates, copyName: betweenStickers(s), volume, hero: { cell, maxW: heroMaxW(design) }, photos: [] }
}

const heroMaxW = (design: CoverDesign): number => (design === 'kraft' ? Infinity : design === 'cloth' ? 70 : 60)

/** A line between the two bottom corner stickers, centred on them; on a narrow cover, a full-width line just above them. */
function betweenStickers(s: Box): Box {
  const st = COVER_STICKER_MM, m = COVER_STICKER_MARGIN_MM, h = 12
  const x = s.x + m + st + 2, w = s.x + s.w - m - st - 2 - x
  if (w < 40) return { x: s.x, y: s.y + s.h - m - st - h, w: s.w, h }
  return { x, y: s.y + s.h - m - st / 2 - h / 2, w, h }
}

/** Where a cover puts the title, the dates, the lines an export may add and its photos. */
export function coverSpots(book: Book, choice: CoverChoice, hasDates: boolean): CoverSpots {
  const { design } = choice
  const at = titleAtOf(choice)
  const s = safeBox(book, 'right')
  const H = book.trim.h
  if (isColourDesign(design)) {
    const even = evenBox(book, s)
    if (hasNoPhoto(design)) {
      const inset = 0.05 * s.h
      return { ...textBlock(rows(even, s.y + inset, s.y + s.h - inset), s.h, hasDates, at, ALONE), hero: null, photos: [] }
    }
    const scale = textScale(book, choice, hasDates)
    const { photos, from, to } = photoBoxes(book, choice, 'front', textHeights(s.h, hasDates, scale).all)
    return { ...textBlock(rows(even, from, to), s.h, hasDates, 'middle', scale), hero: null, photos }
  }
  if (at === 'top') return oldTopSpots(book, design, hasDates)
  if (design === 'photo') {
    const top = at === 'bottom' ? (1 - BAND_FRACTION) * H : ((1 - BAND_FRACTION) / 2) * H
    return { ...textBlock(rows(s, top + BAND_INSET, top + BAND_FRACTION * H - BAND_INSET), s.h, hasDates, 'middle'), hero: null, photos: [] }
  }
  const block = textBlock(s, s.h, hasDates, 'bottom')
  return { ...block, hero: { cell: { ...s, h: Math.max(0, block.title.y - 2 - s.y) }, maxW: heroMaxW(design) }, photos: [] }
}

// ---- Text sizes ----------------------------------------------------------------------------------

/** Average glyph width (em) the title is fitted with: the special pages' generous value, in Diary's font size. */
const EM = 0.55
/** The tallest a style's font is drawn for its Diary size. */
const TALLEST = Math.max(...Object.values(FONT_SCALE))
const MIN_PT = 4

/** The share of its box a text of more lines than one may fill, so that the next line stands apart from it. */
const LINES_SHARE = 0.9
/** The diary pt at which `t`, its letters `wider` times as wide as usual, fits `box` with no word broken: as large as its lines allow, at most `max`. */
function fitPt(t: string, box: Box, max: number, wider: number): number {
  const longest = longestWord(t), em = EM * wider
  const fits = (pt: number) => {
    const lines = estimateTextHeightMm(t, pt, box.w, em) / estimateTextHeightMm('x', pt, box.w, em)
    return longest * em * pt * PT_TO_MM <= box.w && lines * TALLEST * lineMm(pt) <= (lines > 1.5 ? LINES_SHARE : 1) * box.h + 1e-9
  }
  let pt = max
  while (pt > MIN_PT && !fits(pt)) pt = Math.max(MIN_PT, pt - 0.5)
  return pt
}
const longestWord = (t: string): number => Math.max(1, ...t.split(/\s+/).map((w) => w.length))

/** The widths (em, at its Diary size) of the usual small letters in a style's title font, then of f r t, i j l and stops, m w, capitals, M W and figures. */
const DRAWN_EM: Record<StyleId, readonly [small: number, frt: number, thin: number, mw: number, capital: number, MW: number, figure: number]> = {
  diary: [0.37, 0.33, 0.19, 0.56, 0.49, 0.72, 0.45],
  scrapbook: [0.4, 0.33, 0.31, 0.62, 0.4, 0.59, 0.38],
  minimal: [0.43, 0.3, 0.23, 0.66, 0.51, 0.67, 0.38],
  vintage: [0.47, 0.42, 0.41, 0.54, 0.47, 0.53, 0.46],
}
const SPACE_EM = 0.23
/** How far a line may be from what those give: a little narrower, a little wider. */
const DRAWN_SPREAD = [0.93, 1, 1.07]
/** A last line shorter than this share of the longest looks left behind. */
const SHORT_LINE = 0.4

/** About how wide (em) a word of a title is drawn in a style. */
function wordEm(word: string, style: StyleId): number {
  const [small, frt, thin, mw, capital, MW, figure] = DRAWN_EM[style]
  return [...word].reduce((sum, ch) => sum + (/[\p{Mn}\p{Cf}]/u.test(ch) ? 0 : /[frt]/.test(ch) ? frt : /[ijl.,;:·'’!()]/.test(ch) ? thin : /[mw]/.test(ch) ? mw
    : /[MW]/.test(ch) ? MW : /\p{Lu}/u.test(ch) ? capital : /\d/.test(ch) ? figure : small), 0)
}

/** The lines words of these widths make in `width`: how many, and the last one's share of the longest. */
function lineShape(words: readonly number[], width: number): { count: number; last: number } {
  const lines: number[] = []
  for (const w of words) {
    const line = lines.at(-1)
    if (line !== undefined && line + SPACE_EM + w <= width) lines[lines.length - 1] = line + SPACE_EM + w
    else lines.push(w)
  }
  return { count: lines.length, last: lines.length ? lines.at(-1)! / Math.max(...lines) : 1 }
}

/**
 * A new design's title box for `t` at diary `pt` in `style`: `box`, or a narrower one about the same middle when that spares the
 * title a short last line and gives it no line more than there is room for. `wider`: how many times as wide as usual its letters are.
 */
function balancedBox(t: string, box: Box, pt: number, style: StyleId, wider: number): Box {
  // Other scripts are drawn in another font, whose widths these are not.
  if (/(?!\p{Script=Latin})\p{L}/u.test(t)) return box
  const em = pt * PT_TO_MM * wider
  const most = Math.max(1, Math.floor((LINES_SHARE * box.h) / (TALLEST * lineMm(pt)) + 1e-9))
  const words = t.split(/\s+/).filter(Boolean).map((w) => wordEm(w, style))
  const shapes = (w: number) => DRAWN_SPREAD.map((x) => lineShape(words, w / (em * x)))
  const isGood = (w: number) => shapes(w).every(({ count, last }) => count <= most && last >= SHORT_LINE)
  if (shapes(box.w).every(({ last }) => last >= SHORT_LINE)) return box
  const good: number[] = []
  for (let w = box.w - 1; w >= longestWord(t) * EM * em; w--) if (isGood(w)) good.push(w)
  if (!good.length) return box
  // The middle one, so that the lines break there in a title drawn a little wider or narrower as well.
  const w = good[Math.floor(good.length / 2)]
  return { ...box, x: box.x + (box.w - w) / 2, w }
}

/** Whether `box` may be one balancedBox made narrower from `full`: about the same middle, by whole millimetres. */
export function isNarrowed(box: Box, full: Box): boolean {
  const by = full.w - box.w
  return by > 0.5 && near(by, Math.round(by)) && sameBox({ ...full, x: full.x + by / 2, w: box.w }, box)
}

/** The diary size of the title or the dates before any fitting. */
const fullPt = (box: Box, role: 'title' | 'dates', scale: number): number =>
  (role === 'title' ? Math.min(scale * 48, box.h * 2.2) : Math.min(datesScale(scale) * 24, box.h * 2))

/**
 * The diary size the app gives a cover's title or dates saying `t`. The old designs with the title at the top never
 * shrink a long one, as they always were; everywhere else it fits its box, in the style's font or in `font`, the owner's, and `bold` or not.
 */
export function coverTextPt(book: Book, choice: CoverChoice, hasDates: boolean, role: 'title' | 'dates', t: string, font: FontId = STYLES[book.theme].headingFont, bold?: true): number {
  const box = coverSpots(book, choice, hasDates)[role]
  const full = fullPt(box, role, textScale(book, choice, hasDates))
  // A font of the owner's is drawn at the style's size, which makes it look bigger or smaller than the style's.
  const looks = sizeFactor(role, STYLES[book.theme].headingFont) / sizeFactor(role, font)
  return !isColourDesign(choice.design) && titleAtOf(choice) === 'top' ? full : fitPt(t, box, full * looks, widerBy({ font, bold })) / looks
}

/** Where the title saying `t` goes when it has the size the app gives it (coverTextPt). */
export function titleBox(book: Book, choice: CoverChoice, hasDates: boolean, t: string, font: FontId = STYLES[book.theme].headingFont, bold?: true): Box {
  const { title } = coverSpots(book, choice, hasDates)
  // How wide words are is known for the styles' fonts only.
  return isColourDesign(choice.design) && font === STYLES[book.theme].headingFont ? balancedBox(t, title, coverTextPt(book, choice, hasDates, 'title', t, font, bold), book.theme, widerBy({ font, bold })) : title
}

/** Whether a cover keeps a place for the lines an export adds. The old designs with the title at the top never did. */
export const hasLinePlaces = (choice: CoverChoice): boolean => isColourDesign(choice.design) || titleAtOf(choice) !== 'top'

/**
 * The most a character takes across (em, at its Diary size, which is how much a style scales its font): the widest of the
 * styles' heading fonts, or for Devanagari of Kalam, which draws it in all of them at the size the style gives.
 */
function charEm(ch: string, factor: number): number {
  if (/[\p{Mn}\p{Cf}]/u.test(ch)) return 0
  if (/[\u0900-\u097f]/u.test(ch)) return factor * (/[आओऔ]/u.test(ch) ? 1.05 : /\p{M}/u.test(ch) ? 0.45 : 0.83)
  if (/[\s.,;:·'’()]/u.test(ch)) return 0.38
  if (/[MWmwÆŒæœ@%&…—ЖШЩЮМФжшщюмфы]/u.test(ch)) return 0.85
  return /\p{Ll}/u.test(ch) ? 0.53 : 0.62
}

/** The most width (mm) `t` takes on one line at `pt`. */
export function textWidthMm(t: string, font: FontId, pt: number): number {
  const factor = sizeFactor('copy-name', font)
  // The device draws what the app's fonts lack at the size the style gives.
  const em = graphemes(t).reduce((sum, g) => sum + (factor * (wideEm(g) ?? NaN) || [...g].reduce((w, ch) => w + charEm(ch, factor), 0)), 0)
  return em * PT_TO_MM / factor * pt
}

/**
 * The size, `pt` or less, at which `t` takes one line in `box`. For a long line it is 7 pt at the least, and whether it
 * fits then is told; only a place too low for that makes it smaller.
 */
export function linePt(t: string, font: FontId, box: Box, pt: number): { pt: number; fits: boolean } {
  const wide = textWidthMm(t, font, 1)
  const most = Math.min(pt, Math.max(MIN_PT, box.h / lineMm(1))), size = Math.min(most, Math.max(7, box.w / wide))
  return { pt: size, fits: size * wide <= box.w + 1e-9 }
}

// ---- What the app places -------------------------------------------------------------------------

/** The hero polaroid (role 'cover-hero') and its tape in a design's spot; null when the design has no polaroid. */
export function coverHero(book: Book, choice: CoverChoice, item: CoverPhoto, hasDates: boolean): [PhotoEl, TapeEl] | null {
  const spot = coverSpots(book, choice, hasDates).hero
  if (!spot) return null
  const [p, tape] = polaroid(book, spot.cell, item, spot.maxW)
  return [{ ...p, role: 'cover-hero' }, tape]
}

/** Photo `i` of a colour design in `box`: the cover photo, then a collage's others. */
export const coverPhotoEl = (design: CoverDesign, id: string, box: Box, i: number, side: CoverSide = 'front'): PhotoEl =>
  ({ id: uid(), type: 'photo', box, rotation: 0, photoId: id, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: coverFrame(design), role: side === 'back' ? 'back-hero' : i ? 'cover-extra' : 'cover-hero' })

/** The two corner stickers of the old designs: in the bottom corners, or in the top ones when the title is at the bottom. */
export function cornerStickers(book: Book, choice: CoverChoice): StickerEl[] {
  const s = safeBox(book, 'right')
  const st = COVER_STICKER_MM, m = COVER_STICKER_MARGIN_MM
  const y = titleAtOf(choice) === 'bottom' ? s.y + m : s.y + s.h - st - m
  return [
    { id: uid(), type: 'sticker', stickerId: 'tw:1f3d4', rotation: -10, box: { x: s.x + m, y, w: st, h: st } },
    { id: uid(), type: 'sticker', stickerId: 'tw:1f4f7', rotation: 12, box: { x: s.x + s.w - st - m, y, w: st, h: st } },
  ]
}

/** The cover page a build makes for a choice showing `photos` (the cover photo first). */
export function layoutCover(book: Book, choice: CoverChoice, photos: readonly CoverPhoto[]): Page {
  const { design } = choice
  const hasDates = !!book.dateRange
  const spots = coverSpots(book, choice, hasDates)
  const els: Element[] = [text(book, titleBox(book, choice, hasDates, book.title), book.title, 'title', coverTextPt(book, choice, hasDates, 'title', book.title), {}, choice)]
  if (book.dateRange) {
    const said: Said = { key: 'range', args: [...book.dateRange] }
    els.push(saidText(book, spots.dates, said, 'dates', coverTextPt(book, choice, hasDates, 'dates', rendered(book, said)), {}, choice))
  }
  if (photos.length) els.push(...(coverHero(book, choice, photos[0], hasDates) ?? []))
  spots.photos.forEach((box, i) => { if (photos[i]) els.push(coverPhotoEl(design, photos[i].id, box, i)) })
  // A couple of stickers in the corners, stuck over the hero's edge.
  if (!isColourDesign(design)) els.push(...cornerStickers(book, choice))
  const paper = coverPaper({ ...choice, clothColor: choice.clothColor ?? CLOTH_COLOURS.charcoal }, photos[0]?.id)
  const pattern = patternOf(choice)
  return {
    id: uid(), kind: 'cover', ...paperOf(paper), elements: els,
    ...(design === 'illustrated' ? { illustration: choice.illustration ?? 'mountains' } : {}),
    ...(pattern ? { pattern } : {}),
  }
}
