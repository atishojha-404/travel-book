// The back cover's parts on the page: finding them, ticking them on and off, moving them when the design changes, keeping
// up with the trip and refilling. Where they go is in backPlaces.ts, making them in backMake.ts, and the strip of small
// photos in backStrip.ts.
import { isBackElement, isBackPhoto, isBackText, partOfText, partOfWords } from '../backRoles'
import { coverPhotoIds, coverSlots, isCoverPhoto, laidPhotos, placedPhotos } from '../coverPhotos'
import { rendered } from '../language'
import type { MediaItem } from '../media'
import { sameColour } from '../coverColour'
import { BACK_LINES, type BackChoice, type BackPage, type BackPart, type Book, type Box, type CoverChoice, type Element, type Stroke } from '../model'
import type { Op } from '../ops'
import { renewed } from '../stack'
import { coverChoice, effectiveBack, restyleText, roleDefault, sizeFactor, type StyledCover } from '../styles'
import { widerBy } from '../textLook'
import { middle, near, onPage, pageOf, safeBox, sameBox, samePage } from '../units'
import { backElements, barStrokes, isWanted, makePart, showsPhoto, stripPhotos } from './backMake'
import {
  LEAST_SCALE, ORDER, PARTS_H, appFactor, appTexts, appWords, backBlurb, backFacts, backSpots, blurbPt, blurbSaid, fitBlurb, guessedPage, hasOwnArea, ownArea, partOfPiece,
  scaleOf, spotOf, type Piece, type Side, type Wider, type Words,
} from './backPlaces'
import { broughtBack, findRow, isEditedStrip, isPlainStrip, withPlaces } from './backStrip'
import { photoBoxes } from './coverLayout'
import { pageSide } from './spreads'

export { backElements } from './backMake'
export { CLOSING, MADE_WITH, UNTIL, backBlurb, backFacts, blurbSaid, factsSaid } from './backPlaces'
export { isBackElement }
type TextEl = Extract<Element, { type: 'text' }>

// ---------------------------------------------------------------------------------------------------------------
// Finding the parts on a page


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

/** How much wider the letters of the lines on the page are, for those that are. */
function pageWider(pieces: Map<Element, Piece>): Wider {
  const out: Wider = {}
  for (const [e, p] of [...pieces].reverse()) if (e.type === 'text' && p !== 'photos' && p !== 'barcode' && p !== 'year') out[p] = widerBy(e)
  return out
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

interface Laid { i: number; els: Element[]; side: Side; pieces: Map<Element, Piece> }
function backPage(b: Book): Laid | null {
  const i = b.pages.findIndex((p) => p.kind === 'back')
  if (i < 0) return null
  const els = b.pages[i].elements, side = pageSide(i)
  return { i, els, side, pieces: piecesOf(b, els, side) }
}

/** The first of each line, the year and the barcode: the app's. A copy the owner made is only the owner's. */
function firstLines(els: readonly Element[], pieces: ReadonlyMap<Element, Piece>): Map<Element, Exclude<Piece, 'photos'>> {
  const out = new Map<Element, Exclude<Piece, 'photos'>>(), seen = new Set<Piece>()
  for (const e of els) {
    const piece = pieces.get(e)
    if (!piece || piece === 'photos' || seen.has(piece)) continue
    seen.add(piece)
    out.set(e, piece)
  }
  return out
}

/**
 * The page the back was laid out for: as it notes, else, in an older book, the page as it is now when a line still has the
 * app's place on it, or the one the lines give away; undefined when that can't be told.
 */
function laidPage(b: Book, { els, pieces, side }: Laid): BackPage | undefined {
  const on = b.backCover?.laidOn, now = pageOf(b)
  if (on) return on
  const lines = firstLines(els, pieces), first = effectiveBack(b)
  const isHere = ([e, p]: [Element, Exclude<Piece, 'photos'>]) => (e.type === 'text' || e.type === 'doodle') && appFactor([b], e, p, first, side, b.backCover?.laid) !== null
  const here = [...lines].filter(isHere).length
  if (here === lines.size) return now
  // One line in place does not tell: a wider margin on one side leaves those on the other side where they were.
  const page = guessedPage(b, lines, side)
  return page ? pageOf(page) : here ? now : undefined
}
/** The page `piece` was laid out for, `on` being that of the back. A year has its bars' unless it notes its own. */
const partPage = ({ partsOn }: BackChoice, on: BackPage | undefined, piece: Piece): BackPage | undefined => partsOn?.[piece] ?? partsOn?.[partOfPiece(piece)] ?? on
const onPartPage = (b: Book, on: BackPage | undefined, piece: Piece): Book => onPage(b, partPage(b.backCover ?? {}, on, piece))
/** Whether the back, or a part ticked since, was laid out for another page than the book has now, as far as it notes that. */
export const isBackStale = (b: Book): boolean =>
  [b.backCover?.laidOn, ...Object.values(b.backCover?.partsOn ?? {})].some((on) => on && !samePage(on, pageOf(b)))

/** The book with the page its covers were laid out for noted, before a change of the page that does not lay them out again. */
export function withPageNoted(b: Book): Book {
  const page = !b.backCover?.laidOn && backPage(b)
  const out = page ? withBackChoice(b, { ...b.backCover, laidOn: laidPage(b, page) ?? pageOf(b) }) : b
  const front = coverChoice(b)
  return front.wordsOn || !b.pages.some((p) => p.kind === 'cover') ? out : { ...out, cover: { ...front, wordsOn: pageOf(b) } }
}
const withElements = (b: Book, i: number, elements: Element[]): Book => ({ ...b, pages: b.pages.map((p, j) => (j === i ? { ...p, elements } : p)) })

/** Why a part has nothing to show, which is not the owner having taken it off. */
const NO_CONTENT = 'Nothing to show yet', ALL_USED = 'All your photos are already on the covers'

type BackParts = Record<BackPart, { on: boolean; problem: string | null }>

/** For each part, whether it is on the back page and, when it isn't, why it can't be. */
export function backParts(book: Book, items: MediaItem[]): BackParts {
  const page = backPage(book), choice = effectiveBack(book)
  // A year the owner re-worded is not the app's any more: without the bars, they can be ticked beside it.
  const isOwnYear = (e: Element, p: Piece) => p === 'year' && e.type === 'text' && (book.dateRange ? e.text !== book.dateRange[0].slice(0, 4) : !/^\d{4}$/.test(e.text))
  const on = new Set([...page?.pieces ?? []].filter(([e, p]) => !isOwnYear(e, p)).map(([, p]) => partOfPiece(p)))
  const spots = backSpots(book, choice, page?.side ?? 'left', page ? pageWords(book, page.pieces) : appWords(book), undefined, page ? pageWider(page.pieces) : {})
  const problem = (part: BackPart): string | null => {
    if (part === 'facts' && !backFacts(book)) return NO_CONTENT
    if (part === 'photos' && !book.backCover?.keptStrip && !stripPhotos(book, choice, items).length) {
      // The photos the strip can use, and those the covers show: a front without photos only remembers its cover photo.
      const usable = items.filter((i) => book.picks.includes(i.id)), shown = [...coverPhotoIds(book), ...coverPhotoIds(book, 'back')]
      return usable.length && usable.every((i) => shown.includes(i.id)) ? ALL_USED : NO_CONTENT
    }
    return spots[part] ? null : 'No room with this design'
  }
  return Object.fromEntries(ORDER.map((part) => [part, on.has(part) ? { on: true, problem: null } : { on: false, problem: problem(part) }])) as BackParts
}

/**
 * Take a part off the back, or put it in its usual place, the photos as the owner left them if they were put away;
 * nothing else on the page changes. A year the owner re-worded stays when its bars come back. What is so already returns the
 * same book.
 */
export const setBackPart = (part: BackPart, on: boolean, items: MediaItem[]): Op => b => {
  const page = backPage(b)
  if (!page) return b
  const now = backParts(b, items)[part]
  const { i, els, side, pieces } = page
  if (now.on === on || (on && now.problem)) return b
  const isPart = (e: Element) => { const p = pieces.get(e); return p !== undefined && partOfPiece(p) === part }
  const choice = effectiveBack(b), saved: BackChoice = { ...b.backCover, laidOn: laidPage(b, page) }
  // A part ticked after the page changed is on the page as it is now.
  const here = pageOf(b), pages = { ...saved.partsOn }
  const isNow = saved.laidOn && samePage(saved.laidOn, here)
  const hasYear = els.some((e) => pieces.get(e) === 'year')
  if (part === 'barcode') {
    // A year that stays while its bars come back stays on its own page.
    const yearOn = on && hasYear ? partPage(saved, saved.laidOn, 'year') : undefined
    if (yearOn && !samePage(yearOn, here)) pages.year = yearOn
    else delete pages.year
  }
  if (on && !isNow) pages[part] = here
  else delete pages[part]
  saved.partsOn = Object.keys(pages).length ? pages : undefined
  if (!on) {
    const next = withBackChoice(b, { ...saved, off: [...without(saved.off, part), part], taken: without(saved.taken, part), ...(part === 'photos' ? { strip: undefined, keptStrip: undefined, keptOn: undefined } : {}) })
    return withElements(next, i, els.filter((e) => !isPart(e)))
  }
  const spots = backSpots(b, choice, side, pageWords(b, pieces), undefined, pageWider(pieces))
  const back = part === 'photos' && saved.keptStrip ? broughtBack(b, saved.keptStrip, saved.keptOn, choice, spots.photos!, side) : null
  const made = back?.els ?? makePart(b, choice, part, spots, items).filter((e) => part !== 'barcode' || !hasYear || e.type === 'doodle')
  const next = withBackChoice(b, {
    ...saved, off: without(saved.off, part), taken: without(saved.taken, part),
    ...(part === 'photos' ? { ...(back?.keep ? {} : { keptStrip: undefined, keptOn: undefined }), ...(showsPhoto(choice) ? { strip: true as const } : {}) } : {}),
  })
  // The tapes of photos the owner deleted may still be there.
  const ids = new Set(made.map((e) => e.id)), out = withElements(next, i, withPart(els.filter((e) => !ids.has(e.id)), pieces, part, made))
  // With nothing else to say, a note of the page as it is now says nothing either.
  return isNow && Object.keys(out.backCover ?? {}).length === 1 ? withBackChoice(out, {}) : out
}

/** The parts the owner unticked or deleted from the page. A back that nothing of the app is on was never filled. */
export function partsOff(b: Book, items: MediaItem[]): BackPart[] {
  const now = backParts(b, items), off = b.backCover?.off ?? [], choice = effectiveBack(b)
  const isFilled = ORDER.some((p) => now[p].on)
  return ORDER.filter((p) => !now[p].on && (off.includes(p) || (isFilled && !now[p].problem && isWanted(b, choice, p) && !b.backCover?.taken?.includes(p))))
}

/**
 * What's on the back as a saved look has it: without the parts in `look.off`, and beside a photo of the back's own with the
 * strip only if it says so. Of a part to leave out only what is as the app made it goes: one the owner re-worded, moved,
 * coloured or copied stays, ticked, and a strip that is not as a new one would be is put away. A part without room or
 * content now comes when it has some.
 */
export function setBackParts(b: Book, look: Pick<BackChoice, 'off' | 'strip'>, items: MediaItem[]): Book {
  const choice = effectiveBack(b), beside = showsPhoto(choice), own = !!b.backCover?.design
  const isOn = (part: BackPart) => !look.off?.includes(part) && (part !== 'photos' || !beside || !!look.strip)
  let out = b
  const stays: BackPart[] = []
  for (const part of ORDER) {
    const page = backPage(out)
    if (!page || isOn(part) || !backParts(out, items)[part].on) continue
    const { els, side, pieces } = page
    const saved = out.backCover ?? {}, on = laidPage(out, page)
    const mine = els.filter((e) => { const p = pieces.get(e); return p !== undefined && partOfPiece(p) === part })
    if (part === 'photos') {
      const { home, homeOn, edited } = ownStrip(out, saved, mine, on, side)
      out = setBackPart(part, false, items)(out)
      if (edited || !isPlainStrip(mine)) out = withBackChoice(out, { ...out.backCover, keptStrip: home, keptOn: homeOn })
      continue
    }
    const firsts = firstLines(els, pieces), ink = roleDefault(b.theme, choice, 'back-line', 'back').color
    const isApps = (e: Element) => {
      const piece = firsts.get(e)
      if (!piece || (e.type !== 'text' && e.type !== 'doodle') || appFactor([onPartPage(out, on, piece)], e, piece, choice, side, saved.laid) === null) return false
      return e.type === 'text' ? isAppLine(out, e, piece, choice) : e.strokes.every((st) => sameColour(st.color, ink))
    }
    if (mine.every(isApps)) out = setBackPart(part, false, items)(out)
    else stays.push(part)
  }
  for (const part of ORDER) if (isOn(part)) out = setBackPart(part, true, items)(out)

  const now = backParts(out, items), saved = out.backCover ?? {}
  const off = ORDER.filter((p) => look.off?.includes(p) && !stays.includes(p))
  const waits = (p: BackPart) => !now[p].on && !off.includes(p) && (saved.taken?.includes(p) || now[p].problem === 'No room with this design' || (p === 'photos' && beside))
  return withBackChoice(out, {
    ...saved, off, taken: own ? ORDER.filter(waits) : undefined, ...(beside ? { strip: look.strip && isOn('photos') ? true as const : undefined } : {}),
  })
}

// ---------------------------------------------------------------------------------------------------------------
// Another design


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

/** Whether a line still says and looks as the app made it for `cover`. The app makes none bold, italic or with even edges. */
function isAppLine(book: Book, e: TextEl, piece: Piece, cover: CoverChoice): boolean {
  const { font, color } = roleDefault(book.theme, cover, e.role ?? null, 'back')
  if (e.bold || e.italic || e.justify || e.font !== font || !sameColour(e.color, color)) return false
  if (piece === 'year') return e.text === book.dateRange?.[0].slice(0, 4)
  return e.said ? e.text === rendered(book, e.said) : partOfWords(e.text) === piece
}

/** The strip on the page of `b` as the owner arranged it, the page that was for, and whether the owner edited it. */
function ownStrip(b: Book, { keptStrip, keptOn, partsOn }: BackChoice, strip: Element[], on: BackPage | undefined, side: Side): { home: Element[]; homeOn: BackPage; edited: boolean } {
  const row = findRow(strip, [onPartPage(b, on, 'photos')], side), homeOn = row?.on ?? partsOn?.photos ?? on ?? pageOf(b)
  // In a row for the design's sake, it has the owner's places in what is kept.
  if (keptStrip && row?.all) return { home: withPlaces(strip, keptStrip), homeOn: keptOn ?? homeOn, edited: true }
  return { home: strip, homeOn, edited: !!keptStrip || isEditedStrip(strip, row) }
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
    const laidOn = own && !b.backCover?.laidOn ? laidPage(old, page) : undefined
    const next = laidOn ? withBackChoice(b, { ...b.backCover, laidOn }) : b
    return els.every((e, j) => e === page.els[j]) ? next : withElements(next, i, els)
  }

  const on = laidPage(old, page), here = pageOf(b)
  const words = pageWords(b, pieces)
  const now = backSpots(b, to, side, words, undefined, pageWider(pieces))
  const saved = b.backCover ?? {}
  const taken = new Set(saved.taken), laid = { ...saved.laid }
  let { strip: hasStrip, keptStrip, keptOn } = saved

  let els = page.els
  // The first photos go below the app's parts, but above what the person put behind those.
  const at = Math.max(0, els.findIndex((e) => pieces.has(e) || isBackElement(e)))
  els = els.some(isCoverPhoto) ? renewed(els, isCoverPhoto, photos) : [...els.slice(0, at), ...photos, ...els.slice(at)]

  // Between two designs that leave the whole page, a strip has no place only because the blurb has longer words now:
  // both stay as they are then, unless the page itself has changed.
  const strip = els.filter((e) => pieces.get(e) === 'photos')
  const cramped = strip.length > 0 && !hasOwnArea(from) && !hasOwnArea(to) && !now.photos && !!on && samePage(on, here)
  // One the owner deleted from a design that showed it stays away until it is ticked.
  const isOff = !!saved.off?.includes('photos')
  const deleted = !!keptStrip && !strip.length && !!old.backCover?.design && !taken.has('photos') && !isOff
  if (deleted && !own) keptStrip = keptOn = undefined
  if (strip.length && !cramped) {
    const { home, homeOn, edited } = ownStrip(old, saved, strip, on, side)
    keptStrip = keptOn = undefined
    if (now.photos && (!showsPhoto(to) || edited || hasStrip)) {
      if (edited && showsPhoto(to)) hasStrip = true
      const back = broughtBack(b, home, homeOn, to, now.photos, side)
      if (back.keep) { keptStrip = home; keptOn = homeOn }
      back.els.forEach((e) => pieces.set(e, 'photos'))
      els = els.map((e) => back.els[strip.indexOf(e)] ?? e)
    } else {
      if (edited) hasStrip = true
      if (!own || edited || !isPlainStrip(strip)) { keptStrip = home; keptOn = homeOn }
      if (own) taken.add('photos')
      els = els.filter((e) => !strip.includes(e))
    }
  }

  const firsts = new Map([...firstLines(els, pieces)].map(([e, piece]) => [e, e.type === 'text' || e.type === 'doodle' ? appFactor([onPartPage(old, on, piece)], e, piece, from, side, saved.laid) : null]))
  els = els.flatMap((e): Element[] => {
    const piece = pieces.get(e), factor = firsts.get(e)
    let out = own && e.type === 'text' && piece && !e.part ? { ...e, part: partOfPiece(piece) } : e
    if (piece && piece !== 'photos' && !(cramped && piece === 'blurb') && factor) {
      const z = spotOf(now, piece)
      if (!z && own && e.type === 'text' && isAppLine(b, e, piece, from)) { taken.add(partOfPiece(piece)); return [] }
      if (z && !sameBox(e.box, z.box)) out = out.type === 'doodle' ? { ...out, box: z.box, strokes: movedBars(b, out.strokes, out.box, z.box) } : { ...out, box: z.box }
      if (z?.pt !== undefined && out.type === 'text') {
        if (!near(out.sizePt, z.pt * factor)) out = { ...out, sizePt: z.pt * factor }
        if (piece !== 'year' && piece !== 'barcode') {
          if (z === now.tightMade || widerBy(out) !== 1 || !appTexts(b, piece, out.said).includes(out.text)) laid[piece] = { box: z.box, pt: z.pt }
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
    const away = part === 'photos' && !deleted ? keptStrip : undefined
    if ((!taken.has(part) && !away) || !now[part] || !isWanted(settled, to, part) || isThere(part)) continue
    const back = away ? broughtBack(b, away, keptOn, to, now.photos!, side) : null
    if (back && !back.keep) keptStrip = keptOn = undefined
    // With the photos of the new design on the page, those of the old one are free for the strip.
    const made = back?.els ?? makePart(withElements(settled, i, els), to, part, now, items)
    if (!made.length) continue
    els = withPart(els, pieces, part, made)
    for (const e of made) pieces.set(e, part === 'barcode' && e.type === 'text' ? 'year' : part)
  }
  for (const part of ORDER) if (isThere(part)) taken.delete(part)
  if (own && keptStrip && !deleted && !isOff && !isThere('photos')) taken.add('photos')
  for (const line of BACK_LINES) if (!isThere(line)) delete laid[line]
  const next = withBackChoice(b, { ...saved, strip: hasStrip, keptStrip, keptOn, laidOn: here, partsOn: undefined, taken: ORDER.filter((p) => taken.has(p)), laid: Object.keys(laid).length ? laid : undefined })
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
  // Fitted for the page the blurb has its place on, so that it is still known as the app's.
  const on = onPartPage(after, laidPage(before, backPage(before)!), 'blurb')
  const own = hasOwnArea(choice)
  const s = own ? ownArea(on, choice, side) : safeBox(on, side)
  const k = own ? Math.max(LEAST_SCALE, Math.min(scaleOf(s), s.h / PARTS_H)) : scaleOf(s)
  const rowTop = backSpots(on, choice, side, appWords(on)).barcode.y
  let laid = after.backCover?.laid
  const elements = page.elements.map((e): Element => {
    if (!stale(e)) return e
    const wider = widerBy(e), factor = sizeFactor('back-blurb', e.font)
    // In a design's own area the blurb's place has a fixed height, and only its size follows its length.
    const { pt, h } = own ? { pt: blurbPt(now, factor, e.box.w, e.box.h, k, wider), h: e.box.h } : fitBlurb(now, factor, e.box.w, e.box.y, rowTop, k, wider)
    const box = { ...e.box, h }
    // Noted, so that it is still known as the app's once it is plain again.
    if (wider !== 1) laid = { ...laid, blurb: { box, pt } }
    return { ...e, text: now, said, sizePt: pt * factor, box }
  })
  return withElements(laid === after.backCover?.laid ? after : withBackChoice(after, { ...after.backCover, laid }), i, elements)
}

/**
 * The book ready for its back to be made anew. A strip the design shows in a row while the owner's arrangement is kept is
 * kept as it is now, in the owner's places.
 */
export function withKeptStrip(b: Book): Book {
  const page = b.backCover?.keptStrip && backPage(b), strip = page ? page.els.filter((e) => page.pieces.get(e) === 'photos') : []
  if (!page || !strip.length) return b
  return withBackChoice(b, { ...b.backCover, keptStrip: withPlaces(strip, b.backCover!.keptStrip!) })
}

/**
 * Fill the back page from the trip, as one op: what an earlier fill made (back roles, the tapes of the back photos
 * it removes and any back tape left without its photo) goes, and a fresh set of every part the owner has not
 * unticked goes in beneath the owner's elements, which stay as they are, or over those put behind them. A strip that was put away comes back if there
 * is room for it, else it stays so. The photos of the back's design stay too.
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
  const { keptStrip, keptOn, laid: _laid, partsOn: _pages, ...saved } = withKeptStrip(b).backCover ?? {}
  void _laid; void _pages
  const side = pageSide(i)
  const room = keptStrip && isWanted(b, choice, 'photos') ? backSpots(b, choice, side, appWords(b)).photos : null
  const back = keptStrip && room ? broughtBack(b, keptStrip, keptOn, choice, room, side) : null
  const parts = backElements(withPhotos, items, side, back?.els)
  const filled = withElements(b, i, renewed(page.elements, (e) => !kept.includes(e), [...photos, ...parts]))
  const next: BackChoice = { ...saved, laidOn: pageOf(b), ...(!back || back.keep ? { keptStrip, keptOn } : {}) }
  if (!own) return b.backCover ? withBackChoice(filled, next) : filled
  // What a design leaves out may come back with another; a part with nothing to show was not taken.
  const missing = backParts(filled, items), off = b.backCover?.off ?? []
  const taken = ORDER.filter((p) => !off.includes(p) && !missing[p].on && missing[p].problem !== NO_CONTENT && missing[p].problem !== ALL_USED)
  return withBackChoice(filled, { ...next, ...(photos.length ? { photoIds: undefined, ...notes } : {}), taken })
}
