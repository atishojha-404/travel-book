import { describe, expect, it } from 'vitest'
import { COVER_COLOURS, DEFAULT_COVER_COLOUR, contrast, inkOn, inkOnCloth, isColourDesign, isVeryDark, luminance, patternInk } from '../../src/core/coverColour'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { text } from '../../src/core/layout/diary'
import { applyStyle, setCoverDesign } from '../../src/core/look'
import { newBook, type Book, type CoverChoice, type CoverDesign, type Element, type StyleId, type TextRole } from '../../src/core/model'
import { paperSpec } from '../../src/core/paper'
import { CLOTH_COLOURS, CREAM, blend } from '../../src/core/style'
import { STYLES, backFor, coverChoice, coverPaper, restyleText, roleDefault } from '../../src/core/styles'

const STYLE_IDS = Object.keys(STYLES) as StyleId[]
const COLOUR_DESIGNS = ['plain', 'split', 'framed', 'window', 'collage', 'pattern'] as const
const OLD_DESIGNS = ['kraft', 'cloth', 'photo', 'illustrated'] as const
const HEX = /^#[0-9a-f]{6}$/

/** 16 steps of each channel: 4,096 colours over the whole range. */
const SWEEP: string[] = []
for (let r = 0; r < 16; r++) for (let g = 0; g < 16; g++) for (let b = 0; b < 16; b++) {
  SWEEP.push('#' + [r, g, b].map((v) => (v * 17).toString(16).padStart(2, '0')).join(''))
}

describe('cover colours', () => {
  it('has the 16 ready-made colours, in order', () => {
    expect(Object.entries(COVER_COLOURS)).toEqual([
      ['white', '#ffffff'], ['cream', '#f6efe0'], ['sand', '#e3d3b4'], ['blush', '#efc9c0'], ['butter', '#f3d98b'], ['sage', '#b9c8ab'],
      ['sky', '#b5d3e2'], ['lilac', '#cfc4e0'], ['terracotta', '#a84f32'], ['mustard', '#8a6d29'], ['teal', '#1f6b6b'], ['olive', '#5c6638'],
      ['navy', '#2c3e5c'], ['burgundy', '#6e2a35'], ['forest', '#2f4f3a'], ['charcoal', '#3a3a3c'],
    ])
    expect(DEFAULT_COVER_COLOUR).toBe(COVER_COLOURS.navy)
  })

  it('measures luminance and contrast as WCAG does', () => {
    expect(luminance('#000000')).toBe(0)
    expect(luminance('#ffffff')).toBeCloseTo(1, 10)
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 10)
    expect(contrast('#ffffff', '#767676')).toBeCloseTo(4.54, 2)
    expect(contrast('#767676', '#ffffff')).toBe(contrast('#ffffff', '#767676'))
  })

  it('knows the designs that sit on a colour', () => {
    expect(COLOUR_DESIGNS.map(isColourDesign)).toEqual(COLOUR_DESIGNS.map(() => true))
    expect(OLD_DESIGNS.map(isColourDesign)).toEqual(OLD_DESIGNS.map(() => false))
  })

  it('warns about very dark colours only', () => {
    for (const name of ['charcoal', 'navy', 'burgundy']) expect(isVeryDark(COVER_COLOURS[name]), name).toBe(true)
    for (const name of ['forest', 'olive', 'teal', 'terracotta', 'white']) expect(isVeryDark(COVER_COLOURS[name]), name).toBe(false)
  })
})

describe('inkOn', () => {
  it('takes the better of the style\'s ink and the cream', () => {
    for (const id of STYLE_IDS) {
      expect(inkOn('#ffffff', STYLES[id].ink), id).toBe(STYLES[id].ink)
      expect(inkOn(COVER_COLOURS.navy, STYLES[id].ink), id).toBe(CREAM)
    }
  })

  it('falls back to black or white, whichever contrasts more, on a mid grey', () => {
    // On #7a7a7a white has 4.29:1 and black 4.89:1.
    for (const id of STYLE_IDS) expect(inkOn('#7a7a7a', STYLES[id].ink), id).toBe('#000000')
    expect(inkOn('#757575', '#757575')).toBe('#ffffff')
  })

  it('reaches 4.5:1 on every colour of a sweep, and uses black or white only where it must', () => {
    const bad: string[] = []
    for (const id of STYLE_IDS) {
      const ink = STYLES[id].ink
      for (const base of SWEEP) {
        const best = Math.max(contrast(base, ink), contrast(base, CREAM))
        const got = inkOn(base, ink)
        if (contrast(base, got) < 4.5) bad.push(`${id} ${base} ${got}: too faint`)
        if (best >= 4.5 ? contrast(base, got) !== best : got !== '#000000' && got !== '#ffffff') bad.push(`${id} ${base} ${got}: wrong pick`)
      }
    }
    expect(bad).toEqual([])
  })
})

describe('patternInk', () => {
  it('is the colour blended 14% towards the text where the text allows it', () => {
    expect(patternInk('#ffffff', '#000000')).toBe('#dbdbdb')
    expect(patternInk('#000000', '#ffffff')).toBe('#242424')
  })

  it('keeps the words at 4.5:1 over the pattern, differs from the colour, and goes away from the text only when it must', () => {
    const bad: string[] = []
    let less = 0, away = 0
    for (const id of STYLE_IDS) {
      for (const base of SWEEP) {
        const ink = inkOn(base, STYLES[id].ink)
        const got = patternInk(base, ink)
        if (!HEX.test(got) || got === base) bad.push(`${id} ${base} ${got}: no pattern`)
        if (contrast(got, ink) < 4.5) bad.push(`${id} ${base} ${got}: words too faint`)
        if (contrast(got, ink) > contrast(base, ink)) away++
        else {
          const step = (pct: number) => blend([1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16)) as [number, number, number], pct / 100, base)
          if (got !== step(14)) less++
          // Never so little that it would not show: at least 10%.
          if (![10, 11, 12, 13, 14].some((pct) => step(pct) === got)) bad.push(`${id} ${base} ${got}: too faint a pattern`)
        }
      }
    }
    expect(bad).toEqual([])
    // The sweep reaches all the cases.
    expect(away).toBeGreaterThan(0)
    expect(less).toBeGreaterThan(0)
  })
})

describe('words on a colour design', () => {
  const titleOn = (cover: CoverChoice, style: StyleId = 'diary') => roleDefault(style, cover, 'title', 'cover').color
  const COVER_ROLES: TextRole[] = ['title', 'dates', 'copy-name']
  const BACK_ROLES: TextRole[] = ['back-blurb', 'back-line']

  it('every word the app puts on a cover or back reads on its colour', () => {
    for (const style of STYLE_IDS) for (const design of COLOUR_DESIGNS) for (const color of Object.values(COVER_COLOURS)) {
      for (const [roles, place] of [[COVER_ROLES, 'cover'], [BACK_ROLES, 'back']] as const) for (const role of roles) {
        expect(roleDefault(style, { design, color }, role, place).color).toBe(inkOn(color, STYLES[style].ink))
      }
    }
  })

  it('words inside the book, and words of other roles, keep the style\'s ink', () => {
    const navy: CoverChoice = { design: 'plain', color: COVER_COLOURS.navy }
    expect(roleDefault('diary', navy, 'title', 'inside').color).toBe(STYLES.diary.ink)
    expect(roleDefault('diary', navy, null, 'cover').color).toBe(STYLES.diary.ink)
  })

  it('a colour design with no colour saved is Navy', () => {
    expect(titleOn({ design: 'plain' })).toBe(inkOn(DEFAULT_COVER_COLOUR, STYLES.diary.ink))
  })

  it('the old designs and the six cloth colours keep today\'s colours, given bare or as a choice', () => {
    for (const style of STYLE_IDS) {
      for (const design of OLD_DESIGNS) {
        const want = design === 'illustrated' ? STYLES[style].ink : CREAM
        expect(roleDefault(style, design, 'title', 'cover').color).toBe(want)
        // A colour left over from a colour design means nothing to an old one.
        expect(titleOn({ design, color: '#ffffff' }, style)).toBe(want)
      }
      for (const [name, clothColor] of Object.entries(CLOTH_COLOURS)) {
        expect(titleOn({ design: 'cloth', clothColor }, style), name).toBe(CREAM)
        expect(titleOn({ design: 'cloth', clothColor: clothColor.toUpperCase() }, style), name).toBe(CREAM)
      }
    }
  })

  it('any other cloth colour gets words that read on it', () => {
    expect(titleOn({ design: 'cloth', clothColor: '#ffffff' })).toBe(STYLES.diary.ink)
    expect(titleOn({ design: 'cloth', clothColor: '#101010' })).toBe(CREAM)
  })

  it('on any cloth colour the words read at 4.5:1, and on its weave with the best ink there is', () => {
    const bad: string[] = []
    let dim = 0
    for (const id of STYLE_IDS) for (const base of SWEEP) {
      const weave = blend([0, 0, 0], 0.12, base)
      const worst = (c: string) => Math.min(contrast(c, base), contrast(c, weave))
      const ink = inkOnCloth(base, STYLES[id].ink)
      if (contrast(ink, base) < 4.5) bad.push(`${id} ${base} ${ink}: faint on the cloth`)
      if (worst(ink) >= 4.5) continue
      dim++
      for (const other of [STYLES[id].ink, CREAM, '#000000', '#ffffff']) if (contrast(other, base) >= 4.5 && worst(other) > worst(ink)) bad.push(`${id} ${base}: ${other} reads better than ${ink}`)
    }
    expect(bad).toEqual([])
    expect(dim).toBeGreaterThan(0)
  })

  it('restyleText moves only words still in the app\'s colour', () => {
    const el: Extract<Element, { type: 'text' }> = {
      id: 't', type: 'text', box: { x: 0, y: 0, w: 50, h: 10 }, rotation: 0, text: 'Goa', font: 'caveat', sizePt: 40, color: CREAM, align: 'center', role: 'title',
    }
    const navy = { style: 'diary', cover: { design: 'plain', color: '#2c3e5c' } } as const, white = { style: 'diary', cover: { design: 'plain', color: '#ffffff' } } as const
    expect(restyleText(el, navy, white, 'cover')).toEqual({ ...el, color: STYLES.diary.ink })
    expect(restyleText(restyleText(el, navy, white, 'cover'), white, navy, 'cover')).toEqual(el)
    expect(restyleText({ ...el, color: '#ff0000' }, navy, white, 'cover').color).toBe('#ff0000')
    expect(restyleText(el, { style: 'diary', cover: 'kraft' }, white, 'cover').color).toBe(STYLES.diary.ink)
  })

  it('text made for a book\'s cover reads its colour from the book', () => {
    const book = { ...newBook('Goa', 'Atish'), cover: { design: 'plain' as const, color: '#ffffff' } }
    expect(coverChoice(book)).toBe(book.cover)
    expect(coverChoice(newBook('Goa', 'Atish'))).toEqual({ design: 'kraft' })
    expect(text(book, { x: 0, y: 0, w: 50, h: 10 }, 'Goa', 'title', 40, {}, coverChoice(book)).color).toBe(STYLES.diary.ink)
  })

  it('the paper of a colour design is its colour, flat', () => {
    for (const design of COLOUR_DESIGNS as readonly CoverDesign[]) {
      expect(coverPaper({ design, color: '#b5d3e2' })).toEqual({ background: 'plain', paperColor: '#b5d3e2' })
      expect(backFor({ design })).toEqual({ background: 'plain', paperColor: DEFAULT_COVER_COLOUR })
    }
  })

  it('a book with a new design builds, switches and restyles with every cover word readable', () => {
    const wordsRead = (b: Book) => {
      for (const p of b.pages) if (p.kind === 'cover' || p.kind === 'back') for (const e of p.elements) {
        if (e.type === 'text') expect(contrast(e.color, paperSpec(p, b).base), `${p.kind} ${e.text}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    for (const design of COLOUR_DESIGNS) for (const color of ['#ffffff', '#2c3e5c']) {
      const built = autoLayout({ ...newBook('Goa', 'Atish'), cover: { design, color } }, [])
      expect(built.pages[0].paperColor).toBe(color)
      expect(built.pages.at(-1)!.paperColor).toBe(color)
      wordsRead(built)
      wordsRead(setCoverDesign('kraft')(built))
      wordsRead(setCoverDesign(design)(setCoverDesign('kraft')(built)))
      wordsRead(applyStyle('scrapbook')(built))
    }
  })
})
