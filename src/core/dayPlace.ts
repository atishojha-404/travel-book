// The place a day is "about": the most common named place among its photos. Shared by auto-layout (headings), new
// pieces and the "Put place names in day headings" action. Imports only low-level modules, so none of them cycle.
import type { Said } from './lang'
import { rendered } from './language'
import type { Book, Element, FontId } from './model'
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

/** What a day heading says: the day and its place (folded for `font`, and stored so) when there is one, else the day. */
const headingSaid = (day: number, place: string | null, font: FontId): Said =>
  (place ? { key: 'dayPlace', args: [day, placeFor(place, font)] } : { key: 'day', args: [day] })

/** A day heading's record as auto-layout writes it: with the place when there is one (set in the heading's font),
 * else just the day number (the day line under it carries the date). */
export const dayHeadingSaid = (book: Book, day: number, place: string | null): Said =>
  headingSaid(day, place, STYLES[book.theme].headingFont)

/** A day heading as auto-layout writes it, in the book's language. */
export function dayHeading(book: Book, day: number, place: string | null): string {
  return rendered(book, dayHeadingSaid(book, day, place))
}

/** An English heading from before headings recorded what they said: `Day N`, or the older `Day N · 5 Nov 2024`. */
const GENERATED = /^Day (\d+)(?: · \d{1,2} [A-Z][a-z]{2} \d{4})?$/

/** Whether a heading on a page of day `day` is still the app's: its record (a plain day heading or one with a place)
 * renders to its text, or, unrecorded, it reads as an English generated heading. */
function generatedHeading(book: Book, day: number, e: Extract<Element, { type: 'text' }>): boolean {
  const s = e.said
  if (s) return (s.key === 'day' || s.key === 'dayPlace') && s.args?.[0] === day && e.text === rendered(book, s)
  const m = GENERATED.exec(e.text)
  return !!m && Number(m[1]) === day
}

/** The new text and record of a heading element on a page of day `day`, or null when it stays (edited, no place, or
 * already reading so). */
function renamed(book: Book, day: number | undefined, e: Element): { text: string; said: Said } | null {
  if (day === undefined || e.type !== 'text' || e.role !== 'day-heading' || !generatedHeading(book, day, e)) return null
  const place = dayPlace(book, day)
  if (!place) return null
  const said = headingSaid(day, place, e.font)
  const text = rendered(book, said)
  return text === e.text ? null : { text, said }
}

/** How many headings "Put place names in day headings" would change. */
export function headingsToChange(book: Book): number {
  return book.pages.reduce((n, p) => n + p.elements.filter((e) => renamed(book, p.day, e) !== null).length, 0)
}

/** Writes each unedited generated day heading as "Day N · <place>" in the book's language, and records it. */
export const putPlacesInHeadings: Op = (book) => {
  let changed = false
  const pages = book.pages.map((p) => {
    if (!p.elements.some((e) => renamed(book, p.day, e) !== null)) return p
    changed = true
    return { ...p, elements: p.elements.map((e): Element => { const r = renamed(book, p.day, e); return r === null || e.type !== 'text' ? e : { ...e, ...r } }) }
  })
  return changed ? { ...book, pages } : book
}
