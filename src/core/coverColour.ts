// The colours of the cover designs that sit on one: the ready-made colours, how much two colours contrast, and the
// colours that words and patterns take on a cover so the words always read.
import type { CoverDesign } from './model'
import { CREAM, blend } from './style'

/** The ready-made cover colours (name → '#rrggbb'), in the order they are offered. */
export const COVER_COLOURS: Record<string, string> = {
  white: '#ffffff', cream: '#f6efe0', sand: '#e3d3b4', blush: '#efc9c0', butter: '#f3d98b', sage: '#b9c8ab',
  sky: '#b5d3e2', lilac: '#cfc4e0', terracotta: '#a84f32', mustard: '#8a6d29', teal: '#1f6b6b', olive: '#5c6638',
  navy: '#2c3e5c', burgundy: '#6e2a35', forest: '#2f4f3a', charcoal: '#3a3a3c',
}
/** The colour of a colour design that has none of its own. */
export const DEFAULT_COVER_COLOUR = COVER_COLOURS.navy

/** The least contrast between an app-coloured word and what is behind it. */
export const MIN_CONTRAST = 4.5
/** Below this luminance a large area can print streaky. */
const VERY_DARK = 0.06
/** How far (per cent) a pattern is blended towards its text colour, and the least that still shows as a pattern. */
const PATTERN_BLEND = 14
const PATTERN_MIN_BLEND = 10
/** Cloth's weave: black at this alpha over the cloth. */
export const WEAVE_ALPHA = 0.12

/** Whether two '#rrggbb' are the same colour. */
export const sameColour = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** Relative luminance (WCAG) of a '#rrggbb', 0 for black to 1 for white. */
export function luminance(hex: string): number {
  const ch = channels(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

/** Contrast ratio (WCAG) of two '#rrggbb' colours, 1 to 21, in either order. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const NO_COLOUR: readonly CoverDesign[] = ['kraft', 'cloth', 'photo', 'illustrated']
/** Whether a design sits on a colour of the owner's choice (cloth keeps its own cloth colour apart). */
export const isColourDesign = (d: CoverDesign): boolean => !NO_COLOUR.includes(d)

/** Of two inks, the one that contrasts more with `base`; the first when they tie. */
const better = (base: string, a: string, b: string): string => (contrast(base, b) > contrast(base, a) ? b : a)

/** The colour of words on `base`: the style's ink or the cream, or black or white where neither reads (one of them always does). */
export function inkOn(base: string, styleInk: string): string {
  const ink = better(base, styleInk, CREAM)
  return contrast(base, ink) >= MIN_CONTRAST ? ink : better(base, '#000000', '#ffffff')
}

/**
 * The colour of words on a cloth of colour `base`: the ink that reads best where it reads worst, on the cloth or on
 * the darker lines of its weave. It always reads on the cloth itself; on the weave's lines no ink can on some mid
 * colours. The style's ink and the cream come before black and white, as in inkOn.
 */
export function inkOnCloth(base: string, styleInk: string): string {
  const weave = blend([0, 0, 0], WEAVE_ALPHA, base)
  const worst = (ink: string) => Math.min(contrast(base, ink), contrast(weave, ink))
  const best = (inks: string[]) => inks.reduce((a, b) => (worst(b) > worst(a) ? b : a))
  const own = best([styleInk, CREAM])
  if (worst(own) >= MIN_CONTRAST) return own
  return best([styleInk, CREAM, '#000000', '#ffffff'].filter((ink) => contrast(base, ink) >= MIN_CONTRAST))
}

/**
 * The colour of a pattern on `base` under words coloured `text`: `base` blended towards the text as far as the words
 * still read over it, or away from the text when that would leave too little to see.
 */
export function patternInk(base: string, text: string): string {
  for (let pct = PATTERN_BLEND; pct >= PATTERN_MIN_BLEND; pct--) {
    const ink = blend(channels(text), pct / 100, base)
    if (contrast(ink, text) >= MIN_CONTRAST) return ink
  }
  return blend(luminance(text) > luminance(base) ? [0, 0, 0] : [255, 255, 255], PATTERN_BLEND / 100, base)
}

/** Whether a colour is dark enough for a large area of it to print streaky. */
export const isVeryDark = (hex: string): boolean => luminance(hex) < VERY_DARK
