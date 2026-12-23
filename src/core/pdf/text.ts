// Text for the PDF: HarfBuzz shapes each run (so Devanagari conjuncts and matras come out right) and
// the glyph outlines become SVG path strings, drawn as vector paths. No font is embedded in the PDF.
// Path units are pt, y down, origin at the left end of the baseline.
import * as hb from 'harfbuzzjs'
import { graphemes, isEastAsian, isEmoji } from '../graphemes'
import { LINE_HEIGHT } from '../style'

interface HbFont {
  font: hb.Font
  upem: number
  ascender: number // font units, positive
  descender: number // font units, positive
  glyphs: Map<number, hb.SvgPathCommand[]>
}

const fontCache = new WeakMap<ArrayBuffer, HbFont>()

function hbFont(data: ArrayBuffer): HbFont {
  let f = fontCache.get(data)
  if (!f) {
    const face = new hb.Face(new hb.Blob(data))
    const font = new hb.Font(face)
    // Match CSS, which draws a variable font at weight 400 (Nunito's own default is 200).
    const wght = face.getAxisInfos().wght
    if (wght && wght.min <= 400 && wght.max >= 400) font.setVariations([new hb.Variation('wght', 400)])
    const ext = font.hExtents()
    f = { font, upem: face.upem, ascender: ext.ascender, descender: Math.abs(ext.descender), glyphs: new Map() }
    fontCache.set(data, f)
  }
  return f
}

/** Ascent and descent of a font as fractions of the em. */
export function fontMetrics(data: ArrayBuffer): { ascent: number; descent: number } {
  const f = hbFont(data)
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
export function glyphRuns(text: string, primary: ArrayBuffer, fallback?: ArrayBuffer): GlyphRun[] {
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
    const f = hbFont(r.font)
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

/** The fonts of a text: the chosen one, Kalam behind it, and the device's own for the letters both lack (their widths, in em). */
export interface TextFonts { primary: ArrayBuffer; fallback?: ArrayBuffer; device?: { width(text: string): number } }

/** Letters written right to left. */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u
/** Whether a text is only right-to-left words: turned round whole, as HarfBuzz does it, they are in order. */
const ONLY_RTL = /^[\u0590-\u05ff\ufb1d-\ufb4f]([\u0590-\u05ff\ufb1d-\ufb4f ]*[\u0590-\u05ff\ufb1d-\ufb4f])?$/u
export const isRightToLeft = (text: string): boolean => RTL.test(text)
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
  RTL.test(line) && !(ONLY_RTL.test(line) && !graphemes(line).some((g) => lacks(g, primary, fallback)))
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

const num = (v: number) => {
  const r = Math.round(v * 1000) / 1000
  return Object.is(r, -0) ? '0' : String(r)
}

/** Letters of a line that the device draws: from `x` (pt) on, `width` wide. */
export interface DevicePart { text: string; x: number; width: number }
export interface ShapedText { d: string; width: number; /** Only when the device draws some. */ pics?: DevicePart[] }

/**
 * Shaped glyph outlines of one line of text as an SVG path (pt, y down, baseline at y = 0). With `device`, the letters
 * neither font has are left out of it and listed in `pics`; without, they are boxes.
 */
export function shapeToPath(text: string, font: ArrayBuffer, sizePt: number, fallback?: ArrayBuffer, device?: TextFonts['device']): ShapedText {
  const fonts = { primary: font, fallback }
  if (!device || !needsDevice(text, fonts)) return outline(text, font, sizePt, fallback, 0)
  const pics: DevicePart[] = []
  let d = '', pen = 0
  for (const run of splitRuns(text, fonts)) {
    if (run.device) {
      const width = device.width(run.text) * sizePt
      pics.push({ text: run.text, x: pen, width })
      pen += width
    } else {
      const o = outline(run.text, font, sizePt, fallback, pen)
      d += o.d
      pen = o.width
    }
  }
  return { d, width: pen, pics }
}

/** The outlines with the pen starting at `pen`; `width` is where it ends. */
function outline(text: string, font: ArrayBuffer, sizePt: number, fallback: ArrayBuffer | undefined, pen: number): ShapedText {
  const parts: string[] = []
  for (const run of glyphRuns(text, font, fallback)) {
    const f = hbFont(run.font)
    const s = sizePt / f.upem
    for (const g of run.glyphs) {
      let cmds = f.glyphs.get(g.id)
      if (!cmds) { cmds = f.font.glyphToJson(g.id); f.glyphs.set(g.id, cmds) }
      const ox = pen + g.xOffset * s, oy = g.yOffset * s
      for (const c of cmds) {
        const v = c.values
        const pts: string[] = []
        for (let i = 0; i + 1 < v.length; i += 2) pts.push(`${num(ox + v[i] * s)},${num(-(oy + v[i + 1] * s))}`)
        parts.push(c.type + pts.join(' '))
      }
      pen += g.xAdvance * s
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
 * some of also breaks where its script does without spaces.
 */
export function layoutText(
  text: string, fonts: TextFonts, sizePt: number, widthPt: number,
  align: 'left' | 'center' | 'right', lineHeight = LINE_HEIGHT, wrap = true,
): TextLayout {
  const measure = new Map<string, ShapedText>()
  const shape = (t: string) => {
    let r = measure.get(t)
    if (!r) { r = shapeToPath(t, fonts.primary, sizePt, fonts.fallback, fonts.device); measure.set(t, r) }
    return r
  }
  const fits = (t: string) => shape(t).width <= widthPt + 1e-6
  const byScript = fonts.device && needsDevice(text, fonts)
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!wrap) { out.push(para); continue }
    let line = ''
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
  const m = fontMetrics(fonts.primary)
  const baseline = (lh - (m.ascent + m.descent) * sizePt) / 2 + m.ascent * sizePt
  return {
    lineHeight: lh,
    baseline,
    lines: out.map((t) => {
      const { d, width, pics } = shape(t)
      const x = align === 'left' ? 0 : align === 'right' ? widthPt - width : (widthPt - width) / 2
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
