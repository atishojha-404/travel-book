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
