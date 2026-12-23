// The lines an export adds to a cover, a friend's name and which volume it is, on the old designs with the title at the
// top, which keep no place for them. A line stays where it always went, and as it was, as long as only the plain cover
// is under it. Over a photo, a picture or anything else it is on a paper label (LABEL), and where the owner has put the
// title or the dates there it moves up or down to a free place. Widths here are guesses on the wide side: the PDF
// measures the words and draws the label around them.
import { contrast } from '../coverColour'
import { cutGraphemes, graphemes } from '../graphemes'
import { illustrationBox } from '../illustrations'
import { copyLine, volumeLine, type LangId } from '../lang'
import type { Book, Box, Element, FontId, Page } from '../model'
import { BAND_FRACTION, paperSpec } from '../paper'
import { LABEL, LINE_HEIGHT, PT_TO_MM } from '../style'
import { safeBox } from '../units'
import { linePt, textWidthMm } from './coverLayout'

type TextEl = Extract<Element, { type: 'text' }>

/** The least size (pt) of an added line. */
export const LEAST_PT = 7
/** Below this contrast a line can't be made out on the cover's paper, which the owner may have changed since. */
const READS = 2
/** The aspect of every bundled illustration. */
const ILLUSTRATION_ASPECT = 1.5
/** A usual text takes about this share of the width that textWidthMm allows it: how many lines a title takes goes by this. */
const USUAL_WIDTH = 0.85
/** The empty part of a line's height above and below its letters (em). */
const LEADING = 0.06

const lineMm = (pt: number) => pt * PT_TO_MM * LINE_HEIGHT

// ---- What a line is over -------------------------------------------------------------------------

/** Whether the unturned box `a` and `b`, turned by `rotation` about its middle, meet. */
function meets(a: Box, b: Box, rotation = 0): boolean {
  const r = (rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
  const dx = b.x + b.w / 2 - (a.x + a.w / 2), dy = b.y + b.h / 2 - (a.y + a.h / 2)
  const C = Math.abs(c), S = Math.abs(s), e = 1e-6
  // Apart along the page's axes or along the turned box's own: no meeting.
  return Math.abs(dx) < (a.w + b.w * C + b.h * S) / 2 - e && Math.abs(dy) < (a.h + b.w * S + b.h * C) / 2 - e
    && Math.abs(dx * c + dy * s) < (b.w + a.w * C + a.h * S) / 2 - e && Math.abs(dy * c - dx * s) < (b.h + a.w * S + a.h * C) / 2 - e
}

/** About what the lines of a text, or its label, take of its box: a long title of the old designs runs over it. */
function wordsBox(e: TextEl): Box {
  const width = (t: string) => textWidthMm(t, e.font, e.sizePt)
  let lines = 0, widest = 0
  for (const para of e.text.split('\n')) {
    let line = ''
    lines++
    for (const word of para.split(' ')) {
      const longer = line ? `${line} ${word}` : word
      if (line && USUAL_WIDTH * width(longer) > e.box.w) { lines++; line = word } else line = longer
      widest = Math.max(widest, width(line))
    }
  }
  const em = e.sizePt * PT_TO_MM, padX = e.label ? LABEL.padX : 0, padY = e.label ? LABEL.padY : -LEADING
  const w = Math.min(e.box.w, widest + 2 * padX * em), h = lines * lineMm(e.sizePt) + 2 * padY * em
  const x = e.align === 'left' ? 0 : e.align === 'right' ? e.box.w - w : (e.box.w - w) / 2
  return { x: e.box.x + x, y: e.box.y + (e.box.h - h) / 2, w, h }
}

/** An element as something a line may be over: null when it shows nothing. A turned text turns about its box's middle, as its lines are centred there across. */
function shape(e: Element): { box: Box; rotation: number } | null {
  if (e.type !== 'text') return { box: e.box, rotation: e.rotation }
  if (!e.text.trim()) return null
  const box = wordsBox(e)
  // Turned, only lines in the middle of the box keep their middle there.
  return { box: e.rotation && e.align !== 'center' ? { ...e.box, y: box.y, h: box.h } : box, rotation: e.rotation }
}

/** The words no added line may cover: the title, the dates and the name, which is added first. */
const isKept = (e: Element): boolean => e.type === 'text' && (e.role === 'title' || e.role === 'dates' || e.role === 'copy-name')

function onKept(cover: Page, at: Box): boolean {
  return cover.elements.some((e) => { const s = isKept(e) && shape(e); return !!s && meets(at, s.box, s.rotation) })
}

/** Whether a line in `ink` at `at` reads as it is: only paper under it that carries the ink, or the dark band of a photo cover. */
function isPlain(book: Book, cover: Page, at: Box, ink: string): boolean {
  const spec = paperSpec(cover, book)
  if (spec.photo && !(spec.band && at.y >= spec.band.y && at.y + at.h <= spec.band.y + spec.band.h)) return false
  if (spec.illustration && meets(at, illustrationBox(book.trim, book.bleed, ILLUSTRATION_ASPECT))) return false
  return contrast(ink, spec.base) >= READS && !cover.elements.some((e) => { const s = shape(e); return !!s && meets(at, s.box, s.rotation) })
}

/** What an added line without a label takes: one line across the middle of its box. */
function lineBox(e: TextEl): Box {
  const w = Math.min(e.box.w, textWidthMm(e.text, e.font, e.sizePt)), h = lineMm(e.sizePt)
  return { x: e.box.x + (e.box.w - w) / 2, y: e.box.y + (e.box.h - h) / 2, w, h }
}

/** Whether an added line can be where it is, as it is. */
export const readsAsIs = (book: Book, cover: Page, e: TextEl): boolean => {
  const at = lineBox(e)
  return !onKept(cover, at) && isPlain(book, cover, at, e.color)
}

// ---- The label -----------------------------------------------------------------------------------

/** What a line says in `box` at `pt` or less, and the size it takes. */
export type FitLine = (box: Box, pt: number) => { text: string; pt: number }

/** A line that is never cut. */
export const wholeLine = (text: string, font: FontId): FitLine => (box, pt) => ({ text, pt: linePt(text, font, box, pt).pt })

/**
 * `e` on a label in its own box, or, where that would cover the title, the dates or the other line, in the nearest place
 * above or below that is free, inside the safe area. Smaller, to 7 pt, before it goes without a free place.
 */
export function labelled(book: Book, cover: Page, e: TextEl, fit: FitLine): TextEl {
  const s = safeBox(book, 'right')
  const x = Math.max(e.box.x, s.x), w = Math.min(e.box.x + e.box.w, s.x + s.w) - x
  const on = (pt: number) => {
    // The margins, at the size asked for, come off the room for the words.
    const mm = pt * PT_TO_MM, tall = (LINE_HEIGHT + 2 * LABEL.padY) * mm
    const line = fit({ x, y: 0, w: w - 2 * LABEL.padX * mm, h: lineMm(pt) }, pt)
    const scale = line.pt / pt, width = Math.min(w, textWidthMm(line.text, e.font, line.pt) + 2 * LABEL.padX * mm * scale)
    return { ...line, h: tall * scale, w: width }
  }
  const make = (l: ReturnType<typeof on>, y: number): TextEl => {
    // In its own place it keeps its box; elsewhere the box is as high as the label.
    const middle = y + l.h / 2, own = Math.abs(middle - (e.box.y + e.box.h / 2)) < 1e-6 && l.h <= e.box.h
    return { ...e, box: own ? { ...e.box, x, w } : { x, y, w, h: l.h }, text: l.text, sizePt: l.pt, color: LABEL.ink, label: true }
  }
  let least: { over: number; el: TextEl } | null = null
  const sizes = [e.sizePt, (e.sizePt + LEAST_PT) / 2, LEAST_PT].filter((pt, i) => i === 0 || pt < e.sizePt)
  for (const pt of sizes) {
    const l = on(pt), top = s.y, foot = s.y + s.h - l.h
    const home = Math.max(top, Math.min(foot, e.box.y + (e.box.h - l.h) / 2))
    const free = (y: number) => !onKept(cover, { x: x + (w - l.w) / 2, y, w: l.w, h: l.h })
    if (free(home)) return make(l, home)
    for (let d = 0.5; d <= s.h; d += 0.5) for (const y of [home + d, home - d]) if (y >= top && y <= foot && free(y)) return make(l, y)
    const over = coveredMm(cover, { x: x + (w - l.w) / 2, y: home, w: l.w, h: l.h })
    if (!least || over < least.over) least = { over, el: make(l, home) }
  }
  return least!.el
}

/** About how much of the kept words a line at `at` covers. */
const coveredMm = (cover: Page, at: Box): number => cover.elements.reduce((sum, e) => {
  const s = isKept(e) ? shape(e) : null
  if (!s) return sum
  const b = s.box
  return sum + Math.max(0, Math.min(at.x + at.w, b.x + b.w) - Math.max(at.x, b.x)) * Math.max(0, Math.min(at.y + at.h, b.y + b.h) - Math.max(at.y, b.y))
}, 0)

// ---- The name ------------------------------------------------------------------------------------

const COPY_NAME_MAX = 30
/** The copy line in `lang` with the name cut to at most its first `n` visible characters, trailing spaces dropped, plus "…". */
const cutCopyLine = (lang: LangId, chars: string[], n: number) => copyLine(lang, `${cutGraphemes(chars, n)}…`)

/** How many visible characters of a name the copy line shows at most: all of 30 code points, else what 29 of them hold (one at least). */
function shownChars(chars: string[]): number {
  let n = 0, points = 0
  const most = Array.from(chars.join('')).length > COPY_NAME_MAX ? COPY_NAME_MAX - 1 : COPY_NAME_MAX
  while (n < chars.length && (points += Array.from(chars[n]).length) <= most) n++
  return Math.max(n, Math.min(1, chars.length))
}

/** "Asha's copy" (in `lang`): the name trimmed, always 's in English; over 30 code points it is cut to 29 at most plus "…". */
export function copyNameText(name: string, lang: LangId = 'en'): string {
  const chars = graphemes(name.trim()), n = shownChars(chars)
  return n < chars.length ? cutCopyLine(lang, chars, n) : copyLine(lang, chars.join(''))
}

/** The copy line of `name`, cut a visible character at a time until `fits`. */
export function cutToFit(name: string, lang: LangId, fits: (line: string) => boolean): string {
  let line = copyNameText(name, lang)
  const chars = graphemes(name.trim())
  // `n`: the visible characters `line` shows now (copyNameText has already cut a long name).
  for (let n = shownChars(chars); n > 0 && !fits(line);) line = cutCopyLine(lang, chars, --n)
  return line
}

/** The copy line of `name`, and `after` it, cut when it is too long at 7 pt. */
export const nameLine = (name: string, lang: LangId, font: FontId, after = ''): FitLine => (box, pt) => {
  const text = cutToFit(name, lang, (line) => linePt(line + after, font, box, pt).fits) + after
  return { text, pt: linePt(text, font, box, pt).pt }
}

/** The name a copy line in `lang` shows. */
function shownName(line: string, lang: LangId): string {
  const [before, after] = copyLine(lang, '\0').split('\0')
  return line.slice(before.length, line.length - after.length).replace(/…$/, '')
}

// ---- Both on a photo cover -----------------------------------------------------------------------

/**
 * The name `name` and the volume line `volume` on a photo cover's dark band: one under the other between the name's top
 * and the band's foot, both smaller where they must be, or as one line where two of 7 pt have no room.
 */
export function sharedBand(book: Book, name: TextEl, volume: TextEl, v: number, lang: LangId): TextEl[] {
  const { x, y, w } = name.box, room = BAND_FRACTION * book.trim.h - 1 - y
  const both = lineMm(name.sizePt) + lineMm(volume.sizePt)
  if (room < 2 * lineMm(LEAST_PT)) {
    const l = nameLine(shownName(name.text, lang), lang, name.font, ` · ${volumeLine(lang, v, null, null)}`)(name.box, name.sizePt)
    return [{ ...name, text: l.text, sizePt: l.pt }]
  }
  const k = Math.min(1, room / both)
  const second = Math.max(LEAST_PT, volume.sizePt * k), first = Math.min(name.sizePt, room / lineMm(1) - second)
  const h = first === name.sizePt ? Math.min(name.box.h, room - lineMm(second)) : lineMm(first)
  const below: Box = { x, y: y + h, w, h: lineMm(second) }
  return [{ ...name, sizePt: first, box: { x, y, w, h } }, { ...volume, box: below, sizePt: linePt(volume.text, volume.font, below, second).pt }]
}
