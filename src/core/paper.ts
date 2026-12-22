// The paper of a page described once, for both renderers: the on-screen PageView and the PDF's
// drawBackground read the same PaperSpec, so a printed page matches what the editor shows.
import { WEAVE_ALPHA, inkOn, patternInk } from './coverColour'
import type { Book, IllustrationId, Page, PatternId } from './model'
import type { PaperPatch } from './ops'
import { CLOTH_COLOURS, KRAFT, LINE_ALPHA, LINE_RGB, PAPER, PLAIN_PAPER, blend } from './style'
import { STYLES } from './styles'

export interface PaperSpec {
  /** Opaque '#rrggbb' fill of the whole page. */
  base: string
  pattern: 'lines' | 'dots' | 'grid' | 'weave' | null
  /** A cover's pattern (its shapes: patternShapes); never together with `pattern`. */
  cover: PatternId | null
  /** Opaque, pre-blended colour of either pattern over `base`. */
  ink: string
  texture: 'watercolour' | 'map' | null
  photo: { photoId: string; fade: number } | null
  /** Dark band behind the words of a photo cover, the full width of the page (trim mm; it runs into the bleed at the edge it touches), black at `opacity`. */
  band: { y: number; h: number; opacity: number } | null
  illustration: IllustrationId | null
}

/** Pitch and line width of the weave's crosshatch (mm). */
export const WEAVE_PITCH_MM = 1
export const WEAVE_WIDTH_MM = 0.2
/** The cover band: its opacity and the fraction of the trim height it takes on the front, and on a back with a photo of its own, whose small words need a darker one over a light photo. */
const BAND_OPACITY = 0.35
const BACK_BAND_OPACITY = 0.6
export const BAND_FRACTION = 0.32
export const BACK_BAND_FRACTION = 0.45
/** Dot diameter (mm), and the dots' own alpha of the line colour: stronger than ruled lines, so dotted paper reads at editor zoom. */
export const DOT_DIAMETER_MM = 0.9
export const DOT_ALPHA = 0.4
/** The white wash a photo page starts with (a photo cover starts unfaded). */
export const DEFAULT_PHOTO_FADE = 0.35

/** The opaque fill a background has with a tint (or, with none, its default). Kraft and the textures ignore the tint. */
export function paperBase(kind: Page['background'], tint?: string): string {
  switch (kind) {
    case 'kraft': return KRAFT
    case 'plain': return tint ?? PLAIN_PAPER
    case 'cloth': return tint ?? CLOTH_COLOURS.charcoal
    case 'photo': return tint ?? PLAIN_PAPER
    case 'watercolour': case 'map': return PAPER
    default: return tint ?? PAPER // lined, dotted, grid
  }
}

/**
 * A paper as written onto a page: the colour is left out when it is the background's default, so pages laid out in
 * Diary carry no `paperColor`, as they did before styles. The patch itself comes back when there is nothing to drop.
 */
export function withoutDefaultColour(p: PaperPatch): PaperPatch {
  if (p.paperColor === undefined || p.paperColor.toLowerCase() !== paperBase(p.background).toLowerCase()) return p
  const { paperColor: _c, ...rest } = p
  void _c
  return rest
}

/** The band of a photo cover: where the front's title is, or the foot of a back with a photo of its own design. */
function bandOf(page: Page, book: Book): PaperSpec['band'] {
  if (page.background !== 'photo') return null
  const { bleed, trim: { h } } = book
  const foot = (fraction: number, opacity: number) => ({ y: (1 - fraction) * h, h: fraction * h + bleed, opacity })
  if (page.kind === 'back') return book.backCover?.design === 'photo' ? foot(BACK_BAND_FRACTION, BACK_BAND_OPACITY) : null
  if (page.kind !== 'cover') return null
  switch (book.cover?.titleAt) {
    case 'middle': return { y: ((1 - BAND_FRACTION) / 2) * h, h: BAND_FRACTION * h, opacity: BAND_OPACITY }
    case 'bottom': return foot(BAND_FRACTION, BAND_OPACITY)
    default: return { y: -bleed, h: bleed + BAND_FRACTION * h, opacity: BAND_OPACITY }
  }
}

export function paperSpec(page: Page, book: Book): PaperSpec {
  const kind = page.background
  const band = bandOf(page, book)
  // A photo cover's cream words sit on the photo's dark band; with no photo they need a dark base to stay readable.
  const base = band ? CLOTH_COLOURS.charcoal : paperBase(kind, page.paperColor)
  const pattern = kind === 'lined' ? 'lines' : kind === 'dotted' ? 'dots' : kind === 'grid' ? 'grid' : kind === 'cloth' ? 'weave' : null
  const cover = kind === 'plain' ? page.pattern ?? null : null
  const ink = cover ? patternInk(base, inkOn(base, STYLES[book.theme].ink))
    : pattern === 'weave' ? blend([0, 0, 0], WEAVE_ALPHA, base) : blend(LINE_RGB, pattern === 'dots' ? DOT_ALPHA : LINE_ALPHA, base)
  const photo = kind === 'photo' && page.bgPhotoId ? { photoId: page.bgPhotoId, fade: page.bgFade ?? (band ? 0 : DEFAULT_PHOTO_FADE) } : null
  return {
    base, pattern, cover, ink,
    texture: kind === 'watercolour' || kind === 'map' ? kind : null,
    photo, band,
    illustration: page.illustration ?? null,
  }
}
