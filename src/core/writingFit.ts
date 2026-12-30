// How much room writing takes on a page: what a measure tells, and the guess used where the fonts can't be asked.
import { glyphEmFor } from './friendNotes'
import { graphemes, wideEm } from './graphemes'
import { ESTIMATE_LINE_HEIGHT } from './layout/diary'
import type { Book, Element } from './model'
import { PT_TO_MM } from './style'
import { widerBy } from './textLook'

type TextEl = Extract<Element, { type: 'text' }>
type Look = Pick<TextEl, 'font' | 'bold'>

export interface Measure {
  /** How many lines `text` takes, blank ones and those its last line ends make too; 1 for an empty text. */
  lines(text: string, el: Look, pt: number, wMm: number): number
  /**
   * How many characters (as `length` counts) of the start of `text` fill at most `lines` lines: all of them exactly when
   * `lines()` says no more than that. Ends at a word's end where there is one, else between two visible characters, and
   * takes at least one. Asked page after page for what is left of a long text, so it reads no further than it needs.
   */
  cut(text: string, el: Look, pt: number, wMm: number, lines: number): number
  /** The height of a line as a multiple of the size; LINE_HEIGHT, as it is drawn, when not given. */
  lineHeight?: number
}

/** How many times as wide as a small letter one in a run of capitals is taken to be. */
const CAPITAL = 1.35
/** How much of a text is taken apart into visible characters at a time. */
const CHUNK = 32

const isCapital = (c: string | undefined): boolean => c !== undefined && ((c >= 'A' && c <= 'Z') || (c >= '\u00c0' && c <= '\u00de'))

/** A letter that is a visible character by itself when such a one, or nothing, follows it: a Latin, Chinese or Japanese one. */
const isPlain = (c: string): boolean => (c < '\u0250' && c !== '\r') || (c >= '\u4e00' && c <= '\u9fff') || (c >= '\u3041' && c <= '\u3096') || (c >= '\u30a1' && c <= '\u30fa')

/** The visible characters of `text` from `from` on, a few at a time, so that a text without any space is read only as far as it is used. */
export function* visible(text: string, from: number): Generator<string> {
  for (let at = from; at < text.length;) {
    if (isPlain(text[at]) && (at + 1 === text.length || isPlain(text[at + 1]))) { yield text[at++]; continue }
    let size = CHUNK, found = graphemes(text.slice(at, at + size))
    // The last one may go on past what was looked at.
    while (found.length === 1 && at + size < text.length) { size *= 2; found = graphemes(text.slice(at, at + size)) }
    if (at + size < text.length) found.pop()
    for (const g of found) { yield g; at += g.length }
  }
}

/** A letter or sign whose width is its own, whatever it is joined to: Latin, Greek, Cyrillic and Devanagari ones, quotation marks and dashes. */
const isNarrow = (c: string): boolean =>
  c < '\u0250' || (c >= '\u0370' && c <= '\u052f') || (c >= '\u0900' && c <= '\u097f') || (c >= '\u200c' && c <= '\u2027')

/**
 * The estimate of `estimateTextHeightMm`, on the tall side, for when the fonts are not there to be asked. It also knows that
 * Asian letters, emoji and words in capitals are wider.
 */
export function guess(book: Book): Measure {
  /** The lines of `text`, and where the `max` first of them end. */
  function walk(text: string, el: Look, pt: number, wMm: number, max: number): { lines: number; end: number } {
    const gem = Math.max(glyphEmFor(book), el.font === 'special-elite' ? 0.6 : 0) * widerBy(el)
    const columns = Math.max(1, Math.floor(wMm / (pt * PT_TO_MM * gem)))
    const wide = new Map<string, number>()
    const widthOf = (g: string, at: number): number => {
      if (g.length === 1 && isNarrow(g)) return isCapital(g) && (isCapital(text[at - 1]) || isCapital(text[at + 1])) ? CAPITAL : 1
      let w = wide.get(g)
      if (w === undefined) { const em = wideEm(g); wide.set(g, w = em === null ? g.length : em / gem) }
      return w
    }
    const n = text.length
    let lines = 1, used = 0, end = 0, i = 0
    while (i < n) {
      if (text[i] === ' ') { i++; continue }
      if (text[i] === '\n') {
        if (++lines > max) return { lines, end: i }
        used = 0; end = ++i
        continue
      }
      let at = i, w = 0
      const ends = () => at >= n || text[at] === ' ' || text[at] === '\n' || w > columns
      while (!ends() && isNarrow(text[at])) w += widthOf(text[at], at++)
      if (!ends()) { // other letters, some of them in more than one part, from the start of the word
        at = i; w = 0
        for (const g of visible(text, i)) { if (ends()) break; w += widthOf(g, at); at += g.length }
      }
      if (w <= columns) { // a word that fits a line
        if (used && used + 1 + w > columns) { if (++lines > max) return { lines, end }; used = w } else used += (used ? 1 : 0) + w
        end = i = at
        continue
      }
      if (used) { if (++lines > max) return { lines, end }; used = 0 }
      for (const g of visible(text, i)) {
        if (g === ' ' || g === '\n') break
        const gw = widthOf(g, i)
        if (used && used + gw > columns) { if (++lines > max) return { lines, end }; used = 0 }
        used += gw; end = i += g.length
      }
    }
    return { lines, end: n }
  }
  return {
    lineHeight: ESTIMATE_LINE_HEIGHT,
    lines: (text, el, pt, wMm) => walk(text, el, pt, wMm, Infinity).lines,
    cut: (text, el, pt, wMm, lines) => walk(text, el, pt, wMm, Math.max(1, lines)).end,
  }
}
