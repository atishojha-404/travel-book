import type { MediaItem } from './media'
import type { Book, Box, Element, Page } from './model'
import { rotatedBounds } from './layout/diary'
import { pageSide } from './layout/spreads'
import { isPanoramaHalf } from './layout/panorama'
import { copyPages, coverForCopy } from './pdf/plan'
import { PT_TO_MM, pictureWindowBox } from './style'
import { captionLook } from './styles'
import { QR_QUIET, qrModules, qrScanWidth } from './qrCode'
import { isBackText } from './backRoles'
import { bleedBox, safeBox } from './units'

export type Severity = 'warn' | 'note'
export type CheckId = 'blurry' | 'edge' | 'fold' | 'tiny' | 'dark' | 'empty' | 'missing'

export interface PrintIssue {
  check: CheckId
  severity: Severity
  /** The page to open for "Show me"; null for personal-copy covers, which Edit does not show. */
  pageId: string | null
  elId: string | null
  label: string
  message: string
  /** `${check}:${pageId ?? copyLabel}:${elId ?? ''}`, stable across re-runs. */
  key: string
  /** On a personal-copy cover (pageId null): the crew member's id, for ordering. */
  copyId?: string
}

/** `copyId` and `stable` are set on a personal copy's cover, whose element ids change on every call (see `issue`). */
/** `brighten`: the element has "Brighten for print" on (never set for a photo background). */
export interface PhotoUse { pageId: string; elId: string | null; photoId: string; label: string; copyId?: string; stable?: string; brighten?: true }

const TOLERANCE_MM = 1
const MM_PER_INCH = 25.4
const MAX_WHAT = 30
const REACH_MM = 0.5

export function pageLabel(book: Book, index: number): string {
  const kind = book.pages[index]?.kind
  if (index === 0 && kind === 'cover') return 'Cover'
  if (index === book.pages.length - 1 && kind === 'back') return 'Back cover'
  return `Page ${index + 1}`
}

/** The photo's file name (the last part of its relPath), or its id. */
export function fileName(book: Book, photoId: string): string {
  const rel = book.photos.find((p) => p.id === photoId)?.relPath
  return rel?.split(/[/\\]/).pop() || photoId
}

const pt1 = (n: number) => String(Math.round(n * 10) / 10)

/** What an element is called in a message: its clipped text in curly quotes, or "A photo"… ; null for text with none. */
function whatOf(el: Element): string | null {
  switch (el.type) {
    case 'text': {
      const cps = Array.from(el.text.trim())
      if (cps.length === 0) return null
      return `“${cps.slice(0, MAX_WHAT).join('')}${cps.length > MAX_WHAT ? '…' : ''}”`
    }
    case 'photo': return 'A photo'
    case 'sticker': return 'A sticker'
    case 'stamp': return 'A stamp'
    case 'qr': return 'A QR code'
    case 'piece': return `A ${el.kind}`
    default: return null
  }
}

/** A photo's pixels as shown upright (width and height swap for orientations 5 to 8). */
export function uprightPx(item: MediaItem): { w: number; h: number } {
  return item.orientation >= 5 && item.orientation <= 8 ? { w: item.height, h: item.width } : { w: item.width, h: item.height }
}

export function dpiOf(item: MediaItem, crop: Box, win: { w: number; h: number }): number | null {
  if (win.w <= 0 || win.h <= 0) return null
  const { w, h } = uprightPx(item)
  if (!(w > 0) || !(h > 0)) return null // pixel size unknown (e.g. a HEIC with no size tags): no verdict
  return Math.min((w * crop.w) / (win.w / MM_PER_INCH), (h * crop.h) / (win.h / MM_PER_INCH))
}

const FULL_CROP: Box = { x: 0, y: 0, w: 1, h: 1 }

/** Where an element or page is, for naming an issue. */
export interface Where { pageId: string | null; label: string; /** Key part for a copy cover (the member's id); unused when pageId is set. */ copyId?: string }

/**
 * `keyEl` is what identifies the element in the key. On a copy cover, coverForCopy makes new element ids on every
 * call, so the key uses the element's role or position instead (`stable`), and the member's id, not their name.
 */
export function issue(at: Where, check: CheckId, severity: Severity, elId: string | null, message: string, stable?: string): PrintIssue {
  const part = at.pageId ?? `copy-${at.copyId}`
  return {
    check, severity, pageId: at.pageId, elId, label: at.label, message, key: `${check}:${part}:${(at.pageId === null ? stable : elId) ?? ''}`,
    ...(at.pageId === null && at.copyId !== undefined && { copyId: at.copyId }),
  }
}

function blurry(book: Book, at: Where, byId: Map<string, MediaItem>, photoId: string, crop: Box, win: { w: number; h: number }, elId: string | null, stable?: string): PrintIssue | null {
  const item = byId.get(photoId)
  if (!item) return null
  const dpi = dpiOf(item, crop, win)
  if (dpi === null) return null
  const n = Math.round(dpi) // thresholds use the number the message shows
  if (n < 150) return issue(at, 'blurry', 'warn', elId, `${fileName(book, photoId)} will print blurry (${n} dpi)`, stable)
  if (n < 200) return issue(at, 'blurry', 'note', elId, `${fileName(book, photoId)} may look soft (${n} dpi)`, stable)
  return null
}

/** For a printer's own distances: how far over the line is let pass, and whether tape and drawings are named too (as notes). */
export interface Strict { distances?: Pick<Book, 'safe' | 'gutterSafe'>; slackMm?: number; decor?: boolean }

/** The checks of one page, in page, element, then check order. `inside` is false for the cover and back, which have no fold. */
function pageIssues(book: Book, page: Page, at: Where, side: 'left' | 'right', inside: boolean, byId: Map<string, MediaItem>, only: 'copy-cover' | 'all', { slackMm = TOLERANCE_MM, decor = false }: Strict = {}): PrintIssue[] {
  const out: PrintIssue[] = []
  const safe = inside ? safeBox(book, side) : { x: book.safe, y: book.safe, w: book.trim.w - 2 * book.safe, h: book.trim.h - 2 * book.safe }
  const all = only === 'all'
  const add = (i: PrintIssue | null) => { if (i) out.push(i) }

  if (page.background === 'photo' && page.bgPhotoId) {
    add(blurry(book, at, byId, page.bgPhotoId, FULL_CROP, bleedBox(book), null))
  }
  for (const [i, el] of page.elements.entries()) {
    const st = ('role' in el && el.role) || `#${i}`
    if (el.type === 'photo' && el.panorama?.half !== 'right') add(blurry(book, at, byId, el.photoId, el.crop, pictureWindowBox(el), el.id, st))
    const what = whatOf(el) // null for tape, doodles and empty text: nothing to name, nothing to clip
    if (what !== null) {
      const b = rotatedBounds(el.box, el.rotation)
      const innerLeft = side === 'right'
      // an unrotated photo side within 0.5 mm of the bleed line (or past it) is a deliberate bleed
      const reach = el.type === 'photo' && el.rotation === 0
        ? { l: b.x <= -book.bleed + REACH_MM, r: b.x + b.w >= book.trim.w + book.bleed - REACH_MM, t: b.y <= -book.bleed + REACH_MM, b: b.y + b.h >= book.trim.h + book.bleed - REACH_MM }
        : { l: false, r: false, t: false, b: false }
      const left = b.x < safe.x - slackMm, right = b.x + b.w > safe.x + safe.w + slackMm
      const edge = (b.y < safe.y - slackMm && !reach.t) || (b.y + b.h > safe.y + safe.h + slackMm && !reach.b)
        || (inside ? (innerLeft ? right && !reach.r : left && !reach.l) : (left && !reach.l) || (right && !reach.r))
      if (edge) add(issue(at, 'edge', 'warn', el.id, `${what} runs into the edge and may be trimmed`, st))
      if (all && el.type === 'photo' && el.panorama?.half === 'left') {
        // one note per panorama replaces the usual fold issue of both halves
        add(issue(at, 'fold', 'note', el.id, 'This photo crosses the centre fold; keep faces and text out of the middle', st))
      } else if (all && inside && (innerLeft ? left : right) && !isPanoramaHalf(el)) {
        if (el.type === 'photo') {
          const deliberate = innerLeft ? reach.l : reach.r
          add(issue(at, 'fold', deliberate ? 'note' : 'warn', el.id, deliberate
            ? 'This photo runs into the centre fold; a little of it will be hidden in the binding'
            : 'Part of a photo sits in the centre fold; faces or text there will disappear'))
        } else add(issue(at, 'fold', el.type === 'text' || el.type === 'qr' ? 'warn' : 'note', el.id, `${what} runs into the centre fold`))
      }
      if (book.bleed === 0 && !(el.type === 'photo' && el.panorama?.half === 'right') && (reach.l || reach.r || reach.t || reach.b)) {
        // its own key: the same photo can also have an edge warning, and keys identify rows
        const note = issue(at, 'edge', 'note', el.id, 'This book has no bleed, so a photo to the page edge may show a thin white line when trimmed', st)
        add({ ...note, key: `${note.key}:no-bleed` })
      }
    }
    if (decor && (el.type === 'tape' || el.type === 'doodle')) {
      const b = rotatedBounds(el.box, el.rotation)
      if (b.x < safe.x - slackMm || b.y < safe.y - slackMm || b.x + b.w > safe.x + safe.w + slackMm || b.y + b.h > safe.y + safe.h + slackMm)
        add(issue(at, 'edge', 'note', el.id, `${el.type === 'tape' ? 'Tape' : 'A drawing'} runs into the edge and may be trimmed`, st))
    }
    if (el.type === 'qr') {
      // a code is checked wherever elements are, copy covers included
      const modules = qrModules(el.url)
      if (modules > 0 && el.box.w / (modules + 2 * QR_QUIET) < 0.5) add(issue(at, 'tiny', 'warn', el.id, `This QR code is too small to scan reliably; make it at least ${qrScanWidth(el.url)} mm wide.`, st))
    }
    // The name an export adds is only on a friend's cover.
    const isName = el.type === 'text' && el.role === 'copy-name'
    if (all || isName) {
      let sizePt: number | null = null // rounded like the message, so a threshold and its display agree
      if (el.type === 'text' && el.text.trim()) sizePt = Math.round(el.sizePt * 10) / 10
      else if (el.type === 'photo' && el.frame === 'polaroid' && el.caption?.trim()) sizePt = Math.round(captionLook(book.theme).sizeMm / PT_TO_MM * 10) / 10
      if (sizePt !== null && sizePt < 6) add(issue(at, 'tiny', 'warn', el.id, `Text is too small to read in print (${pt1(sizePt)} pt)`, st))
      // the back cover's own small print is meant to be small: only the under-6 pt warning applies to it
      else if (sizePt !== null && sizePt < 8 && !isBackText(el)) add(issue(at, 'tiny', 'note', el.id, `${isName ? 'The name on this copy' : 'Text'} is very small (${pt1(sizePt)} pt)`, st))
    }
  }
  if (all) {
    // A writing prompt prints even when nobody answered it (e.g. an undo brought back an empty block).
    const answered = new Set(page.elements.flatMap((e) => (e.type === 'text' && e.role === 'prompt-answer' && e.block !== undefined && e.text.trim() ? [e.block] : [])))
    for (const el of page.elements) {
      if (el.type === 'text' && el.role === 'prompt' && (el.block === undefined || !answered.has(el.block))) {
        add(issue(at, 'empty', 'note', el.id, 'A writing prompt has no answer yet: write something or delete it.'))
      }
    }
  }
  if (all && page.kind === 'content' && page.elements.length === 0 && !(page.background === 'photo' && page.bgPhotoId)) {
    add(issue(at, 'empty', 'note', null, 'This page is empty'))
  }
  return out
}

const isOuterPage = (p: Page) => p.kind === 'cover' || p.kind === 'back'

function copyCovers(book: Book): { page: Page; id: string; label: string }[] {
  return book.crew.flatMap((m) => {
    const page = coverForCopy(book, m)
    return page ? [{ page, id: m.id, label: `${m.name.trim() || 'Friend'}'s cover` }] : []
  })
}

/** The dedication page of each friend's copy: only what the export writes there, as the rest is on the book's own page. */
function copyDedications(book: Book): { page: Page; index: number; id: string; label: string }[] {
  return book.crew.flatMap((m) => copyPages(book, m).flatMap((page, index) => (page.kind !== 'dedication' ? [] : [{
    page: { ...page, elements: page.elements.filter((e) => e.type === 'text' && e.role?.startsWith('dedication-')) }, index, id: m.id, label: `${m.name.trim() || 'Friend'}'s dedication`,
  }])))
}

/** Cover photo ids, by element id ('' for the background), on the book's own cover. */
function coverPhotos(book: Book): Map<string, string> {
  const own = book.pages.find((p) => p.kind === 'cover')
  const m = new Map<string, string>()
  if (!own) return m
  if (own.background === 'photo' && own.bgPhotoId) m.set('', own.bgPhotoId)
  for (const el of own.elements) if (el.type === 'photo') m.set(el.id, el.photoId)
  return m
}

export function printCheck(book: Book, items: MediaItem[], opts: { copies: boolean } & Strict): PrintIssue[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  // Friends' covers are laid out by the book's own margins, whatever they are measured against.
  const against = opts.distances ? { ...book, ...opts.distances } : book
  const out = book.pages.flatMap((page, index) =>
    pageIssues(against, page, { pageId: page.id, label: pageLabel(book, index) }, pageSide(index), !isOuterPage(page), byId, 'all', opts))
  if (!opts.copies) return out

  const own = book.pages.find((p) => p.kind === 'cover')
  const ownIssues = own ? pageIssues(against, own, { pageId: own.id, label: 'Cover' }, 'right', false, byId, 'copy-cover', opts) : []
  const same = new Set(ownIssues.map((i) => `${i.check}|${i.elId}|${i.message}`))
  for (const { page, label, id } of copyCovers(book)) {
    for (const i of pageIssues(against, page, { pageId: null, label, copyId: id }, 'right', false, byId, 'copy-cover', opts)) {
      if (!same.has(`${i.check}|${i.elId}|${i.message}`)) out.push(i)
    }
  }
  // Written inside the book's own margins, so only a printer's distances can find anything there.
  if (opts.distances) for (const { page, index, label, id } of copyDedications(book)) out.push(...pageIssues(against, page, { pageId: null, label, copyId: id }, pageSide(index), true, byId, 'all', opts))
  return out
}

export function photoUses(book: Book, opts: { copies: boolean }): PhotoUse[] {
  const out: PhotoUse[] = []
  const collect = (page: Page, pageId: string, label: string, skip?: Map<string, string>, copyId?: string) => {
    if (page.background === 'photo' && page.bgPhotoId && skip?.get('') !== page.bgPhotoId) {
      out.push({ pageId, elId: null, photoId: page.bgPhotoId, label, ...(copyId && { copyId, stable: '' }) })
    }
    for (const [i, el] of page.elements.entries()) {
      if (el.type === 'photo' && skip?.get(el.id) !== el.photoId) {
        out.push({ pageId, elId: el.id, photoId: el.photoId, label, ...(copyId && { copyId, stable: el.role || `#${i}` }), ...(el.brighten && el.role !== 'crew-face' && { brighten: true as const }) })
      }
    }
  }
  book.pages.forEach((page, index) => collect(page, page.id, pageLabel(book, index)))
  if (opts.copies) {
    const skip = coverPhotos(book)
    for (const { page, label, id } of copyCovers(book)) collect(page, page.id, label, skip, id)
  }
  return out
}
