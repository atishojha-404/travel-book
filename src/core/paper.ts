// The paper of a page described once, for both renderers: the on-screen PageView and the PDF's
// drawBackground read the same PaperSpec, so a printed page matches what the editor shows.
import type { Book, IllustrationId, Page } from './model'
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
/** Dot diameter (mm). */
export const DOT_DIAMETER_MM = 0.6

export function paperSpec(page: Page, _book: Book): PaperSpec {
  const kind = page.background
  const tint = page.paperColor
  let base: string
  switch (kind) {
    case 'kraft': base = KRAFT; break
    case 'plain': base = tint ?? PLAIN_PAPER; break
    case 'cloth': base = tint ?? CLOTH_COLOURS.charcoal; break
    case 'photo': base = tint ?? PLAIN_PAPER; break
    case 'watercolour': case 'map': base = PAPER; break
    default: base = tint ?? PAPER // lined, dotted, grid
  }
  const pattern = kind === 'lined' ? 'lines' : kind === 'dotted' ? 'dots' : kind === 'grid' ? 'grid' : kind === 'cloth' ? 'weave' : null
  const ink = pattern === 'weave' ? blend([0, 0, 0], WEAVE_ALPHA, base) : blend(LINE_RGB, LINE_ALPHA, base)
  const isCover = page.kind === 'cover'
  const photo = kind === 'photo' && page.bgPhotoId ? { photoId: page.bgPhotoId, fade: page.bgFade ?? (isCover ? 0 : 0.35) } : null
  return {
    base, pattern, ink,
    texture: kind === 'watercolour' || kind === 'map' ? kind : null,
    photo,
    band: isCover && kind === 'photo',
    illustration: page.illustration ?? null,
  }
}
