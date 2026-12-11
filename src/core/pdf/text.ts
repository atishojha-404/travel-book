// Text for the PDF: HarfBuzz shapes each run (so Devanagari conjuncts and matras come out right) and
// the glyph outlines become SVG path strings, drawn as vector paths. No font is embedded in the PDF.
// Path units are pt, y down, origin at the left end of the baseline.
import * as hb from 'harfbuzzjs'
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

const num = (v: number) => {
  const r = Math.round(v * 1000) / 1000
  return Object.is(r, -0) ? '0' : String(r)
}

export interface ShapedText { d: string; width: number }

/** Shaped glyph outlines of one line of text as an SVG path (pt, y down, baseline at y = 0). */
export function shapeToPath(text: string, font: ArrayBuffer, sizePt: number, fallback?: ArrayBuffer): ShapedText {
  const parts: string[] = []
  let pen = 0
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

export interface TextLine { text: string; d: string; width: number; x: number }
export interface TextLayout {
  lines: TextLine[]
  /** Line box height (pt). */
  lineHeight: number
  /** From the top of a line box to its baseline (pt), as CSS places it for `primary`. */
  baseline: number
}

const graphemes = (s: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
    : Array.from(s)

/**
 * Word-wraps text to `widthPt` with shaped advances, like the editor's CSS (pre-wrap, overflow-wrap:
 * anywhere): explicit newlines break, words wrap at spaces, a word longer than the line is split.
 */
export function layoutText(
  text: string, fonts: { primary: ArrayBuffer; fallback?: ArrayBuffer }, sizePt: number, widthPt: number,
  align: 'left' | 'center' | 'right', lineHeight = LINE_HEIGHT, wrap = true,
): TextLayout {
  const measure = new Map<string, ShapedText>()
  const shape = (t: string) => {
    let r = measure.get(t)
    if (!r) { r = shapeToPath(t, fonts.primary, sizePt, fonts.fallback); measure.set(t, r) }
    return r
  }
  const fits = (t: string) => shape(t).width <= widthPt + 1e-6
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!wrap) { out.push(para); continue }
    let line = ''
    for (const word of para.split(' ')) {
      const cand = line ? `${line} ${word}` : word
      if (fits(cand)) { line = cand; continue }
      if (line) out.push(line)
      line = ''
      if (fits(word)) { line = word; continue }
      // A word longer than the line: split it between graphemes.
      for (const g of graphemes(word)) {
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
      const { d, width } = shape(t)
      const x = align === 'left' ? 0 : align === 'right' ? widthPt - width : (widthPt - width) / 2
      return { text: t, d, width, x }
    }),
  }
}
