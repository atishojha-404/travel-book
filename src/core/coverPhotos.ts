// Which photos the front or the back cover shows: what is on the page now, what the owner picked, what the app picks
// for the rest, and how a photo looked, remembered while no design shows it. Without a side it is the front.
import { isColourDesign } from './coverColour'
import { collageCount, hasNoPhoto, titlePlaces, type CoverSide } from './layout/coverLayout'
import { bestMoments } from './layout/specialPages'
import type { MediaItem } from './media'
import type { BackChoice, Book, Box, CoverChoice, CoverDesign, Element, Page, PhotoLook } from './model'
import { FULL_CROP } from './ops'
import { coverChoice, effectiveBack } from './styles'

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

/** What a cover shows, the cover photo first; empty for a design without photos. */
export function coverPhotoIds(b: Book, side: CoverSide = 'front'): string[] {
  const page = coverPage(b, side)
  // A back without a photo design may still have photo paper the owner gave it, which is not the design's.
  if (!page || (side === 'back' && hasNoPhoto(effectiveBack(b).design, side))) return []
  const placed = coverPhotoEls(page).map((e) => e.photoId)
  return placed.length ? placed : page.bgPhotoId ? [page.bgPhotoId] : []
}

/** A side's cover photo: the one it shows, or the one it remembers while its design shows none. */
export function coverHeroId(b: Book, side: CoverSide = 'front'): string | null {
  if (!coverPage(b, side)) return null
  return (hasNoPhoto(shownChoice(b, side).design, side) ? savedChoice(b, side).keptPhotoId : undefined) ?? coverPhotoIds(b, side)[0] ?? null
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
export const usablePhotos = (b: Book, side: CoverSide = 'front'): number =>
  (coverHeroId(b, side) ?? (side === 'back' ? autoBackPhoto(b, []) : null) ? Math.max(1, b.photos.length) : 0)

/** Why a cover design can't be chosen now, for its tooltip; null when it can. */
export function designProblem(b: Book, design: CoverDesign, side: CoverSide = 'front'): string | null {
  const count = usablePhotos(b, side)
  if (fallbackDesign(design, count) === design) return null
  if (count === 1) return 'Add another photo to the book first'
  return b.photos.length ? 'Choose a cover photo first' : 'Add a photo to the book first'
}

const unique = (ids: (string | undefined)[]): string[] => [...new Set(ids.filter((id): id is string => id !== undefined))]

/**
 * The photos a collage shows, starting with `heroId`: the owner's picks, then the best moments, then any others. The
 * back's leaves the photos on the front for last.
 */
export function collagePhotos(b: Book, choice: CoverChoice, heroId: string, items: readonly MediaItem[], side: CoverSide = 'front'): string[] {
  const known = new Set(b.photos.map((p) => p.id))
  const picked = (choice.photoIds ?? []).slice(1).filter((id) => known.has(id))
  const best = bestMoments(b, [...items]).map((m) => m.item.id)
  const rest = [...b.picks, ...b.photos.map((p) => p.id)].filter((id) => known.has(id))
  const auto = [...best, ...rest], front = side === 'back' ? frontPhotos(b) : null
  return unique([heroId, ...picked, ...(front ? auto.filter((id) => !front.has(id)) : []), ...auto]).slice(0, collageCount(b, choice))
}

/**
 * The owner's picks with what the cover shows now in their places, since a photo can also be swapped on the page.
 * Photos the app added to them are not picks, unless a collage shows others than the app would have from `items`.
 */
export function pickedPhotos(b: Book, items: readonly MediaItem[], side: CoverSide = 'front'): string[] | undefined {
  const choice = shownChoice(b, side)
  const heroId = coverHeroId(b, side)
  const shown = hasNoPhoto(choice.design, side) ? unique([heroId ?? undefined]) : coverPhotoIds(b, side)
  if (choice.design === 'collage' && heroId && items.length) {
    const auto = collagePhotos(b, choice, heroId, items, side)
    if (shown.some((id) => !auto.includes(id))) return shown
  }
  const { photoIds } = savedChoice(b, side)
  return photoIds && unique([...shown.slice(0, photoIds.length), ...photoIds.slice(shown.length)])
}

// ---- A photo's own crop, filter and brightening ----------------------------------------------------

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
/** Whether a crop is one the app makes: the whole photo, or its middle at full width or full height. */
const isUsualCrop = (c: Box): boolean =>
  (near(c.w, 1) || near(c.h, 1)) && near(c.x, (1 - c.w) / 2) && near(c.y, (1 - c.h) / 2)

/** The crop for another window: the owner's own, else the whole photo, as the app's middle square would cut too much off a wide one. */
export const movedCrop = (c: Box): Box => (isUsualCrop(c) ? { ...FULL_CROP } : c)

/** `e` as it was remembered: its crop, filter and brightening from `look`. */
export function withLook(e: PhotoEl, look: PhotoLook | undefined): PhotoEl {
  if (!look) return e
  return { ...e, crop: look.crop, ...(look.filter ? { filter: look.filter } : {}), ...(look.brighten ? { brighten: true as const } : {}) }
}

/** The remembered looks after photos `gone` left the cover and the photos in `shown` came onto it; undefined when there are none. */
export function rememberLooks(looks: CoverChoice['photoLooks'], gone: readonly PhotoEl[], shown: readonly string[]): CoverChoice['photoLooks'] {
  const next = { ...looks }
  for (const id of shown) delete next[id]
  for (const e of gone) {
    const crop = movedCrop(e.crop)
    if (near(crop.w, 1) && near(crop.h, 1) && !e.filter && !e.brighten) delete next[e.photoId]
    else next[e.photoId] = { crop, ...(e.filter ? { filter: e.filter } : {}), ...(e.brighten ? { brighten: true } : {}) }
  }
  return Object.keys(next).length ? next : undefined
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

/** What a rebuild makes of a side's choice, starting with the cover photo `heroId` and keeping the owner's `picks` that are still in the book. */
function builtChoice(b: Book, side: CoverSide, choice: CoverChoice, heroId: string | undefined, picks: string[] | undefined, items: readonly MediaItem[]): { choice: CoverChoice; photoIds: string[] } {
  const known = new Set(b.photos.map((p) => p.id))
  // A missing first pick makes way for the app's photo, so the others keep their places in a collage.
  const photoIds = picks?.some((id) => known.has(id)) ? unique([heroId, ...picks.slice(1).filter((id) => known.has(id))]) : undefined
  const wanted: CoverChoice = { ...choice, ...(photoIds ? { photoIds } : {}) }
  const photos = !heroId ? [] : choice.design === 'collage' ? collagePhotos(b, wanted, heroId, items, side) : [heroId]
  const design = fallbackDesign(choice.design, photos.length)
  return { choice: { ...wanted, design, ...(hasNoPhoto(design, side) && heroId ? { keptPhotoId: heroId } : {}) }, photoIds: photos }
}

/**
 * The cover choice and photos for a rebuild of `b`, whose pages are still the old ones; `autoId` is the photo the app
 * would put on the cover. Photos the owner picked stay, unless they are no longer in the book. A book from before
 * picks were recorded counts its cover photo as picked when it is neither the app's choice now nor the last build's.
 */
export function coverForBuild(b: Book, items: readonly MediaItem[], autoId: string | undefined): { choice: CoverChoice; photoIds: string[] } {
  const known = new Set(b.photos.map((p) => p.id))
  const { photoIds: _ids, keptPhotoId: _kept, stickersOff, titleAt, ...choice } = coverChoice(b)
  void _ids; void _kept
  const shown = coverHeroId(b) ?? undefined
  const picks = pickedPhotos(b, [])
  const own = picks ? picks[0] : shown !== autoId && shown !== lastAutoPhoto(b) ? shown : undefined
  const heroId = own !== undefined && known.has(own) ? own : autoId
  const built = builtChoice(b, 'front', choice, heroId, picks, items)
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
 * old pages. A photo nobody is known to have picked stays too, unless the owner has since left it out of the book.
 */
export function backForBuild(b: Book, items: readonly MediaItem[]): { choice: BackChoice | undefined; photoIds: string[] } {
  if (!b.backCover) return { choice: undefined, photoIds: [] }
  const { photoIds: _ids, keptPhotoId: _kept, off, strip, taken, ...saved } = b.backCover
  void _ids; void _kept
  const parts: BackChoice = { ...(off ? { off } : {}), ...(strip ? { strip } : {}), ...(taken ? { taken } : {}) }
  const known = new Set(b.photos.map((p) => p.id))
  const picks = pickedPhotos(b, [], 'back')
  const shown = picks ? picks[0] : coverHeroId(b, 'back') ?? undefined
  const leftOut = !picks && shown !== undefined && !b.picks.includes(shown)
    && b.pages.some((p) => p.kind === 'content' && p.elements.some((e) => e.type === 'photo' && e.photoId === shown))
  const own = shown !== undefined && known.has(shown) && !leftOut ? shown : undefined
  const { design } = saved
  const heroId = own ?? (design && !hasNoPhoto(design, 'back') ? autoBackPhoto(b, items) ?? undefined : undefined)
  // A back that follows the front shows no photo, and only remembers what it had.
  const { choice, photoIds } = builtChoice(b, 'back', { ...saved, design: design ?? 'plain' }, heroId, picks, items)
  const { design: made, ...rest } = choice
  return { choice: { ...rest, ...(design ? { design: made } : {}), ...parts }, photoIds: hasNoPhoto(made, 'back') ? [] : photoIds }
}
