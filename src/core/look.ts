// Book-level look: switching the cover design (and its cloth colour or illustration), and applying a whole-book
// style, while keeping the user's work.
import { isBackText } from './backRoles'
import { coverHero, coverSpots, rotatedBounds } from './layout/diary'
import type { Book, CoverChoice, CoverDesign, Element, IllustrationId, Page, StyleId } from './model'
import { FULL_CROP, setPagePaper, withPaper, type Op } from './ops'
import { CLOTH_COLOURS } from './style'
import { STYLES, backFor, coverChoice, coverPaper, currentCover, pickTapeColor, placeOf, restyleText, roleDefault, samePaper, stylePaper } from './styles'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>

/** How far (mm) beyond the hero's rotated bounds the centre of its tape may lie. */
const TAPE_REACH = 10

const coverPage = (b: Book): Page | undefined => b.pages.find((p) => p.kind === 'cover')
const isHero = (e: Element): e is PhotoEl => e.type === 'photo' && e.role === 'cover-hero'
const isCoverText = (e: Element): e is TextEl => e.type === 'text' && (e.role === 'title' || e.role === 'dates')

/** The cover photo: the `cover-hero` element's photo, or else the cover page's background photo. */
export function coverHeroId(b: Book): string | null {
  const p = coverPage(b)
  if (!p) return null
  return p.elements.find(isHero)?.photoId ?? p.bgPhotoId ?? null
}

/** Index of the hero's tape: the element right after the hero, if it is tape centred on (or near) the hero. */
function heroTapeIndex(els: Element[], heroIdx: number): number {
  const t = els[heroIdx + 1]
  if (heroIdx < 0 || !t || t.type !== 'tape') return -1
  const r = rotatedBounds(els[heroIdx].box, els[heroIdx].rotation)
  const cx = t.box.x + t.box.w / 2, cy = t.box.y + t.box.h / 2
  const ok = cx >= r.x - TAPE_REACH && cx <= r.x + r.w + TAPE_REACH && cy >= r.y - TAPE_REACH && cy <= r.y + r.h + TAPE_REACH
  return ok ? heroIdx + 1 : -1
}

/** Elements with a new hero polaroid (and tape) put just above the title and dates, below everything else. */
function insertHero(els: Element[], hero: Element[]): Element[] {
  let at = 0
  els.forEach((e, i) => { if (isCoverText(e)) at = i + 1 })
  return [...els.slice(0, at), ...hero, ...els.slice(at)]
}

/** The cover's elements moved from one design's layout to another's. Elements without a role stay where they are. */
function relayout(b: Book, page: Page, from: CoverChoice, to: CoverChoice): Element[] {
  const els = page.elements
  const hasDates = els.some((e) => e.type === 'text' && e.role === 'dates')
  const spots = coverSpots(b, to.design, hasDates)
  const heroIdx = els.findIndex(isHero)
  const tapeIdx = heroTapeIndex(els, heroIdx)
  const placed = heroIdx >= 0 ? coverHero(b, to.design, { id: (els[heroIdx] as PhotoEl).photoId }, hasDates) : null

  const out: Element[] = []
  els.forEach((e, i) => {
    if (isCoverText(e)) {
      const restyled = restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'cover')
      out.push({ ...restyled, box: e.role === 'title' ? spots.title : spots.dates })
    } else if (i === heroIdx) {
      if (placed) out.push({ ...e, box: placed[0].box, rotation: placed[0].rotation })
    } else if (i === tapeIdx) {
      if (placed) out.push({ ...e, box: placed[1].box, rotation: placed[1].rotation })
    } else out.push(e)
  })
  // Leaving the photo design: the hero polaroid comes back from the background photo.
  if (heroIdx < 0 && from.design === 'photo' && page.bgPhotoId) {
    const made = coverHero(b, to.design, { id: page.bgPhotoId }, hasDates)
    if (made) return insertHero(out, made)
  }
  return out
}

/**
 * Switch the cover to a design, re-laying out the cover page and setting the back page to match. Keeps the title
 * and dates wording (and hand-picked fonts and colours), the hero photo and everything the user added. The same
 * design and options return the same book; a change of only the cloth colour or illustration moves nothing.
 */
export const setCoverDesign = (design: CoverDesign, opts: { clothColor?: string; illustration?: IllustrationId } = {}): Op => b => {
  const page = coverPage(b)
  if (!page) return b
  const from = currentCover(b)
  const curCloth = from === 'cloth' ? page.paperColor : undefined
  const curIllustration = from === 'illustrated' ? b.cover?.illustration ?? page.illustration : undefined
  const clothColor = design === 'cloth' ? opts.clothColor ?? curCloth ?? CLOTH_COLOURS.charcoal : undefined
  const illustration = design === 'illustrated' ? opts.illustration ?? curIllustration ?? 'mountains' : undefined
  const heroId = coverHeroId(b)
  if (design === 'photo' && !heroId) return b
  if (design === from && clothColor === curCloth && illustration === curIllustration) return b

  const cover: CoverChoice = { design, ...(illustration ? { illustration } : {}), ...(clothColor ? { clothColor } : {}) }
  const elements = design === from ? page.elements : relayout(b, page, coverChoice(b), cover)
  const { illustration: _old, ...rest } = page
  void _old
  const nextPage: Page = { ...rest, elements, ...(illustration ? { illustration } : {}) }
  let out: Book = {
    ...b,
    cover,
    pages: b.pages.map((p) => (p === page ? nextPage : p)),
  }
  out = setPagePaper(page.id, coverPaper(cover, heroId ?? undefined))(out)
  const back = out.pages.find((p) => p.kind === 'back')
  if (back) {
    out = setPagePaper(back.id, backFor(cover))(out)
    out = recolourBack(back.id, coverChoice(b), cover)(out)
  }
  return out
}

/**
 * The back cover's text and barcode bars moved from one cover design's colour to another's (cream on a dark back,
 * ink on an illustrated one). Only values still at the old default change; the owner's own elements stay.
 */
const recolourBack = (pageId: string, from: CoverChoice, to: CoverChoice): Op => b => {
  const oldInk = roleDefault(b.theme, from, 'back-line', 'back').color
  const newInk = roleDefault(b.theme, to, 'back-line', 'back').color
  let changed = false
  const pages = b.pages.map((p) => {
    if (p.id !== pageId) return p
    const elements = p.elements.map((e): Element => {
      let out = e
      if (isBackText(e)) out = restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'back')
      else if (e.type === 'doodle' && e.role === 'back-barcode' && !sameColour(oldInk, newInk) && e.strokes.some((st) => sameColour(st.color, oldInk))) {
        out = { ...e, strokes: e.strokes.map((st) => (sameColour(st.color, oldInk) ? { ...st, color: newInk } : st)) }
      }
      if (out !== e) changed = true
      return out
    })
    return changed ? { ...p, elements } : p
  })
  return changed ? { ...b, pages } : b
}

/** Change the cover photo: the background on a photo cover, else the hero polaroid (made in the design's spot if missing). */
export const setCoverPhoto = (photoId: string): Op => b => {
  const page = coverPage(b)
  if (!page || !b.photos.some((p) => p.id === photoId)) return b
  const design = currentCover(b)
  if (design === 'photo') {
    if (page.bgPhotoId === photoId) return b
    return setPagePaper(page.id, { background: page.background, paperColor: page.paperColor, bgPhotoId: photoId, bgFade: page.bgFade ?? 0 })(b)
  }
  const hero = page.elements.find(isHero)
  if (hero) {
    if (hero.photoId === photoId) return b
    // Brighten belongs to the image, so the new photo starts without it; the filter stays.
    const { brighten: _drop, ...rest } = hero
    return { ...b, pages: b.pages.map((p) => (p === page ? { ...p, elements: p.elements.map((e) => (e === hero ? { ...rest, photoId, crop: { ...FULL_CROP } } : e)) } : p)) }
  }
  const hasDates = page.elements.some((e) => e.type === 'text' && e.role === 'dates')
  const made = coverHero(b, design, { id: photoId }, hasDates)
  if (!made) return b
  return { ...b, pages: b.pages.map((p) => (p === page ? { ...p, elements: insertHero(p.elements, made) } : p)) }
}

const sameColour = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const inList = (list: string[], c: string) => list.some((x) => sameColour(x, c))

/**
 * Apply a whole-book style in one step. Generated text, papers, tape, stamps and doodle strokes still at the old
 * style's values (for doodles, its ink) move to the new style's; anything changed by hand stays. The style's cover
 * design is always applied (through setCoverDesign, so the hero and the user's cover elements are kept). The
 * current style returns the same book.
 */
export const applyStyle = (id: StyleId): Op => b => {
  if (id === b.theme) return b
  const from = STYLES[b.theme], to = STYLES[id]
  const cover = coverChoice(b)
  // First the style change with the cover design held, then the cover design change within the new style: text
  // untouched by hand lands on the new (style, cover) defaults, and each hand-changed property is kept.
  const pages = b.pages.map((p): Page => {
    const onCover = p.kind === 'cover'
    const elements = p.elements.map((e): Element => {
      if (e.type === 'text') return restyleText(e, { style: b.theme, cover }, { style: id, cover }, placeOf(p.kind))
      if (e.type === 'tape' && inList(from.tape, e.color)) return { ...e, color: pickTapeColor(id, e.id) }
      if (e.type === 'stamp' && inList(from.stamp, e.color)) return { ...e, color: p.kind === 'crew' ? to.stamp.at(-1)! : to.stamp[0] }
      if (e.type === 'piece' && inList(from.stamp, e.color)) return { ...e, color: to.stamp[0] }
      // Doodle strokes in the old ink (the pen's "Ink", the route map's arrow and scale bar) take the new ink.
      if (e.type === 'doodle' && e.strokes.some((st) => sameColour(st.color, from.ink))) {
        return { ...e, strokes: e.strokes.map((st) => (sameColour(st.color, from.ink) ? { ...st, color: to.ink } : st)) }
      }
      return e
    })
    // Cover and back paper follow the cover design below.
    const paperKept = onCover || p.kind === 'back' || !samePaper(p, from.paper[p.kind])
    const next = elements.every((e, i) => e === p.elements[i]) ? p : { ...p, elements }
    return paperKept ? next : withPaper(next, stylePaper(id, p.kind))
  })
  // The new style's papers win over a look's: its pageLook keeps only the frame and filter.
  let base: Book = { ...b, theme: id, pages }
  if (b.pageLook?.papers) {
    const { papers: _drop, ...keep } = b.pageLook
    void _drop
    const { pageLook: _pl, ...noLook } = base
    void _pl
    base = Object.keys(keep).length ? { ...noLook, pageLook: keep } : noLook
  }
  return setCoverDesign(to.cover.design, { clothColor: to.cover.clothColor, illustration: to.cover.illustration })(base)
}
