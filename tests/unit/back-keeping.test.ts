// What the back cover keeps of the owner's: lines re-worded, resized, moved or translated, an edited year, and a small
// photo strip with no room; and that a page not matching its saved choice is put right.
import { describe, expect, it, vi } from 'vitest'
import { contrast } from '../../src/core/coverColour'
import { applyLook, lookOf as captureLook, type Look } from '../../src/core/bookLook'
import { applyCrew } from '../../src/core/crew'
import { setLanguage } from '../../src/core/language'
import type { LangId } from '../../src/core/lang'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { backParts, fillBackCover, setBackPart } from '../../src/core/layout/backCover'
import { photoBoxes } from '../../src/core/layout/coverLayout'
import { rotatedBounds, tapeFit } from '../../src/core/layout/diary'
import { pageSide } from '../../src/core/layout/spreads'
import { applyStyle, coverPhotoIds, setBackColor, setBackDesign, setBackPattern, setCoverColor, setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { BACK_PARTS, newBook, type BackPart, type Book, type Box, type CoverDesign, type Element, type Page } from '../../src/core/model'
import { brightenPhotos, History, removeElement, setAllPhotoFilters, setAllPhotoFrames, setPagePaper, setPrintMargins, setTrim, updateElement, type Op } from '../../src/core/ops'
import { fromJson, relink, toJson } from '../../src/core/serialize'
import { effectiveBack, roleDefault } from '../../src/core/styles'
import { PAGE_PRESETS, safeBox } from '../../src/core/units'

// Many books are laid out per test, which can pass the usual 5 s on a busy computer.
vi.setConfig({ testTimeout: 30_000 })

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>
const ALL: CoverDesign[] = ['kraft', 'cloth', 'plain', 'photo', 'split', 'framed', 'window', 'collage', 'pattern', 'illustrated']
const LANGS = ['en', 'hi', 'ne', 'fr', 'es', 'de'] as const
const SIZES = ['8in', 'A4', 'A4-landscape'] as const

const items = (n: number): MediaItem[] => Array.from({ length: n }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T0${1 + (i % 4)}:00:00`,
  camera: 'cam', orientation: 1, width: i % 2 ? 3000 : 4000, height: i % 2 ? 4000 : 3000,
}))
const its = items(12)
const names = (n: number) => ['Asha', 'Ben', 'Chitra', 'Dev', 'Eva', 'Fay', 'Gil'].slice(0, n).map((name, i) => ({ id: `c${i}`, name }))
function unbuilt(n = 12, patch: Partial<Book> = {}): Book {
  const photos = items(n)
  return { ...newBook('Goa 2024', 'Atish'), crew: names(4), photos: photos.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: photos.map((i) => i.id), ...patch }
}
const trimOf = (preset: string): Book['trim'] => (preset === 'narrow' ? { w: 150, h: 220, preset: 'custom' } : { w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset })
const built = (preset = '8in', patch: Partial<Book> = {}, n = 12) => autoLayout(unbuilt(n, { trim: trimOf(preset), ...patch }), items(n))
const back = (b: Book): Page => b.pages.find((p) => p.kind === 'back')!
const to = (design: CoverDesign | 'same', opts = {}) => setBackDesign(design, its, opts)
const front = (design: CoverDesign, opts = {}) => setCoverDesign(design, { items: its, ...opts })
const texts = (b: Book) => back(b).elements.filter((e): e is TextEl => e.type === 'text')
const strip = (b: Book) => back(b).elements.filter((e): e is PhotoEl => e.type === 'photo' && e.role === 'back-photo')
const stripAll = (b: Book) => { const ids = new Set(strip(b).map((e) => `${e.id}.tape`)); return back(b).elements.filter((e) => ids.has(e.id) || (e.type === 'photo' && e.role === 'back-photo')) }
const ticks = (b: Book) => { const p = backParts(b, its); return BACK_PARTS.filter((k) => p[k].on) }
const patch = (b: Book, id: string, p: Partial<Element>) => updateElement(back(b).id, id, p)(b)
const drop = (b: Book, id: string) => removeElement(back(b).id, id)(b)
const byId = (b: Book, id: string) => back(b).elements.find((e) => e.id === id)
const text = (b: Book, id: string) => byId(b, id) as TextEl | undefined
const line = (b: Book, key: 'until' | 'facts' | 'madeWith' | 'blurb' | 'year') => texts(b).find((e) => (key === 'year' ? !e.said && /^\d{4}$/.test(e.text) : e.said?.key === key))!
const bars = (b: Book) => back(b).elements.find((e) => e.type === 'doodle' && e.role === 'back-barcode')
const paperColor = (b: Book) => back(b).paperColor!
const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6
const bounds = (e: Element) => rotatedBounds(e.box, e.rotation)
const place = (e: Element | undefined) => e && { box: e.box, rotation: e.rotation, ...(e.type === 'text' ? { sizePt: e.sizePt } : {}) }
const noSaid = (b: Book): Book => ({ ...b, pages: b.pages.map((p) => ({ ...p, elements: p.elements.map((e) => { if (e.type !== 'text') return e; const { said: _s, ...rest } = e; return rest })})) })

const RECOLOURS: [string, Op][] = [
  ['front plain', front('plain', { color: '#ffffff' })], ['front photo', front('photo')], ['front collage', front('collage')], ['front pattern', front('pattern')],
  ['front illustrated', front('illustrated')], ['style minimal', applyStyle('minimal')], ['style vintage', applyStyle('vintage')], ['style scrapbook', applyStyle('scrapbook')],
]

describe('while the design and its area stay the same', () => {
  it.each(SIZES)('%s: every line of a translated book stays through a change of front, style or colour', (size) => {
    const b0 = built(size)
    for (const lang of LANGS) {
      const b = setLanguage(lang)(b0)
      for (const [name, op] of RECOLOURS) {
        const x = op(b)
        expect(ticks(x), `${lang} ${name}`).toEqual(ticks(b))
        expect(back(x).elements.map((e) => [e.id, e.box, e.rotation]), `${lang} ${name}`).toEqual(back(b).elements.map((e) => [e.id, e.box, e.rotation]))
        expect(x.backCover, `${lang} ${name}`).toBeUndefined()
      }
      for (const d of ALL) {
        const own = setLanguage(lang)(to(d)(b0)), x = setBackColor('#ffffff', its)(own)
        expect(ticks(x), `${lang} ${d}`).toEqual(ticks(own))
        expect(back(x).elements.map((e) => e.box), `${lang} ${d}`).toEqual(back(own).elements.map((e) => e.box))
        expect(x.backCover!.taken, `${lang} ${d}`).toEqual(own.backCover!.taken)
      }
    }
  })

  it('a back that follows the front never notes a part as taken', () => {
    for (const size of SIZES) for (const lang of LANGS) for (const d of ALL) {
      const b = to('same')(setLanguage(lang)(to(d)(built(size))))
      expect(b.backCover?.taken, `${size} ${lang} ${d}`).toBeUndefined()
      expect(ticks(b).length, `${size} ${lang} ${d}`).toBe(6)
    }
  })

  it('a book from before gains nothing from a new front or style', () => {
    for (const b of [built(), noSaid(built())]) for (const [name, op] of RECOLOURS) {
      const x = op(b)
      expect(x.backCover, name).toBeUndefined()
      expect(JSON.stringify(back(x)), name).not.toContain('"part"')
    }
  })
})

describe('a line the owner re-worded', () => {
  const KEYS = ['until', 'facts', 'madeWith', 'blurb', 'year'] as const
  const PART: Record<(typeof KEYS)[number], BackPart> = { until: 'until', facts: 'facts', madeWith: 'made', blurb: 'blurb', year: 'barcode' }

  it.each(KEYS)('%s is known as its part in every language, from an old book too, and follows the colour', (key) => {
    const made = built(), id = line(made, key).id
    for (const [kind, b0] of [['new', made], ['old', noSaid(made)]] as const) for (const lang of LANGS) {
      const b = setLanguage(lang)(patch(b0, id, { text: 'Made by Asha and Ben' }))
      const at = `${kind} ${lang}`
      expect(ticks(b), at).toEqual([...BACK_PARTS])
      if (lang !== 'en' && text(b, id)!.role === 'back-line') expect(text(b, id)!.part, at).toBe(PART[key])
      for (const op of [to('plain', { color: '#ffffff' }), front('plain', { color: '#ffffff' })]) {
        const x = op(b)
        expect(contrast(text(x, id)!.color, paperColor(x)), at).toBeGreaterThanOrEqual(4.5)
        expect(text(x, id)!.text).toBe('Made by Asha and Ben')
        expect(ticks(x), at).toEqual([...BACK_PARTS])
      }
      // Whatever other line the owner deletes, that one shows as gone and this one stays.
      for (const other of KEYS.filter((k) => k !== key)) {
        const e = texts(made).find((t) => t.id === line(made, other).id)!
        const x = drop(b, e.id), want = other === 'year' ? 'barcode' : PART[other]
        if (other !== 'year') expect(ticks(x), `${at} without ${other}`).toEqual(BACK_PARTS.filter((p) => p !== want))
        if (want !== PART[key]) expect(byId(setBackPart(want, false, its)(x), id), `${at} without ${other}`).toBeDefined()
      }
      expect(byId(setBackPart(PART[key], false, its)(b), id), at).toBeUndefined()
      expect(ticks(fromJson(toJson(b))), at).toEqual(ticks(b))
    }
  })

  it('every back text still in the app\'s colour is recoloured, also one nobody can name', () => {
    const b0 = setLanguage('fr')(built()), made = line(b0, 'madeWith')
    const extra: TextEl = { ...made, id: 'extra', text: 'Hello', said: undefined }
    const b: Book = { ...b0, pages: b0.pages.map((p) => (p.kind === 'back' ? { ...p, elements: [...p.elements, extra, { ...extra, id: 'red', color: '#ff0000' }] } : p)) }
    for (const op of [to('plain', { color: '#ffffff' }), front('plain', { color: '#ffffff' }), applyStyle('minimal'), to('split', { color: '#ffffff' })]) {
      const x = op(b), color = roleDefault(x.theme, effectiveBack(x), 'back-line', 'back').color
      expect(text(x, 'extra')!.color).toBe(color)
      expect(text(x, 'red')!.color).toBe('#ff0000')
    }
  })

  it('a blurb the app sized is still the app\'s after re-wording, twice, and through every design', () => {
    const long = 'We went to the sea for a week and it rained for most of it, but nobody minded at all because the food was so good and the people were kinder still, and on the last night the whole village came down to the beach to sing with us until the sun came up.'
    for (const size of [...SIZES, 'A5']) for (const from of ['kraft', 'framed'] as const) for (const d of ALL.filter((x) => x !== from)) {
      const b0 = to(from)(built(size)), id = line(b0, 'blurb').id
      const want = to(d)(patch(b0, id, { text: long })), at = `${size} ${from} ${d}`
      // Written straight on the new design, a refill sizes it for its words; both ways it must come out alike.
      const other = to(d)(patch(to('window')(patch(b0, id, { text: 'Short.' })), id, { text: long }))
      if (d !== 'window') expect(place(text(other, id)), at).toEqual(place(text(want, id)))
      if (d !== 'window') expect(place(text(to(d)(fromJson(toJson(patch(to('window')(patch(b0, id, { text: 'Short.' })), id, { text: long })))), id)), at).toEqual(place(text(want, id)))
      const sized = patch(b0, id, { text: long, sizePt: 11.3 })
      expect(place(text(to(d)(sized), id)), at).toEqual(place(text(sized, id)))
    }
  })
})

describe('a line the owner resized, turned or moved', () => {
  const CHANGES: [string, Partial<Element>][] = [
    ['size', { sizePt: 20 }], ['turn', { rotation: 10 }], ['place', { box: { x: 60, y: 30, w: 60, h: 10 } }], ['all', { sizePt: 20, rotation: 10, box: { x: 60, y: 30, w: 60, h: 10 } }],
  ]
  it.each(CHANGES)('%s: it stays exactly where it is through every design, in every language', (_name, change) => {
    for (const lang of ['en', 'de'] as const) for (const key of ['until', 'facts', 'madeWith', 'blurb', 'year'] as const) {
      const b0 = built('A4'), id = line(b0, key).id
      const b = patch(setLanguage(lang)(b0), id, change), was = place(text(b, id))
      for (const d of ALL) {
        const x = to(d)(b), y = to('illustrated')(x)
        expect(place(text(x, id)), `${lang} ${key} ${d}`).toEqual(was)
        expect(place(text(to('same')(y), id)), `${lang} ${key} ${d}`).toEqual(was)
        expect(x.backCover!.taken ?? [], `${lang} ${key} ${d}`).not.toContain(key === 'madeWith' ? 'made' : key)
      }
    }
  })

  it('a barcode the owner moved stays too', () => {
    const b = patch(built(), bars(built())!.id, {}), id = bars(b)!.id, x = patch(b, id, { box: { x: 20, y: 20, w: 40, h: 16 } })
    for (const d of ALL) expect(byId(to(d)(x), id)!.box, d).toEqual({ x: 20, y: 20, w: 40, h: 16 })
  })

  it('no line the app placed goes for want of room when only its words grew', () => {
    for (const size of SIZES) for (const lang of LANGS) {
      const b0 = built(size), b = setLanguage(lang)(b0), id = line(b0, 'madeWith').id
      for (const d of ALL) {
        const x = to(d)(b), e = text(x, id)
        expect(e, `${size} ${lang} ${d}`).toBeDefined()
        for (const o of [bars(x)!, line(x, 'until')]) expect(overlap(e!.box, o.box), `${size} ${lang} ${d}`).toBe(false)
        if (d !== 'kraft') expect(place(text(to('kraft')(x), id)), `${size} ${lang} ${d}`).toEqual(place(text(to('kraft')(to('split')(b)), id)))
      }
    }
  })
})

describe('longer words', () => {
  const long = 'We went to the sea for a week and it rained for most of it, but nobody minded at all because the food was so good and the people were kinder still, and on the last night the whole village came down to the beach to sing with us until the sun came up.'
  it('in the blurb never put it over the photos, nor take them away', () => {
    for (const size of [...SIZES, 'A5-landscape']) {
      const b0 = built(size), id = line(b0, 'blurb').id
      for (const d of ['cloth', 'plain', 'pattern'] as const) {
        const x = to(d)(patch(b0, id, { text: long }))
        expect(strip(x), `${size} ${d}`).toHaveLength(strip(b0).length)
        for (const e of strip(x)) expect(overlap(bounds(e), text(x, id)!.box), `${size} ${d}`).toBe(false)
      }
    }
  })

  it('a line a new book has no room for does not turn up with another design', () => {
    for (const size of SIZES) for (const lang of ['fr', 'de'] as const) for (const from of ALL) for (const d of ALL) {
      const b = to(from)(built(size, { lang })), x = to(d)(b)
      expect(ticks(x).filter((p) => p !== 'photos'), `${size} ${lang} ${from} ${d}`).toEqual(ticks(fillBackCover(its)(x)).filter((p) => p !== 'photos'))
    }
  })
})

describe('the barcode and its year', () => {
  it('ticking keeps an edited year and adds only the bars', () => {
    const b0 = built(), y = line(b0, 'year')
    const b = drop(patch(b0, y.id, { text: 'Summer 2024', color: '#ff0000' }), bars(b0)!.id)
    expect(backParts(b, its).barcode).toEqual({ on: false, problem: null })
    for (const d of ALL) expect(ticks(to(d)(b)), d).not.toContain('barcode')
    const x = setBackPart('barcode', true, its)(b)
    expect(ticks(x)).toContain('barcode')
    expect(text(x, y.id)).toEqual(text(b, y.id))
    expect(bars(x)!.box).toEqual(bars(b0)!.box)
    expect(texts(x)).toHaveLength(texts(b0).length)
    expect(setBackPart('barcode', true, its)(x)).toBe(x)
  })

  it('unticking takes an edited year along with the bars', () => {
    const b0 = built(), y = line(b0, 'year').id, b = patch(b0, y, { text: 'Summer 2024' })
    expect(byId(setBackPart('barcode', false, its)(b), y)).toBeUndefined()
  })

  it('counts as ticked while the bars or the app\'s year are there, and unticking removes both', () => {
    const b0 = built(), y = line(b0, 'year').id
    for (const b of [b0, drop(b0, y), drop(b0, bars(b0)!.id)]) {
      expect(ticks(b)).toContain('barcode')
      expect(setBackPart('barcode', true, its)(b)).toBe(b)
      const off = setBackPart('barcode', false, its)(b)
      expect(ticks(off)).not.toContain('barcode')
      expect(bars(off)).toBeUndefined()
      expect(byId(off, y)).toBeUndefined()
      expect(back(off).elements.length).toBeLessThan(back(b).elements.length)
      expect(back(setBackPart('barcode', true, its)(off)).elements).toHaveLength(back(b0).elements.length)
    }
    expect(ticks(drop(drop(b0, y), bars(b0)!.id))).not.toContain('barcode')
  })
})

describe('after a language change', () => {
  it('a new design fits "Until the next trip" to its new words', () => {
    for (const size of SIZES) for (const from of LANGS) for (const lang of LANGS) for (const d of ['plain', 'split'] as const) {
      const x = to(d)(setLanguage(lang)(built(size, from === 'en' ? {} : { lang: from }))), fresh = fillBackCover(its)(x)
      expect(place(line(x, 'until')), `${size} ${from} ${lang} ${d}`).toEqual(place(line(fresh, 'until')))
    }
  })
})

describe('a strip the owner edited', () => {
  const EDITS: [string, (b: Book) => Book][] = [
    ['caption', (b) => patch(b, strip(b)[1].id, { caption: 'Us' })], ['crop', (b) => patch(b, strip(b)[0].id, { crop: { x: 0.1, y: 0.2, w: 0.4, h: 0.4 } })],
    ['photo', (b) => patch(b, strip(b)[1].id, { photoId: 'p9', crop: { x: 0, y: 0, w: 1, h: 1 } })], ['filter', (b) => patch(b, strip(b)[2].id, { filter: 'sepia' })],
    ['place', (b) => patch(b, strip(b)[1].id, { box: { x: 70, y: 100, w: 40, h: 48 }, rotation: 12 })],
  ]
  it.each(EDITS)('%s: is put away whole where there is no room, and comes back as it was', (_name, edit) => {
    const b = edit(built('8in'))
    for (const d of ['split', 'collage', 'framed', 'window', 'photo'] as const) {
      const x = to(d)(b), at = d
      if (backParts(built('8in', { backCover: { design: d } }), its).photos.problem !== 'No room with this design') continue
      expect(strip(x), at).toEqual([])
      expect(ticks(x), at).not.toContain('photos')
      expect(x.backCover!.keptStrip, at).toEqual(stripAll(b))
      for (const y of [x, fromJson(toJson(x)), fillBackCover(its)(x), to('split')(to('photo')(x)), autoLayout(x, its)]) {
        expect(stripAll(to('kraft')(y)), at).toEqual(stripAll(b))
        expect(stripAll(to('same')(y)), at).toEqual(stripAll(b))
        expect(to('kraft')(y).backCover!.keptStrip, at).toBeUndefined()
      }
      const h = new History(b); h.apply(to(d)); h.undo(); expect(h.current).toBe(b)
    }
  })

  it('is never over a photo or another part, and keeps its captions and crops where there is room', () => {
    for (const size of ['8in', 'A4', 'A4-landscape', 'A5']) for (const [name, edit] of EDITS) for (const d of ALL) {
      const b0 = built(size)
      if (!strip(b0).length) continue
      const b = edit(b0), x = to(d)(b), at = `${size} ${name} ${d}`
      const covers = photoBoxes(x, effectiveBack(x), 'back').photos
      if (effectiveBack(x).design === 'photo') covers.push({ x: 0, y: 0, w: x.trim.w, h: 0.55 * x.trim.h })
      for (const e of strip(x)) for (const c of covers) expect(overlap(bounds(e), c), at).toBe(false)
      if (d !== 'kraft' && covers.length) for (const e of strip(x)) for (const o of texts(x)) expect(overlap(bounds(e), o.box), at).toBe(false)
      const kept = strip(x).length ? strip(x) : x.backCover!.keptStrip!.filter((e): e is PhotoEl => e.type === 'photo')
      expect(kept.map((e) => [e.id, e.photoId, e.caption, e.crop, e.filter]), at).toEqual(strip(b).map((e) => [e.id, e.photoId, e.caption, e.crop, e.filter]))
    }
  })

  it('comes back with a tick after a design with room for it, and unticking it later is final', () => {
    const b = patch(built('A4'), strip(built('A4'))[0]?.id ?? '', {}), own = patch(b, strip(b)[1].id, { caption: 'Us' })
    const away = to('split')(own), there = to('window')(away)
    expect(strip(there).length ? strip(there)[1].caption : there.backCover!.keptStrip!.some((e) => e.type === 'photo' && e.caption === 'Us')).toBeTruthy()
    const off = setBackPart('photos', false, its)(to('kraft')(away))
    expect(off.backCover!.keptStrip).toBeUndefined()
    expect(strip(setBackPart('photos', true, its)(off)).some((e) => e.caption === 'Us')).toBe(false)
  })

  it('whole-book filters, frames and brightening, fewer photos and missing sizes are not the owner\'s edits', () => {
    const noSize = its.map(({ width: _w, height: _h, ...i }) => i as MediaItem)
    const CASES: [string, Op, MediaItem[]][] = [
      ['filter', setAllPhotoFilters('sepia'), its], ['frame', setAllPhotoFrames('border'), its], ['sizes', (x) => x, noSize],
      ['brighten', (x) => brightenPhotos(strip(x).map((e) => ({ pageId: back(x).id, elId: e.id })))(x), its],
      ['rebuilt filter', (x) => autoLayout({ ...x, pageLook: { filter: 'sepia' } }, its), its], ['rebuilt frame', (x) => autoLayout({ ...x, pageLook: { frame: 'none' } }, its), its],
      ['deleted', (x) => drop(x, strip(x)[0].id), its],
    ]
    for (const size of SIZES) for (const [name, op, list] of CASES) {
      const b = op(built(size))
      for (const d of ['split', 'window', 'framed', 'photo'] as const) {
        const x = setBackDesign(d, list)(b)
        expect(strip(x), `${size} ${name} ${d}`).toEqual([])
        expect(strip(setBackDesign('kraft', list)(x)).length, `${size} ${name} ${d}`).toBeGreaterThan(0)
        expect(strip(setBackDesign('kraft', list)(x)).map((e) => [e.filter, e.frame, e.brighten])[0], `${size} ${name} ${d}`).toEqual(strip(b).map((e) => [e.filter, e.frame, e.brighten])[0])
      }
    }
    const few = built('8in', {}, 3), grown: Book = { ...few, photos: unbuilt(12).photos, picks: its.map((i) => i.id) }
    for (const d of ['split', 'framed'] as const) expect(strip(to(d)(grown)), d).toEqual([])
  })

  it('follows the language, the style and moved photos while it is away, and is cleaned when read', () => {
    const b0 = built(), b = patch(b0, strip(b0)[0].id, { caption: b0.pages.flatMap((p) => p.elements).find((e): e is PhotoEl => e.type === 'photo' && !!e.captionSaid)!.caption, captionSaid: b0.pages.flatMap((p) => p.elements).find((e): e is PhotoEl => e.type === 'photo' && !!e.captionSaid)!.captionSaid })
    const away = to('split')(b), words = (x: Book) => stripAll(x).map(({ box: _box, ...e }) => e)
    const there = (op: Op) => words(to('kraft')(op(away))), here = (op: Op) => words(op(b))
    for (const lang of ['hi', 'de'] as LangId[]) expect(there(setLanguage(lang))).toEqual(here(setLanguage(lang)))
    expect(there(applyStyle('vintage'))).toEqual(here(applyStyle('vintage')))
    const moved = its.map((i) => ({ ...i, id: `sub/${i.id}`, relPath: `sub/${i.relPath}` })), re = relink(away, moved).book
    expect(re.backCover!.keptStrip!.flatMap((e) => (e.type === 'photo' ? [e.photoId] : []))).toEqual(strip(b).map((e) => `sub/${e.photoId}`))
    const read = (v: unknown) => { const o = JSON.parse(toJson(away)); o.backCover.keptStrip = v; return fromJson(JSON.stringify(o)).backCover!.keptStrip }
    const kept = away.backCover!.keptStrip!
    expect(read(kept)).toEqual(kept)
    for (const bad of [7, {}, [], ['x'], [{ type: 'photo' }], [{ ...kept[0], photoId: 'gone' }, kept[1]], [kept[1]]]) expect(read(bad)).toBeUndefined()
    const mine: Element = { id: 'x', type: 'sticker', box: { x: 1, y: 1, w: 1, h: 1 }, rotation: 0, stickerId: 'tw:1' }
    expect(read([...kept, mine, { ...kept[0], id: 'y', role: 'cover-hero' }, { ...kept[1], id: 'other.tape' }])).toEqual(kept)
    expect(read([{ ...kept[0], crop: { x: 9, y: 0, w: 1, h: 1 } }, kept[1]])).toHaveLength(2)
  })

  it('a photo no longer in the book leaves the put-away strip at a rebuild', () => {
    const b = patch(built(), strip(built())[0]?.id ?? '', {}), own = patch(b, strip(b)[1].id, { caption: 'Us' }), away = to('split')(own), gone = strip(own)[0].photoId
    const left = its.filter((i) => i.id !== gone)
    const x = autoLayout({ ...away, photos: away.photos.filter((p) => p.id !== gone), picks: away.picks.filter((id) => id !== gone) }, left)
    expect(x.backCover!.keptStrip!.flatMap((e) => (e.type === 'photo' ? [e.photoId] : []))).toEqual(strip(own).slice(1).map((e) => e.photoId))
    expect(x.backCover!.keptStrip).toHaveLength(4)
  })
})

/** What the app placed that lies outside the safe area, over a photo of the design or over another part; `mine` are the owner's. */
const wrong = (b: Book, mine: ReadonlySet<string> = new Set()): string[] => {
  const s = safeBox(b, pageSide(b.pages.length - 1)), covers = photoBoxes(b, effectiveBack(b), 'back').photos
  const els = back(b).elements.filter((e) => !mine.has(e.id) && (e.type === 'text' || e.type === 'doodle' || (e.type === 'photo' && e.role === 'back-photo')))
  const name = (e: Element) => (e.type === 'text' ? e.text.slice(0, 12) : e.type)
  return els.flatMap((e, i) => {
    const r = bounds(e)
    return [
      ...(r.x < s.x - 1e-6 || r.y < s.y - 1e-6 || r.x + r.w > s.x + s.w + 1e-6 || r.y + r.h > s.y + s.h + 1e-6 ? [`${name(e)} out`] : []),
      ...(covers.some((c) => overlap(r, c)) ? [`${name(e)} over the photo`] : []),
      ...els.slice(i + 1).filter((o) => (o.type !== 'photo' || e.type !== 'photo') && overlap(r, bounds(o))).map((o) => `${name(e)} over ${name(o)}`),
    ]
  })
}
const movable = (b: Book) => back(b).elements.filter((e) => (e.type === 'text' && e.role?.startsWith('back-')) || e.type === 'doodle')

describe('the page the back was laid out for', () => {
  const HOW: [string, (e: Element) => Partial<Element>][] = [
    ['moved', (e) => ({ box: { ...e.box, x: e.box.x + 3, y: e.box.y - 7 } })], ['moved askew', (e) => ({ box: { ...e.box, x: e.box.x + 5, y: e.box.y - 5 } })],
    ['turned', () => ({ rotation: 5 })], ['resized', (e) => ({ box: { ...e.box, w: e.box.w * 0.9 } })],
  ]
  it.each(HOW)('every line %s by the owner stays, on a new back and on one with its own design', (_name, how) => {
    for (const size of [...SIZES, 'A5', 'narrow']) for (const base of [(b: Book) => b, to('plain'), to('kraft'), to('framed')]) {
      const b0 = base(built(size)), b = movable(b0).reduce((x, e) => patch(x, e.id, how(e)), b0), few = movable(b).slice(0, 3).reduce((x, e) => drop(x, e.id), b)
      for (const y of [b, few]) for (const d of ALL) for (const e of movable(y)) expect(place(byId(to(d)(y), e.id)), `${size} ${d}`).toEqual(place(e))
    }
  })

  it('a margin change strands nothing at the next design, whatever was re-worded, translated or deleted', () => {
    for (const size of [...SIZES, 'A5', 'narrow']) for (const m of [{ safe: 10 }, { gutterSafe: 20 }, { bleed: 5 }, { safe: 8, gutterSafe: 12 }]) for (const own of [false, true]) {
      const b0 = built(size)
      const CASES: Op[] = [
        (b) => b, ...(['until', 'blurb', 'madeWith'] as const).map((k): Op => (b) => { const e = texts(b).find((t) => t.said?.key === k); return e ? patch(b, e.id, { text: 'Our own words' }) : b }),
        setLanguage('de'), applyCrew(names(1)),
      ]
      for (const [n, op] of CASES.entries()) for (const between of [(b: Book) => b, setBackColor('#ffffff', its), applyCrew(names(7))]) {
        const x = setPrintMargins(m)(own ? to('cloth')(to('window')(op(to('kraft')(b0)))) : op(b0)), y = between(x)
        for (const d of ['framed', 'plain', 'illustrated'] as const) expect(wrong(to(d)(y)), `${size} ${JSON.stringify(m)} ${own} case ${n} ${d}`).toEqual([])
      }
      if (own) {
        // With a record even one line left is known.
        const few = back(to('plain')(b0)).elements.filter((e) => !(e.type === 'text' && e.role === 'back-blurb')).reduce((x, e) => drop(x, e.id), to('plain')(b0))
        expect(wrong(to('framed')(setPrintMargins(m)(few))), `${size} only the blurb`).toEqual([])
      }
    }
  })

  it('a margin or size change notes the page it leaves, whatever was moved or deleted before it', () => {
    const page = (b: Book) => ({ w: b.trim.w, h: b.trim.h, bleed: b.bleed, safe: b.safe, gutterSafe: b.gutterSafe })
    for (const size of [...SIZES, 'A5', 'narrow']) for (const key of ['bars', 'blurb'] as const) for (const how of ['deleted', 'moved'] as const) {
      const b0 = built(size), e = key === 'bars' ? bars(b0)! : line(b0, 'blurb')
      const b = how === 'deleted' ? drop(b0, e.id) : patch(b0, e.id, { box: { ...e.box, x: e.box.x + 6, y: e.box.y - 9 } }), mine = new Set([e.id])
      for (const m of [{ safe: 10 }, { gutterSafe: 20 }, { bleed: 5 }]) {
        const x = setPrintMargins(m)(b), at = `${size} ${key} ${how} ${JSON.stringify(m)}`
        expect(x.backCover, at).toEqual({ laidOn: page(b0) })
        for (const y of [x, setPrintMargins({ safe: 7 })(x), fromJson(toJson(x)), front('plain')(x), applyStyle('minimal')(x)]) {
          expect(y.backCover?.laidOn, at).toEqual(page(b0))
          for (const d of (['split', 'framed', 'plain', 'illustrated'] as const).filter((q) => q !== effectiveBack(y).design)) expect(wrong(to(d)(y), mine), `${at} ${d}`).toEqual([])
        }
      }
    }
    // The back still follows the front, and a rebuild with nothing else to say leaves no note.
    const b = setPrintMargins({ safe: 10 })(built()), plain = (x: Book) => [back(x).background, back(x).paperColor, effectiveBack(x)]
    for (const op of [front('illustrated'), front('cloth'), applyStyle('minimal')]) expect(plain(op(b))).toEqual(plain(op(built())))
    expect(autoLayout(b, its).backCover).toBeUndefined()
    expect(to('same')(to('framed')(b)).backCover!.laidOn).toEqual(page(b))
    const big = setTrim(trimOf('A4'))(built())
    expect(big.backCover).toEqual({ laidOn: page(built()) })
    const own = built('8in'), look = applyLook({ ...captureLook(own), safe: 9 } as Look, { pageSize: true })(own)
    expect(look.backCover).toEqual({ laidOn: page(own) })
    // A change the old app made and did not note is still told by the lines first.
    const { backCover: _none, ...old } = setPrintMargins({ safe: 10 })(built())
    void _none
    expect(setPrintMargins({ safe: 7 })(old).backCover!.laidOn).toEqual(page(built()))
  })

  it('a part ticked between two margin changes is known by the page it was ticked on', () => {
    for (const size of [...SIZES, 'A5']) for (const base of [(b: Book) => b, to('kraft')]) for (const part of BACK_PARTS) for (const [m1, m2] of [[{ safe: 10 }, { gutterSafe: 20 }], [{ gutterSafe: 20 }, { safe: 10 }], [{ safe: 8, gutterSafe: 12 }, { bleed: 5 }]]) {
      const off = setPrintMargins(m1)(setBackPart(part, false, its)(base(built(size)))), on = setBackPart(part, true, its)(off)
      if (backParts(off, its)[part].problem) continue
      expect(ticks(on)).toContain(part)
      const x = setPrintMargins(m2)(on)
      for (const y of [x, fromJson(toJson(x))]) for (const d of ['split', 'framed', 'plain'] as const) expect(wrong(to(d)(y)), `${size} ${part} ${JSON.stringify([m1, m2])} ${d}`).toEqual([])
      if (part === 'photos') expect(to('split')(x).backCover!.strip, `${size} strip`).toBeUndefined()
      expect(to('plain')(x).backCover!.partsOn).toBeUndefined()
    }
    const b = setBackPart('until', true, its)(setPrintMargins({ safe: 10 })(setBackPart('until', false, its)(built())))
    const read = (v: unknown) => { const o = JSON.parse(toJson(b)); o.backCover.partsOn = v; return fromJson(JSON.stringify(o)).backCover!.partsOn }
    expect(read({ ...b.backCover!.partsOn, made: 7, hat: b.backCover!.laidOn })).toEqual(b.backCover!.partsOn)
    for (const bad of [7, {}, { until: { w: 0 } }]) expect(read(bad)).toBeUndefined()
  })

  it('a re-worded year is known by its own page once bars are ticked back beside it', () => {
    const margins = [setPrintMargins({ safe: 10 }), setPrintMargins({ safe: 5, gutterSafe: 15 }), setPrintMargins({ safe: 8, gutterSafe: 20 })]
    const b0 = to('kraft')(built()), year = line(b0, 'year')
    const worded = patch(b0, year.id, { text: 'Summer 2024' })
    const bars2 = (b: Book) => setBackPart('barcode', true, its)(drop(b, bars(b)!.id))
    const orders: [string, Op][] = [
      ['one change', (b) => bars2(margins[0](b))], ['two changes', (b) => bars2(margins[2](bars2(margins[0](b))))],
      ['there and back', (b) => bars2(margins[1](bars2(margins[0](b))))], ['another part after', (b) => setBackPart('until', true, its)(margins[2](setBackPart('until', false, its)(bars2(margins[0](b)))))],
    ]
    for (const [name, op] of orders) for (const open of [false, true]) for (const d of ['split', 'window', 'illustrated'] as const) {
      const b = op(worded)
      const x = to(d)(open ? fromJson(toJson(b)) : b), want = to(d)(built('8in', { safe: b.safe, gutterSafe: b.gutterSafe }))
      expect(text(x, year.id)!.text).toBe('Summer 2024')
      const at = text(x, year.id)!.box, w = line(want, 'year').box
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(at[k], `${name} ${d} ${k}`).toBeCloseTo(w[k], 6)
    }
    // A year made after the bars were ticked, on a page of its own: its bars and it, both ticked anew.
    const anew = setBackPart('barcode', true, its)(margins[0](setBackPart('barcode', false, its)(bars2(margins[2](worded)))))
    expect(line(to('split')(anew), 'year').box).toEqual(line(to('split')(built('8in', { safe: 10, gutterSafe: 20 })), 'year').box)
    // A year the owner moved stays all the same.
    const moved = patch(worded, year.id, { box: { ...year.box, x: year.box.x - 9 } })
    for (const [, op] of orders) expect(text(to('split')(op(moved)), year.id)!.box).toEqual({ ...year.box, x: year.box.x - 9 })
  })

  it('choosing a design lays the back out again when the page has changed since, also the design it shows', () => {
    const wider = setPrintMargins({ safe: 12, gutterSafe: 24 })
    const boxes = (b: Book) => (['blurb', 'until', 'facts', 'madeWith', 'year'] as const).map((k) => line(b, k)?.box)
    const fresh = (d: CoverDesign | 'same', f: CoverDesign) => boxes(to(d)(front(f)(built('8in', { safe: 12, gutterSafe: 24 }))))
    const near = (a: ReturnType<typeof boxes>, b: ReturnType<typeof boxes>, at: string) => a.forEach((box, i) => { for (const k of ['x', 'y', 'w', 'h'] as const) expect(box?.[k] ?? 0, `${at} ${i} ${k}`).toBeCloseTo(b[i]?.[k] ?? 0, 5) })
    // The design it shows by following the front.
    const follows = wider(front('split')(built()))
    near(boxes(to('plain')(follows)), fresh('plain', 'split'), 'following')
    near(boxes(to('same')(follows)), fresh('same', 'split'), 'still following')
    expect(to('same')(follows).backCover!.design).toBeUndefined()
    for (const d of ALL) {
      const own = to(d)(built()), b = wider(own), x = to(d)(b)
      near(boxes(x), fresh(d, 'kraft'), d)
      expect(to(d)(x), d).toBe(x)
      // With no page difference nothing happens, and a colour or a pattern still moves nothing.
      expect(to(d)(own), d).toBe(own)
      for (const op of [setBackColor('#ffffff', its), setBackPattern('stripes', its)]) expect(back(op(b)).elements.map((e) => e.box), d).toEqual(back(b).elements.map((e) => e.box))
      // Lines and photos the owner moved stay, and so does everything else of the owner's.
      const l = line(b, 'blurb'), hero = back(b).elements.find((e): e is PhotoEl => e.type === 'photo' && e.role === 'back-hero')
      let m = patch(b, l.id, { box: { ...l.box, x: l.box.x + 7 } })
      if (hero) m = patch(m, hero.id, { box: { ...hero.box, x: hero.box.x + 9 }, filter: 'bw' })
      const y = to(d)(m)
      expect(text(y, l.id)!.box, d).toEqual({ ...l.box, x: l.box.x + 7 })
      if (hero) expect(byId(y, hero.id), d).toMatchObject({ box: { ...hero.box, x: hero.box.x + 9 }, filter: 'bw' })
    }
  })

  it('choosing a collage again on another page size keeps its photos in their cells, a moved one just as far out of its own', () => {
    const b0 = to('collage')(built()), photos = (b: Book) => back(b).elements.filter((e): e is PhotoEl => e.type === 'photo' && e.role === 'back-hero')
    for (const slot of [0, 1, 2]) for (const size of ['A4', 'A4-landscape', 'A5'] as const) {
      const e = photos(b0)[slot], b = patch(b0, e.id, { box: { ...e.box, x: e.box.x + e.box.w * 0.2, w: e.box.w * 0.7 } })
      const x = to('collage')(setTrim(trimOf(size))(b)), cells = photoBoxes(x, effectiveBack(x), 'back').photos
      expect(photos(x).map((p) => p.id)).toEqual(photos(b).map((p) => p.id))
      photos(x).forEach((p, i) => {
        const c = cells[i], want = i === slot ? { ...c, x: c.x + c.w * 0.2, w: c.w * 0.7 } : c
        for (const k of ['x', 'y', 'w', 'h'] as const) expect(p.box[k], `${size} ${slot} ${i}`).toBeCloseTo(want[k], 6)
      })
      expect(coverPhotoIds(x, 'back')).toEqual(coverPhotoIds(b, 'back'))
      expect(to('collage')(x)).toBe(x)
    }
  })

  it('is noted by the back\'s own ops and rebuilds only, and read back cleaned', () => {
    const b0 = built(), page = { w: b0.trim.w, h: b0.trim.h, bleed: b0.bleed, safe: b0.safe, gutterSafe: b0.gutterSafe }
    expect(b0.backCover).toBeUndefined()
    expect(autoLayout(b0, its).backCover).toBeUndefined()
    expect(fillBackCover(its)(b0).backCover).toBeUndefined()
    for (const x of [to('kraft')(b0), to('split')(b0), setBackPart('until', false, its)(b0), autoLayout(to('split')(b0), its)]) {
      expect(x.backCover!.laidOn).toEqual(page)
      expect(fromJson(toJson(x)).backCover).toEqual(x.backCover)
    }
    const wide = setPrintMargins({ safe: 10 })(to('kraft')(b0))
    expect(setBackColor('#ffffff', its)(wide).backCover!.laidOn).toEqual(page)
    expect(to('plain')(wide).backCover!.laidOn).toEqual({ ...page, safe: 10 })
    const read = (v: unknown) => { const o = JSON.parse(toJson(to('kraft')(b0))); o.backCover.laidOn = v; return fromJson(JSON.stringify(o)).backCover!.laidOn }
    for (const bad of [7, {}, { ...page, w: 0 }, { ...page, safe: -1 }, { ...page, h: 'x' }, { w: 200, h: 200, bleed: 3 }]) expect(read(bad)).toBeUndefined()
  })
})

describe('the strip on narrow pages', () => {
  it('is the app\'s own until it is edited', () => {
    for (const size of ['A5', 'narrow', ...SIZES]) for (const n of [2, 3, 12]) {
      const b = built(size, {}, n)
      for (const d of ['photo', 'split', 'framed', 'window'] as const) {
        const x = to(d)(b), at = `${size} ${n} ${d}`
        expect(ticks(x), at).not.toContain('photos')
        expect(x.backCover!.strip, at).toBeUndefined()
        expect(x.backCover!.keptStrip, at).toBeUndefined()
        expect(wrong(x), at).toEqual([])
        // Ticked beside a photo the strip has other photos, each with a tilt and so a width of its own.
        expect(wrong(to('plain')(setBackPart('photos', true, its)(x))), at).toEqual([])
        for (const y of [to('same')(x), to('same')(to('illustrated')(x))]) {
          expect(wrong(y), at).toEqual([])
          expect(strip(y).map((e) => e.box), at).toEqual(strip(b).map((e) => e.box))
        }
      }
    }
  })

  it('with every photo moved alike it is the owner\'s', () => {
    for (const size of ['A5', 'A4'] as const) {
      const b0 = built(size), b = strip(b0).reduce((x, e) => patch(x, e.id, { box: { ...e.box, y: e.box.y + 4 } }), b0)
      for (const d of ALL) expect(strip(to('kraft')(to(d)(b))).map((e) => e.box), `${size} ${d}`).toEqual(strip(b).map((e) => e.box))
    }
  })

  it('a crew change or longer words above it are not an edit of it', () => {
    for (const size of ['A5', ...SIZES]) for (const op of [applyCrew(names(1)), applyCrew([{ id: 'x', name: 'Bartholomew Featherstonehaugh-Cholmondeley the Third of Somewhere' }]), setLanguage('de')]) {
      expect(strip(to('framed')(op(built(size)))), size).toEqual([])
    }
  })
})

describe('a strip put away through a page-size change', () => {
  const EDITS: [string, (p: PhotoEl) => Partial<Element>][] = [
    ['caption', () => ({ caption: 'MINE' })], ['moved', (p) => ({ box: { ...p.box, x: p.box.x + 5, y: p.box.y - 4 }, caption: 'MINE' })],
    ['moved far', (p) => ({ box: { ...p.box, x: p.box.x + 40, y: p.box.y + 30 }, caption: 'MINE' })],
  ]
  const PAIRS = [['8in', 'A4'], ['A4-landscape', 'A4'], ['A4-landscape', '8in'], ['A4-landscape', 'A5'], ['A4', 'A5'], ['8in', 'A4-landscape'], ['8in', 'narrow'], ['8in', '8in']]
  it.each(EDITS)('%s: survives the rebuild and comes back inside the safe area, arranged as it was', (name, edit) => {
    for (const [s1, s2] of PAIRS) for (const d of ['split', 'illustrated'] as const) {
      const b0 = built(s1), b = patch(b0, strip(b0)[1].id, edit(strip(b0)[1])), away = to('photo')(b)
      // One shown in a row with nothing else kept is made anew by a rebuild, like any strip on the page.
      if (!away.backCover!.keptStrip) continue
      const r = autoLayout(setTrim(trimOf(s2))(to(d)(away)), its), at = `${s1} ${s2} ${d}`
      expect([...strip(r), ...(r.backCover!.keptStrip ?? [])].some((e) => e.type === 'photo' && e.caption === 'MINE'), at).toBe(true)
      for (const y of [r, ...(r.backCover!.keptStrip ? [fillBackCover(its)(r)] : []), fromJson(toJson(r)), to('photo')(r)]) for (const home of ['plain', 'same'] as const) {
        const x = to(home)(y), now = strip(x), s = safeBox(x, pageSide(x.pages.length - 1))
        expect(now.map((e) => e.id), at).toEqual(strip(b).map((e) => e.id))
        expect(now[1].caption, at).toBe('MINE')
        for (const e of stripAll(x)) { const q = bounds(e); expect(q.x >= s.x - 1e-6 && q.y >= s.y - 1e-6 && q.x + q.w <= s.x + s.w + 1e-6 && q.y + q.h <= s.y + s.h + 1e-6, `${at} inside`).toBe(true) }
        if (name === 'caption') { expect(wrong(x), at).toEqual([]); continue }
        const gap = (l: PhotoEl[]) => { const k = l[0].box.w; return [1, 2].flatMap((i) => [(l[i].box.x - l[0].box.x) / k, (l[i].box.y - l[0].box.y) / k, l[i].box.w / k]) }
        gap(now).forEach((v, i) => expect(v, at).toBeCloseTo(gap(strip(b))[i], 5))
        expect(now[0].box.w, at).toBeLessThanOrEqual(strip(b)[0].box.w + 1e-6)
        if (s1 === s2) expect(stripAll(x), at).toEqual(stripAll(b))
      }
    }
  })

  it('whole-book frames and filters reach it', () => {
    const b0 = built(), away = to('split')(patch(b0, strip(b0)[0].id, { caption: 'MINE' }))
    const LOOKS: [Op, Partial<PhotoEl>][] = [[setAllPhotoFrames('round'), { frame: 'round' }], [setAllPhotoFilters('sepia'), { filter: 'sepia' }]]
    for (const [op, want] of LOOKS) for (const x of [to('kraft')(op(away)), to('kraft')(autoLayout(op(away), its))]) {
      expect(strip(x).map((e) => e.caption)).toEqual(['MINE', '', ''])
      for (const e of strip(x)) expect(e).toMatchObject(want)
    }
    const round = setAllPhotoFrames('round')(away)
    expect(setAllPhotoFrames('round')(round)).toBe(round)
    expect(strip(to('kraft')(setAllPhotoFilters(null)(setAllPhotoFilters('sepia')(away)))).every((e) => !('filter' in e))).toBe(true)
  })
})

describe('a photo moved within the strip', () => {
  it('keeps its place through the photo designs and back', () => {
    for (const size of [...SIZES, 'A5', 'narrow']) for (const change of [{ dy: 6 }, { dy: -5, rotation: 12 }]) {
      const b0 = built(size), p = strip(b0)[2], b = patch(b0, p.id, { box: { ...p.box, y: p.box.y + change.dy }, ...(change.rotation ? { rotation: change.rotation } : {}), caption: 'x' })
      const want = stripAll(b)
      for (const d of ALL) {
        const first = to(d)(b)
        for (const via of ALL) {
          const x = to(via)(first), at = `${size} ${d} ${via}`
          if (['photo', 'split', 'framed', 'window', 'collage'].includes(via)) expect(wrong(x), at).toEqual([])
          for (const y of [to('kraft')(x), to('same')(fromJson(toJson(x)))]) expect(stripAll(y), at).toEqual(want)
        }
      }
      const shown = to('framed')(b)
      if (strip(shown).length) expect(strip(to('kraft')(patch(shown, p.id, { caption: 'later' })))[2]).toMatchObject({ caption: 'later', box: strip(b)[2].box })
      if (strip(shown).length) expect(setBackPart('photos', false, its)(shown).backCover!.keptStrip).toBeUndefined()
    }
  }, 60_000)
})

describe('a strip the design shows in a row', () => {
  const arranged = (size: string) => { const b0 = built(size), p = strip(b0)[1]; return patch(b0, p.id, { box: { ...p.box, y: p.box.y + 6 }, caption: 'Us' }) }

  it('does not come back with another design once the owner deleted it, but does with a tick', () => {
    for (const size of ['A4', 'A5']) for (const d of ['split', 'framed', 'window'] as const) {
      const b = arranged(size), shown = to(d)(b)
      expect(strip(shown)).toHaveLength(3)
      const gone = strip(shown).reduce((x, e) => drop(x, e.id), shown)
      expect(stripAll(setBackPart('photos', true, its)(gone))).toEqual(stripAll(shown))
      for (const e of [...ALL, 'same'] as const) for (const f of ['kraft', 'plain', 'illustrated', 'framed', 'same'] as const) expect(strip(to(f)(to(e)(fromJson(toJson(gone))))), `${size} ${d} ${e} ${f}`).toEqual([])
      expect(stripAll(setBackPart('photos', true, its)(to('kraft')(gone)))).toEqual(stripAll(b))
    }
    // Put away for want of room is not deleted.
    const away = to('illustrated')(to('split')(arranged('8in')))
    expect(stripAll(to('kraft')(away))).toHaveLength(6)
  })

  it('keeps the owner\'s arrangement through a refill and a rebuild when one of its photos was nudged there', () => {
    for (const size of ['A4', 'A5']) for (const d of ['split', 'framed'] as const) for (const turn of [0, 7]) {
      const b = arranged(size), shown = to(d)(b), q = strip(shown)[2]
      const nudged = patch(shown, q.id, { box: { ...q.box, x: q.box.x + 1 }, rotation: q.rotation + turn, caption: 'later' })
      for (const x of [fillBackCover(its)(nudged), autoLayout(nudged, its)]) {
        expect(wrong(x), size).toEqual([])
        const y = strip(to('kraft')(x))
        expect(y.map((e) => [e.id, e.box]), `${size} ${d}`).toEqual(strip(b).map((e) => [e.id, e.box]))
        expect(y.map((e) => e.caption)).toEqual(['', 'Us', 'later'])
        const tape = stripAll(to('kraft')(x)).find((e) => e.id === `${q.id}.tape`)!, at = tapeFit(y[2].box.x + y[2].box.w / 2, y[2].box.y + y[2].box.h / 2, y[2].box.w, y[2].box.h, y[2].rotation)
        expect(tape.rotation).toBeCloseTo(at.rotation, 6)
        expect(tape.box.x).toBeCloseTo(at.box.x, 6)
      }
    }
  })
})

describe('a strip with a photo deleted', () => {
  it('comes back as it was left, gap included', () => {
    const b0 = built(), [one, , three] = strip(b0), b = drop(b0, one.id)
    for (const x of [b, patch(b, three.id, { caption: 'Us' }), patch(b, three.id, { rotation: 9 })]) for (const d of ['illustrated', 'framed'] as const) {
      const y = to('kraft')(to(d)(x))
      if (strip(y).some((e) => e.id === three.id)) expect(stripAll(y), d).toEqual(stripAll(x))
    }
    expect(strip(to('kraft')(to('framed')(patch(b, three.id, { rotation: 9 }))))).toEqual(strip(patch(b, three.id, { rotation: 9 })))
  })
})

describe('what is saved', () => {
  it('a part is read back only on the back\'s texts, and only a real one', () => {
    const b0 = built(), id = line(b0, 'year').id
    const read = (part: unknown, over: object = {}) => { const o = JSON.parse(toJson(b0)); const e = o.pages.at(-1).elements.find((x: Element) => x.id === id); Object.assign(e, { part }, over); return text(fromJson(JSON.stringify(o)), id)! }
    for (const p of BACK_PARTS) expect(read(p).part).toBe(p)
    for (const bad of ['year', 7, null, {}, ['made']]) expect('part' in read(bad)).toBe(false)
    expect('part' in read('made', { role: 'body' })).toBe(false)
  })

  it('the places noted for the owner\'s words are cleaned one by one', () => {
    const b0 = to('split')(built()), b = to('window')(patch(b0, line(b0, 'until').id, { text: 'See you in 2025' }))
    const noted = b.backCover!.laid!
    expect(noted.until).toEqual({ box: text(b, line(b, 'until').id)!.box, pt: expect.any(Number) })
    expect(fromJson(toJson(b)).backCover).toEqual(b.backCover)
    const read = (v: unknown) => { const o = JSON.parse(toJson(b)); o.backCover.laid = v; return fromJson(JSON.stringify(o)).backCover!.laid }
    for (const bad of [7, [], {}, { until: 7 }, { until: { box: noted.until!.box, pt: -1 } }, { until: { pt: 9 } }, { photos: noted.until }]) expect(read(bad)).toBeUndefined()
    expect(read({ until: noted.until, made: 7 })).toEqual({ until: noted.until })
  })
})

describe('a page that does not match its saved choice', () => {
  const half = (base: CoverDesign, choice: object): Book => { const o = JSON.parse(toJson(to(base)(built()))); o.backCover = choice; return fromJson(JSON.stringify(o)) }
  it('is put right by choosing the design again, and only then', () => {
    for (const base of ALL) for (const design of ALL.filter((d) => d !== base)) {
      const at = `${base} saved as ${design}`, b = half(base, { design }), x = to(design)(b), want = to(design)(built())
      const look = (y: Book) => { const { background, pattern, illustration } = back(y); return { background, pattern, illustration } }
      expect(look(x), at).toEqual(look(want))
      expect(coverPhotoIds(x, 'back').length, at).toBe(coverPhotoIds(want, 'back').length)
      const covers = photoBoxes(x, effectiveBack(x), 'back').photos
      for (const e of texts(x)) for (const c of covers) expect(overlap(e.box, c), at).toBe(false)
      expect(to(design)(x), at).toBe(x)
    }
  })

  it('a Cloth back keeps its cloth\'s colour, not the page\'s old one', () => {
    for (const base of ALL.filter((d) => d !== 'cloth')) {
      expect(back(to('cloth')(half(base, { design: 'cloth', clothColor: '#6e2a35' }))).paperColor, base).toBe('#6e2a35')
      expect(back(to('cloth')(half(base, { design: 'cloth' }))), base).toMatchObject({ background: 'cloth', paperColor: '#3a3a3c' })
    }
  })
})

describe('any order of changes', () => {
  // The page itself is the measure: a line is known by the id it had when the app made it.
  const NAME = (e: Element): BackPart | null => {
    if (e.type === 'photo') return e.role === 'back-photo' ? 'photos' : null
    if (e.type === 'doodle') return e.role === 'back-barcode' ? 'barcode' : null
    if (e.type !== 'text' || (e.role !== 'back-line' && e.role !== 'back-blurb')) return null
    if (e.role === 'back-blurb') return 'blurb'
    return e.said?.key === 'until' ? 'until' : e.said?.key === 'facts' ? 'facts' : e.said?.key === 'madeWith' ? 'made' : 'barcode'
  }
  it('keeps every line and edit, ticks what is on the page and leaves no line unreadable', () => {
    const rng = (s: number) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const bases = [...SIZES, 'A5', 'narrow'].map((s) => built(s))
    for (let seed = 0; seed < 120; seed++) {
      const r = rng(seed), pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]
      let b = pick(bases)
      const log: string[] = [], known = new Map<string, BackPart>(), edits = new Map<string, Partial<TextEl>>(), sized = new Set<string>(), moved = new Set<string>(), placedBy = new Map<string, unknown>()
      // A translated or re-worded line keeps its box until the next design: "Until" may then be too wide, or narrow, for "Made with" beside it.
      let stale = false, spoken = false, wiped = false
      const learn = () => { for (const e of back(b).elements) { const n = NAME(e); if (n && !known.has(e.id)) known.set(e.id, n) } }
      learn()
      for (let i = 0; i < 25; i++) {
        // Half of them start with changes by hand and of the margins, on a back that follows the front.
        const k = seed % 2 && i < 3 ? 0.66 + 0.16 * r() : r(), was = b, before = ticks(b)
        let off: BackPart | null = null, fresh = false, gone: string | null = null
        if (k < 0.3) { const d = pick([...ALL, 'same'] as const); log.push(d); b = to(d)(b); expect(to(d)(b), log.join(' > ')).toBe(b); stale = false }
        else if (k < 0.4) { const d = pick(ALL); log.push(`front ${d}`); b = front(d)(b) }
        else if (k < 0.45) { const c = pick(['#ffffff', '#123456', '#b5d3e2']); log.push(c); b = setCoverColor(c)(setBackColor(c, its)(b)) }
        else if (k < 0.52) { const s = pick(['diary', 'minimal', 'vintage', 'scrapbook'] as const); log.push(s); b = applyStyle(s)(b); if (b !== was) for (const e of edits.values()) delete e.sizePt /* it is scaled to the new font */ }
        else if (k < 0.62) { const l = pick(LANGS); log.push(l); b = setLanguage(l)(b); spoken ||= b !== was }
        else if (k < 0.66) { const n = pick([1, 3, 7]); log.push(`crew ${n}`); b = applyCrew(names(n))(b); for (const [id, e] of edits) if (known.get(id) === 'blurb') delete e.sizePt /* fitted anew, as ever */ }
        else if (k < 0.68) { const m = pick([{ safe: 10 }, { gutterSafe: 20 }, { safe: 5, gutterSafe: 15 }]); log.push(JSON.stringify(m)); b = setPrintMargins(m)(b); stale ||= b !== was }
        else if (k < 0.7) { const s = pick([...SIZES, 'A5', 'narrow']); log.push(s); b = autoLayout(setTrim(trimOf(s))(b), its); fresh = true }
        else if (k < 0.72) {
          log.push('move all')
          for (const e of movable(b)) { b = patch(b, e.id, { box: { ...e.box, x: e.box.x + 3, y: e.box.y - 4 } }); sized.add(e.id); moved.add(e.id); placedBy.set(e.id, byId(b, e.id)!.box) }
        } else if (k < 0.74 && movable(b).length) {
          const e = pick(movable(b))
          log.push(`move ${known.get(e.id)}`); b = patch(b, e.id, { box: { ...e.box, x: e.box.x + 6, y: e.box.y - 9 } }); sized.add(e.id); moved.add(e.id); placedBy.set(e.id, byId(b, e.id)!.box)
        } else if (k < 0.78 && texts(b).length) {
          const e = pick(texts(b)), change: Partial<TextEl> = pick([{ text: `Words ${i}` }, { color: `#ff00${10 + i}` }, { font: 'shadows' as const }, { sizePt: 10.013 + i / 7 }])
          log.push(`edit ${known.get(e.id)} ${Object.keys(change)[0]}`); b = patch(b, e.id, change); spoken ||= !!change.text; if (change.sizePt) { sized.add(e.id); placedBy.set(e.id, e.box) } edits.set(e.id, { ...edits.get(e.id), ...change })
        } else if (k < 0.79 && strip(b).length) { log.push('delete strip'); b = strip(b).reduce((x, e) => drop(x, e.id), b); wiped = true }
        else if (k < 0.82 && movable(b).length) { const e = pick(movable(b)); gone = e.id; log.push(`delete ${known.get(e.id)}`); b = drop(b, e.id); edits.delete(e.id) }
        else if (k < 0.92) { const p = pick(BACK_PARTS), tick = r() < 0.5; log.push(`${tick ? '+' : '-'}${p}`); b = setBackPart(p, tick, its)(b); if (!tick) off = p; if (p === 'photos') wiped = false }
        else if (k < 0.95) { log.push('refill'); b = fillBackCover(its)(b); fresh = true }
        else { log.push('open'); b = fromJson(toJson(b)); expect(b, log.join(' > ')).toEqual(was) }
        learn()
        if (fresh) wiped = false
        const at = `seed ${seed}: ${was.trim.preset} ${log.join(' > ')}`, els = back(b).elements, now = ticks(b)
        const onPage = new Set(els.flatMap((e) => known.get(e.id) ?? []))
        if (!els.some((e) => e.type === 'doodle') && !els.some((e) => e.type === 'text' && e.text === '2024' && known.get(e.id) === 'barcode')) onPage.delete('barcode')
        expect(now, at).toEqual(BACK_PARTS.filter((p) => onPage.has(p)))
        // A strip the owner deleted comes back with a tick or a refill only.
        if (wiped) expect(strip(b), at).toEqual([])
        for (const p of b.backCover?.off ?? []) expect(now, at).not.toContain(p)
        // Only an untouched line with no room in the new design may go, and it is noted.
        if (!fresh) for (const p of before) if (!now.includes(p) && p !== off && p !== 'photos' && !(p === 'barcode' && log.at(-1) === 'edit barcode text') && !(gone && known.get(gone) === p)) expect(b.backCover?.taken, `${p} gone ${at}`).toContain(p)
        if (!b.backCover?.design && !was.backCover?.taken) expect(b.backCover?.taken, at).toBeUndefined()
        const ids = new Set(els.map((e) => e.id))
        for (const [id, change] of edits) {
          if (!ids.has(id) && (fresh || (off && known.get(id) === off))) { edits.delete(id); continue }
          expect(byId(b, id), `${known.get(id)} ${at}`).toMatchObject(change)
        }
        if (fresh) placedBy.clear()
        const crewed = log.at(-1)!.startsWith('crew')
        for (const [id, box] of placedBy) {
          const e = byId(b, id)
          if (!e) placedBy.delete(id)
          // A crew change fits the blurb anew, which undoes the owner's size but not the owner's place.
          else if (crewed && known.get(id) === 'blurb') { if (moved.has(id)) placedBy.set(id, e.box); else placedBy.delete(id) }
          else expect(e.box, `${known.get(id)} moved ${at}`).toEqual(box)
        }
        const color = roleDefault(b.theme, effectiveBack(b), 'back-line', 'back').color
        for (const e of texts(b)) if (!edits.get(e.id)?.color) expect(e.color, `${known.get(e.id)} ${at}`).toBe(color)
        expect(new Set(els.map((e) => e.id)).size, at).toBe(els.length)
        // What the owner did not size is over no photo of the design and over nothing else the app placed.
        const placed = els.filter((e) => known.has(e.id) && !sized.has(e.id)), covers = photoBoxes(b, effectiveBack(b), 'back').photos
        if (fresh || effectiveBack(b).design !== effectiveBack(was).design && b.pages.at(-1) !== was.pages.at(-1) && !log.at(-1)!.startsWith('front') && !['diary', 'minimal', 'vintage', 'scrapbook'].includes(log.at(-1)!)) stale = spoken = false
        const s = safeBox(b, pageSide(b.pages.length - 1))
        if (!stale) placed.forEach((e, j) => {
          const q = bounds(e)
          expect(q.x >= s.x - 1e-6 && q.y >= s.y - 1e-6 && q.x + q.w <= s.x + s.w + 1e-6 && q.y + q.h <= s.y + s.h + 1e-6, `${known.get(e.id)} outside ${at}`).toBe(true)
          for (const c of covers) expect(overlap(bounds(e), c), `${known.get(e.id)} over the photo ${at}`).toBe(false)
          for (const o of placed.slice(j + 1)) if (known.get(o.id) !== known.get(e.id) && !(spoken && known.get(e.id) === 'until' && known.get(o.id) === 'made')) expect(overlap(bounds(e), bounds(o)), `${known.get(e.id)} over ${known.get(o.id)} ${at}`).toBe(false)
        })
      }
    }
  }, 60_000)
})

describe('Same as front, already chosen, after a margin changed', () => {
  it('lays the parts out for the margins and keeps the paper or photo the owner put on the back', () => {
    const its = Array.from({ length: 8 }, (_, i): MediaItem => ({ id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-05T0${i}:00:00`, camera: 'c', orientation: 1, width: 4000, height: 3000 }))
    const b0 = autoLayout({ ...newBook('Goa', 'A'), photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
    const backOf = (b: Book) => b.pages.find((p) => p.kind === 'back')!
    const boxes = (b: Book) => backOf(b).elements.map((e) => e.box)
    const asBuilt = setBackDesign('same', its)(setPrintMargins({ safe: 10 })(b0))
    expect(boxes(asBuilt)).not.toEqual(boxes(b0))
    for (const paper of [{ background: 'photo', bgPhotoId: 'p3', bgFade: 0.2 }, { background: 'dotted' }, { background: 'plain', paperColor: '#aabbcc' }] as const) {
      const old = setPagePaper(backOf(b0).id, paper)(b0), out = setBackDesign('same', its)(setPrintMargins({ safe: 10 })(old))
      const { elements: _e, ...was } = backOf(old), { elements: _f, ...is } = backOf(out)
      void _e; void _f
      expect(is).toEqual(was)
      expect(boxes(out)).toEqual(boxes(asBuilt))
      expect(setBackDesign('same', its)(out)).toBe(out)
    }
  })
})
