// A cover whose paper the owner set by hand, and the colours the app's words have on it. They are the design's, unless a
// look brought a colour that does not read on that paper: then the words have one that does, until the paper goes.
import { isBackText } from './backRoles'
import { contrast, inkOn, inkOnCloth, MIN_CONTRAST, sameColour } from './coverColour'
import { coverPage, coverSlots, shownChoice } from './coverPhotos'
import type { CoverSide } from './layout/coverLayout'
import { isCoverText } from './layout/coverWords'
import type { Book, Element, Page } from './model'
import { paperOf, type PaperPatch } from './ops'
import { paperSpec } from './paper'
import { CREAM } from './style'
import { STYLES, coverPaper, roleDefault, samePaper } from './styles'

/** The paper the owner put on a cover, and the one its design has; undefined while it has that one. */
export function ownPaper(b: Book, side: CoverSide): { page: Page; owner: PaperPatch; app: PaperPatch } | undefined {
  const page = coverPage(b, side), choice = shownChoice(b, side)
  // An older book's cloth colour is only on its page.
  if (!page || (choice.design === 'cloth' && page.background === 'cloth' && !choice.clothColor)) return undefined
  const app = coverPaper(choice, page.bgPhotoId ?? coverSlots(b, side).ids[0])
  return samePaper(page, app) ? undefined : { page, owner: paperOf(page), app }
}

/** The colour of the words a side's design has. */
const designInk = (b: Book, side: CoverSide): string =>
  roleDefault(b.theme, shownChoice(b, side), side === 'back' ? 'back-line' : 'title', side === 'back' ? 'back' : 'cover').color

/** Whether `e` is the app's words, or the bars of the back's year, in the colour `c`. */
function isInked(page: Page, e: Element, c: string): boolean {
  if (page.kind === 'back' ? isBackText(e) : isCoverText(e)) return e.type === 'text' && sameColour(e.color, c)
  return e.type === 'doodle' && e.role === 'back-barcode' && e.strokes.some((s) => sameColour(s.color, c))
}

/** The app's words of a cover in `ink` where they were in `was`, with the bars of the back's year. */
function reinked(b: Book, page: Page, was: string, ink: string): Book {
  if (sameColour(was, ink) || !page.elements.some((e) => isInked(page, e, was))) return b
  const elements = page.elements.map((e): Element => {
    if (!isInked(page, e, was)) return e
    return e.type === 'doodle' ? { ...e, strokes: e.strokes.map((s) => (sameColour(s.color, was) ? { ...s, color: ink } : s)) } : { ...e, color: ink } as Element
  })
  return { ...b, pages: b.pages.map((p) => (p === page ? { ...p, elements } : p)) }
}

/** The colours the app may have given its words for the owner's paper: the one that reads on it, or on a photo either; none on the band of a photo cover. */
function paperInks(b: Book, page: Page): string[] {
  const { base, band } = paperSpec(page, b), { ink } = STYLES[b.theme]
  return band ? [] : page.background === 'photo' ? [ink, CREAM] : [page.background === 'cloth' ? inkOnCloth(base, ink) : inkOn(base, ink)]
}

/** The colour the app's words have for the owner's paper on a side; undefined when they have none of those. */
function inkInUse(b: Book, side: CoverSide): string | undefined {
  const own = ownPaper(b, side)
  return own && paperInks(b, own.page).find((ink) => own.page.elements.some((e) => isInked(own.page, e, ink)))
}

/** `b` with the words of a side in its design's colour, before the owner's paper goes from it. */
export function inDesignInk(b: Book, side: CoverSide): Book {
  const own = ownPaper(b, side), ink = inkInUse(b, side)
  return own && ink ? reinked(b, own.page, ink, designInk(b, side)) : b
}

/** `b`, a side of which kept the owner's paper, with the words there in a colour that reads on it. On a photo, where nobody can tell, it is the one they had in `was`. */
export function inReadableInk(was: Book, b: Book, side: CoverSide): Book {
  const own = ownPaper(b, side)
  if (!own) return b
  const [ink] = own.page.background === 'photo' ? [inkInUse(was, side)] : paperInks(b, own.page), now = designInk(b, side)
  if (!ink || (own.page.background !== 'photo' && contrast(now, paperSpec(own.page, b).base) >= MIN_CONTRAST)) return b
  return reinked(b, own.page, now, ink)
}

/** `b`, just put in another style than `was`, with the words that have a colour for the owner's paper in the new style's. */
export function inStyleInk(was: Book, b: Book, side: CoverSide): Book {
  const own = ownPaper(was, side), ink = inkInUse(was, side), page = coverPage(b, side)
  if (!own || !ink || !page || sameColour(ink, designInk(was, side))) return b
  return reinked(b, page, ink, paperInks(b, page)[paperInks(was, own.page).indexOf(ink)])
}
