import { describe, expect, test } from 'vitest'
import { newBook, type Book, type CrewMember, type Element, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { PAGE_PRESETS, safeBox } from '../../src/core/units'
import { COVER_STICKER_MARGIN_MM, COVER_STICKER_MM, autoLayout, coverSpots, estimateTextHeightMm } from '../../src/core/layout/diary'
import { coverHeroId, setCoverDesign } from '../../src/core/look'
import { updateElement } from '../../src/core/ops'
import { copyNameText, coverForCopy, pagesForCopy } from '../../src/core/pdf/plan'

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
function laidOut(trim: Book['trim'] = newBook('x', 'y').trim, margins: Partial<Pick<Book, 'safe' | 'gutterSafe'>> = {}): Book {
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

describe('copyNameText', () => {
  test('trims and always adds \'s copy', () => {
    expect(copyNameText('  Asha ')).toBe("Asha's copy")
    expect(copyNameText('James')).toBe("James's copy")
  })
  test('a name over 30 code points is cut to 29 plus …', () => {
    const n31 = 'सु'.repeat(15) + 'A' // 31 code points
    expect(Array.from(n31).length).toBe(31)
    expect(copyNameText(n31)).toBe(`${Array.from(n31).slice(0, 29).join('')}…'s copy`)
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
    const d = coverSpots(b, 'photo', true).dates
    const el = nameOf(coverForCopy(b, asha())!)!
    expect(el.box).toEqual({ x: s.x, y: d.y + d.h, w: s.w, h: 10 })

    const noDates = { ...b, pages: b.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: p.elements.filter((e) => !(e.type === 'text' && e.role === 'dates')) } : p)) }
    const t = coverSpots(noDates, 'photo', false).title
    expect(nameOf(coverForCopy(noDates, asha())!)!.box).toEqual({ x: s.x, y: t.y + t.h, w: s.w, h: 10 })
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
        expect(el.sizePt, `${preset} ${design}`).toBeGreaterThanOrEqual(10)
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
    const b = laidOut({ w: 100, h: 100, preset: 'custom' })
    const el = nameOf(coverForCopy(b, asha({ name: 'W'.repeat(30) }))!)!
    expect(oneLine(el)).toBe(true)
    expect(el.sizePt).toBeGreaterThanOrEqual(7)
    expect(el.text.endsWith("'s copy")).toBe(true)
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
