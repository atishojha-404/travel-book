import { describe, expect, it, test } from 'vitest'
import type { Element, StyleId } from '../../src/core/model'
import { CLOTH_COLOURS, CREAM, DIARY_INK, KRAFT, PAPER, PLAIN_PAPER } from '../../src/core/style'
import { fadeInk, FONT_SCALE, STYLES, currentCover, hash, pickTapeColor, placeOf, restyleText, roleDefault } from '../../src/core/styles'

type TextEl = Extract<Element, { type: 'text' }>
const el = (o: Partial<TextEl>): TextEl => ({ id: 't', type: 'text', box: { x: 0, y: 0, w: 10, h: 10 }, rotation: 0, text: 'x', font: 'caveat', sizePt: 20, color: DIARY_INK, align: 'left', ...o })

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

describe('styles', () => {
  it('the table matches the spec', () => {
    const d = STYLES.diary, m = STYLES.minimal, v = STYLES.vintage, s = STYLES.scrapbook
    expect(d.cover).toEqual({ design: 'kraft' })
    expect(d.paper.content).toEqual({ background: 'lined', paperColor: '#f3ead8' })
    expect(d.paper.notes).toEqual(d.paper.content)
    expect(d.paper.crew).toEqual({ background: 'lined', paperColor: '#f3ead8' })
    expect(d.paper.dedication).toEqual(d.paper.crew)
    expect(d.paper.cover).toEqual({ background: 'kraft' })
    expect(d.paper.back).toEqual({ background: 'kraft' })
    expect([d.headingFont, d.bodyFont, d.ink, d.tape, d.stamp]).toEqual(['caveat', 'kalam', '#3b3a36', ['#f4d03f'], ['#b5452f', '#a23b2a']])

    expect(m.cover).toEqual({ design: 'cloth', clothColor: '#3a3a3c' })
    expect(m.paper.content).toEqual({ background: 'plain', paperColor: '#fffdf8' })
    expect(m.paper.crew).toEqual({ background: 'plain', paperColor: '#fffdf8' })
    expect(m.paper.cover).toEqual({ background: 'cloth', paperColor: '#3a3a3c' })
    expect(m.paper.back).toEqual({ background: 'cloth', paperColor: '#3a3a3c' })
    expect([m.headingFont, m.bodyFont, m.ink, m.tape, m.stamp]).toEqual(['playfair', 'nunito', '#222222', ['#d9d9d6'], ['#3a3a3c']])

    expect(v.cover).toEqual({ design: 'kraft' })
    expect(v.paper.content).toEqual({ background: 'map' })
    expect(v.paper.notes).toEqual({ background: 'map' })
    expect(v.paper.crew).toEqual({ background: 'lined', paperColor: '#f3ead8' })
    expect(v.paper.dedication).toEqual(v.paper.crew)
    expect(v.paper.back).toEqual({ background: 'kraft' })
    expect([v.headingFont, v.bodyFont, v.ink, v.tape, v.stamp]).toEqual(['special-elite', 'special-elite', '#5a3e2b', ['#c8a877'], ['#8b2e1f']])

    expect(s.cover).toEqual({ design: 'illustrated', illustration: 'mountains' })
    expect(s.paper.content).toEqual({ background: 'dotted', paperColor: '#f3ead8' })
    expect(s.paper.notes).toEqual(s.paper.content)
    expect(s.paper.crew).toEqual({ background: 'grid', paperColor: '#f3ead8' })
    expect(s.paper.dedication).toEqual(s.paper.crew)
    expect(s.paper.cover).toEqual({ background: 'plain', paperColor: '#f3ead8' })
    expect(s.paper.back).toEqual({ background: 'plain', paperColor: '#f3ead8' })
    expect([s.headingFont, s.bodyFont, s.ink, s.tape, s.stamp]).toEqual(['amatic', 'patrick-hand', '#2b3a67', ['#f4d03f', '#e8798a', '#6cc3b5', '#8fb3e8'], ['#2a8c82']])
  })

  it('caption styles match the table', () => {
    expect(STYLES.diary.caption).toEqual({ font: 'caveat', color: '#2b3a67' })
    expect(STYLES.minimal.caption).toEqual({ font: 'nunito', color: '#222222' })
    expect(STYLES.vintage.caption).toEqual({ font: 'special-elite', color: '#5a3e2b' })
    expect(STYLES.scrapbook.caption).toEqual({ font: 'patrick-hand', color: '#2b3a67' })
  })

  it('FONT_SCALE has the spec values', () => {
    expect(FONT_SCALE).toEqual({ caveat: 1, kalam: 0.85, 'special-elite': 0.8, 'patrick-hand': 0.9, shadows: 0.95, amatic: 1.25, playfair: 0.8, nunito: 0.8 })
  })

  it('currentCover defaults to kraft', () => {
    expect(currentCover({} as never)).toBe('kraft')
    expect(currentCover({ cover: { design: 'cloth' } } as never)).toBe('cloth')
  })

  it("diary defaults reproduce today's generated text", () => {
    expect(roleDefault('diary', 'kraft', 'title', 'cover')).toEqual({ font: 'caveat', color: '#fdf6e3' })
    expect(roleDefault('diary', 'kraft', 'day-heading', 'inside')).toEqual({ font: 'caveat', color: '#3b3a36' })
    expect(roleDefault('diary', 'kraft', 'dedication-note', 'inside').font).toBe('kalam')
    expect(roleDefault('diary', 'kraft', null, 'inside')).toEqual({ font: 'caveat', color: '#3b3a36' })
  })

  it('title on an illustrated cover, or off a cover, uses the ink', () => {
    expect(roleDefault('scrapbook', 'illustrated', 'title', 'cover').color).toBe('#2b3a67')
    expect(roleDefault('diary', 'kraft', 'title', 'inside').color).toBe('#3b3a36')
    expect(roleDefault('diary', 'photo', 'dates', 'cover').color).toBe(CREAM)
    expect(roleDefault('diary', 'cloth', 'dates', 'cover').color).toBe(CREAM)
  })

  it('gives back-cover roles their font and the back its cream', () => {
    expect(roleDefault('diary', 'kraft', 'back-blurb', 'back')).toEqual({ font: STYLES.diary.bodyFont, color: CREAM })
    expect(roleDefault('diary', 'kraft', 'back-line', 'back')).toEqual({ font: STYLES.diary.headingFont, color: CREAM })
    expect(roleDefault('diary', 'illustrated', 'back-line', 'back').color).toBe(STYLES.diary.ink)
    expect(roleDefault('diary', 'kraft', 'back-line', 'inside').color).toBe(STYLES.diary.ink)
    expect(placeOf('back')).toBe('back'); expect(placeOf('cover')).toBe('cover'); expect(placeOf('content')).toBe('inside')
  })

  it('restyleText leaves a hand-picked colour and changes the untouched font', () => {
    const e = el({ role: 'day-heading', color: '#ff0000' })
    const r = restyleText(e, { style: 'diary', cover: 'kraft' }, { style: 'minimal', cover: 'cloth' }, 'inside')
    expect(r.color).toBe('#ff0000')
    expect(r.font).toBe('playfair')
    expect(r.sizePt).toBeCloseTo(20 * 0.8, 5)
  })

  it('restyleText keeps a hand-picked font and returns role-less text unchanged', () => {
    const e = el({ role: 'day-heading', font: 'shadows' })
    const r = restyleText(e, { style: 'diary', cover: 'kraft' }, { style: 'minimal', cover: 'cloth' }, 'inside')
    expect(r.font).toBe('shadows'); expect(r.sizePt).toBe(20); expect(r.color).toBe('#222222')
    const plain = el({})
    expect(restyleText(plain, { style: 'diary', cover: 'kraft' }, { style: 'minimal', cover: 'cloth' }, 'inside')).toBe(plain)
  })

  it('colour compare is case-insensitive', () => {
    const e = el({ role: 'day-heading', color: '#3B3A36' })
    expect(restyleText(e, { style: 'diary', cover: 'kraft' }, { style: 'minimal', cover: 'cloth' }, 'inside').color).toBe('#222222')
  })

  it('diary → scrapbook → diary returns font, colour and sizePt (±0.01)', () => {
    const a = { style: 'diary' as const, cover: 'kraft' as const }, b = { style: 'scrapbook' as const, cover: 'illustrated' as const }
    for (const [role, place] of [['title', 'cover'], ['day-heading', 'inside'], ['dedication-note', 'inside']] as const) {
      const d = roleDefault('diary', 'kraft', role, place)
      const e = el({ role, font: d.font, color: d.color, sizePt: 24 })
      const r = restyleText(restyleText(e, a, b, place), b, a, place)
      expect(r.font).toBe(e.font); expect(r.color).toBe(e.color); expect(Math.abs(r.sizePt - e.sizePt)).toBeLessThan(0.01)
    }
  })

  it('pickTapeColor is stable and drawn from the style', () => {
    expect(pickTapeColor('diary', 'abc')).toBe('#f4d03f')
    expect(pickTapeColor('scrapbook', 'abc')).toBe(pickTapeColor('scrapbook', 'abc'))
    expect(STYLES.scrapbook.tape).toContain(pickTapeColor('scrapbook', 'zzz'))
    expect(hash('abc')).toBe(hash('abc'))
  })

  it('every style ink has contrast ≥ 4.5:1 on every paper base that style uses', () => {
    // 'map' and 'watercolour' have no paperColor: they are checked against PAPER (their base), since the texture itself is pale.
    const base = (b: { background: string; paperColor?: string }) =>
      b.background === 'kraft' ? KRAFT : b.paperColor ?? (b.background === 'plain' ? PLAIN_PAPER : PAPER)
    for (const id of Object.keys(STYLES) as StyleId[]) {
      const s = STYLES[id]
      for (const k of ['content', 'notes', 'crew', 'dedication'] as const) {
        expect(contrast(s.ink, base(s.paper[k])), `${id} ${k}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('cover text CREAM has contrast ≥ 4.5:1 on kraft and every cloth colour', () => {
    expect(Object.keys(CLOTH_COLOURS)).toEqual(['navy', 'forest', 'burgundy', 'mustard', 'charcoal', 'taupe'])
    expect(contrast(CREAM, KRAFT)).toBeGreaterThanOrEqual(4.5)
    for (const [n, c] of Object.entries(CLOTH_COLOURS)) expect(contrast(CREAM, c), n).toBeGreaterThanOrEqual(4.5)
  })
})

describe('writing prompts styling', () => {
  test('fadeInk mixes toward the paper', () => { expect(fadeInk('#000000', '#ffffff', 0.45)).toBe('#737373') })
  test('prompt and prompt-answer take the style body font', () => {
    expect(roleDefault('diary', 'kraft', 'prompt-answer', 'inside').font).toBe('kalam')
    expect(roleDefault('diary', 'kraft', 'prompt', 'inside').font).toBe('kalam')
  })
})
