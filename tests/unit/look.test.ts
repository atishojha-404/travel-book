import { describe, expect, it } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { autoLayout, rotatedBounds } from '../../src/core/layout/diary'
import { coverHeroId, setCoverDesign, setCoverPhoto } from '../../src/core/look'
import { CLOTH_COLOURS, CREAM, DIARY_INK, PAPER } from '../../src/core/style'
import { safeBox } from '../../src/core/units'

type TextEl = Extract<Element, { type: 'text' }>
type PhotoEl = Extract<Element, { type: 'photo' }>

const p2 = (n: number) => String(n).padStart(2, '0')
function items(n: number): MediaItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-${p2(5 + Math.floor(i / 4))}T${p2(9 + (i % 4))}:00:00`,
    camera: 'cam', orientation: 1, width: 4000, height: 3000,
  }))
}
function laidOut(n = 8, trim?: Book['trim']): Book {
  const its = items(n)
  const b = newBook('Goa 2024', 'Atish')
  return autoLayout({ ...b, trim: trim ?? b.trim, photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
}
const cover = (b: Book): Page => b.pages.find((p) => p.kind === 'cover')!
const back = (b: Book): Page => b.pages.find((p) => p.kind === 'back')!
const role = (b: Book, r: string) => cover(b).elements.find((e) => 'role' in e && e.role === r)
const title = (b: Book) => role(b, 'title') as TextEl
const hero = (b: Book) => role(b, 'cover-hero') as PhotoEl | undefined
const tapes = (b: Book) => cover(b).elements.filter((e) => e.type === 'tape')
const withTitle = (b: Book, patch: Partial<TextEl>): Book => ({
  ...b, pages: b.pages.map((p) => (p.kind !== 'cover' ? p : { ...p, elements: p.elements.map((e) => (e.type === 'text' && e.role === 'title' ? { ...e, ...patch } : e)) })),
})
const inside = (b: { x: number; y: number; w: number; h: number }, s: { x: number; y: number; w: number; h: number }) =>
  b.x >= s.x - 1e-6 && b.y >= s.y - 1e-6 && b.x + b.w <= s.x + s.w + 1e-6 && b.y + b.h <= s.y + s.h + 1e-6

describe('look', () => {
  it('kraft → photo → kraft keeps the hero photo, the title wording and a hand-picked title colour', () => {
    const b0 = withTitle(laidOut(), { text: 'Our Goa trip', color: '#ff0000' })
    const heroId = hero(b0)!.photoId
    expect(coverHeroId(b0)).toBe(heroId)
    expect(tapes(b0)).toHaveLength(1)

    const ph = setCoverDesign('photo')(b0)
    expect(ph.cover?.design).toBe('photo')
    const c = cover(ph)
    expect([c.background, c.bgPhotoId, c.bgFade]).toEqual(['photo', heroId, 0])
    expect(hero(ph)).toBeUndefined()
    expect(tapes(ph)).toHaveLength(0)
    expect(coverHeroId(ph)).toBe(heroId)
    expect(title(ph).text).toBe('Our Goa trip')
    expect(title(ph).color).toBe('#ff0000')
    expect((role(ph, 'dates') as TextEl).color).toBe(CREAM)
    // title and dates sit in the band (top 32% of the trim)
    for (const r of ['title', 'dates']) { const e = role(ph, r)!; expect(e.box.y + e.box.h).toBeLessThanOrEqual(ph.trim.h * 0.32 + 1e-6) }
    expect([back(ph).background, back(ph).paperColor]).toEqual(['plain', CLOTH_COLOURS.charcoal])

    const kr = setCoverDesign('kraft')(ph)
    expect(cover(kr).background).toBe('kraft')
    expect(cover(kr).bgPhotoId).toBeUndefined()
    expect(hero(kr)!.photoId).toBe(heroId)
    expect(hero(kr)!.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect(tapes(kr)).toHaveLength(1)
    expect(title(kr).text).toBe('Our Goa trip')
    expect(title(kr).color).toBe('#ff0000')
    expect(title(kr).box).toEqual(title(b0).box)
    expect(back(kr).background).toBe('kraft')
    expect(back(kr).paperColor).toBeUndefined()
  })

  it('photo design with no hero changes nothing', () => {
    const b = laidOut(0)
    expect(hero(b)).toBeUndefined()
    expect(coverHeroId(b)).toBeNull()
    expect(setCoverDesign('photo')(b)).toBe(b)
  })

  it('the same design and options returns the same book', () => {
    const b = laidOut()
    expect(setCoverDesign('kraft')(b)).toBe(b)
    const cl = setCoverDesign('cloth', { clothColor: CLOTH_COLOURS.navy })(b)
    expect(setCoverDesign('cloth')(cl)).toBe(cl)
    expect(setCoverDesign('cloth', { clothColor: CLOTH_COLOURS.navy })(cl)).toBe(cl)
    const il = setCoverDesign('illustrated', { illustration: 'beach' })(b)
    expect(setCoverDesign('illustrated')(il)).toBe(il)
  })

  it('cloth sets cover and back to cloth in the same colour', () => {
    const b = laidOut()
    const cl = setCoverDesign('cloth')(b)
    expect([cover(cl).background, cover(cl).paperColor]).toEqual(['cloth', CLOTH_COLOURS.charcoal])
    expect([back(cl).background, back(cl).paperColor]).toEqual(['cloth', CLOTH_COLOURS.charcoal])
    expect(hero(cl)!.box.w).toBeLessThanOrEqual(70 + 1e-6)
    expect(title(cl).color).toBe(CREAM)
    expect(title(cl).box.y + title(cl).box.h).toBeLessThan(hero(cl)!.box.y)

    // Only the colour changes: paper follows, nothing moves.
    const navy = setCoverDesign('cloth', { clothColor: CLOTH_COLOURS.navy })(cl)
    expect([cover(navy).paperColor, back(navy).paperColor]).toEqual([CLOTH_COLOURS.navy, CLOTH_COLOURS.navy])
    expect(cover(navy).elements).toBe(cover(cl).elements)
  })

  it('illustrated sets the illustration and makes untouched title ink-coloured', () => {
    const b = laidOut()
    const il = setCoverDesign('illustrated')(b)
    expect(il.cover).toEqual({ design: 'illustrated', illustration: 'mountains' })
    const c = cover(il)
    expect([c.background, c.paperColor, c.illustration]).toEqual(['plain', PAPER, 'mountains'])
    expect([back(il).background, back(il).paperColor]).toEqual(['plain', PAPER])
    expect(title(il).color).toBe(DIARY_INK)
    expect((role(il, 'dates') as TextEl).color).toBe(DIARY_INK)
    expect(title(il).box.y + title(il).box.h).toBeLessThanOrEqual(il.trim.h / 3 + 1e-6)

    const beach = setCoverDesign('illustrated', { illustration: 'beach' })(il)
    expect(cover(beach).illustration).toBe('beach')
    expect(beach.cover?.illustration).toBe('beach')
    expect(cover(beach).elements).toBe(c.elements)

    const kr = setCoverDesign('kraft')(il)
    expect(cover(kr).illustration).toBeUndefined()
    expect(title(kr).color).toBe(CREAM)
  })

  it('user-added stickers on the cover stay where they were', () => {
    const b0 = laidOut()
    const mine: Element = { id: 'mine', type: 'sticker', stickerId: 'tw:1f600', rotation: 7, box: { x: 40, y: 120, w: 20, h: 20 } }
    const b = { ...b0, pages: b0.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: [...p.elements, mine] } : p)) }
    const stickersBefore = cover(b).elements.filter((e) => e.type === 'sticker')
    let cur = b
    for (const d of ['cloth', 'photo', 'illustrated', 'kraft'] as const) {
      cur = setCoverDesign(d)(cur)
      expect(cover(cur).elements.filter((e) => e.type === 'sticker')).toEqual(stickersBefore)
    }
  })

  it('every design keeps the cover inside the safe box on every trim', () => {
    const trims: Book['trim'][] = [{ w: 203.2, h: 203.2, preset: '8in' }, { w: 148, h: 210, preset: 'A5' }, { w: 297, h: 210, preset: 'A4-landscape' }]
    for (const t of trims) {
      const b = laidOut(8, t)
      for (const d of ['cloth', 'photo', 'illustrated', 'kraft'] as const) {
        const out = setCoverDesign(d)(b)
        for (const e of cover(out).elements) expect(inside(rotatedBounds(e.box, e.rotation), safeBox(out, 'right'))).toBe(true)
      }
    }
  })

  it('setCoverPhoto changes the hero, or the background on a photo cover', () => {
    const b = laidOut()
    const h = hero(b)!
    const swapped = setCoverPhoto('p3')(b)
    expect(hero(swapped)!.photoId).toBe('p3')
    expect(hero(swapped)!.id).toBe(h.id)
    expect(hero(swapped)!.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect(setCoverPhoto('nope')(b)).toBe(b)

    const ph = setCoverDesign('photo')(b)
    const ph2 = setCoverPhoto('p5')(ph)
    expect(cover(ph2).bgPhotoId).toBe('p5')
    expect(cover(ph2).bgFade).toBe(0)
    expect(coverHeroId(ph2)).toBe('p5')

    // No hero yet: one is created in the design's spot with its tape.
    const none = { ...b, pages: b.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: p.elements.filter((e) => e.id !== h.id && e.type !== 'tape') } : p)) }
    const made = setCoverPhoto('p2')(none)
    expect(hero(made)!.photoId).toBe('p2')
    expect(tapes(made)).toHaveLength(1)
  })

  it('autoLayout keeps the chosen cover design', () => {
    const b = setCoverDesign('cloth', { clothColor: CLOTH_COLOURS.forest })(laidOut())
    const re = autoLayout(b, items(8))
    expect([cover(re).background, cover(re).paperColor]).toEqual(['cloth', CLOTH_COLOURS.forest])
    expect([back(re).background, back(re).paperColor]).toEqual(['cloth', CLOTH_COLOURS.forest])
    expect(hero(re)!.box.w).toBeLessThanOrEqual(70 + 1e-6)

    const ph = autoLayout(setCoverDesign('photo')(laidOut()), items(8))
    expect([cover(ph).background, cover(ph).bgPhotoId, cover(ph).bgFade]).toEqual(['photo', 'p0', 0])
    expect(hero(ph)).toBeUndefined()

    const il = autoLayout(setCoverDesign('illustrated', { illustration: 'snow' })(laidOut()), items(8))
    expect(cover(il).illustration).toBe('snow')
    expect(title(il).color).toBe(DIARY_INK)
  })

  it('autoLayout with a photo cover and no picks falls back to kraft', () => {
    const ph = setCoverDesign('photo')(laidOut())
    expect(ph.cover?.design).toBe('photo')
    const re = autoLayout({ ...ph, picks: [] }, items(8))
    expect(re.cover).toEqual({ design: 'kraft' })
    expect(cover(re).background).toBe('kraft')
    expect(cover(re).bgPhotoId).toBeUndefined()
    expect(back(re).background).toBe('kraft')
    expect(back(re).paperColor).toBeUndefined()
    expect(title(re).color).toBe(CREAM)
  })
})
