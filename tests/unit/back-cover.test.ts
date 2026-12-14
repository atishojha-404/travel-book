import { describe, expect, it } from 'vitest'
import { backBlurb, backElements, backFacts, fillBackCover, isBackElement } from '../../src/core/layout/backCover'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { formatRange, rotatedBounds } from '../../src/core/layout/diary'
import { pageSide } from '../../src/core/layout/spreads'
import { coverHeroId, setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Box, type CrewMember, type DoodleEl, type Element, type Page, type PieceEl } from '../../src/core/model'
import { History } from '../../src/core/ops'
import { applyCrew } from '../../src/core/crew'
import { strokeWidthMm } from '../../src/core/doodle'
import { CREAM, DIARY_INK } from '../../src/core/style'
import { sizeFactor } from '../../src/core/styles'
import { PAGE_PRESETS, safeBox } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>
type PhotoEl = Extract<Element, { type: 'photo' }>

const p2 = (n: number) => String(n).padStart(2, '0')
/** One photo a day over `days` days from 5 November 2024. */
function items(days: number): MediaItem[] {
  return Array.from({ length: days }, (_, i) => ({
    id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-${p2(5 + i)}T10:00:00`,
    camera: 'cam', orientation: 1, width: 4000, height: 3000,
  }))
}
const crew = (...names: string[]): CrewMember[] => names.map((name, i) => ({ id: `m${i}`, name }))
const crewOf = (n: number) => crew(...Array.from({ length: n }, (_, i) => `Member ${i + 1}`))

function built(days = 6, extra: Partial<Book> = {}): Book {
  const its = items(days)
  const b = newBook('Goa 2024', 'Atish')
  return autoLayout({ ...b, ...extra, photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
}
const backOf = (b: Book): Page => b.pages.find((p) => p.kind === 'back')!
const backIndex = (b: Book) => b.pages.findIndex((p) => p.kind === 'back')
const texts = (els: Element[]) => els.filter((e): e is TextEl => e.type === 'text')
const textOf = (els: Element[], t: string) => texts(els).find((e) => e.text === t)
const barcode = (els: Element[]) => els.find((e): e is DoodleEl => e.type === 'doodle' && e.role === 'back-barcode')!
const inside = (b: Box, s: Box) =>
  b.x >= s.x - 1e-6 && b.y >= s.y - 1e-6 && b.x + b.w <= s.x + s.w + 1e-6 && b.y + b.h <= s.y + s.h + 1e-6
/** The back's size scale: the safe box width over 150 mm, between 1 and 1.5. */
const kOf = (s: Box) => Math.min(1.5, Math.max(1, s.w / 150))
const facts = (b: Partial<Book>): Book => ({ ...newBook('T', 'A'), ...b })
const dayPiece = (fields: Record<string, string>): PieceEl =>
  ({ id: `pc-${Math.random()}`, type: 'piece', box: { x: 20, y: 20, w: 70, h: 32 }, rotation: 0, kind: 'day', fields, color: '#000000' })

describe('backBlurb', () => {
  const closing = "Every page is a day we don't want to forget."

  it('spells the days and the crew', () => {
    const b = facts({ dateRange: ['2024-11-02', '2024-11-04'], crew: crewOf(6) })
    expect(formatRange(['2024-11-02', '2024-11-04'])).toBe('2 – 4 November 2024')
    expect(backBlurb(b)).toBe(`Three days, 2 – 4 November 2024. Six friends, one trip. ${closing}`)
  })

  it('uses digits above twelve', () => {
    expect(backBlurb(facts({ dateRange: ['2024-11-01', '2024-11-15'] }))).toBe(`15 days, 1 – 15 November 2024. ${closing}`)
    expect(backBlurb(facts({ crew: crewOf(13) }))).toBe(`13 friends, one trip. ${closing}`)
  })

  it('names a lone traveller, unless the name is blank', () => {
    expect(backBlurb(facts({ crew: crew('James') }))).toBe(`James's trip. ${closing}`)
    expect(backBlurb(facts({ crew: crew('  ') }))).toBe(closing)
  })

  it('is only the closing sentence for an undated book with no crew', () => {
    expect(backBlurb(facts({}))).toBe(closing)
  })

  it('says one day', () => {
    expect(backBlurb(facts({ dateRange: ['2024-11-02', '2024-11-02'] }))).toBe(`One day, 2 November 2024. ${closing}`)
  })
})

describe('backFacts', () => {
  it('lists days, photos, places and km, joined with dots', () => {
    const pieces = [
      ...Array.from({ length: 12 }, (_, i) => dayPiece({ place: `Place ${i}` })),
      dayPiece({ distance: '86 km' }),
    ]
    const b = facts({
      dateRange: ['2024-11-02', '2024-11-04'], picks: Array.from({ length: 248 }, (_, i) => `p${i}`),
      pages: [{ id: 'c', kind: 'content', background: 'lined', elements: pieces }],
    })
    expect(backFacts(b)).toBe('3 days · 248 photos · 12 places · 86 km')
  })

  it('uses the singular for one', () => {
    expect(backFacts(facts({ dateRange: ['2024-11-02', '2024-11-02'], picks: ['p0'] }))).toBe('1 day · 1 photo')
  })

  it('is empty when nothing is known', () => {
    expect(backFacts(facts({}))).toBe('')
  })
})

describe('backElements', () => {
  const b = built(6)
  const side = pageSide(backIndex(b))
  const els = backElements(b, items(6), side)

  it('runs blurb, photos with their tapes, facts, then the closing row', () => {
    const kinds = els.map((e) => {
      if (e.type === 'text') return e.text === backBlurb(b) ? 'blurb' : e.text
      if (e.type === 'photo') return 'photo'
      if (e.type === 'tape') return 'tape'
      return e.type === 'doodle' && e.role === 'back-barcode' ? 'barcode' : e.type
    })
    expect(kinds).toEqual([
      'blurb', 'photo', 'tape', 'photo', 'tape', 'photo', 'tape', backFacts(b), 'Until the next trip', 'barcode', '2024',
      'Made with Travel Book',
    ])
  })

  it('shows three photos, none of them the cover hero, each taped by id', () => {
    const ps = els.filter((e): e is PhotoEl => e.type === 'photo')
    expect(ps).toHaveLength(3)
    expect(ps.map((p) => p.photoId)).not.toContain(coverHeroId(b))
    for (const p of ps) {
      expect(p.role).toBe('back-photo')
      expect(p.caption).toBe('')
      expect(els[els.indexOf(p) + 1].id).toBe(`${p.id}.tape`)
    }
  })

  it('gives every text and bar cream on kraft, in the style\'s fonts', () => {
    for (const t of texts(els)) {
      expect(t.color).toBe(CREAM)
      expect(t.role === 'back-blurb' || t.role === 'back-line').toBe(true)
      expect(t.font).toBe(t.role === 'back-blurb' ? 'kalam' : 'caveat')
    }
    expect(texts(els).find((t) => t.role === 'back-blurb')!.text).toBe(backBlurb(b))
    expect(barcode(els).strokes.every((st) => st.color === CREAM)).toBe(true)
  })

  it('draws a 30k × 12k mm barcode of 28 bars with the year under it, the row ending at the safe box bottom', () => {
    const s = safeBox(b, side)
    const k = kOf(s)
    const bar = barcode(els)
    expect(bar.strokes).toHaveLength(28)
    expect(bar.box.w).toBeCloseTo(30 * k)
    expect(bar.box.h).toBeCloseTo(12 * k)
    expect(bar.box.x + bar.box.w).toBeCloseTo(s.x + s.w)
    const year = textOf(els, '2024')!
    expect(year.box.y).toBeCloseTo(bar.box.y + bar.box.h)
    expect(year.box.y + year.box.h).toBeCloseTo(s.y + s.h)
    expect(textOf(els, 'Until the next trip')!.align).toBe('left')
  })

  it('centres "Until the next trip" and "Made with Travel Book" on the bars', () => {
    const bar = barcode(els).box
    for (const t of ['Until the next trip', 'Made with Travel Book']) {
      const e = textOf(els, t)!
      expect(e.box.h, t).toBeCloseTo(bar.h)
      expect(Math.abs(e.box.y + e.box.h / 2 - (bar.y + bar.h / 2)), t).toBeLessThan(0.01)
    }
  })

  it('makes every bar exactly as long as the barcode box is tall, round caps included', () => {
    const bar = barcode(els)
    const { box } = bar
    for (const st of bar.strokes) {
      const half = strokeWidthMm(bar, st) / 2
      const ys = [st.pts[1], st.pts[3]].map((f) => box.y + f * box.h)
      expect(Math.abs(Math.min(...ys) - half - box.y)).toBeLessThan(0.01)
      expect(Math.abs(Math.max(...ys) + half - (box.y + box.h))).toBeLessThan(0.01)
    }
  })

  it('puts the facts line a gap above the closing row and centres the strip between the blurb and the facts', () => {
    const blurb = texts(els).find((t) => t.role === 'back-blurb')!
    const fl = textOf(els, backFacts(b))!
    const bar = barcode(els).box
    expect(fl.box.y + fl.box.h).toBeCloseTo(bar.y - 4)
    const mid = (blurb.box.y + blurb.box.h + fl.box.y) / 2
    for (const p of els.filter((e): e is PhotoEl => e.type === 'photo')) {
      // The strip is the tape's room (3.5 + 1 mm) over the polaroids; its middle is the space's middle.
      expect(p.box.y + p.box.h / 2 - 4.5 / 2).toBeCloseTo(mid)
    }
  })

  it('makes the same bars for the same title', () => {
    const again = backElements(b, items(6), side)
    expect(barcode(again).strokes).toEqual(barcode(els).strokes)
    const other = backElements({ ...b, title: 'Something else entirely' }, items(6), side)
    expect(barcode(other).strokes).not.toEqual(barcode(els).strokes)
  })

  for (const [preset, { w, h }] of Object.entries(PAGE_PRESETS)) {
    for (const sd of ['left', 'right'] as const) {
      it(`keeps everything inside the safe box on ${preset} (${sd})`, () => {
        const bk = built(6, { trim: { w, h, preset }, crew: crewOf(4) })
        const all = backElements(bk, items(6), sd)
        const s = safeBox(bk, sd)
        expect(all.filter((e) => e.type === 'photo').length).toBeGreaterThan(0)
        for (const e of all) expect(inside(rotatedBounds(e.box, e.rotation), s), `${e.type} ${'text' in e ? e.text : ''}`).toBe(true)
      })
    }
  }

  for (const preset of ['A5', '12in'] as const) {
    it(`scales the sizes with the page on ${preset}`, () => {
      const { w, h } = PAGE_PRESETS[preset]
      const bk = built(6, { trim: { w, h, preset }, crew: crewOf(4) })
      const all = backElements(bk, items(6), 'right')
      const s = safeBox(bk, 'right')
      const k = kOf(s)
      const at = (t: TextEl, base: number) => base * k * sizeFactor(t.role!, t.font)
      const blurb = texts(all).find((t) => t.role === 'back-blurb')!
      expect(blurb.sizePt).toBeCloseTo(at(blurb, 14))
      expect(textOf(all, backFacts(bk))!.sizePt).toBeCloseTo(at(textOf(all, backFacts(bk))!, 12))
      expect(textOf(all, 'Until the next trip')!.sizePt).toBeCloseTo(at(textOf(all, 'Until the next trip')!, 12))
      expect(textOf(all, '2024')!.sizePt).toBeCloseTo(at(textOf(all, '2024')!, 9))
      // On A5 "Made with Travel Book" is dropped: it would overlap "Until the next trip".
      const made = textOf(all, 'Made with Travel Book')
      expect(!!made).toBe(preset === '12in')
      if (made) expect(made.sizePt).toBeCloseTo(at(made, 8))
      expect(barcode(all).box.w).toBeCloseTo(30 * k)
      expect(barcode(all).box.h).toBeCloseTo(12 * k)
      // On A5 the page's height limits the polaroids a little below their 40 mm cap.
      const pw = Math.min(Math.max(40, Math.min(60, 0.22 * s.w)), (s.w - 2 * 4) / 3)
      for (const p of all.filter((e): e is PhotoEl => e.type === 'photo')) {
        expect(p.box.w).toBeLessThanOrEqual(pw + 1e-6)
        if (preset === '12in') expect(p.box.w).toBeCloseTo(pw)
      }
    })
  }

  it('never caps polaroids below 40 mm on a narrow page with room for them', () => {
    const bk = built(6, { trim: { w: 148, h: 300, preset: 'custom' }, crew: crewOf(4) })
    const s = safeBox(bk, 'right')
    expect(0.22 * s.w).toBeLessThan(40)
    const ps = backElements(bk, items(6), 'right').filter((e): e is PhotoEl => e.type === 'photo')
    expect(ps).toHaveLength(3)
    // 40 mm, unless its tilted bounds must fit a third of the strip (as before the sizes scaled).
    for (const p of ps) {
      const r = (Math.abs(p.rotation) * Math.PI) / 180
      expect(p.box.w).toBeCloseTo(Math.min(40, s.w / 3 / (Math.cos(r) + 1.2 * Math.sin(r))))
    }
  })

  it('on a 60 mm square drops the strip and "Made with", keeping the blurb and the closing row', () => {
    const small = built(6, { trim: { w: 60, h: 60, preset: 'custom' }, safe: 5, gutterSafe: 5 })
    const all = backElements(small, items(6), 'left')
    expect(all.some((e) => e.type === 'photo' || e.type === 'tape')).toBe(false)
    expect(texts(all).some((t) => t.role === 'back-blurb')).toBe(true)
    expect(textOf(all, 'Until the next trip')).toBeDefined()
    expect(barcode(all)).toBeDefined()
    expect(textOf(all, 'Made with Travel Book')).toBeUndefined()
    const s = safeBox(small, 'left')
    for (const e of all) expect(inside(rotatedBounds(e.box, e.rotation), s)).toBe(true)
  })

  it('never lets "Made with Travel Book" overlap the left text or the barcode', () => {
    for (let w = 60; w <= 320; w += 10) {
      const bk = built(6, { trim: { w, h: 200, preset: 'custom' } })
      const all = backElements(bk, items(6), 'right')
      const made = textOf(all, 'Made with Travel Book')
      if (!made) continue
      const left = textOf(all, 'Until the next trip')!.box, bar = barcode(all).box
      expect(made.box.x, `${w}`).toBeGreaterThanOrEqual(left.x + left.w)
      expect(made.box.x + made.box.w, `${w}`).toBeLessThanOrEqual(bar.x)
    }
    expect(textOf(backElements(built(6), items(6), 'right'), 'Made with Travel Book')).toBeDefined()
  })

  it('handles an undated book with no crew or pieces whose only photo is the hero', () => {
    const its: MediaItem[] = [{ ...items(1)[0], takenAt: null }]
    const b0 = newBook('Lonely', 'A')
    const bk: Book = autoLayout({ ...b0, photos: [{ id: 'p0', relPath: 'p0.jpg', size: 1, takenAt: null }], picks: ['p0'] }, its)
    const withHero: Book = {
      ...bk, pages: bk.pages.map((p) => (p.kind !== 'cover' ? p
        : { ...p, elements: [...p.elements, { id: 'h', type: 'photo', box: { x: 20, y: 20, w: 50, h: 60 }, rotation: 0, photoId: 'p0', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', role: 'cover-hero' }] })),
    }
    expect(coverHeroId(withHero)).toBe('p0')
    const side = pageSide(backIndex(withHero))
    const all = backElements(withHero, its, side)
    expect(all.some((e) => e.type === 'photo')).toBe(false)
    expect(texts(all).map((t) => t.text)).toEqual([
      "Every page is a day we don't want to forget.", '1 photo', 'Until the next trip', 'Made with Travel Book',
    ])
    for (const t of texts(all)) expect(t.text).not.toMatch(/\b0\b/)
    const s = safeBox(withHero, side)
    for (const e of all) expect(inside(rotatedBounds(e.box, e.rotation), s)).toBe(true)
    expect(barcode(all).box.y + barcode(all).box.h).toBeCloseTo(s.y + s.h)
  })
})

describe('isBackElement', () => {
  it('is true for the back roles and a back photo\'s tape only', () => {
    const els = backElements(built(6), items(6), 'left')
    expect(els.every(isBackElement)).toBe(true)
    const owner: Element[] = [
      { id: 't', type: 'text', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, text: 'hi', font: 'caveat', sizePt: 9, color: '#000000', align: 'left' },
      { id: 'tp', type: 'tape', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, color: '#000000' },
      { id: 'd', type: 'doodle', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, strokes: [] },
    ]
    expect(owner.some(isBackElement)).toBe(false)
  })
})

describe('fillBackCover', () => {
  const sticker: Element = { id: 'own-st', type: 'sticker', stickerId: 'tw:1f3d4', rotation: 5, box: { x: 30, y: 40, w: 18, h: 18 } }
  const note: Element = { id: 'own-tx', type: 'text', box: { x: 30, y: 80, w: 60, h: 10 }, rotation: 0, text: 'Ours', font: 'caveat', sizePt: 14, color: DIARY_INK, align: 'left' }
  const withOwner = (b: Book): Book => ({
    ...b, pages: b.pages.map((p) => (p.kind === 'back' ? { ...p, elements: [...p.elements, sticker, note] } : p)),
  })

  it('replaces only what it made', () => {
    const b0 = withOwner(built(6))
    const old = backOf(b0).elements.filter(isBackElement)
    expect(old.length).toBeGreaterThan(0)
    const b1 = fillBackCover(items(6))(b0)
    const els = backOf(b1).elements
    expect(els.find((e) => e.id === 'own-st')).toEqual(sticker)
    expect(els.find((e) => e.id === 'own-tx')).toEqual(note)
    for (const e of old) expect(els.some((x) => x.id === e.id)).toBe(false)
    expect(els.filter((e) => e.type === 'tape').every((t) => els.some((p) => `${p.id}.tape` === t.id))).toBe(true)
    expect(els.filter((e) => e.type === 'text' && e.role === 'back-blurb')).toHaveLength(1)
    expect(els.filter((e) => e.type === 'doodle' && e.role === 'back-barcode')).toHaveLength(1)
    expect(els.filter((e) => e.type === 'photo')).toHaveLength(3)
    expect(els.filter((e) => e.type === 'tape')).toHaveLength(3)
    expect(els).toHaveLength(old.length + 2)
  })

  it('removes the tape of a removed back photo but keeps tape the owner added', () => {
    const ownTape: Element = { id: 'own-tape', type: 'tape', box: { x: 10, y: 10, w: 20, h: 7 }, rotation: 0, color: '#ffffff' }
    const b0 = built(6)
    const b1 = { ...b0, pages: b0.pages.map((p) => (p.kind === 'back' ? { ...p, elements: [...p.elements, ownTape] } : p)) }
    const els = backOf(fillBackCover(items(6))(b1)).elements
    expect(els.filter((e) => e.type === 'tape')).toHaveLength(4)
    expect(els.find((e) => e.id === 'own-tape')).toEqual(ownTape)
  })

  it('removes a back tape whose photo the owner deleted', () => {
    const b0 = built(6)
    const gone = backOf(b0).elements.find((e) => e.type === 'photo' && e.role === 'back-photo')!
    const b1 = { ...b0, pages: b0.pages.map((p) => (p.kind === 'back' ? { ...p, elements: p.elements.filter((e) => e.id !== gone.id) } : p)) }
    expect(backOf(b1).elements.some((e) => e.id === `${gone.id}.tape`)).toBe(true)
    const els = backOf(fillBackCover(items(6))(b1)).elements
    expect(els.some((e) => e.id === `${gone.id}.tape`)).toBe(false)
    expect(els.filter((e) => e.type === 'photo')).toHaveLength(3)
    expect(els.filter((e) => e.type === 'tape')).toHaveLength(3)
    expect(els.filter((e) => e.type === 'tape').every((t) => els.some((p) => p.type === 'photo' && `${p.id}.tape` === t.id))).toBe(true)
    expect(els.filter((e) => e.type === 'text' && e.role === 'back-blurb')).toHaveLength(1)
    expect(els.filter((e) => e.type === 'doodle' && e.role === 'back-barcode')).toHaveLength(1)
  })

  it('is one undo step', () => {
    const b0 = withOwner(built(6))
    const h = new History(b0)
    h.apply(fillBackCover(items(6)))
    expect(h.current).not.toBe(b0)
    expect(h.undo()).toBe(true)
    expect(h.current).toBe(b0)
    expect(h.canUndo).toBe(false)
  })

  it('returns the same book with no back page', () => {
    const b = { ...built(6) }
    const none = { ...b, pages: b.pages.filter((p) => p.kind !== 'back') }
    expect(fillBackCover(items(6))(none)).toBe(none)
  })
})

describe('autoLayout', () => {
  it('fills the back cover', () => {
    const b = built(6, { crew: crewOf(3) })
    const last = b.pages.at(-1)!
    expect(last.kind).toBe('back')
    const blurb = last.elements.find((e): e is TextEl => e.type === 'text' && e.role === 'back-blurb')
    expect(blurb?.text).toBe(`Six days, 5 – 10 November 2024. Three friends, one trip. Every page is a day we don't want to forget.`)
  })
})

describe('setCoverDesign', () => {
  const ownerText: Element = { id: 'own', type: 'text', box: { x: 30, y: 80, w: 60, h: 10 }, rotation: 0, text: 'Ours', font: 'caveat', sizePt: 14, color: DIARY_INK, align: 'left' }
  const backColours = (b: Book) => {
    const els = backOf(b).elements
    return [
      ...texts(els).filter((t) => t.role === 'back-blurb' || t.role === 'back-line').map((t) => t.color),
      ...barcode(els).strokes.map((st) => st.color),
    ]
  }

  it('turns back text and bars to ink on an illustrated book and back to cream on cloth, leaving owner text alone', () => {
    const b0 = built(6)
    const b1 = { ...b0, pages: b0.pages.map((p) => (p.kind === 'back' ? { ...p, elements: [...p.elements, ownerText] } : p)) }
    expect(new Set(backColours(b1))).toEqual(new Set([CREAM]))
    const ill = setCoverDesign('illustrated')(b1)
    expect(new Set(backColours(ill))).toEqual(new Set([DIARY_INK]))
    expect(backOf(ill).elements.find((e) => e.id === 'own')).toEqual(ownerText)
    const cloth = setCoverDesign('cloth')(ill)
    expect(new Set(backColours(cloth))).toEqual(new Set([CREAM]))
    expect(backOf(cloth).elements.find((e) => e.id === 'own')).toEqual(ownerText)
  })
})

describe('applyCrew', () => {
  const blurbOf = (b: Book) => texts(backOf(b).elements).find((t) => t.role === 'back-blurb')!

  it('rewrites an untouched blurb for the new crew and refits it as a fill would', () => {
    const b0 = built(6)
    const b1 = applyCrew(crewOf(4))(b0)
    const got = blurbOf(b1)
    expect(got.text).toContain('Four friends, one trip.')
    expect(got.id).toBe(blurbOf(b0).id)
    const fresh = texts(backElements(b1, items(6), pageSide(backIndex(b1)))).find((t) => t.role === 'back-blurb')!
    expect(got.box).toEqual(fresh.box)
    expect(got.sizePt).toBeCloseTo(fresh.sizePt)
  })

  it('leaves a hand-edited blurb alone', () => {
    const b0 = built(6)
    const edited = {
      ...b0, pages: b0.pages.map((p) => (p.kind !== 'back' ? p
        : { ...p, elements: p.elements.map((e) => (e.type === 'text' && e.role === 'back-blurb' ? { ...e, text: 'Our week away.' } : e)) })),
    }
    const before = blurbOf(edited)
    expect(blurbOf(applyCrew(crewOf(4))(edited))).toEqual(before)
  })
})
