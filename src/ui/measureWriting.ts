// How much room writing takes, measured by a canvas with the fonts it is written in. Lines are broken as layoutText
// (core/pdf/text.ts) breaks a text without a look of its own, so that a page holds in print what it was given here; its
// tests hold the two together. HarfBuzz itself is not asked, as the editor starts without it.
import { graphemes } from '../core/graphemes'
import type { Book, Element, FontId } from '../core/model'
import type { Op } from '../core/ops'
import { otherLetters, relayWriting } from '../core/prompts'
import { LIMITS } from '../core/serialize'
import { PT_TO_MM } from '../core/style'
import { STYLES } from '../core/styles'
import { boldKind } from '../core/textLook'
import { breakParts } from '../core/wordParts'
import { guess, visible, type Measure } from '../core/writingFit'
import { FONT_STACK, installFonts } from './render/fonts'
import { addWaiting, anyWaiting, takeWaiting, withWaiting, type Waiting } from './waitingLetters'

type Look = Pick<Extract<Element, { type: 'text' }>, 'font' | 'bold'>

/** The size widths are taken at: so large that rounding, which some browsers do to whole pixels, does not show. */
const MEASURE_PX = 1000
/** How much of a long word is read at a time. */
const CHUNK = 256
/** Widths kept for each font; words come again and again. */
const KEPT = 20_000
/** The longest wait for the fonts: a guess is better than none coming. */
const WAIT_MS = 5000
/** Letters of a word that lines never break beside: see breakParts. */
const UNBROKEN = /^[\0-\u024f\u0370-\u052f\u0900-\u097f\u200c-\u2027]*$/
const cssOf = (font: FontId, bold?: true) => `${boldKind(font, bold) === 'weight' ? 700 : 400} ${MEASURE_PX}px ${FONT_STACK[font]}`

/** The fonts the book's writing is in: its style's, and any a text was given. */
function fontsOf(book: Book): string[] {
  const all = new Set([cssOf(STYLES[book.theme].bodyFont)])
  for (const p of book.pages) for (const e of p.elements) {
    if (e.type === 'text' && (e.role === 'prompt' || e.role === 'prompt-answer')) all.add(cssOf(e.font, e.bold))
  }
  return [...all]
}

const load = (css: string): Promise<unknown> => document.fonts.load(css, 'a').catch(() => {})

/** Loads the fonts writing is measured with; also ends when they can't be had, or don't come. */
export async function loadWritingFonts(book: Book): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return
  installFonts()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<void>((done) => { timer = setTimeout(done, WAIT_MS) })
  await Promise.race([Promise.all(fontsOf(book).map(load)), late])
  clearTimeout(timer)
}

function allThere(fonts: string[]): boolean {
  if (typeof document === 'undefined' || !document.fonts?.check) return true
  installFonts()
  try { return fonts.every((css) => document.fonts.check(css, 'a')) } catch { return true }
}
/** When the last change that waits has had its turn. */
let turn: Promise<unknown> = Promise.resolve()
/**
 * Calls `make`, which makes the change `op` to the book: at once when the fonts of its writing are there or the writing keeps its
 * letters, else as soon as they are, have failed to load or have not come for a while, so that no page is laid out by the
 * guess for want of a moment. Changes keep their order. `typingFrom`: the book as it was before the typing the change is made in.
 */
export function withItsFonts(book: Book, op: Op, make: () => void, typingFrom?: Book): void {
  const was = withWaiting(book), next = op(was)
  if (!anyWaiting() && (!otherLetters(was, next) || allThere(fontsOf(next)))) { make(); return }
  const mine: Waiting = { op, from: typingFrom ?? book, typing: !!typingFrom }
  addWaiting(mine)
  turn = Promise.all([turn.catch(() => {}), loadWritingFonts(next)]).then(() => { if (takeWaiting(mine)) make() })
}
/** Whether `op` gives the writing other letters, once what waits is done. */
export const changesLetters = (book: Book, op: Op): boolean => { const was = withWaiting(book); return otherLetters(was, op(was)) }

/** Loads the fonts that writing may be given, usual and bold: by a style, or with `all` by hand. */
export function loadFontsToChoose(all = false): void {
  if (typeof document === 'undefined' || !document.fonts?.load) return
  installFonts()
  const fonts = all ? (Object.keys(FONT_STACK) as FontId[]) : Object.values(STYLES).map((s) => s.bodyFont)
  for (const css of new Set(fonts.flatMap((f) => [cssOf(f), cssOf(f, true)]))) void load(css)
}

/** What is said when `relaid` changed nothing. */
export const TOO_MANY_PAGES = `The book would get more than ${LIMITS.pages.toLocaleString('en')} pages, so nothing was changed.`

/** `op`, and the writing laid out again where it changed the letters. When that takes more pages than a saved book can have, nothing is changed and `tooMany` is called. */
export const relaid = (op: Op, tooMany?: () => void): Op => (b) => {
  const out = op(b)
  if (out === b) return b
  const laid = relayWriting(b, writingMeasure(out))(out)
  if (laid.pages.length <= Math.max(LIMITS.pages, out.pages.length)) return laid
  tooMany?.()
  return b
}

type Ctx = Pick<CanvasRenderingContext2D, 'font' | 'measureText'> & Partial<CanvasRenderingContext2D>
let ctx: Ctx | null | undefined
function context(): Ctx | null {
  if (ctx) return ctx
  try { ctx = document.createElement('canvas').getContext('2d') } catch { ctx = null }
  if (ctx) {
    ctx.direction = 'ltr'
    // Letters as wide as they are drawn, where a browser would fit them to its pixels.
    if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision'
  }
  return ctx ?? null
}

/** Widths (em) of short texts, by font. */
const kept = new Map<string, Map<string, number>>()

/** The width (em) of a text in the font `css`. */
function widthIn(css: string): (text: string) => number {
  let known = kept.get(css)
  if (!known) kept.set(css, known = new Map())
  const widths = known
  return (text) => {
    let w = widths.get(text)
    if (w === undefined) {
      const c = context()!
      if (c.font !== css) c.font = css
      w = c.measureText(text).width / MEASURE_PX
      if (text.length <= 40) { if (widths.size >= KEPT) widths.clear(); widths.set(text, w) }
    }
    return w
  }
}

/** Whether the canvas can be asked: it is there, tells widths, and has the fonts. One that some browser keeps from telling is not used. */
function ready(fonts: string[]): boolean {
  if (typeof document === 'undefined' || !document.fonts?.check || !context()) return false
  installFonts()
  try {
    return fonts.every((css) => {
      if (!document.fonts.check(css, 'a')) return false
      const c = context()!
      c.font = css
      const w = c.measureText('a').width
      return Number.isFinite(w) && w > 0
    })
  } catch { return false }
}

/**
 * The lines of `text` on a line of `limit` em, at most `max` of them, and where they end. `width` is only asked for a whole
 * line when the sum of its words comes near the edge: letters beside a space may stand a little closer.
 */
function walk(text: string, width: (t: string) => number, limit: number, max: number): { lines: number; end: number } {
  const n = text.length, space = width(' ')
  const fits = (from: number, to: number, sum: number, joins: number): boolean => {
    const near = 0.3 + 0.03 * joins
    return sum <= limit - near || (sum <= limit + near && width(text.slice(from, to)) <= limit + 1e-6)
  }
  let lines = 1, i = 0
  /** The line: where it starts (-1 while it is empty), its end, the sum of its widths, and of how many. */
  let start = -1, to = 0, sum = 0, joins = 0
  /** Where the last words were set. */
  let end = 0

  /** Puts text[i, i + part.length) on the line or the next; the start of it when it is longer than a line. False when the lines are used up. */
  const place = (part: string): boolean => {
    const w = width(part), next = i + part.length
    if (start >= 0) {
      const s = sum + (i - to) * space + w
      if (fits(start, next, s, joins + 1)) { sum = s; joins++; end = to = i = next; return true }
      start = -1
      if (++lines > max) return false
    }
    if (w <= limit + 1e-6) { start = i; end = to = i = next; sum = w; joins = 1; return true }
    // Longer than a line: as many visible characters as go on it, at least one. First by the sum of their widths, and a few more.
    const from = i, ends: number[] = []
    let s = 0, k = 0
    for (const g of visible(text, from)) {
      ends.push(Math.min(next, (ends.at(-1) ?? from) + g.length))
      if (!k || s <= limit) k++
      if ((s += width(g)) > limit + 2 || ends.at(-1) === next) break
    }
    const holds = (at: number) => width(text.slice(from, at)) <= limit + 1e-6
    while (k < ends.length && holds(ends[k])) k++
    while (k > 1 && !holds(ends[k - 1])) k--
    end = i = ends[k - 1]
    // One character wider than the line fills it.
    if (i === next) { start = from; to = i; sum = w; joins = 1; return true }
    // The rest of the word goes on on a line of its own.
    return ++lines <= max
  }

  /** The next of a word that goes on for longer than CHUNK from `i`: the parts it may be broken into, or enough of one to fill a line. */
  const longParts = (): string[] => {
    for (let size = CHUNK; ; size *= 2) {
      const chunk = text.slice(i, i + size), stop = chunk.search(/[ \n]/)
      if (stop >= 0 || i + size >= n) return breakParts(stop >= 0 ? chunk.slice(0, stop) : chunk)
      const plain = UNBROKEN.test(chunk), parts = plain ? [] : breakParts(chunk)
      // The last may go on past what was looked at.
      if (parts.length > 1) return parts.slice(0, -1)
      const whole = plain ? chunk : graphemes(chunk).slice(0, -1).join('')
      if (width(whole) > limit + 1) return [whole]
    }
  }

  while (i < n) {
    if (text[i] === '\n') {
      if (++lines > max) return { lines, end: i }
      start = -1
      end = ++i
      continue
    }
    if (text[i] === ' ') {
      i++
      // Spaces at the end of a line count, as in print: those that go past the edge start the next.
      const spaces = start >= 0 && (i >= n || text[i] === ' ' || text[i] === '\n')
      if (spaces && !fits(start, i, sum + (i - to) * space, joins)) {
        start = -1
        if (++lines > max) return { lines, end }
      }
      continue
    }
    let stop = i
    while (stop < n && stop - i <= CHUNK && text[stop] !== ' ' && text[stop] !== '\n') stop++
    const word = text.slice(i, stop)
    const parts = stop - i > CHUNK ? longParts() : UNBROKEN.test(word) ? [word] : breakParts(word)
    for (const part of parts) {
      const from = i
      if (!place(part)) return { lines, end }
      // A part that did not go on one line: its rest is looked at anew.
      if (i < from + part.length) break
    }
  }
  return { lines, end: n }
}

const LATIN = /[a-z\u00c0-\u024f]/i, DEVANAGARI = /[\u0900-\u097f]/
/**
 * The PDF sets Devanagari behind Latin letters of the same font, as Kalam has both, without joining its letters, which takes more
 * room (see glyphRuns). Each word is then taken to be as wide as it is with its letters apart, wherever it stands: a line too many
 * leaves the words inside their page, one too few does not.
 */
const apart = (width: (t: string) => number) => (t: string): number =>
  (t.includes('\u094d') ? Math.max(width(t), width(t.replace(/\u094d(?=[\u0904-\u0939\u0958-\u0961])/g, '\u094d\u200c'))) : width(t))

/** The measure by the canvas, or the guess where that or the fonts are not there (see loadWritingFonts). */
export function writingMeasure(book: Book): Measure {
  if (!ready(fontsOf(book))) return guess(book)
  const go = (text: string, el: Look, pt: number, wMm: number, max: number) => {
    const width = widthIn(cssOf(el.font, el.bold))
    return walk(text, el.font === 'kalam' && DEVANAGARI.test(text) && LATIN.test(text) ? apart(width) : width, wMm / (pt * PT_TO_MM), max)
  }
  return {
    lines: (text, el, pt, wMm) => go(text, el, pt, wMm, Infinity).lines,
    cut: (text, el, pt, wMm, lines) => (text ? Math.max(1, go(text, el, pt, wMm, Math.max(1, lines)).end) : 0),
  }
}
