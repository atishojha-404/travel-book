// Writing prompts: the questions offered for a day, and which pages and prompts a book already has.
import { mostCommonPlace } from './dayPlace'
import { highestAlt } from './dayLine'
import { findChapters } from './layout/chapters'
import { groupByDay, type MediaItem } from './media'
import type { Book, Page } from './model'
import { sunLabel } from './sun'

export const GENERAL_PROMPTS: readonly string[] = [
  'Best thing we ate', 'What went wrong', 'The moment we laughed most', "Something we didn't expect", 'Overheard today',
  'The view I want to remember', 'Who we met', 'What it smelled and sounded like', "Today's small win", 'Where we got lost',
  'Best moment of the day', 'Something we found or bought', 'How we got around', 'The weather today', 'If we came back, we would…',
]
/** How many prompts the Write menu lists before "More prompts…". */
export const MENU_PROMPTS = 6
/** From this height (m) a day is "a climb". */
const CLIMB_M = 2500

/** A content page of a day that holds a writing prompt or an answer to one. */
export const isWritingPage = (p: Page): boolean =>
  p.kind === 'content' && p.day !== undefined && p.elements.some((e) => e.type === 'text' && (e.role === 'prompt' || e.role === 'prompt-answer'))

/** The day's writing pages, in book order. */
export const writingPagesOf = (book: Book, day: number): Page[] => book.pages.filter((p) => p.day === day && isWritingPage(p))

/** The prompt texts already on the day's writing pages. */
export function usedPrompts(book: Book, day: number): Set<string> {
  const used = new Set<string>()
  for (const p of writingPagesOf(book, day)) for (const e of p.elements) if (e.type === 'text' && e.role === 'prompt') used.add(e.text)
  return used
}

/** True when any answer holds text (a book with only empty answers has nothing to lose). */
export const hasWriting = (book: Book): boolean =>
  book.pages.some((p) => p.elements.some((e) => e.type === 'text' && e.role === 'prompt-answer' && e.text.trim() !== ''))

/**
 * The prompts for a day: those that apply to it (first/last day, chapter start, light, altitude), then the 15 general ones
 * starting at ((day - 1) * 3) mod 15 so each day opens differently; prompts already on the day's pages are dropped.
 * `shown` is the first MENU_PROMPTS of `all`.
 */
export function dayPrompts(book: Book, day: number, items: MediaItem[]): { shown: string[]; all: string[] } {
  const picked = new Set(book.picks)
  const days = groupByDay(items.filter((i) => picked.has(i.id)), book.cameraOffsetsMin).filter((g) => g.date !== 'undated' && g.items.length)
  const placeOf = new Map(book.photos.map((p) => [p.id, p.place]))
  const placeOfDay = (g: (typeof days)[number]) => mostCommonPlace(g.items.map((i) => placeOf.get(i.id)))
  const chapter = findChapters(days.map((g) => ({ day: g.day, date: g.date, place: placeOfDay(g) }))).find((c) => c.days[0] === day)
  const mine = days.find((g) => g.day === day)?.items ?? []

  const pageDays = book.pages.flatMap((p) => (p.day !== undefined ? [p.day] : []))
  const first = pageDays.length ? Math.min(...pageDays) : null
  const last = pageDays.length ? Math.max(...pageDays) : null
  const light = new Set(mine.flatMap((i) => (i.gps && Number.isFinite(i.utc) && i.gps.every(Number.isFinite) ? [sunLabel(i.utc!, i.gps[0], i.gps[1])] : [])))
  const alt = highestAlt(mine)

  const specific: string[] = []
  if (day === first) specific.push('Getting there')
  if (day === last && day !== first) specific.push('Heading home')
  if (chapter) specific.push(`Arriving in ${chapter.place}`)
  if (light.has('sunrise')) specific.push('Up before the sun')
  if (light.has('sunset')) specific.push('Watching the sunset')
  if (alt !== null && alt >= CLIMB_M) specific.push('The climb')

  const start = (((day - 1) * 3) % GENERAL_PROMPTS.length + GENERAL_PROMPTS.length) % GENERAL_PROMPTS.length
  const general = GENERAL_PROMPTS.map((_, i) => GENERAL_PROMPTS[(start + i) % GENERAL_PROMPTS.length])
  const used = usedPrompts(book, day)
  const all = [...specific, ...general].filter((p) => !used.has(p))
  return { shown: all.slice(0, MENU_PROMPTS), all }
}
