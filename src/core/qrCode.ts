// The rules for a QR code element: what link is accepted, its caption, and its sizes in mm.
import { pinCorner } from './corner'
import { say, type LangId } from './lang'
import { uid, type Box, type QrEl } from './model'
import { qrMatrix } from './qr'

export type { QrEl }

export const QR_MAX_CHARS = 200
/** Quiet zone, in modules, on every side of the code. */
export const QR_QUIET = 4
/** Height of the caption strip under the code, in mm. */
export const QR_CAPTION_MM = 6
/** Smallest width of a code, in mm. */
export const QR_MIN_W = 15
export const QR_CAPTION_MAX = 40
/** The English caption the Add QR code form starts with; other book languages start with their own (`qrCaption`). */
export const QR_DEFAULT_CAPTION = 'Scan to watch'
export const QR_INK = '#1a1a1a'
export const QR_LINK_MESSAGE = 'Paste a link that starts with https:// (200 characters at most).'

/** The trimmed link when it is an http(s) link without spaces or control characters, at most 200 characters,
 *  that fits a QR code; else null. The one link rule used by the add form, the Inspector and serialize. */
export function cleanQrLink(raw: string): string | null {
  const link = raw.trim()
  if (!/^https?:\/\/./i.test(link)) return null
  if (/[\s\p{Cc}]/u.test(link)) return null
  if ([...link].length > QR_MAX_CHARS) return null
  return qrMatrix(link) ? link : null
}

/** The trimmed caption cut to 40 characters, or undefined when blank. */
export function cleanQrCaption(raw: string): string | undefined {
  const caption = [...raw.trim()].slice(0, QR_CAPTION_MAX).join('').trim()
  return caption ? caption : undefined
}

/** Modules per side of the code for a valid link. */
export function qrModules(url: string): number {
  return qrMatrix(url)?.length ?? 0
}

/** Width of a new code: modules (with the quiet zone) at least 0.6 mm, and never under 30 mm. */
export function qrDefaultWidth(url: string): number {
  return Math.max(30, Math.ceil(((qrModules(url) + 2 * QR_QUIET) * 6) / 10))
}

/** The smallest width that keeps modules at 0.5 mm, below which the print check warns. */
export function qrScanWidth(url: string): number {
  return Math.ceil((qrModules(url) + 2 * QR_QUIET) / 2)
}

/** Box height: the code square, plus the caption strip when there is a caption. */
export function qrBoxHeight(w: number, caption?: string): number {
  return cleanQrCaption(caption ?? '') ? w + QR_CAPTION_MM : w
}

/** Where the parts of a code sit, in element-local mm: the white card is the whole box, the code starts one quiet
 *  zone in, and the caption strip is the bottom 6 mm (null without a caption). Shared by the editor and the PDF. */
export function qrLayout(el: QrEl): { card: Box; module: number; origin: { x: number; y: number }; caption: Box | null } {
  const { w, h } = el.box
  const module = w / (qrModules(el.url) + 2 * QR_QUIET)
  const origin = QR_QUIET * module
  return {
    card: { x: 0, y: 0, w, h },
    module,
    origin: { x: origin, y: origin },
    caption: cleanQrCaption(el.caption ?? '') ? { x: 0, y: w, w, h: QR_CAPTION_MM } : null,
  }
}

/** The caption the Add QR code form starts with, in the book's language. */
export const qrDefaultCaption = (lang: LangId): string => say(lang, { key: 'qrCaption' })

/**
 * A new code centred on `centre`, at its default width; a blank caption means none. Given the book's language, a
 * caption that is still the form's pre-filled one records it, so a language change can rewrite it.
 */
export function newQrEl(url: string, caption: string | undefined, centre: { x: number; y: number }, lang?: LangId): QrEl {
  const link = cleanQrLink(url) ?? url.trim()
  const text = cleanQrCaption(caption ?? '')
  const w = qrDefaultWidth(link)
  const h = qrBoxHeight(w, text)
  const said = lang !== undefined && text !== undefined && text === qrDefaultCaption(lang) ? { captionSaid: { key: 'qrCaption' as const } } : {}
  return { id: uid(), type: 'qr', box: { x: centre.x - w / 2, y: centre.y - h / 2, w, h }, rotation: 0, url: link, caption: text, ...said }
}

/** What to change on a code for a new link and/or caption (the box height follows the caption, keeping the top-left corner on the page);
 *  null when the new link is not valid. */
export function qrPatch(el: QrEl, change: { url?: string; caption?: string }): Partial<QrEl> | null {
  const patch: Partial<QrEl> = {}
  if (change.url !== undefined) {
    const link = cleanQrLink(change.url)
    if (!link) return null
    patch.url = link
  }
  if (change.caption !== undefined) {
    const caption = cleanQrCaption(change.caption)
    patch.caption = caption
    patch.box = pinCorner(el.box, el.rotation, 'se', el.box.w, qrBoxHeight(el.box.w, caption)) // the top-left stays put
  }
  return patch
}

/** A freely resized box made square-keeping: x and y as given, width at least 15 mm, height from the caption. */
export function qrResizeBox(el: QrEl, box: Box): Box {
  const w = Math.max(QR_MIN_W, box.w)
  return { x: box.x, y: box.y, w, h: qrBoxHeight(w, el.caption) }
}
