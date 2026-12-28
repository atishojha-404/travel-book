// Crew and book-info edits as ops. They refresh only what is generated from that data (the crew
// page, the dedication placeholder, the cover title, the back cover's blurb) and never re-run autoLayout, so the user's
// edits on every other page survive.
import { refreshBackBlurb } from './layout/backCover'
import { refitWords } from './layout/coverWords'
import { layoutCrewPage, layoutDedicationPage } from './layout/diary'
import { rendered } from './language'
import type { Op } from './ops'
import type { Book, Box, CrewMember, Element, Page } from './model'
import { isOwnStamp, renewed } from './stack'
import { sameBox } from './units'

/**
 * The crew stamp autoLayout made: by its record, its first line still the app's in the book's language; unrecorded
 * (built before records), its first line is `CREW` as it was then.
 */
const isCrewStamp = (b: Book, e: Extract<Element, { type: 'stamp' }>): boolean =>
  e.said?.key === 'crewStamp' ? e.lines[0] === rendered(b, e.said).split('\n')[0] : e.lines[0] === 'CREW'

/** Elements autoLayout generates on the crew page of `b`; anything else on it is the user's. */
const isCrewGenerated = (b: Book) => (e: Element): boolean =>
  (e.type === 'text' && (e.role === 'title' || e.role === 'crew-name' || e.role === 'crew-nickname'))
  || (e.type === 'photo' && e.role === 'crew-face')
  || (e.type === 'stamp' && isCrewStamp(b, e))

const isDedicationGenerated = (e: Element): boolean =>
  e.type === 'text' && (e.role === 'dedication-name' || e.role === 'dedication-note' || e.role === 'dedication-signature')

/**
 * A stamp of the app's that the person reworded lies over the one the app makes in its place, as it always has. It is
 * still where the app put it, right after the title: one moved behind that is where the person wants it. In an old book,
 * or after a change of language, it has no record, and is known by the app's own stamp not being there.
 */
function rewordedOnTop(els: Element[], isApps: (e: Element) => boolean, fresh: readonly Element[]): Element[] {
  const isTitle = (e: Element | undefined) => e?.type === 'text' && e.role === 'title'
  const made = fresh.find((e) => e.type === 'stamp'), last = els.findLastIndex(isApps)
  const hasOwn = els.some((e) => e.type === 'stamp' && isApps(e))
  const i = els.findIndex((e) => e.type === 'stamp' && !isApps(e) && !isOwnStamp(e) && (e.said?.key === 'crewStamp' || !hasOwn || (!!made && sameBox(e.box, made.box))))
  if (i < 0 || i > last || !(i ? isTitle(els[i - 1]) : !els.some(isTitle))) return els
  return [...els.slice(0, i), ...els.slice(i + 1, last + 1), els[i], ...els.slice(last + 1)]
}

/** Replace the generated elements of the first page of `kind`; the user's own stay on top, or behind where they were put. */
function refresh(b: Book, kind: Page['kind'], fresh: Page, generated: (e: Element) => boolean): Book {
  const i = b.pages.findIndex((p) => p.kind === kind)
  if (i < 0) return b
  const cur = b.pages[i]
  // Of two stamps that read as the app's, one is a copy the person made: it says so, or in an older book it is the later one.
  const stamps = cur.elements.filter((e) => e.type === 'stamp' && generated(e) && !isOwnStamp(e)), stamp = stamps.find((e) => e.type === 'stamp' && e.said) ?? stamps[0]
  const isApps = (e: Element) => generated(e) && (e.type !== 'stamp' || e === stamp)
  const pages = b.pages.slice()
  pages[i] = { ...cur, elements: renewed(rewordedOnTop(cur.elements, isApps, fresh.elements), isApps, fresh.elements) }
  return { ...b, pages }
}

/** What the crew page draws from a member; a note edit must not touch the page. */
const visible = (c: CrewMember[]) => JSON.stringify(c.map((m) => [m.name, m.nickname ?? '', m.facePhotoId ?? '', m.faceCrop ?? null]))

export const applyCrew = (crew: CrewMember[]): Op => (b) => {
  const next = { ...b, crew }
  if (visible(b.crew) === visible(crew)) return next
  return refreshBackBlurb(b, refresh(next, 'crew', layoutCrewPage(next), isCrewGenerated(b)))
}

export const setBookInfo = (info: { title?: string; author?: string }): Op => (b) => {
  const title = info.title ?? b.title, author = info.author ?? b.author
  if (title === b.title && author === b.author) return b
  let next: Book = { ...b, title, author }
  if (title !== b.title) {
    next = refitWords(b, {
      ...next,
      pages: next.pages.map((p) => (p.kind !== 'cover' ? p : {
        ...p, elements: p.elements.map((e) => (e.type === 'text' && e.role === 'title' ? { ...e, text: title } : e)),
      })),
    })
  }
  if (author !== b.author) next = refresh(next, 'dedication', layoutDedicationPage(next, null), isDedicationGenerated)
  return next
}

/** Centred square of the shorter side, as fractions of an upright w x h image. */
export function defaultFaceCrop(w: number, h: number): Box {
  if (!w || !h) return { x: 0, y: 0, w: 1, h: 1 }
  return w >= h ? { x: (1 - h / w) / 2, y: 0, w: h / w, h: 1 } : { x: 0, y: (1 - w / h) / 2, w: 1, h: w / h }
}

/**
 * A square (in pixels) centred on (cx, cy), given as fractions of a w x h image. `size` is its side
 * relative to the shorter image side (1 = the largest square); the result is clamped inside the image.
 */
export function faceSquare(w: number, h: number, cx: number, cy: number, size: number): Box {
  if (!w || !h) return { x: 0, y: 0, w: 1, h: 1 }
  const side = Math.min(1, Math.max(0.05, size)) * Math.min(w, h)
  const cw = side / w, ch = side / h
  return {
    x: Math.min(1 - cw, Math.max(0, cx - cw / 2)),
    y: Math.min(1 - ch, Math.max(0, cy - ch / 2)),
    w: cw, h: ch,
  }
}

/** Whether each friend's copy carries "<name>'s copy" on its cover. On is the default and is not saved. */
export const setCopyNameOnCover = (on: boolean): Op => (b) => {
  if ((b.copyNameOnCover !== false) === on) return b
  if (on) {
    const { copyNameOnCover: _drop, ...rest } = b
    void _drop
    return rest
  }
  return { ...b, copyNameOnCover: false }
}
