// The back cover's strip of small photos: its row, whether it is as the app made it, and bringing one back that was put
// away, on the page it was on or on one of another size.
import { isBackPhoto } from '../backRoles'
import { isUsualCrop, type PhotoEl } from '../coverPhotos'
import type { BackPage, Book, Box, CoverChoice, Element } from '../model'
import { onPage, pageOf, safeBox, samePage } from '../units'
import { AREAS, BODY_FACTORS, LINES, appWords, backSpots, hasOwnArea, near, otherSide, sameBox, stripCell, type Side, type Strip } from './backPlaces'
import { polaroidFit, rotatedBounds, tapeFit, tiltFor } from './diary'

const middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
const photosOf = (strip: readonly Element[]): PhotoEl[] => strip.filter(isBackPhoto)

/** The place of photo `i` of `n`, turned by `rotation`, in the strip's row `z`. */
function rowPlace(z: Strip, n: number, i: number, rotation: number) {
  // Only how far it leans counts for the room it takes; more than three photos share the room of three.
  const lean = (Math.asin(Math.abs(Math.sin((rotation * Math.PI) / 180))) * 180) / Math.PI
  return polaroidFit(stripCell(n > 3 ? { ...z, cw: (3 * z.cw) / n } : z, n, i), lean, z.w)
}

const sameRow = (a: Strip, b: Strip) => near(a.cx, b.cx) && near(a.y, b.y) && near(a.h, b.h) && near(a.w, b.w)

/** A row the app may have put a strip in, the page it is a row of, and how many of the strip's photos are still in it. */
export interface Row { z: Strip; on: BackPage; there: number; all: boolean }

/** Which of `photos` are in cells of `z`, in their order. One that was deleted leaves its cell empty. */
function inCells(z: Strip, photos: readonly PhotoEl[]): PhotoEl[] {
  let best: PhotoEl[] = []
  for (let n = photos.length; n <= Math.max(3, photos.length); n++) {
    const there: PhotoEl[] = []
    let next = 0
    for (const e of photos) {
      for (let i = next; i < n; i++) if (sameBox(rowPlace(z, n, i, e.rotation).box, e.box)) { there.push(e); next = i + 1; break }
    }
    if (there.length > best.length) best = there
  }
  return best
}

/**
 * The app's row on one of `pages` that most of the strip's photos are in, in any design and below a blurb of any length;
 * null when none is in one.
 */
export function findRow(strip: readonly Element[], pages: readonly Book[], side: Side): Row | null {
  const photos = photosOf(strip)
  let best: Row | null = null
  const tried = new Set<string>()
  const words = { until: '', made: '' }
  for (const page of pages) for (const s of [side, otherSide(side)]) for (const design of AREAS) {
    const own = hasOwnArea({ design })
    for (const factor of own ? BODY_FACTORS.slice(0, 1) : BODY_FACTORS) for (const facts of own ? ['-'] : ['-', '']) for (const blurb of own ? LINES.slice(0, 1) : LINES) {
      const z = backSpots(page, { design }, s, { ...words, facts, blurb }, factor).photos
      if (!z) break
      const key = [z.cx, z.y, z.w].map((v) => v.toFixed(6)).join()
      if (tried.has(key)) continue
      tried.add(key)
      const there = inCells(z, photos)
      if (there.length > (best?.there ?? 0)) best = { z, on: pageOf(page), there: there.length, all: there.length === photos.length }
      if (best?.all) return best
    }
  }
  return best
}

/** Whether the tape is on its photo as the app puts it. */
function isTaped(e: PhotoEl, tape: Element | undefined): boolean {
  const { x, y } = middle(e.box), at = tapeFit(x, y, e.box.w, e.box.h, e.rotation)
  return !!tape && near(tape.rotation, at.rotation) && sameBox(tape.box, at.box)
}

/**
 * Whether the owner edited the strip itself, `row` being where the app had it: a photo swapped, captioned, cropped,
 * turned, moved or without its tape, or one framed or coloured unlike the others. What a whole-book change gives them
 * all, or a photo missing, is no edit.
 */
export function isEditedStrip(strip: readonly Element[], row: Row | null): boolean {
  const photos = photosOf(strip), [one] = photos
  return !row?.all || photos.some((e) => !!e.caption || !isUsualCrop(e.crop) || !near(e.rotation, tiltFor(e.photoId)) || !isTaped(e, strip.find((t) => t.id === `${e.id}.tape`))
    || e.frame !== one.frame || e.filter !== one.filter || e.brighten !== one.brighten)
}
/** Whether a strip the owner did not edit is also without whole-book changes, so that a new one would be just like it. */
export const isPlainStrip = (strip: readonly Element[]): boolean => photosOf(strip).every((e) => e.frame === 'polaroid' && !e.filter && !e.brighten)

/** The strip with each photo in the box `place` gives it, and its tape with it; what stays is the same element. */
function placed(strip: readonly Element[], place: (e: PhotoEl, i: number) => Box): Element[] {
  const photos = photosOf(strip), boxes = photos.map(place)
  return strip.map((e): Element => {
    const i = photos.findIndex((p) => p === e || `${p.id}.tape` === e.id), photo = photos[i], box = boxes[i]
    if (!photo || sameBox(box, photo.box)) return e
    if (e === photo) return { ...photo, box }
    const was = middle(photo.box), now = middle(box)
    if (isTaped(photo, e)) return { ...e, ...tapeFit(now.x, now.y, box.w, box.h, photo.rotation) } as Element
    // A tape the owner moved keeps its place on the photo.
    const k = box.w / photo.box.w, at = middle(e.box), w = e.box.w * k
    return { ...e, box: { x: now.x + (at.x - was.x) * k - w / 2, y: now.y + (at.y - was.y) * k - e.box.h / 2, w, h: e.box.h } }
  })
}

/** The whole strip in the row `z`. */
export const inRow = (strip: readonly Element[], z: Strip): Element[] => {
  const n = photosOf(strip).length
  return placed(strip, (e, i) => rowPlace(z, n, i, e.rotation).box)
}

/** The strip moved, and made smaller when it must be, as a group to lie inside `s`. */
function within(strip: Element[], s: Box): Element[] {
  let out = strip
  for (let turn = 0; turn < 4; turn++) {
    const all = out.map((e) => rotatedBounds(e.box, e.rotation))
    const x = Math.min(...all.map((b) => b.x)), y = Math.min(...all.map((b) => b.y))
    const w = Math.max(...all.map((b) => b.x + b.w)) - x, h = Math.max(...all.map((b) => b.y + b.h)) - y
    const k = Math.min(1, s.w / w, s.h / h)
    if (k > 1 - 1e-9) {
      const dx = Math.max(s.x, Math.min(x, s.x + s.w - w)) - x, dy = Math.max(s.y, Math.min(y, s.y + s.h - h)) - y
      return near(dx, 0) && near(dy, 0) ? out : placed(out, (e) => ({ ...e.box, x: e.box.x + dx, y: e.box.y + dy }))
    }
    // A tape does not get lower with its photo, so a little more than the share is taken off.
    out = placed(out, ({ box }) => ({ x: x + (box.x - x) * k * 0.98, y: y + (box.y - y) * k * 0.98, w: box.w * k * 0.98, h: box.h * k * 0.98 }))
  }
  return out
}

/**
 * The strip as the owner arranged it on the page `on`, for a design of `book` that leaves the whole page, with its row at
 * `z`: just as it was when the page and the row are the same. Else one wholly in its row goes in the new row, and any other
 * moves as a group; on a page of another size or margins it does so inside the safe area, smaller if the page is.
 */
function arranged(book: Book, strip: readonly Element[], on: BackPage | undefined, z: Strip, side: Side): Element[] {
  const page = onPage(book, on), same = !!on && samePage(on, pageOf(book))
  const row = findRow(strip, [page], side)
  if (same && (!row || sameRow(row.z, z))) return [...strip]
  if (row?.all) return inRow(strip, z)
  const from = row?.z ?? backSpots(page, { design: 'kraft' }, side, appWords(page)).photos
  const share = from ? z.w / from.w : 1, k = same ? share : Math.min(1, share)
  const a = from ? rowPlace(from, 1, 0, 0) : { cx: z.cx, cy: middle(photosOf(strip)[0].box).y }, b = rowPlace(z, 1, 0, 0)
  const moved = placed(strip, (e) => ({ x: b.cx + (e.box.x - a.cx) * k, y: b.cy + (e.box.y - a.cy) * k, w: e.box.w * k, h: e.box.h * k }))
  return same ? moved : within(moved, safeBox(book, side))
}

/** The strip `strip`, arranged on the page `on`, for the design `to` with its row at `z`: in the row where the design has other things around it, and then what to `keep` of the owner's arrangement. */
export function broughtBack(book: Book, strip: readonly Element[], on: BackPage | undefined, to: CoverChoice, z: Strip, side: Side): { els: Element[]; keep: boolean } {
  if (!hasOwnArea(to)) return { els: arranged(book, strip, on, z, side), keep: false }
  return { els: inRow(strip, z), keep: !findRow(strip, [onPage(book, on)], side)?.all }
}

/** The strip on the page with the places it has in `kept`, the owner's arrangement, for as long as the page shows it in a row. */
export function withPlaces(strip: readonly Element[], kept: readonly Element[]): Element[] {
  const places = new Map(kept.map((e) => [e.id, e]))
  const turned = new Map(photosOf(strip).filter((e) => places.has(e.id) && !near(places.get(e.id)!.rotation, e.rotation)).map((e) => [`${e.id}.tape`, e]))
  return strip.map((e): Element => {
    const k = places.get(e.id), photo = turned.get(e.id)
    // The tape of a photo turned since goes with it.
    if (photo) { const { box } = places.get(photo.id)!, { x, y } = middle(box); return { ...e, ...tapeFit(x, y, box.w, box.h, photo.rotation) } as Element }
    return k ? { ...e, box: k.box, ...(e.type === 'tape' ? { rotation: k.rotation } : {}) } as Element : e
  })
}
