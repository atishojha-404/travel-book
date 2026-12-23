import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { setLanguage } from '../../src/core/language'
import { layoutText } from '../../src/core/pdf/text'
import { newBook, type Book, type Box, type CoverDesign, type CrewMember, type Element, type FontId, type Page, type TitlePlace } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { PAGE_PRESETS, mmToPt, safeBox } from '../../src/core/units'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { COVER_STICKER_MARGIN_MM, COVER_STICKER_MM, coverSpots, titlePlaces } from '../../src/core/layout/coverLayout'
import { contrast } from '../../src/core/coverColour'
import { volumePages } from '../../src/core/pdf/volumes'
import { estimateTextHeightMm, rotatedBounds } from '../../src/core/layout/diary'
import { coverHeroId, coverPhotoIds, setCollageCount, setCoverColor, setCoverDesign, setTitlePlace } from '../../src/core/look'
import { setTrim, updateElement } from '../../src/core/ops'
import { copyNameText, coverForCopy, pagesForCopy } from '../../src/core/pdf/plan'
import { BAND_FRACTION } from '../../src/core/paper'
import { LABEL, LINE_HEIGHT, PT_TO_MM } from '../../src/core/style'
import { STYLES } from '../../src/core/styles'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>

const p2 = (n: number) => String(n).padStart(2, '0')
function items(n: number): MediaItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const,
    takenAt: `2024-11-${p2(5 + Math.floor(i / 4))}T${p2(9 + (i % 4))}:00:00`,
    camera: 'cam', orientation: 1, width: 4000, height: 3000,
  }))
}
function laidOut(trim: Book['trim'] = newBook('x', 'y').trim, margins: Partial<Pick<Book, 'safe' | 'gutterSafe' | 'theme'>> = {}): Book {
  const b = { ...newBook('Goa 2024', 'Atish'), trim, ...margins }
  const its = items(8)
  return autoLayout({ ...b, photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
}
const coverOf = (b: Book): Page => b.pages.find((p) => p.kind === 'cover')!
const heroOf = (p: Page) => p.elements.find((e): e is PhotoEl => e.type === 'photo' && e.role === 'cover-hero')
const nameOf = (p: Page) => p.elements.find((e): e is TextEl => e.type === 'text' && e.role === 'copy-name')
const asha = (extra: Partial<CrewMember> = {}): CrewMember => ({ id: 'a', name: 'Asha', ...extra })
const oneLine = (el: TextEl) => estimateTextHeightMm(el.text, el.sizePt, el.box.w) <= estimateTextHeightMm('x', el.sizePt, el.box.w)
const st = COVER_STICKER_MM, m = COVER_STICKER_MARGIN_MM
/** The drawn line's height: both renderers draw one line LINE_HEIGHT em tall, centred vertically in the box. */
const lineH = (el: TextEl) => el.sizePt * PT_TO_MM * LINE_HEIGHT
const lineBottom = (el: TextEl) => el.box.y + (el.box.h + lineH(el)) / 2

describe('copyNameText', () => {
  test('trims and always adds \'s copy', () => {
    expect(copyNameText('  Asha ')).toBe("Asha's copy")
    expect(copyNameText('James')).toBe("James's copy")
  })
  test('a name over 30 code points is cut to 29 at the most plus …, between visible characters', () => {
    expect(copyNameText('C'.repeat(31))).toBe(`${'C'.repeat(29)}…'s copy`)
    const n31 = 'सु'.repeat(15) + 'A' // 31 code points
    expect(Array.from(n31).length).toBe(31)
    expect(copyNameText(n31)).toBe(`${'सु'.repeat(14)}…'s copy`)
    const family = '👨‍👩‍👧‍👦' // 7 code points
    expect(copyNameText(family.repeat(5))).toBe(`${family.repeat(4)}…'s copy`)
    // Never a virama left without the consonant it joins to.
    expect(copyNameText('अ'.repeat(27) + 'क्षकक')).toBe(`${'अ'.repeat(27)}…'s copy`)
    expect(copyNameText('a\u0301'.repeat(16))).toBe(`${'a\u0301'.repeat(14)}…'s copy`)
    const n30 = 'B'.repeat(30)
    expect(copyNameText(n30)).toBe(`${n30}'s copy`)
  })
})

describe('coverForCopy', () => {
  test('null member returns the book\'s cover object unchanged', () => {
    const b = laidOut()
    expect(coverForCopy(b, null)).toBe(coverOf(b))
  })

  test('a book without a cover gives undefined', () => {
    const b = laidOut()
    expect(coverForCopy({ ...b, pages: b.pages.filter((p) => p.kind !== 'cover') }, asha())).toBeUndefined()
  })

  test('a friend\'s own photo replaces the hero\'s photo and keeps its frame, filter, caption, box and rotation', () => {
    let b = laidOut()
    const c = coverOf(b), h = heroOf(c)!
    b = updateElement(c.id, h.id, { filter: 'sepia', caption: 'hi' })(b)
    const before = heroOf(coverOf(b))!
    expect(before.photoId).not.toBe('p3')
    const out = coverForCopy(b, asha({ coverPhotoId: 'p3' }))!
    const after = heroOf(out)!
    expect(after.photoId).toBe('p3')
    expect(after.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 })
    expect({ ...after, photoId: before.photoId, crop: before.crop }).toEqual(before)
    expect(out.id).toBe(c.id)
  })

  test('on a photo cover the friend\'s photo becomes the background', () => {
    const b = setCoverDesign('photo')(laidOut())
    const out = coverForCopy(b, asha({ coverPhotoId: 'p3' }))!
    expect(out.bgPhotoId).toBe('p3')
    expect(coverOf(b).bgPhotoId).not.toBe('p3')
  })

  test('a cover with no hero gets one for the friend\'s photo', () => {
    const b0 = laidOut()
    const b = { ...b0, pages: b0.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: p.elements.filter((e) => !(e.type === 'photo' && e.role === 'cover-hero')) } : p)) }
    expect(heroOf(coverOf(b))).toBeUndefined()
    expect(heroOf(coverForCopy(b, asha({ coverPhotoId: 'p3' }))!)?.photoId).toBe('p3')
  })

  test('an unknown coverPhotoId, or the book\'s own cover photo, leaves the photo as it is', () => {
    const b = laidOut()
    const own = coverHeroId(b)!
    for (const id of ['nope', own]) {
      const out = coverForCopy(b, asha({ coverPhotoId: id }))!
      expect(heroOf(out)).toEqual(heroOf(coverOf(b)))
      expect(out.elements.slice(0, -1)).toEqual(coverOf(b).elements)
    }
  })

  test('the name is added last with role copy-name, unless copyNameOnCover is false', () => {
    const b = laidOut()
    const out = coverForCopy(b, asha())!
    const last = out.elements.at(-1) as TextEl
    expect(last.type).toBe('text')
    expect(last.role).toBe('copy-name')
    expect(last.text).toBe("Asha's copy")
    expect(out.elements.length).toBe(coverOf(b).elements.length + 1)
    const off = coverForCopy({ ...b, copyNameOnCover: false }, asha())!
    expect(nameOf(off)).toBeUndefined()
    expect(off.elements).toEqual(coverOf(b).elements)
  })

  test('the book is not changed', () => {
    const b = laidOut()
    const before = structuredClone(b)
    coverForCopy(b, asha({ coverPhotoId: 'p3' }))
    pagesForCopy(b, asha({ coverPhotoId: 'p3' }))
    expect(b).toEqual(before)
  })

  test('on kraft the name box sits between the sticker spots', () => {
    const b = laidOut()
    const s = safeBox(b, 'right')
    const el = nameOf(coverForCopy(b, asha())!)!
    expect(el.box.x).toBeCloseTo(s.x + m + st + 2)
    expect(el.box.w).toBeCloseTo(s.w - 2 * (m + st + 2))
    expect(el.box.h).toBe(12)
    expect(el.box.y + el.box.h / 2).toBeCloseTo(s.y + s.h - 3 - 9)
  })

  test('on a photo cover the name box sits under the dates spot, or under the title spot without a dates element', () => {
    const b = setCoverDesign('photo')(laidOut())
    const s = safeBox(b, 'right')
    const band = BAND_FRACTION * b.trim.h
    const d = coverSpots(b, { design: 'photo' }, true).dates
    const el = nameOf(coverForCopy(b, asha())!)!
    expect(el.box).toEqual({ x: s.x, y: d.y + d.h, w: s.w, h: Math.min(10, band - 1 - (d.y + d.h)) })

    const noDates = { ...b, pages: b.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: p.elements.filter((e) => !(e.type === 'text' && e.role === 'dates')) } : p)) }
    const t = coverSpots(noDates, { design: 'photo' }, false).title
    expect(nameOf(coverForCopy(noDates, asha())!)!.box).toEqual({ x: s.x, y: t.y + t.h, w: s.w, h: Math.min(10, band - 1 - (t.y + t.h)) })
  })

  test('on a photo cover the name box ends 1 mm above the band, and is one 7 pt line when the gap is shorter', () => {
    const band = (b: Book) => BAND_FRACTION * b.trim.h
    const a5 = setCoverDesign('photo')(laidOut({ w: PAGE_PRESETS['A5-landscape'].w, h: PAGE_PRESETS['A5-landscape'].h, preset: 'A5-landscape' }))
    const box = nameOf(coverForCopy(a5, asha())!)!.box
    expect(box.y + box.h).toBeLessThanOrEqual(band(a5) - 1 + 1e-9)
    // A short, wide trim leaves no room under the dates: the box moves up to end at the band.
    const flat = setCoverDesign('photo')(laidOut({ w: 200, h: 60, preset: 'custom' }))
    const el = nameOf(coverForCopy(flat, asha())!)!
    const spots = coverSpots(flat, { design: 'photo' }, true)
    expect(spots.copyName.y + spots.copyName.h).toBeCloseTo(band(flat) - 1)
    expect(spots.copyName.h).toBeCloseTo(7 * PT_TO_MM * LINE_HEIGHT)
    // That is over the dates here, so the name goes on a label below them.
    expect(el.label).toBe(true)
    expect(el.box.y).toBeGreaterThanOrEqual(spots.dates.y + spots.dates.h - 0.5)
    expect(el.sizePt).toBeGreaterThanOrEqual(7)
  })

  test('on every PAGE_PRESET and style a 30-character name on a photo cover stays inside the band and its box', () => {
    const name = 'W'.repeat(30)
    for (const [preset, { w, h }] of Object.entries(PAGE_PRESETS)) {
      for (const theme of Object.keys(STYLES) as Book['theme'][]) {
        const b = setCoverDesign('photo')(laidOut({ w, h, preset }, { theme }))
        const el = nameOf(coverForCopy(b, asha({ name }))!)!
        const at = `${preset} ${theme}`
        expect(lineH(el), at).toBeLessThanOrEqual(el.box.h + 1e-9)
        expect(lineBottom(el), at).toBeLessThanOrEqual(BAND_FRACTION * h + 1e-9)
        expect(oneLine(el), at).toBe(true)
      }
    }
  })

  test('on every PAGE_PRESET and style a 30-character name\'s line fits its box on the sticker designs', () => {
    const name = 'W'.repeat(30)
    for (const [preset, { w, h }] of Object.entries(PAGE_PRESETS)) {
      for (const theme of Object.keys(STYLES) as Book['theme'][]) {
        const b = laidOut({ w, h, preset }, { theme })
        const el = nameOf(coverForCopy(b, asha({ name }))!)!
        expect(lineH(el), `${preset} ${theme}`).toBeLessThanOrEqual(el.box.h + 1e-9)
        expect(oneLine(el), `${preset} ${theme}`).toBe(true)
      }
    }
  })

  test('when the gap between the stickers is under 40 mm the name takes the safe box width above them', () => {
    const b = laidOut({ w: 60, h: 60, preset: 'custom' })
    const s = safeBox(b, 'right')
    expect(s.w - 2 * (m + st + 2)).toBeLessThan(40)
    const el = nameOf(coverForCopy(b, asha())!)!
    expect(el.box).toEqual({ x: s.x, y: s.y + s.h - m - st - 12, w: s.w, h: 12 })
  })

  test('a 30-character name fits one line at 10 pt or more on every PAGE_PRESET with default margins', () => {
    const name = 'W'.repeat(30)
    for (const [preset, { w, h }] of Object.entries(PAGE_PRESETS)) {
      for (const design of ['kraft', 'photo'] as const) {
        const b = setCoverDesign(design)(laidOut({ w, h, preset }))
        const el = nameOf(coverForCopy(b, asha({ name }))!)!
        expect(el.text, `${preset} ${design}`).toBe(`${name}'s copy`)
        // On Kraft the name is on a label over the photo, which goes by the letters' real widths: thirty of W are wide.
        expect(el.sizePt, `${preset} ${design}`).toBeGreaterThanOrEqual(design === 'kraft' ? 7 : 10)
        expect(oneLine(el), `${preset} ${design}`).toBe(true)
      }
    }
  })

  test('on a 60 mm trim with safe 10 and gutter 20 the name is still one line', () => {
    const b = laidOut({ w: 60, h: 60, preset: 'custom' }, { safe: 10, gutterSafe: 20 })
    const el = nameOf(coverForCopy(b, asha({ name: 'W'.repeat(30) }))!)!
    expect(estimateTextHeightMm(el.text, el.sizePt, el.box.w)).toBeLessThanOrEqual(estimateTextHeightMm('x', el.sizePt, el.box.w))
    expect(el.sizePt).toBeGreaterThanOrEqual(7)
  })

  test('a long name steps down in size, then is cut with …, and never wraps', () => {
    // 60 mm wide: the gap between the stickers is under 40 mm, so the line is the 40 mm safe width.
    const b = laidOut({ w: 60, h: 60, preset: 'custom' })
    const start = nameOf(coverForCopy(b, asha({ name: 'W' }))!)!.sizePt
    const el = nameOf(coverForCopy(b, asha({ name: 'W'.repeat(30) }))!)!
    expect(start).toBeGreaterThan(7)
    expect(el.sizePt).toBeGreaterThanOrEqual(7)
    expect(el.sizePt).toBeLessThan(7.6) // all the way down but for less than a letter's width, since cutting only starts at 7 pt
    expect(el.text.endsWith("…'s copy")).toBe(true)
    expect(el.text.length).toBeLessThan("W's copy".length + 29)
    expect(oneLine(el)).toBe(true)
  })

  test('the cut on a narrow cover is between visible characters too', () => {
    const family = '👨‍👩‍👧‍👦'
    for (const design of ['kraft', 'plain'] as const) {
      const b = setCoverDesign(design)(laidOut({ w: 60, h: 60, preset: 'custom' }))
      for (const [name, whole] of [[family.repeat(4), `^(${family})*(…|'s)`], ['क्ष'.repeat(9), '^(क्ष)*…'], ['W'.repeat(20) + 'क्ष', '^W+(क्ष)?(…|\'s)']]) {
        const el = nameOf(coverForCopy(b, asha({ name }))!)!
        expect(el.text, `${design} ${name}`).toMatch(new RegExp(whole))
      }
    }
  })

  test('the cut drops trailing spaces before …, as copyNameText does', () => {
    expect(copyNameText('A'.repeat(28) + ' BB')).toBe(`${'A'.repeat(28)}…'s copy`)
    const b = laidOut({ w: 60, h: 60, preset: 'custom' })
    // Every other code point a space: whichever length the cut stops at, no space is left before the "…".
    for (const name of ['W '.repeat(15).trim(), 'WW '.repeat(10).trim()]) {
      const el = nameOf(coverForCopy(b, asha({ name }))!)!
      expect(el.text.endsWith("…'s copy"), name).toBe(true)
      expect(el.text, name).not.toMatch(/ …/)
    }
  })

  test('a Devanagari name stays one line', () => {
    const b = laidOut()
    const el = nameOf(coverForCopy(b, asha({ name: 'सुमन' }))!)!
    expect(el.text).toBe("सुमन's copy")
    expect(oneLine(el)).toBe(true)
  })
})

describe('pagesForCopy', () => {
  test('a friend\'s copy uses their cover; the plain copy keeps the book\'s', () => {
    const b = laidOut()
    expect(pagesForCopy(b, null)[0]).toBe(coverOf(b))
    const mine = pagesForCopy(b, asha({ coverPhotoId: 'p3' }))[0]
    expect(mine.id).toBe(coverOf(b).id)
    expect(heroOf(mine)?.photoId).toBe('p3')
    expect(nameOf(mine)?.text).toBe("Asha's copy")
  })
})

// ---- the new designs, and the old ones with the title elsewhere ------------------------------------

const ALL: CoverDesign[] = ['kraft', 'cloth', 'photo', 'illustrated', 'plain', 'split', 'framed', 'window', 'collage', 'pattern']
const isNew = (d: CoverDesign) => !['kraft', 'cloth', 'photo', 'illustrated'].includes(d)
const PLACES = ALL.flatMap((design) => titlePlaces(design).map((at) => ({ design, at })))
/** Enough pages to split into volumes. */
const laidPages = (b: Book): Page[] => {
  const back = b.pages.find((p) => p.kind === 'back')!
  return [coverOf(b), ...Array.from({ length: 38 }, (_, i): Page => ({ id: `c${i}`, kind: 'content', day: 1 + Math.floor(i / 4), background: 'lined', elements: [] })), back]
}
const cover = (b: Book, design: CoverDesign, at: TitlePlace) => setTitlePlace(at)(setCoverDesign(design, { items: items(8) })(b))
const within = (a: Box, b: Box) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.y + a.h <= b.y + b.h + 1e-6
const meet = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6
const drawn = (e: TextEl): Box => ({ ...e.box, y: e.box.y + (e.box.h - lineH(e)) / 2, h: lineH(e) })
const placedPhotos = (p: Page) => p.elements.filter((e): e is PhotoEl => e.type === 'photo')

describe('a friend\'s copy of every cover', () => {
  test('the old designs with the title at the top keep today\'s place for the name', () => {
    for (const { design, at } of PLACES.filter((p) => p.at === 'top' && !isNew(p.design) && p.design !== 'photo')) {
      const b = cover(laidOut(), design, at), s = safeBox(b, 'right')
      expect(nameOf(coverForCopy(b, asha())!)!.box, design).toEqual({ x: s.x + m + st + 2, y: s.y + s.h - m - st / 2 - 6, w: s.x + s.w - m - st - 2 - (s.x + m + st + 2), h: 12 })
    }
  })

  test('everywhere else the name and the volume line sit in their own boxes and over nothing, on every size and style', () => {
    const long = 'W'.repeat(30)
    for (const [preset, { w, h }] of Object.entries(PAGE_PRESETS)) for (const theme of ['diary', 'scrapbook', 'vintage'] as const) {
      const made = laidOut({ w, h, preset }, { theme })
      for (const { design, at } of PLACES.filter((p) => isNew(p.design) || p.at !== 'top')) for (const name of ['Asha', long]) for (const dates of [true, false]) {
        const where = `${preset} ${theme} ${design} ${at} ${name.length} ${dates}`
        const b0 = cover(made, design, at)
        const b = dates ? b0 : { ...b0, pages: b0.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: p.elements.filter((e) => !(e.type === 'text' && e.role === 'dates')) } : p)) }
        const spots = coverSpots(b, b.cover!, dates)
        const page = pagesForCopy(b, asha({ name }))[0], el = nameOf(page)!
        expect(el.box, where).toEqual(spots.copyName)
        expect(oneLine(el), where).toBe(true)
        const [, ...inside] = laidPages(b)
        const vols = volumePages(b, [page, ...inside], 2)
        expect(vols.length, where).toBe(2)
        for (const v of vols) {
          const line = v[0].elements.at(-1) as TextEl
          expect(line.text.startsWith('Volume'), where).toBe(true)
          expect(line.box, where).toEqual(spots.volume)
          expect(oneLine(line), where).toBe(true)
          for (const t of [el, line]) {
            expect(t.sizePt, where).toBeGreaterThanOrEqual(7)
            expect(within(drawn(t), t.box), where).toBe(true)
            expect(within(t.box, safeBox(b, 'right')), where).toBe(true)
            for (const e of v[0].elements) if (e !== t && e.id !== t.id) expect(meet(t.box, rotatedBounds(e.box, e.rotation)), `${where} ${e.type}`).toBe(false)
          }
        }
      }
    }
  }, 60_000)

  test('the name reads on every colour, and its colour is the title\'s, or the label\'s where it is on one', () => {
    for (const { design, at } of PLACES) for (const color of ['#ffffff', '#8a6d29', '#2c3e5c', '#b9c8ab']) {
      const b0 = cover(laidOut(), design, at), b = setCoverColor(color)(b0), page = coverForCopy(b, asha())!
      const title = page.elements.find((e): e is TextEl => e.type === 'text' && e.role === 'title')!
      expect(nameOf(page)!.color, `${design} ${color}`).toBe(nameOf(page)!.label ? LABEL.ink : title.color)
      if (nameOf(page)!.label) expect([design, at]).toEqual([expect.stringMatching(/kraft|illustrated/), 'top'])
      if (isNew(design)) expect(contrast(nameOf(page)!.color, color), `${design} ${color}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('their own photo takes the cover photo\'s place and nothing else\'s', () => {
    for (const { design, at } of PLACES) {
      const b0 = cover(laidOut(), design, at), shown = coverPhotoIds(b0)
      const free = items(8).map((i) => i.id).find((id) => !shown.includes(id) && id !== coverHeroId(b0))!
      // As the owner has it: moved, turned and coloured.
      const hero = heroOf(coverOf(b0))
      const b = hero ? updateElement(coverOf(b0).id, hero.id, { filter: 'bw', rotation: 3, box: { ...hero.box, x: hero.box.x + 2 } })(b0) : b0
      const before = structuredClone(b), page = coverForCopy(b, asha({ coverPhotoId: free }))!, where = `${design} ${at}`
      expect(b, where).toEqual(before)
      const own = coverOf(b)
      if (design === 'photo') expect([page.bgPhotoId, page.bgFade], where).toEqual([free, own.bgFade])
      else if (design === 'plain' || design === 'pattern') expect(page.elements.slice(0, -1), where).toEqual(own.elements)
      else {
        expect(page.elements.slice(0, -1).map((e) => (e.type === 'photo' && e.id === hero!.id ? { ...e, photoId: 'x', crop: null } : e)), where)
          .toEqual(own.elements.map((e) => (e.type === 'photo' && e.id === hero!.id ? { ...e, photoId: 'x', crop: null } : e)))
        expect(heroOf(page)!.photoId, where).toBe(free)
      }
      expect([page.background, page.paperColor, page.pattern, page.illustration], where).toEqual([own.background, own.paperColor, own.pattern, own.illustration])
    }
  })

  test('in a collage the others stay in their cells, also on a page changed since; one it shows already changes places', () => {
    for (const n of [2, 3, 4] as const) for (const change of [(b: Book) => b, (b: Book) => ({ ...b, bleed: 5 }), setTrim({ w: 210, h: 297, preset: 'A4' })]) {
      const b = change(setCollageCount(n, items(8))(cover(laidOut(), 'collage', 'bottom'))), ids = coverPhotoIds(b)
      const free = items(8).map((i) => i.id).find((id) => !ids.includes(id))!
      const at = (p: Page) => placedPhotos(p).map((e) => [e.photoId, e.box])
      const own = at(coverOf(b))
      expect(at(coverForCopy(b, asha({ coverPhotoId: free }))!)).toEqual([[free, own[0][1]], ...own.slice(1)])
      const swapped = placedPhotos(coverForCopy(b, asha({ coverPhotoId: ids[1] }))!)
      expect(swapped).toHaveLength(n)
      expect(swapped.map((e) => e.photoId).sort()).toEqual([...ids].sort())
      expect(swapped.find((e) => sameAs(e.box, own[0][1] as Box))!.photoId).toBe(ids[1])
    }
  })
})
const sameAs = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

describe('the copy and volume lines drawn with the app\'s fonts', () => {
  const buf = (name: string) => { const b = readFileSync(`public/fonts/${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
  const FONTS: Partial<Record<FontId, ArrayBuffer>> = {
    caveat: buf('Caveat-VariableFont_wght'), playfair: buf('PlayfairDisplay-VariableFont_wght'), 'special-elite': buf('SpecialElite-Regular'), amatic: buf('AmaticSC-Bold'), kalam: buf('Kalam-Regular'),
  }
  const seen = new Map<string, number>()
  const lines = (e: TextEl): number => {
    const key = [e.text, e.font, e.sizePt, e.box.w].join('|')
    if (!seen.has(key)) seen.set(key, layoutText(e.text, { primary: FONTS[e.font]!, fallback: FONTS.kalam }, e.sizePt, mmToPt(e.box.w), e.align).lines.length)
    return seen.get(key)!
  }
  const { A5, '8in': square, 'A4-landscape': landscape } = PAGE_PRESETS
  const SIZES = { A5, square, landscape, narrow: { w: 130, h: 200 }, wide: { w: 300, h: 120 }, least: { w: 60, h: 60 } }
  const pool = 'Maximiliana Alexandra Hohenlohe'
  const NAMES = ['Asha', pool.slice(0, 16), 'Maximiliana Alexandra', pool.slice(0, 26), pool, 'ALEXANDRA MONTGOMERY-WILLIAMS', 'W'.repeat(30), 'WWW MMM '.repeat(4), 'अनुष्का श्रीवास्तव चतुर्वेदी', 'कमल नयन कमल नयन', 'Юлия Щербакова-Жемчужникова', 'Bartholomew O’Shaughnessy']

  for (const theme of ['diary', 'minimal', 'vintage', 'scrapbook'] as const) {
    test(`${theme}: each is one line in its place inside the safe area, on every page and in the longest languages`, () => {
      const faults: string[] = []
      for (const [preset, { w, h }] of Object.entries(SIZES)) for (const lang of ['en', 'ne', 'fr', 'de'] as const) {
        const made = setLanguage(lang)(laidOut({ w, h, preset }, { theme, ...(w <= 60 ? { gutterSafe: 8 } : {}) }))
        for (const { design, at } of PLACES.filter((p) => isNew(p.design) || p.at !== 'top')) {
          const b = cover(made, design, at), [, ...inside] = laidPages(b)
          for (const name of NAMES) {
            const page = coverForCopy(b, asha({ name }))!
            const [front] = volumePages(b, [page, ...inside], 2)[1]
            const el = nameOf(front)!, line = front.elements.at(-1) as TextEl
            for (const t of [el, line]) {
              const at2 = drawn(t), where = `${preset} ${lang} ${design} ${at}: ${t.text} ${t.sizePt}pt`
              if (lines(t) !== 1) faults.push(`${where} takes ${lines(t)} lines`)
              // Letters are never smaller than 4 pt, which a place on the least page can be too low for.
              if ((!within(at2, t.box) && t.sizePt > 4) || !within(t.box, safeBox(b, 'right'))) faults.push(`${where} is outside`)
              if (t.sizePt < 4) faults.push(`${where} is too small`)
            }
            // A name is cut only when it is long, and never to nothing.
            if (el.text.replace(/[…\s]/g, '').length < 10) faults.push(`${preset} ${lang} ${design} ${at}: ${name} is cut to ${el.text}`)
          }
        }
      }
      expect([faults.length, ...faults.slice(0, 8)]).toEqual([0])
    }, 120_000)
  }

  test('a name that is no longer than the page is wide keeps its full size', () => {
    for (const theme of ['diary', 'minimal', 'vintage', 'scrapbook'] as const) for (const { design, at } of PLACES.filter((p) => isNew(p.design) || p.at !== 'top')) {
      const b = cover(laidOut(undefined, { theme }), design, at)
      const size = (name: string) => nameOf(coverForCopy(b, asha({ name }))!)!.sizePt
      expect(size('Maximiliana Alexandra'), `${theme} ${design} ${at}`).toBe(size('Al'))
    }
  })
})
