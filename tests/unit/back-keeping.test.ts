// What the back cover keeps of the owner's: lines re-worded, resized, moved or translated, an edited year, and a small
// photo strip with no room; and that a page not matching its saved choice is put right.
import { describe, expect, it } from 'vitest'
import { contrast } from '../../src/core/coverColour'
import { applyCrew } from '../../src/core/crew'
import { setLanguage } from '../../src/core/language'
import type { LangId } from '../../src/core/lang'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { backParts, fillBackCover, setBackPart } from '../../src/core/layout/backCover'
import { photoBoxes } from '../../src/core/layout/coverLayout'
import { rotatedBounds } from '../../src/core/layout/diary'
import { applyStyle, coverPhotoIds, setBackColor, setBackDesign, setCoverColor, setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { BACK_PARTS, newBook, type BackPart, type Book, type Box, type CoverDesign, type Element, type Page } from '../../src/core/model'
import { brightenPhotos, History, removeElement, setAllPhotoFilters, setAllPhotoFrames, updateElement, type Op } from '../../src/core/ops'
import { fromJson, relink, toJson } from '../../src/core/serialize'
import { effectiveBack, roleDefault } from '../../src/core/styles'
import { PAGE_PRESETS } from '../../src/core/units'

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
const trimOf = (preset: string): Book['trim'] => ({ w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset })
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
    expect(ticks(b)).toContain('barcode')
    const x = setBackPart('barcode', true, its)(b)
    expect(text(x, y.id)).toEqual(text(b, y.id))
    expect(bars(x)!.box).toEqual(bars(b0)!.box)
    expect(texts(x)).toHaveLength(texts(b0).length)
    expect(setBackPart('barcode', true, its)(x)).toBe(x)
  })

  it('counts as ticked while either is there, and unticking removes both', () => {
    const b0 = built(), y = line(b0, 'year').id
    for (const b of [b0, drop(b0, y), drop(b0, bars(b0)!.id)]) {
      expect(ticks(b)).toContain('barcode')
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
    const bases = SIZES.map((s) => built(s))
    for (let seed = 0; seed < 120; seed++) {
      const r = rng(seed), pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]
      let b = pick(bases)
      const log: string[] = [], known = new Map<string, BackPart>(), edits = new Map<string, Partial<TextEl>>(), sized = new Set<string>()
      const learn = () => { for (const e of back(b).elements) { const n = NAME(e); if (n && !known.has(e.id)) known.set(e.id, n) } }
      learn()
      for (let i = 0; i < 25; i++) {
        const k = r(), was = b, before = ticks(b)
        let off: BackPart | null = null, fresh = false, gone: string | null = null
        if (k < 0.3) { const d = pick([...ALL, 'same'] as const); log.push(d); b = to(d)(b); expect(to(d)(b), log.join(' > ')).toBe(b) }
        else if (k < 0.4) { const d = pick(ALL); log.push(`front ${d}`); b = front(d)(b) }
        else if (k < 0.45) { const c = pick(['#ffffff', '#123456', '#b5d3e2']); log.push(c); b = setCoverColor(c)(setBackColor(c, its)(b)) }
        else if (k < 0.52) { const s = pick(['diary', 'minimal', 'vintage', 'scrapbook'] as const); log.push(s); b = applyStyle(s)(b); if (b !== was) for (const e of edits.values()) delete e.sizePt /* it is scaled to the new font */ }
        else if (k < 0.62) { const l = pick(LANGS); log.push(l); b = setLanguage(l)(b) }
        else if (k < 0.66) { const n = pick([1, 3, 7]); log.push(`crew ${n}`); b = applyCrew(names(n))(b); for (const [id, e] of edits) if (known.get(id) === 'blurb') delete e.sizePt /* fitted anew, as ever */ }
        else if (k < 0.78 && texts(b).length) {
          const e = pick(texts(b)), change: Partial<TextEl> = pick([{ text: `Words ${i}` }, { color: `#ff00${10 + i}` }, { font: 'shadows' as const }, { sizePt: 10.013 + i / 7 }])
          log.push(`edit ${known.get(e.id)} ${Object.keys(change)[0]}`); b = patch(b, e.id, change); if (change.sizePt) sized.add(e.id); edits.set(e.id, { ...edits.get(e.id), ...change })
        } else if (k < 0.82 && texts(b).length) { const e = pick(texts(b)); gone = e.id; log.push(`delete ${known.get(e.id)}`); b = drop(b, e.id); edits.delete(e.id) }
        else if (k < 0.92) { const p = pick(BACK_PARTS), tick = r() < 0.5; log.push(`${tick ? '+' : '-'}${p}`); b = setBackPart(p, tick, its)(b); if (!tick) off = p }
        else if (k < 0.95) { log.push('refill'); b = fillBackCover(its)(b); fresh = true }
        else { log.push('open'); b = fromJson(toJson(b)); expect(b, log.join(' > ')).toEqual(was) }
        learn()
        const at = `seed ${seed}: ${was.trim.preset} ${log.join(' > ')}`, els = back(b).elements, now = ticks(b)
        const onPage = new Set(els.flatMap((e) => known.get(e.id) ?? []))
        expect(now, at).toEqual(BACK_PARTS.filter((p) => onPage.has(p)))
        for (const p of b.backCover?.off ?? []) expect(now, at).not.toContain(p)
        // Only an untouched line with no room in the new design may go, and it is noted.
        if (!fresh) for (const p of before) if (!now.includes(p) && p !== off && p !== 'photos' && !(gone && known.get(gone) === p)) expect(b.backCover?.taken, `${p} gone ${at}`).toContain(p)
        if (!b.backCover?.design && !was.backCover?.taken) expect(b.backCover?.taken, at).toBeUndefined()
        const ids = new Set(els.map((e) => e.id))
        for (const [id, change] of edits) {
          if (!ids.has(id) && (fresh || (off && known.get(id) === off))) { edits.delete(id); continue }
          expect(byId(b, id), `${known.get(id)} ${at}`).toMatchObject(change)
        }
        const color = roleDefault(b.theme, effectiveBack(b), 'back-line', 'back').color
        for (const e of texts(b)) if (!edits.get(e.id)?.color) expect(e.color, `${known.get(e.id)} ${at}`).toBe(color)
        expect(new Set(els.map((e) => e.id)).size, at).toBe(els.length)
        // What the owner did not size is over no photo of the design and over nothing else the app placed.
        const placed = els.filter((e) => known.has(e.id) && !sized.has(e.id)), covers = photoBoxes(b, effectiveBack(b), 'back').photos
        placed.forEach((e, j) => {
          for (const c of covers) expect(overlap(bounds(e), c), `${known.get(e.id)} over the photo ${at}`).toBe(false)
          for (const o of placed.slice(j + 1)) if (known.get(o.id) !== known.get(e.id)) expect(overlap(bounds(e), bounds(o)), `${known.get(e.id)} over ${known.get(o.id)} ${at}`).toBe(false)
        })
      }
    }
  }, 60_000)
})
