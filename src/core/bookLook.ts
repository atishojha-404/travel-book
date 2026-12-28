// A book's look (style, cover, page size and margins, papers, photo frame and filter, print-shop settings), read
// from one book and applied to another, so the next trip's book can come out like the last one.
import type { LangId } from './lang'
import { setLanguage } from './language'
import { partsOff, setBackParts, withBackChoice, withPageNoted } from './layout/backCover'
import { hasNoPhoto, titlePlaces, type CoverSide } from './layout/coverLayout'
import { repairPanoramas } from './layout/panorama'
import { DEFAULT_COVER_COLOUR, isColourDesign } from './coverColour'
import { coverPage, coverSlots, fallbackDesign, savedChoice, shownChoice, usablePhotos } from './coverPhotos'
import { restyleBook, setBackDesign, setCoverAs, type CoverOpts } from './look'
import type { MediaItem } from './media'
import {
  FILTER_IDS, FRAMES, LOOK_KINDS,
  type BackChoice, type Book, type BookPrinter, type CoverChoice, type PageKind, type CoverDesign, type Element, type FilterId, type FrameId, type HomePrint, type LookKind, type Mm, type Page, type PageLook, type PhotoRole, type PrintShop, type StyleId,
} from './model'
import { setAllPhotoFilters, setAllPhotoFrames, setPagePaper, setPaperForKind, paperOf, withPaper, type Op, type PaperPatch } from './ops'
import { lookPrinter, withLookPrinter } from './printerChoice'
import { coverChoice, coverPaper, currentCover, effectiveBack, samePaper, stylePaper } from './styles'

type PhotoEl = Extract<Element, { type: 'photo' }>

/** What a look carries of a cover: how it looks, never its photos or what the book remembers about them. */
type LookCover = Pick<CoverChoice, 'design' | 'illustration' | 'clothColor' | 'color' | 'pattern' | 'titleAt' | 'photoCount'>
/** The same of a back, one without a design being Same as front, and the parts unticked on it. */
type LookBack = Partial<Omit<LookCover, 'titleAt'>> & Pick<BackChoice, 'off' | 'strip'>

export interface Look {
  theme: StyleId
  cover: LookCover
  /** Missing in a look saved before the back had a design of its own; it then says nothing about the back. */
  back?: LookBack
  trim: Book['trim']; bleed: Mm; safe: Mm; gutterSafe: Mm
  papers: Partial<Record<LookKind, PaperPatch>>
  /** Most used frame of the day photos; missing when the book has none. */
  frame?: FrameId
  /** Most used filter of the day photos (null: none); missing when the book has none. */
  filter?: FilterId | null
  printShop?: PrintShop
  /** The printer at home is the same one for the next trip. */
  homePrint?: HomePrint
  /** Who prints it, without what was measured for one book. */
  printer?: BookPrinter
  copyNameOnCover?: boolean
  /** The book language, English included; a look saved before languages has none and keeps the book's. */
  lang?: LangId
}

const isLookKind = (k: Page['kind']): k is LookKind => (LOOK_KINDS as readonly string[]).includes(k)

/** Photos the app places for people and covers, which a look's frame and filter leave alone. */
const APART: readonly (PhotoRole | undefined)[] = ['crew-face', 'cover-hero', 'cover-extra', 'back-photo', 'back-hero']

/** The photos a look's frame and filter are about: not crew faces, the photos on the covers the app placed, or panorama halves. */
export function lookPhotos(book: Book): PhotoEl[] {
  return book.pages.flatMap((p) => p.elements.filter((e): e is PhotoEl =>
    e.type === 'photo' && !APART.includes(e.role) && !e.panorama))
}

/** A page's paper as a look carries it: background, colour and fade, never its photo. */
function lookPaper(p: PaperPatch): PaperPatch {
  return {
    background: p.background,
    ...(p.paperColor !== undefined ? { paperColor: p.paperColor } : {}),
    ...(p.bgFade !== undefined ? { bgFade: p.bgFade } : {}),
  }
}

/** The most common paper among pages of a kind without a background photo; a tie goes to the first page's. */
function commonPaper(pages: Page[]): PaperPatch | undefined {
  const seen: { paper: PaperPatch; n: number }[] = []
  for (const p of pages) {
    if (p.bgPhotoId) continue
    const hit = seen.find((s) => samePaper(p, s.paper))
    if (hit) hit.n++
    else seen.push({ paper: lookPaper(p), n: 1 })
  }
  let best: (typeof seen)[number] | undefined
  for (const s of seen) if (!best || s.n > best.n) best = s
  return best?.paper
}

/** The most common value; ties go to the earliest in `order`. */
function mostCommon<T>(values: T[], order: readonly T[]): T {
  let best = order[0], bestN = -1
  for (const v of order) {
    const n = values.filter((x) => x === v).length
    if (n > bestN) { best = v; bestN = n }
  }
  return best
}

/** A cover's colour, pattern and number of photos, as far as its design uses them. */
const coverLook = ({ design, color, pattern, photoCount }: CoverChoice): Partial<LookCover> => ({
  ...(isColourDesign(design) ? { color: color ?? DEFAULT_COVER_COLOUR } : {}),
  ...(design === 'pattern' ? { pattern: pattern ?? 'contours' } : {}),
  ...(design === 'collage' && photoCount ? { photoCount } : {}),
})

/** The back as a look carries it: its own design or none, the strip of small photos beside a photo of its own, and the parts that are not on it. */
function backLook(book: Book, items: readonly MediaItem[]): LookBack {
  const off = partsOff(book, [...items]), parts: LookBack = off.length ? { off } : {}
  if (!book.backCover?.design) return parts
  const back = effectiveBack(book), { design } = back, page = book.pages.find((p) => p.kind === 'back')
  const clothColor = design === 'cloth' ? page?.paperColor ?? back.clothColor : undefined
  const illustration = design === 'illustrated' ? back.illustration ?? page?.illustration : undefined
  return {
    design, ...coverLook(back), ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}),
    ...(book.backCover.strip && !hasNoPhoto(design, 'back') ? { strip: true as const } : {}), ...parts,
  }
}

/**
 * The look of a book: see the reuse-look design. Nothing about its trip (title, crew, photos, writing) is in it. The
 * trip's `items` only help to tell a strip of photos the owner deleted from the back from one there is nothing for.
 */
export function lookOf(book: Book, items: readonly MediaItem[] = []): Look {
  const design = currentCover(book)
  const coverPage = book.pages.find((p) => p.kind === 'cover')
  const clothColor = design === 'cloth' ? coverPage?.paperColor ?? book.cover?.clothColor : undefined
  const { illustration, titleAt } = book.cover ?? {}
  const papers: Look['papers'] = {}
  // A book with no pages yet has its look only in its pageLook.
  const unbuilt = book.pages.length === 0
  for (const kind of LOOK_KINDS) {
    const kept = book.pageLook?.papers?.[kind]
    const paper = unbuilt ? (kept ? lookPaper(kept) : undefined) : commonPaper(book.pages.filter((p) => p.kind === kind))
    // The style's own paper is left out, so a later style change still brings that style's paper.
    if (paper && !samePaper(paper, stylePaper(book.theme, kind))) papers[kind] = paper
  }
  const photos = lookPhotos(book)
  const frame = unbuilt ? book.pageLook?.frame : photos.length ? mostCommon(photos.map((e) => e.frame), FRAMES) : undefined
  const filter = unbuilt
    ? book.pageLook?.filter
    : photos.length ? mostCommon<FilterId | null>(photos.map((e) => e.filter ?? null), [null, ...FILTER_IDS]) : undefined
  // The spine width is measured for one book's page count, so a look leaves it out.
  const { spineMm: _spine, ...printShop } = book.printShop ?? { binding: 'softcover' as const }
  void _spine
  return {
    theme: book.theme,
    cover: {
      design, ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}), ...coverLook({ ...book.cover, design }),
      ...(titleAt && titlePlaces(design).includes(titleAt) ? { titleAt } : {}),
    },
    back: backLook(book, items),
    trim: { ...book.trim }, bleed: book.bleed, safe: book.safe, gutterSafe: book.gutterSafe,
    papers,
    ...(frame !== undefined ? { frame } : {}),
    ...(filter !== undefined ? { filter } : {}),
    ...(book.printShop ? { printShop } : {}),
    ...(book.homePrint ? { homePrint: { ...book.homePrint } } : {}),
    ...(book.printer ? { printer: lookPrinter(book.printer) } : {}),
    ...(book.copyNameOnCover !== undefined ? { copyNameOnCover: book.copyNameOnCover } : {}),
    lang: book.lang ?? 'en',
  }
}

/** `e` with the look's frame and filter; a missing one leaves that as it is, `filter: null` removes the filter. */
function lookedPhoto(e: PhotoEl, look: PageLook): PhotoEl {
  let out = e
  if (look.frame !== undefined && out.frame !== look.frame) out = { ...out, frame: look.frame }
  if (look.filter !== undefined && out.filter !== (look.filter ?? undefined)) {
    if (look.filter === null) { const { filter: _drop, ...rest } = out; void _drop; out = rest }
    else out = { ...out, filter: look.filter }
  }
  return out
}

/**
 * The book's pageLook applied to its pages now: each kind's paper to the pages of that kind without a background
 * photo, the frame and filter to the day photos (see lookPhotos). No pageLook, or nothing to change: the same book.
 */
export function applyPageLook(book: Book): Book {
  const look = book.pageLook
  if (!look) return book
  const counted = new Set<Element>(lookPhotos(book))
  let changed = false
  const pages = book.pages.map((p) => {
    let next = p
    const paper = isLookKind(p.kind) ? look.papers?.[p.kind] : undefined
    if (paper && !p.bgPhotoId && !samePaper(p, lookPaper(paper))) next = withPaper(p, lookPaper(paper))
    let ec = false
    const elements = next.elements.map((e) => {
      if (!counted.has(e)) return e
      const n = lookedPhoto(e as PhotoEl, look)
      if (n !== e) ec = true
      return n
    })
    if (ec) next = { ...next, elements }
    if (next !== p) changed = true
    return next
  })
  return changed ? { ...book, pages } : book
}

/** The design a look's cover gets in `b`: one that shows photos needs them, and with too few it is the one building falls back to. Before the build, and when the book has it already, it is kept as chosen. */
const designIn = (b: Book, design: CoverDesign, side: CoverSide): CoverDesign =>
  (design !== savedChoice(b, side).design && b.pages.some((p) => p.kind === (side === 'back' ? 'back' : 'cover')) ? fallbackDesign(design, usablePhotos(b, side)) : design)

/** What a look says about a cover besides its design; without a number of photos a collage has its usual one. */
const coverOpts = ({ clothColor, illustration, color, pattern, photoCount }: Partial<LookCover>, items: readonly MediaItem[]): CoverOpts =>
  ({ clothColor, illustration, color, pattern, photoCount: photoCount ?? null, items })

/** The front as the look has it, in one change, so that a cover that is already so keeps what the owner moved. */
function withLookFront(b: Book, look: LookCover, items: readonly MediaItem[]): Book {
  const design = designIn(b, look.design, 'front'), hasPage = b.pages.some((p) => p.kind === 'cover')
  const out = hasPage ? setCoverAs(design, coverOpts(look, items), look.titleAt)(b) : b
  const page = out.pages.find((p) => p.kind === 'cover')
  const clothColor = design === 'cloth' ? look.clothColor ?? page?.paperColor : isColourDesign(design) ? out.cover?.clothColor : undefined
  const illustration = design === 'illustrated' ? look.illustration ?? out.cover?.illustration ?? page?.illustration : undefined
  const { illustration: _il, clothColor: _cc, titleAt: _at, photoCount: _pc, ...choice } = out.cover ?? { design }
  void _il; void _cc; void _at; void _pc
  const { color = choice.color, pattern = choice.pattern, titleAt, photoCount } = look
  return {
    ...out,
    cover: {
      ...choice, design, ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}), ...(color ? { color } : {}), ...(pattern ? { pattern } : {}),
      ...(titleAt && titlePlaces(design).includes(titleAt) ? { titleAt } : {}), ...(design === 'collage' && photoCount ? { photoCount } : {}),
    },
  }
}

/**
 * Both covers as the look has them. Where that is the design a cover has already, a paper the owner put on it stays, with
 * the colour the words there are made for.
 */
function withLookCovers(b: Book, look: Look, items: readonly MediaItem[]): Book {
  const sameFront = designIn(b, look.cover.design, 'front') === coverChoice(b).design
  const own = b.backCover?.design, wanted = look.back?.design && designIn(b, look.back.design, 'back')
  const front = sameFront ? ownPaper(b, 'front') : undefined
  const back = (look.back ? wanted === own : true) && (own || sameFront) ? ownPaper(b, 'back') : undefined
  if (!front && !back) return withLookBack(withLookFront(b, look.cover, items), look.back, items)
  // With the app's paper there a cover is as its design has it, so that nothing else on it changes either.
  const put = (book: Book, of: 'app' | 'owner') => [front, back].reduce((out, side) => (side ? setPagePaper(side.pageId, side[of])(out) : out), book)
  const cover = front ? { ...look.cover, color: coverChoice(b).color, clothColor: coverChoice(b).clothColor } : look.cover
  const other = back && own && look.back ? { ...look.back, color: b.backCover?.color, clothColor: b.backCover?.clothColor } : look.back
  return put(withLookBack(withLookFront(put(b, 'app'), cover, items), other, items), 'owner')
}

/** The paper the owner put on a cover, and the one its design has; undefined while it has that one. */
function ownPaper(b: Book, side: CoverSide): { pageId: string; owner: PaperPatch; app: PaperPatch } | undefined {
  const page = coverPage(b, side), choice = shownChoice(b, side)
  // An older book's cloth colour is only on its page.
  if (!page || (choice.design === 'cloth' && page.background === 'cloth' && !choice.clothColor)) return undefined
  const app = coverPaper(choice, page.bgPhotoId ?? coverSlots(b, side).ids[0])
  return samePaper(page, app) ? undefined : { pageId: page.id, owner: paperOf(page), app }
}

/** The back as the look has it, Same as front included; a look that says nothing about it leaves it alone. */
function withLookBack(b: Book, look: LookBack | undefined, items: readonly MediaItem[]): Book {
  if (!look) return b
  if (!b.pages.some((p) => p.kind === 'back')) {
    const { design: _d, illustration: _il, clothColor: _cc, color: _co, pattern: _pa, photoCount: _pc, off: _off, strip: _st, ...kept } = b.backCover ?? {}
    void _d; void _il; void _cc; void _co; void _pa; void _pc; void _off; void _st
    return withBackChoice(b, { ...kept, ...look })
  }
  const design = look.design && designIn(b, look.design, 'back')
  let out = b
  if (design) out = setBackDesign(design, items, coverOpts(look, items))(b)
  else if (b.backCover?.design) out = setBackDesign('same', items)(b)
  if (design === 'collage') out = withBackChoice(out, { ...out.backCover, photoCount: look.photoCount })
  return setBackParts(out, look, [...items])
}

/** The look's paper and turning for a book that has none set. What to do with the stack goes with the turning it was tried for. */
function withHomePrint(own: HomePrint | undefined, look: HomePrint | undefined): { homePrint?: HomePrint } {
  const { paper, ...turning } = look ?? {}
  const merged: HomePrint = { ...(paper ? { paper } : {}), ...(own?.turn || own?.stackAsItLies ? {} : turning), ...own }
  return Object.keys(merged).length ? { homePrint: merged } : {}
}

/**
 * Apply a look in one step: the style, both covers (the back only when the look says something about it), the page size
 * and margins (only with `pageSize`), the print-shop settings and name-on-cover, then the papers, frame and filter, which
 * the book also keeps as its pageLook so a build or rebuild comes out the same. The language (kept as it is when the look
 * has none) changes before the covers, rewriting the words the app wrote as a language change does: what has room on the
 * back depends on its words. The trip itself (title, crew, photos, writing) is never touched; a collage takes its photos
 * from `items`.
 */
export const applyLook = (look: Look, opts: { pageSize: boolean; items?: readonly MediaItem[] }): Op => b => {
  const items = opts.items ?? []
  const restyled = restyleBook(look.theme)(b)
  let out = withLookCovers(look.lang ? setLanguage(look.lang)(restyled) : restyled, look, items)

  if (opts.pageSize) {
    out = repairPanoramas({ ...withPageNoted(out), trim: { ...look.trim }, bleed: look.bleed, safe: look.safe, gutterSafe: look.gutterSafe }, true)
  }

  const { printShop: _ps, copyNameOnCover: _cn, ...rest } = out
  void _ps; void _cn
  // Binding, wrap and page limit come from the look; the spine width stays this book's own (it is measured for it).
  let printShop: PrintShop | undefined
  if (look.printShop) {
    const { spineMm: _spine, ...fromLook } = look.printShop
    void _spine
    const spineMm = b.printShop?.spineMm
    printShop = { ...fromLook, ...(spineMm !== undefined ? { spineMm } : {}) }
  }
  out = {
    ...rest,
    ...(printShop ? { printShop } : {}),
    ...withHomePrint(b.homePrint, look.homePrint),
    ...withLookPrinter(b.printer, look.printer, out.trim),
    ...(look.copyNameOnCover !== undefined ? { copyNameOnCover: look.copyNameOnCover } : {}),
  }

  const papers: NonNullable<PageLook['papers']> = {}
  for (const kind of LOOK_KINDS) { const p = look.papers[kind]; if (p) papers[kind] = lookPaper(p) }
  // A kind the look has no paper for uses the style's own paper (left out of looks); it is not recorded in the
  // pageLook, so a rebuild gives that paper too and a later style change still brings its own.
  out = {
    ...out,
    pages: out.pages.map((p) => {
      if (!isLookKind(p.kind) || papers[p.kind] || p.bgPhotoId) return p
      const paper = stylePaper(look.theme, p.kind)
      return samePaper(p, paper) ? p : withPaper(p, paper)
    }),
  }
  // Only the look's own frame and filter are applied to the photos now; a look without them keeps what the book
  // remembers (see the reuse-look design, "Calls after the final review").
  const applied = applyPageLook({
    ...out,
    pageLook: {
      papers,
      ...(look.frame !== undefined ? { frame: look.frame } : {}),
      ...(look.filter !== undefined ? { filter: look.filter } : {}),
    },
  })
  const kept = b.pageLook
  const frame = look.frame !== undefined ? look.frame : kept?.frame
  const filter = look.filter !== undefined ? look.filter : kept?.filter
  return {
    ...applied,
    pageLook: { papers, ...(frame !== undefined ? { frame } : {}), ...(filter !== undefined ? { filter } : {}) },
  }
}

const withPageLook = (b: Book, patch: PageLook): Book => ({ ...b, pageLook: { ...b.pageLook, ...patch } })

/** "Use on all photos" for a frame, remembered in the book's pageLook so a rebuild keeps it. One Op. */
export const framesForAll = (frame: FrameId): Op => b => withPageLook(setAllPhotoFrames(frame)(b), { frame })

/** "Use on all photos" for a filter (null: none), remembered in the book's pageLook. One Op. */
export const filtersForAll = (filter: FilterId | null): Op => b => withPageLook(setAllPhotoFilters(filter)(b), { filter })

/** "Use on all <kind> pages", remembered in the pageLook for the kinds a look carries; a photo paper is not remembered. */
export const paperForAll = (kind: PageKind, patch: PaperPatch): Op => b => {
  const out = setPaperForKind(kind, patch)(b)
  if (!isLookKind(kind) || patch.bgPhotoId) return out
  return withPageLook(out, { papers: { ...out.pageLook?.papers, [kind]: lookPaper(patch) } })
}
