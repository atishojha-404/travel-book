// A text box's own look, bold, italic and even edges, as the screen and the PDF both draw it.
import { isRightToLeft } from './graphemes'
import type { Element, FontId } from './model'

type TextEl = Extract<Element, { type: 'text' }>

/** The width (em) of the line around the letters that makes a font without a bold weight look bold. */
export const OUTLINE_EM = 0.04
/** How far italic letters lean: how much to the right per unit up. */
export const SLANT = Math.tan((14 * Math.PI) / 180)
/** How much wider than plain the letters of a bold weight are taken to be where words are fitted by a guess. */
export const BOLD_WIDER = 1.08

const BOLD: Record<FontId, 'none' | 'weight' | 'outline'> = {
  caveat: 'weight', nunito: 'weight', playfair: 'weight', kalam: 'weight',
  'patrick-hand': 'outline', shadows: 'outline', 'special-elite': 'outline',
  // Only exists in bold.
  amatic: 'none',
}
/** How a font is made bold: by its own bold letters, or by an outline around the usual ones. */
export const boldKind = (font: FontId, bold?: true): 'none' | 'weight' | 'outline' => (bold ? BOLD[font] : 'none')

/** How many times as wide as plain a text is taken to be; an outline makes no letter wider. */
export const widerBy = (el: Pick<TextEl, 'font' | 'bold'>): number => (boldKind(el.font, el.bold) === 'weight' ? BOLD_WIDER : 1)

/** Whether a text has a look of its own: its letters are as wide on screen as in print, and its lines break in the same places. */
export const hasLook = (el: Partial<Pick<TextEl, 'bold' | 'italic' | 'justify'>>): boolean => !!(el.bold || el.italic || el.justify)

/** Scripts written without spaces, and Korean, which is treated as they are. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Yi}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
/** Whether a text is drawn with both edges even. Browsers stretch lines with some letters, and with tabs, each in its own way: those are drawn from the left. */
export const justifies = (el: Pick<TextEl, 'text' | 'align' | 'justify'>): boolean =>
  el.justify === true && el.align === 'left' && !el.text.includes('\t') && !UNSPACED.test(el.text) && !isRightToLeft(el.text)
