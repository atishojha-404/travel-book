// Where a line may end inside a word. The expected ends are what Chromium does: each text set 1 px wide, and its lines read.
import { expect, test } from 'vitest'
import { graphemes } from '../../src/core/graphemes'
import { mayBreak } from '../../src/core/pdf/lineBreaks'

const ends = (word: string) => { const g = graphemes(word); return g.map((c, i) => (i && mayBreak(g[i - 2] ?? '', g[i - 1], c) ? `|${c}` : c)).join('') }

test('after hyphens and dashes, but not inside numbers and words that start with one', () => {
  for (const t of [
    'well-|known.', 'a-|b-|c-', '12-|34', '-1-|2', 'é-|é', '-é', '–é', 'ab–|cd', '1990–|95', 'née|—|là', '“ab”—|cd', 'ab|—“cd”', '—|é', 'ab-|(cd)', 'ab-“cd”', 'a\u2011b', 'न-|न', 'न।|न',
  ]) expect(ends(t.replaceAll('|', ''))).toBe(t)
})
test('at other signs as the browser does', () => {
  for (const t of [
    'ab?|cd', 'ab/cd', 'https:/|/|é.fr/|à/b'.replace(':/|/|', '://|'), 'ab…|cd', 'ab...cd', 'ab,cd', 'é.é', 'é}|é', 'é)|(é', '«\u00a0ab\u00a0»', 'é’é', '20\u202f°C', '¡é', 'a\u200b|b', 'a★b', 'a|😀|b', 'é%é',
  ]) expect(ends(t.replaceAll('|', ''))).toBe(t)
})
