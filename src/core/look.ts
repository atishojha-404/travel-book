// Book-level look: switching the design, colour, pattern, title place and photos of the front and back covers, and
// applying a whole-book style, while keeping the user's work.
import { isBackElement } from './backRoles'
import { DEFAULT_COVER_COLOUR, isColourDesign } from './coverColour'
import {
  asLaid, asMoved, coverHeroId, coverPage, coverPhotoEls, coverPhotoIds, coverSlots, designProblem, hasGaps, isCoverPhoto, laidPhotos, pickedInto, placedPhotos, rememberLooks,
  savedChoice, shownChoice, withLook, type CoverSlots, type PhotoEl,
} from './coverPhotos'
import { sameBox } from './layout/backPlaces'
import { isBackStale, relayBack, restyleBackElement, withBackChoice } from './layout/backCover'
import {
  collageCount, cornerStickers, coverHero, coverPhotoEl, coverSpots, coverTextPt, hasNoPhoto, hasPolaroid, photoBoxes, titleAtOf, titleBox, titlePlaces, type CoverSide,
} from './layout/coverLayout'
import { rotatedBounds } from './layout/diary'
import type { MediaItem } from './media'
import type { BackChoice, Book, Box, CoverChoice, CoverDesign, Element, IllustrationId, Page, PatternId, StyleId, TitlePlace } from './model'
import { FULL_CROP, setPagePaper, withPaper, type Op } from './ops'
import { CLOTH_COLOURS } from './style'
import { STYLES, coverChoice, coverPaper, effectiveBack, patternOf, pickTapeColor, placeOf, restyleText, samePaper, sizeFactor, splitBack, stylePaper } from './styles'
import { onPage } from './units'

type TextEl = Extract<Element, { type: 'text' }>

export { coverHeroId, coverPhotoIds, designProblem }

/** How far (mm) beyond the hero's rotated bounds the centre of its tape may lie. */
const TAPE_REACH = 10

const isCoverText = (e: Element): e is TextEl & { role: 'title' | 'dates' } => e.type === 'text' && (e.role === 'title' || e.role === 'dates')

/** Index of the hero's tape: the element right after the hero, if it is tape centred on (or near) the hero. */
function heroTapeIndex(els: Element[], heroIdx: number): number {
  const t = els[heroIdx + 1]
  if (heroIdx < 0 || !t || t.type !== 'tape') return -1
  const r = rotatedBounds(els[heroIdx].box, els[heroIdx].rotation)
  const cx = t.box.x + t.box.w / 2, cy = t.box.y + t.box.h / 2
  const ok = cx >= r.x - TAPE_REACH && cx <= r.x + r.w + TAPE_REACH && cy >= r.y - TAPE_REACH && cy <= r.y + r.h + TAPE_REACH
  return ok ? heroIdx + 1 : -1
}

/** Where new cover photos go in the stack: just above the title and dates, below everything else. */
function aboveTexts(els: Element[]): number {
  let at = 0
  els.forEach((e, i) => { if (isCoverText(e)) at = i + 1 })
  return at
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

/**
 * The title or the dates restyled for the new cover, in their new place, and resized when they were still at a size
 * the app gave them. Also that size (pt, in Diary's fonts) when it is not the usual one.
 */
function relaidText(b: Book, e: TextEl & { role: 'title' | 'dates' }, from: CoverChoice, to: CoverChoice, hasDates: boolean): { e: TextEl; fitted?: number } {
  const restyled = restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'cover')
  const box = coverSpots(b, to, hasDates)[e.role]
  // The app sized it for its own wording, for the title it was built with, for a short one, or for wording since
  // changed, which is noted; with the dates there or since deleted; and in the style's font.
  const factor = sizeFactor(e.role, STYLES[b.theme].headingFont)
  const was = [e.text, b.title, ''].flatMap((t) => [true, false].map((dates) => coverTextPt(b, from, dates, e.role, t)))
  const note = from.fitted?.[e.role]
  if (![...was, ...(note === undefined ? [] : [note])].some((pt) => near(pt * factor, e.sizePt))) return { e: { ...restyled, box } }
  const now = coverTextPt(b, to, hasDates, e.role, e.text)
  const at = e.role === 'title' ? titleBox(b, to, hasDates, e.text) : box
  return {
    e: { ...restyled, box: at, ...(near(now * factor, e.sizePt) ? {} : { sizePt: now * factor }) },
    ...(near(now, coverTextPt(b, to, hasDates, e.role, '')) ? {} : { fitted: now }),
  }
}

/** The corner stickers still exactly where the app put them on this cover: per corner, the sticker or undefined. */
function untouchedStickers(b: Book, els: Element[], cover: CoverChoice): (Element | undefined)[] {
  return cornerStickers(b, cover).map((s) => els.find((e) => e.type === 'sticker' && e.stickerId === s.stickerId && near(e.rotation, s.rotation)
    && near(e.box.x, s.box.x) && near(e.box.y, s.box.y) && near(e.box.w, s.box.w) && near(e.box.h, s.box.h)))
}

/**
 * The corner stickers for the new cover: they leave with the old designs when both are as the app put them, come
 * back with an old design if the app took them, and an untouched one changes corners with the title.
 */
function relaidStickers(b: Book, els: Element[], from: CoverChoice, to: CoverChoice): { els: Element[]; stickersOff: boolean } {
  const wasOld = !isColourDesign(from.design), isOld = !isColourDesign(to.design)
  if (!isOld) {
    const own = wasOld ? untouchedStickers(b, els, from) : []
    const take = own.length > 0 && own.every((s) => s !== undefined)
    return { els: take ? els.filter((e) => !own.includes(e)) : els, stickersOff: take || (!wasOld && !!from.stickersOff) }
  }
  if (!wasOld) {
    if (!from.stickersOff) return { els, stickersOff: false }
    // Above what the app places, below what the owner added, as a build stacks them.
    let at = aboveTexts(els)
    const hero = els.findIndex(isCoverPhoto)
    if (hero >= 0) at = Math.max(at, Math.max(hero, heroTapeIndex(els, hero)) + 1)
    return { els: [...els.slice(0, at), ...cornerStickers(b, to), ...els.slice(at)], stickersOff: false }
  }
  if ((titleAtOf(from) === 'bottom') === (titleAtOf(to) === 'bottom')) return { els, stickersOff: false }
  const own = untouchedStickers(b, els, from), boxes = cornerStickers(b, to).map((s) => s.box)
  return { els: els.map((e) => { const i = own.indexOf(e); return i < 0 ? e : { ...e, box: boxes[i] } as Element }), stickersOff: false }
}

/** The photos of `old` that are not on a cover showing `ids`. */
const goneFrom = (old: readonly PhotoEl[], ids: readonly (string | undefined)[]): PhotoEl[] => old.filter((e) => !ids.includes(e.photoId))

interface Relaid { els: Element[]; gone: PhotoEl[]; stickersOff: boolean; fitted?: CoverChoice['fitted'] }
/**
 * The cover's elements moved from one choice's layout to another's, which shows `ids` in its cells (its cover photo
 * first). What the app placed moves; elements without a role stay where they are. Also the photos it took off the cover.
 */
function relayout(b: Book, page: Page, slots: CoverSlots, from: CoverChoice, to: CoverChoice, ids: readonly (string | undefined)[]): Relaid {
  const els = page.elements
  const hasDates = els.some((e) => e.type === 'text' && e.role === 'dates')
  const old = coverPhotoEls(page)
  const heroIdx = els.findIndex((e) => e === old[0])
  const tapeIdx = hasPolaroid(from.design) ? heroTapeIndex(els, heroIdx) : -1
  const [heroId] = ids

  let placed: Element[] = []
  if (hasPolaroid(to.design)) {
    const made = heroId !== undefined ? coverHero(b, to, { id: heroId }, hasDates) : null
    const e = old.find((o) => o.photoId === heroId)
    if (made && e && hasPolaroid(from.design)) {
      // A polaroid to a polaroid: the owner's frame, and the tape or its absence, stay.
      placed = [{ ...e, box: made[0].box, rotation: made[0].rotation }]
      if (tapeIdx >= 0) placed.push({ ...els[tapeIdx], box: made[1].box, rotation: made[1].rotation })
    } else if (made && e) {
      placed = [{ ...e, box: made[0].box, rotation: made[0].rotation, frame: made[0].frame, caption: e.caption ?? '', role: 'cover-hero' }, made[1]]
    } else if (made) placed = [withLook(made[0], from.photoLooks?.[heroId!]), made[1]]
  } else {
    placed = placedPhotos(slots.els, ids, coverSpots(b, to, hasDates).photos, to.design, from.design, 'front', from.photoLooks)
  }

  // The photos take the place in the stack of the first one there was.
  const out: Element[] = []
  const fitted: NonNullable<CoverChoice['fitted']> = {}
  let at = -1
  els.forEach((e, i) => {
    if (i === tapeIdx) return
    if (isCoverPhoto(e)) { if (at < 0) at = out.length; return }
    if (!isCoverText(e)) { out.push(e); return }
    const text = relaidText(b, e, from, to, hasDates)
    if (text.fitted !== undefined) fitted[e.role] = text.fitted
    out.push(text.e)
  })
  if (at < 0) at = aboveTexts(out)
  out.splice(at, 0, ...placed)

  return { ...relaidStickers(b, out, from, to), gone: goneFrom(old, ids), ...(Object.keys(fitted).length ? { fitted } : {}) }
}

/** The cover's app-coloured words for another cover colour; the same array when none changes. */
function recolouredWords(b: Book, els: Element[], from: CoverChoice, to: CoverChoice): Element[] {
  const out = els.map((e) => (isCoverText(e) ? restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'cover') : e))
  return out.every((e, i) => e === els[i]) ? els : out
}

const withFrontPage = (b: Book, cover: CoverChoice, page: Page, next: Page): Book =>
  ({ ...b, cover, pages: b.pages.map((p) => (p === page ? next : p)) })

/** A side's choice without what the last design left it to remember: its photos and how they looked. */
function withoutPhotos<C extends BackChoice>(choice: C): Omit<C, 'photoIds' | 'placedIds' | 'placedOn' | 'keptPhotoId' | 'photoLooks'> {
  const { photoIds: _ids, placedIds: _placed, placedOn: _on, keptPhotoId: _kept, photoLooks: _looks, ...rest } = choice
  void _ids; void _placed; void _on; void _kept; void _looks
  return rest
}

/** What a side remembers besides its slots: the cover photo while `design` does not show it, and how the photos `gone` looked. */
function remembered(b: Book, side: CoverSide, design: CoverDesign, gone: readonly PhotoEl[], ids: readonly (string | undefined)[]): Pick<BackChoice, 'keptPhotoId' | 'photoLooks'> {
  const heroId = coverHeroId(b, side)
  const photoLooks = rememberLooks(savedChoice(b, side).photoLooks, gone, ids.filter((id): id is string => id !== undefined))
  return { ...(heroId && hasNoPhoto(design, side) ? { keptPhotoId: heroId } : {}), ...(photoLooks ? { photoLooks } : {}) }
}

/**
 * The front changed to the choice `to`. A new design, title place or number of photos lays the cover out again, and so
 * does `refill`; the photos no longer shown, and how they looked, are remembered for the next design that shows them.
 * Only a new design or number, or `refill`, fills empty cells.
 */
function changeCover(b: Book, page: Page, to: CoverChoice, items: readonly MediaItem[] = [], refill = false): Book {
  const from = coverChoice(b)
  const newDesign = to.design !== from.design, newCount = to.photoCount !== from.photoCount
  if (!newDesign && !newCount && !refill && titleAtOf(to) === titleAtOf(from)) return withFrontPage(b, to, page, { ...page, elements: recolouredWords(b, page.elements, from, to) })

  const slots = coverSlots(b), laid = slots.shown.length
  const fill = newDesign ? coverHeroId(b) !== null : newCount || refill
  const { stickersOff: _off, fitted: _fitted, ...bare } = withoutPhotos(to)
  void _off; void _fitted
  // A collage made before the book grew keeps its number of photos when only its title moves.
  const choice: CoverChoice = !fill && to.design === 'collage' && laid !== collageCount(b, to) ? { ...bare, photoCount: laid as 2 | 3 | 4 } : bare
  const { ids, notes } = laidPhotos(b, 'front', choice, items, fill)
  const { els, gone, stickersOff, fitted } = relayout(b, page, slots, from, choice, ids)
  return withFrontPage(b, {
    ...choice, ...notes, ...remembered(b, 'front', to.design, gone, ids), ...(fitted ? { fitted } : {}), ...(stickersOff ? { stickersOff: true } : {}),
  }, page, { ...page, elements: els })
}

/**
 * The back changed to the saved choice `to`: its paper, its words' colours and, for a new design or number of
 * photos or with `refill`, where its parts are and its photos, which are remembered as the front's are. With 'page', for
 * the same design on a page changed since, the photos the owner moved stay so in their cells.
 */
function changeBack(b: Book, page: Page, to: BackChoice, items: readonly MediaItem[], refill: boolean | 'page' = false): Book {
  const from = effectiveBack(b)
  const now = effectiveBack({ ...b, backCover: to })
  if (!refill && now.design === from.design && now.photoCount === from.photoCount) return dressBack(b, withBackChoice(b, to), null, page.bgPhotoId ?? null, items)
  const { ids, heroId, notes } = laidPhotos(b, 'back', now, items, true)
  const { els } = coverSlots(b, 'back')
  const made = placedPhotos(els, ids, photoBoxes(b, now, 'back').photos, now.design, from.design, 'back', b.backCover?.photoLooks)
  const placed = refill === 'page' ? asMoved(els, laidCells(b, from), made) : made
  const gone = goneFrom(coverPhotoEls(page), ids)
  return dressBack(b, withBackChoice(b, { ...withoutPhotos(to), ...notes, ...remembered(b, 'back', now.design, gone, ids) }), placed, heroId, items)
}

/** The cells the back's photos were laid out in. */
function laidCells(b: Book, choice: CoverChoice): Box[] {
  const { laidOn, placedOn } = b.backCover ?? {}
  const count = choice.design === 'collage' ? placedOn?.count ?? coverSlots(b, 'back').shown.length as 2 | 3 | 4 : undefined
  const on = choice.design === 'collage' && placedOn ? asLaid(b, 'back') : onPage(b, laidOn)
  return photoBoxes(on, { ...choice, ...(count ? { photoCount: count } : {}) }, 'back').photos
}

/** The back page of `old` made to show what the choice of `b` says: its paper, pattern, picture, parts and, when given, its design's photos. */
function dressBack(old: Book, b: Book, photos: PhotoEl[] | null, heroId: string | null, items: readonly MediaItem[] = []): Book {
  const page = coverPage(b, 'back')
  if (!page) return b
  const from = effectiveBack(old), now = effectiveBack(b)
  const out = setPagePaper(page.id, coverPaper(now, heroId ?? undefined))(b)
  // A picture on a back that follows the front is not the app's: it is left as it was.
  const illustration = now.design === 'illustrated' ? now.illustration ?? 'mountains' : from.design === 'illustrated' || b.backCover?.design ? undefined : page.illustration
  return relayBack(old, setArt(page.id, { illustration, pattern: patternOf(now) })(out), photos, [...items])
}

/** The paper of the front, showing `heroId` on a photo cover, and the back that follows it, for a new design or colour of the front of `old`. */
function repaper(old: Book, b: Book, page: Page, heroId: string | null, items: readonly MediaItem[] = []): Book {
  const cover = coverChoice(b)
  const out = setPagePaper(page.id, coverPaper(cover, heroId ?? undefined))(b)
  const illustration = cover.design === 'illustrated' ? cover.illustration : undefined
  const front = setArt(page.id, { illustration, pattern: patternOf(cover) })(out)
  return front.backCover?.design ? front : dressBack(old, front, null, null, items)
}

/** A page's illustration and pattern, each removed when absent. */
const setArt = (pageId: string, art: Pick<Page, 'illustration' | 'pattern'>): Op => b => ({
  ...b,
  pages: b.pages.map((p) => {
    if (p.id !== pageId || (p.illustration === art.illustration && p.pattern === art.pattern)) return p
    const { illustration: _i, pattern: _p, ...rest } = p
    void _i; void _p
    return { ...rest, ...(art.illustration ? { illustration: art.illustration } : {}), ...(art.pattern ? { pattern: art.pattern } : {}) }
  }),
})

export interface CoverOpts {
  clothColor?: string; illustration?: IllustrationId; color?: string; pattern?: PatternId
  /** The trip's photos, from which a collage takes the best moments. */
  items?: readonly MediaItem[]
  /** How many photos a collage has, null for its usual number; left out, the number it has stays. */
  photoCount?: PhotoCount | null
}
type PhotoCount = NonNullable<CoverChoice['photoCount']>

/** `to` with the number of photos asked for. One that would show as many as `was` does keeps what `was` says, so that nothing is laid out again. */
function withCount(b: Book, was: CoverChoice, to: CoverChoice, count: PhotoCount | null | undefined): CoverChoice {
  if (count === undefined || to.design !== 'collage') return to
  const { photoCount: _count, ...rest } = to
  void _count
  const next: CoverChoice = count ? { ...rest, photoCount: count } : rest
  if (was.design !== 'collage' || collageCount(b, was) !== collageCount(b, next)) return next
  return was.photoCount ? { ...rest, photoCount: was.photoCount } : rest
}

/**
 * Switch the cover to a design, re-laying out the cover page and setting the back page to match, unless the back has
 * a design of its own. Keeps the title and dates wording (and hand-picked fonts, colours and sizes), the photos and
 * everything the user added. The same design and options return the same book, unless a photo was deleted from it, whose place is
 * then filled, and so does a design the book has too
 * few photos for; a change of only a colour, pattern or illustration moves nothing.
 */
export const setCoverDesign = (design: CoverDesign, opts: CoverOpts = {}): Op => b => switchDesign(b, design, opts, coverChoice(b).titleAt)
/** The same with the title in `place`, its usual one when that is left out, in one step: what the owner moved on a cover that already is so stays. */
export const setCoverAs = (design: CoverDesign, opts: CoverOpts, place: TitlePlace | undefined): Op => b => switchDesign(b, design, opts, place)

function switchDesign(b: Book, design: CoverDesign, opts: CoverOpts, place: TitlePlace | undefined): Book {
  const page = coverPage(b)
  const was = coverChoice(b)
  if (!page || (design !== was.design && designProblem(b, design))) return b
  const { titleAt: _at, ...from } = was
  void _at
  const titleAt = place && titlePlaces(design).includes(place) ? place : undefined
  const { choice, same } = designChoice(from, page, design, opts)
  const to = withCount(b, was, { ...choice, ...(titleAt ? { titleAt } : {}) }, opts.photoCount)
  if (same && to.photoCount === was.photoCount && titleAtOf(to) === titleAtOf(was)) return hasGaps(b, 'front') ? changeCover(b, page, to, opts.items, true) : b
  return repaper(b, changeCover(b, page, to, opts.items), page, coverHeroId(b), opts.items)
}

/** A side's choice `was`, on `page`, switched to `design`: what it keeps and starts with, and whether it looks the same. */
function designChoice(was: CoverChoice, page: Page, design: CoverDesign, opts: CoverOpts): { choice: CoverChoice; same: boolean } {
  const { illustration: oldArt, clothColor: oldCloth, ...kept } = was
  const from = was.design
  // The page tells an older book's cloth colour; a back that is not cloth, as its choice says, is a half-saved one.
  const curCloth = from === 'cloth' ? (page.kind === 'back' && page.background !== 'cloth' ? oldCloth : page.paperColor) : undefined
  const curIllustration = from === 'illustrated' ? oldArt ?? page.illustration : undefined
  const onColour = isColourDesign(design)
  const clothColor = design === 'cloth' ? opts.clothColor ?? curCloth ?? (isColourDesign(from) ? oldCloth : undefined) ?? CLOTH_COLOURS.charcoal
    : onColour ? curCloth ?? oldCloth : undefined
  const illustration = design === 'illustrated' ? opts.illustration ?? curIllustration ?? 'mountains' : undefined
  const color = onColour ? opts.color ?? kept.color ?? clothColor ?? DEFAULT_COVER_COLOUR : kept.color
  const pattern = design === 'pattern' ? opts.pattern ?? kept.pattern ?? 'contours' : kept.pattern
  return {
    choice: {
      ...kept, design,
      ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}), ...(color ? { color } : {}), ...(pattern ? { pattern } : {}),
    },
    same: design === from && clothColor === (onColour ? oldCloth : curCloth) && illustration === curIllustration
      && (!onColour || color === (was.color ?? DEFAULT_COVER_COLOUR)) && (design !== 'pattern' || pattern === (was.pattern ?? 'contours')),
  }
}

/**
 * Give the back a design of its own, or with 'same' let it follow the front again. Its parts move to the area the
 * design leaves free; edited wording, fonts, colours and sizes and everything the owner added stay, and its photos,
 * colour and pattern are remembered from design to design. What is chosen already returns the same book, unless a photo
 * was deleted from it, whose place is then filled, or the page does not match the choice, and so does a design the book
 * has too few photos for. When the page size or a margin has changed since the back was laid out, choosing a design, also
 * the one it shows, lays it out again; a change of only a colour, pattern or illustration never does.
 */
export const setBackDesign = (design: CoverDesign | 'same', items: readonly MediaItem[], opts: Omit<CoverOpts, 'items'> = {}): Op => b => {
  const page = coverPage(b, 'back')
  const { design: own, ...saved } = b.backCover ?? {}
  if (!page || (design !== 'same' && design !== own && designProblem(b, design, 'back'))) return b
  const stale = isBackStale(b) && (design !== own || !Object.keys(opts).length)
  const again = (shows: CoverDesign): boolean | 'page' => (!stale ? false : shows === effectiveBack(b).design ? 'page' : true)
  if (design === 'same') {
    if (own) return changeBack(b, page, saved, items, again(effectiveBack({ ...b, backCover: saved }).design))
    // Chosen already, only the parts are laid out again: the paper or photo there may be the owner's.
    return stale ? relayBack(b, b, coverPhotoEls(page), [...items]) : b
  }
  const front = coverChoice(b)
  // An illustrated back starts with the front's picture, if it has one.
  const illustration = opts.illustration ?? (own !== 'illustrated' && front.design === 'illustrated' ? front.illustration : undefined)
  const start = designChoice(own ? effectiveBack(b) : startingBack(b), page, design, { ...opts, illustration })
  const choice = withCount(b, effectiveBack(b), start.choice, opts.photoCount), same = start.same && choice.photoCount === start.choice.photoCount
  const mismatch = design === own && !showsChoice(b, page), repair = mismatch || (design === own && same && hasGaps(b, 'back'))
  if (own && same && !repair && !stale) return b
  return changeBack(b, page, { ...choice, ...splitBack(saved).parts }, items, mismatch || again(design) || repair)
}

/** The designs with photos in places of their own. */
const PLACING: readonly CoverDesign[] = ['split', 'framed', 'window', 'collage']

/** Whether the back page has the paper, picture and kind of photos its own design gives it; a damaged or half-saved file may not. */
function showsChoice(b: Book, page: Page): boolean {
  const choice = effectiveBack(b), want = coverPaper(choice, page.bgPhotoId), photos = coverPhotoEls(page), onPage = photos.length > 0
  // A photo the owner moved is fine; one exactly where another design has it is not.
  const isIn = (design: CoverDesign) => photoBoxes(b, { ...choice, design }, 'back').photos.some((c) => sameBox(c, photos[0].box))
  if (onPage && !isIn(choice.design) && PLACING.some(isIn)) return false
  return page.background === want.background && page.pattern === patternOf(choice)
    && (!want.paperColor || sameColour(page.paperColor ?? '', want.paperColor))
    && (choice.design === 'photo' ? page.bgPhotoId !== undefined && !onPage : !onPage || !hasNoPhoto(choice.design, 'back'))
    && (page.illustration !== undefined) === (choice.design === 'illustrated')
}

/** What a back that follows the front starts its own design from: what it had before, else the front's colour, cloth and pattern. */
function startingBack(b: Book): CoverChoice {
  const saved = splitBack(b.backCover ?? {}).look
  const { design, clothColor, color, pattern } = effectiveBack(b)
  // The grey behind a photo and the cream behind a picture are not colours anybody chose.
  const chosen = color && isColourDesign(coverChoice(b).design)
  return { ...(clothColor ? { clothColor } : {}), ...(chosen ? { color } : {}), ...(pattern ? { pattern } : {}), ...saved, design }
}

/** A side's colour: the colour of a colour design, or the cloth's. Other designs have none, so the book stays as it is. */
const recolour = (b: Book, side: CoverSide, hex: string, set: (design: CoverDesign, opts: CoverOpts) => Op): Book => {
  if (!/^#[0-9a-f]{6}$/i.test(hex) || (side === 'back' && !b.backCover?.design)) return b
  const { design, color = DEFAULT_COVER_COLOUR } = shownChoice(b, side)
  if (design === 'cloth') return sameColour(coverPage(b, side)?.paperColor ?? '', hex) ? b : set('cloth', { clothColor: hex })(b)
  return isColourDesign(design) && !sameColour(color, hex) ? set(design, { color: hex })(b) : b
}
export const setCoverColor = (hex: string): Op => b => recolour(b, 'front', hex, setCoverDesign)
export const setBackColor = (hex: string, items: readonly MediaItem[]): Op => b => recolour(b, 'back', hex, (design, opts) => setBackDesign(design, items, opts))

/** The pattern of a Pattern cover. */
export const setCoverPattern = (pattern: PatternId): Op => b =>
  (coverChoice(b).design === 'pattern' ? setCoverDesign('pattern', { pattern })(b) : b)
export const setBackPattern = (pattern: PatternId, items: readonly MediaItem[]): Op => b =>
  (b.backCover?.design === 'pattern' ? setBackDesign('pattern', items, { pattern })(b) : b)

/** Where the title and dates go; a place the design does not have, or the one they are in, changes nothing. */
export const setTitlePlace = (place: TitlePlace): Op => b => {
  const page = coverPage(b), cover = coverChoice(b)
  if (!page || !titlePlaces(cover.design).includes(place) || titleAtOf(cover) === place) return b
  return changeCover(b, page, { ...cover, titleAt: place })
}

/** How many photos a collage shows. Those there stay; the added ones, also in place of deleted ones, are what it showed there before or the best moments of `items`. */
export const setCollageCount = (n: 2 | 3 | 4, items: readonly MediaItem[]): Op => b => {
  const page = coverPage(b), cover = coverChoice(b)
  if (!page || cover.design !== 'collage' || n > b.photos.length || (n === collageCount(b, cover) && !hasGaps(b, 'front'))) return b
  return changeCover(b, page, { ...cover, photoCount: n }, items, true)
}
export const setBackCollageCount = (n: 2 | 3 | 4, items: readonly MediaItem[]): Op => b => {
  const page = coverPage(b, 'back'), own = b.backCover
  if (!page || own?.design !== 'collage' || n > b.photos.length || (n === collageCount(b, effectiveBack(b)) && !hasGaps(b, 'back'))) return b
  return changeBack(b, page, { ...own, photoCount: n }, items, true)
}

/**
 * Change a photo of the cover, `slot` 0 being the cover photo and the others a collage's: the background on a photo
 * cover, else the photo in its place (made in the design's spot if missing), and in a design without photos the one
 * it remembers. A photo a collage already shows changes places, and one shown before comes back as it looked. The
 * owner's pick is recorded, so a rebuild keeps it.
 */
export const setCoverPhoto = (photoId: string, slot = 0): Op => b => putPhoto(b, 'front', photoId, slot)
/** The same for the back's own photos; a back that follows the front only remembers its photo. */
export const setBackPhoto = (photoId: string, slot = 0): Op => b => putPhoto(b, 'back', photoId, slot)

function putPhoto(b: Book, side: CoverSide, photoId: string, slot: number): Book {
  const page = coverPage(b, side)
  if (!page || !b.photos.some((p) => p.id === photoId)) return b
  const cover = shownChoice(b, side), saved = savedChoice(b, side), { design } = cover
  const { els, shown } = coverSlots(b, side)
  if (slot < 0 || slot >= (design === 'collage' ? Math.max(shown.length, collageCount(b, cover)) : 1)) return b
  if ((hasNoPhoto(design, side) ? coverHeroId(b, side) : shown[slot]) === photoId) return b
  /** The book with this pick recorded, and the cover's page changed. */
  const withPick = (from: Book, next: Page, more: BackChoice = {}): Book => {
    const { photoLooks: _looks, ...rest } = savedChoice(from, side)
    void _looks
    const picked: BackChoice = { ...rest, ...pickedInto(from, side, slot, photoId), ...more }
    return { ...from, ...(side === 'back' ? { backCover: picked } : { cover: { ...picked, design } }), pages: from.pages.map((p) => (p.id === page.id && p !== next ? next : p)) }
  }

  if (hasNoPhoto(design, side)) return withPick(b, page, { keptPhotoId: photoId, ...sameLooks(b, side) })
  if (design === 'photo') {
    return setPagePaper(page.id, { background: page.background, paperColor: page.paperColor, bgPhotoId: photoId, bgFade: page.bgFade ?? 0 })(withPick(b, page, sameLooks(b, side)))
  }
  if (slot >= shown.length) {
    // The book grew since the collage was laid out, so its new cells are made first.
    const grown = side === 'back' ? changeBack(b, page, saved, [], true) : changeCover(b, page, cover, [], true)
    const next = putPhoto(grown, side, photoId, slot)
    return next === grown ? withPick(grown, coverPage(grown, side)!, sameLooks(grown, side)) : next
  }
  const target = els[slot], other = els.find((e, i) => i !== slot && e?.photoId === photoId)
  const look = saved.photoLooks?.[photoId]
  const photoLooks = rememberLooks(saved.photoLooks, target && !other ? goneFrom([target], els.filter((e) => e !== target).map((e) => e?.photoId)) : [], [photoId])
  const looks: BackChoice = photoLooks ? { photoLooks } : {}
  /** `e` in the place of `spot`: a photo already on the cover takes its crop, filter and brightening along. */
  const inPlaceOf = (e: PhotoEl, spot: PhotoEl): PhotoEl => ({ ...e, box: spot.box, rotation: spot.rotation, frame: spot.frame, role: spot.role })
  if (target) {
    // Brighten belongs to the image, so a new photo starts without it; the filter stays, unless the photo had its own look.
    const { brighten: _drop, filter, ...rest } = target
    void _drop
    const fresh: PhotoEl = { ...rest, photoId, crop: { ...FULL_CROP } }
    const chosen = other ? inPlaceOf(other, target) : look ? withLook(fresh, look) : { ...fresh, ...(filter ? { filter } : {}) }
    return withPick(b, { ...page, elements: page.elements.map((e) => (e === target ? chosen : other && e === other ? inPlaceOf(target, other) : e)) }, looks)
  }
  const hasDates = page.elements.some((e) => e.type === 'text' && e.role === 'dates')
  const laid: CoverChoice = design === 'collage' ? { ...cover, photoCount: shown.length as 2 | 3 | 4 } : cover
  // Between the others, also when the page's size has changed since they were laid out.
  const on = design === 'collage' ? asLaid(b, side) : b
  const box = (side === 'back' ? photoBoxes(on, laid, 'back') : coverSpots(on, laid, hasDates)).photos[slot]
  const made: Element[] | null = box ? [coverPhotoEl(design, photoId, box, slot, side)] : coverHero(b, cover, { id: photoId }, hasDates)
  if (!made) return b
  const spot = made[0] as PhotoEl
  made[0] = other ? inPlaceOf(other, spot) : withLook(spot, look)
  // The photos are stacked in the order of their slots.
  const rest = page.elements.filter((e) => e !== other)
  const under = els.findLast((e, i) => i < slot && e && e !== other), over = els.find((e, i) => i > slot && e && e !== other)
  const at = under ? rest.indexOf(under) + 1 : over ? rest.indexOf(over) : side === 'back' ? 0 : aboveTexts(rest)
  return withPick(b, { ...page, elements: [...rest.slice(0, at), ...made, ...rest.slice(at)] }, looks)
}
/** A side's remembered looks, as part of a choice. */
const sameLooks = (b: Book, side: CoverSide): BackChoice => { const { photoLooks } = savedChoice(b, side); return photoLooks ? { photoLooks } : {} }

const sameColour = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const inList = (list: string[], c: string) => list.some((x) => sameColour(x, c))

/**
 * Apply a whole-book style in one step. Generated text, papers, tape, stamps and doodle strokes still at the old
 * style's values (for doodles, its ink) move to the new style's; anything changed by hand stays. The style's cover
 * design is always applied, with its usual title place (as setCoverDesign does it, so the photos and the user's cover elements are kept). The
 * current style returns the same book.
 */
export const applyStyle = (id: StyleId): Op => b => {
  if (id === b.theme) return b
  const { design, clothColor, illustration } = STYLES[id].cover
  return switchDesign(restyleBook(id)(b), design, { clothColor, illustration }, undefined)
}

/** The book in another style with its covers' designs as they are. */
export const restyleBook = (id: StyleId): Op => b => {
  if (id === b.theme) return b
  const from = STYLES[b.theme], to = STYLES[id]
  const cover = coverChoice(b), back = effectiveBack(b)
  // First the style change with the cover design held, then the cover design change within the new style: text
  // untouched by hand lands on the new (style, cover) defaults, and each hand-changed property is kept.
  const pages = b.pages.map((p): Page => {
    const onCover = p.kind === 'cover'
    const elements = p.elements.map((e): Element => {
      if (p.kind === 'back' && (e.type === 'text' || e.type === 'doodle') && isBackElement(e)) return restyleBackElement(e, { style: b.theme, cover: back }, { style: id, cover: back })
      if (e.type === 'text') return restyleText(e, { style: b.theme, cover }, { style: id, cover }, placeOf(p.kind))
      if (e.type === 'tape' && inList(from.tape, e.color)) return { ...e, color: pickTapeColor(id, e.id) }
      if (e.type === 'stamp' && inList(from.stamp, e.color)) return { ...e, color: p.kind === 'crew' ? to.stamp.at(-1)! : to.stamp[0] }
      if (e.type === 'piece' && inList(from.stamp, e.color)) return { ...e, color: to.stamp[0] }
      // Doodle strokes in the old ink (the pen's "Ink", the route map's arrow and scale bar) take the new ink.
      if (e.type === 'doodle' && e.strokes.some((st) => sameColour(st.color, from.ink))) {
        return { ...e, strokes: e.strokes.map((st) => (sameColour(st.color, from.ink) ? { ...st, color: to.ink } : st)) }
      }
      return e
    })
    // Cover and back paper follow the cover design below.
    const paperKept = onCover || p.kind === 'back' || !samePaper(p, from.paper[p.kind])
    const next = elements.every((e, i) => e === p.elements[i]) ? p : { ...p, elements }
    return paperKept ? next : withPaper(next, stylePaper(id, p.kind))
  })
  // The new style's papers win over a look's: its pageLook keeps only the frame and filter.
  const away = b.backCover?.keptStrip?.map((e): Element => (e.type === 'tape' && inList(from.tape, e.color) ? { ...e, color: pickTapeColor(id, e.id) } : e))
  let base: Book = { ...b, theme: id, pages, ...(away ? { backCover: { ...b.backCover, keptStrip: away } } : {}) }
  if (b.pageLook?.papers) {
    const { papers: _drop, ...keep } = b.pageLook
    void _drop
    const { pageLook: _pl, ...noLook } = base
    void _pl
    base = Object.keys(keep).length ? { ...noLook, pageLook: keep } : noLook
  }
  return base
}
