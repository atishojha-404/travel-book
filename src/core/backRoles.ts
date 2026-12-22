// Which elements of the back cover the app made, by their roles.
import type { Element } from './model'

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
