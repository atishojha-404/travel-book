// The back cover's own design: following the front or not, where the parts go in every design and page size, the
// tick boxes, its photos, and what a design change, a refill and a rebuild keep.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COVER_COLOURS, contrast } from '../../src/core/coverColour'
import { applyCrew } from '../../src/core/crew'
import { setLanguage } from '../../src/core/language'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { backElements, backParts, fillBackCover, setBackPart } from '../../src/core/layout/backCover'
import { rotatedBounds } from '../../src/core/layout/diary'
import { bestMoments } from '../../src/core/layout/specialPages'
import { pageSide } from '../../src/core/layout/spreads'
import {
  applyStyle, coverHeroId, coverPhotoIds, setBackCollageCount, setBackColor, setBackDesign, setBackPattern, setBackPhoto, setCollageCount, setCoverColor,
  setCoverDesign, setCoverPattern, setCoverPhoto,
} from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { BACK_PARTS, newBook, type BackPart, type Book, type Box, type CoverDesign, type Element, type FontId, type Page, type StyleId } from '../../src/core/model'
import { History, addElement, removeElement, updateElement } from '../../src/core/ops'
import { BACK_BAND_FRACTION, paperSpec } from '../../src/core/paper'
import { layoutText } from '../../src/core/pdf/text'
import { fromJson, toJson } from '../../src/core/serialize'
import { CLOTH_COLOURS, CREAM, KRAFT, PAPER } from '../../src/core/style'
import { STYLES, effectiveBack } from '../../src/core/styles'
import { PAGE_PRESETS, mmToPt, safeBox } from '../../src/core/units'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>

const ALL: CoverDesign[] = ['kraft', 'cloth', 'plain', 'photo', 'split', 'framed', 'window', 'collage', 'pattern', 'illustrated']
const OWN_PHOTO = ['photo', 'split', 'framed', 'window', 'collage'] as const
const PLACED = ['split', 'framed', 'window', 'collage'] as const
const NO_PHOTO = ['kraft', 'cloth', 'plain', 'pattern', 'illustrated'] as const
const STYLE_IDS = Object.keys(STYLES) as StyleId[]

const items = (n: number): MediaItem[] => Array.from({ length: n }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T0${1 + (i % 4)}:00:00`,
  camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
const its = items(12)
const crew = ['Asha', 'Ben', 'Chitra', 'Dev'].map((name, i) => ({ id: `c${i}`, name }))
function unbuilt(n = 12, patch: Partial<Book> = {}): Book {
  const photos = items(n)
  return { ...newBook('Goa 2024', 'Atish'), crew, photos: photos.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: photos.map((i) => i.id), ...patch }
}
const built = (n = 12, patch: Partial<Book> = {}) => autoLayout(unbuilt(n, patch), items(n))
const trimOf = (preset: string): Book['trim'] => ({ w: PAGE_PRESETS[preset].w, h: PAGE_PRESETS[preset].h, preset })
const back = (b: Book): Page => b.pages.find((p) => p.kind === 'back')!
const backSide = (b: Book) => pageSide(b.pages.findIndex((p) => p.kind === 'back'))
const to = (design: CoverDesign | 'same', opts: Parameters<typeof setBackDesign>[2] = {}) => setBackDesign(design, its, opts)
const texts = (b: Book) => back(b).elements.filter((e): e is TextEl => e.type === 'text')
const heroes = (b: Book) => back(b).elements.filter((e): e is PhotoEl => e.type === 'photo' && e.role === 'back-hero')
const strip = (b: Book) => back(b).elements.filter((e): e is PhotoEl => e.type === 'photo' && e.role === 'back-photo')
const patchBack = (b: Book, id: string, patch: Partial<Element>): Book => updateElement(back(b).id, id, patch)(b)
const said = (b: Book, key: string) => texts(b).find((e) => e.said?.key === key)!
const bars = (b: Book) => back(b).elements.find((e) => e.type === 'doodle' && e.role === 'back-barcode')!
const year = (b: Book) => texts(b).find((e) => e.role === 'back-line' && !e.said)!
const ticks = (b: Book) => { const p = backParts(b, its); return BACK_PARTS.filter((k) => p[k].on) }
const paper = (b: Book) => { const { background, paperColor, bgPhotoId, pattern, illustration } = back(b); return { background, paperColor, bgPhotoId, pattern, illustration } }
/** Elements without what differs between two alike: ids, the tape colours that go by them, and which part a line notes it is. */
const anon = (els: Element[]) => els.map(({ id: _id, ...e }) => {
  if (e.type === 'tape') return { ...e, color: '' }
  if (e.type !== 'text') return e
  const { part: _part, ...rest } = e
  return rest
})
/** What each app-made element is, for messages and for comparing pages. */
const partName = (e: Element): string => (e.type === 'text' ? e.said?.key ?? 'year' : e.type === 'photo' ? e.role ?? 'photo' : e.type)

const inside = (a: Box, s: Box) => a.x >= s.x - 1e-6 && a.y >= s.y - 1e-6 && a.x + a.w <= s.x + s.w + 1e-6 && a.y + a.h <= s.y + s.h + 1e-6
const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6
const bounds = (e: Element) => rotatedBounds(e.box, e.rotation)

const mine: Element[] = [
  { id: 'mine-photo', type: 'photo', box: { x: 40, y: 90, w: 30, h: 30 }, rotation: 5, photoId: 'p5', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'border' },
  { id: 'mine-text', type: 'text', box: { x: 40, y: 130, w: 60, h: 10 }, rotation: 0, text: 'By us', font: 'kalam', sizePt: 14, color: '#112233', align: 'left' },
  { id: 'mine-tape', type: 'tape', rotation: 7, box: { x: 80, y: 120, w: 20, h: 7 }, color: '#abcdef' },
]
const withMine = (b: Book) => mine.reduce((x, e) => addElement(back(b).id, e)(x), b)
const mineOf = (b: Book) => back(b).elements.filter((e) => e.id.startsWith('mine'))

describe('following the front', () => {
  const FRONTS: [CoverDesign, Partial<Page>][] = [
    ['kraft', { background: 'kraft' }], ['cloth', { background: 'cloth', paperColor: CLOTH_COLOURS.burgundy }],
    ['photo', { background: 'plain', paperColor: CLOTH_COLOURS.charcoal }], ['illustrated', { background: 'plain', paperColor: PAPER }],
    ...(['plain', 'split', 'framed', 'window', 'collage'] as const).map((d): [CoverDesign, Partial<Page>] => [d, { background: 'plain', paperColor: '#1f6b6b' }]),
    ['pattern', { background: 'plain', paperColor: '#1f6b6b', pattern: 'dots' }],
  ]
  const front = (d: CoverDesign) => setCoverDesign(d, { items: its, ...(d === 'cloth' ? { clothColor: CLOTH_COLOURS.burgundy } : {}), color: '#1f6b6b', pattern: 'dots' })

  it.each(FRONTS)('%s gives the back the paper of the spec, before and after it had its own design', (d, want) => {
    const all = { background: undefined, paperColor: undefined, bgPhotoId: undefined, pattern: undefined, illustration: undefined, ...want }
    const b = front(d)(built())
    expect(paper(b)).toEqual(all)
    expect(b.backCover?.design).toBeUndefined()
    for (const own of ALL) {
      const there = to(own, { color: '#ffffff' })(b)
      const again = to('same')(there)
      expect(again.backCover?.design).toBeUndefined()
      expect(paper(again), own).toEqual(all)
      expect(anon(back(again).elements), own).toEqual(anon(back(b).elements))
      // Following once more, it changes with the front.
      expect(paper(front('kraft')(again)).background).toBe('kraft')
    }
  })

  it('a rebuild of a following back is what switching gave', () => {
    for (const [d] of FRONTS) {
      const b = front(d)(built())
      expect(paper(autoLayout(b, its)), d).toEqual(paper(b))
    }
  })

  it('says what the front implies, or its own choice', () => {
    expect(effectiveBack(built())).toEqual({ design: 'kraft' })
    expect(effectiveBack(front('cloth')(built()))).toEqual({ design: 'cloth', clothColor: CLOTH_COLOURS.burgundy })
    expect(effectiveBack(front('collage')(built()))).toEqual({ design: 'plain', color: '#1f6b6b' })
    expect(effectiveBack(front('pattern')(built()))).toEqual({ design: 'pattern', color: '#1f6b6b', pattern: 'dots' })
    expect(effectiveBack({ ...built(), backCover: { off: ['made'] } })).toEqual({ design: 'kraft' })
    expect(effectiveBack(to('window')(built()))).toMatchObject({ design: 'window', color: COVER_COLOURS.navy })
  })

  it('an older cloth book, whose colour is only on its cover page, gives that colour', () => {
    const b0 = built(12, { cover: { design: 'cloth', clothColor: CLOTH_COLOURS.navy } })
    expect(effectiveBack({ ...b0, cover: { design: 'cloth' } })).toEqual({ design: 'cloth', clothColor: CLOTH_COLOURS.navy })
  })

  it('its own design stays when the front, its colour, its photos or the book style change', () => {
    for (const d of ALL) {
      const b = to(d, { color: '#f3d98b' })(built())
      for (const op of [
        front('illustrated'), front('plain'), front('photo'), (x: Book) => setCoverColor('#ffffff')(front('plain')(x)),
        (x: Book) => setCoverPattern('stripes')(front('pattern')(x)), (x: Book) => setCollageCount(2, its)(front('collage')(x)), setCoverPhoto('p7'),
      ]) expect(back(op(b)), d).toBe(back(b))
      for (const s of STYLE_IDS) {
        const x = applyStyle(s)(b)
        expect(paper(x), `${d} ${s}`).toEqual(paper(b))
        expect(x.backCover).toEqual(b.backCover)
        // The words take the style's fonts, and a colour that reads on this back.
        expect(said(x, 'until').font).toBe(STYLES[s].headingFont)
        const fresh = backElements(x, its, backSide(x))
        for (const e of fresh) if (e.type === 'text') expect(said(x, 'until').color).toBe(e.color)
        const bar = bars(x), freshBar = fresh.find((e) => e.type === 'doodle')!
        if (bar.type === 'doodle' && freshBar.type === 'doodle') expect(bar.strokes).toEqual(freshBar.strokes)
      }
    }
  })
})

describe('where the parts go', () => {
  /** The part of the page a design leaves for the words. */
  function freeArea(b: Book, d: CoverDesign): Box {
    const s = safeBox(b, backSide(b)), H = b.trim.h
    const rows = (from: number, until: number) => { const y = Math.max(s.y, from); return { ...s, y, h: Math.min(s.y + s.h, until) - y } }
    if (d === 'photo') return rows((1 - BACK_BAND_FRACTION) * H, H)
    if (d === 'illustrated') return rows(0, H / 3)
    return rows(Math.max(0, ...heroes(b).map((e) => e.box.y + e.box.h)), H)
  }

  for (const preset of Object.keys(PAGE_PRESETS)) for (const d of ALL) {
    it(`${preset} ${d}: every part in the free area and over nothing else, all ticked`, () => {
      for (const theme of ['diary', 'minimal'] as const) for (const lang of [undefined, 'de', 'hi'] as const) for (const count of d === 'collage' ? [2, 3, 4] as const : [3] as const) {
        let b = to(d)(built(12, { trim: trimOf(preset), theme, ...(lang ? { lang } : {}) }))
        b = setBackCollageCount(count, its)(b)
        for (const part of BACK_PARTS) b = setBackPart(part, true, its)(b)
        const parts = backParts(b, its)
        for (const part of BACK_PARTS) expect(parts[part].on, part).toBe(parts[part].problem === null)
        expect(ticks(b)).toEqual(expect.arrayContaining(['blurb', 'facts', 'barcode', 'until']))
        const area = freeArea(b, d)
        const els = back(b).elements.filter((e) => !(e.type === 'photo' && e.role === 'back-hero'))
        for (const e of els) expect(inside(bounds(e), area), `${theme} ${lang} ${partName(e)}`).toBe(true)
        // The tape lies on its photo; everything else is apart.
        const apart = [...els.filter((e) => e.type !== 'tape'), ...heroes(b)]
        apart.forEach((e, i) => apart.slice(i + 1).forEach((o) => {
          if (e.type === 'photo' && o.type === 'photo' && e.role === o.role) return
          expect(overlap(bounds(e), bounds(o)), `${theme} ${lang} ${partName(e)} over ${partName(o)}`).toBe(false)
        }))
      }
    })
  }

  it('the facts are above the closing row in every design, with the strip over them and the blurb clear of the photo', () => {
    for (const preset of ['8in', 'A4', 'A4-landscape']) for (const d of ALL) {
      const b = setBackPart('photos', true, its)(to(d)(built(12, { trim: trimOf(preset) }))), at = `${preset} ${d}`
      const facts = said(b, 'facts').box, bar = bars(b).box, blurb = said(b, 'blurb').box
      expect(bar.y - (facts.y + facts.h), at).toBeCloseTo(4)
      for (const e of back(b).elements) if (e.type === 'photo' && e.role === 'back-photo') {
        expect(bounds(e).y, at).toBeGreaterThan(blurb.y + blurb.h)
        expect(bounds(e).y + bounds(e).h, at).toBeLessThan(facts.y)
      }
    }
  })

  it('gives the photos the back\'s sizes, at the top', () => {
    for (const preset of ['8in', 'A4', 'A4-landscape']) {
      const b0 = built(12, { trim: trimOf(preset) })
      const { trim: { w: W, h: H }, bleed: bl } = b0
      const box = (d: CoverDesign) => heroes(to(d)(b0))[0].box
      expect(box('split')).toEqual({ x: -bl, y: -bl, w: W + 2 * bl, h: H / 2 + bl })
      expect([box('framed').w, box('framed').h]).toEqual([expect.closeTo(0.76 * W), expect.closeTo(0.42 * H)])
      expect([box('window').w, box('window').h]).toEqual([expect.closeTo(0.44 * Math.min(W, H)), expect.closeTo(0.44 * Math.min(W, H))])
      for (const d of ['framed', 'window'] as const) expect(box(d).x + box(d).w / 2).toBeCloseTo(W / 2)
      for (const n of [2, 3, 4] as const) {
        const c = heroes(setBackCollageCount(n, its)(to('collage')(b0)))
        expect(c).toHaveLength(n)
        expect(Math.max(...c.map((e) => e.box.y + e.box.h))).toBeCloseTo(H / 2)
        expect(Math.min(...c.map((e) => e.box.x))).toBe(-bl)
      }
      expect(heroes(to('window')(b0))[0].frame).toBe('round')
      expect(heroes(to('framed')(b0))[0]).toMatchObject({ frame: 'none', rotation: 0 })
    }
  })

  it('Photo shows the photo over the page with the band over the lower 45%; Illustrated draws the picture', () => {
    const ph = to('photo')(built())
    expect(back(ph)).toMatchObject({ background: 'photo', bgFade: 0 })
    expect(back(ph).bgPhotoId).toBe(coverPhotoIds(ph, 'back')[0])
    expect(paperSpec(back(ph), ph).band!.y).toBeCloseTo(0.55 * ph.trim.h)
    const ill = to('illustrated', { illustration: 'beach' })(built())
    expect(paper(ill)).toMatchObject({ background: 'plain', paperColor: PAPER, illustration: 'beach' })
    expect(back(to('kraft')(ill))).not.toHaveProperty('illustration')
    expect(paper(to('illustrated')(setCoverDesign('illustrated', { illustration: 'snow' })(built()))).illustration).toBe('snow')
  })

  it('says why a part can\'t be there, and ticking it changes nothing', () => {
    const ill = to('illustrated')(built())
    expect(backParts(ill, its).photos).toEqual({ on: false, problem: 'No room with this design' })
    expect(setBackPart('photos', true, its)(ill)).toBe(ill)
    const none = autoLayout(unbuilt(0, { crew: [] }), [])
    expect(backParts(none, []).photos).toEqual({ on: false, problem: 'Nothing to show yet' })
    expect(backParts(none, []).facts).toEqual({ on: false, problem: 'Nothing to show yet' })
    expect(backParts(none, []).blurb).toEqual({ on: true, problem: null })
    // A strip needs photos that are not already on a cover.
    const two = setBackDesign('split', items(2))(built(2))
    expect(backParts(two, items(2)).photos.problem).toBe('All your photos are already on the covers')
    expect(backParts(built(1), items(1)).photos.problem).toBe('All your photos are already on the covers')
    // The cover photo a front without photos remembers is not on it.
    expect(backParts(setCoverDesign('plain')(built(1)), items(1)).photos.problem).toBe('Nothing to show yet')
    expect(backParts(to('split')(setCoverDesign('plain')(built(1))), items(1)).photos.problem).toBe('All your photos are already on the covers')
    // One that is not picked for the book is none the strip can use.
    const fewer = { ...two, photos: [...two.photos, { id: 'x', relPath: 'x.jpg', size: 1, takenAt: two.photos[0].takenAt }] }
    expect(backParts(fewer, [...items(2), { ...items(1)[0], id: 'x', relPath: 'x.jpg' }]).photos.problem).toBe('All your photos are already on the covers')
    // Photos the trip folder no longer has are not on the covers.
    expect(backParts(setBackPart('photos', false, its)(built()), []).photos.problem).toBe('Nothing to show yet')
  })

  it('photos that were all on the covers were not taken off: they come when there are more', () => {
    const two = fillBackCover(items(2))(setBackDesign('split', items(2))(built(2)))
    expect(two.backCover!.taken ?? []).not.toContain('photos')
  })

  it('has every part on the usual page sizes in the usual layout, and only a strip may lack room elsewhere', () => {
    for (const preset of ['8in', 'A4', 'A4-landscape']) for (const d of ALL) {
      const p = backParts(to(d)(built(12, { trim: trimOf(preset) })), its)
      for (const part of BACK_PARTS) if (part !== 'photos') expect(p[part], `${preset} ${d} ${part}`).toEqual({ on: true, problem: null })
    }
  })

  const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
  const FILES: Partial<Record<FontId, string>> = { caveat: 'Caveat-VariableFont_wght', playfair: 'PlayfairDisplay-VariableFont_wght', nunito: 'Nunito-VariableFont_wght', 'special-elite': 'SpecialElite-Regular', amatic: 'AmaticSC-Bold', 'patrick-hand': 'PatrickHand-Regular', kalam: 'Kalam-Regular' }
  const fonts = Object.fromEntries(Object.entries(FILES).map(([id, f]) => [id, buf(`public/fonts/${f}.ttf`)])) as Record<FontId, ArrayBuffer>
  it('the words fit their boxes in the new layouts, measured with the real fonts', () => {
    const bad: string[] = []
    for (const theme of STYLE_IDS) for (const preset of ['8in', 'A4', 'A4-landscape', 'A5']) for (const lang of [undefined, 'fr', 'de'] as const) {
      const b0 = built(12, { theme, trim: trimOf(preset), ...(lang ? { lang } : {}) })
      for (const d of [...OWN_PHOTO, 'illustrated'] as const) {
        for (const t of texts(to(d)(b0))) {
          const laid = layoutText(t.text, { primary: fonts[t.font], fallback: fonts.kalam }, t.sizePt, mmToPt(t.box.w), t.align)
          const h = laid.lines.length * t.sizePt * 1.15 * 25.4 / 72
          if (h > t.box.h + 0.01 || (t.role === 'back-line' && laid.lines.length > 1)) bad.push(`${theme} ${preset} ${lang} ${d} ${partName(t)}: ${laid.lines.length} lines, ${h.toFixed(1)} of ${t.box.h.toFixed(1)} mm`)
        }
      }
    }
    expect(bad).toEqual([])
  }, 60_000)
})

describe('the colours', () => {
  it('words and bars read at 4.5:1 on every ready-made colour, plain and patterned, in every style', () => {
    for (const theme of STYLE_IDS) for (const hex of Object.values(COVER_COLOURS)) for (const pattern of [undefined, 'contours'] as const) {
      const b = setBackColor(hex, its)(to(pattern ? 'pattern' : 'split', { color: '#123456' })(built(12, { theme })))
      const spec = paperSpec(back(b), b)
      expect(spec.base).toBe(hex)
      for (const e of back(b).elements) {
        const inks = e.type === 'text' ? [e.color] : e.type === 'doodle' ? e.strokes.map((x) => x.color) : []
        for (const ink of new Set(inks)) for (const under of pattern ? [spec.base, spec.ink] : [spec.base]) expect(contrast(ink, under), `${theme} ${hex} ${partName(e)}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    const colours = (d: CoverDesign) => new Set(texts(to(d)(built())).map((e) => e.color))
    expect(colours('photo')).toEqual(new Set([CREAM]))
    expect(colours('illustrated')).toEqual(new Set([STYLES.diary.ink]))
  })

  it('starts from the cloth\'s colour or the colour the back shows, else Navy, and keeps it after that', () => {
    const colour = (b: Book) => back(to('plain')(b)).paperColor
    expect(colour(built())).toBe(COVER_COLOURS.navy)
    expect(colour(setCoverDesign('cloth', { clothColor: '#a84f32' })(built()))).toBe('#a84f32')
    expect(colour(setCoverDesign('plain', { color: '#f3d98b' })(built()))).toBe('#f3d98b')
    let b = setBackPattern('stripes', its)(setBackColor('#b9c8ab', its)(to('pattern')(built())))
    expect(paper(b)).toMatchObject({ paperColor: '#b9c8ab', pattern: 'stripes' })
    for (const d of ALL) b = to(d)(b)
    b = to('pattern')(to('same')(b))
    expect(paper(b)).toMatchObject({ paperColor: '#b9c8ab', pattern: 'stripes' })
    expect(back(to('plain')(b))).not.toHaveProperty('pattern')
  })

  it('a new colour changes only the paper and what is still in the app\'s colour', () => {
    let b = withMine(to('split')(built()))
    b = patchBack(b, said(b, 'until').id, { color: '#ff0000' })
    const white = setBackColor('#ffffff', its)(b)
    expect(said(white, 'until').color).toBe('#ff0000')
    expect(said(white, 'facts').color).toBe(STYLES.diary.ink)
    expect(back(white).elements.map((e) => e.box)).toEqual(back(b).elements.map((e) => e.box))
    expect(mineOf(white)).toEqual(mine)
    expect(white.cover).toEqual(b.cover)
    expect(white.pages[0]).toBe(b.pages[0])
    const cloth = setBackColor('#ffffff', its)(to('cloth')(built()))
    expect([cloth.backCover!.clothColor, back(cloth).background, back(cloth).paperColor]).toEqual(['#ffffff', 'cloth', '#ffffff'])
  })
})

describe('changing the back\'s design', () => {
  it('moves and recolours the app\'s parts, and keeps wording, fonts, colours and sizes the owner set, and what the owner added', () => {
    let b = withMine(built())
    b = patchBack(b, said(b, 'blurb').id, { text: 'Our week by the sea.', font: 'shadows', color: '#ff0000' })
    b = patchBack(b, said(b, 'until').id, { sizePt: 21 })
    const { box } = said(b, 'until')
    for (const d of [...ALL, ...[...ALL].reverse()]) {
      b = to(d)(b)
      expect(b.backCover!.design).toBe(d)
      expect(texts(b).find((e) => e.role === 'back-blurb')).toMatchObject({ text: 'Our week by the sea.', font: 'shadows', color: '#ff0000' })
      expect(said(b, 'until').sizePt).toBe(21)
      expect(mineOf(b)).toEqual(mine)
      const fresh = backElements(b, its, backSide(b))
      expect(said(b, 'madeWith').box, d).toEqual((fresh.find((e) => e.type === 'text' && e.said?.key === 'madeWith') as TextEl).box)
      // A line the owner sized stays where it is.
      expect(said(b, 'until').box, d).toEqual(box)
    }
  })

  it('an untouched back is laid out as a fresh fill would, all ten in a chain and home again', () => {
    const b0 = built()
    let b = b0
    for (const d of [...ALL, ...[...ALL].reverse()]) {
      b = to(d)(b)
      expect(anon(back(b).elements).map((e) => ({ ...e, photoId: '' })), d).toEqual(anon(back(fillBackCover(its)(b)).elements).map((e) => ({ ...e, photoId: '' })))
    }
    expect(anon(back(to('same')(b)).elements)).toEqual(anon(back(b0).elements))
  })

  it('is one undo step, and choosing what is chosen returns the same book', () => {
    for (const d of ALL) {
      const h = new History(built())
      const before = h.current
      h.apply(to(d))
      const b = h.current
      expect(b).not.toBe(before)
      expect(to(d)(b)).toBe(b)
      expect(setBackColor(back(b).paperColor ?? '#000000', its)(b)).toBe(b)
      expect(setBackPattern(b.backCover!.pattern ?? 'dots', its)(b)).toBe(b)
      expect(setBackCollageCount(3, its)(b)).toBe(b)
      const shown = coverPhotoIds(b, 'back')[0]
      if (shown) expect(setBackPhoto(shown)(b)).toBe(b)
      for (const part of BACK_PARTS) expect(setBackPart(part, ticks(b).includes(part), its)(b)).toBe(b)
      expect(h.undo()).toBe(true)
      expect(h.current).toBe(before)
    }
    const b = built()
    for (const op of [to('same'), setBackColor('#ffffff', its), setBackPattern('dots', its), setBackCollageCount(2, its)]) expect(op(b)).toBe(b)
    expect(setBackColor('red', its)(to('plain')(b))).toEqual(to('plain')(b))
    const none = { ...b, pages: b.pages.filter((p) => p.kind !== 'back') }
    for (const op of [to('plain'), to('same'), setBackPhoto('p3'), setBackPart('blurb', false, its)]) expect(op(none)).toBe(none)
  })

  it('takes an untouched strip away for a photo and brings it back after, but not one that was gone already', () => {
    const b = built()
    const framed = to('framed')(b)
    expect(strip(framed)).toEqual([])
    expect(back(framed).elements.some((e) => e.type === 'tape')).toBe(false)
    expect(ticks(framed)).toEqual(['blurb', 'facts', 'barcode', 'until', 'made'])
    expect(framed.backCover!.off).toBeUndefined()
    expect(strip(to('plain')(to('split')(framed)))).toHaveLength(3)
    const deleted = strip(b).reduce((x, e) => removeElement(back(x).id, e.id)(x), b)
    expect(strip(to('plain')(to('framed')(deleted)))).toEqual([])
    const off = setBackPart('photos', false, its)(b)
    expect(strip(to('plain')(to('framed')(off)))).toEqual([])
  })

  it('never removes a strip the owner has changed, by hand or at a rebuild', () => {
    const b = built(12, { trim: trimOf('A4') })
    for (const patch of [{ filter: 'sepia' }, { caption: 'Us' }, { photoId: 'p9', crop: { x: 0, y: 0, w: 1, h: 1 } }, { box: { x: 30, y: 200, w: 40, h: 48 } }] as Partial<Element>[]) {
      const own = patchBack(b, strip(b)[1].id, patch)
      const framed = to('framed')(own)
      expect(strip(framed).map((e) => e.id)).toEqual(strip(own).map((e) => e.id))
      expect(ticks(framed)).toContain('photos')
      const { box: _box, ...rest } = patch as { box?: Box }
      expect(strip(framed)[1]).toMatchObject(rest)
      for (const e of strip(framed)) expect(overlap(bounds(e), heroes(framed)[0].box)).toBe(false)
      expect(strip(autoLayout(framed, its))).toHaveLength(3)
    }
  })

  it('keeps words the owner wrote in a part the new design has no room for', () => {
    const small = built(12, { trim: { w: 100, h: 100, preset: 'custom' } })
    expect(backParts(small, its).made.problem).toBe('No room with this design')
    const line = (b: Book) => texts(b).filter((e) => e.role === 'back-line' && e.said?.key === 'madeWith').map((e) => e.text)
    const made = said(built(), 'madeWith')
    const own = addElement(back(small).id, { ...made, id: 'own-made', text: 'Made by all of us, on the ferry home' })(small)
    for (const d of ALL) expect(line(to(d)(own)), d).toEqual(['Made by all of us, on the ferry home'])
    // As the app wrote it, it goes with the design and comes back.
    const wide = built(12, { trim: { w: 200, h: 90, preset: 'custom' } })
    expect(ticks(wide)).toContain('facts')
    const ill = to('illustrated')(wide)
    expect(ticks(ill)).not.toContain('facts')
    expect(ill.backCover!.taken).toContain('facts')
    expect(ticks(to('same')(ill))).toEqual(ticks(wide))
  })
})

describe('the parts', () => {
  it('unticking removes only that part, and ticking puts it back in its place', () => {
    for (const d of ALL) {
      const b = withMine(to(d)(built()))
      for (const part of ticks(b)) {
        const off = setBackPart(part, false, its)(b)
        expect(ticks(off), `${d} ${part}`).toEqual(ticks(b).filter((p) => p !== part))
        expect(off.backCover!.off).toEqual([part])
        const left = back(off).elements
        for (const e of left) expect(back(b).elements).toContain(e)
        const names = part === 'photos' ? ['back-photo', 'tape'] : part === 'barcode' ? ['doodle', 'year'] : [part === 'made' ? 'madeWith' : part]
        expect(back(b).elements.filter((e) => !left.includes(e)).map(partName).filter((n) => !names.includes(n))).toEqual([])
        const on = setBackPart(part, true, its)(off)
        expect(anon(back(on).elements), `${d} ${part}`).toEqual(anon(back(b).elements))
        expect(on.backCover?.off).toBeUndefined()
        for (const e of left) expect(back(on).elements).toContain(e)
      }
    }
  })

  it('leaves the edited wording of the others, and finds a part whose words were edited', () => {
    let b = built()
    b = patchBack(b, said(b, 'until').id, { text: 'See you in 2025' })
    b = patchBack(b, said(b, 'facts').id, { text: 'Many swims' })
    const x = setBackPart('photos', true, its)(setBackPart('photos', false, its)(b))
    expect(texts(x).map((e) => e.text)).toEqual(expect.arrayContaining(['See you in 2025', 'Many swims']))
    expect(texts(setBackPart('until', false, its)(b)).map((e) => e.text)).not.toContain('See you in 2025')
    // A language change forgets what edited words said; they are still that part.
    const de = setLanguage('de')(b)
    expect(texts(de).find((e) => e.text === 'See you in 2025')!.said).toBeUndefined()
    expect(ticks(de)).toEqual([...BACK_PARTS])
    expect(texts(setBackPart('until', false, its)(de)).map((e) => e.text)).not.toContain('See you in 2025')
    expect(texts(setBackPart('until', false, its)(de)).map((e) => e.text)).toContain('Many swims')
  })

  it('recognises the English texts of a book from before languages, which say nothing of themselves', () => {
    const b0 = built()
    const old: Book = { ...b0, pages: b0.pages.map((p) => (p.kind !== 'back' ? p : { ...p, elements: p.elements.map((e) => { if (e.type !== 'text') return e; const { said: _s, ...rest } = e; return rest as Element }) })) }
    expect(ticks(old)).toEqual([...BACK_PARTS])
    const find = (b: Book, t: string | RegExp) => texts(b).some((e) => (typeof t === 'string' ? e.text === t : t.test(e.text)))
    const words: [BackPart, string | RegExp][] = [['until', 'Until the next trip'], ['made', 'Made with Travel Book'], ['facts', /^3 days · 12 photos/], ['barcode', '2024'], ['blurb', /^Three days/]]
    for (const [part, text] of words) {
      const x = setBackPart(part, false, its)(old)
      expect(texts(x)).toHaveLength(texts(old).length - 1)
      expect(find(old, text)).toBe(true)
      expect(find(x, text)).toBe(false)
    }
  })

  it('a part deleted by hand shows unticked, and comes back with a tick, a refill and a rebuild', () => {
    const b = built()
    const gone = [said(b, 'until').id, bars(b).id, year(b).id].reduce((x, id) => removeElement(back(b).id, id)(x), b)
    expect(ticks(gone)).toEqual(['blurb', 'photos', 'facts', 'made'])
    expect(gone.backCover?.off).toBeUndefined()
    expect(ticks(setBackPart('until', true, its)(gone))).toContain('until')
    expect(ticks(fillBackCover(its)(gone))).toEqual([...BACK_PARTS])
    expect(ticks(autoLayout(gone, its))).toEqual([...BACK_PARTS])
  })

  it('unticked parts stay away through a refill, a rebuild, a design change and saving; an empty back fills', () => {
    for (const d of ['kraft', 'framed'] as const) {
      let b = to(d)(built())
      for (const part of ['barcode', 'facts'] as const) b = setBackPart(part, false, its)(b)
      const want = ticks(b)
      expect(want).not.toContain('barcode')
      for (const x of [fillBackCover(its)(b), autoLayout(b, its), to('split')(b), fromJson(toJson(b))]) {
        expect(ticks(x).filter((p) => p !== 'photos')).toEqual(want.filter((p) => p !== 'photos'))
        expect(x.backCover!.off!.slice().sort()).toEqual(['barcode', 'facts'])
      }
      const empty = { ...b, pages: b.pages.map((p) => (p.kind === 'back' ? { ...p, elements: [] } : p)) }
      expect(ticks(empty)).toEqual([])
      expect(anon(back(fillBackCover(its)(empty)).elements)).toEqual(anon(back(b).elements))
    }
  })

  it('a strip ticked on a design with a photo is kept by a refill, a rebuild, saving and another photo design', () => {
    const b0 = to('window')(built(12, { trim: trimOf('A4') }))
    expect(ticks(b0)).not.toContain('photos')
    const b = setBackPart('photos', true, its)(b0)
    expect(strip(b)).toHaveLength(3)
    const covers = [coverHeroId(b), ...coverPhotoIds(b, 'back')]
    for (const e of strip(b)) expect(covers).not.toContain(e.photoId)
    for (const x of [fillBackCover(its)(b), autoLayout(b, its), fromJson(toJson(b)), to('split')(b)]) expect(ticks(x)).toContain('photos')
    for (const x of [fillBackCover(its)(b0), autoLayout(b0, its)]) expect(ticks(x)).not.toContain('photos')
    expect(ticks(autoLayout(setBackPart('photos', false, its)(b), its))).not.toContain('photos')
  })

  it('a refill keeps the design\'s photo as the owner left it', () => {
    const b0 = to('framed')(built())
    const b = patchBack(b0, heroes(b0)[0].id, { crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, filter: 'bw' })
    expect(heroes(fillBackCover(its)(b))).toEqual(heroes(b))
    const gone = removeElement(back(b).id, heroes(b)[0].id)(b)
    expect(heroes(fillBackCover(its)(gone))).toHaveLength(1)
  })
})

describe('the blurb after a crew change', () => {
  const three = crew.slice(0, 1)
  it('is rewritten and fitted as a fresh fill would, in every design and language and with parts off', () => {
    for (const d of ALL) for (const lang of [undefined, 'hi', 'fr'] as const) for (const off of [[], ['facts', 'barcode']] as BackPart[][]) {
      let b = to(d)(built(12, lang ? { lang } : {}))
      for (const part of off) b = setBackPart(part, false, its)(b)
      for (const people of [three, [...crew, ...crew.map((c) => ({ ...c, id: `${c.id}x` }))]]) {
        const next = applyCrew(people)(b)
        const fresh = backElements(next, its, backSide(next)).find((e): e is TextEl => e.type === 'text' && e.role === 'back-blurb')!
        const got = said(next, 'blurb')
        expect(got.text, `${d} ${lang}`).toBe(fresh.text)
        expect(got.box).toEqual(fresh.box)
        expect(got.sizePt).toBeCloseTo(fresh.sizePt)
        expect(ticks(next)).toEqual(ticks(b))
        const f = said(next, 'facts')
        if (f) expect(overlap(got.box, f.box)).toBe(false)
      }
    }
    const none = setBackPart('blurb', false, its)(built())
    expect(back(applyCrew(three)(none))).toBe(back(none))
  })
})

describe('the back\'s photos', () => {
  it('start with the best moment that is not on the front, else the cover photo', () => {
    const b = to('split')(built())
    expect(coverPhotoIds(b, 'back')).toEqual([bestMoments(b, its).map((m) => m.item.id).find((id) => id !== coverHeroId(b))])
    expect(b.backCover!.photoIds).toBeUndefined()
    const col = to('collage')(setCoverDesign('collage', { items: its })(built()))
    expect(coverPhotoIds(col, 'back')).toHaveLength(3)
    for (const id of coverPhotoIds(col, 'back')) expect(coverPhotoIds(col)).not.toContain(id)
    expect(coverPhotoIds(setBackDesign('split', items(1))(built(1)), 'back')).toEqual(['p0'])
  })

  it('without enough photos the design is refused, as on the front', () => {
    const none = autoLayout(unbuilt(0), []), one = built(1)
    for (const d of OWN_PHOTO) expect(setBackDesign(d, [])(none)).toBe(none)
    expect(setBackDesign('collage', items(1))(one)).toBe(one)
  })

  it('setBackPhoto changes a slot, or swaps two, records the pick and leaves the front alone', () => {
    const b = to('collage')(built())
    const [h, x, y] = coverPhotoIds(b, 'back')
    const other = its.map((i) => i.id).find((id) => ![h, x, y, coverHeroId(b)].includes(id))!
    const changed = setBackPhoto(other, 1)(b)
    expect(coverPhotoIds(changed, 'back')).toEqual([h, other, y])
    // Only the photo the owner picked: the app may choose the others again.
    expect([changed.backCover!.photoIds, changed.backCover!.placedIds]).toEqual([[other], [h, other, y]])
    expect(changed.cover).toBe(b.cover)
    expect(changed.pages[0]).toBe(b.pages[0])
    expect(coverPhotoIds(setBackPhoto(y, 0)(b), 'back')).toEqual([y, x, h])
    expect(heroes(changed).every((e) => e.role === 'back-hero')).toBe(true)
    const ph = setBackPhoto('p7')(to('photo')(built()))
    expect(back(ph).bgPhotoId).toBe('p7')
    const b1 = to('plain')(built())
    const plain = setBackPhoto('p7')(b1)
    expect(back(plain)).toBe(back(b1))
    expect(coverPhotoIds(to('framed')(plain), 'back')).toEqual(['p7'])
  })

  it('designs in a chain bring the photo back with its crop, filter and brightening', () => {
    const look = { crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, filter: 'sepia' as const, brighten: true as const }
    let b = setBackPhoto('p6')(to('framed')(built()))
    b = patchBack(b, heroes(b)[0].id, look)
    for (const d of [...ALL, 'same' as const, ...[...ALL].reverse()]) {
      b = to(d)(b)
      expect(coverHeroId(b, 'back'), d).toBe('p6')
      if (heroes(b).length) expect(heroes(b)[0]).toMatchObject({ photoId: 'p6', ...look })
      expect(b.cover?.photoLooks).toBeUndefined()
    }
  })

  it('a rebuild keeps the design, the photos and every choice; a lost photo is replaced and too few fall back', () => {
    for (const d of ALL) {
      let b = setBackPattern('dots', its)(setBackColor('#1f6b6b', its)(to(d)(setBackPhoto('p6')(built()))))
      if (d === 'collage') b = setBackCollageCount(4, its)(b)
      const re = autoLayout(b, its)
      expect(re.backCover, d).toEqual(b.backCover)
      expect(paper(re)).toEqual(paper(b))
      expect(coverHeroId(re, 'back')).toBe('p6')
      expect(anon(back(re).elements), d).toEqual(anon(back(b).elements))
      expect(fromJson(toJson(re)).backCover).toEqual(re.backCover)
    }
    const left = (b: Book, ids: string[]) => { const keep = its.filter((i) => ids.includes(i.id)); return autoLayout({ ...b, photos: b.photos.filter((p) => ids.includes(p.id)), picks: ids }, keep) }
    const split = setBackColor('#1f6b6b', its)(to('split')(setBackPhoto('p6')(built())))
    const lost = left(split, its.map((i) => i.id).filter((id) => id !== 'p6'))
    expect(heroes(lost)[0].photoId).not.toBe('p6')
    expect(lost.backCover!.photoIds).toBeUndefined()
    for (const d of PLACED) {
      const none = left(setBackColor('#1f6b6b', its)(to(d)(built())), [])
      expect([none.backCover!.design, back(none).paperColor, heroes(none).length], d).toEqual(['plain', '#1f6b6b', 0])
    }
    expect(left(to('collage')(built()), ['p3']).backCover!.design).toBe('framed')
    const kraft = left(to('photo')(built()), [])
    expect([kraft.backCover!.design, back(kraft).background]).toEqual(['kraft', 'kraft'])
  })

  it('an app-chosen photo is not recorded as the owner\'s by a rebuild', () => {
    for (const d of OWN_PHOTO) expect(autoLayout(to(d)(built()), its).backCover!.photoIds, d).toBeUndefined()
  })
})

describe('older books', () => {
  it('gain nothing: no back choice is written by a build, a refill or a change of the front', () => {
    const b = built()
    for (const x of [b, fillBackCover(its)(b), setCoverDesign('illustrated')(b), applyStyle('minimal')(b), applyCrew([])(b)]) expect('backCover' in x).toBe(false)
    expect(paperSpec(back(b), b).base).toBe(KRAFT)
    // A tick taken off and put back leaves no trace either.
    expect('backCover' in setBackPart('made', true, its)(setBackPart('made', false, its)(b))).toBe(false)
  })

  it('a back with only unticked parts still follows the front', () => {
    const b = setBackPart('made', false, its)(built())
    expect(b.backCover).toEqual({ off: ['made'], laidOn: { w: b.trim.w, h: b.trim.h, bleed: b.bleed, safe: b.safe, gutterSafe: b.gutterSafe } })
    expect(back(setCoverDesign('illustrated')(b)).paperColor).toBe(PAPER)
    expect(NO_PHOTO.every((d) => strip(to(d)(b)).length === (d === 'illustrated' ? 0 : 3))).toBe(true)
  })
})
