// Building a whole book from the trip: cover, crew and dedication pages, a page or more per day of picks, padding
// to a multiple of 4, and the back cover. Kept apart from diary.ts so the back cover (which builds on diary.ts) can
// be filled here without an import cycle.
import { groupByDay, correctedTime, type MediaItem } from '../media'
import { type Book, type Element, type Page, uid } from '../model'
import type { Said } from '../lang'
import { rendered } from '../language'
import { dayHeadingSaid, mostCommonPlace } from '../dayPlace'
import { highestAlt } from '../dayLine'
import { inTheAir } from '../flight'
import { sunLabel } from '../sun'
import { safeBox } from '../units'
import { backForBuild, coverForBuild } from '../coverPhotos'
import { coverPaper, effectiveBack, patternOf, stylePaper } from '../styles'
import { paperOf } from '../ops'
import { applyPageLook } from '../bookLook'
import { fillBackCover, withBackChoice, withKeptStrip } from './backCover'
import { coverPhotoEl, layoutCover, photoBoxes } from './coverLayout'
import { cellsFor, generatedPage, layoutCrewPage, layoutDedicationPage, polaroid, saidText } from './diary'
import { heroPage, HERO_MIN_PHOTOS, pickHero } from './hero'
import type { Features } from '../score'
import { dayMap } from './dayRoute'
import { fitWidth } from './specialCommon'
import { chapterOpener, findChapters } from './chapters'
import { routePoints, routeUsable } from './routeMap'
import { padToMultipleOf4, pageSide } from './spreads'

const pad2 = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`

/**
 * What a photo's draft caption says: `Day N · sunrise` (or `sunset`) when its place and world time put it in the low
 * light, else `Day N · d Mon`; the user rewrites it. The labelled form drops the date: the day line carries it, and
 * it would not fit a caption.
 */
function captionFor(day: number, iso: string, it: MediaItem): Said {
  const label = it.gps && Number.isFinite(it.utc) && it.gps.every(Number.isFinite) ? sunLabel(it.utc!, it.gps[0], it.gps[1]) : null
  return label ? { key: 'captionSun', args: [day, label] } : { key: 'caption', args: [day, iso] }
}

// The band on a day's first page: a 12 mm heading, a 6 mm day line, a 2 mm gap; a 20 mm map at the top-right
// pushes the photos to 22 mm and narrows heading and line by its width and a 2 mm gap.
const HEADING_MM = 12
const LINE_MM = 6
const GAP_MM = 2
const MAP_MM = 20
/** Average glyph width of the heading font over its size, as the special pages' titles take it. */
const HEADING_EM = 0.55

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

/** `features` (when given) picks each qualifying day's best printable photo for a page of its own. */
export function autoLayout(book: Book, items: MediaItem[], features?: Map<string, Features>): Book {
  const byId = new Map(items.map((i) => [i.id, i]))
  const picked = new Set(book.picks)
  const offsets = book.cameraOffsetsMin

  // Date range spans every dated item, picked or not.
  const times = items.map((i) => correctedTime(i, offsets)).filter((d): d is Date => d !== null).map((d) => d.getTime()).sort((a, b) => a - b)
  const dateRange: Book['dateRange'] = times.length ? [isoDate(new Date(times[0])), isoDate(new Date(times[times.length - 1]))] : null
  let next: Book = { ...book, dateRange }

  const days = groupByDay(items.filter((i) => picked.has(i.id)), offsets).filter((g) => g.date !== 'undated' && g.items.length)
  const coverPhoto = days[0]?.items[0]

  // The cover's choices are book-level and survive a re-layout, and so do the photos the owner picked for it.
  const { choice, photoIds } = coverForBuild(next, items, coverPhoto?.id)
  if (book.cover || choice.design !== 'kraft' || choice.placedIds) next = { ...next, cover: choice }
  // An older book's cloth colour is only on its cover page.
  const oldCover = book.pages.find((p) => p.kind === 'cover')
  const clothColor = choice.clothColor ?? (oldCover?.background === 'cloth' ? oldCover.paperColor : undefined)
  const cover = layoutCover(next, { ...choice, clothColor }, photoIds.map((id) => byId.get(id) ?? { id }))
  const pages: Page[] = [cover, layoutCrewPage(next), layoutDedicationPage(next, null)]
  const placeOf = new Map(book.photos.map((p) => [p.id, p.place]))
  const route = routePoints(next, items)
  const usable = routeUsable(route)
  const airborne = inTheAir(items, offsets)
  const placeOfDay = (g: (typeof days)[number]) => mostCommonPlace(g.items.map((i) => placeOf.get(i.id)))
  const chapters = findChapters(days.map((g) => ({ day: g.day, date: g.date, place: placeOfDay(g) })))
  for (const g of days) {
    const place = placeOfDay(g)
    // A stay of two or more days opens with its own page, before the day's first page and any hero.
    const chapter = chapters.find((c) => c.days[0] === g.day)
    if (chapter) pages.push(chapterOpener(next, chapter, safeBox(next, pageSide(pages.length)), route, usable))
    // The hero follows the day's first page, so its safe box is for the side of the page after that one.
    const hero = features && g.items.length >= HERO_MIN_PHOTOS ? pickHero(g.items, features, photoIds[0] ?? coverPhoto?.id, safeBox(next, pageSide(pages.length + 1))) : null
    const grid = hero ? g.items.filter((i) => i.id !== hero.id) : g.items
    chunk(grid).forEach((group, pi) => {
      const side = pageSide(pages.length)
      const s = safeBox(next, side)
      const els: Element[] = []
      let area = s
      if (pi === 0) {
        const map = dayMap(route, g.day, { x: s.x + s.w - MAP_MM, y: s.y, w: MAP_MM, h: MAP_MM }, usable)
        const w = s.w - (map ? MAP_MM + GAP_MM : 0)
        const heading = dayHeadingSaid(next, g.day, place)
        // A long place shrinks the heading so it stays on one line, never spilling over the day line.
        els.push(saidText(next, { x: s.x, y: s.y, w, h: HEADING_MM }, heading, 'day-heading', Math.min(26, fitWidth(rendered(next, heading), w, HEADING_EM)), { align: 'left' }))
        els.push(saidText(next, { x: s.x, y: s.y + HEADING_MM, w, h: LINE_MM }, { key: 'dayLine', args: [g.date, highestAlt(g.items, airborne)] }, 'day-line', 11, { align: 'left' }))
        if (map) els.push(map)
        const top = map ? MAP_MM + GAP_MM : HEADING_MM + LINE_MM + GAP_MM
        area = { x: s.x, y: s.y + top, w: s.w, h: s.h - top }
      }
      const cells = cellsFor(group.length as 1 | 2 | 3, area)
      group.forEach((it, i) => {
        const m = byId.get(it.id)!
        const said = captionFor(g.day, g.date, m)
        const [photo, tape] = polaroid(next, cells[i], m, 90, rendered(next, said))
        els.push({ ...photo, captionSaid: said }, tape)
      })
      pages.push(generatedPage(next, 'content', els, g.day))
      if (pi === 0 && hero) pages.push(heroPage(next, hero, safeBox(next, pageSide(pages.length)), g.day))
    })
  }
  // The back's own choice, whose photos leave those of the new front to it.
  const back = backForBuild(withKeptStrip({ ...next, pages: [cover, ...book.pages.filter((p) => p.kind !== 'cover')] }), items)
  next = withBackChoice(next, back.choice ?? {})
  const own = effectiveBack({ ...next, pages: [cover] }), pattern = patternOf(own)
  const spots = photoBoxes(next, own, 'back').photos
  pages.push({
    id: uid(), kind: 'back', ...paperOf(coverPaper(own, back.photoIds[0])),
    elements: spots.flatMap((box, i) => (back.photoIds[i] ? [coverPhotoEl(own.design, back.photoIds[i], box, i, 'back')] : [])),
    ...(own.design === 'illustrated' ? { illustration: own.illustration ?? 'mountains' } : {}),
    ...(pattern ? { pattern } : {}),
  })
  // The back is filled once the pages are padded, so it is laid out for the side it ends up on.
  // Every word written here records what it said, so the built book is marked ready for a language change.
  return applyPageLook(fillBackCover(items)({ ...next, langReady: true, pages: padToMultipleOf4(pages, stylePaper(next.theme, 'notes')) }))
}
