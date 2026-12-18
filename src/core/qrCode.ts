// The rules for a QR code element: what link is accepted, its caption, and its sizes in mm.
import { qrMatrix } from './qr'

export const QR_MAX_CHARS = 200
/** Quiet zone, in modules, on every side of the code. */
export const QR_QUIET = 4
/** Height of the caption strip under the code, in mm. */
export const QR_CAPTION_MM = 6
/** Smallest width of a code, in mm. */
export const QR_MIN_W = 15
export const QR_CAPTION_MAX = 40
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
