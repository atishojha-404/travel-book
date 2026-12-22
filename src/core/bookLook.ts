// A book's look (style, cover, page size and margins, papers, photo frame and filter, print-shop settings), read
// from one book and applied to another, so the next trip's book can come out like the last one.
import type { LangId } from './lang'
import { setLanguage } from './language'
import { withPageNoted } from './layout/backCover'
import { repairPanoramas } from './layout/panorama'
import { fallbackDesign, usablePhotos } from './coverPhotos'
import { applyStyle, setCoverDesign } from './look'
import {
  FILTER_IDS, FRAMES, LOOK_KINDS,
  type Book, type PageKind, type CoverDesign, type Element, type FilterId, type FrameId, type IllustrationId, type LookKind, type Mm, type Page, type PageLook, type PhotoRole, type PrintShop, type StyleId,
} from './model'
import { setAllPhotoFilters, setAllPhotoFrames, setPaperForKind, withPaper, type Op, type PaperPatch } from './ops'
import { currentCover, samePaper, stylePaper } from './styles'

type PhotoEl = Extract<Element, { type: 'photo' }>

export interface Look {
  theme: StyleId
  cover: { design: CoverDesign; illustration?: IllustrationId; clothColor?: string }
  trim: Book['trim']; bleed: Mm; safe: Mm; gutterSafe: Mm
  papers: Partial<Record<LookKind, PaperPatch>>
  /** Most used frame of the day photos; missing when the book has none. */
  frame?: FrameId
  /** Most used filter of the day photos (null: none); missing when the book has none. */
  filter?: FilterId | null
  printShop?: PrintShop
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

/** The look of a book: see the reuse-look design. Nothing about its trip (title, crew, photos, writing) is in it. */
export function lookOf(book: Book): Look {
  const design = currentCover(book)
  const coverPage = book.pages.find((p) => p.kind === 'cover')
  const clothColor = design === 'cloth' ? coverPage?.paperColor ?? book.cover?.clothColor : undefined
  const illustration = book.cover?.illustration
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
    cover: { design, ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}) },
    trim: { ...book.trim }, bleed: book.bleed, safe: book.safe, gutterSafe: book.gutterSafe,
    papers,
    ...(frame !== undefined ? { frame } : {}),
    ...(filter !== undefined ? { filter } : {}),
    ...(book.printShop ? { printShop } : {}),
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

/**
 * Apply a look in one step: the style, the cover, the page size and margins (only with `pageSize`), the print-shop
 * settings and name-on-cover, then the papers, frame and filter, which the book also keeps as its pageLook so a
 * build or rebuild comes out the same, and last the language (kept as it is when the look has none), rewriting the words
 * the app wrote as a language change does. The trip itself (title, crew, photos, writing) is never touched.
 */
export const applyLook = (look: Look, opts: { pageSize: boolean }): Op => b => {
  let out = applyStyle(look.theme)(b)

  const hasCoverPage = out.pages.some((p) => p.kind === 'cover')
  // A design that shows photos needs them: with too few, the one building falls back to. Before the build it is kept as chosen.
  const design: CoverDesign = hasCoverPage ? fallbackDesign(look.cover.design, usablePhotos(out)) : look.cover.design
  if (hasCoverPage) out = setCoverDesign(design, { clothColor: look.cover.clothColor, illustration: look.cover.illustration })(out)
  const coverPage = out.pages.find((p) => p.kind === 'cover')
  const clothColor = design === 'cloth' ? look.cover.clothColor ?? coverPage?.paperColor : undefined
  const illustration = design === 'illustrated' ? look.cover.illustration ?? out.cover?.illustration ?? coverPage?.illustration : undefined
  const { illustration: _il, clothColor: _cc, ...choice } = out.cover ?? {}
  void _il; void _cc
  out = { ...out, cover: { ...choice, design, ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}) } }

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
  const looked: Book = {
    ...applied,
    pageLook: { papers, ...(frame !== undefined ? { frame } : {}), ...(filter !== undefined ? { filter } : {}) },
  }
  return look.lang ? setLanguage(look.lang)(looked) : looked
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
