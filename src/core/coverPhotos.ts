// Which photos the front or the back cover shows: what is on the page now, what the owner picked, what the app picks
// for the rest, and how a photo looked, remembered while no design shows it. Without a side it is the front.
import { isColourDesign } from './coverColour'
import { collageCount, coverPhotoEl, hasNoPhoto, hasPolaroid, photoBoxes, titlePlaces, type CoverSide } from './layout/coverLayout'
import { bestMoments } from './layout/specialPages'
import type { MediaItem } from './media'
import { MAX_PHOTO_LOOKS, type BackChoice, type Book, type Box, type CoverChoice, type CoverDesign, type Element, type Page, type PhotoLook } from './model'
import { FULL_CROP } from './ops'
import { coverChoice, effectiveBack, splitBack } from './styles'
import { onPage } from './units'

export type PhotoEl = Extract<Element, { type: 'photo' }>

export const coverPage = (b: Book, side: CoverSide = 'front'): Page | undefined => b.pages.find((p) => p.kind === (side === 'back' ? 'back' : 'cover'))
/** What a side shows: its choice, or for a back without a design of its own what the front implies. */
export const shownChoice = (b: Book, side: CoverSide): CoverChoice => (side === 'back' ? effectiveBack(b) : coverChoice(b))
/** What the book saves of a side's choice. */
export const savedChoice = (b: Book, side: CoverSide): BackChoice => (side === 'back' ? b.backCover ?? {} : coverChoice(b))

const isHero = (e: Element): boolean => e.type === 'photo' && e.role === 'cover-hero'
/** Whether a design of the front or the back placed this photo. */
export const isCoverPhoto = (e: Element): e is PhotoEl =>
  e.type === 'photo' && (e.role === 'cover-hero' || e.role === 'cover-extra' || e.role === 'back-hero')

/** The photos a design placed on a cover's page: the cover photo, then a collage's others in their order. */
export function coverPhotoEls(page: Page): PhotoEl[] {
  const all = page.elements.filter(isCoverPhoto)
  return [...all.filter(isHero), ...all.filter((e) => !isHero(e))]
}

// ---- Slots -----------------------------------------------------------------------------------------

/** A side's photos slot by slot: slot 0 is the cover photo's, the others are a collage's. */
export interface CoverSlots {
  /** The photo elements in the cells of the design as it was laid out; undefined where the owner deleted one. */
  els: (PhotoEl | undefined)[]
  /** The photos the cells show, a photo cover's being its paper's. Empty for a design without photos. */
  shown: (string | undefined)[]
  /** Every slot: the photo it shows, or the one remembered for it. */
  ids: (string | undefined)[]
  /** Those of `ids` the owner chose, here or by swapping a photo on the page. */
  picks: string[]
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
const sameBox = (a: Box, b: Box): boolean => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h)

/**
 * The photos of a collage in the cells they are in, or nearest to when the owner moved them: the closest pair first,
 * each cell holding one. Of two photos as close, the one the app put in the cell gets it.
 */
function inCells(els: readonly PhotoEl[], cells: readonly Box[], placed: readonly string[]): (PhotoEl | undefined)[] {
  const out: (PhotoEl | undefined)[] = cells.map(() => undefined)
  const apart = (a: Box, z: Box) => (sameBox(a, z) ? -1 : Math.hypot(a.x + a.w / 2 - z.x - z.w / 2, a.y + a.h / 2 - z.y - z.h / 2))
  const pairs = els.flatMap((e) => cells.map((c, i) => ({ e, i, apart: apart(e.box, c), own: e.photoId === placed[i] })))
    .sort((a, z) => (near(a.apart, z.apart) ? Number(z.own) - Number(a.own) : a.apart - z.apart))
  const done = new Set<PhotoEl>()
  for (const { e, i } of pairs) if (!done.has(e) && !out[i]) { out[i] = e; done.add(e) }
  return out
}

/** `b` with the page size and bleed a side's collage was laid out for, which may have changed since. */
export function asLaid(b: Book, side: CoverSide): Book {
  const on = savedChoice(b, side).placedOn
  return onPage(b, on && { w: on.w, h: on.h, bleed: on.bleed })
}

/** The cells a collage was laid out in: of the number it notes, else of its number now, unless its photos are in the cells of another one. */
function collageCellsOf(b: Book, choice: CoverChoice, side: CoverSide, els: readonly PhotoEl[]): Box[] {
  const laid = asLaid(b, side), noted = savedChoice(b, side).placedOn?.count
  let best: Box[] = [], most = -1
  for (const photoCount of [...(noted ? [noted] : []), collageCount(b, choice), 4, 3, 2] as const) {
    const cells = photoBoxes(laid, { ...choice, photoCount }, side).photos
    const exact = els.filter((e) => cells.some((c) => sameBox(e.box, c))).length
    if (exact > most) { best = cells; most = exact }
  }
  return best
}

/** `list` with `id` at `slot`; where `id` was already, the photo it takes the place of. */
export function putAt(list: readonly (string | undefined)[], slot: number, id: string): (string | undefined)[] {
  const out = [...list]
  if (out[slot] === id) return out
  const at = out.indexOf(id)
  if (at >= 0) out[at] = out[slot]
  out[slot] = id
  return out
}

/** A side's photos, slot by slot. */
export function coverSlots(b: Book, side: CoverSide = 'front'): CoverSlots {
  const page = coverPage(b, side), choice = shownChoice(b, side), saved = savedChoice(b, side)
  const placed = saved.placedIds ?? [], chosen = saved.photoIds ?? []
  const missing = (there: readonly (string | undefined)[] = []) => chosen.filter((id) => !placed.includes(id) && !there.includes(id))
  if (!page || hasNoPhoto(choice.design, side)) {
    // A damaged file may list fewer than there were: a pick that is not there comes after them.
    const list = [...placed, ...missing()]
    const ids = saved.keptPhotoId === undefined ? list : putAt(list, 0, saved.keptPhotoId)
    return { els: [], shown: [], ids, picks: chosen.filter((id) => ids.includes(id)) }
  }
  const all = coverPhotoEls(page)
  const els = choice.design === 'collage' ? inCells(all, collageCellsOf(b, choice, side, all), placed) : [all[0]]
  const shown = els.map((e, i) => e?.photoId ?? (i ? undefined : all.length ? undefined : page.bgPhotoId))
  const picks = new Set(chosen)
  // What a slot shows, else what was there before the owner deleted it, unless that is in another slot now.
  // One there twice and deleted comes back once.
  const back = shown.map((id, i) => (id !== undefined || shown.includes(placed[i]) || placed.some((x, j) => j < i && x === placed[i] && shown[j] === undefined) ? undefined : placed[i]))
  let ids: (string | undefined)[] = shown.map((id, i) => id ?? back[i])
  ids.push(...placed.slice(shown.length).map((id) => (back.includes(id) ? undefined : id)), ...missing(ids))
  shown.forEach((id, i) => {
    if (id === undefined || placed[i] === undefined || id === placed[i]) return
    picks.add(id)
    ids = ids.map((x, j) => (j >= shown.length && x === id ? (ids.includes(placed[i]) ? undefined : placed[i]) : x))
  })
  // An older book has no note of what the app placed.
  const auto = side === 'front' && !saved.placedIds ? lastAutoPhoto(b) : undefined
  if (auto !== undefined && shown[0] !== undefined && shown[0] !== auto) picks.add(shown[0])
  return { els, shown, ids, picks: [...picks].filter((id) => ids.includes(id)) }
}

const isId = (id: string | undefined): id is string => id !== undefined

/** What a cover shows, the cover photo first; empty for a design without photos. */
export const coverPhotoIds = (b: Book, side: CoverSide = 'front'): string[] => coverSlots(b, side).shown.filter(isId)

/** A side's cover photo: the one it shows, or the one it remembers while its design shows none. */
export function coverHeroId(b: Book, side: CoverSide = 'front'): string | null {
  if (!coverPage(b, side)) return null
  if (hasNoPhoto(shownChoice(b, side).design, side)) return savedChoice(b, side).keptPhotoId ?? null
  return coverPhotoIds(b, side)[0] ?? null
}

/** Whether a colour design has a cell without a photo, or fewer or more cells than it would get now. */
export function hasGaps(b: Book, side: CoverSide): boolean {
  const choice = shownChoice(b, side)
  if (!isColourDesign(choice.design) || hasNoPhoto(choice.design, side)) return false
  const { shown } = coverSlots(b, side)
  return shown.includes(undefined) || (choice.design === 'collage' && shown.length !== collageCount(b, choice))
}

/** The photo the app gives the back: the best moment that is not on the front, else another photo picked for the book, else the front's. */
export function autoBackPhoto(b: Book, items: readonly MediaItem[]): string | null {
  const known = new Set(b.photos.map((p) => p.id)), front = frontPhotos(b)
  const best = bestMoments(b, [...items]).map((m) => m.item.id)
  return [...best, ...b.picks].find((id) => known.has(id) && !front.has(id)) ?? coverHeroId(b)
}
const frontPhotos = (b: Book): Set<string | null> => new Set([coverHeroId(b), ...coverPhotoIds(b)])

/** The design a book gets instead of one that shows photos when it has only `count` of them. */
export function fallbackDesign(design: CoverDesign, count: number): CoverDesign {
  if (design === 'collage' && count === 1) return 'framed'
  if (count > 0) return design
  if (design === 'photo') return 'kraft'
  return design === 'split' || design === 'framed' || design === 'window' || design === 'collage' ? 'plain' : design
}

/** How many photos a cover design can use: none when the cover has no photo to start from. */
export const usablePhotos = (b: Book, side: CoverSide = 'front'): number => {
  const hero = coverHeroId(b, side)
  return (hero !== null && b.photos.some((p) => p.id === hero)) || (side === 'back' && autoBackPhoto(b, [])) ? b.photos.length : 0
}

/** Why a cover design can't be chosen now, for its tooltip; null when it can. */
export function designProblem(b: Book, design: CoverDesign, side: CoverSide = 'front'): string | null {
  const count = usablePhotos(b, side)
  if (fallbackDesign(design, count) === design) return null
  if (count === 1) return 'Add another photo to the book first'
  return b.photos.length ? 'Choose a cover photo first' : 'Add a photo to the book first'
}

/** The photos the app takes for empty slots, in order: the best moments, then any others. The back leaves the photos on the front for last. */
function autoPhotos(b: Book, items: readonly MediaItem[], side: CoverSide): string[] {
  const known = new Set(b.photos.map((p) => p.id))
  const all = [...bestMoments(b, [...items]).map((m) => m.item.id), ...b.picks, ...b.photos.map((p) => p.id)].filter((id) => known.has(id))
  if (side === 'front') return all
  const front = frontPhotos(b)
  return [...all.filter((id) => !front.has(id)), ...all]
}

/** `slots` with the app's photos in the empty ones, at least `n` long unless the book has too few. A photo kept for a slot after `n` is taken last. */
function filled(b: Book, side: CoverSide, slots: readonly (string | undefined)[], n: number, items: readonly MediaItem[]): string[] {
  const out = [...slots]
  while (out.length < n) out.push(undefined)
  let auto: string[] | undefined
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== undefined) continue
    auto ??= autoPhotos(b, items, side)
    const free = auto.find((id) => !out.includes(id))
    const at = free === undefined && i < n ? out.findLastIndex((id, j) => j >= n && id !== undefined) : -1
    out[i] = free ?? out[at]
    if (at >= 0) out[at] = undefined
  }
  const end = out.indexOf(undefined)
  return (end < 0 ? out : out.slice(0, end)) as string[]
}

type Noted = Pick<CoverChoice, 'photoIds' | 'placedIds'>
/** What a choice notes about its slots, whatever its design: a front without `placedIds` is taken for an older book's. */
function noted(slots: readonly string[], picks: readonly string[]): Noted {
  const photoIds = slots.filter((id, i) => picks.includes(id) && slots.indexOf(id) === i)
  return { ...(photoIds.length ? { photoIds } : {}), ...(slots.length ? { placedIds: [...slots] } : {}) }
}
/** The page size, the bleed and the number of photos a collage is laid out for, whose cells its photos are matched to later. */
const laidFor = ({ trim, bleed }: Book, design: CoverDesign, cells: number): Pick<CoverChoice, 'placedOn'> =>
  (design === 'collage' ? { placedOn: { w: trim.w, h: trim.h, bleed, count: cells as 2 | 3 | 4 } } : {})

/**
 * The photos of a side laid out for the choice `to`: per cell the photo it shows (a photo cover's is on its paper,
 * so only `heroId` tells it), and what to note about the slots.
 * Photos on the cover keep their slots; only one without a cell any more moves into an empty cell. With `fill` the
 * empty cells get the photo remembered for them, else one of the app's; without it they stay empty.
 */
export function laidPhotos(b: Book, side: CoverSide, to: CoverChoice, items: readonly MediaItem[], fill: boolean): { ids: (string | undefined)[]; heroId: string | null; notes: Noted & Pick<CoverChoice, 'placedOn'> } {
  const known = new Set(b.photos.map((p) => p.id))
  const s = coverSlots(b, side)
  const cells = hasNoPhoto(to.design, side) ? 0 : to.design === 'collage' ? collageCount(b, to) : 1
  let slots = [...s.ids]
  const there = s.shown.map(isId)
  for (let j = Math.max(1, cells); j < there.length; j++) {
    const hole = there.indexOf(false)
    if (!there[j] || hole < 0 || hole >= Math.max(1, cells)) continue
    ;[slots[hole], slots[j], there[hole], there[j]] = [slots[j], slots[hole], true, false]
  }
  slots = slots.map((id, i) => (there[i] || (id !== undefined && known.has(id)) ? id : undefined))
  // The back's first photo is the one the app gives any design, unless another slot has it.
  const first = cells && fill && side === 'back' && slots[0] === undefined ? autoBackPhoto(b, items) : null
  if (first !== null && !slots.includes(first)) slots[0] = first
  const all = (cells && fill) || slots.some(isId) ? filled(b, side, slots, cells, items) : []
  const ids = Array.from({ length: cells }, (_, i) => (fill || there[i] ? all[i] : undefined))
  return { ids: to.design === 'photo' ? [] : ids, heroId: ids[0] ?? null, notes: { ...noted(all, s.picks), ...laidFor(b, to.design, cells) } }
}

/** What a side's choice notes once the owner puts `id` in `slot`; a photo already in another slot changes places. */
export function pickedInto(b: Book, side: CoverSide, slot: number, id: string): Noted {
  const { ids, picks } = coverSlots(b, side)
  return noted(filled(b, side, putAt(ids, slot, id), 0, []), [...picks, id])
}

/** `made`, the photos of `old` in the cells of another page, but each that the owner had moved, sized or turned in its cell of `cells` just so in its new one. */
export const asMoved = (old: CoverSlots['els'], cells: readonly Box[], made: readonly PhotoEl[]): PhotoEl[] => made.map((e) => {
  const i = old.findIndex((o) => o?.id === e.id), was = old[i], c = cells[i], { box: z } = e
  if (!was || !c || (near(was.rotation, 0) && sameBox(was.box, c))) return e
  if (sameBox(c, z)) return { ...e, box: was.box, rotation: was.rotation }
  const kx = z.w / c.w, ky = z.h / c.h
  return { ...e, box: { x: z.x + (was.box.x - c.x) * kx, y: z.y + (was.box.y - c.y) * ky, w: was.box.w * kx, h: was.box.h * ky }, rotation: was.rotation }
})

/** The photos `ids` in a colour design's `boxes`: those on the cover already, laid out for the design `from`, with their own crop, filter and brightening, the others as remembered in `looks`. */
export function placedPhotos(old: CoverSlots['els'], ids: readonly (string | undefined)[], boxes: readonly Box[], design: CoverDesign, from: CoverDesign, side: CoverSide, looks: CoverChoice['photoLooks']): PhotoEl[] {
  const used = new Set(old.filter((e, i) => e && e.photoId === ids[i]))
  return boxes.flatMap((box, i): PhotoEl[] => {
    const id = ids[i]
    if (id === undefined) return []
    const e = old[i]?.photoId === id ? old[i] : old.find((o) => o?.photoId === id && !used.has(o))
    const made = coverPhotoEl(design, id, box, i, side)
    if (!e) return [withLook(made, looks?.[id])]
    used.add(e)
    // The frame is the design's; one the owner chose on this design stays while the title moves.
    return [{ ...e, box, rotation: 0, role: made.role, frame: from === design ? e.frame : made.frame, crop: hasPolaroid(from) ? movedCrop(e.crop) : e.crop }]
  })
}

// ---- A photo's own crop, filter and brightening ----------------------------------------------------

/** Whether a crop is one the app makes: the whole photo, or its middle at full width or full height. */
export const isUsualCrop = (c: Box): boolean =>
  (near(c.w, 1) || near(c.h, 1)) && near(c.x, (1 - c.w) / 2) && near(c.y, (1 - c.h) / 2)

/** The crop for another window: the owner's own, else the whole photo, as the app's middle square would cut too much off a wide one. */
export const movedCrop = (c: Box): Box => (isUsualCrop(c) ? { ...FULL_CROP } : c)

/** `e` as it was remembered: its crop, filter, brightening and caption from `look`. */
export function withLook(e: PhotoEl, look: PhotoLook | undefined): PhotoEl {
  if (!look) return e
  return { ...e, crop: look.crop, ...(look.filter ? { filter: look.filter } : {}), ...(look.brighten ? { brighten: true as const } : {}), ...(look.caption ? { caption: look.caption } : {}), ...(look.captionSaid ? { captionSaid: look.captionSaid } : {}) }
}

/** The remembered looks after photos `gone` left the cover and the photos in `shown` came onto it, the latest ones only; undefined when there are none. */
export function rememberLooks(looks: CoverChoice['photoLooks'], gone: readonly PhotoEl[], shown: readonly string[]): CoverChoice['photoLooks'] {
  const next = new Map(Object.entries(looks ?? {}))
  for (const id of shown) next.delete(id)
  // Of a photo that was there twice, the first one's look is kept.
  for (const e of [...gone].reverse()) {
    const crop = movedCrop(e.crop)
    next.delete(e.photoId)
    if (near(crop.w, 1) && near(crop.h, 1) && !e.filter && !e.brighten && !e.caption) continue
    next.set(e.photoId, {
      crop, ...(e.filter ? { filter: e.filter } : {}), ...(e.brighten ? { brighten: true } : {}),
      ...(e.caption ? { caption: e.caption, ...(e.captionSaid ? { captionSaid: e.captionSaid } : {}) } : {}),
    })
  }
  return next.size ? Object.fromEntries([...next].slice(-MAX_PHOTO_LOOKS)) : undefined
}

// ---- A rebuild -------------------------------------------------------------------------------------

/** The first trip photo on the pages: what the last build took as the cover photo when the owner had picked none. */
function lastAutoPhoto(b: Book): string | undefined {
  for (const p of b.pages) {
    if (p.kind !== 'content' || p.day === undefined) continue
    const first = p.elements.find((e): e is PhotoEl => e.type === 'photo' && !e.role)
    if (first) return first.photoId
  }
  return undefined
}

/**
 * What a rebuild makes of a side's choice. The owner's `picks` that are still in the book keep their slots, and so does
 * the cover photo when `keepHero`; the app chooses the others anew, starting with `auto` as the cover photo.
 */
function builtChoice(b: Book, side: CoverSide, choice: CoverChoice, auto: string | undefined, picks: readonly string[], keepHero: boolean, items: readonly MediaItem[]): { choice: CoverChoice; photoIds: string[] } {
  const known = new Set(b.photos.map((p) => p.id)), inBook = new Set(b.picks)
  const { ids } = coverSlots(b, side)
  const shows = !hasNoPhoto(choice.design, side)
  const cells = shows && choice.design === 'collage' ? collageCount(b, choice) : 1
  let slots = ids.map((id, i) => (id !== undefined && known.has(id) && (picks.includes(id) || (keepHero && !i)) ? id : undefined))
  const spare = (id: string | undefined): id is string => id !== undefined && known.has(id) && inBook.has(id) && !slots.includes(id)
  if (slots[0] === undefined) {
    const first = auto === undefined ? (shows ? slots.find(isId) : undefined)
      : !slots.includes(auto) ? auto : spare(ids[0]) ? ids[0] : autoPhotos(b, items, side).find((id) => !slots.includes(id)) ?? auto
    if (first !== undefined) slots = putAt(slots, 0, first)
  }
  // What a collage had besides the photos shown now is remembered.
  for (let i = cells; i < ids.length; i++) if (slots[i] === undefined && spare(ids[i])) slots[i] = ids[i]
  const all = slots[0] === undefined ? [] : filled(b, side, slots, cells, items)
  const photoIds = all.slice(0, cells)
  const design = fallbackDesign(choice.design, photoIds.length)
  return {
    choice: { ...choice, ...noted(all, picks), ...laidFor(b, design, cells), design, ...(hasNoPhoto(design, side) && all.length ? { keptPhotoId: all[0] } : {}) },
    photoIds,
  }
}

/**
 * The cover choice and photos for a rebuild of `b`, whose pages are still the old ones; `autoId` is the photo the app
 * would put on the cover. Photos the owner picked stay, unless they are no longer in the book. A book from before
 * picks were recorded counts its cover photo as picked when it is neither the app's choice now nor the last build's.
 */
export function coverForBuild(b: Book, items: readonly MediaItem[], autoId: string | undefined): { choice: CoverChoice; photoIds: string[] } {
  const { photoIds: saved, placedIds, placedOn: _on, keptPhotoId: _kept, fitted: _fitted, wordsOn: _words, stickersOff, titleAt, ...choice } = coverChoice(b)
  void _on; void _kept; void _fitted; void _words
  let { picks } = coverSlots(b)
  const shown = coverHeroId(b) ?? undefined
  if (!placedIds && shown !== undefined && !saved?.includes(shown)) {
    picks = picks.filter((id) => id !== shown)
    if (shown !== autoId && shown !== lastAutoPhoto(b)) picks.push(shown)
  }
  const built = builtChoice(b, 'front', choice, autoId, picks, false, items)
  const { design } = built.choice
  return {
    choice: {
      ...built.choice,
      ...(titleAt && titlePlaces(design).includes(titleAt) ? { titleAt } : {}),
      // The old designs are built with their stickers, so there are none to bring back.
      ...(stickersOff && isColourDesign(design) ? { stickersOff } : {}),
    },
    photoIds: built.photoIds,
  }
}

/**
 * The same for the back: its saved choice and the photos its design shows. `b` has the new front and otherwise the
 * old pages. A cover photo nobody is known to have picked stays too, unless the owner has since left it out of the book.
 */
export function backForBuild(b: Book, items: readonly MediaItem[]): { choice: BackChoice | undefined; photoIds: string[] } {
  if (!b.backCover) return { choice: undefined, photoIds: [] }
  const { look, parts: { laid: _laid, laidOn: _page, partsOn: _pages, keptStrip, keptOn, ...kept } } = splitBack(b.backCover)
  const { photoIds: _ids, placedIds: _placed, placedOn: _on, keptPhotoId: _kept, ...saved } = look
  void _ids; void _placed; void _on; void _kept; void _laid; void _page; void _pages
  // A photo no longer in the book leaves a strip that is put away, with its tape.
  const known = new Set(b.photos.map((p) => p.id)), lost = new Set(keptStrip?.flatMap((e) => (e.type === 'photo' && !known.has(e.photoId) ? [e.id, `${e.id}.tape`] : [])))
  const away = keptStrip?.filter((e) => !lost.has(e.id))
  const parts: BackChoice = { ...kept, ...(away?.length ? { keptStrip: away, ...(keptOn ? { keptOn } : {}) } : {}) }
  const { ids: [hero], picks } = coverSlots(b, 'back')
  const leftOut = hero !== undefined && !b.picks.includes(hero)
    && b.pages.some((p) => p.kind === 'content' && p.elements.some((e) => e.type === 'photo' && e.photoId === hero))
  const { design } = saved
  const auto = design && !hasNoPhoto(design, 'back') ? autoBackPhoto(b, items) ?? undefined : undefined
  // A back that follows the front shows no photo, and only remembers what it had.
  const { choice, photoIds } = builtChoice(b, 'back', { ...saved, design: design ?? 'plain' }, auto, picks, !leftOut, items)
  const { design: made, ...rest } = choice
  return { choice: { ...rest, ...(design ? { design: made } : {}), ...parts }, photoIds: hasNoPhoto(made, 'back') ? [] : photoIds }
}
