import type { Book, Box, Element, Page } from '../model'
import { uid, markUsed } from '../model'
import { FULL_CROP, type Op, type PaperPatch } from '../ops'
import { edgeArea, headingBottom, layoutArea, tapeOwner } from './pageLayouts'
import { pageSide } from './spreads'
import { safeBox } from '../units'

type PhotoEl = Extract<Element, { type: 'photo' }>

/** Which half of a two-page panorama a photo is; the two halves share an id. */
export type PanoramaLink = { id: string; half: 'left' | 'right' }

export const isPanoramaHalf = (el: Element): boolean => el.type === 'photo' && el.panorama !== undefined

const isOpener = (p: Page): boolean => p.elements.some(e => e.type === 'text' && e.role === 'chapter-title')

const photosOf = (p: Page): PhotoEl[] => p.elements.filter((e): e is PhotoEl => e.type === 'photo')

/**
 * The index of the page facing `pageIndex` when "Across both pages" may be offered, else null: the page is content
 * with exactly one photo, and its facing page (left `i` faces `i + 1`, right `i >= 2` faces `i - 1`) exists, is
 * content, has no photos and is not a chapter opener (nor is the page itself).
 */
export function panoramaFacing(book: Book, pageIndex: number): number | null {
  const page = book.pages[pageIndex]
  if (!page || page.kind !== 'content' || photosOf(page).length !== 1 || isOpener(page)) return null
  const facing = pageSide(pageIndex) === 'left' ? pageIndex + 1 : pageIndex - 1
  if (pageIndex === 0 || facing < 1) return null
  const other = book.pages[facing]
  return other && other.kind === 'content' && photosOf(other).length === 0 && !isOpener(other) ? facing : null
}

/**
 * The two halves' boxes for the pair whose left page is `leftIndex`: the photo spans both pages' bleed, from 2 mm
 * under the lower of the two headings (or the top bleed edge when neither page has one) to the bottom bleed edge.
 */
export function panoramaBoxes(book: Book, leftIndex: number): { left: Box; right: Box } {
  const { trim, bleed: b } = book
  const bottoms = [leftIndex, leftIndex + 1].flatMap(i => {
    const page = book.pages[i]
    const bottom = page && headingBottom(page, safeBox(book, pageSide(i)))
    return bottom === undefined ? [] : [bottom]
  })
  const top = bottoms.length ? Math.max(...bottoms) + 2 : -b // no floor: a heading in the margin still pushes the top down
  const y = top, w = 2 * trim.w + 2 * b, h = Math.max(1, trim.h + b - top)
  return { left: { x: -b, y, w, h }, right: { x: -trim.w - b, y, w, h } }
}

/** The other half of a panorama half, by its panorama id on the facing page; null for anything else. */
export function panoramaPartner(book: Book, pageId: string, elId: string): { pageId: string; elId: string } | null {
  const i = book.pages.findIndex(p => p.id === pageId)
  const el = book.pages[i]?.elements.find(e => e.id === elId)
  if (!el || el.type !== 'photo' || !el.panorama) return null
  const other = book.pages[pageSide(i) === 'left' ? i + 1 : i - 1]
  const mate = other?.elements.find(e => e.type === 'photo' && e.panorama?.id === el.panorama!.id)
  return other && mate ? { pageId: other.id, elId: mate.id } : null
}

/** "Across both pages": the page's one photo becomes a panorama over it and its empty facing page. Whole-photo crop; the filter and brighten are kept. */
export const makePanorama = (pageId: string): Op => b => {
  const i = b.pages.findIndex(p => p.id === pageId)
  const facing = panoramaFacing(b, i)
  if (facing === null) return b
  const photo = photosOf(b.pages[i])[0]
  const leftIndex = pageSide(i) === 'left' ? i : facing
  const boxes = panoramaBoxes(b, leftIndex)
  const id = uid()
  const half = (side: 'left' | 'right', elId: string): PhotoEl => ({
    id: elId, type: 'photo', box: boxes[side], rotation: 0, photoId: photo.photoId, crop: { ...FULL_CROP }, frame: 'none',
    ...(photo.filter ? { filter: photo.filter } : {}), ...(photo.brighten ? { brighten: true as const } : {}), ...(photo.caption !== undefined ? { caption: photo.caption } : {}), ...(photo.captionSaid ? { captionSaid: photo.captionSaid } : {}), panorama: { id, half: side },
  })
  // The half on the photo's own page keeps its id, so a selection of it survives.
  const left = half('left', leftIndex === i ? photo.id : uid()), right = half('right', leftIndex === i ? uid() : photo.id)
  const pages = b.pages.slice()
  const rightIndex = leftIndex + 1
  // The photo's own tape goes (it would sit on the spread-wide photo); the caption data stays, unshown on a frameless photo.
  const mine = (e: Element) => e.id === photo.id || (e.type === 'tape' && tapeOwner(e.box, photosOf(b.pages[i])) === photo)
  pages[leftIndex] = markUsed({ ...b.pages[leftIndex], elements: [left, ...b.pages[leftIndex].elements.filter(e => !mine(e))] })
  pages[rightIndex] = markUsed({ ...b.pages[rightIndex], elements: [right, ...b.pages[rightIndex].elements.filter(e => !mine(e))] })
  return { ...b, pages }
}

/** "Back to one page": both halves go; one ordinary photo (whole-photo crop, filter kept) fills the left page as Full page does for a frameless photo. */
export const unmakePanorama = (pageId: string, elId: string): Op => b => {
  const partner = panoramaPartner(b, pageId, elId)
  if (!partner) return b
  const i = b.pages.findIndex(p => p.id === pageId)
  const leftIndex = pageSide(i) === 'left' ? i : i - 1
  const left = b.pages[leftIndex], right = b.pages[leftIndex + 1]
  const half = left.elements.find((e): e is PhotoEl => e.type === 'photo' && e.panorama !== undefined)
  if (!half) return b
  const rest = left.elements.filter(e => e !== half)
  const a = layoutArea(b, { ...left, elements: rest }, leftIndex)
  const { panorama: _p, ...base } = half
  void _p
  const photo: PhotoEl = { ...base, box: { x: a.x + 2, y: a.y + 2, w: a.w - 4, h: a.h - 4 }, rotation: 0, crop: { ...FULL_CROP }, frame: 'none' }
  const pages = b.pages.slice()
  pages[leftIndex] = markUsed({ ...left, elements: [photo, ...rest] })
  pages[leftIndex + 1] = markUsed({ ...right, elements: right.elements.filter(e => !(e.type === 'photo' && e.panorama?.id === half.panorama!.id)) })
  return { ...b, pages }
}

const halfOf = (p: Page | undefined, side?: 'left' | 'right'): PhotoEl | undefined =>
  p?.elements.find((e): e is PhotoEl => e.type === 'photo' && e.panorama !== undefined && (side === undefined || e.panorama.half === side))

/** Whether the page at `i` holds the left half of a panorama whose right half is on the next page (both content pages). */
export function startsPair(pages: Page[], i: number): boolean {
  const left = halfOf(pages[i], 'left'), right = halfOf(pages[i + 1], 'right')
  return !!left && !!right && left.panorama!.id === right.panorama!.id && pages[i].kind === 'content' && pages[i + 1].kind === 'content'
}

/**
 * Walks the pages: wherever a panorama's left half (with its right half on the next page) would sit on a right page,
 * one blank content page with `paper` (or what `paper` returns for the pages before it) goes in just before it, putting it and everything after back on their side.
 */
export function fillForPanoramas(pages: Page[], paper: PaperPatch | ((before: Page[]) => PaperPatch)): Page[] {
  let out = pages
  for (let i = 0; i < out.length; i++) {
    if (pageSide(i) === 'right' && startsPair(out, i)) {
      out = [...out.slice(0, i), { id: uid(), kind: 'content', ...(typeof paper === 'function' ? paper(out.slice(0, i)) : paper), elements: [], filler: true }, ...out.slice(i)]
      i++ // the pair now starts one on, on a left page
    }
  }
  return out
}

/**
 * Every half not in a valid pair becomes an ordinary photo (no `panorama`, its page's edge-to-edge box, rotation 0,
 * crop and filter kept). With `refit`, every valid pair's boxes are also re-fitted (after a trim or margin change).
 * The same book when nothing changes.
 */
export function repairPanoramas(book: Book, refit = false): Book {
  if (!book.pages.some(p => halfOf(p))) return book
  const pages = book.pages.slice()
  let changed = false
  const set = (i: number, elements: Element[]) => { pages[i] = { ...pages[i], elements }; changed = true }
  const same = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
  for (let i = 0; i < pages.length; i++) {
    if (pageSide(i) === 'left' && startsPair(book.pages, i)) {
      if (refit) {
        const boxes = panoramaBoxes(book, i)
        for (const [j, side] of [[i, 'left'], [i + 1, 'right']] as const) {
          const half = halfOf(pages[j], side)!
          if (!same(half.box, boxes[side]) || half.rotation !== 0) set(j, pages[j].elements.map(e => (e === half ? { ...half, box: boxes[side], rotation: 0 } : e)))
        }
      }
      i++
      continue
    }
    if (halfOf(pages[i])) {
      set(i, pages[i].elements.map(e => {
        if (!(e.type === 'photo' && e.panorama)) return e
        const { panorama: _p, ...rest } = e
        void _p
        return { ...rest, box: edgeArea(book, pages[i], i), rotation: 0 }
      }))
    }
  }
  return changed ? { ...book, pages } : book
}
