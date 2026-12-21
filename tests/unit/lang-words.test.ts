import { readdirSync, readFileSync } from 'node:fs'
import * as hb from 'harfbuzzjs'
import { describe, expect, test } from 'vitest'
import { FULL_MONTHS, MONTHS } from '../../src/core/dates'
import { LANGS, WORDS } from '../../src/core/lang'
import { AWARDS, PACKING_LINES } from '../../src/core/layout/specialPages'
import { MOOD, WEATHER } from '../../src/core/pieces'

/** The shape of a value: arrays by length, objects by their keys, strings as 'string'. */
const shape = (v: unknown): unknown =>
  Array.isArray(v) ? `array(${v.length})`
    : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, shape(x)]))
      : typeof v

/** Every string in a value. */
const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : typeof v === 'object' && v !== null ? Object.values(v).flatMap(strings) : []

describe('word lists', () => {
  test('every language has every key, with the same lengths as English', () => {
    for (const lang of LANGS) expect(shape(WORDS[lang])).toEqual(shape(WORDS.en))
    expect(WORDS.en.months).toHaveLength(12)
    expect(WORDS.en.weekdays).toHaveLength(7)
    expect(WORDS.en.numbers).toHaveLength(12)
    expect(WORDS.en.packing).toHaveLength(8)
    expect(WORDS.en.awards).toHaveLength(10)
  })
  test('no word is empty', () => {
    for (const lang of LANGS) for (const s of strings(WORDS[lang])) expect(s.trim()).not.toBe('')
  })
  test("English lists are today's", () => {
    expect(WORDS.en.months).toEqual(FULL_MONTHS)
    expect(WORDS.en.shortMonths).toEqual(MONTHS)
    expect(WORDS.en.packing).toEqual(PACKING_LINES)
    expect(WORDS.en.awards).toEqual(AWARDS)
    expect(WORDS.en.weather).toEqual(Object.fromEntries(WEATHER.map(c => [c.id, c.label])))
    expect(WORDS.en.mood).toEqual(Object.fromEntries(MOOD.map(c => [c.id, c.label])))
  })
  test('weather and mood are keyed by the piece choice ids', () => {
    for (const lang of LANGS) {
      expect(Object.keys(WORDS[lang].weather).sort()).toEqual(WEATHER.map(c => c.id).sort())
      expect(Object.keys(WORDS[lang].mood).sort()).toEqual(MOOD.map(c => c.id).sort())
    }
  })
  test('no joiner characters', () => {
    for (const lang of LANGS) for (const s of strings(WORDS[lang])) expect(s).not.toMatch(/[\u200c\u200d]/)
  })
})

describe('fonts', () => {
  const files = readdirSync('public/fonts').filter(f => f.endsWith('.ttf'))
  const fonts = files.map(f => {
    const b = readFileSync(`public/fonts/${f}`)
    const face = new hb.Face(new hb.Blob(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer))
    return { file: f, font: new hb.Font(face) }
  })
  const isDevanagari = (cp: number) => cp >= 0x0900 && cp <= 0x097f
  const chars = new Set(LANGS.flatMap(lang => strings(WORDS[lang]).flatMap(s => [...s])))

  test('every bundled font is checked', () => {
    expect(files.length).toBeGreaterThanOrEqual(9)
  })
  test('every character of every word list is in every bundled font (Devanagari in Kalam)', () => {
    const missing: string[] = []
    for (const ch of chars) {
      const cp = ch.codePointAt(0)!
      for (const { file, font } of fonts) {
        if (isDevanagari(cp) && !file.startsWith('Kalam')) continue
        if (font.nominalGlyph(cp) === undefined) missing.push(`${file}: ${ch} U+${cp.toString(16).padStart(4, '0')}`)
      }
    }
    expect(missing).toEqual([])
  })
})
