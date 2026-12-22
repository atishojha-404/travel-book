// Book-level look: switching the front cover's design, colour, pattern, title place and photos, and applying a
// whole-book style, while keeping the user's work.
import { isBackText } from './backRoles'
import { DEFAULT_COVER_COLOUR, isColourDesign } from './coverColour'
import {
  collagePhotos, coverHeroId, coverPage, coverPhotoEls, coverPhotoIds, designProblem, isCoverPhoto, movedCrop, pickedPhotos, rememberLooks, withLook,
} from './coverPhotos'
import {
  collageCount, cornerStickers, coverHero, coverPhotoEl, coverSpots, coverTextPt, hasNoPhoto, hasPolaroid, titleAtOf, titlePlaces,
} from './layout/coverLayout'
import { rotatedBounds } from './layout/diary'
import type { MediaItem } from './media'
import type { Book, CoverChoice, CoverDesign, Element, IllustrationId, Page, PatternId, StyleId, TitlePlace } from './model'
import { FULL_CROP, setPagePaper, withPaper, type Op } from './ops'
import { CLOTH_COLOURS } from './style'
import { STYLES, backFor, coverChoice, coverPaper, patternOf, pickTapeColor, placeOf, restyleText, roleDefault, samePaper, sizeFactor, stylePaper } from './styles'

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
    placed = coverSpots(b, to, hasDates).photos.flatMap((box, i): Element[] => {
      if (!ids[i]) return []
      const e = old.find((o) => o.photoId === ids[i])
      const made = coverPhotoEl(to.design, ids[i], box, i)
      if (!e) return [withLook(made, look(ids[i]))]
      // The frame is the design's; one the owner chose on this design stays while the title moves.
      return [{ ...e, box, rotation: 0, role: made.role, frame: from.design === to.design ? e.frame : made.frame, crop: hasPolaroid(from.design) ? movedCrop(e.crop) : e.crop }]
    })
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
  const { keptPhotoId: _kept, photoLooks: _looks, stickersOff: _off, photoIds: _ids, ...rest } = to
  void _kept; void _looks; void _off; void _ids
  const photoIds = pickedPhotos(b, items)
  const choice: CoverChoice = { ...rest, ...(photoIds ? { photoIds } : {}) }
  const ids = !heroId || hasNoPhoto(to.design) || to.design === 'photo' ? []
    : to.design === 'collage' ? collagePhotos(b, choice, heroId, items) : [heroId]
  const { els, gone, stickersOff } = relayout(b, page, from, choice, ids)
  const photoLooks = rememberLooks(from.photoLooks, gone, ids)
  return withFrontPage(b, {
    ...choice,
    ...(heroId && hasNoPhoto(to.design) ? { keptPhotoId: heroId } : {}),
    ...(photoLooks ? { photoLooks } : {}),
    ...(stickersOff ? { stickersOff: true } : {}),
  }, page, { ...page, elements: els })
}

/** The papers of the front, showing `heroId` on a photo cover, and of the back that follows it, for a new design or colour of the cover `was` before. */
function repaper(b: Book, page: Page, was: CoverChoice, heroId: string | null): Book {
  const cover = coverChoice(b)
  const out = setPagePaper(page.id, coverPaper(cover, heroId ?? undefined))(b)
  const illustration = cover.design === 'illustrated' ? cover.illustration : undefined
  return followFront(was)(setArt(page.id, { illustration, pattern: patternOf(cover) })(out))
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

/** The back cover made to go with the front, which was `was` before: its paper, its pattern and its words' colour. */
const followFront = (was: CoverChoice): Op => b => {
  const back = b.pages.find((p) => p.kind === 'back')
  if (!back) return b
  const cover = coverChoice(b)
  const papered = setPagePaper(back.id, backFor(cover))(b)
  return recolourBack(back.id, was, cover)(setArt(back.id, { illustration: back.illustration, pattern: patternOf(cover) })(papered))
}

export interface CoverOpts {
  clothColor?: string; illustration?: IllustrationId; color?: string; pattern?: PatternId
  /** The trip's photos, from which a collage takes the best moments. */
  items?: readonly MediaItem[]
}

/**
 * Switch the cover to a design, re-laying out the cover page and setting the back page to match. Keeps the title
 * and dates wording (and hand-picked fonts, colours and sizes), the photos and everything the user added. The same
 * design and options return the same book, and so does a design the book has too few photos for; a change of only
 * a colour, pattern or illustration moves nothing.
 */
export const setCoverDesign = (design: CoverDesign, opts: CoverOpts = {}): Op => b => switchDesign(b, design, opts, coverChoice(b).titleAt)

function switchDesign(b: Book, design: CoverDesign, opts: CoverOpts, place: TitlePlace | undefined): Book {
  const page = coverPage(b)
  const was = coverChoice(b)
  if (!page || (design !== was.design && designProblem(b, design))) return b
  const { illustration: oldArt, clothColor: oldCloth, titleAt: _at, ...kept } = was
  void _at
  const from = was.design
  const curCloth = from === 'cloth' ? page.paperColor : undefined
  const curIllustration = from === 'illustrated' ? oldArt ?? page.illustration : undefined
  const onColour = isColourDesign(design)
  const clothColor = design === 'cloth' ? opts.clothColor ?? curCloth ?? (isColourDesign(from) ? oldCloth : undefined) ?? CLOTH_COLOURS.charcoal
    : onColour ? curCloth ?? oldCloth : undefined
  const illustration = design === 'illustrated' ? opts.illustration ?? curIllustration ?? 'mountains' : undefined
  const color = onColour ? opts.color ?? kept.color ?? clothColor ?? DEFAULT_COVER_COLOUR : kept.color
  const pattern = design === 'pattern' ? opts.pattern ?? kept.pattern ?? 'contours' : kept.pattern
  const titleAt = place && titlePlaces(design).includes(place) ? place : undefined
  const to: CoverChoice = {
    ...kept, design,
    ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}), ...(color ? { color } : {}),
    ...(pattern ? { pattern } : {}), ...(titleAt ? { titleAt } : {}),
  }
  if (design === from && titleAtOf(to) === titleAtOf(was) && clothColor === (onColour ? oldCloth : curCloth) && illustration === curIllustration
    && (!onColour || color === (was.color ?? DEFAULT_COVER_COLOUR)) && (design !== 'pattern' || pattern === (was.pattern ?? 'contours'))) return b
  return repaper(changeCover(b, page, to, opts.items), page, was, coverHeroId(b))
}

/** A cover's colour: the colour of a colour design, or the cloth's. Other designs have none, so the book stays as it is. */
export const setCoverColor = (hex: string): Op => b => {
  const { design, color = DEFAULT_COVER_COLOUR } = coverChoice(b)
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return b
  if (design === 'cloth') return sameColour(coverPage(b)?.paperColor ?? '', hex) ? b : setCoverDesign('cloth', { clothColor: hex })(b)
  return isColourDesign(design) && !sameColour(color, hex) ? setCoverDesign(design, { color: hex })(b) : b
}

/** The pattern of a Pattern cover. */
export const setCoverPattern = (pattern: PatternId): Op => b =>
  (coverChoice(b).design === 'pattern' ? setCoverDesign('pattern', { pattern })(b) : b)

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

/**
 * The back cover's text and barcode bars moved from one cover design's colour to another's (cream on a dark back,
 * ink on an illustrated one). Only values still at the old default change; the owner's own elements stay.
 */
const recolourBack = (pageId: string, from: CoverChoice, to: CoverChoice): Op => b => {
  const oldInk = roleDefault(b.theme, from, 'back-line', 'back').color
  const newInk = roleDefault(b.theme, to, 'back-line', 'back').color
  let changed = false
  const pages = b.pages.map((p) => {
    if (p.id !== pageId) return p
    const elements = p.elements.map((e): Element => {
      let out = e
      if (isBackText(e)) out = restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'back')
      else if (e.type === 'doodle' && e.role === 'back-barcode' && !sameColour(oldInk, newInk) && e.strokes.some((st) => sameColour(st.color, oldInk))) {
        out = { ...e, strokes: e.strokes.map((st) => (sameColour(st.color, oldInk) ? { ...st, color: newInk } : st)) }
      }
      if (out !== e) changed = true
      return out
    })
    return changed ? { ...p, elements } : p
  })
  return changed ? { ...b, pages } : b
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
export const setCoverPhoto = (photoId: string, slot = 0): Op => b => {
  const page = coverPage(b)
  if (!page || !b.photos.some((p) => p.id === photoId)) return b
  const cover = coverChoice(b), { design } = cover
  const shown = coverPhotoIds(b)
  if (slot < 0 || slot > (design === 'collage' ? Math.min(shown.length, collageCount(b, cover) - 1) : 0)) return b
  if ((hasNoPhoto(design) ? coverHeroId(b) : shown[slot]) === photoId) return b
  // A collage's picks are a list in order, so changing one makes picks of all it shows.
  const picks = pickedPhotos(b, []) ?? []
  const listed = design === 'collage' ? [...new Set([...shown, ...picks])] : picks
  const picked: CoverChoice = { ...cover, photoIds: putAt(listed, slot, photoId) }

  if (hasNoPhoto(design)) return { ...b, cover: { ...picked, keptPhotoId: photoId } }
  if (design === 'photo') {
    return setPagePaper(page.id, { background: page.background, paperColor: page.paperColor, bgPhotoId: photoId, bgFade: page.bgFade ?? 0 })({ ...b, cover: picked })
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
    return withFrontPage(b, picked, page, {
      ...page, elements: page.elements.map((e) => (e === target ? chosen : other && e === other ? inPlaceOf(target, other) : e)),
    })
  }
  const hasDates = page.elements.some((e) => e.type === 'text' && e.role === 'dates')
  const box = coverSpots(b, cover, hasDates).photos[slot]
  const made: Element[] | null = box ? [coverPhotoEl(design, photoId, box, slot)] : coverHero(b, cover, { id: photoId }, hasDates)
  if (!made) return b
  const last = els.at(-1)
  const at = last ? page.elements.indexOf(last) + 1 : aboveTexts(page.elements)
  return withFrontPage(b, picked, page, { ...page, elements: [...page.elements.slice(0, at), ...made, ...page.elements.slice(at)] })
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
  const cover = coverChoice(b)
  // First the style change with the cover design held, then the cover design change within the new style: text
  // untouched by hand lands on the new (style, cover) defaults, and each hand-changed property is kept.
  const pages = b.pages.map((p): Page => {
    const onCover = p.kind === 'cover'
    const elements = p.elements.map((e): Element => {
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
