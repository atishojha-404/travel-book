// The front cover's ten designs: where everything goes, what changing between them keeps, and what a rebuild keeps.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyLook, framesForAll, filtersForAll, lookOf, lookPhotos } from '../../src/core/bookLook'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { cornerStickers, coverSpots, titleAtOf, titlePlaces } from '../../src/core/layout/coverLayout'
import { rotatedBounds } from '../../src/core/layout/diary'
import { bestMoments } from '../../src/core/layout/specialPages'
import {
  applyStyle, coverHeroId, coverPhotoIds, designProblem, setBackDesign, setCollageCount, setCoverColor, setCoverDesign, setCoverPattern, setCoverPhoto, setTitlePlace,
} from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Box, type CoverChoice, type CoverDesign, type Element, type FontId, type Page, type StyleId } from '../../src/core/model'
import { History, setPagePaper, setPhoto, updateElement } from '../../src/core/ops'
import { paperSpec } from '../../src/core/paper'
import { coverForCopy } from '../../src/core/pdf/plan'
import { layoutText } from '../../src/core/pdf/text'
import { fromJson, toJson } from '../../src/core/serialize'
import { CLOTH_COLOURS, CREAM } from '../../src/core/style'
import { STYLES, coverChoice, currentCover } from '../../src/core/styles'
import { PAGE_PRESETS, mmToPt, safeBox } from '../../src/core/units'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>

const OLD = ['kraft', 'cloth', 'photo', 'illustrated'] as const
const NEW = ['plain', 'split', 'framed', 'window', 'collage', 'pattern'] as const
const ALL: CoverDesign[] = [...OLD, ...NEW]
const WITH_PHOTOS = ['split', 'framed', 'window', 'collage'] as const

const items = (n: number): MediaItem[] => Array.from({ length: n }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T0${1 + (i % 4)}:00:00`,
  camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
const its = items(8)
function unbuilt(n = 8, patch: Partial<Book> = {}): Book {
  const photos = items(n)
  return { ...newBook('Goa 2024', 'Atish'), photos: photos.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: photos.map((i) => i.id), ...patch }
}
const built = (n = 8, patch: Partial<Book> = {}) => autoLayout(unbuilt(n, patch), items(n))
const trimOf = (preset: string): Book['trim'] => ({ w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset })
const cover = (b: Book): Page => b.pages.find((p) => p.kind === 'cover')!
const back = (b: Book): Page => b.pages.find((p) => p.kind === 'back')!
const photos = (b: Book) => cover(b).elements.filter((e): e is PhotoEl => e.type === 'photo')
const hero = (b: Book) => photos(b).find((e) => e.role === 'cover-hero')
const textOf = (b: Book, role: string) => cover(b).elements.find((e): e is TextEl => e.type === 'text' && e.role === role)!
const stickers = (b: Book) => cover(b).elements.filter((e) => e.type === 'sticker')
const onCover = (b: Book, ...els: Element[]): Book => ({ ...b, pages: b.pages.map((p) => (p.kind === 'cover' ? { ...p, elements: [...p.elements, ...els] } : p)) })
const patchCover = (b: Book, id: string, patch: Partial<Element>): Book => updateElement(cover(b).id, id, patch)(b)
const to = (design: CoverDesign, opts: Parameters<typeof setCoverDesign>[1] = {}) => setCoverDesign(design, { items: its, ...opts })

const inside = (a: Box, s: Box) => a.x >= s.x - 1e-6 && a.y >= s.y - 1e-6 && a.x + a.w <= s.x + s.w + 1e-6 && a.y + a.h <= s.y + s.h + 1e-6
const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6
const size = (b: Box) => [b.w, b.h].map((v) => +v.toFixed(4))

const mine: Element[] = [
  { id: 'mine-photo', type: 'photo', box: { x: 40, y: 90, w: 30, h: 30 }, rotation: 5, photoId: 'p5', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'border' },
  { id: 'mine-text', type: 'text', box: { x: 40, y: 130, w: 60, h: 10 }, rotation: 0, text: 'By us', font: 'kalam', sizePt: 14, color: '#112233', align: 'left' },
  { id: 'mine-sticker', type: 'sticker', stickerId: 'tw:1f600', rotation: 7, box: { x: 80, y: 120, w: 20, h: 20 } },
]

describe('the title places', () => {
  it('are the ones of the spec, with each design\'s usual one', () => {
    expect(Object.fromEntries(ALL.map((d) => [d, [titlePlaces(d).join(' '), titleAtOf({ design: d })]]))).toEqual({
      kraft: ['top bottom', 'top'], cloth: ['top bottom', 'top'], illustrated: ['top', 'top'], photo: ['top middle bottom', 'top'],
      plain: ['top middle bottom', 'middle'], pattern: ['top middle bottom', 'middle'],
      split: ['top bottom', 'bottom'], framed: ['top bottom', 'bottom'], window: ['top bottom', 'bottom'], collage: ['top bottom', 'bottom'],
    })
    expect(titleAtOf({ design: 'split', titleAt: 'middle' })).toBe('bottom')
    expect(titleAtOf({ design: 'split', titleAt: 'top' })).toBe('top')
  })
})

describe('coverSpots', () => {
  for (const preset of Object.keys(PAGE_PRESETS)) for (const design of ALL) for (const titleAt of titlePlaces(design)) {
    if (OLD.includes(design as (typeof OLD)[number]) && titleAt === 'top') continue // as they were: see the golden record
    it(`${preset} ${design} ${titleAt}: every word in the safe box, over nothing else`, () => {
      const b = unbuilt(8, { trim: trimOf(preset) })
      for (const count of design === 'collage' ? [2, 3, 4] as const : [undefined]) for (const hasDates of [true, false]) {
        const choice: CoverChoice = { design, titleAt, ...(count ? { photoCount: count } : {}) }
        const s = coverSpots(b, choice, hasDates)
        const words = [s.title, ...(hasDates ? [s.dates] : []), s.copyName, s.volume]
        const others = [...s.photos, ...(s.hero ? [s.hero.cell] : [])]
        words.forEach((w, i) => {
          expect(inside(w, safeBox(b, 'right'))).toBe(true)
          expect(w.h).toBeGreaterThan(3)
          for (const o of [...words.slice(i + 1), ...others]) expect(overlap(w, o)).toBe(false)
        })
        // In order: the title, the dates, the name, the volume.
        words.slice(1).forEach((w, i) => expect(w.y).toBeGreaterThanOrEqual(words[i].y + words[i].h - 1e-6))
        if (others.length) {
          const above = others.every((o) => o.y < s.title.y)
          expect(above).toBe(titleAt === 'bottom')
        }
        if (design === 'photo') {
          const page: Page = { id: 'c', kind: 'cover', background: 'photo', bgPhotoId: 'p0', elements: [] }
          const band = paperSpec(page, { ...b, cover: choice }).band!
          for (const w of words) expect(inside(w, { x: 0, w: b.trim.w, y: band.y + 3, h: band.h - 6 })).toBe(true)
        }
      }
    })
  }

  it('gives photos the spec\'s sizes, those to the bleed running off every trim edge they touch', () => {
    for (const preset of ['8in', 'A4', 'A4-landscape']) for (const titleAt of ['top', 'bottom'] as const) {
      const b = unbuilt(8, { trim: trimOf(preset) })
      const { w: W, h: H } = b.trim, bl = b.bleed
      const at = (c: CoverChoice) => coverSpots(b, { ...c, titleAt }, true).photos
      const [split] = at({ design: 'split' })
      expect(size(split)).toEqual([W + 2 * bl, 0.62 * H + bl].map((v) => +v.toFixed(4)))
      expect(split.x).toBe(-bl)
      if (titleAt === 'bottom') expect(split.y).toBe(-bl)
      else expect(split.y + split.h).toBeCloseTo(H + bl)

      const [framed] = at({ design: 'framed' })
      expect(size(framed)).toEqual([0.76 * W, 0.58 * H].map((v) => +v.toFixed(4)))
      expect(framed.x + framed.w / 2).toBeCloseTo(W / 2)
      const [round] = at({ design: 'window' })
      const d = Math.min(0.66 * W, 0.56 * H)
      expect(size(round)).toEqual([d, d].map((v) => +v.toFixed(4)))
      expect(round.x + round.w / 2).toBeCloseTo(W / 2)
      // Colour all round.
      for (const p of [framed, round]) expect(inside(p, { x: 5, y: 5, w: W - 10, h: H - 10 })).toBe(true)

      for (const count of [2, 3, 4] as const) {
        const ps = at({ design: 'collage', photoCount: count })
        expect(ps).toHaveLength(count)
        const area = ps.reduce((a, p) => ({ l: Math.min(a.l, p.x), t: Math.min(a.t, p.y), r: Math.max(a.r, p.x + p.w), b: Math.max(a.b, p.y + p.h) }), { l: 1e9, t: 1e9, r: -1e9, b: -1e9 })
        expect(area).toEqual({ l: split.x, t: expect.closeTo(split.y), r: expect.closeTo(split.x + split.w), b: expect.closeTo(split.y + split.h) })
        const last = ps[count - 1], beside = ps[count - 2]
        expect(last.x - (beside.x + beside.w)).toBeCloseTo(3)
        if (count > 2) expect(last.y - (ps[0].y + ps[0].h)).toBeCloseTo(3)
        if (count === 3) {
          // The wide one is the taller, so that less is cut off a usual photo's top and foot.
          expect(ps[0].w).toBeCloseTo(W + 2 * bl)
          const wide = ps[0].h - (titleAt === 'bottom' ? bl : 0), low = last.h - (titleAt === 'top' ? bl : 0)
          expect(wide / (wide + low)).toBeCloseTo(0.58)
        }
      }
    }
  })
})

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const FONT_FILES: Partial<Record<FontId, string>> = { caveat: 'Caveat-VariableFont_wght', playfair: 'PlayfairDisplay-VariableFont_wght', 'special-elite': 'SpecialElite-Regular', amatic: 'AmaticSC-Bold', kalam: 'Kalam-Regular' }
const fonts = Object.fromEntries(Object.entries(FONT_FILES).map(([id, f]) => [id, buf(`public/fonts/${f}.ttf`)])) as Record<FontId, ArrayBuffer>

describe('long titles', () => {
  const TITLES = ['Monsoon weeks in Rajasthan and the long road to Jaisalmer', 'Llanfairpwllgwyngyllgogerychwyrndrobwll', 'WINTER IN HIMACHAL AND LADAKH 2024', 'हिमालय की गोद में तीन सप्ताह की लंबी यात्रा']
  it('fit their box whole, no word broken, in every style and size, measured with the real fonts', () => {
    const bad: string[] = []
    for (const theme of Object.keys(STYLES) as StyleId[]) for (const preset of ['8in', 'A4', 'A4-landscape', 'A5-landscape']) for (const title of TITLES) {
      const b0 = built(8, { theme, title, trim: trimOf(preset) })
      for (const d of ALL) for (const place of titlePlaces(d)) {
        if (OLD.includes(d as (typeof OLD)[number]) && place === 'top') continue
        const b = setTitlePlace(place)(to(d)(b0))
        for (const role of ['title', 'dates']) {
          const t = textOf(b, role)
          const laid = layoutText(t.text, { primary: fonts[t.font], fallback: fonts.kalam }, t.sizePt, mmToPt(t.box.w), t.align)
          const whole = laid.lines.map((l) => l.text.trim()).join(' ') === t.text
          const h = laid.lines.length * t.sizePt * 1.15 * 25.4 / 72
          if (!whole || h > t.box.h + 0.01) bad.push(`${theme} ${preset} ${d} ${place} ${role}: ${laid.lines.length} lines, ${h.toFixed(1)} of ${t.box.h.toFixed(1)} mm${whole ? '' : ', broken'}`)
        }
      }
    }
    expect(bad).toEqual([])
  }, 60_000)

  it('leave no short last line, and some air above the dates', () => {
    const bad: string[] = []
    const titles = ['Three Weeks Across the Himalayas and Back', 'A Long Weekend in Goa with the Whole Family', 'From Kathmandu to Pokhara by Bus and Bike', 'Our Winter in Rajasthan and Gujarat', 'Summer in the Mountains of Western Nepal', 'Nos vacances en Bretagne et en Normandie', 'Unvergessliche Abenteuer im Donaudampfschifffahrtsgebiet', 'WINTER IN HIMACHAL AND LADAKH']
    for (const theme of Object.keys(STYLES) as StyleId[]) for (const preset of ['8in', 'A4', 'A4-landscape', 'A5']) for (const title of titles) {
      const b0 = built(8, { theme, title, trim: trimOf(preset) })
      for (const d of NEW) {
        const t = textOf(to(d)(b0), 'title')
        const lines = layoutText(t.text, { primary: fonts[t.font], fallback: fonts.kalam }, t.sizePt, mmToPt(t.box.w), t.align).lines.map((l) => l.text.trim())
        const at = `${theme} ${preset} ${d}: ${lines.join(' / ')}`
        if (lines.length > 1 && lines.at(-1)!.length < 0.4 * Math.max(...lines.map((l) => l.length))) bad.push(at)
        expect(t.box.x + t.box.w / 2).toBeCloseTo(coverSpots(b0, { design: d }, true).title.x + coverSpots(b0, { design: d }, true).title.w / 2)
        // The dates stay near the title's size at most, however long its words are.
        expect(t.sizePt, at).toBeGreaterThan(0.8 * textOf(to(d)(b0), 'dates').sizePt)
        if (lines.length > 1 && lines.length * t.sizePt * 1.15 * 25.4 / 72 > 0.9 * t.box.h + 0.01) bad.push(`${at}, tight`)
      }
    }
    expect(bad).toEqual([])
  }, 60_000)

  it('are as big beside a photo as without one where the page has room', () => {
    const pt = (preset: string, d: CoverDesign) => textOf(to(d)(built(8, { trim: trimOf(preset) })), 'title').sizePt
    for (const d of WITH_PHOTOS) {
      expect(pt('A4', d), d).toBeCloseTo(pt('A4', 'plain'))
      expect(pt('8in', d), d).toBeGreaterThanOrEqual(48)
    }
  })

  it('goes back to its full size with a design that does not shrink it, and keeps a size the owner set', () => {
    const b = built(8, { title: TITLES[0] })
    const full = textOf(b, 'title').sizePt
    const framed = to('framed')(b)
    expect(textOf(framed, 'title').sizePt).toBeLessThan(full)
    expect(textOf(to('kraft')(framed), 'title').sizePt).toBeCloseTo(full)
    expect(textOf(to('kraft')(applyStyle('diary')(applyStyle('vintage')(framed))), 'title').sizePt).toBeCloseTo(full)
    const own = patchCover(b, textOf(b, 'title').id, { sizePt: 31 })
    expect(textOf(to('framed')(own), 'title').sizePt).toBe(31)
  })
})

describe('changing the design', () => {
  it('puts the photos in the design\'s boxes, in the design\'s frame, with no tape or stickers', () => {
    const b0 = built()
    for (const d of NEW) {
      const b = to(d)(b0)
      const spots = coverSpots(b, b.cover!, true)
      expect(photos(b).map((p) => p.box), d).toEqual(spots.photos)
      expect(photos(b).map((p) => [p.rotation, p.frame])).toEqual(spots.photos.map(() => [0, d === 'window' ? 'round' : 'none']))
      expect(photos(b).map((p) => p.role)).toEqual(spots.photos.map((_, i) => (i ? 'cover-extra' : 'cover-hero')))
      expect(cover(b).elements.filter((e) => e.type === 'tape' || e.type === 'sticker')).toEqual([])
      expect(textOf(b, 'title').box).toEqual(spots.title)
      expect(textOf(b, 'dates').box).toEqual(spots.dates)
      expect([cover(b).background, cover(b).paperColor, cover(b).pattern]).toEqual(['plain', '#2c3e5c', d === 'pattern' ? 'contours' : undefined])
      expect([back(b).background, back(b).paperColor, back(b).pattern]).toEqual(['plain', '#2c3e5c', d === 'pattern' ? 'contours' : undefined])
    }
  })

  it('all ten in a chain and back keep the photo, its crop, filter and brightening, the owner\'s elements and hand-set words', () => {
    const crop = { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }
    for (const start of ALL) {
      let b = onCover(to(start)(built()), ...mine)
      b = patchCover(b, textOf(b, 'title').id, { text: 'Our Goa', font: 'kalam', color: '#ff0000', sizePt: 33 })
      if (!hero(b)) b = to('kraft')(b)
      b = patchCover(b, hero(b)!.id, { crop, filter: 'sepia', brighten: true })
      b = to(start)(b)
      const first = b
      for (const d of [...ALL, ...[...ALL].reverse(), start]) {
        b = to(d)(b)
        expect(currentCover(b)).toBe(d)
        expect(coverHeroId(b)).toBe('p0')
        expect(cover(b).elements.filter((e) => e.id.startsWith('mine'))).toEqual(mine)
        expect(textOf(b, 'title')).toMatchObject({ text: 'Our Goa', font: 'kalam', color: '#ff0000', sizePt: 33 })
        if (hero(b)) expect(hero(b), `${start} ${d}`).toMatchObject({ photoId: 'p0', crop, filter: 'sepia', brighten: true })
        expect(stickers(b).length - 1, d).toBe(NEW.includes(d as (typeof NEW)[number]) ? 0 : 2)
      }
      const plain = (x: Book) => cover(x).elements.map(({ id: _id, ...e }) => (e.type === 'tape' ? { ...e, color: '' } : e))
      expect(plain(b), start).toEqual(plain(first))
    }
  })

  it('brings a collage\'s photos back as they were', () => {
    let b = to('collage')(built())
    const extra = photos(b)[1]
    b = patchCover(b, extra.id, { filter: 'bw' })
    const ids = coverPhotoIds(b)
    for (const d of ['framed', 'plain', 'photo', 'kraft'] as const) b = to(d)(b)
    b = to('collage')(b)
    expect(coverPhotoIds(b)).toEqual(ids)
    expect(photos(b).map((p) => p.filter)).toEqual([undefined, 'bw', undefined])
    expect(b.cover!.photoLooks).toBeUndefined()
  })

  it('shows the whole photo in a wide frame, not the app\'s middle square', () => {
    const b = built()
    expect(hero(b)!.crop.w).toBeLessThan(1)
    expect(hero(to('split')(b))!.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 })
  })

  it('keeps the title place the owner chose when the design has it, else uses its usual one', () => {
    const b = built()
    expect(titleAtOf(to('split')(b).cover!)).toBe('bottom')
    const bottom = setTitlePlace('bottom')(b)
    expect(titleAtOf(to('plain')(bottom).cover!)).toBe('bottom')
    const middle = setTitlePlace('middle')(to('photo')(b))
    expect(titleAtOf(to('pattern')(middle).cover!)).toBe('middle')
    const framed = to('framed')(middle)
    expect(framed.cover!.titleAt).toBeUndefined()
    expect(titleAtOf(framed.cover!)).toBe('bottom')
    expect(titleAtOf(to('kraft')(to('illustrated')(bottom)).cover!)).toBe('top')
  })

  it('starts from the cloth\'s colour, else Navy, and keeps the colour and pattern after that', () => {
    const cloth = to('cloth', { clothColor: '#A84F32' })(built())
    const plain = to('plain')(cloth)
    expect([plain.cover!.color, cover(plain).paperColor]).toEqual(['#A84F32', '#A84F32'])
    expect(cover(to('cloth')(plain)).paperColor).toBe('#A84F32')
    let b = setCoverPattern('dots')(to('pattern')(setCoverColor('#b5d3e2')(to('split')(built()))))
    expect([cover(b).paperColor, cover(b).pattern, back(b).pattern]).toEqual(['#b5d3e2', 'dots', 'dots'])
    for (const d of ALL) b = to(d)(b)
    expect([cover(b).paperColor, cover(b).pattern]).toEqual(['#b5d3e2', 'dots'])
    const kraft = to('kraft')(b)
    expect([cover(kraft).pattern, back(kraft).pattern]).toEqual([undefined, undefined])
  })

  it('takes the corner stickers only when both are untouched, and brings back only what it took', () => {
    const b = built()
    const st = stickers(b)
    expect(to('framed')(b).cover!.stickersOff).toBe(true)
    const again = to('kraft')(to('plain')(to('framed')(b)))
    expect(stickers(again).map(({ id: _i, ...e }) => e)).toEqual(st.map(({ id: _i, ...e }) => e))
    expect(again.cover).not.toHaveProperty('stickersOff')

    const moved = patchCover(b, st[0].id, { rotation: 45 })
    expect(stickers(to('framed')(moved))).toEqual(stickers(moved))
    expect(stickers(to('kraft')(to('framed')(moved)))).toEqual(stickers(moved))
    const none = { ...b, pages: b.pages.map((p) => ({ ...p, elements: p.elements.filter((e) => e.type !== 'sticker') })) }
    expect(stickers(to('kraft')(to('framed')(none)))).toEqual([])
    // Built without them: nothing was taken away.
    expect(stickers(to('kraft')(built(8, { cover: { design: 'framed' } })))).toEqual([])
  })

  it('moves the untouched stickers to the corners away from the title', () => {
    for (const d of ['kraft', 'cloth', 'photo'] as const) {
      const b = to(d)(built())
      const low = setTitlePlace('bottom')(b)
      expect(stickers(low).map((e) => e.box)).toEqual(cornerStickers(b, { design: d, titleAt: 'bottom' }).map((e) => e.box))
      expect(stickers(low)[0].box.y).toBeLessThan(b.trim.h / 4)
      expect(stickers(setTitlePlace('top')(low))).toEqual(stickers(b))
      for (const e of cover(low).elements) expect(inside(rotatedBounds(e.box, e.rotation), safeBox(b, 'right'))).toBe(true)
    }
  })

  it('is one undo step, and choosing what is chosen returns the same book', () => {
    for (const d of ALL.filter((x) => x !== 'kraft')) {
      const h = new History(built())
      const before = h.current
      h.apply(to(d))
      const b = h.current
      expect(to(d)(b)).toBe(b)
      expect(setTitlePlace(titleAtOf(b.cover!))(b)).toBe(b)
      expect(setCoverPhoto('p0')(b)).toBe(b)
      expect(setCoverColor(b.cover!.color ?? cover(b).paperColor ?? '#000000')(b)).toBe(b)
      expect(setCoverPattern(b.cover!.pattern ?? 'dots')(b)).toBe(b)
      expect(setCollageCount(3, its)(b)).toBe(b)
      expect(h.undo()).toBe(true)
      expect(h.current).toBe(before)
    }
    const b = built()
    for (const op of [setCoverColor('#ffffff'), setCoverPattern('dots'), setCollageCount(2, its), setTitlePlace('middle')]) expect(op(b)).toBe(b)
    expect(setCoverColor('red')(to('plain')(b))).toEqual(to('plain')(b))
  })

  it('applyStyle takes the style\'s design with its usual title place, and keeps the photos', () => {
    const b = setTitlePlace('bottom')(built())
    const v = applyStyle('vintage')(b)
    expect([v.cover!.design, titleAtOf(v.cover!)]).toEqual(['kraft', 'top'])
    expect(textOf(v, 'title').box).toEqual(textOf(built(), 'title').box)
    const s = applyStyle('scrapbook')(to('plain')(setCoverPhoto('p3')(b)))
    expect(hero(s)!.photoId).toBe('p3')
  })
})

describe('the colour', () => {
  it('changes only the paper and the words still in the app\'s colour', () => {
    let b = to('framed')(built())
    b = patchCover(b, textOf(b, 'dates').id, { color: '#ff0000' })
    expect(textOf(b, 'title').color).toBe(CREAM)
    const white = setCoverColor('#ffffff')(b)
    expect(textOf(white, 'title').color).toBe(STYLES.diary.ink)
    expect(textOf(white, 'dates').color).toBe('#ff0000')
    expect(cover(white).elements.map((e) => e.box)).toEqual(cover(b).elements.map((e) => e.box))
    expect(photos(white)[0]).toBe(photos(b)[0])
    expect([cover(white).paperColor, back(white).paperColor]).toEqual(['#ffffff', '#ffffff'])
  })

  it('is the cloth\'s on a cloth cover, whose words follow a light one', () => {
    const b = setCoverColor('#ffffff')(to('cloth')(built()))
    expect([b.cover!.clothColor, cover(b).background, cover(b).paperColor]).toEqual(['#ffffff', 'cloth', '#ffffff'])
    expect(textOf(b, 'title').color).toBe(STYLES.diary.ink)
    expect(textOf(setCoverColor(CLOTH_COLOURS.navy)(b), 'title').color).toBe(CREAM)
  })

  it('still changes when the owner has deleted the photo', () => {
    const b0 = to('split')(built())
    const b = { ...b0, pages: b0.pages.map((p) => ({ ...p, elements: p.elements.filter((e) => e !== hero(b0)) })) }
    expect(cover(setCoverColor('#ffffff')(b)).paperColor).toBe('#ffffff')
  })
})

describe('the title place', () => {
  it('moves what the app placed, and nothing else, keeping the owner\'s frame and paper wash', () => {
    for (const d of ALL) for (const place of titlePlaces(d)) {
      const b0 = onCover(to(d)(built()), ...mine)
      const b = setTitlePlace(place)(b0)
      expect(titleAtOf(coverChoice(b))).toBe(place)
      expect(textOf(b, 'title').box).toEqual(coverSpots(b, coverChoice(b), true).title)
      expect(cover(b).elements.filter((e) => e.id.startsWith('mine'))).toEqual(mine)
      expect(back(b)).toBe(back(b0))
    }
    const framed = to('framed')(built())
    expect(hero(setTitlePlace('top')(patchCover(framed, hero(framed)!.id, { frame: 'border' })))!.frame).toBe('border')
    const ph = to('photo')(built())
    const washed = setPagePaper(cover(ph).id, { background: 'photo', bgPhotoId: 'p0', bgFade: 0.4 })(ph)
    expect(cover(setTitlePlace('bottom')(washed)).bgFade).toBe(0.4)
  })
})

describe('the photos', () => {
  it('a collage starts with the cover photo, then the best moments: three, or two in a book of two', () => {
    const b = to('collage')(setCoverPhoto('p6')(built()))
    const best = bestMoments(b, its).map((m) => m.item.id).filter((id) => id !== 'p6')
    expect(coverPhotoIds(b)).toEqual(['p6', best[0], best[1]])
    expect(b.cover!.photoCount).toBeUndefined()
    expect(coverPhotoIds(setCoverDesign('collage', { items: items(2) })(built(2)))).toEqual(['p0', 'p1'])
    // Without the trip's photos at hand there is still no empty slot.
    expect(new Set(coverPhotoIds(setCoverDesign('collage')(built()))).size).toBe(3)
  })

  it('setCollageCount adds and removes at the end', () => {
    const b = to('collage')(built())
    const four = setCollageCount(4, its)(b)
    expect(coverPhotoIds(four)).toHaveLength(4)
    expect(coverPhotoIds(four).slice(0, 3)).toEqual(coverPhotoIds(b))
    expect(coverPhotoIds(setCollageCount(2, its)(four))).toEqual(coverPhotoIds(b).slice(0, 2))
    const three = setCoverDesign('collage', { items: items(3) })(built(3))
    expect(setCollageCount(4, items(3))(three)).toBe(three)
  })

  it('setCoverPhoto changes one slot, swaps with one already shown, and records the owner\'s pick', () => {
    const b = to('collage')(built())
    expect(b.cover!.photoIds).toBeUndefined()
    const [h, x, y] = coverPhotoIds(b)
    const other = its.map((i) => i.id).find((id) => ![h, x, y].includes(id))!
    const changed = setCoverPhoto(other, 2)(b)
    expect(coverPhotoIds(changed)).toEqual([h, x, other])
    // Only the photo the owner picked: the app may choose the others again.
    expect([changed.cover!.photoIds, changed.cover!.placedIds]).toEqual([[other], [h, x, other]])
    expect(photos(changed).map((p) => p.box)).toEqual(photos(b).map((p) => p.box))

    const sepia = patchCover(b, photos(b)[1].id, { filter: 'sepia' })
    const swapped = setCoverPhoto(x, 0)(sepia)
    expect(coverPhotoIds(swapped)).toEqual([x, h, y])
    expect(photos(swapped).map((p) => [p.filter, p.role])).toEqual([['sepia', 'cover-hero'], [undefined, 'cover-extra'], [undefined, 'cover-extra']])
    expect(photos(swapped).map((p) => p.box)).toEqual(photos(b).map((p) => p.box))
    expect(setCoverPhoto(other, 3)(b)).toBe(b)
    const kraft = built()
    expect(setCoverPhoto(other, 1)(kraft)).toBe(kraft)
  })

  it('in a design without photos it changes the remembered one, and the page not at all', () => {
    const b = to('plain')(built())
    const next = setCoverPhoto('p4')(b)
    expect(cover(next)).toBe(cover(b))
    expect(coverHeroId(next)).toBe('p4')
    expect(coverPhotoIds(next)).toEqual([])
    expect(hero(to('framed')(next))!.photoId).toBe('p4')
  })

  it('a personal copy\'s photo takes the cover photo\'s place, and none in Plain or Pattern', () => {
    const asha = { id: 'a', name: 'Asha', coverPhotoId: 'p7' }
    for (const d of NEW) {
      const b = { ...to(d)(built()), copyNameOnCover: false }
      const ids = coverForCopy(b, asha)!.elements.flatMap((e) => (e.type === 'photo' ? [e.photoId] : []))
      expect(ids, d).toEqual(d === 'plain' || d === 'pattern' ? [] : ['p7', ...coverPhotoIds(b).filter((id) => id !== 'p7').slice(1)].slice(0, ids.length))
    }
  })

  it('a photo swapped in a collage on the page is kept like a pick', () => {
    const b = to('collage')(built())
    const [h, x, y] = coverPhotoIds(b)
    const other = its.map((i) => i.id).find((id) => ![h, x, y].includes(id))!
    const swapped = setPhoto(cover(b).id, photos(b)[1].id, other)(b)
    expect(coverPhotoIds(to('collage')(to('plain')(swapped)))).toEqual([h, other, y])
  })

  it('too few photos: the reason, no change and no empty slot', () => {
    const none = built(0), one = built(1)
    for (const d of ['photo', ...WITH_PHOTOS] as const) {
      expect(designProblem(none, d)).toBe('Add a photo to the book first')
      expect(to(d)(none)).toBe(none)
      expect(designProblem(one, d)).toBe(d === 'collage' ? 'Add another photo to the book first' : null)
      const b0 = built()
      const bare = { ...b0, pages: b0.pages.map((p) => ({ ...p, elements: p.elements.filter((e) => e !== hero(b0)) })) }
      expect(designProblem(bare, d)).toBe('Choose a cover photo first')
    }
    expect(to('collage')(one)).toBe(one)
    for (const d of ['kraft', 'cloth', 'illustrated', 'plain', 'pattern'] as const) {
      expect(designProblem(none, d)).toBeNull()
      expect(to(d)(none).cover?.design ?? 'kraft').toBe(d)
    }
  })

  it('"use on all photos" leaves the frames of the new designs alone but not their filters', () => {
    for (const d of WITH_PHOTOS) {
      const b = to(d)(built())
      expect(photos(framesForAll('film')(b)).map((p) => p.frame)).toEqual(photos(b).map((p) => p.frame))
      expect(photos(filtersForAll('bw')(b)).every((p) => p.filter === 'bw')).toBe(true)
      expect(lookPhotos(b).some((p) => p.role)).toBe(false)
    }
    expect(hero(framesForAll('film')(built()))!.frame).toBe('film')
  })
})

describe('a rebuild', () => {
  it('keeps every choice, and what the pages show matches switching', () => {
    for (const d of ALL) for (const titleAt of titlePlaces(d)) {
      let b = setTitlePlace(titleAt)(setCoverPattern('stripes')(setCoverColor('#1f6b6b')(to(d)(setCoverPhoto('p5')(built())))))
      if (d === 'collage') b = setCollageCount(4, its)(b)
      const re = autoLayout({ ...b, picks: b.picks.filter((id) => id !== 'p5') }, its)
      // The app chooses its own photos of a collage again, and p5 is no longer one of the book's best.
      if (d === 'collage') {
        const slots = coverPhotoIds(re)
        expect(slots).toHaveLength(4)
        expect(new Set(slots).size).toBe(4)
        expect(slots.slice(1).every((id) => its.some((i) => i.id === id))).toBe(true)
        expect(re.cover!.placedIds).toEqual(slots)
      }
      const placedIds = d === 'collage' ? ['p5', ...re.cover!.placedIds!.slice(1)] : b.cover!.placedIds
      expect(re.cover, d).toEqual({ ...b.cover, placedIds, ...(OLD.includes(d as (typeof OLD)[number]) ? { stickersOff: undefined } : {}) })
      expect(coverHeroId(re)).toBe('p5')
      expect(paperSpec(cover(re), re)).toEqual(paperSpec(cover(b), b))
      expect(paperSpec(back(re), re)).toEqual(paperSpec(back(b), b))
      for (const role of ['title', 'dates']) expect(textOf(re, role)).toMatchObject({ box: textOf(b, role).box, sizePt: expect.closeTo(textOf(b, role).sizePt), color: textOf(b, role).color })
      // A polaroid's tilt, and so its size, is the photo's own at a build.
      if (!OLD.includes(d as (typeof OLD)[number])) expect(photos(re).map((p) => p.box)).toEqual(photos(b).map((p) => p.box))
      expect(stickers(re).map((e) => e.box)).toEqual(stickers(b).map((e) => e.box))
      expect(fromJson(toJson(re)).cover).toEqual(JSON.parse(JSON.stringify(re.cover)))
    }
  })

  it('replaces a chosen photo that is no longer in the book', () => {
    const b = setCoverPhoto('p5')(built())
    const left = its.filter((i) => i.id !== 'p5')
    const re = autoLayout({ ...b, photos: b.photos.filter((p) => p.id !== 'p5'), picks: left.map((i) => i.id) }, left)
    expect(hero(re)!.photoId).toBe('p0')
    expect(re.cover!.photoIds).toBeUndefined()
  })

  it('an older book\'s cover photo counts as chosen when it is not the automatic one', () => {
    // Books made before covers noted their photos have no such note.
    const { cover: note, ...b } = built()
    expect(note).toEqual({ design: 'kraft', placedIds: ['p0'] })
    const older = setPhoto(cover(b).id, hero(b)!.id, 'p5')(b)
    expect(hero(autoLayout(older, its))!.photoId).toBe('p5')
    const ph = to('photo')(b)
    const olderPhoto = setPagePaper(cover(ph).id, { background: 'photo', bgPhotoId: 'p5', bgFade: 0 })(ph)
    expect(cover(autoLayout(olderPhoto, its)).bgPhotoId).toBe('p5')
    // The automatic photo is still the app's to change when the picks change.
    expect(hero(autoLayout({ ...b, picks: b.picks.slice(1) }, its))!.photoId).toBe('p1')
  })

  it('without enough photos: Collage becomes Framed photo, the others Plain in the same colour, Photo Kraft', () => {
    const chosen = (design: CoverDesign, n: number) => {
      const b = setCoverColor('#1f6b6b')(to(design)(built()))
      const left = items(n)
      return autoLayout({ ...b, photos: b.photos.slice(0, n), picks: left.map((i) => i.id) }, left)
    }
    expect(chosen('collage', 1).cover!.design).toBe('framed')
    expect(photos(chosen('collage', 1)).map((p) => p.photoId)).toEqual(['p0'])
    expect(coverPhotoIds(chosen('collage', 2))).toHaveLength(2)
    for (const d of WITH_PHOTOS) {
      const b = chosen(d, 0)
      expect([b.cover!.design, cover(b).paperColor, photos(b).length]).toEqual(['plain', '#1f6b6b', 0])
    }
    const kraft = chosen('photo', 0)
    expect([kraft.cover!.design, cover(kraft).background]).toEqual(['kraft', 'kraft'])
  })

  it('a first build in a design without photos still remembers the cover photo', () => {
    const b = built(8, { cover: { design: 'plain' } })
    expect(coverHeroId(b)).toBe('p0')
    expect(hero(to('window')(b))!.photoId).toBe('p0')
  })
})

describe('a saved look', () => {
  it('with too few photos falls back as a build does, and the book\'s own photos and colour stay', () => {
    const look = { ...lookOf(built()), cover: { design: 'collage' as const } }
    expect(applyLook(look, { pageSize: false })(built(1)).cover!.design).toBe('framed')
    expect(applyLook(look, { pageSize: false })(built(0)).cover!.design).toBe('plain')
    const b = applyLook(look, { pageSize: false })(setCoverColor('#1f6b6b')(to('plain')(setCoverPhoto('p5')(built()))))
    expect(b.cover).toMatchObject({ design: 'collage', color: '#1f6b6b' })
    expect(coverPhotoIds(b)[0]).toBe('p5')
  })
})

describe('a book style and whole-book changes with the new covers', () => {
  it('a style sets the front to its own design at the usual title place and leaves a back of its own', () => {
    for (const d of ALL) {
      const b = setTitlePlace('top')(setBackDesign(d, its)(setCoverDesign('split', { items: its })(built())))
      for (const id of ['minimal', 'vintage', 'scrapbook'] as const) {
        const x = applyStyle(id)(b)
        expect(x.cover!.design).toBe(STYLES[id].cover.design)
        expect(x.cover!.titleAt).toBeUndefined()
        const { taken: _t, laid: _l, ...own } = x.backCover!, { taken: _u, laid: _m, ...had } = b.backCover!
        void _t; void _l; void _u; void _m
        expect(own, `${id} ${d}`).toEqual(had)
        const [p, q] = [x, b].map((y) => y.pages.find((z) => z.kind === 'back')!)
        expect([p.background, p.paperColor, p.pattern, p.illustration, p.bgPhotoId]).toEqual([q.background, q.paperColor, q.pattern, q.illustration, q.bgPhotoId])
        expect(p.elements.map((e) => e.box)).toEqual(q.elements.map((e) => e.box))
      }
    }
  })

  it('frames for all photos skip the photos either cover\'s new design places, filters do not; a look\'s skip both', () => {
    for (const d of ['split', 'framed', 'window', 'collage'] as const) {
      const b = setBackDesign(d, its)(setCoverDesign(d, { items: its })(built()))
      const on = (x: Book) => x.pages.filter((p) => p.kind === 'cover' || p.kind === 'back').flatMap((p) => p.elements.filter((e): e is PhotoEl => e.type === 'photo' && ['cover-hero', 'cover-extra', 'back-hero'].includes(e.role ?? '')))
      expect(on(b).length).toBe(d === 'collage' ? 6 : 2)
      expect(on(framesForAll('film')(b)), d).toEqual(on(b))
      expect(on(filtersForAll('bw')(b)).every((e) => e.filter === 'bw'), d).toBe(true)
      expect(on(applyLook({ ...lookOf(b), frame: 'film', filter: 'bw' }, { pageSize: false })(b)), d).toEqual(on(b))
      expect(on(autoLayout(framesForAll('film')(b), its)).map((e) => e.frame), d).toEqual(on(b).map((e) => e.frame))
    }
  })
})
