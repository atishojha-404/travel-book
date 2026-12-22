import { readFileSync, readdirSync, statSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { newBook, type Page, type PaperKind, type TitlePlace } from '../../src/core/model'
import { contrast, inkOn, patternInk } from '../../src/core/coverColour'
import { withPaper } from '../../src/core/ops'
import { STYLES } from '../../src/core/styles'
import { PAPER_SIZE, ROSE } from '../../scripts/paper-constants'
import { PAGE_PRESETS } from '../../src/core/units'
import { DOT_ALPHA, DOT_DIAMETER_MM, paperSpec } from '../../src/core/paper'
import { ILLUSTRATIONS, ILLUSTRATION_LABEL, illustrationBox } from '../../src/core/illustrations'
import { parseSvg } from '../../src/core/pdf/svg'
import { CREAM, KRAFT, LINE_ALPHA, LINE_RGB, PAPER, PLAIN_PAPER, blend } from '../../src/core/style'

const book = newBook('T', 'A')
const pg = (background: PaperKind, extra: Partial<Page> = {}): Page => ({ id: 'p', kind: 'content', background, elements: [], ...extra })

describe('paper', () => {
  it('lined with no paperColor is exactly today\'s colours', () => {
    const s = paperSpec(pg('lined'), book)
    expect(s.base).toBe('#f3ead8')
    expect(s.pattern).toBe('lines')
    expect(s.ink).toBe(blend(LINE_RGB, LINE_ALPHA, PAPER))
  })

  it('paperColor tints lined/dotted/grid/plain/cloth but not kraft', () => {
    for (const k of ['lined', 'dotted', 'grid', 'plain', 'cloth'] as const) {
      expect(paperSpec(pg(k, { paperColor: '#e6edf5' }), book).base).toBe('#e6edf5')
    }
    expect(paperSpec(pg('kraft', { paperColor: '#e6edf5' }), book).base).toBe(KRAFT)
    expect(paperSpec(pg('plain'), book).base).toBe(PLAIN_PAPER)
    expect(paperSpec(pg('cloth'), book).base).toBe('#3a3a3c')
  })

  it('cloth weave ink is black at 0.12 over the base; dotted and grid use the line ink', () => {
    const c = paperSpec(pg('cloth', { paperColor: '#2c3e5c' }), book)
    expect(c.pattern).toBe('weave')
    expect(c.ink).toBe(blend([0, 0, 0], 0.12, '#2c3e5c'))
    expect(paperSpec(pg('dotted'), book).pattern).toBe('dots')
    expect(paperSpec(pg('grid'), book).pattern).toBe('grid')
    expect(paperSpec(pg('plain'), book).pattern).toBeNull()
  })

  it('dots get their own stronger ink and a 0.9 mm diameter; lines and grid keep the line ink', () => {
    expect(DOT_DIAMETER_MM).toBe(0.9)
    expect(DOT_ALPHA).toBe(0.4)
    expect(paperSpec(pg('dotted'), book).ink).toBe(blend(LINE_RGB, 0.4, PAPER))
    expect(paperSpec(pg('dotted', { paperColor: '#e6edf5' }), book).ink).toBe(blend(LINE_RGB, 0.4, '#e6edf5'))
    expect(paperSpec(pg('grid'), book).ink).toBe(blend(LINE_RGB, LINE_ALPHA, PAPER))
    expect(paperSpec(pg('lined'), book).ink).toBe(blend(LINE_RGB, LINE_ALPHA, PAPER))
  })

  it('a photo cover with no photo falls back to charcoal, so its cream title stays readable', () => {
    expect(paperSpec(pg('photo', { kind: 'cover' }), book)).toMatchObject({ base: '#3a3a3c', photo: null, band: { y: -book.bleed } })
    expect(paperSpec(pg('photo', { kind: 'cover', bgPhotoId: 'x' }), book).base).toBe('#3a3a3c')
    expect(paperSpec(pg('photo'), book).base).toBe(PLAIN_PAPER) // a content page keeps its tint fallback
    expect(paperSpec(pg('photo', { paperColor: '#e6edf5' }), book).base).toBe('#e6edf5')
  })

  it('photo, textures, band and illustration', () => {
    expect(paperSpec(pg('photo'), book).photo).toBeNull()
    expect(paperSpec(pg('photo', { bgPhotoId: 'x' }), book).photo).toEqual({ photoId: 'x', fade: 0.35 })
    expect(paperSpec(pg('photo', { bgPhotoId: 'x', bgFade: 0.5 }), book).photo?.fade).toBe(0.5)
    const cover = paperSpec(pg('photo', { kind: 'cover', bgPhotoId: 'x' }), book)
    expect(cover.photo?.fade).toBe(0)
    expect(cover.band).toEqual({ y: -book.bleed, h: book.bleed + 0.32 * book.trim.h, opacity: 0.35 })
    expect(paperSpec(pg('photo', { bgPhotoId: 'x' }), book).band).toBeNull()
    expect(paperSpec(pg('map'), book)).toMatchObject({ base: PAPER, texture: 'map' })
    expect(paperSpec(pg('watercolour'), book).texture).toBe('watercolour')
    expect(paperSpec(pg('plain', { illustration: 'beach' }), book).illustration).toBe('beach')
  })

  it('the dark band follows the front title, and lies over the foot of a back with a photo design of its own', () => {
    const { trim: { h }, bleed } = book
    const front = (titleAt?: TitlePlace) => paperSpec(pg('photo', { kind: 'cover', bgPhotoId: 'x' }), { ...book, cover: { design: 'photo', ...(titleAt ? { titleAt } : {}) } }).band!
    expect(front()).toEqual({ y: -bleed, h: bleed + 0.32 * h, opacity: 0.35 })
    expect(front('top')).toEqual(front())
    expect(front('middle').y).toBeCloseTo(0.34 * h)
    expect(front('middle').h).toBeCloseTo(0.32 * h)
    expect(front('bottom').y).toBeCloseTo(0.68 * h)
    expect(front('bottom').y + front('bottom').h).toBeCloseTo(h + bleed)

    const back = pg('photo', { kind: 'back', bgPhotoId: 'x' })
    const own = { ...book, backCover: { design: 'photo' as const } }
    const s = paperSpec(back, own)
    expect(s.band!.y).toBeCloseTo(0.55 * h)
    expect(s.band!.y + s.band!.h).toBeCloseTo(h + bleed)
    // Dark enough for the back's small cream words over a white photo.
    const grey = Math.round(255 * (1 - s.band!.opacity)).toString(16).padStart(2, '0')
    expect(contrast(CREAM, `#${grey.repeat(3)}`)).toBeGreaterThanOrEqual(4.5)
    expect(s.photo).toEqual({ photoId: 'x', fade: 0 }) // unfaded, like the front
    expect(s.base).toBe('#3a3a3c') // its light words stay readable without the photo
    // A back given photo paper by hand, and an inside page, are as they were.
    expect(paperSpec(back, book)).toMatchObject({ band: null, base: PLAIN_PAPER, photo: { fade: 0.35 } })
    expect(paperSpec(pg('photo', { bgPhotoId: 'x' }), { ...own, cover: { design: 'photo', titleAt: 'bottom' } }).band).toBeNull()
    expect(paperSpec({ ...back, background: 'plain' }, own).band).toBeNull()
  })

  it('a cover pattern shows on plain paper, in an ink made for the words of the book style', () => {
    const page = pg('plain', { kind: 'cover', paperColor: '#e3d3b4', pattern: 'dots' })
    const s = paperSpec(page, book)
    expect(s).toMatchObject({ base: '#e3d3b4', cover: 'dots', pattern: null, ink: patternInk('#e3d3b4', inkOn('#e3d3b4', STYLES.diary.ink)) })
    const vintage = paperSpec(page, { ...book, theme: 'vintage' })
    expect(vintage.ink).toBe(patternInk('#e3d3b4', inkOn('#e3d3b4', STYLES.vintage.ink)))
    expect(vintage.ink).not.toBe(s.ink)
    expect(paperSpec(pg('plain'), book).cover).toBeNull()
    for (const kind of ['kraft', 'cloth', 'lined', 'photo'] as const) expect(paperSpec({ ...page, background: kind }, book).cover).toBeNull()
  })

  it('changing the paper leaves the pattern on the page, as it does the illustration', () => {
    const page = pg('plain', { kind: 'cover', paperColor: '#e3d3b4', pattern: 'dots', illustration: 'beach' })
    expect(withPaper(page, { background: 'plain', paperColor: '#ffffff' })).toEqual({ ...page, paperColor: '#ffffff' })
    expect(withPaper(page, { background: 'kraft' })).toMatchObject({ background: 'kraft', pattern: 'dots', illustration: 'beach' })
  })

  it('texture files exist, are 2400x2400 JPEG and under 600 KB', async () => {
    for (const name of ['watercolour', 'map']) {
      const file = `public/papers/${name}.jpg`
      expect(statSync(file).size).toBeLessThan(600 * 1024)
      const meta = await sharp(file).metadata()
      expect(meta).toMatchObject({ format: 'jpeg', width: PAPER_SIZE, height: PAPER_SIZE })
    }
  })

  it('the compass rose stays inside the cover-fit crop of every page preset (bleed box)', () => {
    for (const [name, { w, h }] of Object.entries(PAGE_PRESETS)) {
      const bw = w + 2 * 3, bh = h + 2 * 3 // default bleed
      const visX = Math.min(1, bh / bw), visY = Math.min(1, bw / bh) // fraction of the square master kept
      const [x0, x1] = [(1 - visX) / 2, (1 + visX) / 2], [y0, y1] = [(1 - visY) / 2, (1 + visY) / 2]
      expect(ROSE.cx - ROSE.r, name).toBeGreaterThanOrEqual(x0)
      expect(ROSE.cx + ROSE.r, name).toBeLessThanOrEqual(x1)
      expect(ROSE.cy - ROSE.r, name).toBeGreaterThanOrEqual(y0)
      expect(ROSE.cy + ROSE.r, name).toBeLessThanOrEqual(y1)
    }
  })

  it('every illustration parses with parseSvg into at least 10 shapes', () => {
    expect([...ILLUSTRATIONS]).toEqual(['mountains', 'beach', 'city', 'forest', 'desert', 'snow'])
    expect(readdirSync('public/illustrations').filter((f) => f.endsWith('.svg')).sort()).toEqual(ILLUSTRATIONS.map((id) => `${id}.svg`).sort())
    for (const id of ILLUSTRATIONS) {
      expect(ILLUSTRATION_LABEL[id]).toBeTruthy()
      const svg = parseSvg(readFileSync(`public/illustrations/${id}.svg`, 'utf8'))
      expect(svg, id).not.toBeNull()
      expect(svg!.shapes.length, id).toBeGreaterThanOrEqual(10)
      const [, , vw, vh] = svg!.viewBox
      expect(vw / vh, id).toBeCloseTo(1.5, 6)
    }
  })

  it('an illustration spans the bleed-box width on the bleed bottom, at most two thirds of the trim tall', () => {
    const close = (b: { x: number; y: number; w: number; h: number }, e: typeof b) => {
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(b[k], k).toBeCloseTo(e[k], 9)
    }
    // No bleed: 3:2 on a square trim is full width and exactly 2/3 tall, flush with the bottom.
    close(illustrationBox({ w: 210, h: 210 }, 0, 1.5), { x: 0, y: 70, w: 210, h: 140 })
    // Square trim, 3 mm bleed: the bleed width (216) would be 144 tall > 140, so 140 tall, 210 wide, centred.
    close(illustrationBox({ w: 210, h: 210 }, 3, 1.5), { x: 0, y: 73, w: 210, h: 140 })
    // Portrait: the full bleed width (156), 104 tall, on the bleed bottom (303).
    close(illustrationBox({ w: 150, h: 300 }, 3, 1.5), { x: -3, y: 199, w: 156, h: 104 })
    // Landscape: capped at 2/3 of the trim height (100), centred in the bleed box, on the bleed bottom.
    close(illustrationBox({ w: 300, h: 150 }, 3, 1.5), { x: 75, y: 53, w: 150, h: 100 })
  })
})
