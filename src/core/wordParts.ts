// Where a text without a look of its own may be broken within a word: in the scripts written without spaces. Apart from the
// PDF's text (pdf/text.ts), so that the editor can break lines as it does without loading HarfBuzz.
import { graphemes, isEastAsian, isEmoji } from './graphemes'

/** Languages written without spaces whose words only the browser knows. */
export const NO_SPACES = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
export const NOT_FIRST = /^[\p{Pe}\p{Pf}!?,.:;%\u2026\u2025、。，．：；？！％‰々〻ゝゞヽヾーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ・·\p{M}]/u
export const NOT_LAST = /[\p{Ps}\p{Pi}$¥￥＄£]$/u

/** The parts of a word a line may break between, as a browser breaks it: beside each East Asian letter and emoji, but not before a stop or after an opening bracket. */
export function breakParts(word: string): string[] {
  const parts: string[] = []
  let before = ''
  const units = NO_SPACES.test(word) && typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? Array.from(new Intl.Segmenter('th', { granularity: 'word' }).segment(word), (x) => x.segment) : graphemes(word)
  const free = (u: string) => isEastAsian(u) || isEmoji(u) || NO_SPACES.test(u)
  for (const u of units) {
    if (before && (free(before) || free(u)) && !NOT_FIRST.test(u) && !NOT_LAST.test(before)) parts.push(u)
    else parts.push((parts.pop() ?? '') + u)
    before = u
  }
  return parts
}
