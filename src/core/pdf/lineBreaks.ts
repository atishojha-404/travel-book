// Where a line may end inside a word, for texts whose lines must break in print where they do on screen: the rules Chromium
// goes by, measured in it sign by sign. It has a table of its own for two ASCII signs, and Unicode's rules for the others.
import { isEastAsian, isEmoji } from '../graphemes'

/** Closing and joining signs: no line starts with one. */
const NOT_FIRST = /[!"'),\-./:;?\]|}\u00a0\u00ad\u2000-\u200b\u200d\u2010-\u2013\u2026\u202f\u2060\p{Pf}\p{Pi}\p{Pe}\p{M}।॥、。，．：；？！]/u
/** Opening and joining signs, quotation marks too, which may be either: no line ends with one. */
const NOT_LAST = /["'\u00a0\u00a1\u00b4\u00bf\u200d\u2011\u202f\u2060\p{Ps}\p{Pf}\p{Pi}]/u
const JOINING_SPACE = /[\u00a0\u2011\u202f]/
const HYPHEN = /[-\u2010\u2012\u2013]/
/** A line may end after these whatever comes. */
const FREE_AFTER = /[-!/?|}\u00ad\u2000-\u200a\u2010\u2012-\u2014\u2026।॥、。，．：；？！]/u
/** Signs of money and measure, and stops: they stay with letters and figures, but not with each other. */
const MONEY = /[$+\\\u00a3-\u00a5\u00b1\u2116\u2212\p{Sc}]/u
const MEASURE = /[%\u00a2\u00b0\u2030\u2032\u2033]/
const STOP = /[),.:;\]]/
const OPENING = /[\u00a1\u00bf\p{Ps}]/u
/** East Asian letters and emoji have a line end on either side; a sign such as ★, which is no emoji, does not. */
const isWide = (g: string) => isEastAsian(g) || (isEmoji(g) && /[\p{Emoji}\ufe0f]/u.test(g))
const isAscii = (g: string) => g < '\u0080'

/** Whether a line may end between the visible characters `a` and `b`, neither a space, with `before` ahead of them ('' at the start of a word). */
export function mayBreak(before: string, a: string, b: string): boolean {
  if (isAscii(a) && isAscii(b)) {
    if (a === '-') return /\d/.test(b) ? /[a-z\d]/i.test(before) : !/[!$),./:;?\]}]/.test(b)
    if (a === '?') return !/[!"'),./:;?\]}]/.test(b)
    return /[(<[{]/.test(b) && /[!"#%&*+=>~),.:;\]\\|}]/.test(a)
  }
  const end = a[0], start = b[0]
  if (a === '\u200b') return b !== a
  if (JOINING_SPACE.test(start) && end !== '\u2014' && /[-|\u00ad\u2000-\u200a\u2010\u2012\u2013।॥]/.test(end)) return true
  if (NOT_FIRST.test(start) || NOT_LAST.test(end) || (a === '\u2014' && b === a)) return false
  // One that starts a word, as before a negative number or a word in a list, stays with its letters.
  if (HYPHEN.test(end) && /^[\u00a0\u202f]?$/.test(before)) return !/^\p{L}/u.test(b) || isEastAsian(b)
  if (FREE_AFTER.test(end)) return true
  if (isWide(a)) return !MEASURE.test(start)
  if (b === '\u2014' || b === '\u00b4') return true
  if (MONEY.test(end) || MEASURE.test(end) || STOP.test(end)) return MONEY.test(start) || MEASURE.test(start) || OPENING.test(start) || (isWide(b) && (MEASURE.test(end) || !MONEY.test(end)))
  return isWide(b)
}
