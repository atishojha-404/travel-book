// Text split and cut by the characters a reader sees.

/** `s` in visible characters (an emoji family, a letter with its marks), or in code points where the browser can't tell them apart. */
export const graphemes = (s: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
    : Array.from(s)

/** The first characters of `cs`, less those at the end whose virama joins them to a letter that is cut away. */
export function cutGraphemes(cs: readonly string[], n: number): string {
  let end = n
  while (end > 0 && end < cs.length && cs[end - 1].endsWith('\u094d')) end--
  return cs.slice(0, end).join('').trimEnd()
}

/** Letters written right to left. */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u
export const isRightToLeft = (text: string): boolean => RTL.test(text)

/** Whether a visible character is shown as an emoji, a flag or a keycap. */
export const isEmoji = (g: string): boolean => /[\p{Emoji_Presentation}\p{RI}\ufe0f\u20e3]|(?=[^\0-\u25ff])\p{Extended_Pictographic}/u.test(g)

/** The East Asian letters that take a full em, and that lines break between without spaces. */
export const isEastAsian = (g: string): boolean =>
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Yi}\u3000-\u303f\u30fb\u30fc\uff01-\uff60\uffe0-\uffe6]/u.test(g)

/** About the most an emoji or a letter of a script none of the app's fonts have takes (em); null for the others. */
export function wideEm(g: string): number | null {
  if (g.length === 1 && g < '\u0250') return null
  if (isEmoji(g)) return 1.4
  if (isEastAsian(g)) return 1.02
  return /^(?![\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Devanagari}])\p{L}/u.test(g) ? 1 : null
}

/** Whether `t` has letters of a script with marks high above or deep below its line: any but the Latin, Greek, Cyrillic and East Asian ones. */
export const isTallScript = (t: string): boolean =>
  [...t].some((ch) => /(?![\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}])\p{L}/u.test(ch) && !isEastAsian(ch))
