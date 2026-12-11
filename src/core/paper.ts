// The paper of a page described once, for both renderers: the on-screen PageView and the PDF's
// drawBackground read the same PaperSpec, so a printed page matches what the editor shows.
import type { Book, IllustrationId, Page } from './model'
import type { PaperPatch } from './ops'
import { CLOTH_COLOURS, KRAFT, LINE_ALPHA, LINE_RGB, PAPER, PLAIN_PAPER, blend } from './style'

export interface PaperSpec {
  /** Opaque '#rrggbb' fill of the whole page. */
  base: string
  pattern: 'lines' | 'dots' | 'grid' | 'weave' | null
  /** Opaque, pre-blended colour of the pattern over `base`. */
  ink: string
  texture: 'watercolour' | 'map' | null
  photo: { photoId: string; fade: number } | null
  /** Dark band over the top of a photo cover. */
  band: boolean
  illustration: IllustrationId | null
}

/** Weave: black at this alpha over the base. */
export const WEAVE_ALPHA = 0.12
/** Pitch and line width of the weave's crosshatch (mm). */
export const WEAVE_PITCH_MM = 1
export const WEAVE_WIDTH_MM = 0.2
/** The cover band: black at this opacity over the top of the page, this fraction of the trim height tall. */
export const BAND_OPACITY = 0.35
export const BAND_FRACTION = 0.32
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

export function paperSpec(page: Page, _book: Book): PaperSpec {
  const kind = page.background
  const isCover = page.kind === 'cover'
  // A photo cover's cream title sits on the photo's dark band; with no photo it needs a dark base to stay readable.
  const base = isCover && kind === 'photo' ? CLOTH_COLOURS.charcoal : paperBase(kind, page.paperColor)
  const pattern = kind === 'lined' ? 'lines' : kind === 'dotted' ? 'dots' : kind === 'grid' ? 'grid' : kind === 'cloth' ? 'weave' : null
  const ink = pattern === 'weave' ? blend([0, 0, 0], WEAVE_ALPHA, base) : blend(LINE_RGB, pattern === 'dots' ? DOT_ALPHA : LINE_ALPHA, base)
  const photo = kind === 'photo' && page.bgPhotoId ? { photoId: page.bgPhotoId, fade: page.bgFade ?? (isCover ? 0 : DEFAULT_PHOTO_FADE) } : null
  return {
    base, pattern, ink,
    texture: kind === 'watercolour' || kind === 'map' ? kind : null,
    photo,
    band: isCover && kind === 'photo',
    illustration: page.illustration ?? null,
  }
}
