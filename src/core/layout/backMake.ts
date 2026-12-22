// Making the back cover's parts from the trip, as ordinary elements. Each carries a back role (the photos' tapes an id
// convention), so a part can be found again.
import { coverHeroId, coverPhotoIds } from '../coverPhotos'
import type { Said } from '../lang'
import type { MediaItem } from '../media'
import { uid, type BackPart, type Book, type Box, type CoverChoice, type DoodleEl, type Element, type Stroke, type TextRole } from '../model'
import { effectiveBack, hash, pickTapeColor, roleDefault } from '../styles'
import { BAR, ORDER, appWords, backFacts, backSpots, blurbSaid, factsSaid, stripCell, type BackSpots, type Line, type Side } from './backPlaces'
import { hasNoPhoto } from './coverLayout'
import { polaroid, saidText, text } from './diary'
import { bestMoments } from './specialPages'

type TextEl = Extract<Element, { type: 'text' }>

/** The widths of the barcode's bars (mm). */
const BAR_WIDTHS = [0.35, 0.7, 1.1]

/**
 * Bars across a w x h box, their widths fixed by the title so a book keeps its bars. Each bar is inset by
 * its own half-width at both ends, so with its round caps every bar is exactly h long.
 */
export function barStrokes(book: Book, { w, h }: Box): Omit<Stroke, 'color'>[] {
  const widths = Array.from({ length: BAR.n }, (_, i) => BAR_WIDTHS[hash(book.title + i) % BAR_WIDTHS.length])
  // Across, the bars sit half the widest bar in from each side so the outer ones stay in the box.
  const pad = Math.max(...widths) / 2
  const step = (w - 2 * pad) / (BAR.n - 1)
  return widths.map((widthMm, i) => {
    const fx = (pad + i * step) / w
    return { width: widthMm / Math.max(w, h), pts: [fx, widthMm / 2 / h, fx, 1 - widthMm / 2 / h] }
  })
}
const barcode = (book: Book, box: Box, color: string): DoodleEl =>
  ({ id: uid(), type: 'doodle', box, rotation: 0, strokes: barStrokes(book, box).map((st) => ({ color, ...st })), role: 'back-barcode' })

/** Whether a design shows a photo of the back's own, beside which the strip starts unticked. */
export const showsPhoto = (c: CoverChoice): boolean => !hasNoPhoto(c.design, 'back')

/** The strip's photos: the best moments that are not the front's cover photo or in the back's design, which fills up with other picks. */
export function stripPhotos(book: Book, choice: CoverChoice, items: MediaItem[]): MediaItem[] {
  const used = new Set([coverHeroId(book), ...coverPhotoIds(book, 'back')])
  const best = bestMoments(book, items).map((m) => m.item)
  const picks = new Set(book.picks)
  const all = showsPhoto(choice) ? [...new Set([...best, ...items.filter((i) => picks.has(i.id))])] : best
  return all.filter((i) => !used.has(i.id)).slice(0, 3)
}

/** Notes on the lines among `els`, made for `part`, which part they are. */
const named = (els: Element[], part: BackPart): Element[] => els.map((e) => (e.type === 'text' ? { ...e, part } : e))

/** The elements of one part in its place, its lines noting which it is; none when it has no place or nothing to show. */
export const makePart = (book: Book, choice: CoverChoice, part: BackPart, spots: BackSpots, items: MediaItem[]): Element[] =>
  named(partElements(book, choice, part, spots, items), part)

function partElements(book: Book, choice: CoverChoice, part: BackPart, spots: BackSpots, items: MediaItem[]): Element[] {
  const color = roleDefault(book.theme, choice, 'back-line', 'back').color
  const line = (at: Line, said: Said, role: Extract<TextRole, 'back-blurb' | 'back-line'>, extra: Partial<TextEl> = {}) => [saidText(book, at.box, said, role, at.pt, { color, ...extra })]
  switch (part) {
    case 'blurb': return line(spots.blurb, blurbSaid(book), 'back-blurb')
    case 'photos': {
      const strip = spots.photos, picks = strip ? stripPhotos(book, choice, items) : []
      return picks.flatMap((item, i): Element[] => {
        const [photo, tape] = polaroid(book, stripCell(strip!, picks.length, i), item, strip!.w)
        const tapeId = `${photo.id}.tape`
        return [{ ...photo, role: 'back-photo' }, { ...tape, id: tapeId, color: pickTapeColor(book.theme, tapeId) }]
      })
    }
    case 'facts': return spots.facts && backFacts(book) ? line(spots.facts, factsSaid(book), 'back-line') : []
    case 'until': return line(spots.until, { key: 'until' }, 'back-line', { align: 'left' })
    case 'barcode': {
      const { year } = spots
      const bars = barcode(book, spots.barcode, color)
      return year && book.dateRange ? [bars, text(book, year.box, book.dateRange[0].slice(0, 4), 'back-line', year.pt, { color })] : [bars]
    }
    case 'made': return spots.made ? line(spots.made, { key: 'madeWith' }, 'back-line') : []
  }
}

/** Whether a build or refill makes a part: not one the owner unticked, nor a strip beside the back's own photo unless the owner has it. */
export const isWanted = (book: Book, choice: CoverChoice, part: BackPart): boolean =>
  !book.backCover?.off?.includes(part) && (part !== 'photos' || !showsPhoto(choice) || !!book.backCover?.strip)

/** The parts a build or refill puts on a back page on `side`, each in its place. On a back that follows the front the lines are as they always were. `strip` are the photos to use instead of new ones. */
export function backElements(book: Book, items: MediaItem[], side: Side, strip?: Element[]): Element[] {
  const choice = effectiveBack(book)
  const spots = backSpots(book, choice, side, appWords(book))
  const make = book.backCover?.design ? makePart : partElements
  return ORDER.filter((part) => isWanted(book, choice, part)).flatMap((part) => (part === 'photos' && strip ? strip : make(book, choice, part, spots, items)))
}
