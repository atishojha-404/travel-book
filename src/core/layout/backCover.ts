// The back cover's parts on the page: finding them, ticking them on and off, moving them when the design changes, keeping
// up with the trip and refilling. Where they go is in backPlaces.ts, making them in backMake.ts.
import { isBackElement, isBackPhoto, isBackText, partOfText, partOfWords } from '../backRoles'
import { coverSlots, isCoverPhoto, isUsualCrop, laidPhotos, placedPhotos, type PhotoEl } from '../coverPhotos'
import { rendered } from '../language'
import type { MediaItem } from '../media'
import { BACK_LINES, type BackChoice, type BackPart, type Book, type Box, type CoverChoice, type Element, type Stroke } from '../model'
import type { Op } from '../ops'
import { effectiveBack, restyleText, roleDefault, sizeFactor, type StyledCover } from '../styles'
import { safeBox } from '../units'
import { backElements, barStrokes, isWanted, makePart, showsPhoto, stripPhotos } from './backMake'
import {
  LEAST_SCALE, ORDER, PARTS_H, appFactor, appTexts, appWords, backBlurb, backFacts, backSpots, blurbPt, blurbSaid, fitBlurb, hasOwnArea, ownArea, partOfPiece,
  near, sameBox, scaleOf, spotOf, stripCell, type Piece, type Side, type Strip, type Words,
} from './backPlaces'
import { photoBoxes } from './coverLayout'
import { POLAROID_ASPECT, polaroidFit, tapeFit, tiltFor } from './diary'
import { pageSide } from './spreads'

export { backElements } from './backMake'
export { CLOSING, MADE_WITH, UNTIL, backBlurb, backFacts, blurbSaid, factsSaid } from './backPlaces'
export { isBackElement }
type TextEl = Extract<Element, { type: 'text' }>

// ---------------------------------------------------------------------------------------------------------------
// Finding the parts on a page

const middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

/**
 * What each app-made element of the back is. A line that nothing names any more, re-worded and translated before lines
 * noted their part, is taken for the one that is missing and whose place it is nearest to.
 */
function piecesOf(book: Book, els: readonly Element[], side: Side): Map<Element, Piece> {
  const out = new Map<Element, Piece>()
  const unknown: TextEl[] = []
  const strip = new Set(els.filter(isBackPhoto).map((e) => `${e.id}.tape`))
  for (const e of els) {
    if (isBackPhoto(e) || (e.type === 'tape' && strip.has(e.id))) out.set(e, 'photos')
    else if (e.type === 'doodle' && e.role === 'back-barcode') out.set(e, 'barcode')
    else if (isBackText(e)) {
      const part = partOfText(e)
      if (part) out.set(e, part === 'barcode' ? 'year' : part)
      else unknown.push(e)
    }
  }
  if (!unknown.length) return out
  const spots = backSpots(book, effectiveBack(book), side, appWords(book))
  for (const e of unknown) {
    const found = new Set(out.values()), at = middle(e.box)
    const far = (p: 'facts' | 'until' | 'made' | 'year') => { const spot = spotOf(spots, p), to = spot && middle(spot.box); return to ? Math.hypot(to.x - at.x, to.y - at.y) : Infinity }
    const missing = (['facts', 'until', 'made', 'year'] as const).filter((p) => !found.has(p))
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
  const on = new Set([...page?.pieces.values() ?? []].map(partOfPiece))
  const spots = backSpots(book, choice, page?.side ?? 'left', page ? pageWords(book, page.pieces) : appWords(book))
  const problem = (part: BackPart): string | null => {
    if ((part === 'facts' && !backFacts(book)) || (part === 'photos' && !book.backCover?.keptStrip && !stripPhotos(book, choice, items).length)) return 'Nothing to show yet'
    return spots[part] ? null : 'No room with this design'
  }
  return Object.fromEntries(ORDER.map((part) => [part, on.has(part) ? { on: true, problem: null } : { on: false, problem: problem(part) }])) as BackParts
}

/**
 * Take a part off the back, or put it in its usual place, the photos as the owner left them if they were put away;
 * nothing else on the page changes. What is so already returns the same book, but a year without its bars gets them.
 */
export const setBackPart = (part: BackPart, on: boolean, items: MediaItem[]): Op => b => {
  const page = backPage(b)
  if (!page) return b
  const now = backParts(b, items)[part]
  const { i, els, side, pieces } = page
  const has = (p: Piece) => els.some((e) => pieces.get(e) === p)
  const onlyBars = on && part === 'barcode' && has('year') && !has('barcode')
  if ((now.on === on && !onlyBars) || (on && now.problem)) return b
  const isPart = (e: Element) => { const p = pieces.get(e); return p !== undefined && partOfPiece(p) === part }
  const saved = b.backCover ?? {}, choice = effectiveBack(b)
  if (!on) {
    const next = withBackChoice(b, { ...saved, off: [...without(saved.off, part), part], taken: without(saved.taken, part), ...(part === 'photos' ? { strip: undefined } : {}) })
    return withElements(next, i, els.filter((e) => !isPart(e)))
  }
  const next = withBackChoice(b, { ...saved, off: without(saved.off, part), taken: without(saved.taken, part), ...(part === 'photos' ? { keptStrip: undefined, ...(showsPhoto(choice) ? { strip: true as const } : {}) } : {}) })
  const spots = backSpots(b, choice, side, pageWords(b, pieces))
  const made = part === 'photos' && saved.keptStrip ? broughtBack(saved.keptStrip, choice, spots.photos!) : makePart(b, choice, part, spots, items)
  return withElements(next, i, withPart(els, pieces, part, onlyBars ? made.filter((e) => e.type === 'doodle') : made))
}

// ---------------------------------------------------------------------------------------------------------------
// Another design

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

/** The strip's photos in an even row, each the size and shape the app gives them. */
function isRow(photos: readonly PhotoEl[]): boolean {
  const at = photos.map((e) => middle(e.box)), { w } = photos[0].box
  return photos.every((e, i) => near(e.box.w, w) && near(e.box.h, w * POLAROID_ASPECT) && near(at[i].y, at[0].y) && (i < 2 || near(at[i].x - at[i - 1].x, at[1].x - at[0].x)))
}

/** The place of photo `i` of `n`, turned by `rotation`, in the strip's row `z`. */
function rowPlace(z: Strip, n: number, i: number, rotation: number) {
  // Only how far it leans counts for the room it takes; more than three photos share the room of three.
  const lean = (Math.asin(Math.abs(Math.sin((rotation * Math.PI) / 180))) * 180) / Math.PI
  return polaroidFit(stripCell(n > 3 ? { ...z, cw: (3 * z.cw) / n } : z, n, i), lean, z.w)
}
const isInRow = (z: Strip, e: PhotoEl): boolean => [1, 2, 3].some((n) => Array.from({ length: n }, (_, i) => rowPlace(z, n, i, e.rotation).box).some((box) => sameBox(box, e.box)))

/** Whether the tape is on its photo as the app puts it. */
function isTaped(e: PhotoEl, tape: Element | undefined): boolean {
  const { x, y } = middle(e.box), at = tapeFit(x, y, e.box.w, e.box.h, e.rotation)
  return !!tape && near(tape.rotation, at.rotation) && sameBox(tape.box, at.box)
}

const tapeOf = (strip: readonly Element[], e: PhotoEl): Element | undefined => strip.find((t) => t.id === `${e.id}.tape`)

/**
 * Whether the owner edited the strip itself: a photo swapped, captioned, cropped, turned, moved or without its tape, or
 * one framed or coloured unlike the others. What a whole-book change gives them all, or a photo missing, is no edit.
 */
function isEditedStrip(strip: readonly Element[], rowsNow: readonly (Strip | null)[]): boolean {
  const photos = strip.filter(isBackPhoto), [one] = photos
  if (!isRow(photos) || (photos.length === 1 && !rowsNow.some((z) => z && isInRow(z, one)))) return true
  return photos.some((e) => !!e.caption || !isUsualCrop(e.crop) || !near(e.rotation, tiltFor(e.photoId)) || !isTaped(e, tapeOf(strip, e))
    || e.frame !== one.frame || e.filter !== one.filter || e.brighten !== one.brighten)
}
/** Whether a strip the owner did not edit is also without whole-book changes, so that a new one would be just like it. */
const isPlainStrip = (strip: readonly Element[]): boolean => strip.every((e) => !isBackPhoto(e) || (e.frame === 'polaroid' && !e.filter && !e.brighten))

/** The strip with the photos that `moves` says, and their tapes, in the row `z`; one that is there already stays the same element. */
function inRow(strip: readonly Element[], z: Strip, moves: (e: PhotoEl) => boolean): Element[] {
  const photos = strip.filter(isBackPhoto)
  return strip.map((e): Element => {
    const i = photos.findIndex((p) => p === e || `${p.id}.tape` === e.id), photo = photos[i]
    if (!photo || !moves(photo)) return e
    const { box, cx, cy } = rowPlace(z, photos.length, i, photo.rotation)
    if (sameBox(box, photo.box)) return e
    if (e === photo) return { ...photo, box }
    if (isTaped(photo, e)) return { ...e, ...tapeFit(cx, cy, box.w, box.h, photo.rotation) } as Element
    const was = middle(photo.box)
    return { ...e, box: { ...e.box, x: e.box.x + cx - was.x, y: e.box.y + cy - was.y } }
  })
}

/** A strip that was put away, back on a page of the design `to`: as it was, but in the row if it was in one or the design has other things around it. */
const broughtBack = (strip: readonly Element[], to: CoverChoice, z: Strip): Element[] => {
  const row = isRow(strip.filter(isBackPhoto))
  return inRow(strip, z, () => row || hasOwnArea(to))
}

/** Whether a line still says and looks as the app made it for `cover`. */
function isAppLine(book: Book, e: TextEl, piece: Piece, cover: CoverChoice): boolean {
  const { font, color } = roleDefault(book.theme, cover, e.role ?? null, 'back')
  if (e.font !== font || !sameColour(e.color, color)) return false
  if (piece === 'year') return e.text === book.dateRange?.[0].slice(0, 4)
  return e.said ? e.text === rendered(book, e.said) : partOfWords(e.text) === piece
}

/**
 * The back page, laid out in `old`, changed to what the choice of `b` says. Without `photos` its design and area are
 * what they were, and only what is still in the app's colours is recoloured. Otherwise `photos` take the place of
 * those its design showed, and the parts still where and as big as the app put them move to the places the new design
 * gives them; wording, fonts and colours the owner set stay, and so does everything the owner moved, sized or added.
 * On a back with its own design, an untouched line the design has no room for goes and is noted as taken, to come back
 * with a design that has. A strip without room is put away.
 */
export function relayBack(old: Book, b: Book, photos: Element[] | null, items: MediaItem[]): Book {
  const page = backPage(old)
  if (!page) return b
  const { i, side, pieces } = page
  const from = effectiveBack(old), to = effectiveBack(b), own = !!b.backCover?.design
  const recoloured = (e: Element) => restyleBackElement(e, { style: b.theme, cover: from }, { style: b.theme, cover: to })
  if (!photos) {
    const els = page.els.map(recoloured)
    return els.every((e, j) => e === page.els[j]) ? b : withElements(b, i, els)
  }

  const words = pageWords(b, pieces)
  const was = backSpots(b, from, side, words), now = backSpots(b, to, side, words)
  const saved = b.backCover ?? {}
  const taken = new Set(saved.taken), laid = { ...saved.laid }
  let { strip: hasStrip, keptStrip } = saved

  let els = page.els
  const at = els.findIndex(isCoverPhoto)
  els = els.filter((e) => !isCoverPhoto(e))
  els.splice(Math.max(0, at), 0, ...photos)

  // Between two designs that leave the whole page, a strip has no place only because the blurb has longer words now:
  // both stay as they are then.
  const wholePage = !hasOwnArea(from) && !hasOwnArea(to)
  const strip = els.filter((e) => pieces.get(e) === 'photos')
  const cramped = strip.length > 0 && wholePage && !now.photos
  if (strip.length && !cramped) {
    const edited = isEditedStrip(strip, [was.photos, backSpots(b, from, side, appWords(b)).photos])
    if (now.photos && (!showsPhoto(to) || edited || hasStrip)) {
      if (edited && showsPhoto(to)) hasStrip = true
      const row = isRow(strip.filter(isBackPhoto))
      const moved = inRow(strip, now.photos, (e) => row || hasOwnArea(to) || (!!was.photos && isInRow(was.photos, e)))
      moved.forEach((e) => pieces.set(e, 'photos'))
      els = els.map((e) => moved[strip.indexOf(e)] ?? e)
    } else {
      if (edited) hasStrip = true
      if (!own || edited || !isPlainStrip(strip)) keptStrip = strip
      if (own) taken.add('photos')
      els = els.filter((e) => !strip.includes(e))
    }
  }

  // The first of each is the app's; a copy the owner made stays where it is.
  const firsts = new Map<Element, number | null>(), seen = new Set<Piece>()
  for (const e of els) {
    const piece = pieces.get(e)
    if (!piece || piece === 'photos' || seen.has(piece) || (e.type !== 'text' && e.type !== 'doodle')) continue
    seen.add(piece)
    firsts.set(e, appFactor(b, e, piece, from, side, saved.laid))
  }
  // With none of them in a place of the app's, the page was laid out for another size or margins.
  const otherSize = firsts.size > 2 && [...firsts.values()].every((f) => f === null)
  els = els.flatMap((e): Element[] => {
    const piece = pieces.get(e), factor = firsts.get(e)
    let out = own && e.type === 'text' && piece && !e.part ? { ...e, part: partOfPiece(piece) } : e
    if (piece && piece !== 'photos' && !(cramped && piece === 'blurb') && (factor || (otherSize && firsts.has(e)))) {
      const z = spotOf(now, piece)
      if (!z && own && e.type === 'text' && isAppLine(b, e, piece, from)) { taken.add(partOfPiece(piece)); return [] }
      if (z && !sameBox(e.box, z.box)) out = out.type === 'doodle' ? { ...out, box: z.box, strokes: movedBars(b, out.strokes, out.box, z.box) } : { ...out, box: z.box }
      if (z?.pt !== undefined && factor && out.type === 'text') {
        if (!near(out.sizePt, z.pt * factor)) out = { ...out, sizePt: z.pt * factor }
        if (piece !== 'year' && piece !== 'barcode') {
          if (z === now.tightMade || !appTexts(b, piece, out.said).includes(out.text)) laid[piece] = { box: z.box, pt: z.pt }
          else delete laid[piece]
        }
      }
    }
    out = recoloured(out)
    if (piece) pieces.set(out, piece)
    return [out]
  })

  const isThere = (part: BackPart) => els.some((e) => { const p = pieces.get(e); return p && partOfPiece(p) === part })
  const settled = withBackChoice(b, { ...saved, strip: hasStrip })
  for (const part of ORDER) {
    const away = part === 'photos' ? keptStrip : undefined
    if ((!taken.has(part) && !away) || !now[part] || !isWanted(settled, to, part) || isThere(part)) continue
    const made = away ? broughtBack(away, to, now.photos!) : makePart(settled, to, part, now, items)
    if (!made.length) continue
    els = withPart(els, pieces, part, made)
    for (const e of made) pieces.set(e, part === 'barcode' && e.type === 'text' ? 'year' : part)
  }
  for (const part of ORDER) if (isThere(part)) taken.delete(part)
  for (const line of BACK_LINES) if (!isThere(line)) delete laid[line]
  if (isThere('photos')) keptStrip = undefined
  const next = withBackChoice(b, { ...saved, strip: hasStrip, keptStrip, taken: ORDER.filter((p) => taken.has(p)), laid: Object.keys(laid).length ? laid : undefined })
  return els.length === page.els.length && els.every((e, j) => e === page.els[j]) ? next : withElements(next, i, els)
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
  // What was put away stays so while there is no strip on the page; the lines are the app's again.
  const { keptStrip, laid: _laid, ...saved } = b.backCover ?? {}
  void _laid
  const away = filled.pages[i].elements.some(isBackPhoto) ? {} : { keptStrip }
  if (!own) return b.backCover ? withBackChoice(filled, { ...saved, ...away }) : filled
  // What a design leaves out may come back with another; a part with nothing to show was not taken.
  const missing = backParts(filled, items), off = b.backCover?.off ?? []
  const taken = ORDER.filter((p) => !off.includes(p) && !missing[p].on && missing[p].problem !== 'Nothing to show yet')
  return withBackChoice(filled, { ...saved, ...away, ...(photos.length ? { photoIds: undefined, ...notes } : {}), taken })
}
