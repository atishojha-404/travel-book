// Crew and book-info edits as ops. They refresh only what is generated from that data (the crew
// page, the dedication placeholder, the cover title, the back cover's blurb) and never re-run autoLayout, so the user's
// edits on every other page survive.
import { refreshBackBlurb } from './layout/backCover'
import { refitWords } from './layout/coverWords'
import { layoutCrewPage, layoutDedicationPage } from './layout/diary'
import { rendered } from './language'
import type { Op } from './ops'
import type { Book, Box, CrewMember, Element, Page } from './model'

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

/** Replace the generated elements of the first page of `kind`; the user's own stay on top, or behind where they were put. */
function refresh(b: Book, kind: Page['kind'], fresh: Page, generated: (e: Element) => boolean): Book {
  const i = b.pages.findIndex((p) => p.kind === kind)
  if (i < 0) return b
  const cur = b.pages[i]
  // Of two stamps that read as the app's, one is a copy the person made: the first is the app's.
  const stamp = cur.elements.find((e) => e.type === 'stamp' && generated(e))
  const isApps = (e: Element) => generated(e) && (e.type !== 'stamp' || e === stamp)
  const from = Math.max(0, cur.elements.findIndex(isApps))
  const pages = b.pages.slice()
  pages[i] = { ...cur, elements: [...cur.elements.slice(0, from), ...fresh.elements, ...cur.elements.slice(from).filter((e) => !isApps(e))] }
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
