// The place a day is "about": the most common named place among its photos. Shared by auto-layout (headings), new
// pieces and the "Put place names in day headings" action. Imports only low-level modules, so none of them cycle.
import type { Book, Element } from './model'
import type { Op } from './ops'
import { placeFor } from './placeText'
import { STYLES } from './styles'

/** The most common place in `places` (undefined entries skipped); a tie goes to the one that comes first. */
export function mostCommonPlace(places: (string | undefined)[]): string | null {
  const counts = new Map<string, number>()
  for (const p of places) if (p) counts.set(p, (counts.get(p) ?? 0) + 1)
  let best: string | null = null, n = 0
  for (const [p, c] of counts) if (c > n) { best = p; n = c }
  return best
}

/** The place of day `day`, from the photos placed on its pages (in page order); null when none is named. */
export function dayPlace(book: Book, day: number): string | null {
  const place = new Map(book.photos.map((p) => [p.id, p.place]))
  return mostCommonPlace(book.pages.filter((p) => p.day === day)
    .flatMap((p) => p.elements.flatMap((e) => (e.type === 'photo' ? [place.get(e.photoId)] : []))))
}

/** A day heading as auto-layout writes it: with the place when there is one (set in the heading's font), else just
 * the day number (the day line under it carries the date). */
export function dayHeading(book: Book, day: number, place: string | null): string {
  return place ? `Day ${day} · ${placeFor(place, STYLES[book.theme].headingFont)}` : `Day ${day}`
}

const GENERATED = /^Day (\d+)(?: · \d{1,2} [A-Z][a-z]{2} \d{4})?$/

/** The new text of a heading element on a page of day `day`, or null when it stays (edited, or no place). */
function renamed(book: Book, day: number | undefined, e: Element): string | null {
  if (day === undefined || e.type !== 'text' || e.role !== 'day-heading') return null
  const m = GENERATED.exec(e.text)
  if (!m || Number(m[1]) !== day) return null
  const place = dayPlace(book, day)
  return place ? `Day ${day} · ${placeFor(place, e.font)}` : null
}

/** How many headings "Put place names in day headings" would change. */
export function headingsToChange(book: Book): number {
  return book.pages.reduce((n, p) => n + p.elements.filter((e) => renamed(book, p.day, e) !== null).length, 0)
}

/** Writes each unedited generated day heading as "Day N · <place>". */
export const putPlacesInHeadings: Op = (book) => {
  let changed = false
  const pages = book.pages.map((p) => {
    if (!p.elements.some((e) => renamed(book, p.day, e) !== null)) return p
    changed = true
    return { ...p, elements: p.elements.map((e): Element => { const t = renamed(book, p.day, e); return t === null || e.type !== 'text' ? e : { ...e, text: t } }) }
  })
  return changed ? { ...book, pages } : book
}
