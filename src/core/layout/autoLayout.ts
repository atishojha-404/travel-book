// Building a whole book from the trip: cover, crew and dedication pages, a page or more per day of picks, padding
// to a multiple of 4, and the back cover. Kept apart from diary.ts so the back cover (which builds on diary.ts) can
// be filled here without an import cycle.
import { groupByDay, correctedTime, type MediaItem } from '../media'
import { type Book, type Element, type Page, uid } from '../model'
import { MONTHS } from '../dates'
import { dayHeading, mostCommonPlace } from '../dayPlace'
import { safeBox } from '../units'
import { backFor, currentCover, stylePaper } from '../styles'
import { paperOf } from '../ops'
import { fillBackCover } from './backCover'
import { cellsFor, generatedPage, layoutCover, layoutCrewPage, layoutDedicationPage, polaroid, text, type CoverOptions } from './diary'
import { padToMultipleOf4, pageSide } from './spreads'

const pad2 = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`

/** Draft caption of a day's photos ("Day 2 · 6 Nov"); the user rewrites it. */
const dayCaption = (day: number, iso: string): string => { const [, m, d] = iso.split('-').map(Number); return `Day ${day} · ${d} ${MONTHS[m - 1]}` }

/** Chunk into pages of up to 3, avoiding a lonely single photo after a full page. */
function chunk<T>(xs: T[]): T[][] {
  const out: T[][] = []
  let i = 0
  while (i < xs.length) {
    const left = xs.length - i
    const n = left === 4 ? 2 : Math.min(3, left)
    out.push(xs.slice(i, i + n)); i += n
  }
  return out
}

export function autoLayout(book: Book, items: MediaItem[]): Book {
  const byId = new Map(items.map((i) => [i.id, i]))
  const picked = new Set(book.picks)
  const offsets = book.cameraOffsetsMin

  // Date range spans every dated item, picked or not.
  const times = items.map((i) => correctedTime(i, offsets)).filter((d): d is Date => d !== null).map((d) => d.getTime()).sort((a, b) => a - b)
  const dateRange: Book['dateRange'] = times.length ? [isoDate(new Date(times[0])), isoDate(new Date(times[times.length - 1]))] : null
  let next: Book = { ...book, dateRange }

  const days = groupByDay(items.filter((i) => picked.has(i.id)), offsets).filter((g) => g.date !== 'undated' && g.items.length)
  const hero = days[0]?.items[0]

  // The cover design and its options are book-level and survive a re-layout; the cloth colour lives on the cover page.
  let design = currentCover(book)
  // A photo cover needs a photo: with no hero, fall back to kraft so there is never a photo background without one.
  if (design === 'photo' && !hero) { design = 'kraft'; next = { ...next, cover: { design: 'kraft' } } }
  const oldCover = book.pages.find((p) => p.kind === 'cover')
  const opts: CoverOptions = {
    clothColor: oldCover?.background === 'cloth' ? oldCover.paperColor : undefined,
    illustration: book.cover?.illustration,
  }
  const cover = layoutCover(next, hero, design, opts)
  const pages: Page[] = [cover, layoutCrewPage(next), layoutDedicationPage(next, null)]
  const placeOf = new Map(book.photos.map((p) => [p.id, p.place]))
  for (const g of days) {
    const place = mostCommonPlace(g.items.map((i) => placeOf.get(i.id)))
    chunk(g.items).forEach((group, pi) => {
      const side = pageSide(pages.length)
      const s = safeBox(next, side)
      const els: Element[] = []
      let area = s
      if (pi === 0) {
        const hh = 12
        els.push(text(next, { x: s.x, y: s.y, w: s.w, h: hh }, dayHeading(next, g.day, g.date, place), 'day-heading', 26, { align: 'left' }))
        area = { x: s.x, y: s.y + hh + 2, w: s.w, h: s.h - hh - 2 }
      }
      const cells = cellsFor(group.length as 1 | 2 | 3, area)
      group.forEach((it, i) => els.push(...polaroid(next, cells[i], byId.get(it.id)!, 90, dayCaption(g.day, g.date))))
      pages.push(generatedPage(next, 'content', els, g.day))
    })
  }
  pages.push({ id: uid(), kind: 'back', ...paperOf(backFor({ design, clothColor: cover.paperColor })), elements: [] })
  // The back is filled once the pages are padded, so it is laid out for the side it ends up on.
  return fillBackCover(items)({ ...next, pages: padToMultipleOf4(pages, stylePaper(next.theme, 'notes')) })
}
