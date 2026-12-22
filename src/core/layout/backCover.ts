// The back cover's parts on the page: finding them, ticking them on and off, moving them when the design changes, keeping
// up with the trip and refilling. Where they go is in backPlaces.ts, making them in backMake.ts.
import { isBackElement, isBackPhoto, isBackText } from '../backRoles'
import { coverSlots, isCoverPhoto, laidPhotos, placedPhotos } from '../coverPhotos'
import { rendered } from '../language'
import type { MediaItem } from '../media'
import type { BackChoice, BackPart, Book, Box, CoverChoice, Element, Stroke } from '../model'
import type { Op } from '../ops'
import { effectiveBack, restyleText, roleDefault, sizeFactor, type StyledCover } from '../styles'
import { safeBox } from '../units'
import { backElements, barStrokes, isWanted, makePart, showsPhoto, stripPhotos } from './backMake'
import {
  LEAST_SCALE, MADE_WITH, ORDER, PARTS_H, UNTIL, appWords, backBlurb, backFacts, backSpots, blurbPt, blurbSaid, fitBlurb, hasOwnArea, ownArea, partOfPiece,
  scaleOf, stripCell, type Piece, type Side, type Words,
} from './backPlaces'
import { photoBoxes } from './coverLayout'
import { POLAROID_ASPECT, polaroid, polaroidFit, tapeFit } from './diary'
import { pageSide } from './spreads'

export { backElements } from './backMake'
export { CLOSING, MADE_WITH, UNTIL, backBlurb, backFacts, blurbSaid, factsSaid } from './backPlaces'
export { isBackElement }
type TextEl = Extract<Element, { type: 'text' }>

// ---------------------------------------------------------------------------------------------------------------
// Finding the parts on a page

const FACTS_EN = /^\d+ (days?|photos?|places?|km)( · \d+ (days?|photos?|places?|km))*$/

/** Which line of the back a text is, by its record or, from before there were any, its English words; null when neither says. */
function pieceOfLine(e: TextEl): Piece | null {
  switch (e.said?.key) {
    case 'facts': return 'facts'
    case 'until': return 'until'
    case 'madeWith': return 'made'
  }
  if (e.text === UNTIL) return 'until'
  if (e.text === MADE_WITH) return 'made'
  if (/^\d{4}$/.test(e.text)) return 'year'
  return FACTS_EN.test(e.text) ? 'facts' : null
}

const middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

/**
 * What each app-made element of the back is. A line whose words were changed and that has no record is taken for the
 * line that is missing and whose place it is nearest to.
 */
function piecesOf(book: Book, els: readonly Element[], side: Side): Map<Element, Piece> {
  const out = new Map<Element, Piece>()
  const unknown: TextEl[] = []
  const strip = new Set(els.filter(isBackPhoto).map((e) => `${e.id}.tape`))
  for (const e of els) {
    if (isBackPhoto(e) || (e.type === 'tape' && strip.has(e.id))) out.set(e, 'photos')
    else if (e.type === 'doodle' && e.role === 'back-barcode') out.set(e, 'barcode')
    else if (isBackText(e)) {
      const piece = e.role === 'back-blurb' ? 'blurb' : pieceOfLine(e)
      if (piece) out.set(e, piece)
      else unknown.push(e)
    }
  }
  if (!unknown.length) return out
  const spots = backSpots(book, effectiveBack(book), side, appWords(book))
  for (const e of unknown) {
    const found = new Set(out.values()), at = middle(e.box)
    const far = (p: 'facts' | 'until' | 'made' | 'year') => { const to = middle(spots[p]!.box); return Math.hypot(to.x - at.x, to.y - at.y) }
    const missing = (['facts', 'until', 'made', 'year'] as const).filter((p) => spots[p] && !found.has(p))
    if (missing.length) out.set(e, missing.reduce((a, p) => (far(p) < far(a) ? p : a)))
  }
  return out
}

/** The words on the page, the owner's included, and the app's for the parts that are not there. */
function pageWords(book: Book, pieces: Map<Element, Piece>): Words {
  const words = appWords(book)
  for (const [e, p] of [...pieces].reverse()) if (e.type === 'text' && p in words) words[p as keyof Words] = e.text
  return words
}

/** `made`, the elements of `part`, put among `els` where a fill would stack them. */
function withPart(els: readonly Element[], pieces: Map<Element, Piece>, part: BackPart, made: Element[]): Element[] {
  const rank = (e: Element) => { const p = pieces.get(e); return p ? ORDER.indexOf(partOfPiece(p)) : isCoverPhoto(e) ? -1 : null }
  const mine = ORDER.indexOf(part)
  let at = -1
  els.forEach((e, i) => { const r = rank(e); if (r !== null && r <= mine) at = i + 1 })
  if (at < 0) at = Math.max(0, els.findIndex((e) => rank(e) !== null))
  return [...els.slice(0, at), ...made, ...els.slice(at)]
}

// ---------------------------------------------------------------------------------------------------------------
// The parts as the owner sees them

/** The book with its back's saved choice changed; one that says nothing is left out altogether. */
export function withBackChoice(b: Book, choice: BackChoice): Book {
  const kept = Object.fromEntries(Object.entries(choice).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as BackChoice
  const { backCover: _old, ...rest } = b
  void _old
  return Object.keys(kept).length ? { ...rest, backCover: kept } : rest
}

const without = (list: readonly BackPart[] | undefined, part: BackPart): BackPart[] => (list ?? []).filter((p) => p !== part)

interface BackPage { i: number; els: Element[]; side: Side; pieces: Map<Element, Piece> }
function backPage(b: Book): BackPage | null {
  const i = b.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return null
  const els = b.pages[i].elements, side = pageSide(i)
  return { i, els, side, pieces: piecesOf(b, els, side) }
}
const withElements = (b: Book, i: number, elements: Element[]): Book => ({ ...b, pages: b.pages.map((p, j) => (j === i ? { ...p, elements } : p)) })

export type BackParts = Record<BackPart, { on: boolean; problem: string | null }>

/** For each part, whether it is on the back page and, when it isn't, why it can't be. */
export function backParts(book: Book, items: MediaItem[]): BackParts {
  const page = backPage(book), choice = effectiveBack(book)
  const on = new Set([...page?.pieces.values() ?? []])
  const spots = backSpots(book, choice, page?.side ?? 'left', page ? pageWords(book, page.pieces) : appWords(book))
  const problem = (part: BackPart): string | null => {
    if ((part === 'facts' && !backFacts(book)) || (part === 'photos' && !stripPhotos(book, choice, items).length)) return 'Nothing to show yet'
    return spots[part] ? null : 'No room with this design'
  }
  return Object.fromEntries(ORDER.map((part) => [part, on.has(part) ? { on: true, problem: null } : { on: false, problem: problem(part) }])) as BackParts
}

/** Take a part off the back, or put it in its usual place; nothing else on the page changes. What is so already returns the same book. */
export const setBackPart = (part: BackPart, on: boolean, items: MediaItem[]): Op => b => {
  const page = backPage(b)
  if (!page) return b
  const now = backParts(b, items)[part]
  if (now.on === on || (on && now.problem)) return b
  const { i, els, side, pieces } = page
  const isPart = (e: Element) => { const p = pieces.get(e); return p !== undefined && partOfPiece(p) === part }
  const saved = b.backCover ?? {}, choice = effectiveBack(b)
  if (!on) {
    const next = withBackChoice(b, { ...saved, off: [...without(saved.off, part), part], taken: without(saved.taken, part), ...(part === 'photos' ? { strip: undefined } : {}) })
    return withElements(next, i, els.filter((e) => !isPart(e)))
  }
  const next = withBackChoice(b, { ...saved, off: without(saved.off, part), taken: without(saved.taken, part), ...(part === 'photos' && showsPhoto(choice) ? { strip: true as const } : {}) })
  // The year may still be there without its bars.
  const made = makePart(b, choice, part, backSpots(b, choice, side, pageWords(b, pieces)), items)
  return withElements(next, i, withPart(els.filter((e) => !isPart(e)), pieces, part, made))
}

// ---------------------------------------------------------------------------------------------------------------
// Another design

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
const sameBox = (a: Box, b: Box) => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h)
const sameColour = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** An app-made text or barcode of the back moved from one style's and cover's colours and fonts to another's; the owner's own stay. */
export function restyleBackElement(e: Element, from: StyledCover, to: StyledCover): Element {
  if (isBackText(e)) return restyleText(e, from, to, 'back')
  if (e.type !== 'doodle' || e.role !== 'back-barcode') return e
  const was = roleDefault(from.style, from.cover, 'back-line', 'back').color, now = roleDefault(to.style, to.cover, 'back-line', 'back').color
  if (sameColour(was, now) || !e.strokes.some((st) => sameColour(st.color, was))) return e
  return { ...e, strokes: e.strokes.map((st) => (sameColour(st.color, was) ? { ...st, color: now } : st)) }
}

/** The bars for a box of another size, each as thick as before; the owner's own strokes just stretch with it. */
function movedBars(book: Book, strokes: Stroke[], from: Box | null, to: Box): Stroke[] {
  const was = from ? barStrokes(book, from) : []
  const own = strokes.length !== was.length || strokes.some((st, i) => !near(st.width, was[i].width) || st.pts.some((v, j) => !near(v, was[i].pts[j])))
  return own ? strokes : barStrokes(book, to).map((st, i) => ({ ...st, color: strokes[i].color }))
}

/** Whether the strip's photos and tapes are as the app makes them, wherever that was: their crop, frame, tilt and tape, in an even row. */
function isAppStrip(book: Book, strip: readonly Element[], expected: number, items: MediaItem[]): boolean {
  const photos = strip.filter(isBackPhoto)
  if (photos.length !== expected) return false
  const centres = photos.map((e) => middle(e.box))
  if (centres.some((c, i) => !near(c.y, centres[0].y) || (i > 1 && !near(c.x - centres[i - 1].x, centres[1].x - centres[0].x)))) return false
  return photos.every((e, i) => {
    const item = items.find((x) => x.id === e.photoId) ?? { id: e.photoId }
    const [made] = polaroid(book, e.box, item, e.box.w)
    const at = tapeFit(centres[i].x, centres[i].y, e.box.w, e.box.h, e.rotation)
    const tape = strip.find((t) => t.id === `${e.id}.tape`)
    return near(e.rotation, made.rotation) && near(e.box.h, e.box.w * POLAROID_ASPECT) && sameBox(e.crop, made.crop) && e.frame === made.frame
      && !e.caption && !e.filter && !e.brighten && !!tape && near(tape.rotation, at.rotation) && sameBox(tape.box, at.box)
  })
}

/** Whether a line still says and looks as the app made it for `cover`. */
function isAppLine(book: Book, e: TextEl, cover: CoverChoice): boolean {
  const { font, color } = roleDefault(book.theme, cover, e.role ?? null, 'back')
  return e.font === font && sameColour(e.color, color) && (e.said ? e.text === rendered(book, e.said) : pieceOfLine(e) !== null)
}

/**
 * The back page, laid out in `old`, with its parts moved to the places the choice of `b` gives them and recoloured,
 * and `photos` (when given) in place of the photos its design showed. Only a part whose place differs moves; wording,
 * fonts, colours and sizes the owner set stay, and so does everything the owner added. An untouched part the design
 * leaves out goes and is noted as taken; one taken earlier comes back when there is a place for it again.
 */
export function relayBack(old: Book, b: Book, photos: Element[] | null, items: MediaItem[]): Book {
  const page = backPage(old)
  if (!page) return b
  const { i, side, pieces } = page
  const from = effectiveBack(old), to = effectiveBack(b)
  const words = pageWords(b, pieces)
  const was = backSpots(b, from, side, words), now = backSpots(b, to, side, words)
  const saved = b.backCover ?? {}
  const taken = new Set(saved.taken)
  let keepStrip = !!saved.strip

  let els = page.els
  if (photos) {
    const at = els.findIndex(isCoverPhoto)
    els = els.filter((e) => !isCoverPhoto(e))
    els.splice(Math.max(0, at), 0, ...photos)
  }

  const strip = els.filter((e) => pieces.get(e) === 'photos')
  if (strip.length) {
    const own = !isAppStrip(b, strip, stripPhotos(old, from, items).length, items)
    if (own && showsPhoto(to)) keepStrip = true
    if (!own && (!now.photos || (showsPhoto(to) && !keepStrip))) { taken.add('photos'); els = els.filter((e) => !strip.includes(e)) }
  }

  const factor = (e: TextEl) => sizeFactor(e.role ?? null, roleDefault(b.theme, from, e.role ?? null, 'back').font)
  const stripIds = strip.filter(isBackPhoto).map((e) => e.id)
  const placed = new Set<Piece>()
  /** The changed element, still known as the piece it is. */
  const keep = (e: Element, piece: Piece): Element[] => { pieces.set(e, piece); return [e] }
  els = els.flatMap((e): Element[] => {
    const piece = pieces.get(e)
    if (!piece) return [e]
    if (piece === 'photos') {
      const a = was.photos, z = now.photos
      if (!z || (a && near(a.y, z.y) && near(a.w, z.w) && near(a.cx, z.cx))) return [e]
      const photo = isBackPhoto(e) ? e : strip.find((p) => `${p.id}.tape` === e.id)!
      const { box, cx, cy } = polaroidFit(stripCell(z, stripIds.length, stripIds.indexOf(photo.id)), photo.rotation, z.w)
      return keep(e.type === 'photo' ? { ...e, box } : { ...e, ...tapeFit(cx, cy, box.w, box.h, photo.rotation) } as Element, piece)
    }
    // A second copy the owner made stays where it is.
    const first = !placed.has(piece)
    placed.add(piece)
    const a = was[piece], z = now[piece]
    let out = e
    if (first && !z && e.type === 'text' && isAppLine(b, e, from) && (!a || !('pt' in a) || near(e.sizePt, a.pt * factor(e)))) { taken.add(partOfPiece(piece)); return [] }
    if (first && z) {
      const box = 'box' in z ? z.box : z, old = a && ('box' in a ? a.box : a)
      if (!old || !sameBox(old, box)) out = out.type === 'doodle' ? { ...out, box, strokes: movedBars(b, out.strokes, old, box) } : { ...out, box }
      if (out.type === 'text' && a && 'pt' in a && 'pt' in z && a.pt !== z.pt && near(out.sizePt, a.pt * factor(out))) out = { ...out, sizePt: z.pt * factor(out) }
    }
    return keep(restyleBackElement(out, { style: b.theme, cover: from }, { style: b.theme, cover: to }), piece)
  })

  let next = withBackChoice(b, { ...saved, strip: keepStrip || undefined })
  next = withElements(next, i, els)
  for (const part of ORDER) {
    if (!taken.has(part) || !now[part] || !isWanted(next, to, part) || els.some((e) => pieces.get(e) === part)) continue
    const made = makePart(next, to, part, now, items)
    if (!made.length) continue
    taken.delete(part)
    els = withPart(els, pieces, part, made)
    for (const e of made) pieces.set(e, part)
  }
  if (els.length === page.els.length && els.every((e, j) => e === page.els[j])) els = page.els
  next = withBackChoice(next, { ...next.backCover, taken: ORDER.filter((p) => taken.has(p)) })
  return els === page.els ? { ...next, pages: b.pages } : withElements(next, i, els)
}

// ---------------------------------------------------------------------------------------------------------------
// Keeping up with the trip

/**
 * After a crew edit (`before` to `after`): each blurb on the back still as the app wrote it for `before` (its record
 * renders to its text; unrecorded, it reads as `before`'s English blurb) takes `after`'s in the book's language,
 * recorded and refitted in its own box as a fill would. A blurb the owner re-worded stays as it is.
 */
export function refreshBackBlurb(before: Book, after: Book): Book {
  const i = after.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return after
  const said = blurbSaid(after), now = rendered(after, said)
  const english = backBlurb(before)
  // An app-written blurb that does not already read as the new one.
  const stale = (e: Element): e is TextEl =>
    isBackText(e) && e.role === 'back-blurb' && e.text !== now && (e.said ? e.text === rendered(before, e.said) : e.text === english)
  const page = after.pages[i]
  if (!page.elements.some(stale)) return after
  const side = pageSide(i), choice = effectiveBack(after)
  const own = hasOwnArea(choice)
  const s = own ? ownArea(after, choice, side) : safeBox(after, side)
  const k = own ? Math.max(LEAST_SCALE, Math.min(scaleOf(s), s.h / PARTS_H)) : scaleOf(s)
  const rowTop = backSpots(after, choice, side, appWords(after)).barcode.y
  const elements = page.elements.map((e): Element => {
    if (!stale(e)) return e
    const factor = sizeFactor('back-blurb', e.font)
    // In a design's own area the blurb's place has a fixed height, and only its size follows its length.
    const { pt, h } = own ? { pt: blurbPt(now, factor, e.box.w, e.box.h, k), h: e.box.h } : fitBlurb(now, factor, e.box.w, e.box.y, rowTop, k)
    return { ...e, text: now, said, sizePt: pt * factor, box: { ...e.box, h } }
  })
  return withElements(after, i, elements)
}

/**
 * Fill the back page from the trip, as one op: what an earlier fill made (back roles, the tapes of the back photos
 * it removes and any back tape left without its photo) goes, and a fresh set of every part the owner has not
 * unticked goes in beneath the owner's elements, which stay as they are. The photos of the back's design stay too.
 * No back page returns the same book.
 */
export const fillBackCover = (items: MediaItem[]): Op => b => {
  const i = b.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return b
  const page = b.pages[i], choice = effectiveBack(b)
  // Back tapes go with their back photos, and so does one whose photo is no longer on the page (the owner deleted
  // it); a tape whose photo stays is kept with it.
  const staying = new Set(page.elements.filter((e) => e.type === 'photo' && !isBackPhoto(e)).map((e) => `${e.id}.tape`))
  const kept = page.elements.filter((e) => (e.type === 'tape' ? !isBackElement(e) || staying.has(e.id) : !isBackElement(e)))
  const own = !!b.backCover?.design
  // The design's photos stay as the owner left them, with the app's where one is missing.
  const boxes = own ? photoBoxes(b, choice, 'back').photos : []
  const { ids, notes } = laidPhotos(b, 'back', choice, items, true)
  const photos = placedPhotos(coverSlots(b, 'back').els, ids, boxes, choice.design, choice.design, 'back', b.backCover?.photoLooks)
  const withPhotos = withElements(b, i, [...photos, ...kept])
  const parts = backElements(withPhotos, items, pageSide(i))
  const filled = withElements(b, i, [...photos, ...parts, ...kept])
  if (!own) return filled
  // What a design leaves out may come back with another; a part with nothing to show was not taken.
  const missing = backParts(filled, items), off = b.backCover?.off ?? []
  const taken = ORDER.filter((p) => !off.includes(p) && !missing[p].on && missing[p].problem !== 'Nothing to show yet')
  return withBackChoice(filled, { ...b.backCover, ...(photos.length ? { photoIds: undefined, ...notes } : {}), taken })
}
