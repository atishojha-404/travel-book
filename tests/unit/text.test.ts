import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { glyphRuns, layoutText, shapeToPath } from '../../src/core/pdf/text'

const font = (f: string) => { const b = readFileSync(`public/fonts/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const kalam = font('Kalam-Regular.ttf')
const caveat = font('Caveat-VariableFont_wght.ttf')

describe('shapeToPath', () => {
  test('shapes the Devanagari conjunct क्ष into one Kalam glyph', () => {
    const a = shapeToPath('क्ष', kalam, 20)
    const b = shapeToPath('क', kalam, 20)
    expect(a.d).not.toEqual(b.d)
    expect(a.width).toBeGreaterThan(0)
    // HarfBuzz turns KA + VIRAMA + SSA into the single KSSA ligature (glyph 437 in Kalam-Regular).
    const runs = glyphRuns('क्ष', kalam)
    expect(runs).toHaveLength(1)
    expect(runs[0].glyphs.map((g) => g.id)).toEqual([437])
    expect(runs[0].glyphs.map((g) => g.cluster)).toEqual([0])
  })

  test('scales advances to the point size (font units → pt)', () => {
    const w20 = shapeToPath('Hello', caveat, 20).width
    const w40 = shapeToPath('Hello', caveat, 40).width
    expect(w40).toBeCloseTo(2 * w20, 6)
    expect(w20).toBeGreaterThan(20) // five glyphs, roughly 0.3–0.5 em each
    expect(w20).toBeLessThan(60)
  })

  test('falls back to Kalam for Devanagari runs inside Caveat text', () => {
    const runs = glyphRuns('Hi नमस्ते!', caveat, kalam)
    expect(runs.map((r) => [r.text, r.font === kalam ? 'kalam' : 'caveat'])).toEqual([
      ['Hi ', 'caveat'], ['नमस्ते', 'kalam'], ['!', 'caveat'],
    ])
    const mixed = shapeToPath('नमस्ते', caveat, 18, kalam)
    const alone = shapeToPath('नमस्ते', kalam, 18)
    expect(mixed.d).toEqual(alone.d)
    expect(mixed.width).toBeCloseTo(alone.width, 6)
  })

  test('draws a path in y-down pt with the baseline at y = 0', () => {
    const { d } = shapeToPath('H', caveat, 100)
    const ys = [...d.matchAll(/[-\d.]+,([-\d.]+)/g)].map((m) => Number(m[1]))
    expect(Math.min(...ys)).toBeLessThan(-40) // cap height above the baseline is negative y
    expect(Math.max(...ys)).toBeLessThan(15) // Caveat strokes dip a little below the baseline
  })
})

describe('layoutText', () => {
  test('wraps words to the box width using shaped advances, honouring alignment', () => {
    const text = 'We walked up the valley for three long days'
    const fonts = { primary: caveat, fallback: kalam }
    const one = layoutText(text, fonts, 20, 10_000, 'left')
    expect(one.lines).toHaveLength(1)
    const width = one.lines[0].width * 0.45
    const left = layoutText(text, fonts, 20, width, 'left')
    expect(left.lines.length).toBeGreaterThan(2)
    for (const l of left.lines) { expect(l.width).toBeLessThanOrEqual(width + 1e-6); expect(l.x).toBe(0) }
    expect(left.lines.map((l) => l.text).join(' ')).toBe(text)
    const right = layoutText(text, fonts, 20, width, 'right')
    for (const l of right.lines) expect(l.x + l.width).toBeCloseTo(width, 6)
    const centre = layoutText(text, fonts, 20, width, 'center')
    for (const l of centre.lines) expect(l.x + l.width / 2).toBeCloseTo(width / 2, 6)
    expect(left.lineHeight).toBeCloseTo(20 * 1.15, 6)
  })

  test('keeps explicit line breaks and splits a word longer than the line', () => {
    const fonts = { primary: caveat, fallback: kalam }
    expect(layoutText('one\ntwo', fonts, 20, 10_000, 'left').lines.map((l) => l.text)).toEqual(['one', 'two'])
    const long = layoutText('Supercalifragilistic', fonts, 20, 40, 'left')
    expect(long.lines.length).toBeGreaterThan(1)
    expect(long.lines.map((l) => l.text).join('')).toBe('Supercalifragilistic')
    for (const l of long.lines) expect(l.width).toBeLessThanOrEqual(40 + 1e-6)
  })
})

describe('bundled fonts', () => {
  const FILES = [
    'Caveat-VariableFont_wght.ttf', 'Kalam-Regular.ttf', 'SpecialElite-Regular.ttf', 'PatrickHand-Regular.ttf',
    'ShadowsIntoLight-Regular.ttf', 'AmaticSC-Bold.ttf', 'PlayfairDisplay-VariableFont_wght.ttf', 'Nunito-VariableFont_wght.ttf',
  ]
  test('every bundled font shapes Latin text to a non-empty path, and Devanagari falls back to Kalam', () => {
    expect(FILES).toHaveLength(8)
    for (const file of FILES) {
      const f = font(file)
      expect(shapeToPath('Hello', f, 12).d, file).not.toBe('')
      if (file === 'Kalam-Regular.ttf') continue
      const runs = glyphRuns('नमस्ते', f, kalam)
      expect(runs.length, file).toBeGreaterThan(0)
      for (const r of runs) expect(r.font === kalam, file).toBe(true)
    }
  })
})

const NUNITO_400_WIDTH = 531.6 // 'Hello world' at 100 pt, wght 400 (the unpinned default, wght 200, gives 513.1)

describe('variable fonts', () => {
  test('are shaped at weight 400, as CSS draws them (Nunito defaults to 200)', () => {
    const nunito = font('Nunito-VariableFont_wght.ttf')
    const playfair = font('PlayfairDisplay-VariableFont_wght.ttf')
    expect(shapeToPath('Hello world', nunito, 100).width).toBeCloseTo(NUNITO_400_WIDTH, 1)
    expect(shapeToPath('Hello world', playfair, 100).width).toBeGreaterThan(0)
  })
})
