// Splitting a long book into volumes at export: where the cuts go, what a volume is called and the pages each holds.
// Pure functions over a copy's pages (see pagesForCopy), so the export run and its tests need no PDF code.
import { coverSpots, hasLinePlaces, linePt } from '../layout/coverLayout'
import { LEAST_PT, placed, readsAsIs, sharedBand, wholeLine } from '../layout/addedLines'
import { text } from '../layout/diary'
import { isPanoramaHalf } from '../layout/panorama'
import { langOf, volumeLine, type LangId } from '../lang'
import { padToMultipleOf4 } from '../layout/spreads'
import { LINE_HEIGHT, PT_TO_MM } from '../style'
import { coverChoice, roleDefault, stylePaper } from '../styles'
import { onPage } from '../units'
import { uid, type Book, type Box, type Element, type Page } from '../model'

/** How far from the ideal point a day start may be and still win over a nearer point mid-day. */
const DAY_REACH = 4

/** The body: the pages after the last crew or dedication page (else the cover) and before the back page. */
function bodyRange(pages: Page[]): { start: number; end: number } {
  let start = 0
  pages.forEach((p, i) => { if (p.kind === 'crew' || p.kind === 'dedication') start = i })
  const back = pages.length && pages[pages.length - 1].kind === 'back' ? pages.length - 1 : pages.length
  return { start: start + 1, end: back }
}

/** Odd indices (a volume starts at a left page) with a body page before and after, never between panorama halves. */
function usablePoints(pages: Page[]): number[] {
  const { start, end } = bodyRange(pages)
  const out: number[] = []
  for (let i = start + 1; i < end; i++) {
    if (i % 2 === 1 && !pages[i].elements.some(e => isPanoramaHalf(e) && e.type === 'photo' && e.panorama?.half === 'right')) out.push(i)
  }
  return out
}

/** 1 plus the number of usable split points. */
export const maxVolumes = (pages: Page[]): number => usablePoints(pages).length + 1

const startsDay = (pages: Page[], i: number): boolean => {
  const a = pages[i].day, b = pages[i - 1].day
  return a !== undefined && b !== undefined && a !== b
}

/**
 * The indices where volumes 2..count begin, sorted. Each cut is aimed at an even share of the pages still to go
 * (recomputed after every cut) and lands on a day start within 4 pages of it if there is one, else on the nearest
 * usable point; ties go to the earlier point. `count` is clamped to maxVolumes.
 */
export function splitPoints(pages: Page[], count: number): number[] {
  const usable = usablePoints(pages)
  const cuts = Math.min(Math.max(1, Math.floor(count)), usable.length + 1) - 1
  const points: number[] = []
  let from = 0
  for (let left = cuts; left > 0; left--) {
    const ideal = from + (pages.length - from) / (left + 1)
    // Leave room for the cuts still to come after this one.
    const after = usable.filter(i => i > from)
    const room = after.slice(0, after.length - (left - 1))
    const nearest = (xs: number[]) => xs.reduce((best, i) => (Math.abs(i - ideal) < Math.abs(best - ideal) ? i : best), xs[0])
    const days = room.filter(i => Math.abs(i - ideal) <= DAY_REACH && startsDay(pages, i))
    from = nearest(days.length ? days : room)
    points.push(from)
  }
  return points
}

/** "Volume 2 · Days 7–12", "Volume 2 · Day 7" or "Volume 2" (in `lang`), from the days on the volume's pages. */
export function volumeLabel(v: number, pages: Page[], lang: LangId = 'en'): string {
  const days = pages.flatMap(p => (p.day === undefined || p.kind === 'cover' || p.kind === 'back' ? [] : [p.day]))
  if (!days.length) return volumeLine(lang, v, null, null)
  return volumeLine(lang, v, Math.min(...days), Math.max(...days))
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

type TextEl = Extract<Element, { type: 'text' }>
/** The size (pt) of the volume line on a label, which covers a little of the photo it could not avoid. */
const LABEL_PT = 11

/**
 * The cover with the volume line under the title (under the dates when there are some), or in the place its design keeps
 * for it. On the old designs with the title at the top it is made smaller to keep off what is there, and goes on a paper
 * label where it can't; on a photo cover it shares the dark band with a friend's name.
 */
function coverWithVolume(book: Book, cover: Page, label: string, v: number): Page {
  const choice = coverChoice(book)
  // The old designs with the title at the top have no place of their own for it: it goes where it always did.
  const hasPlace = hasLinePlaces(choice)
  const hasDates = hasPlace ? cover.elements.some(e => e.type === 'text' && e.role === 'dates') : !!book.dateRange
  // With the title and the dates, on the page these were laid out for.
  const spots = coverSpots(hasPlace ? onPage(book, choice.wordsOn) : book, choice, hasDates)
  const titleSize = Math.min(48, spots.title.h * 2.2)
  const above = hasDates ? spots.dates : spots.title
  const top = above.y + above.h
  // The title's colour, so the line reads on the cover as the title does (cream on dark cloth, kraft and photos).
  const title = cover.elements.find(e => e.type === 'text' && e.role === 'title')
  const ink = title?.type === 'text' ? title.color : roleDefault(book.theme, choice, 'title', 'cover').color
  const line = (pt: number) => {
    const box = hasPlace ? spots.volume : { x: above.x, y: top, w: above.w, h: pt * PT_TO_MM * LINE_HEIGHT }
    // text() scales by the font; the size on the cover is the point size asked for.
    return { ...text(book, box, label, null, pt, { align: 'center', color: ink }, choice), sizePt: pt }
  }
  const usual = Math.min(16, Math.max(9, titleSize * 0.4))
  let size = usual
  let el = line(size)
  const withLines = (...lines: Element[]): Page => ({ ...cover, elements: [...cover.elements.filter(e => !lines.some(l => l.id === e.id)), ...lines] })
  // In its own place it is made to fit that, whatever the owner has put there.
  if (hasPlace) return withLines({ ...el, sizePt: linePt(label, el.font, el.box, size).pt })
  // A friend's name on a photo cover's dark band, where nothing made it move, shares the room there.
  const name = cover.elements.find((e): e is TextEl => e.type === 'text' && e.role === 'copy-name')
  if (choice.design === 'photo' && name && !name.label) {
    const without = { ...cover, elements: cover.elements.filter(e => e !== name) }
    const shared = sharedBand(book, name, el, v, langOf(book))
    if (shared.every(e => readsAsIs(book, without, e))) return withLines(...shared)
  }
  while (size > LEAST_PT && (cover.elements.some(e => overlaps(el.box, e.box)) || !readsAsIs(book, cover, el))) {
    size = Math.max(LEAST_PT, size - 0.5)
    el = line(size)
  }
  if (readsAsIs(book, cover, el)) return withLines(el)
  return withLines(placed(book, cover, line(usual), wholeLine(label, el.font), LABEL_PT))
}

/**
 * Each volume's full page list from a copy's pages: its cover with the volume line, the front matter (volume 1
 * only), its body pages, then the back page, padded to a multiple of 4. One volume or fewer returns `[copyPages]`.
 */
export function volumePages(book: Book, copyPages: Page[], count: number): Page[][] {
  if (count <= 1) return [copyPages]
  const cuts = splitPoints(copyPages, count)
  if (!cuts.length) return [copyPages]
  const { start, end } = bodyRange(copyPages)
  const cover = copyPages[0], back = copyPages[copyPages.length - 1]
  const notes = stylePaper(book.theme, 'notes')
  const bounds = [start, ...cuts, end]
  return bounds.slice(0, -1).map((from, k) => {
    const body = copyPages.slice(from, bounds[k + 1])
    const label = volumeLabel(k + 1, body, langOf(book))
    const front = k === 0 ? copyPages.slice(1, start) : []
    // Without a back cover the last volume has the last page twice, in its place and as its end: as two pages, for each has a number.
    const last = body.includes(back) ? { ...back, id: uid() } : back
    return padToMultipleOf4([coverWithVolume(book, cover, label, k + 1), ...front, ...body, last], notes)
  })
}
