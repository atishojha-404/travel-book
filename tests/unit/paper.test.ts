import { readFileSync, readdirSync, statSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { newBook, type Page, type PaperKind } from '../../src/core/model'
import { PAPER_SIZE, ROSE } from '../../scripts/paper-constants'
import { PAGE_PRESETS } from '../../src/core/units'
import { paperSpec } from '../../src/core/paper'
import { ILLUSTRATIONS, ILLUSTRATION_LABEL, illustrationBox } from '../../src/core/illustrations'
import { parseSvg } from '../../src/core/pdf/svg'
import { KRAFT, LINE_ALPHA, LINE_RGB, PAPER, PLAIN_PAPER, blend } from '../../src/core/style'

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

  it('photo, textures, band and illustration', () => {
    expect(paperSpec(pg('photo'), book).photo).toBeNull()
    expect(paperSpec(pg('photo', { bgPhotoId: 'x' }), book).photo).toEqual({ photoId: 'x', fade: 0.35 })
    expect(paperSpec(pg('photo', { bgPhotoId: 'x', bgFade: 0.5 }), book).photo?.fade).toBe(0.5)
    const cover = paperSpec(pg('photo', { kind: 'cover', bgPhotoId: 'x' }), book)
    expect(cover.photo?.fade).toBe(0)
    expect(cover.band).toBe(true)
    expect(paperSpec(pg('photo', { bgPhotoId: 'x' }), book).band).toBe(false)
    expect(paperSpec(pg('map'), book)).toMatchObject({ base: PAPER, texture: 'map' })
    expect(paperSpec(pg('watercolour'), book).texture).toBe('watercolour')
    expect(paperSpec(pg('plain', { illustration: 'beach' }), book).illustration).toBe('beach')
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

  it('an illustration spans the trim width, bottom-aligned, at most two thirds of the trim tall', () => {
    // 3:2 on a square trim: full width, 2/3 tall, flush with the bottom.
    expect(illustrationBox({ w: 210, h: 210 }, 1.5)).toEqual({ x: 0, y: 70, w: 210, h: 140 })
    // Portrait: full width, shorter than 2/3.
    const p = illustrationBox({ w: 150, h: 300 }, 1.5)
    expect(p).toEqual({ x: 0, y: 200, w: 150, h: 100 })
    // Landscape: width-fit would be too tall, so it is 2/3 tall and centred.
    const l = illustrationBox({ w: 300, h: 150 }, 1.5)
    expect(l.h).toBeCloseTo(100, 9)
    expect(l.w).toBeCloseTo(150, 9)
    expect(l.x).toBeCloseTo(75, 9)
    expect(l.y + l.h).toBeCloseTo(150, 9)
  })
})
