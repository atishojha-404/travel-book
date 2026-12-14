// The back cover's text roles, shared by the back cover's builder (layout/backCover.ts) and the cover-design switch
// (look.ts) without either importing the other.
import type { Element } from './model'

type TextEl = Extract<Element, { type: 'text' }>

/** Whether this is the back cover's text (its blurb or one of its lines). */
export const isBackText = (e: Element): e is TextEl => e.type === 'text' && (e.role === 'back-blurb' || e.role === 'back-line')
