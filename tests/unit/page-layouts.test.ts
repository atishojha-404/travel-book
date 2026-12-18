import { describe, expect, it } from 'vitest'
import { applyLayout, edgeArea, headingBottom, layoutAreaFor, layoutArea, layoutCells, layoutPhotos, layoutsFor, scatterTilt, STRAIGHT, LAYOUT_LABEL, type LayoutId } from '../../src/core/layout/pageLayouts'
import { cellsFor, rotatedBounds } from '../../src/core/layout/diary'
import { pageSide } from '../../src/core/layout/spreads'
import { newBook, type Book, type Box, type Element, type FrameId, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { History } from '../../src/core/ops'
import { bleedBox, safeBox } from '../../src/core/units'

const AREAS: Box[] = [{ x: 10, y: 12, w: 120, h: 180 }, { x: 5, y: 8, w: 200, h: 120 }]
const ids = (n: number) => Array.from({ length: n }, (_, i) => `photo-${i}`)
const COUNTS: Record<LayoutId, number[]> = {
  full: [1], centre: [1], edge: [1], side: [2], stacked: [2], overlap: [2], big2: [3], row3: [3], grid4: [4], big3: [4], grid6: [5, 6], scatter: [1, 2, 3, 4, 5, 6, 7],
}

describe('layoutsFor', () => {
  it('matches the table', () => {
    expect(layoutsFor(0)).toEqual([])
    expect(layoutsFor(1)).toEqual(['full', 'centre', 'edge', 'scatter'])
    expect(layoutsFor(2)).toEqual(['side', 'stacked', 'overlap', 'scatter'])
    expect(layoutsFor(3)).toEqual(['big2', 'row3', 'scatter'])
    expect(layoutsFor(4)).toEqual(['grid4', 'big3', 'scatter'])
    expect(layoutsFor(5)).toEqual(['grid6', 'scatter'])
    expect(layoutsFor(6)).toEqual(['grid6', 'scatter'])
    expect(layoutsFor(7)).toEqual(['scatter'])
  })
  it('has a label for every layout and marks the straight ones', () => {
    for (const id of Object.keys(COUNTS) as LayoutId[]) expect(LAYOUT_LABEL[id]).toBeTruthy()
    expect(LAYOUT_LABEL.edge).toBe('Edge to edge')
    expect([...STRAIGHT].sort()).toEqual(['edge', 'full', 'grid4', 'grid6'])
  })
})

describe('layoutCells', () => {
  for (const area of AREAS) for (const id of Object.keys(COUNTS) as LayoutId[]) for (const n of COUNTS[id]) {
    it(`${id} gives ${n} cells inside the area (${area.w}x${area.h})`, () => {
      const cells = layoutCells(id, area, n, ids(n))
      expect(cells).toHaveLength(n)
      const tol = id === 'scatter' ? 0.02 : 0 // Scattered may overflow by 2%, less than the safe margin
      const ox = area.w * tol + 1e-6, oy = area.h * tol + 1e-6
      for (const { box } of cells) {
        expect(box.x).toBeGreaterThanOrEqual(area.x - ox)
        expect(box.y).toBeGreaterThanOrEqual(area.y - oy)
        expect(box.x + box.w).toBeLessThanOrEqual(area.x + area.w + ox)
        expect(box.y + box.h).toBeLessThanOrEqual(area.y + area.h + oy)
      }
    })
  }
  it('rotates only overlap and scatter', () => {
    const a = AREAS[0]
    expect(layoutCells('overlap', a, 2, ids(2)).map(c => c.rotation)).toEqual([-4, 5])
    expect(layoutCells('scatter', a, 3, ids(3)).every(c => Math.abs(c.rotation ?? 0) >= 3)).toBe(true)
    expect(layoutCells('grid6', a, 6, ids(6)).every(c => c.rotation === undefined)).toBe(true)
  })
  it('big2 equals cellsFor(3)', () => {
    for (const a of AREAS) expect(layoutCells('big2', a, 3, ids(3)).map(c => c.box)).toEqual(cellsFor(3, a))
  })
  it('centre is 70% and centred; full is the area', () => {
    const a = AREAS[0]
    expect(layoutCells('full', a, 1, ids(1))[0].box).toEqual(a)
    const c = layoutCells('centre', a, 1, ids(1))[0].box
    expect(c.w).toBeCloseTo(a.w * 0.7); expect(c.h).toBeCloseTo(a.h * 0.7)
    expect(c.x + c.w / 2).toBeCloseTo(a.x + a.w / 2); expect(c.y + c.h / 2).toBeCloseTo(a.y + a.h / 2)
  })
  it('big3 is a 60% top cell over three equal cells', () => {
    const a = AREAS[0]
    const [top, ...rest] = layoutCells('big3', a, 4, ids(4)).map(c => c.box)
    expect(top.h).toBeCloseTo(a.h * 0.6)
    expect(rest.every(b => Math.abs(b.w - a.w / 3) < 1e-9 && Math.abs(b.y - (a.y + a.h * 0.6)) < 1e-9)).toBe(true)
  })
  it('grid6 is 2x3 on portrait and 3x2 on landscape; 5 uses the first 5 cells', () => {
    const xs = (a: Box) => new Set(layoutCells('grid6', a, 6, ids(6)).map(c => c.box.x)).size
    expect(xs(AREAS[0])).toBe(2)
    expect(xs(AREAS[1])).toBe(3)
    expect(layoutCells('grid6', AREAS[0], 5, ids(5)).map(c => c.box)).toEqual(layoutCells('grid6', AREAS[0], 6, ids(6)).slice(0, 5).map(c => c.box))
  })
  it('scatter is stable for the same ids', () => {
    const a = AREAS[0]
    expect(layoutCells('scatter', a, 5, ids(5))).toEqual(layoutCells('scatter', a, 5, ids(5)))
  })
})

describe('scatterTilt', () => {
  it('is stable, within 3..8 degrees, and has both signs', () => {
    const t = Array.from({ length: 20 }, (_, i) => scatterTilt(`id-${i}`))
    expect(t).toEqual(Array.from({ length: 20 }, (_, i) => scatterTilt(`id-${i}`)))
    for (const x of t) { expect(Math.abs(x)).toBeGreaterThanOrEqual(3); expect(Math.abs(x)).toBeLessThanOrEqual(8) }
    expect(t.some(x => x > 0)).toBe(true); expect(t.some(x => x < 0)).toBe(true)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// applyLayout

type PhotoEl = Extract<Element, { type: 'photo' }>
type TapeEl = Extract<Element, { type: 'tape' }>
const PAGE_ID = 'c1', PAGE_INDEX = 3
const BOOK = newBook('T', 'A')
const S = safeBox(BOOK, pageSide(PAGE_INDEX))

/** Top-centre of a box rotated (degrees) about its centre. */
function topCentre(b: Box, rot: number) {
  const r = (rot * Math.PI) / 180, cx = b.x + b.w / 2, cy = b.y + b.h / 2
  return { x: cx + (b.h / 2) * Math.sin(r), y: cy - (b.h / 2) * Math.cos(r) }
}
const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

function photo(id: string, box: Box, rotation: number, frame: FrameId = 'polaroid', extra: Partial<PhotoEl> = {}): PhotoEl {
  return { id, type: 'photo', box, rotation, photoId: `${id}.jpg`, crop: { x: 0.31, y: 0.07, w: 0.42, h: 0.5 }, frame, caption: `cap ${id}`, ...extra }
}
/** Tape sitting on a photo's rotated top-centre. */
function tapeOn(id: string, p: PhotoEl): TapeEl {
  const t = topCentre(p.box, p.rotation)
  return { id, type: 'tape', box: { x: t.x - 10, y: t.y - 3.5, w: 20, h: 7 }, rotation: p.rotation / 2, color: '#e8c' }
}
const heading: Element = { id: 'head', type: 'text', box: { x: S.x, y: S.y, w: S.w, h: 12 }, rotation: 0, text: 'Day 1', font: 'caveat', sizePt: 26, color: '#333', align: 'left', role: 'day-heading' }

function bookWith(elements: Element[]): Book {
  const pg = (id: string, kind: Page['kind'], els: Element[] = []): Page => ({ id, kind, background: 'lined', elements: els })
  return { ...BOOK, pages: [pg('cover', 'cover'), pg('crew', 'crew'), pg('ded', 'dedication'), pg(PAGE_ID, 'content', elements), pg('back', 'back')] }
}

/** Day heading, three polaroids each with tape, a sticker, a note, a piece and a far tape. */
function fixture(): Book {
  const p1 = photo('p1', { x: 30, y: 30, w: 60, h: 72 }, 3, 'polaroid', { filter: 'sepia' })
  const p2 = photo('p2', { x: 110, y: 40, w: 60, h: 72 }, -4)
  const p3 = photo('p3', { x: 60, y: 120, w: 60, h: 72 }, 2, 'polaroid', { crop: { x: 0, y: 0.2, w: 1, h: 0.6 } })
  return bookWith([
    heading,
    p1, tapeOn('t1', p1),
    p2, tapeOn('t2', p2),
    { id: 'sticker', type: 'sticker', box: { x: 70, y: 90, w: 18, h: 18 }, rotation: 10, stickerId: 'tw:1f3d4' },
    p3, tapeOn('t3', p3),
    { id: 'note', type: 'text', box: { x: 100, y: 150, w: 60, h: 20 }, rotation: -2, text: 'Hello', font: 'kalam', sizePt: 14, color: '#222', align: 'center' },
    { id: 'piece', type: 'piece', box: { x: 20, y: 160, w: 50, h: 25 }, rotation: 1, kind: 'ticket', fields: { place: 'Pokhara' }, color: '#a33' },
    { id: 'tfar', type: 'tape', box: { x: 150, y: 185, w: 20, h: 7 }, rotation: 0, color: '#abc' },
  ])
}
const els = (b: Book) => b.pages[PAGE_INDEX].elements
const byId = (b: Book, id: string) => els(b).find(e => e.id === id)!

describe('layoutPhotos and layoutArea', () => {
  it('lists photos with no role in reading order', () => {
    const b = bookWith([
      photo('c', { x: 10, y: 100, w: 40, h: 40 }, 0),
      photo('b', { x: 100, y: 12, w: 40, h: 40 }, 0),
      photo('a', { x: 10, y: 10, w: 40, h: 40 }, 0), // same row as b (centres 2 mm apart)
      photo('face', { x: 100, y: 100, w: 20, h: 20 }, 0, 'none', { role: 'crew-face' }),
    ])
    expect(layoutPhotos(b.pages[PAGE_INDEX]).map(p => p.id)).toEqual(['a', 'b', 'c'])
  })
  it('starts the area 2 mm below the heading', () => {
    const b = fixture()
    const a = layoutArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)
    expect(a.x).toBe(S.x); expect(a.w).toBe(S.w)
    expect(a.y).toBeCloseTo(S.y + 12 + 2)
    expect(a.y + a.h).toBeCloseTo(S.y + S.h)
  })
  it('keeps clear of the day line and the small map too', () => {
    const heading: Element = { id: 'h', type: 'text', box: { x: S.x, y: S.y, w: S.w - 22, h: 12 }, rotation: 0, text: 'Day 1', font: 'caveat', sizePt: 20, color: '#333', align: 'left', role: 'day-heading' }
    const line: Element = { ...heading, id: 'l', box: { x: S.x, y: S.y + 12, w: S.w - 22, h: 6 }, text: 'Sat 2 Nov 2024', role: 'day-line' }
    const map: Element = { id: 'm', type: 'doodle', box: { x: S.x + S.w - 20, y: S.y, w: 20, h: 20 }, rotation: 0, role: 'day-map', strokes: [] } as unknown as Element
    const b = bookWith([heading, line, map, photo('p', { x: 40, y: 80, w: 40, h: 40 }, 0)])
    expect(headingBottom(b.pages[PAGE_INDEX], S)).toBeCloseTo(S.y + 20)
    expect(layoutArea(b, b.pages[PAGE_INDEX], PAGE_INDEX).y).toBeCloseTo(S.y + 22)
    const alone = bookWith([map])
    expect(headingBottom(alone.pages[PAGE_INDEX], S)).toBeCloseTo(S.y + 20)
  })
  it('starts below a title in the top quarter, and ignores one lower down', () => {
    const title = (id: string, y: number, h: number): Element => ({ id, type: 'text', box: { x: S.x, y, w: S.w, h }, rotation: 0, text: 'Our trip in numbers', font: 'caveat', sizePt: 26, color: '#333', align: 'center', role: 'title' })
    const b = bookWith([title('t', S.y + 10, 15), title('low', S.y + S.h * 0.6, 15), photo('p', { x: 40, y: 80, w: 40, h: 40 }, 0)])
    expect(layoutArea(b, b.pages[PAGE_INDEX], PAGE_INDEX).y).toBeCloseTo(S.y + 27)
    const none = bookWith([photo('p', { x: 40, y: 80, w: 40, h: 40 }, 0)])
    expect(layoutArea(none, none.pages[PAGE_INDEX], PAGE_INDEX)).toEqual(S)
  })
})

describe('applyLayout', () => {
  it('returns the same book for a layout not on offer, a missing page or a non-content page', () => {
    const b = fixture()
    expect(applyLayout(PAGE_ID, 'grid4')(b)).toBe(b)
    expect(applyLayout('nope', 'row3')(b)).toBe(b)
    const cover = { ...b, pages: b.pages.map((p, i) => (i === PAGE_INDEX ? { ...p, kind: 'cover' as const } : p)) }
    expect(applyLayout(PAGE_ID, 'row3')(cover)).toBe(cover)
  })

  it('row3 moves the photos and keeps everything else', () => {
    const b = fixture()
    const n = applyLayout(PAGE_ID, 'row3')(b)
    expect(n).not.toBe(b)
    // ids, order and count unchanged
    expect(els(n).map(e => e.id)).toEqual(els(b).map(e => e.id))
    // photos moved, carrying everything they had
    for (const id of ['p1', 'p2', 'p3']) {
      const before = byId(b, id) as PhotoEl, after = byId(n, id) as PhotoEl
      expect(after.box).not.toEqual(before.box)
      const { box: _b, rotation: _r, ...restB } = before
      const { box: _a, rotation: _s, ...restA } = after
      expect(restA).toEqual(restB) // crop, frame, filter, caption, photoId
    }
    // untouched
    for (const id of ['head', 'sticker', 'note', 'piece', 'tfar']) expect(byId(n, id)).toEqual(byId(b, id))
    // three in a row, left to right in reading order (p1, p2, p3)
    const xs = ['p1', 'p2', 'p3'].map(id => centre(byId(n, id).box).x)
    expect(xs[0]).toBeLessThan(xs[1]); expect(xs[1]).toBeLessThan(xs[2])
  })

  it('re-makes each belonging tape in place at its photo\'s new top-centre', () => {
    const b = fixture()
    const n = applyLayout(PAGE_ID, 'row3')(b)
    for (const [t, p] of [['t1', 'p1'], ['t2', 'p2'], ['t3', 'p3']]) {
      const i = els(b).findIndex(e => e.id === t)
      expect(els(n)[i].id).toBe(t)
      const tape = els(n)[i] as TapeEl, ph = byId(n, p)
      expect(tape.box).not.toEqual((byId(b, t) as TapeEl).box)
      expect(tape.color).toBe((byId(b, t) as TapeEl).color)
      expect(dist(centre(tape.box), topCentre(ph.box, ph.rotation))).toBeLessThan(1e-6)
    }
  })

  it('keeps every photo inside the layout area, below the heading', () => {
    const b = fixture()
    const area = layoutArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)
    expect(area.y).toBeCloseTo(heading.box.y + heading.box.h + 2)
    for (const id of ['row3', 'big2', 'scatter'] as LayoutId[]) {
      const n = applyLayout(PAGE_ID, id)(b)
      for (const p of ['p1', 'p2', 'p3']) {
        const e = byId(n, p), r = rotatedBounds(e.box, e.rotation)
        const tol = id === 'scatter' ? 0.02 : 0 // Scattered may overflow by 2%, less than the safe margin
        expect(r.x).toBeGreaterThanOrEqual(area.x - area.w * tol - 1e-6)
        expect(r.y).toBeGreaterThanOrEqual(area.y - area.h * tol - 1e-6)
        expect(r.x + r.w).toBeLessThanOrEqual(area.x + area.w + area.w * tol + 1e-6)
        expect(r.y + r.h).toBeLessThanOrEqual(area.y + area.h + area.h * tol + 1e-6)
        if (id !== 'scatter') expect(r.y).toBeGreaterThanOrEqual(area.y)
      }
    }
  })

  // Every layout on offer (but Edge to edge) for 1..6 photos, polaroid and border frames: the photos move and keep everything they had,
  // nothing else changes, a polaroid's tape is re-made on its new top edge, and no photo runs off the layout area.
  for (let k = 1; k <= 6; k++) for (const id of layoutsFor(k).filter(l => l !== 'edge')) for (const frame of ['polaroid', 'border'] as FrameId[]) { // Edge to edge has its own tests below
    it(`${id} with ${k} ${frame} photo(s) keeps everything else and stays in the area`, () => {
      const ps = Array.from({ length: k }, (_, i) =>
        photo(`p${i}`, { x: 20 + (i % 3) * 55, y: 40 + Math.floor(i / 3) * 70, w: 20, h: 24 }, 2 - i, frame, { filter: 'sepia' }))
      const b = bookWith([
        heading,
        ...ps.flatMap(p => [p, tapeOn(`t-${p.id}`, p)]),
        { id: 'sticker', type: 'sticker', box: { x: 150, y: 160, w: 18, h: 18 }, rotation: 10, stickerId: 'tw:1f3d4' },
        { id: 'note', type: 'text', box: { x: 100, y: 165, w: 40, h: 12 }, rotation: -2, text: 'Hello', font: 'kalam', sizePt: 14, color: '#222', align: 'center' },
        { id: 'tfar', type: 'tape', box: { x: 20, y: 185, w: 20, h: 7 }, rotation: 0, color: '#abc' },
      ])
      const area = layoutArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)
      const n = applyLayout(PAGE_ID, id)(b)
      // ids and order unchanged; a non-polaroid loses its tape
      const keep = els(b).filter(e => frame === 'polaroid' || !e.id.startsWith('t-'))
      expect(els(n).map(e => e.id)).toEqual(keep.map(e => e.id))
      for (const e of ['head', 'sticker', 'note', 'tfar']) expect(byId(n, e)).toEqual(byId(b, e))
      for (const p of ps) {
        const after = byId(n, p.id) as PhotoEl
        const { box: _b, rotation: _r, ...restB } = p
        const { box: _a, rotation: _s, ...restA } = after
        expect(restA).toEqual(restB) // crop, frame, filter, caption, photoId
        const r = rotatedBounds(after.box, after.rotation)
        const ox = area.w * 0.02 + 1e-6, oy = area.h * 0.02 + 1e-6
        expect(r.x, `${p.id} left`).toBeGreaterThanOrEqual(area.x - ox)
        expect(r.y, `${p.id} top`).toBeGreaterThanOrEqual(area.y - oy)
        expect(r.x + r.w, `${p.id} right`).toBeLessThanOrEqual(area.x + area.w + ox)
        expect(r.y + r.h, `${p.id} bottom`).toBeLessThanOrEqual(area.y + area.h + oy)
        if (frame === 'polaroid') {
          const tape = byId(n, `t-${p.id}`) as TapeEl
          expect(tape.color).toBe('#e8c')
          expect(dist(centre(tape.box), topCentre(after.box, after.rotation))).toBeLessThan(1e-6)
          expect(tape.rotation).toBeCloseTo(after.rotation * 0.5 - Math.sign(after.rotation) * 3)
        }
      }
    })
  }

  it('gives no tape to a polaroid whose tape was deleted', () => {
    const b0 = fixture()
    const b = { ...b0, pages: b0.pages.map((p, i) => (i === PAGE_INDEX ? { ...p, elements: p.elements.filter(e => e.id !== 't2') } : p)) }
    const n = applyLayout(PAGE_ID, 'row3')(b)
    expect(els(n).map(e => e.id)).toEqual(els(b).map(e => e.id))
    const p2 = byId(n, 'p2')
    const tc = topCentre(p2.box, p2.rotation)
    expect(els(n).filter(e => e.type === 'tape').every(t => dist(centre(t.box), tc) > 6)).toBe(true)
  })

  it('fills the cell inset by 2 mm, upright, for a border photo, and removes its tape', () => {
    const p = photo('p', { x: 50, y: 50, w: 60, h: 60 }, 4, 'border')
    const b = bookWith([heading, p, tapeOn('t', p), { id: 'far', type: 'tape', box: { x: 5, y: 190, w: 20, h: 7 }, rotation: 0, color: '#abc' }])
    const area = layoutArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)
    const n = applyLayout(PAGE_ID, 'full')(b)
    const after = byId(n, 'p')
    expect(after.rotation).toBe(0)
    expect(after.box.x).toBeCloseTo(area.x + 2); expect(after.box.y).toBeCloseTo(area.y + 2)
    expect(after.box.w).toBeCloseTo(area.w - 4); expect(after.box.h).toBeCloseTo(area.h - 4)
    // the only change in element count: a non-polaroid loses its tape
    expect(els(n).map(e => e.id)).toEqual(['head', 'p', 'far'])
    expect(byId(n, 'far')).toEqual(byId(b, 'far'))
  })

  it('puts polaroids at rotation 0 in full, grid4 and grid6', () => {
    const many = (k: number) => bookWith([heading, ...Array.from({ length: k }, (_, i) => photo(`q${i}`, { x: 20 + 30 * i, y: 40 + 10 * i, w: 40, h: 48 }, 5))])
    for (const [k, id] of [[1, 'full'], [4, 'grid4'], [5, 'grid6'], [6, 'grid6']] as [number, LayoutId][]) {
      const n = applyLayout(PAGE_ID, id)(many(k))
      expect(els(n).filter(e => e.type === 'photo').every(e => e.rotation === 0)).toBe(true)
    }
    // and tilted otherwise
    const n = applyLayout(PAGE_ID, 'row3')(fixture())
    expect(['p1', 'p2', 'p3'].every(id => byId(n, id).rotation !== 0)).toBe(true)
  })

  it('overlap puts the later-in-array photo lower-right', () => {
    // the later photo starts top-left, so reading order would put it first
    const b = bookWith([heading, photo('early', { x: 100, y: 120, w: 50, h: 60 }, 0), photo('late', { x: 20, y: 30, w: 50, h: 60 }, 0)])
    const n = applyLayout(PAGE_ID, 'overlap')(b)
    const e = centre(byId(n, 'early').box), l = centre(byId(n, 'late').box)
    expect(l.x).toBeGreaterThan(e.x); expect(l.y).toBeGreaterThan(e.y)
    expect(byId(n, 'early').rotation).toBe(-4); expect(byId(n, 'late').rotation).toBe(5)
    expect(els(n).map(x => x.id)).toEqual(['head', 'early', 'late'])
  })

  it('never moves role photos', () => {
    const face = photo('face', { x: 20, y: 30, w: 25, h: 25 }, 0, 'none', { role: 'crew-face' })
    const hero = photo('hero', { x: 120, y: 30, w: 40, h: 48 }, 3, 'polaroid', { role: 'cover-hero' })
    const b = bookWith([heading, face, hero, tapeOn('ht', hero), photo('p', { x: 60, y: 100, w: 40, h: 48 }, 2)])
    expect(layoutsFor(layoutPhotos(b.pages[PAGE_INDEX]).length)).toEqual(['full', 'centre', 'edge', 'scatter'])
    const n = applyLayout(PAGE_ID, 'centre')(b)
    expect(byId(n, 'face')).toEqual(face)
    expect(byId(n, 'hero')).toEqual(hero)
    expect(byId(n, 'ht')).toEqual(byId(b, 'ht'))
    expect(byId(n, 'p').box).not.toEqual(byId(b, 'p').box)
  })

  it('is one undo step', () => {
    const b = fixture()
    const h = new History(b)
    h.apply(applyLayout(PAGE_ID, 'row3'))
    expect(h.current).not.toBe(b)
    expect(h.undo()).toBe(true)
    expect(h.current).toBe(b)
    expect(h.undo()).toBe(false)
  })
})

describe('edge to edge', () => {
  it('edgeArea is the bleed box when there is no heading, on both sides and for A4 and 8in', () => {
    for (const preset of ['A4', '8in']) for (const idx of [0, 1]) {
      const book = { ...newBook('T', preset), pages: [] as Page[] }
      const page: Page = { id: 'p', kind: 'content', background: 'lined', elements: [photo('p', { x: 20, y: 20, w: 40, h: 40 }, 0)] }
      expect(edgeArea(book, page, idx)).toEqual(bleedBox(book))
    }
  })
  it('starts 2 mm below a heading and keeps the other three sides on the bleed line', () => {
    const b = bookWith([{ ...heading, box: { ...heading.box, y: 18, h: 12 } }, photo('p', { x: 20, y: 60, w: 40, h: 40 }, 0)])
    const { bleed, trim } = b
    expect(edgeArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)).toEqual({ x: -bleed, y: 32, w: trim.w + 2 * bleed, h: trim.h + bleed - 32 })
  })
  it('starts 2 mm below a heading even when that is above the safe top', () => {
    const b = bookWith([{ ...heading, box: { ...heading.box, y: S.y - 15, h: 12 } }, photo('p', { x: 20, y: 60, w: 40, h: 40 }, 0)])
    const a = edgeArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)
    expect(a.y).toBeCloseTo(S.y - 1)
    expect(a.y + a.h).toBeCloseTo(b.trim.h + b.bleed)
  })
  it('edgeArea keeps a positive height under a heading taller than the page', () => {
    const b = bookWith([{ ...heading, box: { ...heading.box, y: 10, h: 400 } }, photo('p', { x: 20, y: 60, w: 40, h: 40 }, 0)])
    const a = edgeArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)
    expect(a.h).toBe(1)
    expect(a.y).toBe(412)
  })
  it('layoutAreaFor gives edgeArea for edge and layoutArea otherwise; layoutCells edge is the area', () => {
    const b = fixture(), pg = b.pages[PAGE_INDEX]
    expect(layoutAreaFor('edge', b, pg, PAGE_INDEX)).toEqual(edgeArea(b, pg, PAGE_INDEX))
    expect(layoutAreaFor('full', b, pg, PAGE_INDEX)).toEqual(layoutArea(b, pg, PAGE_INDEX))
    const a = edgeArea(b, pg, PAGE_INDEX)
    expect(layoutCells('edge', a, 1, ['x'])).toEqual([{ box: a }])
  })

  function edgeBook(): Book {
    const p = photo('p', { x: 40, y: 50, w: 60, h: 72 }, 4, 'polaroid', { filter: 'sepia' })
    return bookWith([
      { id: 'note', type: 'text', box: { x: 100, y: 150, w: 60, h: 20 }, rotation: -2, text: 'Hello', font: 'kalam', sizePt: 14, color: '#222', align: 'center' },
      { id: 'sticker', type: 'sticker', box: { x: 70, y: 90, w: 18, h: 18 }, rotation: 10, stickerId: 'tw:1f3d4' },
      p, tapeOn('t', p),
    ])
  }
  it('places the photo on the edge area, frameless, first in the list, tape gone, rest untouched', () => {
    const b = edgeBook()
    const n = applyLayout(PAGE_ID, 'edge')(b)
    const area = edgeArea(b, b.pages[PAGE_INDEX], PAGE_INDEX)
    expect(els(n).map(e => e.id)).toEqual(['p', 'note', 'sticker'])
    const after = byId(n, 'p') as PhotoEl, before = byId(b, 'p') as PhotoEl
    expect(after.box).toEqual(area)
    expect(after.rotation).toBe(0)
    expect(after.frame).toBe('none')
    expect(after.caption).toBe(before.caption); expect(after.filter).toBe(before.filter); expect(after.crop).toEqual(before.crop)
    expect(byId(n, 'note')).toBe(byId(b, 'note')); expect(byId(n, 'sticker')).toBe(byId(b, 'sticker'))
  })
  it('is idempotent', () => {
    const n = applyLayout(PAGE_ID, 'edge')(edgeBook())
    expect(applyLayout(PAGE_ID, 'edge')(n)).toBe(n)
  })
  it('a later full layout works and leaves the frame none', () => {
    const n = applyLayout(PAGE_ID, 'full')(applyLayout(PAGE_ID, 'edge')(edgeBook()))
    expect((byId(n, 'p') as PhotoEl).frame).toBe('none')
    const area = layoutArea(n, n.pages[PAGE_INDEX], PAGE_INDEX)
    expect(byId(n, 'p').box.x).toBeCloseTo(area.x + 2)
  })

  describe('a whole frameless photo on a one-photo page', () => {
    const item = (w: number, h: number): MediaItem => ({ id: 'p.jpg', relPath: 'p.jpg', size: 1, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: w, height: h })
    const whole = { x: 0, y: 0, w: 1, h: 1 }
    const one = (frame: FrameId, crop = whole) => bookWith([photo('p', { x: 50, y: 50, w: 60, h: 60 }, 0, frame, { crop })])
    for (const id of ['full', 'centre'] as const) for (const [w, h] of [[1000, 2000], [4000, 3000]]) {
      it(`${id} fits a ${w}x${h} photo inside the area at its own aspect, crop unchanged`, () => {
        const b = one('none')
        const area = layoutAreaFor(id, b, b.pages[PAGE_INDEX], PAGE_INDEX)
        const after = byId(applyLayout(PAGE_ID, id, [item(w, h)])(b), 'p') as PhotoEl
        expect(after.box.w / after.box.h).toBeCloseTo(w / h)
        expect(after.box.x).toBeGreaterThanOrEqual(area.x - 1e-6); expect(after.box.y).toBeGreaterThanOrEqual(area.y - 1e-6)
        expect(after.box.x + after.box.w).toBeLessThanOrEqual(area.x + area.w + 1e-6)
        expect(after.box.y + after.box.h).toBeLessThanOrEqual(area.y + area.h + 1e-6)
        expect(after.box.x + after.box.w / 2).toBeCloseTo(area.x + area.w / 2); expect(after.box.y + after.box.h / 2).toBeCloseTo(area.y + area.h / 2)
        expect(after.crop).toEqual(whole)
      })
    }
    it('edge to edge still fills the edge area', () => {
      const b = one('none')
      const area = layoutAreaFor('edge', b, b.pages[PAGE_INDEX], PAGE_INDEX)
      expect(byId(applyLayout(PAGE_ID, 'edge', [item(1000, 2000)])(b), 'p').box).toEqual(area)
    })
    it('leaves a polaroid, a cropped photo and an unknown photo as without the sizes', () => {
      for (const [frame, crop] of [['polaroid', whole], ['none', { x: 0.1, y: 0, w: 0.5, h: 1 }]] as const) {
        const b = one(frame, crop)
        expect(byId(applyLayout(PAGE_ID, 'full', [item(1000, 2000)])(b), 'p')).toEqual(byId(applyLayout(PAGE_ID, 'full')(b), 'p'))
      }
      const b = one('none')
      expect(byId(applyLayout(PAGE_ID, 'full', [])(b), 'p')).toEqual(byId(applyLayout(PAGE_ID, 'full')(b), 'p'))
    })
  })
})
