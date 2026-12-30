// Text for the PDF: HarfBuzz shapes each run (so Devanagari conjuncts and matras come out right) and
// the glyph outlines become SVG path strings, drawn as vector paths. No font is embedded in the PDF.
// Path units are pt, y down, origin at the left end of the baseline.
import * as hb from 'harfbuzzjs'
import { graphemes, isEastAsian, isEmoji, isRightToLeft } from '../graphemes'
import { LINE_HEIGHT } from '../style'
import { mayBreak } from './lineBreaks'

interface HbFont {
  font: hb.Font
  upem: number
  ascender: number // font units, positive
  descender: number // font units, positive
  glyphs: Map<number, hb.SvgPathCommand[]>
}

/** The weights a text is drawn in; a file with only one is that one in both. */
type Weight = 400 | 700
/** By file and weight: a shaped font keeps the weight it was given, and its glyphs' outlines. */
const fontCache = new WeakMap<ArrayBuffer, Map<Weight, HbFont>>()

function hbFont(data: ArrayBuffer, weight: Weight = 400): HbFont {
  let byWeight = fontCache.get(data)
  if (!byWeight) fontCache.set(data, byWeight = new Map())
  let f = byWeight.get(weight)
  if (!f) {
    const face = new hb.Face(new hb.Blob(data))
    const font = new hb.Font(face)
    // Match CSS, which draws a variable font at the weight it is asked for (Nunito's own default is 200).
    const wght = face.getAxisInfos().wght
    if (wght && wght.min <= weight && wght.max >= weight) font.setVariations([new hb.Variation('wght', weight)])
    const ext = font.hExtents()
    f = { font, upem: face.upem, ascender: ext.ascender, descender: Math.abs(ext.descender), glyphs: new Map() }
    byWeight.set(weight, f)
  }
  return f
}

/** Ascent and descent of a font as fractions of the em. */
export function fontMetrics(data: ArrayBuffer, weight?: 700): { ascent: number; descent: number } {
  const f = hbFont(data, weight)
  return { ascent: f.ascender / f.upem, descent: f.descender / f.upem }
}

const isDevanagari = (cp: number) =>
  (cp >= 0x0900 && cp <= 0x097f) || (cp >= 0xa8e0 && cp <= 0xa8ff) || (cp >= 0x1cd0 && cp <= 0x1cff)
/** Joiners and combining marks stay with the run before them. */
const sticky = (ch: string) => /^[\p{M}‌‍︀-️]$/u.test(ch)

export interface ShapedGlyph { id: number; cluster: number; xAdvance: number; xOffset: number; yOffset: number }
export interface GlyphRun { text: string; font: ArrayBuffer; glyphs: ShapedGlyph[] }

/**
 * Splits text into runs by font (Devanagari, or anything `primary` has no glyph for, goes to
 * `fallback`) and shapes each run. Glyph values are in font units.
 */
export function glyphRuns(text: string, primary: ArrayBuffer, fallback?: ArrayBuffer, weight?: 700): GlyphRun[] {
  const runs: { text: string; font: ArrayBuffer }[] = []
  const p = hbFont(primary)
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    let font = primary
    if (fallback && fallback !== primary) {
      if (sticky(ch) && runs.length) font = runs[runs.length - 1].font
      else if (isDevanagari(cp)) font = fallback
      else if (p.font.nominalGlyph(cp) === undefined && hbFont(fallback).font.nominalGlyph(cp) !== undefined) font = fallback
    }
    const last = runs[runs.length - 1]
    if (last && last.font === font) last.text += ch
    else runs.push({ text: ch, font })
  }
  return runs.map((r) => {
    const f = hbFont(r.font, weight)
    const buf = new hb.Buffer()
    buf.addText(r.text)
    buf.guessSegmentProperties()
    hb.shape(f.font, buf)
    const infos = buf.getGlyphInfos()
    const pos = buf.getGlyphPositions()
    return {
      text: r.text,
      font: r.font,
      glyphs: infos.map((g, i) => ({ id: g.codepoint, cluster: g.cluster, xAdvance: pos[i].xAdvance, xOffset: pos[i].xOffset, yOffset: pos[i].yOffset })),
    }
  })
}

// ---- Letters neither font has --------------------------------------------------------------------

/** How the letters are drawn: `weight` 700 for the bold of a variable font, `slant` for how far italics lean to the right per unit up. */
export interface LetterShape { weight?: 700; slant?: number }
/** The fonts of a text: the chosen one, Kalam behind it, and the device's own for the letters both lack (their widths, in em). */
export interface TextFonts extends LetterShape { primary: ArrayBuffer; fallback?: ArrayBuffer; device?: { width(text: string): number } }

/** Whether a text is only right-to-left words: turned round whole, as HarfBuzz does it, they are in order. */
const ONLY_RTL = /^[\u0590-\u05ff\ufb1d-\ufb4f]([\u0590-\u05ff\ufb1d-\ufb4f ]*[\u0590-\u05ff\ufb1d-\ufb4f])?$/u
export { isRightToLeft }
/** An emoji asked for as a picture rather than a letter: the device's, as on screen, also when a font has the letter. */
const AS_EMOJI = /\p{Emoji}\ufe0f/u
/** A tab or an odd space without a glyph: nothing to see, and no letter. */
const BLANK = /^[\s\p{Cc}]+$/u

const lacking = new WeakMap<ArrayBuffer, WeakMap<ArrayBuffer, Map<string, boolean>>>()
/** Whether a visible character has a part that neither font has a glyph for, put together or taken apart. */
function lacks(g: string, primary: ArrayBuffer, fallback: ArrayBuffer): boolean {
  let byFallback = lacking.get(primary)
  if (!byFallback) lacking.set(primary, byFallback = new WeakMap())
  let known = byFallback.get(fallback)
  if (!known) byFallback.set(fallback, known = new Map())
  let r = known.get(g)
  if (r === undefined) {
    const cp = g.codePointAt(0)!, one = g.length === (cp > 0xffff ? 2 : 1)
    const has = (f: ArrayBuffer) => hbFont(f).font.nominalGlyph(cp) !== undefined
    r = !(one && (has(primary) || has(fallback))) && glyphRuns(g, primary, fallback).some((run) => run.glyphs.some((x) => x.id === 0))
    known.set(g, r)
  }
  return r
}

/** The visible characters of `text` that neither font can draw, in order. */
export const lettersMissing = (text: string, { primary, fallback = primary }: TextFonts): string[] =>
  /^[\x20-\x7e\n]*$/.test(text) ? [] : graphemes(text).filter((g) => g !== '\n' && !BLANK.test(g) && lacks(g, primary, fallback))
const isDevices = (g: string, primary: ArrayBuffer, fallback: ArrayBuffer): boolean => AS_EMOJI.test(g) || lacks(g, primary, fallback)
/**
 * Whether a line is drawn whole by the device: it has right-to-left letters that the fonts lack, or that stand among
 * other words or signs, which only the device puts in order.
 */
const isWhole = (line: string, primary: ArrayBuffer, fallback: ArrayBuffer): boolean =>
  isRightToLeft(line) && !(ONLY_RTL.test(line) && !graphemes(line).some((g) => lacks(g, primary, fallback)))
/** Whether the device draws some of `text`: only then is it asked. */
export const needsDevice = (text: string, { primary, fallback = primary }: TextFonts): boolean =>
  !/^[\x20-\x7e\n]*$/.test(text)
  && (text.split('\n').some((l) => isWhole(l, primary, fallback)) || graphemes(text).some((g) => g !== '\n' && isDevices(g, primary, fallback)))

/** A line in runs of one kind: the app's fonts', or the device's in parts to draw on their own. */
function splitRuns(text: string, { primary, fallback = primary }: TextFonts): { text: string; device: boolean }[] {
  if (isWhole(text, primary, fallback)) return [{ text, device: true }]
  const runs: { text: string; device: boolean }[] = []
  let before = ''
  for (const g of graphemes(text)) {
    const last = runs.at(-1)
    // Where the browser can't tell visible characters apart, joiners and marks stay with what they join.
    const device = last && /^[\p{M}\u200c\u200d]+$/u.test(g) ? last.device : isDevices(g, primary, fallback)
    if (last?.device === device && !(device && standsAlone(before) && standsAlone(g))) last.text += g
    else runs.push({ text: g, device })
    before = g
  }
  return runs
}
/**
 * East Asian letters and emoji take no notice of each other, so between two of them the device's runs are cut and each is
 * made once however often a book has it. Stops and brackets stay with what is beside them, by which browsers choose their font.
 */
const standsAlone = (g: string): boolean =>
  isEmoji(g) || /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Yi}]/u.test(g)

/** Languages written without spaces whose words only the browser knows. */
const NO_SPACES = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const NOT_FIRST = /^[\p{Pe}\p{Pf}!?,.:;%\u2026\u2025、。，．：；？！％‰々〻ゝゞヽヾーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ・·\p{M}]/u
const NOT_LAST = /[\p{Ps}\p{Pi}$¥￥＄£]$/u

/** The parts of a word a line may break between, as a browser breaks it: beside each East Asian letter and emoji, but not before a stop or after an opening bracket. */
function breakParts(word: string): string[] {
  const parts: string[] = []
  let before = ''
  const units = NO_SPACES.test(word) && typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? Array.from(new Intl.Segmenter('th', { granularity: 'word' }).segment(word), (x) => x.segment) : graphemes(word)
  const free = (u: string) => isEastAsian(u) || isEmoji(u) || NO_SPACES.test(u)
  for (const u of units) {
    if (before && (free(before) || free(u)) && !NOT_FIRST.test(u) && !NOT_LAST.test(before)) parts.push(u)
    else parts.push((parts.pop() ?? '') + u)
    before = u
  }
  return parts
}

/** The parts of a line's text it may be broken between on screen, each with the spaces after it. */
function screenParts(para: string): string[] {
  const parts: string[] = []
  for (const [word] of para.matchAll(/[^ ]+| +/g)) {
    if (word[0] === ' ') { parts.push((parts.pop() ?? '') + word); continue }
    // Only the browser knows the words of some languages; within them a line ends nowhere else.
    const units = NO_SPACES.test(word) ? breakParts(word).flatMap((p) => (NO_SPACES.test(p) ? [p] : graphemes(p))) : graphemes(word)
    let part = ''
    units.forEach((u, i) => {
      const a = units[i - 1]
      if (i && (NO_SPACES.test(a) || NO_SPACES.test(u) ? !NOT_FIRST.test(u) && !NOT_LAST.test(a) : mayBreak(units[i - 2] ?? '', a, u))) { parts.push(part); part = '' }
      part += u
    })
    parts.push(part)
  }
  return parts
}

const num = (v: number) => {
  const r = Math.round(v * 1000) / 1000
  return Object.is(r, -0) ? '0' : String(r)
}

/** Letters of a line that the device draws: from `x` (pt) on, `width` wide. */
export interface DevicePart { text: string; x: number; width: number }
export interface ShapedText { d: string; width: number; /** Only when the device draws some. */ pics?: DevicePart[] }

/**
 * Shaped glyph outlines of one line of text as an SVG path (pt, y down, baseline at y = 0). With `device`, the letters
 * neither font has are left out of it and listed in `pics`; without, they are boxes. Each space, no-break ones too, is `space`
 * (pt) wider.
 */
export function shapeToPath(
  text: string, font: ArrayBuffer, sizePt: number, fallback?: ArrayBuffer, device?: TextFonts['device'], shape: LetterShape = {}, space = 0,
): ShapedText {
  const fonts = { primary: font, fallback }
  if (!device || !needsDevice(text, fonts)) return outline(text, font, sizePt, fallback, 0, shape, space)
  const pics: DevicePart[] = []
  let d = '', pen = 0
  for (const run of splitRuns(text, fonts)) {
    if (run.device) {
      const width = device.width(run.text) * sizePt
      pics.push({ text: run.text, x: pen, width })
      pen += width
    } else {
      const o = outline(run.text, font, sizePt, fallback, pen, shape, space)
      d += o.d
      pen = o.width
    }
  }
  return { d, width: pen, pics }
}

/** The spaces that even edges make wider, as browsers do: no line ends at a no-break one, but it takes its share. */
const SPACES = /[ \u00a0]/

/** The outlines with the pen starting at `pen`; `width` is where it ends. */
function outline(text: string, font: ArrayBuffer, sizePt: number, fallback: ArrayBuffer | undefined, pen: number, { weight, slant = 0 }: LetterShape, space: number): ShapedText {
  const parts: string[] = []
  for (const run of glyphRuns(text, font, fallback, weight)) {
    const f = hbFont(run.font, weight)
    const s = sizePt / f.upem
    for (const [k, g] of run.glyphs.entries()) {
      let cmds = f.glyphs.get(g.id)
      if (!cmds) { cmds = f.font.glyphToJson(g.id); f.glyphs.set(g.id, cmds) }
      const ox = pen + g.xOffset * s, oy = g.yOffset * s
      for (const c of cmds) {
        const v = c.values
        const pts: string[] = []
        for (let i = 0; i + 1 < v.length; i += 2) {
          const up = oy + v[i + 1] * s
          pts.push(`${num(ox + v[i] * s + up * slant)},${num(-up)}`)
        }
        parts.push(c.type + pts.join(' '))
      }
      pen += g.xAdvance * s
      // Once for a space, also when a mark on it is a glyph of its own.
      if (space && SPACES.test(run.text[g.cluster]) && run.glyphs[k + 1]?.cluster !== g.cluster) pen += space
    }
  }
  return { d: parts.join(''), width: pen }
}

export interface TextLine { text: string; d: string; width: number; x: number; pics?: DevicePart[] }
export interface TextLayout {
  lines: TextLine[]
  /** Line box height (pt). */
  lineHeight: number
  /** From the top of a line box to its baseline (pt), as CSS places it for `primary`. */
  baseline: number
}

/**
 * Word-wraps text to `widthPt` with shaped advances, like the editor's CSS (pre-wrap, overflow-wrap:
 * anywhere): explicit newlines break, words wrap at spaces, a word longer than the line is split. Text the device draws
 * some of also breaks where its script does without spaces. `justify` breaks as `left` does; then the spaces of each line
 * but a paragraph's last share the room left over. Which texts may have that is for `justifies` (textLook.ts) to say.
 * `wrap` 'screen', which `justify` always has, breaks where the browser does, so also after a hyphen or beside a long dash,
 * and keeps the spaces a paragraph starts with. It is for the texts with a look of their own: a plain one breaks at spaces
 * only, as it always did, or books made before would print differently.
 */
export function layoutText(
  text: string, fonts: TextFonts, sizePt: number, widthPt: number,
  align: 'left' | 'center' | 'right' | 'justify', lineHeight = LINE_HEIGHT, wrap: boolean | 'screen' = align === 'justify' ? 'screen' : true,
): TextLayout {
  const measure = new Map<string, ShapedText>()
  const shape = (t: string) => {
    let r = measure.get(t)
    if (!r) { r = shapeToPath(t, fonts.primary, sizePt, fonts.fallback, fonts.device, fonts); measure.set(t, r) }
    return r
  }
  const fits = (t: string) => shape(t).width <= widthPt + 1e-6
  /** A line that is broken off, as it is seen: without its last spaces, and with a hyphen where a soft one, as in pasted text, takes effect. */
  const ending = (t: string) => t.replace(/ +$/, '').replace(/\u00ad$/, hbFont(fonts.primary).font.nominalGlyph(0x2010) === undefined ? '$&-' : '$&\u2010')
  const byScript = fonts.device && needsDevice(text, fonts)
  const out: string[] = []
  /** The lines that end a paragraph. */
  const ends = new Set<number>()
  for (const para of text.split('\n')) {
    if (!wrap) { out.push(para); continue }
    let line = ''
    if (wrap === 'screen') {
      // The spaces a line ends with hang past its edge, and never make another line.
      const holds = (t: string) => fits(ending(t))
      for (const part of screenParts(para)) {
        if (holds(line + part)) { line += part; continue }
        if (line) out.push(ending(line))
        line = ''
        if (holds(part)) { line = part; continue }
        for (const g of graphemes(part)) {
          if (line && !holds(line + g)) { out.push(ending(line)); line = g } else line += g
        }
      }
      ends.add(out.push(line) - 1)
      continue
    }
    for (const word of para.split(' ')) for (const [i, part] of (byScript ? breakParts(word) : [word]).entries()) {
      const cand = line ? `${line}${i ? '' : ' '}${part}` : part
      if (fits(cand)) { line = cand; continue }
      if (line) out.push(line)
      line = ''
      if (fits(part)) { line = part; continue }
      // A word longer than the line: split it between graphemes.
      for (const g of graphemes(part)) {
        if (line && !fits(line + g)) { out.push(line); line = g } else line += g
      }
    }
    out.push(line)
  }
  const lh = sizePt * lineHeight
  const m = fontMetrics(fonts.primary, fonts.weight)
  const baseline = (lh - (m.ascent + m.descent) * sizePt) / 2 + m.ascent * sizePt
  return {
    lineHeight: lh,
    baseline,
    lines: out.map((t, i) => {
      let { d, width, pics } = shape(t)
      if (align === 'justify' && !ends.has(i)) {
        const n = [...t].filter((ch) => SPACES.test(ch)).length, room = widthPt - width
        if (n && room > 0) ({ d, width, pics } = shapeToPath(t, fonts.primary, sizePt, fonts.fallback, fonts.device, fonts, room / n))
      }
      // Spaces at the end that go past the edge hang there on screen, and don't push the words out at the other side.
      const taken = wrap === 'screen' && width > widthPt && t.endsWith(' ') ? Math.max(widthPt, shape(t.replace(/ +$/, '')).width) : width
      const x = align === 'left' || align === 'justify' ? 0 : align === 'right' ? widthPt - taken : (widthPt - taken) / 2
      return { text: t, d, width, x, ...(pics ? { pics } : {}) }
    }),
  }
}

const SHOWN = 60
/** A text named because letters of it can't be printed: on one line, and of a long one the part with the first of them. */
export function shownText(text: string, fonts: Record<string, ArrayBuffer>): string {
  const chars = graphemes(text.replace(/\s+/g, ' ').trim())
  if (chars.length <= SHOWN) return chars.join('')
  const lost = lettersMissing(text, { primary: fonts.kalam })[0]
  const from = Math.min(Math.max(0, chars.indexOf(lost) - SHOWN / 2), chars.length - SHOWN)
  return `${from ? '…' : ''}${chars.slice(from, from + SHOWN).join('').trim()}${from + SHOWN < chars.length ? '…' : ''}`
}
