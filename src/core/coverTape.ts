// Which tape on the front cover is the app's own. As built it lies right after the cover photo, and that tells it. Where an
// edit is about to end that, the photo notes it (`tapeId`), so nothing is noted on a cover nobody reordered.
import { hasPolaroid } from './layout/coverLayout'
import { isTaped } from './layout/backStrip'
import { rotatedBounds } from './layout/diary'
import type { Book, Element, Page } from './model'
import { coverChoice } from './styles'

type PhotoEl = Extract<Element, { type: 'photo' }>

/** How far (mm) beyond the photo's rotated bounds the centre of its tape may lie. */
const TAPE_REACH = 10

function isNear(hero: PhotoEl, tape: Element): boolean {
  const r = rotatedBounds(hero.box, hero.rotation), x = tape.box.x + tape.box.w / 2, y = tape.box.y + tape.box.h / 2
  return x >= r.x - TAPE_REACH && x <= r.x + r.w + TAPE_REACH && y >= r.y - TAPE_REACH && y <= r.y + r.h + TAPE_REACH
}

/**
 * Index of the app's tape on the cover photo at `heroIdx`, on or near it; -1 when there is none. It is the one the photo
 * notes; else one just as the app puts it; else, where nothing is noted, the tape right after the photo.
 */
export function heroTapeIndex(els: readonly Element[], heroIdx: number): number {
  const hero = els[heroIdx], next = els[heroIdx + 1]
  if (hero?.type !== 'photo') return -1
  const noted = hero.tapeId === undefined ? -1 : els.findIndex((e) => e.type === 'tape' && e.id === hero.tapeId)
  if (noted >= 0) return isNear(hero, els[noted]) ? noted : -1
  if (next?.type === 'tape' && isTaped(hero, next)) return heroIdx + 1
  const exact = els.findIndex((e) => e.type === 'tape' && isTaped(hero, e))
  if (exact >= 0 || hero.tapeId !== undefined) return exact
  return next?.type === 'tape' && isNear(hero, next) ? heroIdx + 1 : -1
}

const heroOf = (els: readonly Element[]): number => els.findIndex((e) => e.type === 'photo' && e.role === 'cover-hero')

/** The id of the app's tape on the cover photo of `page`; undefined where there is none, or the design has none. */
export function coverTapeId(b: Book, page: Page): string | undefined {
  if (page.kind !== 'cover' || !hasPolaroid(coverChoice(b).design)) return undefined
  return page.elements[heroTapeIndex(page.elements, heroOf(page.elements))]?.id
}

/** `page` after an edit of `was`: the cover photo notes its tape when that no longer lies right after it, or is gone, so that another is not taken for it. A note already there is kept right in any case: an older copy of the app leaves it as it was when it makes a new tape. */
export function withTapeNoted(b: Book, was: Page, page: Page): Page {
  if (page.kind !== 'cover' || page.elements === was.elements) return page
  const i = heroOf(page.elements), hero = page.elements[i]
  if (hero?.type !== 'photo') return page
  const id = coverTapeId(b, was)
  if (id === undefined || hero.tapeId === id || (hero.tapeId === undefined && page.elements[i + 1]?.id === id) || !was.elements.some((e) => e.id === hero.id)) return page
  return { ...page, elements: page.elements.map((e) => (e === hero ? { ...hero, tapeId: id } : e)) }
}

/** The photo without the note, for a design without the tape or with a new one. */
export function withoutTapeNote(e: PhotoEl): PhotoEl {
  if (e.tapeId === undefined) return e
  const { tapeId: _drop, ...rest } = e
  void _drop
  return rest
}
