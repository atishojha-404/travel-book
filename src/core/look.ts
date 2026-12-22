// Book-level look: switching the design, colour, pattern, title place and photos of the front and back covers, and
// applying a whole-book style, while keeping the user's work.
import { isBackElement } from './backRoles'
import { DEFAULT_COVER_COLOUR, isColourDesign } from './coverColour'
import {
  autoBackPhoto, collagePhotos, coverHeroId, coverPage, coverPhotoEls, coverPhotoIds, designProblem, isCoverPhoto, movedCrop, pickedPhotos, rememberLooks,
  savedChoice, shownChoice, withLook,
} from './coverPhotos'
import { relayBack, restyleBackElement, withBackChoice } from './layout/backCover'
import {
  collageCount, cornerStickers, coverHero, coverPhotoEl, coverSpots, coverTextPt, hasNoPhoto, hasPolaroid, photoBoxes, titleAtOf, titlePlaces, type CoverSide,
} from './layout/coverLayout'
import { rotatedBounds } from './layout/diary'
import type { MediaItem } from './media'
import type { BackChoice, Book, Box, CoverChoice, CoverDesign, Element, IllustrationId, Page, PatternId, StyleId, TitlePlace } from './model'
import { FULL_CROP, setPagePaper, withPaper, type Op } from './ops'
import { CLOTH_COLOURS } from './style'
import { STYLES, coverChoice, coverPaper, effectiveBack, patternOf, pickTapeColor, placeOf, restyleText, samePaper, sizeFactor, stylePaper } from './styles'

type PhotoEl = Extract<Element, { type: 'photo' }>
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

/** The title or the dates restyled for the new cover, in their new place, and resized when they were still at the size the app gave them. */
function relaidText(b: Book, e: TextEl & { role: 'title' | 'dates' }, from: CoverChoice, to: CoverChoice, hasDates: boolean): TextEl {
  const restyled = restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'cover')
  const box = coverSpots(b, to, hasDates)[e.role]
  // The app sized it for its own wording or for the title it was built with, in the style's font.
  const factor = sizeFactor(e.role, STYLES[b.theme].headingFont)
  const was = [e.text, b.title].map((t) => coverTextPt(b, from, hasDates, e.role, t) * factor)
  const now = coverTextPt(b, to, hasDates, e.role, e.text) * factor
  const resized = was.some((pt) => near(pt, e.sizePt)) && !near(now, e.sizePt)
  return { ...restyled, box, ...(resized ? { sizePt: now } : {}) }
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

/** The photos `ids` in a colour design's boxes: those there already (`old`) with their crop, filter and brightening, the others as remembered in `looks`. */
function placedPhotos(old: readonly PhotoEl[], ids: readonly string[], boxes: readonly Box[], design: CoverDesign, from: CoverDesign, side: CoverSide, looks: CoverChoice['photoLooks']): PhotoEl[] {
  return boxes.flatMap((box, i): PhotoEl[] => {
    if (!ids[i]) return []
    const e = old.find((o) => o.photoId === ids[i])
    const made = coverPhotoEl(design, ids[i], box, i, side)
    if (!e) return [withLook(made, looks?.[ids[i]])]
    // The frame is the design's; one the owner chose on this design stays while the title moves.
    return [{ ...e, box, rotation: 0, role: made.role, frame: from === design ? e.frame : made.frame, crop: hasPolaroid(from) ? movedCrop(e.crop) : e.crop }]
  })
}

/**
 * The cover's elements moved from one choice's layout to another's, which shows `ids` (its cover photo first). What
 * the app placed moves; elements without a role stay where they are. Also the photos it took off the cover.
 */
function relayout(b: Book, page: Page, from: CoverChoice, to: CoverChoice, ids: string[]): { els: Element[]; gone: PhotoEl[]; stickersOff: boolean } {
  const els = page.elements
  const hasDates = els.some((e) => e.type === 'text' && e.role === 'dates')
  const old = coverPhotoEls(page)
  const heroIdx = els.findIndex((e) => e === old[0])
  const tapeIdx = hasPolaroid(from.design) ? heroTapeIndex(els, heroIdx) : -1
  const look = (id: string) => from.photoLooks?.[id]

  let placed: Element[] = []
  if (hasPolaroid(to.design)) {
    const made = ids.length ? coverHero(b, to, { id: ids[0] }, hasDates) : null
    const e = old.find((o) => o.photoId === ids[0])
    if (made && e && hasPolaroid(from.design)) {
      // A polaroid to a polaroid: the owner's frame, and the tape or its absence, stay.
      placed = [{ ...e, box: made[0].box, rotation: made[0].rotation }]
      if (tapeIdx >= 0) placed.push({ ...els[tapeIdx], box: made[1].box, rotation: made[1].rotation })
    } else if (made && e) {
      placed = [{ ...e, box: made[0].box, rotation: made[0].rotation, frame: made[0].frame, caption: e.caption ?? '', role: 'cover-hero' }, made[1]]
    } else if (made) placed = [withLook(made[0], look(ids[0])), made[1]]
  } else {
    placed = placedPhotos(old, ids, coverSpots(b, to, hasDates).photos, to.design, from.design, 'front', from.photoLooks)
  }

  // The photos take the place in the stack of the first one there was.
  const out: Element[] = []
  let at = -1
  els.forEach((e, i) => {
    if (i === tapeIdx) return
    if (isCoverPhoto(e)) { if (at < 0) at = out.length; return }
    out.push(isCoverText(e) ? relaidText(b, e, from, to, hasDates) : e)
  })
  if (at < 0) at = aboveTexts(out)
  out.splice(at, 0, ...placed)

  const stay = new Set(placed.flatMap((e) => (e.type === 'photo' ? [e.photoId] : [])))
  return { ...relaidStickers(b, out, from, to), gone: old.filter((e) => !stay.has(e.photoId)) }
}

/** The cover's app-coloured words for another cover colour; the same array when none changes. */
function recolouredWords(b: Book, els: Element[], from: CoverChoice, to: CoverChoice): Element[] {
  const out = els.map((e) => (isCoverText(e) ? restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'cover') : e))
  return out.every((e, i) => e === els[i]) ? els : out
}

const withFrontPage = (b: Book, cover: CoverChoice, page: Page, next: Page): Book =>
  ({ ...b, cover, pages: b.pages.map((p) => (p === page ? next : p)) })

/** A side's new choice with the owner's photo picks, and the photos it places, starting with `heroId`. Without the notes the last design left. */
function choosePhotos<C extends BackChoice>(b: Book, side: CoverSide, to: C, design: CoverDesign, heroId: string | null, items: readonly MediaItem[]): { choice: C; ids: string[] } {
  const { keptPhotoId: _kept, photoLooks: _looks, photoIds: _ids, ...rest } = to
  void _kept; void _looks; void _ids
  const photoIds = pickedPhotos(b, items, side)
  const choice = { ...rest, ...(photoIds ? { photoIds } : {}) } as unknown as C
  const ids = !heroId || hasNoPhoto(design, side) || design === 'photo' ? []
    : design === 'collage' ? collagePhotos(b, { ...choice, design }, heroId, items, side) : [heroId]
  return { choice, ids }
}

/** A side's choice with what to remember while its design does not show it: its cover photo, and how the photos `gone` looked. */
function rememberPhotos<C extends BackChoice>(choice: C, side: CoverSide, design: CoverDesign, heroId: string | null, looks: CoverChoice['photoLooks'], gone: readonly PhotoEl[], ids: readonly string[]): C {
  const photoLooks = rememberLooks(looks, gone, ids)
  return { ...choice, ...(heroId && hasNoPhoto(design, side) ? { keptPhotoId: heroId } : {}), ...(photoLooks ? { photoLooks } : {}) }
}

/**
 * The front changed to the choice `to`. A new design, title place or number of photos lays the cover out again; the
 * photos no longer shown, and how they looked, are remembered for the next design that shows them.
 */
function changeCover(b: Book, page: Page, to: CoverChoice, items: readonly MediaItem[] = []): Book {
  const from = coverChoice(b)
  const newDesign = to.design !== from.design
  const moved = newDesign || titleAtOf(to) !== titleAtOf(from) || to.photoCount !== from.photoCount
  if (!moved) return withFrontPage(b, to, page, { ...page, elements: recolouredWords(b, page.elements, from, to) })

  const heroId = coverHeroId(b)
  const { stickersOff: _off, ...bare } = to
  void _off
  const { choice, ids } = choosePhotos<CoverChoice>(b, 'front', bare, to.design, heroId, items)
  const { els, gone, stickersOff } = relayout(b, page, from, choice, ids)
  const cover = rememberPhotos(choice, 'front', to.design, heroId, from.photoLooks, gone, ids)
  return withFrontPage(b, { ...cover, ...(stickersOff ? { stickersOff: true } : {}) }, page, { ...page, elements: els })
}

/**
 * The back changed to the saved choice `to`: its paper, its words' colours and, for a new design or number of
 * photos, where its parts are and its photos, which are remembered as the front's are.
 */
function changeBack(b: Book, page: Page, to: BackChoice, items: readonly MediaItem[]): Book {
  const from = effectiveBack(b)
  const now = effectiveBack({ ...b, backCover: to })
  if (now.design === from.design && now.photoCount === from.photoCount) return dressBack(b, withBackChoice(b, to), null, page.bgPhotoId ?? null, items)
  const { design } = now
  const heroId = coverHeroId(b, 'back') ?? (hasNoPhoto(design, 'back') ? null : autoBackPhoto(b, items))
  const { choice, ids } = choosePhotos(b, 'back', to, design, heroId, items)
  const old = coverPhotoEls(page), looks = b.backCover?.photoLooks
  const placed = placedPhotos(old, ids, photoBoxes(b, now, 'back').photos, now.design, from.design, 'back', looks)
  const gone = old.filter((e) => !ids.includes(e.photoId))
  return dressBack(b, withBackChoice(b, rememberPhotos(choice, 'back', design, heroId, looks, gone, ids)), placed, heroId, items)
}

/** The back page of `old` made to show what the choice of `b` says: its paper, pattern, picture, parts and, when given, its design's photos. */
function dressBack(old: Book, b: Book, photos: PhotoEl[] | null, heroId: string | null, items: readonly MediaItem[] = []): Book {
  const page = coverPage(b, 'back')
  if (!page) return b
  const from = effectiveBack(old), now = effectiveBack(b)
  const out = setPagePaper(page.id, coverPaper(now, heroId ?? undefined))(b)
  // A picture on a back that follows the front is not the app's: it is left as it was.
  const illustration = now.design === 'illustrated' ? now.illustration ?? 'mountains' : from.design === 'illustrated' ? undefined : page.illustration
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
}

/**
 * Switch the cover to a design, re-laying out the cover page and setting the back page to match, unless the back has
 * a design of its own. Keeps the title and dates wording (and hand-picked fonts, colours and sizes), the photos and
 * everything the user added. The same design and options return the same book, and so does a design the book has too
 * few photos for; a change of only a colour, pattern or illustration moves nothing.
 */
export const setCoverDesign = (design: CoverDesign, opts: CoverOpts = {}): Op => b => switchDesign(b, design, opts, coverChoice(b).titleAt)

function switchDesign(b: Book, design: CoverDesign, opts: CoverOpts, place: TitlePlace | undefined): Book {
  const page = coverPage(b)
  const was = coverChoice(b)
  if (!page || (design !== was.design && designProblem(b, design))) return b
  const { titleAt: _at, ...from } = was
  void _at
  const titleAt = place && titlePlaces(design).includes(place) ? place : undefined
  const { choice, same } = designChoice(from, page, design, opts)
  const to: CoverChoice = { ...choice, ...(titleAt ? { titleAt } : {}) }
  if (same && titleAtOf(to) === titleAtOf(was)) return b
  return repaper(b, changeCover(b, page, to, opts.items), page, coverHeroId(b), opts.items)
}

/** A side's choice `was`, on `page`, switched to `design`: what it keeps and starts with, and whether it looks the same. */
function designChoice(was: CoverChoice, page: Page, design: CoverDesign, opts: CoverOpts): { choice: CoverChoice; same: boolean } {
  const { illustration: oldArt, clothColor: oldCloth, ...kept } = was
  const from = was.design
  const curCloth = from === 'cloth' ? page.paperColor : undefined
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
 * colour and pattern are remembered from design to design. What is chosen already, and a design the book has too few
 * photos for, return the same book.
 */
export const setBackDesign = (design: CoverDesign | 'same', items: readonly MediaItem[], opts: Omit<CoverOpts, 'items'> = {}): Op => b => {
  const page = coverPage(b, 'back')
  const { design: own, ...saved } = b.backCover ?? {}
  if (!page || (design === 'same' ? !own : design !== own && designProblem(b, design, 'back'))) return b
  if (design === 'same') return changeBack(b, page, saved, items)
  const front = coverChoice(b)
  // An illustrated back starts with the front's picture, if it has one.
  const illustration = opts.illustration ?? (own !== 'illustrated' && front.design === 'illustrated' ? front.illustration : undefined)
  const { choice, same } = designChoice(own ? effectiveBack(b) : startingBack(b), page, design, { ...opts, illustration })
  if (own && same) return b
  const { off, strip, taken } = saved
  return changeBack(b, page, { ...choice, ...(off ? { off } : {}), ...(strip ? { strip } : {}), ...(taken ? { taken } : {}) }, items)
}

/** What a back that follows the front starts its own design from: what it had before, else the front's colour, cloth and pattern. */
function startingBack(b: Book): CoverChoice {
  const { off: _off, strip: _strip, taken: _taken, ...saved } = b.backCover ?? {}
  void _off; void _strip; void _taken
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

/** How many photos a collage shows, the added ones being the owner's earlier picks or the best moments of `items`. */
export const setCollageCount = (n: 2 | 3 | 4, items: readonly MediaItem[]): Op => b => {
  const page = coverPage(b), cover = coverChoice(b)
  if (!page || cover.design !== 'collage' || n > b.photos.length || n === collageCount(b, cover)) return b
  return changeCover(b, page, { ...cover, photoCount: n }, items)
}
export const setBackCollageCount = (n: 2 | 3 | 4, items: readonly MediaItem[]): Op => b => {
  const page = coverPage(b, 'back'), own = b.backCover
  if (!page || own?.design !== 'collage' || n > b.photos.length || n === collageCount(b, effectiveBack(b))) return b
  return changeBack(b, page, { ...own, photoCount: n }, items)
}

/** `list` with `id` at `slot`; where `id` was already, the photo it takes the place of. */
function putAt(list: readonly string[], slot: number, id: string): string[] {
  const out = [...list]
  const was = out[slot], at = out.indexOf(id)
  out[slot] = id
  if (at >= 0 && at !== slot) out[at] = was
  return out.filter((x): x is string => x !== undefined)
}

/**
 * Change a photo of the cover, `slot` 0 being the cover photo and the others a collage's: the background on a photo
 * cover, else the photo in its place (made in the design's spot if missing), and in a design without photos the one
 * it remembers. A photo a collage already shows changes places. The owner's pick is recorded, so a rebuild keeps it.
 */
export const setCoverPhoto = (photoId: string, slot = 0): Op => b => putPhoto(b, 'front', photoId, slot)
/** The same for the back's own photos; a back that follows the front only remembers its photo. */
export const setBackPhoto = (photoId: string, slot = 0): Op => b => putPhoto(b, 'back', photoId, slot)

function putPhoto(b: Book, side: CoverSide, photoId: string, slot: number): Book {
  const page = coverPage(b, side)
  if (!page || !b.photos.some((p) => p.id === photoId)) return b
  const cover = shownChoice(b, side), { design } = cover
  const shown = coverPhotoIds(b, side)
  if (slot < 0 || slot > (design === 'collage' ? Math.min(shown.length, collageCount(b, cover) - 1) : 0)) return b
  if ((hasNoPhoto(design, side) ? coverHeroId(b, side) : shown[slot]) === photoId) return b
  // A collage's picks are a list in order, so changing one makes picks of all it shows.
  const picks = pickedPhotos(b, [], side) ?? []
  const listed = design === 'collage' ? [...new Set([...shown, ...picks])] : picks
  /** The book with this pick recorded, and the cover's page changed. */
  const withPick = (next: Page, more: BackChoice = {}): Book => {
    const picked = { ...savedChoice(b, side), photoIds: putAt(listed, slot, photoId), ...more }
    return { ...b, ...(side === 'back' ? { backCover: picked } : { cover: { ...picked, design } }), pages: next === page ? b.pages : b.pages.map((p) => (p === page ? next : p)) }
  }

  if (hasNoPhoto(design, side)) return withPick(page, { keptPhotoId: photoId })
  if (design === 'photo') {
    return setPagePaper(page.id, { background: page.background, paperColor: page.paperColor, bgPhotoId: photoId, bgFade: page.bgFade ?? 0 })(withPick(page))
  }
  const els = coverPhotoEls(page)
  const target = els[slot]
  if (target) {
    const other = els.find((e) => e !== target && e.photoId === photoId)
    /** `e` in the place of `spot`: a photo already on the cover takes its crop, filter and brightening along. */
    const inPlaceOf = (e: PhotoEl, spot: PhotoEl): PhotoEl => ({ ...e, box: spot.box, rotation: spot.rotation, frame: spot.frame, role: spot.role })
    // Brighten belongs to the image, so a new photo starts without it; the filter stays.
    const { brighten: _drop, ...rest } = target
    void _drop
    const chosen: PhotoEl = other ? inPlaceOf(other, target) : { ...rest, photoId, crop: { ...FULL_CROP } }
    return withPick({ ...page, elements: page.elements.map((e) => (e === target ? chosen : other && e === other ? inPlaceOf(target, other) : e)) })
  }
  const hasDates = page.elements.some((e) => e.type === 'text' && e.role === 'dates')
  const box = (side === 'back' ? photoBoxes(b, cover, 'back') : coverSpots(b, cover, hasDates)).photos[slot]
  const made: Element[] | null = box ? [coverPhotoEl(design, photoId, box, slot, side)] : coverHero(b, cover, { id: photoId }, hasDates)
  if (!made) return b
  const last = els.at(-1)
  const at = last ? page.elements.indexOf(last) + 1 : side === 'back' ? 0 : aboveTexts(page.elements)
  return withPick({ ...page, elements: [...page.elements.slice(0, at), ...made, ...page.elements.slice(at)] })
}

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
  let base: Book = { ...b, theme: id, pages }
  if (b.pageLook?.papers) {
    const { papers: _drop, ...keep } = b.pageLook
    void _drop
    const { pageLook: _pl, ...noLook } = base
    void _pl
    base = Object.keys(keep).length ? { ...noLook, pageLook: keep } : noLook
  }
  return switchDesign(base, to.cover.design, { clothColor: to.cover.clothColor, illustration: to.cover.illustration }, undefined)
}
