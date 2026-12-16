// Place names written into text. Two bundled fonts lack accented Latin letters (Kalam, Shadows Into Light), so a
// name set in them is folded to plain letters; the other fonts keep their accents.
import type { FontId } from './model'

const NO_ACCENTS: readonly FontId[] = ['kalam', 'shadows']
const LETTERS: Record<string, string> = {
  ø: 'o', Ø: 'O', æ: 'ae', Æ: 'AE', ß: 'ss', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', œ: 'oe', Œ: 'OE',
  ð: 'd', Ð: 'D', þ: 'th', Þ: 'Th', ħ: 'h', Ħ: 'H', ŧ: 't', Ŧ: 'T', ı: 'i',
}
const NO_BASE = new RegExp(`[${Object.keys(LETTERS).join('')}]`, 'g')

/** `s` without accents: "Zürich" -> "Zurich", "Łódź" -> "Lodz". */
export const foldAccents = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(NO_BASE, (c) => LETTERS[c])

/** The place as it can be set in `font`. */
export const placeFor = (place: string, font: FontId): string => (NO_ACCENTS.includes(font) ? foldAccents(place) : place)
