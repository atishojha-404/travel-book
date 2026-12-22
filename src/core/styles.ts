// The four whole-book styles as data, plus the pure helpers that cover switching and one-click restyling use.
import { DEFAULT_COVER_COLOUR, inkOn, inkOnCloth, isColourDesign } from './coverColour'
import type { BackChoice, Book, CoverChoice, CoverDesign, Element, FontId, IllustrationId, Page, PageKind, PatternId, StyleId, TextRole } from './model'
import type { PaperPatch } from './ops'
import { paperBase, withoutDefaultColour } from './paper'
import { CLOTH_COLOURS, CREAM, CREW_STAMP_RED, DIARY_INK, INK_BLUE, PAPER, PLAIN_PAPER, POLAROID_CAPTION_MM, STAMP_RED, TAPE_YELLOW } from './style'

type TextEl = Extract<Element, { type: 'text' }>

export interface StyleDef {
  label: string
  cover: { design: CoverDesign; clothColor?: string; illustration?: IllustrationId }
  paper: Record<PageKind, PaperPatch>
  headingFont: FontId
  bodyFont: FontId
  ink: string
  tape: string[]
  stamp: string[]
  /** Photo captions (polaroid strip): drawn from book.theme at render time, sized POLAROID_CAPTION_MM × FONT_SCALE[font]. */
  caption: { font: FontId; color: string }
}

/** Fraction of Caveat's apparent size each font needs to look equally big (starting values, tuned by eye). */
export const FONT_SCALE: Record<FontId, number> = {
  caveat: 1, kalam: 0.85, 'special-elite': 0.8, 'patrick-hand': 0.9, shadows: 0.95, amatic: 1.25, playfair: 0.8, nunito: 0.8,
}

const lined: PaperPatch = { background: 'lined', paperColor: PAPER }
const MINIMAL_CLOTH = CLOTH_COLOURS.charcoal

/** What says which colour a cover is: its design, and its colour or cloth colour. */
type CoverPaint = Pick<CoverChoice, 'design' | 'color' | 'clothColor'>

/** The colour designs' paper: their colour, flat. (A pattern on it is set apart: see patternOf.) */
const colourPaper = (cover: CoverPaint): PaperPatch => ({ background: 'plain', paperColor: cover.color ?? DEFAULT_COVER_COLOUR })

/** The pattern a cover's page carries, for the Pattern design only. */
export const patternOf = (cover: Pick<CoverChoice, 'design' | 'pattern'>): PatternId | undefined =>
  cover.design === 'pattern' ? cover.pattern ?? 'contours' : undefined

/**
 * What a back without a design of its own shows behind the front `cover`: the same kraft, cloth, colour or pattern,
 * dark grey behind a photo and the paper's cream behind an illustration.
 */
export function followingBack(cover: CoverPaint & Pick<CoverChoice, 'pattern'>): CoverChoice {
  const pattern = patternOf(cover)
  switch (cover.design) {
    case 'kraft': return { design: 'kraft' }
    case 'cloth': return { design: 'cloth', ...(cover.clothColor ? { clothColor: cover.clothColor } : {}) }
    case 'photo': return { design: 'plain', color: CLOTH_COLOURS.charcoal }
    case 'illustrated': return { design: 'plain', color: PAPER }
    default: return { design: pattern ? 'pattern' : 'plain', color: cover.color ?? DEFAULT_COVER_COLOUR, ...(pattern ? { pattern } : {}) }
  }
}

/** The paper of a back that follows the front `cover`. */
export const backFor = (cover: CoverPaint): PaperPatch => coverPaper(followingBack(cover))

/** A cover's paper (the front's or the back's own) for a design; the photo design shows `photoId` unfaded. (`illustration` is set apart.) */
export function coverPaper(cover: CoverPaint, photoId?: string): PaperPatch {
  if (isColourDesign(cover.design)) return colourPaper(cover)
  switch (cover.design) {
    case 'cloth': return { background: 'cloth', paperColor: cover.clothColor }
    case 'illustrated': return { background: 'plain', paperColor: PAPER }
    case 'photo': return { background: 'photo', bgPhotoId: photoId, bgFade: 0 }
    default: return { background: 'kraft' }
  }
}

function def(d: Omit<StyleDef, 'paper'> & { content: PaperPatch; crew: PaperPatch }): StyleDef {
  const { content, crew, ...rest } = d
  return { ...rest, paper: { cover: coverPaper(d.cover), back: backFor(d.cover), content, notes: content, crew, dedication: crew } }
}

export const STYLES: Record<StyleId, StyleDef> = {
  diary: def({
    label: 'Diary', cover: { design: 'kraft' }, content: lined, crew: lined,
    headingFont: 'caveat', bodyFont: 'kalam', ink: DIARY_INK, tape: [TAPE_YELLOW], stamp: [STAMP_RED, CREW_STAMP_RED],
    caption: { font: 'caveat', color: INK_BLUE },
  }),
  minimal: def({
    label: 'Minimal', cover: { design: 'cloth', clothColor: MINIMAL_CLOTH },
    content: { background: 'plain', paperColor: PLAIN_PAPER }, crew: { background: 'plain', paperColor: PLAIN_PAPER },
    headingFont: 'playfair', bodyFont: 'nunito', ink: '#222222', tape: ['#d9d9d6'], stamp: [MINIMAL_CLOTH],
    caption: { font: 'nunito', color: '#222222' },
  }),
  vintage: def({
    label: 'Vintage', cover: { design: 'kraft' }, content: { background: 'map' }, crew: lined,
    headingFont: 'special-elite', bodyFont: 'special-elite', ink: '#5a3e2b', tape: ['#c8a877'], stamp: ['#8b2e1f'],
    caption: { font: 'special-elite', color: '#5a3e2b' },
  }),
  scrapbook: def({
    label: 'Scrapbook', cover: { design: 'illustrated', illustration: 'mountains' },
    content: { background: 'dotted', paperColor: PAPER }, crew: { background: 'grid', paperColor: PAPER },
    headingFont: 'amatic', bodyFont: 'patrick-hand', ink: INK_BLUE, tape: [TAPE_YELLOW, '#e8798a', '#6cc3b5', '#8fb3e8'], stamp: ['#2a8c82'],
    caption: { font: 'patrick-hand', color: INK_BLUE },
  }),
}

/** A style's paper for a page kind as written onto pages (see withoutDefaultColour). */
export const stylePaper = (style: StyleId, kind: PageKind): PaperPatch => withoutDefaultColour(STYLES[style].paper[kind])

/** Whether a page shows the given paper: same background, effective colour, photo and fade. */
export function samePaper(page: Pick<Page, 'background' | 'paperColor' | 'bgPhotoId' | 'bgFade'>, p: PaperPatch): boolean {
  return page.background === p.background
    && paperBase(page.background, page.paperColor).toLowerCase() === paperBase(p.background, p.paperColor).toLowerCase()
    && page.bgPhotoId === p.bgPhotoId && page.bgFade === p.bgFade
}

export const currentCover = (book: Book): CoverDesign => book.cover?.design ?? 'kraft'
/** The front cover's whole choice: Kraft in a book without one. */
export const coverChoice = (book: Book): CoverChoice => book.cover ?? { design: 'kraft' }

type BackKeeping = Pick<BackChoice, 'off' | 'strip' | 'taken' | 'keptStrip' | 'keptOn' | 'laid' | 'laidOn' | 'partsOn'>
/** The back's saved choice in two: how it looks, and what it keeps about its parts. */
export function splitBack(saved: BackChoice): { look: Omit<BackChoice, keyof BackKeeping>; parts: BackKeeping } {
  const { off, strip, taken, keptStrip, keptOn, laid, laidOn, partsOn, ...look } = saved
  return {
    look,
    parts: {
      ...(off ? { off } : {}), ...(strip ? { strip } : {}), ...(taken ? { taken } : {}), ...(keptStrip ? { keptStrip } : {}), ...(keptOn ? { keptOn } : {}),
      ...(laid ? { laid } : {}), ...(laidOn ? { laidOn } : {}), ...(partsOn ? { partsOn } : {}),
    },
  }
}

/** What the back cover shows: its own choice, or what the front implies. */
export function effectiveBack(book: Book): CoverChoice {
  const { design, ...own } = splitBack(book.backCover ?? {}).look
  if (design) return { ...own, design }
  const front = coverChoice(book)
  // An older book's cloth colour is only on its cover page.
  const page = front.design === 'cloth' && !front.clothColor ? book.pages.find((p) => p.kind === 'cover' && p.background === 'cloth') : undefined
  return followingBack(page?.paperColor ? { ...front, clothColor: page.paperColor } : front)
}

/** FNV-1a hash with a final mix; stable across runs. */
export function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12
  return h >>> 0
}

export const pickTapeColor = (style: StyleId, elId: string): string => {
  const t = STYLES[style].tape
  return t[hash(elId) % t.length]
}

/** Where a page sits in the book: the cover and the back sit on the cover design's paper, the rest on the style's. */
export type PagePlace = 'cover' | 'back' | 'inside'
export const placeOf = (kind: PageKind): PagePlace => (kind === 'cover' || kind === 'back' ? kind : 'inside')

const usesBodyFont = (role: TextRole | null): boolean => role === 'dedication-note' || role === 'body' || role === 'back-blurb' || role === 'day-line' || role === 'chapter-dates' || role === 'friend-note' || role === 'prompt' || role === 'prompt-answer'

/** `ink` mixed toward `paper` (both '#rrggbb'); `t` is the share of paper, 0 to 1. */
export function fadeInk(ink: string, paper: string, t: number): string {
  const ch = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16)
  return '#' + [0, 1, 2].map((i) => Math.round(ch(ink, i) * (1 - t) + ch(paper, i) * t).toString(16).padStart(2, '0')).join('')
}

/** A cover as the text colour rules take it: a choice, or just the name of a design that has no colour to know. */
export type CoverLike = CoverPaint | 'kraft' | 'cloth' | 'photo' | 'illustrated'

const CLOTH_HEXES = Object.values(CLOTH_COLOURS)

/** The colour of the app's words on a cover. Kraft, photos and the six cloth colours were chosen to carry the cream. */
function coverInk(cover: CoverLike, styleInk: string): string {
  const c: CoverPaint = typeof cover === 'string' ? { design: cover } : cover
  if (c.design === 'illustrated') return styleInk
  if (isColourDesign(c.design)) return inkOn(c.color ?? DEFAULT_COVER_COLOUR, styleInk)
  if (c.design === 'cloth' && c.clothColor && !CLOTH_HEXES.includes(c.clothColor.toLowerCase())) return inkOnCloth(c.clothColor, styleInk)
  return CREAM
}

/**
 * The font and colour a style gives a text role; `role === null` is text added from the toolbar. `cover` is what the
 * words sit on: the front's choice on the cover, and on the back the back's own or what the front implies.
 */
export function roleDefault(style: StyleId, cover: CoverLike, role: TextRole | null, place: PagePlace): { font: FontId; color: string } {
  const s = STYLES[style]
  const font = usesBodyFont(role) ? s.bodyFont : s.headingFont
  const onCover = place === 'cover'
    ? role === 'title' || role === 'dates' || role === 'copy-name'
    : place === 'back' && (role === 'back-blurb' || role === 'back-line')
  return { font, color: onCover ? coverInk(cover, s.ink) : s.ink }
}

/** A book style's polaroid caption: font, colour and size in mm, the same for the page, the inline editor and the PDF. */
export function captionLook(theme: StyleId): { font: FontId; color: string; sizeMm: number } {
  const { font, color } = STYLES[theme].caption
  return { font, color, sizeMm: POLAROID_CAPTION_MM * FONT_SCALE[font] }
}

/** Size factor for generated text of a role in a font: its FONT_SCALE over that of Diary's font for the role. */
export const sizeFactor = (role: TextRole | null, font: FontId): number =>
  FONT_SCALE[font] / FONT_SCALE[usesBodyFont(role) ? 'kalam' : 'caveat']

/** A book style and the cover its words sit on. */
export interface StyledCover { style: StyleId; cover: CoverLike }

/** Move a text element from one style/cover's defaults to another's. Only values still at the old default change. */
export function restyleText(el: TextEl, from: StyledCover, to: StyledCover, place: PagePlace): TextEl {
  if (!el.role) return el
  const a = roleDefault(from.style, from.cover, el.role, place)
  const b = roleDefault(to.style, to.cover, el.role, place)
  let out = el
  if (el.font === a.font && a.font !== b.font) {
    out = { ...out, font: b.font, sizePt: el.sizePt * FONT_SCALE[b.font] / FONT_SCALE[a.font] }
  }
  if (el.color.toLowerCase() === a.color.toLowerCase() && a.color.toLowerCase() !== b.color.toLowerCase()) {
    out = { ...out, color: b.color }
  }
  return out
}
