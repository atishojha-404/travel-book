import { describe, expect, it } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { rotatedBounds } from '../../src/core/layout/diary'
import { routeMapPage } from '../../src/core/layout/routeMap'
import { applyStyle, coverHeroId, setCoverDesign, setCoverPhoto } from '../../src/core/look'
import { History, deletePage, insertPageAfter, setPagePaper, setPaperForKind, updateElement } from '../../src/core/ops'
import { CLOTH_COLOURS, CREAM, CREW_STAMP_RED, DIARY_INK, INK_BLUE, PAPER, PAPER_TINTS, PLAIN_PAPER, STAMP_RED } from '../../src/core/style'
import { FONT_SCALE, STYLES } from '../../src/core/styles'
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
  it('kraft → cloth keeps the hero\'s frame and filter', () => {
    const b0 = laidOut()
    const h = hero(b0)!
    const b1 = updateElement(cover(b0).id, h.id, { frame: 'round', filter: 'sepia' })(b0)
    const b2 = setCoverDesign('cloth')(b1)
    expect([hero(b2)!.frame, hero(b2)!.filter]).toEqual(['round', 'sepia'])
  })

  it('going through the photo cover gives the frame of the design again, and brings the filter back', () => {
    const b0 = laidOut()
    const b1 = updateElement(cover(b0).id, hero(b0)!.id, { frame: 'round', filter: 'sepia' })(b0)
    const b2 = setCoverDesign('kraft')(setCoverDesign('photo')(b1))
    expect(hero(b2)!.frame).toBe('polaroid')
    expect(hero(b2)!.filter).toBe('sepia')
  })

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
    expect(il.cover).toEqual({ design: 'illustrated', illustration: 'mountains', placedIds: ['p0'] })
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

  it('setCoverPhoto drops brighten from the hero but keeps its filter; the same photo changes nothing', () => {
    const b = laidOut()
    const h = hero(b)!
    const lit = { ...b, pages: b.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: p.elements.map((e) => (e.id === h.id ? { ...e, brighten: true as const, filter: 'warm' as const } : e)) } : p)) }
    const swapped = setCoverPhoto('p3')(lit)
    expect(hero(swapped)!.photoId).toBe('p3')
    expect('brighten' in hero(swapped)!).toBe(false)
    expect(hero(swapped)!.filter).toBe('warm')
    expect(setCoverPhoto(h.photoId)(lit)).toBe(lit)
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

  describe('applyStyle', () => {
    const texts = (b: Book) => b.pages.flatMap((p) => p.elements.filter((e): e is TextEl => e.type === 'text').map((e) => ({ page: p.kind, e })))
    const byRole = (b: Book, r: string) => texts(b).filter((t) => t.e.role === r).map((t) => t.e)
    const of = <T extends Element['type']>(b: Book, type: T) => b.pages.flatMap((p) => p.elements.filter((e): e is Extract<Element, { type: T }> => e.type === type).map((e) => ({ page: p.kind, e })))
    const paper = (p: Page) => ({ background: p.background, paperColor: p.paperColor, bgPhotoId: p.bgPhotoId, bgFade: p.bgFade })
    const onPage = (b: Book, pageId: string, el: Element): Book => ({ ...b, pages: b.pages.map((p) => (p.id === pageId ? { ...p, elements: [...p.elements, el] } : p)) })
    const withEl = (b: Book, id: string, patch: Partial<Element>): Book =>
      ({ ...b, pages: b.pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.id === id ? { ...e, ...patch } as Element : e)) })) })
    const stamp = (id: string, color: string): Element => ({ id, type: 'stamp', box: { x: 20, y: 20, w: 30, h: 12 }, rotation: 0, lines: ['HI'], color })
    const tape = (id: string, color: string): Element => ({ id, type: 'tape', box: { x: 30, y: 30, w: 30, h: 7 }, rotation: 0, color })
    const userText = (id: string): Element => ({ id, type: 'text', box: { x: 20, y: 60, w: 60, h: 12 }, rotation: 0, text: 'Mine', font: 'caveat', sizePt: 22, color: INK_BLUE, align: 'center' })

    const bodyText = (id: string, font: TextEl['font']): Element => ({ id, type: 'text', box: { x: 20, y: 80, w: 60, h: 10 }, rotation: 0, text: '– Camera', font, sizePt: 12, color: DIARY_INK, align: 'left', role: 'body' })

    it("applyStyle('minimal') moves an untouched body text to the new body font and ink", () => {
      const b = laidOut()
      const pid = b.pages.find((p) => p.kind === 'content')!.id
      const m = applyStyle('minimal')(onPage(b, pid, bodyText('bt', 'kalam')))
      const [t] = byRole(m, 'body')
      expect(t).toMatchObject({ font: 'nunito', color: '#222222' })
      expect(t.sizePt).toBeCloseTo(12 * FONT_SCALE.nunito / FONT_SCALE.kalam, 6)
    })

    it('keeps a body text whose font was changed by hand', () => {
      const b = laidOut()
      const pid = b.pages.find((p) => p.kind === 'content')!.id
      const m = applyStyle('minimal')(onPage(b, pid, bodyText('bt', 'amatic')))
      expect(byRole(m, 'body')[0]).toMatchObject({ font: 'amatic', sizePt: 12, color: '#222222' })
    })

    it("applyStyle('minimal') restyles generated text, papers, tape and the cover in one new Book", () => {
      const content = (b: Book) => b.pages.find((p) => p.kind === 'content')!
      const b = laidOut()
      const withStamp = onPage(b, content(b).id, stamp('s1', STAMP_RED))
      const h = new History(withStamp)
      h.apply(applyStyle('minimal'))
      const m = h.current
      expect(m).not.toBe(withStamp)
      expect(m.theme).toBe('minimal')
      expect(m.cover).toEqual({ design: 'cloth', clothColor: CLOTH_COLOURS.charcoal, placedIds: ['p0'] })
      expect([cover(m).background, cover(m).paperColor]).toEqual(['cloth', CLOTH_COLOURS.charcoal])
      expect([back(m).background, back(m).paperColor]).toEqual(['cloth', CLOTH_COLOURS.charcoal])
      for (const p of m.pages.filter((p) => p.kind !== 'cover' && p.kind !== 'back')) expect(paper(p), p.kind).toEqual({ background: 'plain', paperColor: undefined, bgPhotoId: undefined, bgFade: undefined })
      // plain's default base is PLAIN_PAPER, so the colour is left implicit
      expect(STYLES.minimal.paper.content.paperColor).toBe(PLAIN_PAPER)

      const k = FONT_SCALE.playfair / FONT_SCALE.caveat
      expect(title(m)).toMatchObject({ font: 'playfair', color: CREAM })
      expect(title(m).sizePt).toBeCloseTo(title(b).sizePt * k, 6)
      expect(role(m, 'dates')).toMatchObject({ font: 'playfair', color: CREAM })
      for (const r of ['day-heading', 'crew-name', 'crew-nickname', 'dedication-name', 'dedication-signature']) {
        const before = byRole(withStamp, r), after = byRole(m, r)
        expect(after.length, r).toBe(before.length)
        after.forEach((e, i) => { expect(e, r).toMatchObject({ font: 'playfair', color: '#222222' }); expect(e.sizePt).toBeCloseTo(before[i].sizePt * k, 6) })
      }
      expect(byRole(m, 'day-heading').length).toBeGreaterThan(0)
      for (const { e } of of(m, 'tape')) expect(e.color).toBe('#d9d9d6')
      for (const { e } of of(m, 'stamp')) expect(e.color).toBe(CLOTH_COLOURS.charcoal)
      expect(hero(m)!.photoId).toBe(hero(b)!.photoId)

      // One undo step brings the whole book back.
      expect(h.undo()).toBe(true)
      expect(h.current).toBe(withStamp)
      expect(h.canUndo).toBe(false)
    })

    it('untouched cover text ends at the new (style, cover) defaults; hand-changed properties stay', () => {
      const b = withTitle(laidOut(), { color: '#ff0000' })
      const s = applyStyle('scrapbook')(b)
      expect(s.cover).toEqual({ design: 'illustrated', illustration: 'mountains', placedIds: ['p0'] })
      expect(cover(s).illustration).toBe('mountains')
      // title: font follows the style, hand-picked colour stays
      expect(title(s)).toMatchObject({ font: 'amatic', color: '#ff0000' })
      // dates untouched: amatic, and ink (not cream) on the illustrated cover
      expect(role(s, 'dates')).toMatchObject({ font: 'amatic', color: INK_BLUE })
      // a hand-changed font stays, the untouched colour moves
      const b2 = withTitle(laidOut(), { font: 'kalam' })
      const s2 = applyStyle('scrapbook')(b2)
      expect(title(s2)).toMatchObject({ font: 'kalam', color: INK_BLUE, sizePt: title(b2).sizePt })
      // kraft → kraft: only the font changes, title stays cream
      const v = applyStyle('vintage')(laidOut())
      expect(title(v)).toMatchObject({ font: 'special-elite', color: CREAM })
    })

    it("moves an illustrated back's ink bars to the new ink and keeps a kraft back's cream bars cream", () => {
      const bars = (b: Book) => new Set(of(b, 'doodle').filter((d) => d.e.role === 'back-barcode').flatMap((d) => d.e.strokes.map((st) => st.color)))
      const ill = setCoverDesign('illustrated')(laidOut())
      expect(bars(ill)).toEqual(new Set([DIARY_INK]))
      expect(bars(applyStyle('scrapbook')(ill))).toEqual(new Set([INK_BLUE]))
      const kraft = laidOut()
      expect(bars(kraft)).toEqual(new Set([CREAM]))
      expect(bars(applyStyle('vintage')(kraft))).toEqual(new Set([CREAM]))
      expect(bars(applyStyle('minimal')(kraft))).toEqual(new Set([CREAM]))
    })

    it('hand-set paper, user text and a hand-picked tape colour survive applyStyle', () => {
      let b = laidOut()
      const contents = b.pages.filter((p) => p.kind === 'content')
      b = setPagePaper(contents[0].id, { background: 'dotted', paperColor: PAPER_TINTS.blush })(b)
      b = setPaperForKind('notes', { background: 'grid', paperColor: PAPER_TINTS.green })(b)
      b = onPage(b, contents[1].id, userText('u1'))
      b = onPage(b, contents[1].id, tape('t1', '#ff00ff'))
      b = onPage(b, contents[1].id, stamp('s1', '#123456'))
      const dh = byRole(b, 'day-heading')[0]
      b = withEl(b, dh.id, { color: '#00aa00' })

      const v = applyStyle('vintage')(b)
      const pg = (id: string) => v.pages.find((p) => p.id === id)!
      expect(paper(pg(contents[0].id))).toEqual({ background: 'dotted', paperColor: PAPER_TINTS.blush, bgPhotoId: undefined, bgFade: undefined })
      for (const p of v.pages.filter((p) => p.kind === 'notes')) expect([p.background, p.paperColor]).toEqual(['grid', PAPER_TINTS.green])
      // untouched content pages get the old map; crew and dedication stay lined (vintage's crew paper)
      expect(paper(pg(contents[1].id))).toEqual({ background: 'map', paperColor: undefined, bgPhotoId: undefined, bgFade: undefined })
      for (const k of ['crew', 'dedication']) { const p = v.pages.find((p) => p.kind === k)!; expect([p.background, p.paperColor], k).toEqual(['lined', undefined]) }

      const find = (id: string) => v.pages.flatMap((p) => p.elements).find((e) => e.id === id)!
      expect(find('u1')).toEqual(userText('u1'))
      expect(find('t1')).toEqual(tape('t1', '#ff00ff'))
      expect(find('s1')).toEqual(stamp('s1', '#123456'))
      expect(find(dh.id)).toMatchObject({ font: 'special-elite', color: '#00aa00' })
      // generated tape moves to the vintage tan
      expect(of(v, 'tape').filter((t) => t.e.id !== 't1').every((t) => t.e.color === '#c8a877')).toBe(true)
    })

    it('stamps: the crew stamp gets the last colour of the new style, others the first', () => {
      const b0 = laidOut()
      const content = b0.pages.find((p) => p.kind === 'content')!
      const b = onPage(b0, content.id, stamp('s1', STAMP_RED))
      const stampOn = (x: Book, kind: string) => of(x, 'stamp').find((s) => s.page === kind)!.e.color
      expect(stampOn(b, 'crew')).toBe(CREW_STAMP_RED)
      const s = applyStyle('scrapbook')(b)
      expect([stampOn(s, 'crew'), stampOn(s, 'content')]).toEqual(['#2a8c82', '#2a8c82'])
      const d = applyStyle('diary')(s)
      expect([stampOn(d, 'crew'), stampOn(d, 'content')]).toEqual([CREW_STAMP_RED, STAMP_RED])
    })

    it('pieces: an accent still at the old default moves; a hand-picked one stays', () => {
      const b0 = laidOut()
      const content = b0.pages.find((p) => p.kind === 'content')!
      const piece = (id: string, color: string): Element => ({ id, type: 'piece', box: { x: 20, y: 20, w: 70, h: 32 }, rotation: 0, kind: 'ticket', fields: {}, color })
      const b = onPage(onPage(b0, content.id, piece('a', STYLES.diary.stamp[0])), content.id, piece('b', '#123456'))
      const m = applyStyle('minimal')(b)
      const get = (x: Book, id: string) => x.pages.flatMap((p) => p.elements).find((e) => e.id === id)!
      expect((get(m, 'a') as { color: string }).color).toBe(STYLES.minimal.stamp[0])
      expect(get(m, 'b')).toEqual(piece('b', '#123456'))
    })

    it('diary → scrapbook → diary round trip', () => {
      let b = laidOut()
      const contents = b.pages.filter((p) => p.kind === 'content')
      b = setPagePaper(contents[0].id, { background: 'grid', paperColor: PAPER_TINTS.blue })(b)
      b = onPage(b, contents[1].id, userText('u1'))
      b = onPage(b, contents[1].id, tape('t1', '#ff00ff'))
      b = withTitle(b, { color: '#ff0000' })
      const dh = byRole(b, 'day-heading')[1]
      b = withEl(b, dh.id, { font: 'nunito' })

      const s = applyStyle('scrapbook')(b)
      expect(s.theme).toBe('scrapbook')
      const d = applyStyle('diary')(s)
      expect(d.theme).toBe('diary')
      expect(d.cover).toEqual({ design: 'kraft', placedIds: ['p0'] })

      const sizes = (x: Book) => x.pages.flatMap((p) => p.elements.map((e) => (e.type === 'text' ? e.sizePt : 0)))
      const noSize = (x: Book) => x.pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.type === 'text' ? { ...e, sizePt: 0 } : e)) }))
      expect(noSize(d)).toEqual(noSize(b))
      const [sb, sd] = [sizes(b), sizes(d)]
      expect(sd.length).toBe(sb.length)
      sd.forEach((v, i) => expect(Math.abs(v - sb[i])).toBeLessThan(0.01))
      // hand-edited text really went through scrapbook unchanged
      const sh = s.pages.flatMap((p) => p.elements).find((e) => e.id === dh.id) as TextEl
      expect(sh.font).toBe('nunito')
    })

    it('in a scrapbook book, adding a page pads with dotted notes pages, and applyStyle(\'minimal\') then turns them plain white', () => {
      const sb = applyStyle('scrapbook')(laidOut())
      const notesOf = (x: Book) => x.pages.filter((p) => p.kind === 'notes')
      const before = new Set(notesOf(sb).map((p) => p.id))
      const lastContent = sb.pages.map((p) => p.kind).lastIndexOf('content')
      const added = insertPageAfter(lastContent)(sb)
      const fresh = notesOf(added).filter((p) => !before.has(p.id))
      expect(fresh.length).toBeGreaterThan(0)
      for (const p of notesOf(added)) expect(paper(p)).toEqual({ background: 'dotted', paperColor: undefined, bgPhotoId: undefined, bgFade: undefined })
      const m = applyStyle('minimal')(added)
      for (const p of notesOf(m)) expect([p.background, p.paperColor]).toEqual(['plain', undefined])
      // deleting a page pads the same way
      const newPage = added.pages[lastContent + 1]
      const del = deletePage(newPage.id)(insertPageAfter(lastContent)(added))
      for (const p of notesOf(del)) expect(paper(p).background).toBe('dotted')
    })

    it('in a diary book, padding notes pages stay lined with no colour', () => {
      const b = laidOut()
      const lastContent = b.pages.map((p) => p.kind).lastIndexOf('content')
      const added = insertPageAfter(lastContent)(b)
      for (const p of added.pages.filter((p) => p.kind === 'notes')) expect(p).toEqual({ id: p.id, kind: 'notes', background: 'lined', elements: [] })
    })

    describe('doodles in the Ink colour follow the style', () => {
      const gpsItems: MediaItem[] = Array.from({ length: 6 }, (_, i) => ({
        id: `g${i}`, relPath: `g${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 3)}T${p2(9 + (i % 3))}:00:00`,
        camera: 'cam', orientation: 1, width: 4000, height: 3000, gps: [27.7 + i * 0.01, 85.3 + (i % 2) * 0.01] as [number, number],
      }))
      const withMap = (): { b: Book; pid: string } => {
        const b = laidOut()
        const map = routeMapPage({ ...b, picks: gpsItems.map((i) => i.id) }, gpsItems, 'right')
        return { b: { ...b, pages: [...b.pages, map] }, pid: map.id }
      }
      const doodle = (id: string, color: string): Element =>
        ({ id, type: 'doodle', box: { x: 20, y: 20, w: 30, h: 30 }, rotation: 0, strokes: [{ color, width: 0.04, pts: [0, 0, 1, 1] }] })
      const page = (b: Book, id: string) => b.pages.find((p) => p.id === id)!

      it('a route map\'s north arrow, scale bar, "N" and scale label move to the new ink; day colours stay', () => {
        const { b, pid } = withMap()
        const before = page(b, pid).elements
        const m = applyStyle('minimal')(b)
        const after = page(m, pid).elements
        const ink = STYLES.minimal.ink
        const [arrow, n, bar, label] = after.slice(-5, -1)
        for (const d of [arrow, bar]) {
          expect(d.type).toBe('doodle')
          if (d.type === 'doodle') expect(d.strokes.every((st) => st.color === ink)).toBe(true)
        }
        for (const t of [n, label]) expect(t.type === 'text' && t.color).toBe(ink)
        const dayColours = (els: Element[]) => els.slice(0, -5).flatMap((e) => (e.type === 'doodle' ? e.strokes.map((st) => st.color) : []))
        expect(dayColours(after)).toEqual(dayColours(before))
        expect(dayColours(after).length).toBeGreaterThan(0)
        expect(dayColours(after)).not.toContain(ink)
      })

      it('a hand-drawn Ink doodle follows; a Red one does not', () => {
        const b = laidOut()
        const pid = b.pages.find((p) => p.kind === 'content')!.id
        const withBoth = onPage(onPage(b, pid, doodle('ink', STYLES.diary.ink)), pid, doodle('red', '#c0392b'))
        const m = applyStyle('vintage')(withBoth)
        const els = page(m, pid).elements
        const ink = els.find((e) => e.id === 'ink')!
        const red = els.find((e) => e.id === 'red')!
        expect(ink.type === 'doodle' && ink.strokes[0].color).toBe(STYLES.vintage.ink)
        expect(red.type === 'doodle' && red.strokes[0].color).toBe('#c0392b')
        expect(red).toBe(page(withBoth, pid).elements.find((e) => e.id === 'red'))
      })
    })

    it('a pre-book-look project restyled to diary is deep-equal to itself', () => {
      const laid = laidOut()
      // As saved before this work: no `cover`, theme 'diary', pages with no paperColor or new fields.
      const { cover: _c, ...old } = laid
      void _c
      const legacy: Book = JSON.parse(JSON.stringify({ ...old, theme: 'diary' }))
      const copy: Book = JSON.parse(JSON.stringify(legacy))
      const out = applyStyle('diary')(legacy)
      expect(out).toBe(legacy)
      expect(out).toEqual(copy)
    })
  })
})
