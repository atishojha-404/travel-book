// Which pages the editor shows, and where a step takes it: page 1 alone, then pairs; or one page at a time.
import { spreadOf } from '../../core/layout/spreads'

export type Show = 'one' | 'both'

/** Page indices shown on spread `s` ([left, right], null where there is no page). */
export function spreadPages(pageCount: number, s: number): [number | null, number | null] {
  const left = s === 0 ? null : 2 * s - 1
  const right = 2 * s
  return [left !== null && left < pageCount ? left : null, right < pageCount ? right : null]
}

/** The pages shown together with page `at`. */
export const shownPages = (at: number, count: number, show: Show): number[] =>
  show === 'one' ? [at] : spreadPages(count, spreadOf(at)).filter((i) => i !== null)

/** The page a step from page `at` goes to (for both pages, the first of the next or previous spread); null at the ends. */
export function stepPage(at: number, dir: 1 | -1, count: number, show: Show): number | null {
  if (show === 'one') return at + dir >= 0 && at + dir < count ? at + dir : null
  const s = spreadOf(at) + dir
  return s < 0 ? null : spreadPages(count, s).find((i) => i !== null) ?? null
}
