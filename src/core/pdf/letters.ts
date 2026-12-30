// Letters the app's own fonts lack, drawn by the device (DeviceLetters, a canvas in the browser) and put in the PDF as
// pictures with see-through ground, on the baseline of the words beside them.
import { PDFRawStream, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, type PDFDocument, type PDFName, type PDFPage, type PDFRef } from 'pdf-lib'
import { zlibSync } from 'fflate'
import type { FontId } from '../model'

/** A run of letters as the device draws it: straight RGBA pixels, `left` from the pen to the picture and `baseline` from its top (px). Nothing to see: no pixels. */
export interface LetterPicture { rgba: Uint8ClampedArray; w: number; h: number; left: number; baseline: number }

/** A bold or italic text's letters: the bold `weight`, or an `outline` so wide (em) around the usual ones, never around emoji. */
export interface LetterLook { weight?: 700; outline?: number; italic?: true }

/** The device's own fonts, through the font list the editor shows a text in; `look` only for a text that has one. */
export interface DeviceLetters {
  /** Loads what `text` needs; false when the device can't draw here. To be waited for before the others are used. */
  ready(text: string, font: FontId, look?: LetterLook): Promise<boolean>
  /** The width of `text` on one line (em). */
  width(text: string, font: FontId, look?: LetterLook): number
  /** `text` in `color` at `px` pixels per em; null when it can't. */
  draw(text: string, font: FontId, px: number, color: string, look?: LetterLook): LetterPicture | null
  /** Whether the device itself has no letter for some of `text`. */
  lacks(text: string, font: FontId, look?: LetterLook): boolean
}

/** Print sharpness of the pictures. */
const LETTER_DPI = 600
/** The most pixels of one picture: a line across a square page is under it, a title in very large letters is made coarser. */
export const LETTER_MAX_PX = 6_000_000
const LETTER_MAX_SIDE = 8000
/** The room a line of letters takes up and down, marks and all (em). */
const TALL = 1.6

/** A picture ready for a PDF, its measures in em: compressed, and kept as Blobs, which the browser may hold on disk. */
interface Letters { w: number; h: number; left: number; baseline: number; px: { w: number; h: number }; rgb: Blob; flat: boolean; alpha: Blob }
export type LetterCache = Map<string, Promise<Letters | null>>

const pack = (b: Uint8Array): Blob => new Blob([zlibSync(b) as BlobPart])

/** The colours and the see-through part of a picture; a single colour is kept as one pixel. */
function split(p: LetterPicture, color: string, opacity: number): Pick<Letters, 'rgb' | 'flat' | 'alpha'> {
  const n = p.w * p.h, ink = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)), alpha = new Uint8Array(n)
  let flat = true
  for (let i = 0; i < n; i++) {
    const a = p.rgba[4 * i + 3]
    alpha[i] = Math.round(a * opacity)
    // Faint pixels don't hold their colour exactly.
    if (flat && a > 200) for (let c = 0; c < 3; c++) if (Math.abs(p.rgba[4 * i + c] - ink[c]) > 8) flat = false
  }
  if (flat) return { rgb: pack(Uint8Array.from(ink)), flat, alpha: pack(alpha) }
  const rgb = new Uint8Array(3 * n)
  // Under see-through pixels the colour beside them goes on, so that no dark edge shows when a printer smooths the picture.
  let last = 0
  while (last < n - 1 && p.rgba[4 * last + 3] < 32) last++
  for (let i = 0; i < n; i++) {
    if (p.rgba[4 * i + 3] >= 32) last = i
    for (let c = 0; c < 3; c++) rgb[3 * i + c] = p.rgba[4 * last + c]
  }
  return { rgb: pack(rgb), flat, alpha: pack(alpha) }
}

const embedded = new WeakMap<PDFDocument, Map<string, PDFRef>>()
/** What each page calls the pictures it shows. */
const names = new WeakMap<PDFPage, Map<string, PDFName>>()

async function embed(doc: PDFDocument, key: string, l: Letters): Promise<PDFRef> {
  let refs = embedded.get(doc)
  if (!refs) embedded.set(doc, refs = new Map())
  const known = refs.get(key)
  if (known) return known
  const image = async (data: Blob, dict: Record<string, string | number | PDFRef>) =>
    doc.context.register(PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', BitsPerComponent: 8, Filter: 'FlateDecode', ...dict }), new Uint8Array(await data.arrayBuffer())))
  const mask = await image(l.alpha, { Width: l.px.w, Height: l.px.h, ColorSpace: 'DeviceGray' })
  const ref = await image(l.rgb, { Width: l.flat ? 1 : l.px.w, Height: l.flat ? 1 : l.px.h, ColorSpace: 'DeviceRGB', SMask: mask })
  refs.set(key, ref)
  return ref
}

/** The device could not do what it said it could: the text is drawn again without it. */
export class DeviceFailed extends Error {}

/** `ask` of the device; whatever goes wrong there is a DeviceFailed. */
export function askDevice<T>(ask: () => T): T {
  try { return ask() } catch (e) { throw new DeviceFailed(String(e)) }
}
/** The look as a last argument, or none: a plain text asks as it always did. */
export const withLook = (look?: LetterLook): [] | [LetterLook] => (look ? [look] : [])
/** A look as part of a cache's key; nothing for a plain text. */
export const lookKey = (look?: LetterLook): string => (look ? `${look.weight ?? ''}/${look.outline ?? ''}/${look.italic ?? ''}` : '')

export function deviceWidth(device: DeviceLetters, text: string, font: FontId, look?: LetterLook): number {
  const w = askDevice(() => device.width(text, font, ...withLook(look)))
  if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) throw new DeviceFailed(`no width for ${text}`)
  return w
}

const isPicture = (p: LetterPicture): boolean =>
  [p.w, p.h].every((v) => Number.isInteger(v) && v >= 0) && Number.isFinite(p.left) && Number.isFinite(p.baseline) && p.rgba.length === 4 * p.w * p.h

export interface LettersAt { text: string; font: FontId; sizePt: number; color: string; opacity: number; look?: LetterLook; x: number; y: number }

/**
 * Makes a run of the device's letters for the pen at (x, y) on the baseline (pt, y up), once per text, font, look, size
 * and colour in `cache` and once in each document, and gives what puts it on `page`. Nothing is on the page before that;
 * a DeviceFailed when the device could not.
 */
export async function makeLetters(doc: PDFDocument, page: PDFPage, cache: LetterCache, device: DeviceLetters, at: LettersAt): Promise<() => void> {
  const { text, font, sizePt, color, opacity, look } = at
  const key = [font + lookKey(look), sizePt.toFixed(3), color, opacity, text].join('|')
  let made = cache.get(key)
  if (!made) {
    made = (async () => {
      const width = Math.max(1, deviceWidth(device, text, font, look))
      const px = Math.min((sizePt / 72) * LETTER_DPI, Math.sqrt(LETTER_MAX_PX / (width * TALL)), LETTER_MAX_SIDE / width)
      const p = device.draw(text, font, px, color, ...withLook(look))
      if (!p || !isPicture(p)) return null
      return { w: p.w / px, h: p.h / px, left: p.left / px, baseline: p.baseline / px, px: { w: p.w, h: p.h }, ...split(p, color, opacity) }
    })().catch(() => null)
    cache.set(key, made)
  }
  const l = await made
  if (!l) throw new DeviceFailed(`no picture of ${text}`)
  if (l.px.w === 0 || l.px.h === 0) return () => {}
  const ref = await embed(doc, key, l).catch((e) => { throw new DeviceFailed(String(e)) })
  return () => {
    let known = names.get(page)
    if (!known) names.set(page, known = new Map())
    let name = known.get(key)
    if (!name) known.set(key, name = page.node.newXObject('Letters', ref))
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(l.w * sizePt, 0, 0, l.h * sizePt, at.x + l.left * sizePt, at.y - (l.h - l.baseline) * sizePt),
      drawObject(name), popGraphicsState(),
    )
  }
}
