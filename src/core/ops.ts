import { isBackText, partOfText } from './backRoles'
import { isColourDesign } from './coverColour'
import { withTapeNoted } from './coverTape'
import { withPageNoted } from './layout/backCover'
import { refitWords } from './layout/coverWords'
import { rotatedBounds } from './layout/diary'
import { fillForPanoramas, isPanoramaHalf, panoramaPartner, startsPair, repairPanoramas } from './layout/panorama'
import { pageSide, repad } from './layout/spreads'
import type { Book, Box, Element, FilterId, FrameId, HomePrint, Page, PageKind, PrintShop } from './model'
import { PIECE_FIELDS } from './pieces'
import { uid, markUsed } from './model'
import { samePaper, stylePaper } from './styles'
import { printerForTrim } from './printerChoice'
import { PRINT_MARGIN_LIMITS, REACH_MM } from './units'

export { PRINT_MARGIN_LIMITS }

/** A pure edit: returns a new Book (structurally shared), never mutates its input. */
export type Op = (b: Book) => Book

const HISTORY_LIMIT = 200
/** How many of the choices of photos (`ApplyOptions.choice`) are undone one by one; those before them go together. */
export const CHOICE_LIMIT = 200
/** Applies sharing a mergeKey this close together collapse into one undo step (e.g. arrow nudges). */
export const MERGE_WINDOW_MS = 500

export interface ApplyOptions {
  /** Another book takes the place of this one, as a restored version does (see History.origin). */
  restored?: boolean
  mergeKey?: string
  /**
   * The key names one gesture (it changes when the gesture ends, e.g. a slider drag), so applies sharing it merge
   * however long the person pauses mid-gesture, not only within MERGE_WINDOW_MS.
   */
  gesture?: boolean
  /**
   * A photo kept or skipped. There are hundreds of them, so they are counted apart, and never push an edit of the pages
   * out of undo's reach.
   */
  choice?: boolean
  /** Which visit to the photos made it, by identity: see `History.undoable`. */
  visit?: object
}

/** The person's edit of one page, which then loses its filler mark; returns the same book if the page does not exist or fn returns the same page. */
function withPage(b: Book, pageId: string, fn: (p: Page) => Page): Book {
  const i = b.pages.findIndex(p => p.id === pageId)
  if (i < 0) return b
  const next = fn(b.pages[i])
  if (next === b.pages[i]) return b
  const pages = b.pages.slice()
  pages[i] = markUsed(withTapeNoted(b, b.pages[i], next))
  return { ...b, pages }
}

export const updateElement = (pageId: string, elId: string, patch: Partial<Element>): Op => b => {
  const out = withPage(b, pageId, p => {
    const i = p.elements.findIndex(e => e.id === elId)
    if (i < 0) return p
    const elements = p.elements.slice()
    const next = { ...p.elements[i], ...patch } as Element
    if (next.type === 'text' && 'text' in patch) delete next.noteBy // edited text is the owner's now
    const old = p.elements[i]
    if (next.type === 'text' && 'text' in patch && isBackText(old) && !old.said && !old.part) {
      // Only its words said which line of the back cover this is.
      const part = partOfText(old)
      if (part) next.part = part
    }
    elements[i] = next
    return { ...p, elements }
  })
  return 'text' in patch ? refitWords(b, out) : out
}

/** What setTextLook changes; what is left out stays. */
export interface TextLookPatch { bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right' | 'justify' }
/** Make a whole text box bold or italic, or align it. Nothing is moved or resized; what is off has no key, and what is so already returns the same book. */
export const setTextLook = (pageId: string, elId: string, look: TextLookPatch): Op => b =>
  withPage(b, pageId, p => {
    const i = p.elements.findIndex(e => e.id === elId), el = p.elements[i]
    if (el?.type !== 'text') return p
    const next = { ...el }
    for (const k of ['bold', 'italic'] as const) {
      if (look[k]) next[k] = true
      else if (look[k] === false) delete next[k]
    }
    if (look.align === 'justify') { next.align = 'left'; next.justify = true }
    else if (look.align) { next.align = look.align; delete next.justify }
    if ((['bold', 'italic', 'align', 'justify'] as const).every(k => next[k] === el[k])) return p
    const elements = p.elements.slice()
    elements[i] = next
    return { ...p, elements }
  })

/** Bold or italic on when it is off, and off when it is on, as the text is when the change is made. */
export const toggleTextLook = (pageId: string, elId: string, look: 'bold' | 'italic'): Op => b => {
  const el = b.pages.find(p => p.id === pageId)?.elements.find(e => e.id === elId)
  return el?.type === 'text' ? setTextLook(pageId, elId, { [look]: !el[look] })(b) : b
}

/** Set one text field of a piece, or remove it when `value` is ''. A key the piece's kind does not have is ignored. */
export const setPieceField = (pageId: string, elId: string, key: string, value: string): Op => b =>
  withPage(b, pageId, p => {
    const i = p.elements.findIndex(e => e.id === elId)
    const el = p.elements[i]
    if (!el || el.type !== 'piece' || !PIECE_FIELDS[el.kind].some(f => f.key === key)) return p
    if (value === '' ? !(key in el.fields) : el.fields[key] === value) return p
    const fields = { ...el.fields }
    if (value === '') delete fields[key]
    else fields[key] = value
    const elements = p.elements.slice()
    elements[i] = { ...el, fields }
    return { ...p, elements }
  })

export const addElement = (pageId: string, el: Element): Op => b =>
  withPage(b, pageId, p => (p.elements.some(e => e.id === el.id) ? p : { ...p, elements: [...p.elements, el] }))

/** Removes an element; a panorama half takes its partner on the facing page with it. */
export const removeElement = (pageId: string, elId: string): Op => b => repairPanoramas(removeWithPartner(b, pageId, elId))

function removeWithPartner(b: Book, pageId: string, elId: string): Book {
  const partner = panoramaPartner(b, pageId, elId)
  const out = withPage(b, pageId, p =>
    p.elements.some(e => e.id === elId) ? { ...p, elements: p.elements.filter(e => e.id !== elId) } : p)
  return partner ? removeWithPartner(out, partner.pageId, partner.elId) : out
}

export const moveElement = (pageId: string, elId: string, dx: number, dy: number): Op => b =>
  withPage(b, pageId, p => {
    const i = p.elements.findIndex(e => e.id === elId)
    if (i < 0) return p
    const el = p.elements[i]
    const elements = p.elements.slice()
    elements[i] = { ...el, box: { ...el.box, x: el.box.x + dx, y: el.box.y + dy } }
    return { ...p, elements }
  })

/** Pages the book always has, which the editor never deletes. */
export const FIXED_PAGE_KINDS: readonly PageKind[] = ['cover', 'crew', 'dedication', 'back']

/** What a shifted element was before, so that shifting it back gives that very one, not one a last digit off. */
const shiftedFrom = new WeakMap<Element, Element>()
function shifted(e: Element, dx: number): Element {
  const x = e.box.x + dx, was = shiftedFrom.get(e)
  if (was && Math.abs(was.box.x - x) < 1e-6) return was
  const out = { ...e, box: { ...e.box, x } }
  shiftedFrom.set(out, e)
  return out
}

/**
 * After pages were inserted or deleted, every page that changed side (left <-> right) has its contents shifted by
 * the gutter difference, so each item keeps its place relative to the safe area: nothing that sat by the outer
 * edge ends up in the binding, and the page looks the same. What is as wide as the page (as it is turned, and by the
 * print check's tolerance) stays: it has no place in the safe area, and one that covers the page would leave a white strip.
 * That goes by its width and not by where it is, which a shift changes: so a page there and back is the same page. Only a photo from bleed
 * to bleed that lies off the page by exactly this shift, as versions before 2026-12-28 left it, is put back.
 * `from`: which page of `before` a new one is a copy of.
 */
export function keepSides(b: Book, before: Page[], after: Page[], from: ReadonlyMap<string, string> = new Map()): Page[] {
  if (b.gutterSafe === b.safe) return after
  const was = new Map(before.map((p, i) => [p.id, pageSide(i)]))
  return after.map((p, i) => {
    const old = was.get(from.get(p.id) ?? p.id)
    const now = pageSide(i)
    if (!old || old === now || !p.elements.length) return p
    return { ...p, elements: p.elements.map(e => forSide(b, e, now)) }
  })
}

/** An element of a page of the other side as it goes on one of side `now`; the rule is keepSides'. */
export function forSide(b: Book, e: Element, now: 'left' | 'right'): Element {
  const shift = b.gutterSafe - b.safe, dx = now === 'right' ? shift : -shift
  const r = rotatedBounds(e.box, e.rotation)
  const wide = r.w >= b.trim.w - 2 * REACH_MM
  const slid = e.type === 'photo' && Math.abs(r.x + dx + b.bleed) < 1e-6 && Math.abs(r.w - b.trim.w - 2 * b.bleed) < 1e-6
  return !shift || isPanoramaHalf(e) || (wide && !slid) ? e : shifted(e, dx)
}

const PAPER_KEYS = ['background', 'paperColor', 'bgPhotoId', 'bgFade'] as const
/** The paper fields of a page or patch (its background, colour and photo), without the undefined ones. */
export function paperOf(p: PaperPatch): PaperPatch {
  const out: Record<string, unknown> = {}
  for (const k of PAPER_KEYS) if (p[k] !== undefined) out[k] = p[k]
  return out as PaperPatch
}

export type PaperPatch = Pick<Page, 'background'> & Partial<Pick<Page, 'paperColor' | 'bgPhotoId' | 'bgFade'>>

/** The page with its paper fields replaced by the patch (fields the patch lacks are removed); `illustration` is never touched. */
export function withPaper(p: Page, patch: PaperPatch): Page {
  const { background: _b, paperColor: _c, bgPhotoId: _i, bgFade: _f, ...rest } = p
  void _b; void _c; void _i; void _f
  return { ...rest, ...paperOf({ ...p, ...patch, paperColor: patch.paperColor, bgPhotoId: patch.bgPhotoId, bgFade: patch.bgFade }) }
}

export const setPagePaper = (pageId: string, patch: PaperPatch): Op => b =>
  withPage(b, pageId, p => (samePaper(p, patch) ? p : withPaper(p, patch)))

export const setPaperForKind = (kind: PageKind, patch: PaperPatch): Op => b =>
  ({ ...b, pages: b.pages.map(p => (p.kind === kind ? withPaper(p, patch) : p)) })

/** The index a page inserted after `afterIndex` lands at: never before the cover or after the back page. */
export function insertIndex(b: Book, afterIndex: number): number {
  const n = b.pages.length
  const backAt = n && b.pages[n - 1].kind === 'back' ? n - 1 : n
  // Never between a panorama's halves: after its left page, go after its right page.
  const skip = startsPair(b.pages, afterIndex) ? 1 : 0
  return Math.min(Math.max(afterIndex + 1 + skip, n ? 1 : 0), backAt)
}

/** The paper of a page inserted at `at`: copied from the nearest content page before it, else the style's content paper. */
function insertedPaper(b: Book, at: number): PaperPatch { return paperAfter(b, b.pages.slice(0, at)) }

/** The paper of a page that follows `before`: copied from the nearest content page among them, else the style's content paper. */
export function paperAfter(b: Book, before: Page[]): PaperPatch {
  const prev = before.slice().reverse().find(p => p.kind === 'content')
  return prev ? paperOf(prev) : stylePaper(b.theme, 'content')
}

/**
 * The book with `spliced` as its pages after an insert or delete at `at`: panoramas get their blank pages, the count is
 * re-padded, contents keep their side, and any half left without its partner becomes an ordinary photo.
 */
function rebuildPages(b: Book, spliced: Page[]): Book {
  const filled = fillForPanoramas(spliced, before => paperAfter(b, before))
  const pages = keepSides(b, b.pages, repad(filled, stylePaper(b.theme, 'notes')))
  return repairPanoramas({ ...b, pages })
}

/** `pages` spliced in at `at`, then re-padded to a multiple of 4; see keepSides. */
function placePages(b: Book, at: number, pages: Page[]): Book {
  const added = new Set(pages.map(p => p.id))
  return rebuildPages(b, dropFillers([...b.pages.slice(0, at), ...pages, ...b.pages.slice(at)], added))
}

/** A content page with nothing on it; a photo as its paper counts as something (the print check agrees). */
export const isEmptyContent = (p: Page | undefined) =>
  !!p && p.kind === 'content' && !p.elements.length && !(p.background === 'photo' && p.bgPhotoId)

/**
 * A pair pushed onto a right page would get a filler before it; an empty filler page (one the app made, `filler`) already there (not one of
 * `keep`, the pages just added) goes instead, so pages added before a pair never pile up blank fillers.
 */
export function dropFillers(pages: Page[], keep: Set<string> = new Set()): Page[] {
  const out = pages.slice()
  for (let i = 1; i < out.length; i++) {
    if (pageSide(i) === 'right' && startsPair(out, i) && out[i - 1].filler && isEmptyContent(out[i - 1]) && !keep.has(out[i - 1].id)) { out.splice(i - 1, 1); i-- }
  }
  return out
}

/** A blank content page (paper as insertedPaper) after `afterIndex` (see insertIndex), then re-padded. */
export const insertPageAfter = (afterIndex: number): Op => b => {
  const at = insertIndex(b, afterIndex)
  return placePages(b, at, [{ id: uid(), kind: 'content', ...insertedPaper(b, at), elements: [] }])
}

/**
 * Ready-made pages after `afterIndex`, placed, papered and re-padded exactly as insertPageAfter places a blank one:
 * each page's own paper is replaced by the paper Add page would give. Build them for the side of
 * `insertIndex(b, afterIndex)` (alternating from there), as pages already placed are not shifted. With `keepPaper`
 * the pages keep the paper they came with.
 */
export const insertPagesAfter = (afterIndex: number, pages: Page[], keepPaper = false): Op => b => {
  if (!pages.length) return b
  const at = insertIndex(b, afterIndex)
  const paper = insertedPaper(b, at)
  return placePages(b, at, keepPaper ? pages : pages.map(p => withPaper(p, paper)))
}

export const isBlankNotes = (p: Page) => p.kind === 'notes' && !p.elements.length

/**
 * Whether deleting the page changes the book: never the cover, crew, dedication or back page, not an empty page before a
 * pair unless an empty filler before it would be dropped instead (see dropFillers), and not a blank notes
 * page with only blank notes pages after it (before the back), as re-padding would just put a blank one back.
 */
export function canDeletePage(b: Book, pageId: string): boolean {
  const i = b.pages.findIndex(x => x.id === pageId)
  if (i < 0 || FIXED_PAGE_KINDS.includes(b.pages[i].kind)) return false
  if (isEmptyContent(b.pages[i]) && startsPair(b.pages, i + 1) && !(b.pages[i - 1].filler && isEmptyContent(b.pages[i - 1]))) return false
  if (!isBlankNotes(b.pages[i])) return true
  const rest = b.pages.slice(i + 1).filter(x => x.kind !== 'back')
  return !(rest.every(isBlankNotes) && (b.pages.length - 1) % 4 !== 0)
}

/** Deletes a page (not the cover, crew, dedication or back page) and re-pads to a multiple of 4; see keepSides. */
export const deletePage = (pageId: string): Op => b => {
  const p = b.pages.find(x => x.id === pageId)
  if (!p || !canDeletePage(b, pageId)) return b
  return rebuildPages(b, dropFillers(b.pages.filter(x => x.id !== pageId)))
}

type PhotoEl = Extract<Element, { type: 'photo' }>

/** A crop showing the whole image. */
export const FULL_CROP: Box = { x: 0, y: 0, w: 1, h: 1 }
const sameBox = (a: Box, c: Box) => a.x === c.x && a.y === c.y && a.w === c.w && a.h === c.h

function withPhotoEl(b: Book, pageId: string, elId: string, fn: (e: PhotoEl) => Element): Book {
  return withPage(b, pageId, p => {
    const i = p.elements.findIndex(e => e.id === elId)
    const el = p.elements[i]
    if (!el || el.type !== 'photo') return p
    const next = fn(el)
    if (next === el) return p
    const elements = p.elements.slice()
    elements[i] = next
    return { ...p, elements }
  })
}

/** `fn` on a photo and, for a panorama half, on its partner too: one returned book, so one undo step. */
function withPhotoPair(b: Book, pageId: string, elId: string, fn: (e: PhotoEl) => Element): Book {
  const partner = panoramaPartner(b, pageId, elId)
  const out = withPhotoEl(b, pageId, elId, fn)
  return partner ? withPhotoEl(out, partner.pageId, partner.elId, fn) : out
}

/** Another photo in the same frame; the crop goes back to cover-fitting the whole new photo. */
export const setPhoto = (pageId: string, elId: string, photoId: string): Op => b =>
  withPhotoPair(b, pageId, elId, e => {
    if (e.photoId === photoId && sameBox(e.crop, FULL_CROP)) return e
    // Brighten belongs to the image, so another photo starts without it; the filter (a style) stays.
    const { brighten: _drop, ...rest } = e
    return { ...(e.photoId === photoId ? e : rest), photoId, crop: { ...FULL_CROP } }
  })

/** The part of the photo shown (fractions of the image), kept inside the image. */
export const setCrop = (pageId: string, elId: string, crop: Box): Op => b =>
  withPhotoPair(b, pageId, elId, e => {
    const w = Math.min(1, Math.max(1e-3, crop.w)), h = Math.min(1, Math.max(1e-3, crop.h))
    const c = { x: Math.min(1 - w, Math.max(0, crop.x)), y: Math.min(1 - h, Math.max(0, crop.y)), w, h }
    return sameBox(e.crop, c) ? e : { ...e, crop: c }
  })

export const setPicks = (ids: string[]): Op => b => ({ ...b, picks: ids })

export const addUserSticker = (s: { id: string; relPath: string }): Op => b =>
  b.userStickers.some(u => u.id === s.id) ? b : { ...b, userStickers: [...b.userStickers, s] }

/** Page (trim) size. Does not touch the layout; re-run autoLayout for pages already built. */
export const setTrim = (trim: Book['trim']): Op => b =>
  b.trim.w === trim.w && b.trim.h === trim.h && b.trim.preset === trim.preset ? b : repairPanoramas({ ...withPageNoted(b), trim: { ...trim }, ...(b.printer ? { printer: printerForTrim(b.printer, trim) } : {}) }, true)

/** A book to go back or forth to, whether the step between it and the next was a choice of photos, and of which visit. */
interface Step { book: Book; origin: number; choice: boolean; visit?: object }

export class History {
  private past: Step[] = []
  private future: Step[] = []
  private cur: Book
  private from = 0
  private origins = 0
  private last: { key: string; at: number } | null = null
  /** What Redo had before the merged edits in progress, for when they come to nothing. */
  private undone: Step[] = []
  private readonly now: () => number

  constructor(b: Book, now: () => number = Date.now) { this.cur = b; this.now = now }

  get current(): Book { return this.cur }
  /** The book Undo goes back to. */
  get before(): Book | undefined { return this.past.at(-1)?.book }
  /** Which book the current one was made from: 0 for the one that was opened, and a number of its own for each restored since. */
  get origin(): number { return this.from }
  get canUndo(): boolean { return this.past.length > 0 }
  get canRedo(): boolean { return this.future.length > 0 }

  apply(op: Op, opts: ApplyOptions = {}): void {
    const next = op(this.cur)
    if (next === this.cur) return // no-op: nothing to undo
    const at = this.now()
    const merge = opts.mergeKey !== undefined && this.last?.key === opts.mergeKey && (opts.gesture || at - this.last.at <= MERGE_WINDOW_MS) && this.past.length > 0
    if (merge && next === this.past.at(-1)?.book) { // a gesture back where it began leaves no step
      const back = this.past.pop()!
      this.cur = back.book
      this.from = back.origin
      this.future = this.undone
      this.last = null
      return
    }
    if (!merge) {
      this.past.push({ book: this.cur, origin: this.from, choice: !!opts.choice, visit: opts.visit })
      this.trim()
      this.undone = this.future
    }
    this.cur = next
    if (opts.restored) this.from = ++this.origins
    this.future = []
    this.last = opts.mergeKey !== undefined ? { key: opts.mergeKey, at } : null
  }

  /**
   * Applies `fn` to the current book and to every undo/redo snapshot, without adding an undo step: for facts that
   * are true whatever is undone (e.g. the file name a sticker was saved under). It is told each one's `origin`.
   */
  rewrite(fn: (b: Book, origin: number) => Book): void {
    this.cur = fn(this.cur, this.from)
    const all = (steps: Step[]) => steps.map((s) => ({ ...s, book: fn(s.book, s.origin) }))
    this.past = all(this.past)
    this.future = all(this.future)
    this.undone = all(this.undone)
  }

  /** Past the limits, the two oldest choices side by side become one step, and the oldest edits go. */
  private trim(): void {
    let choices = 0
    for (const s of this.past) if (s.choice) choices++
    if (choices > CHOICE_LIMIT) {
      const i = this.past.findIndex((s, k) => s.choice && this.past[k + 1]?.choice)
      if (i >= 0) { this.past.splice(i, 2, { book: this.past[i].book, origin: this.past[i].origin, choice: true }); choices-- }
    }
    // Choices with an edit between each are at most one more than those edits.
    while (this.past.length - choices > HISTORY_LIMIT) if (this.past.shift()!.choice) choices--
  }

  /** How many of the next undos take back one choice each of this visit: up to another edit, or choices made one step. */
  undoable(visit: object): number {
    let n = 0
    while (n < this.past.length && this.past[this.past.length - 1 - n].visit === visit) n++
    return n
  }

  undo(): boolean {
    this.last = null
    const prev = this.past.pop()
    if (!prev) return false
    this.future.push({ ...prev, book: this.cur, origin: this.from })
    this.cur = prev.book
    this.from = prev.origin
    return true
  }

  redo(): boolean {
    this.last = null
    const next = this.future.pop()
    if (!next) return false
    this.past.push({ ...next, book: this.cur, origin: this.from })
    this.cur = next.book
    this.from = next.origin
    return true
  }
}

/** Camera clock correction in minutes; 0 removes the entry. */
export const setCameraOffset = (camera: string, minutes: number): Op => b => {
  if ((b.cameraOffsetsMin[camera] ?? 0) === minutes) return b
  const { [camera]: _drop, ...rest } = b.cameraOffsetsMin
  return { ...b, cameraOffsetsMin: minutes ? { ...rest, [camera]: minutes } : rest }
}

/** Whether the maps keep the start and end of the trip near home; off removes the key. */
export const setKeepHome = (on: boolean): Op => b => {
  if ((b.keepHome === true) === on) return b
  if (on) return { ...b, keepHome: true }
  const { keepHome: _drop, ...rest } = b
  return rest
}

/** Whether the pages show their numbers; off removes the key. */
export const setPageNumbers = (on: boolean): Op => b => {
  if ((b.pageNumbers === true) === on) return b
  if (on) return { ...b, pageNumbers: true }
  const { pageNumbers: _drop, ...rest } = b
  return rest
}

type Margins = { bleed: number; safe: number; gutterSafe: number }

/** Bleed and safe-zone sizes (mm), clamped to PRINT_MARGIN_LIMITS; unchanged values keep the same book. */
export const setPrintMargins = (m: Partial<Margins>): Op => b => {
  const next = { ...withPageNoted(b) }
  let changed = false
  for (const k of Object.keys(PRINT_MARGIN_LIMITS) as (keyof Margins)[]) {
    const v = m[k]
    if (v === undefined || !Number.isFinite(v)) continue
    const [lo, hi] = PRINT_MARGIN_LIMITS[k]
    const c = Math.min(hi, Math.max(lo, v))
    if (c !== b[k]) { next[k] = c; changed = true }
  }
  return changed ? repairPanoramas(next, true) : b
}


/** One photo's frame. The caption is kept, so Polaroid → Round → Polaroid brings it back. Crew faces never change. */
export const setPhotoFrame = (pageId: string, elId: string, frame: FrameId): Op => b =>
  withPhotoEl(b, pageId, elId, e => (e.role === 'crew-face' || e.panorama || e.frame === frame ? e : { ...e, frame }))

/** One photo's colour filter; `null` goes back to the original (the key is removed). Crew faces never change. */
export const setPhotoFilter = (pageId: string, elId: string, filter: FilterId | null): Op => b =>
  withPhotoPair(b, pageId, elId, e => (e.role === 'crew-face' ? e : withFilter(e, filter)))

/** `e` with `filter` set, or its key removed for `null`; the same object when nothing changes. */
function withFilter(e: PhotoEl, filter: FilterId | null): PhotoEl {
  if (e.filter === (filter ?? undefined)) return e
  if (filter === null) { const { filter: _drop, ...rest } = e; return rest }
  return { ...e, filter }
}

/** "Brighten for print" on one photo (both panorama halves); off removes the key. Crew faces never change. */
export const setPhotoBrighten = (pageId: string, elId: string, on: boolean): Op => b =>
  withPhotoPair(b, pageId, elId, e => (e.role === 'crew-face' ? e : withBrighten(e, on)))

/** Brightens each named photo (both halves of a panorama) as one undo step; crew faces and refs not in the book are skipped. A book-wide change: the pages do not count as used. */
export const brightenPhotos = (refs: { pageId: string; elId: string }[]): Op => b => {
  const key = (r: { pageId: string; elId: string }) => `${r.pageId}\n${r.elId}`
  const named = new Set(refs.flatMap(r => [r, panoramaPartner(b, r.pageId, r.elId) ?? r]).map(key))
  return mapPhotos(b, (e, p) => (named.has(key({ pageId: p.id, elId: e.id })) ? withBrighten(e, true) : e))
}

/** `e` with `brighten` on, or its key removed; the same object when nothing changes. */
function withBrighten(e: PhotoEl, on: boolean): PhotoEl {
  if ((e.brighten === true) === on) return e
  if (!on) { const { brighten: _drop, ...rest } = e; return rest }
  return { ...e, brighten: true }
}

/** Apply `fn` to every photo except crew faces (the cover photo included); untouched pages keep their identity. */
function mapPhotos(b: Book, fn: (e: PhotoEl, p: Page) => PhotoEl): Book {
  let changed = false
  const pages = b.pages.map(p => {
    let pc = false
    const elements = p.elements.map(e => {
      if (e.type !== 'photo' || e.role === 'crew-face') return e
      const n = fn(e, p)
      if (n !== e) pc = true
      return n
    })
    if (!pc) return p
    changed = true
    return { ...p, elements }
  })
  return changed ? { ...b, pages } : b
}

/** The same, and to the back cover's small photos while they are put away. */
function mapAllPhotos(b: Book, fn: (e: PhotoEl) => PhotoEl): Book {
  const out = mapPhotos(b, fn), strip = b.backCover?.keptStrip
  const kept = strip?.map(e => (e.type === 'photo' ? fn(e) : e))
  return !strip || !kept || kept.every((e, i) => e === strip[i]) ? out : { ...out, backCover: { ...out.backCover, keptStrip: kept } }
}

/** Whether one of the six colour designs placed this photo on a cover: its frame is part of the design. */
const inColourDesign = (b: Book, e: PhotoEl): boolean =>
  e.role === 'cover-extra' || e.role === 'back-hero' || (e.role === 'cover-hero' && !!b.cover && isColourDesign(b.cover.design))

/** "Use on all photos": one frame for every photo except crew faces and those a colour design of a cover places. One undo step. */
export const setAllPhotoFrames = (frame: FrameId): Op => b =>
  mapAllPhotos(b, e => (e.panorama || e.frame === frame || inColourDesign(b, e) ? e : { ...e, frame }))

/** "Use on all photos": one filter (or none) for every photo except crew faces. One undo step. */
export const setAllPhotoFilters = (filter: FilterId | null): Op => b =>
  mapAllPhotos(b, e => withFilter(e, filter))

/** Merges into the settings of the booklet to print at home; an explicitly undefined key removes that value. */
export const setHomePrint = (patch: HomePrint): Op => b => {
  const old = b.homePrint ?? {}
  if ((Object.keys(patch) as (keyof HomePrint)[]).every(k => patch[k] === old[k])) return b
  const merged: HomePrint = { ...old, ...patch }
  for (const k of Object.keys(merged) as (keyof HomePrint)[]) if (merged[k] === undefined) delete merged[k]
  const { homePrint: _drop, ...rest } = b
  void _drop
  return Object.keys(merged).length ? { ...rest, homePrint: merged } : rest
}

/** Merges into the print-shop settings; null clears them, and an explicitly undefined key removes that value. */
export const setPrintShop = (patch: Partial<PrintShop> | null): Op => b => {
  if (patch === null) {
    if (b.printShop === undefined) return b
    const { printShop: _drop, ...rest } = b
    void _drop
    return rest
  }
  const merged = { binding: 'softcover', ...b.printShop, ...patch } as PrintShop
  for (const k of Object.keys(merged) as (keyof PrintShop)[]) if (merged[k] === undefined) delete merged[k]
  return { ...b, printShop: merged }
}
