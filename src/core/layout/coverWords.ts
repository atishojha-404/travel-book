// The front cover's title and dates: whether they are still as big and where the app put them, and fitting them again,
// for another design or for other words.
import { isColourDesign } from '../coverColour'
import type { Book, Box, CoverChoice, Element, FontId } from '../model'
import { STYLES, coverChoice, restyleText, sizeFactor } from '../styles'
import { near, onPage, sameBox } from '../units'
import { coverSpots, coverTextPt, hasLinePlaces, isNarrowed, titleBox } from './coverLayout'

type TextEl = Extract<Element, { type: 'text' }>
type CoverText = TextEl & { role: 'title' | 'dates' }
export const isCoverText = (e: Element): e is CoverText => e.type === 'text' && (e.role === 'title' || e.role === 'dates')

/** How much bigger than its Diary size a style draws the title and the dates. */
const factorOf = (b: Book, role: CoverText['role']): number => sizeFactor(role, STYLES[b.theme].headingFont)

/** The wordings and the fonts the app may have laid `e` out for: its own, the title it was built with or a short one, in the style's font or in one chosen since. */
const wordings = (b: Book, e: CoverText): [string, FontId][] =>
  [e.text, b.title, ''].flatMap((t) => [STYLES[b.theme].headingFont, e.font].map((font): [string, FontId] => [t, font]))

/** Fitted plain and fitted bold. */
const EITHER = [undefined, true] as const

/** Whether `e` has a size the app gave it on a cover as `choice`: for those, plain or, when it is bold, for either, with the dates there or since deleted, or for wording since changed, which is noted. */
function isAppSize(b: Book, e: CoverText, choice: CoverChoice): boolean {
  const on = onPage(b, choice.wordsOn), note = choice.fitted?.[e.role]
  // One made plain since it was fitted bold is known by the note.
  const pts = wordings(b, e).flatMap(([t, font]) => [true, false].flatMap((dates) => (e.bold ? EITHER : [undefined]).map((bold) => coverTextPt(on, choice, dates, e.role, t, font, bold))))
  return [...pts, ...(note === undefined ? [] : [note])].some((pt) => near(pt * factorOf(b, e.role), e.sizePt))
}

/** Whether `e` is where the app put it on a cover as `choice`. With `loose` also in a title's box made narrower for words nobody knows any more. */
function isAppPlace(b: Book, e: CoverText, choice: CoverChoice, hasDates: boolean, loose: boolean): boolean {
  const on = onPage(b, choice.wordsOn), spot = coverSpots(on, choice, hasDates)[e.role]
  if (sameBox(spot, e.box)) return true
  if (e.role !== 'title' || !isColourDesign(choice.design) || !isNarrowed(e.box, spot)) return false
  return loose || wordings(b, e).some(([t, font]) => EITHER.some((bold) => sameBox(titleBox(on, choice, hasDates, t, font, bold), e.box)))
}

interface Fitted { box: Box; sizePt: number; fitted?: number }
/** The place and size the app gives the words of `e`, and that size (pt, in Diary's fonts) when it is not the usual one. */
function fit(b: Book, e: CoverText, choice: CoverChoice, hasDates: boolean): Fitted {
  const pt = coverTextPt(b, choice, hasDates, e.role, e.text, e.font, e.bold), sizePt = pt * factorOf(b, e.role)
  return {
    box: e.role === 'title' ? titleBox(b, choice, hasDates, e.text, e.font, e.bold) : coverSpots(b, choice, hasDates).dates,
    sizePt: near(sizePt, e.sizePt) ? e.sizePt : sizePt,
    ...(near(pt, coverTextPt(b, choice, hasDates, e.role, '')) ? {} : { fitted: pt }),
  }
}

/**
 * The title or the dates restyled for the new cover, in their new place, and resized when they were still at a size
 * the app gave them. Also that size (pt, in Diary's fonts) when it is not the usual one.
 */
export function relaidText(b: Book, e: CoverText, from: CoverChoice, to: CoverChoice, hasDates: boolean): { e: TextEl; fitted?: number } {
  const restyled = restyleText(e, { style: b.theme, cover: from }, { style: b.theme, cover: to }, 'cover')
  if (!isAppSize(b, e, from)) return { e: { ...restyled, box: coverSpots(b, to, hasDates)[e.role] } }
  const { fitted, ...at } = fit(b, e, to, hasDates)
  return { e: { ...restyled, ...at }, ...(fitted === undefined ? {} : { fitted }) }
}

/**
 * `now` with the title and the dates of its cover fitted to their words where these differ from those in `was`, the book
 * before the edit; with the same book as both, wherever they do not fit theirs. Words the owner sized, moved or widened
 * stay as they are, and so do those of the old designs with the title at the top, which the app never fitted.
 */
export function refitWords(was: Book, now: Book): Book {
  const choice = coverChoice(now), page = now.pages.find((p) => p.kind === 'cover'), before = was.pages.find((p) => p.kind === 'cover')
  if (!page || !before || !hasLinePlaces(choice)) return now
  // They stay on the page they were laid out for, as the photos do.
  const on = onPage(now, choice.wordsOn), there = page.elements.some((e) => e.type === 'text' && e.role === 'dates')
  const fitted: NonNullable<CoverChoice['fitted']> = { ...choice.fitted }
  const elements = page.elements.map((e): Element => {
    if (!isCoverText(e)) return e
    const old = was === now ? e : before.elements.find((o) => o.id === e.id)
    if (!old || !isCoverText(old) || (was !== now && old.text === e.text) || old.sizePt !== e.sizePt || !sameBox(old.box, e.box)) return e
    // The dates may have been deleted since the title was placed.
    const hasDates = [there, !there].find((dates) => isAppPlace(was, old, choice, dates, was === now))
    if (hasDates === undefined || !isAppSize(was, old, choice)) return e
    const { fitted: note, ...at } = fit(on, e, choice, hasDates)
    if (at.sizePt === e.sizePt && sameBox(at.box, e.box)) return e
    delete fitted[e.role]
    if (note !== undefined) fitted[e.role] = note
    return { ...e, ...at }
  })
  if (elements.every((e, i) => e === page.elements[i])) return now
  const { fitted: _old, ...rest } = choice
  void _old
  return { ...now, cover: { ...rest, ...(Object.keys(fitted).length ? { fitted } : {}) }, pages: now.pages.map((p) => (p === page ? { ...p, elements } : p)) }
}
