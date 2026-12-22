// Which elements of the back cover the app made, by their roles, and which part a line of it is.
import { WORDS, type Said } from './lang'
import type { BackPart, Element } from './model'

type TextEl = Extract<Element, { type: 'text' }>

/** Whether this is the back cover's text (its blurb or one of its lines). */
export const isBackText = (e: Element): e is TextEl => e.type === 'text' && (e.role === 'back-blurb' || e.role === 'back-line')
/** Whether this is a photo of the back cover's strip. */
export const isBackPhoto = (e: Element): e is Extract<Element, { type: 'photo' }> & { role: 'back-photo' } => e.type === 'photo' && e.role === 'back-photo'

/** Whether the app made this element of the back cover: a back role, or the tape of a back photo (`<photo id>.tape`). */
export const isBackElement = (e: Element): boolean =>
  isBackText(e)
  || (e.type === 'photo' && (e.role === 'back-photo' || e.role === 'back-hero'))
  || (e.type === 'doodle' && e.role === 'back-barcode')
  || (e.type === 'tape' && e.id.endsWith('.tape'))

const FACTS_EN = /^\d+ (days?|photos?|places?|km)( · \d+ (days?|photos?|places?|km))*$/

/** The part a record is about; undefined for one that is not the back's. */
export const partOfRecord = (said: Said | undefined): BackPart | undefined =>
  said?.key === 'madeWith' ? 'made' : said?.key === 'blurb' || said?.key === 'facts' || said?.key === 'until' ? said.key : undefined

/** The part a line without a record is by its words, which were English before there were records; the year goes with the barcode. */
export function partOfWords(text: string): BackPart | undefined {
  if (text === WORDS.en.until) return 'until'
  if (text === WORDS.en.madeWith) return 'made'
  if (/^\d{4}$/.test(text)) return 'barcode'
  return FACTS_EN.test(text) ? 'facts' : undefined
}

/** Which part of the back a text is, the year being the barcode's; undefined when nothing on it says. */
export const partOfText = (e: TextEl): BackPart | undefined =>
  (e.role === 'back-blurb' ? 'blurb' : e.part ?? partOfRecord(e.said) ?? partOfWords(e.text))
