// The lines an export adds to the old covers with the title at the top: a friend's name and which volume it is. Measured
// here with the app's own fonts, and looked at point by point, so none of the app's own guesses are taken on trust.
import { readFileSync } from 'node:fs'
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { describe, expect, test } from 'vitest'
import { contrast } from '../../src/core/coverColour'
import { illustrationBox } from '../../src/core/illustrations'
import { setLanguage } from '../../src/core/language'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { coverSpots } from '../../src/core/layout/coverLayout'
import { setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Box, type CoverDesign, type CrewMember, type Element, type FontId, type Page, type StyleId } from '../../src/core/model'
import { BAND_FRACTION, paperSpec } from '../../src/core/paper'
import { buildPdf, type ExportDeps } from '../../src/core/pdf/export'
import { coverForCopy } from '../../src/core/pdf/plan'
import { glyphRuns, layoutText } from '../../src/core/pdf/text'
import { volumePages } from '../../src/core/pdf/volumes'
import { printCheck } from '../../src/core/printCheck'
import { LABEL, LINE_HEIGHT, PT_TO_MM } from '../../src/core/style'
import { PAGE_PRESETS, mmToPt, safeBox } from '../../src/core/units'
import { TextEl as TextView } from '../../src/ui/render/TextEl'

type TextEl = Extract<Element, { type: 'text' }>
const buf = (name: string) => { const b = readFileSync(`public/fonts/${name}.ttf`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const FONTS: Record<FontId, ArrayBuffer> = {
  caveat: buf('Caveat-VariableFont_wght'), kalam: buf('Kalam-Regular'), 'special-elite': buf('SpecialElite-Regular'), 'patrick-hand': buf('PatrickHand-Regular'),
  shadows: buf('ShadowsIntoLight-Regular'), amatic: buf('AmaticSC-Bold'), playfair: buf('PlayfairDisplay-VariableFont_wght'), nunito: buf('Nunito-VariableFont_wght'),
}
const STYLE_IDS: StyleId[] = ['diary', 'minimal', 'vintage', 'scrapbook']
const OLD: CoverDesign[] = ['kraft', 'cloth', 'photo', 'illustrated']

const items: MediaItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-0${5 + Math.floor(i / 4)}T1${i % 4}:00:00`, camera: 'cam', orientation: 1,
  ...(i % 3 === 2 ? { width: 3000, height: 4000 } : { width: 4000, height: 3000 }),
}))
const books = new Map<string, Book>()
/** A laid-out book, made once for its page, style and title. */
function made(design: CoverDesign, trim: { w: number; h: number } = PAGE_PRESETS['8in'], theme: StyleId = 'diary', title = 'Goa 2024'): Book {
  const key = [design, trim.w, trim.h, theme, title].join('|')
  if (!books.has(key)) books.set(key, setCoverDesign(design)(design === 'kraft' ? laidOut(trim, theme, title) : made('kraft', trim, theme, title)))
  return books.get(key)!
}
function laidOut(trim: { w: number; h: number }, theme: StyleId, title: string): Book {
  const b: Book = { ...newBook(title, 'Atish'), theme, trim: { w: trim.w, h: trim.h, preset: 'custom' }, cover: { design: 'kraft' },
    photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id) }
  return autoLayout(b, items)
}
const coverOf = (b: Book): Page => b.pages.find((p) => p.kind === 'cover')!
const onCover = (b: Book, change: (p: Page) => Page): Book => ({ ...b, pages: b.pages.map((p) => (p.kind === 'cover' ? change(p) : p)) })
const eachEl = (b: Book, change: (e: Element) => Element | null) => onCover(b, (p) => ({ ...p, elements: p.elements.flatMap((e) => change(e) ?? []) }))
const isRole = (e: Element, role: string) => e.type === 'text' && e.role === role
const asha = (name = 'Asha', extra: Partial<CrewMember> = {}): CrewMember => ({ id: 'a', name, ...extra })
/** The cover of volume 2 of a long book, with a friend's name or without. */
function volumeCover(b: Book, member: CrewMember | null): Page {
  const inside = Array.from({ length: 38 }, (_, i): Page => ({ id: `c${i}`, kind: 'content', day: 1 + Math.floor(i / 4), background: 'lined', elements: [] }))
  return volumePages(b, [coverForCopy(b, member)!, ...inside, b.pages.find((p) => p.kind === 'back')!], 2)[1][0]
}
const nameOf = (p: Page) => p.elements.find((e): e is TextEl => isRole(e, 'copy-name'))
const volumeOf = (p: Page) => p.elements.find((e): e is TextEl => e.type === 'text' && !e.role && /^(Volume|Band|खण्ड) 2/.test(e.text))

const widths = new Map<string, number>()
/** The width of a line as HarfBuzz shapes it (em). */
function lineWidth(text: string, font: FontId): number {
  const key = `${font}|${text}`
  let w = widths.get(key)
  if (w === undefined) widths.set(key, w = glyphRuns(text, FONTS[font], FONTS.kalam).reduce((sum, r) => sum + r.glyphs.reduce((n, g) => n + g.xAdvance, 0) / upem(r.font), 0))
  return w
}
const upem = (font: ArrayBuffer): number => new DataView(font).getUint16(headAt(font) + 18)
const headAt = (font: ArrayBuffer): number => {
  const v = new DataView(font)
  for (let i = 0; ; i++) if (v.getUint32(12 + 16 * i) === 0x68656164) return v.getUint32(12 + 16 * i + 8)
}

const layouts = new Map<string, { n: number; w: number; lh: number }>()
function laid(e: TextEl) {
  const key = [e.text, e.font, e.sizePt, e.box.w].join('|')
  let r = layouts.get(key)
  // Most take one line: their width is enough, without the outlines.
  if (!r) {
    const w = lineWidth(e.text, e.font) * e.sizePt
    if (w <= mmToPt(e.box.w) && !e.text.includes('\n')) layouts.set(key, r = { n: 1, w: w * PT_TO_MM, lh: e.sizePt * LINE_HEIGHT * PT_TO_MM })
  }
  if (!r) {
    const l = layoutText(e.text, { primary: FONTS[e.font], fallback: FONTS.kalam }, e.sizePt, mmToPt(e.box.w), e.align)
    layouts.set(key, r = { n: l.lines.length, w: Math.max(...l.lines.map((x) => x.width)) * PT_TO_MM, lh: l.lineHeight * PT_TO_MM })
  }
  return r
}
/** What an unturned text covers of the page: its lines (less the empty part above and below the letters), or its label. */
function drawn(e: TextEl): Box {
  const em = e.sizePt * PT_TO_MM
  let { n, w, lh } = laid(e)
  // A name that would wrap is made smaller by the PDF, from the real width: see the test of the PDF below.
  if (isRole(e, 'copy-name') && !e.label && n > 1) { n = 1; w = e.box.w }
  if (isRole(e, 'title') || isRole(e, 'dates')) lh -= (0.12 * em) / n
  const px = e.label ? LABEL.padX * em : 0, py = e.label ? LABEL.padY * em : 0
  const W = w + 2 * px, H = n * lh + 2 * py
  return { x: e.box.x + (e.box.w - W) / 2, y: e.box.y + (e.box.h - H) / 2, w: W, h: H }
}
/** Whether any of a fine net of points on `a` is on the turned box. */
function touches(a: Box, b: Box, rotation = 0): boolean {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = (-rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), hw = b.w / 2 - 1e-6, hh = b.h / 2 - 1e-6
  // Most are nowhere near.
  const reach = rotation ? Math.hypot(hw, hh) : 0, rx = reach || hw, ry = reach || hh
  if (a.x > cx + rx || a.x + a.w < cx - rx || a.y > cy + ry || a.y + a.h < cy - ry) return false
  const nx = Math.ceil(a.w / 0.5), ny = Math.ceil(a.h / 0.25)
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
    const dx = a.x + (a.w * i) / nx - cx, dy = a.y + (a.h * j) / ny - cy
    if (Math.abs(dx * c - dy * s) < hw && Math.abs(dx * s + dy * c) < hh) return true
  }
  return false
}
const within = (a: Box, b: Box) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.y + a.h <= b.y + b.h + 1e-6

/** What is wrong with the added lines of a cover; nothing when both read. */
function faults(b: Book, page: Page, count: number): string[] {
  const out: string[] = [], added = [nameOf(page), volumeOf(page)].filter((e) => e !== undefined)
  if (added.length !== count) out.push(`${added.length} lines`)
  const spec = paperSpec(page, b)
  for (const e of added) {
    const at = drawn(e)
    if (laid(e).n !== 1 && !(isRole(e, 'copy-name') && !e.label)) out.push(`"${e.text}" takes ${laid(e).n} lines`)
    if (e.sizePt < 7) out.push(`"${e.text}" is ${e.sizePt} pt`)
    if (!within(at, safeBox(b, 'right'))) out.push(`"${e.text}" leaves the safe area`)
    if (!within(at, e.box)) out.push(`"${e.text}" leaves its place`)
    for (const o of page.elements) {
      if (o === e) continue
      const word = isRole(o, 'title') || isRole(o, 'dates') || added.includes(o as TextEl)
      if (word && touches(at, drawn(o as TextEl))) out.push(`"${e.text}" is on ${(o as TextEl).text}`)
      if (!word && !e.label && touches(at, o.type === 'text' ? drawn(o) : o.box, o.rotation)) out.push(`"${e.text}" is bare on a ${o.type}`)
    }
    if (e.label) continue
    if (spec.illustration && touches(at, illustrationBox(b.trim, b.bleed, 1.5))) out.push(`"${e.text}" is bare on the picture`)
    if (spec.photo && !(spec.band && within(at, { x: 0, y: spec.band.y, w: b.trim.w, h: spec.band.h }))) out.push(`"${e.text}" is bare on the photo`)
    if (contrast(e.color, spec.base) < 2) out.push(`"${e.text}" does not read on ${spec.base}`)
  }
  return out
}

const LONG = ['Maximiliana Alexandra Hohenlohe', 'W'.repeat(30), 'अनुष्का श्रीवास्तव चतुर्वेदी']

describe('the added lines read on every old cover', () => {
  for (const theme of STYLE_IDS) test(`${theme}: on every page size, with short and long names, alone and together`, () => {
    const all: string[] = []
    for (const [size, trim] of Object.entries(PAGE_PRESETS)) for (const design of OLD) for (const lang of ['A5', '8in', 'A4-landscape'].includes(size) ? ['en', 'ne', 'de'] as const : ['en'] as const) {
      const b = setLanguage(lang)(made(design, trim, theme))
      const note = (what: string, f: string[]) => all.push(...f.map((x) => `${size} ${design} ${lang} ${what}: ${x}`))
      note('volume', faults(b, volumeCover(b, null), 1))
      for (const name of ['Asha', ...LONG]) {
        const own = asha(name, { coverPhotoId: 'p5' })
        note('name', faults(b, coverForCopy(b, own)!, 1))
        const both = volumeCover(b, own)
        // On a photo with no room for two lines they are one.
        note('both', faults(b, both, volumeOf(both) ? 2 : 1))
      }
    }
    expect([all.length, ...all.slice(0, 8)]).toEqual([0])
  }, 120_000)

  const { w } = PAGE_PRESETS['8in']
  const CHANGES: Record<string, (b: Book) => Book> = {
    'the title at the foot': (b) => eachEl(b, (e) => (isRole(e, 'title') ? { ...e, box: { ...e.box, y: 165 } } as Element : e)),
    'the dates where the name goes': (b) => eachEl(b, (e) => (isRole(e, 'dates') ? { ...e, box: { ...e.box, y: 178 } } as Element : e)),
    'a turned title over the foot': (b) => eachEl(b, (e) => (isRole(e, 'title') ? { ...e, rotation: -12, box: { ...e.box, y: 160 } } as Element : e)),
    'no photo': (b) => eachEl(b, (e) => (e.type === 'photo' || e.type === 'tape' ? null : e)),
    'no stickers': (b) => eachEl(b, (e) => (e.type === 'sticker' ? null : e)),
    'no words': (b) => eachEl(b, (e) => (e.type === 'text' ? null : e)),
    'the photo turned': (b) => eachEl(b, (e) => (e.type === 'photo' ? { ...e, rotation: 40 } : e)),
    'the photo over everything': (b) => eachEl(b, (e) => (e.type === 'photo' ? { ...e, box: { x: -3, y: -3, w: w + 6, h: w + 6 } } : e)),
    'a sticker under each line': (b) => onCover(b, (p) => ({ ...p, elements: [...p.elements, ...[60, 180].map((y): Element => ({ id: `s${y}`, type: 'sticker', stickerId: 'tw:1f3d4', rotation: 30, box: { x: 90, y, w: 24, h: 24 } }))] })),
    'photo paper': (b) => onCover(b, (p) => ({ ...p, background: 'photo', bgPhotoId: 'p1', bgFade: 0 })),
    'white paper': (b) => onCover(b, (p) => ({ ...p, background: 'plain', paperColor: '#ffffff' })),
    'kraft paper': (b) => onCover(b, (p) => ({ ...p, background: 'kraft', paperColor: undefined, bgPhotoId: undefined })),
    'a title of three lines': (b) => eachEl(b, (e) => (isRole(e, 'title') ? { ...e, text: 'Around the mountains and down to the sea with everybody we love' } as Element : e)),
  }
  test('whatever the owner has done to the cover', () => {
    const all: string[] = []
    for (const [what, change] of Object.entries(CHANGES)) for (const theme of ['diary', 'scrapbook'] as const) for (const design of OLD) {
      const b = change(made(design, undefined, theme)), before = structuredClone(b)
      for (const name of ['Asha', LONG[1]]) {
        const both = volumeCover(b, asha(name))
        all.push(...[...faults(b, coverForCopy(b, asha(name))!, 1), ...faults(b, both, volumeOf(both) ? 2 : 1), ...faults(b, volumeCover(b, null), 1)].map((x) => `${what}, ${theme} ${design}: ${x}`))
      }
      expect(b, 'the book is not changed').toEqual(before)
    }
    expect([all.length, ...all.slice(0, 12)]).toEqual([0])
  }, 120_000)
})

describe('lines under each other, by their ink', () => {
  /** The highest and lowest points of a line's letters (mm on the page). */
  function ink(e: TextEl): { top: number; foot: number } {
    let size = e.sizePt
    const at = (pt: number) => layoutText(e.text, { primary: FONTS[e.font], fallback: FONTS.kalam }, pt, mmToPt(e.box.w), 'center', undefined, false)
    let l = at(size)
    if (l.lines[0].width > mmToPt(e.box.w)) { size *= mmToPt(e.box.w) / l.lines[0].width; l = at(size) }
    const ys = [...l.lines[0].d.matchAll(/,(-?[\d.]+)/g)].map((m) => +m[1]), y0 = e.box.y + (e.box.h - l.lineHeight * PT_TO_MM) / 2 + l.baseline * PT_TO_MM
    return { top: y0 + Math.min(...ys) * PT_TO_MM, foot: y0 + Math.max(...ys) * PT_TO_MM }
  }
  test('on a photo cover a Hindi or Nepali name\'s marks stay clear of the volume line, on the band', () => {
    const near: string[] = []
    for (const [size, trim] of Object.entries(PAGE_PRESETS)) for (const theme of STYLE_IDS) for (const lang of ['hi', 'ne', 'en'] as const) {
      const b = setLanguage(lang)(made('photo', trim, theme))
      for (const name of ['सुनीता', 'अनिरुद्ध कृष्णमूर्ति', 'कृष्णू', 'Asha']) {
        const page = volumeCover(b, asha(name)), n = nameOf(page)!, v = page.elements.find((e): e is TextEl => e.type === 'text' && !e.role)
        if (!v) { if (!n.text.includes(' · ')) near.push(`${size} ${theme} ${lang} ${name}: no volume line`); continue }
        const gap = ink(v).top - ink(n).foot
        // English words had room enough before.
        if (gap < (lang === 'en' && name === 'Asha' ? 0 : 0.2)) near.push(`${size} ${theme} ${lang} ${name}: ${gap.toFixed(2)} mm`)
        if (Math.max(ink(v).foot, ink(n).foot) > BAND_FRACTION * trim.h) near.push(`${size} ${theme} ${lang} ${name}: off the band`)
        if (n.sizePt < 7 || v.sizePt < 7) near.push(`${size} ${theme} ${lang} ${name}: ${n.sizePt} and ${v.sizePt} pt`)
      }
    }
    expect([near.length, ...near.slice(0, 10)]).toEqual([0])
  })
  test('other tall scripts, drawn by the device, get the same room; English stays as it was', () => {
    const b = made('photo', PAGE_PRESETS.A4), room = (name: string) => { const p = volumeCover(b, asha(name)); return volumeOf(p)!.box.y - nameOf(p)!.box.y - nameOf(p)!.box.h }
    expect(room('Asha')).toBeCloseTo(0, 6)
    expect(room('王小明')).toBeCloseTo(0, 6)
    for (const name of ['सुनीता', 'สมชาย', 'محمد']) expect(room(name), name).toBeCloseTo(0.25 * nameOf(volumeCover(b, asha(name)))!.sizePt * PT_TO_MM, 3)
  })
})

describe('a title the owner has changed', () => {
  test('is never covered, in any font, at any size', () => {
    const all: string[] = []
    const TITLES = ['Around the mountains and down to the sea with everybody we love', 'MUMBAI MOMENTS MMXXIV', 'Kanchanaburithiruvananthapuram']
    for (const design of ['kraft', 'photo'] as const) for (const font of Object.keys(FONTS) as FontId[]) for (const [i, sizePt] of [36, 48, 72, 100].entries()) {
      const b = eachEl(made(design, undefined, 'diary'), (e) => (isRole(e, 'title') ? { ...e, text: TITLES[(i + Object.keys(FONTS).indexOf(font)) % 3], font, sizePt } as Element : e))
      const title = coverOf(b).elements.find((e): e is TextEl => isRole(e, 'title'))!
      // A title over nearly the whole page leaves no free place.
      if (drawn(title).h > 110) continue
      const both = volumeCover(b, asha())
      all.push(...[...faults(b, coverForCopy(b, asha())!, 1), ...faults(b, both, volumeOf(both) ? 2 : 1)].map((x) => `${design} ${font} ${sizePt} ${title.text.slice(0, 6)}: ${x}`))
    }
    expect([all.length, ...all.slice(0, 12)]).toEqual([0])
  })
  test('of three lines moves the volume line down; on the plain cover it needs no label', () => {
    const b = eachEl(made('cloth'), (e) => (isRole(e, 'title') ? { ...e, text: 'Around the mountains and down to the sea with everybody' } as Element : e.type === 'photo' || e.type === 'tape' ? null : e))
    const page = volumeCover(b, null), line = volumeOf(page)!, usual = volumeOf(volumeCover(made('cloth'), null))!
    expect(faults(b, page, 1)).toEqual([])
    expect(line.box.y).toBeGreaterThan(usual.box.y)
    expect([line.label, line.color, line.sizePt]).toEqual([undefined, usual.color, usual.sizePt])
  })
})

describe('where the label is used', () => {
  test('the name on Kraft and Illustrated is dark on a cream label between the stickers; on Cloth it stays as it was', () => {
    for (const design of ['kraft', 'illustrated'] as const) {
      const b = made(design), el = nameOf(coverForCopy(b, asha())!)!, st = coverOf(b).elements.filter((e) => e.type === 'sticker')
      expect(el.label, design).toBe(true)
      expect(contrast(el.color, LABEL.paper), design).toBeGreaterThan(7)
      expect(el.rotation, design).toBe(0)
      expect(el.box, design).toEqual(coverSpots(b, { design }, true).copyName)
      for (const s of st) expect(touches(drawn(el), s.box, s.rotation), design).toBe(false)
    }
    const cloth = nameOf(coverForCopy(made('cloth'), asha())!)!
    expect(cloth.label).toBeUndefined()
    expect(cloth.sizePt).toBe(22)
  })

  test('with nothing under it the name on Kraft stays as it was', () => {
    const b = eachEl(made('kraft'), (e) => (e.type === 'photo' || e.type === 'tape' ? null : e)), el = nameOf(coverForCopy(b, asha())!)!
    expect([el.label, el.sizePt, el.box]).toEqual([undefined, 22, coverSpots(b, { design: 'kraft' }, true).copyName])
  })

  test('the volume line stays under the dates, and is on a label where the photo leaves it no room', () => {
    // A tall photo reaches up to the dates on Kraft.
    const b = eachEl(made('kraft'), (e) => (e.type === 'photo' ? { ...e, rotation: 0, box: { x: 60, y: 50.5, w: 90, h: 120 } } : e))
    const line = volumeOf(volumeCover(b, null))!, dates = coverOf(b).elements.find((e): e is TextEl => isRole(e, 'dates'))!
    expect(line.label).toBe(true)
    expect(line.box.y).toBeGreaterThanOrEqual(dates.box.y + dates.box.h - 1e-6)
    expect(line.box.y).toBeLessThan(dates.box.y + dates.box.h + 3)
  })
})

describe('the two lines on a photo cover', () => {
  test('are under each other on the band, below the dates', () => {
    const trim = PAGE_PRESETS.A4, b = made('photo', trim), alone = nameOf(coverForCopy(b, asha())!)!, page = volumeCover(b, asha())
    const name = nameOf(page)!, line = volumeOf(page)!, dates = coverOf(b).elements.find((e): e is TextEl => isRole(e, 'dates'))!
    expect(name).toMatchObject({ box: alone.box, sizePt: alone.sizePt, text: alone.text }) // a tall page has room for both
    expect(drawn(name).y).toBeGreaterThanOrEqual(dates.box.y + dates.box.h)
    expect(drawn(line).y).toBeGreaterThanOrEqual(drawn(name).y + drawn(name).h - 1e-6)
    expect(drawn(line).y + drawn(line).h).toBeLessThanOrEqual(BAND_FRACTION * trim.h)
    expect([name.label, line.label]).toEqual([undefined, undefined])
  })

  test('are one line where two of 7 pt have no room, and a long name is cut for it', () => {
    const b = made('photo', PAGE_PRESETS['A5-landscape'])
    const page = volumeCover(b, asha())
    expect(nameOf(page)!.text).toBe("Asha's copy · Volume 2")
    expect(volumeOf(page)).toBeUndefined()
    const least = made('photo', { w: 66, h: 110 }), cut = nameOf(volumeCover(least, asha('Maximiliana Alexandra Hohenloh')))!
    expect(cut.text).toMatch(/^M.*…'s copy · Volume 2$/)
    expect(laid(cut).n).toBe(1)
    const french = setLanguage('fr')(least)
    expect(nameOf(volumeCover(french, asha('Maximiliana Alexandra Hohenloh')))!.text).toMatch(/^Exemplaire de M.*… · Tome 2$/)
  })
})

describe('the label drawn', () => {
  const el: TextEl = { id: 'n', type: 'text', box: { x: 40, y: 100, w: 120, h: 12 }, rotation: 0, text: "Asha's copy", font: 'caveat', sizePt: 20, color: LABEL.ink, align: 'center', role: 'copy-name', label: true }

  test('in the PDF: the cream paper first, as wide as the words with a little margin, then the words', async () => {
    const b = newBook('x', 'y')
    const deps: ExportDeps = { fonts: FONTS, loadImage: async () => null, loadSticker: async () => null }
    const content = async (e: TextEl) => {
      const doc = await PDFDocument.load(await buildPdf(b, { quality: 'print', coverMode: 'same-pdf', perPerson: false, includePlainCopy: true }, deps, null, { pages: [{ id: 'p', kind: 'cover', background: 'plain', elements: [e] }] }))
      return doc.context.enumerateIndirectObjects().flatMap(([, o]) => (o instanceof PDFRawStream && !o.dict.toString().includes('/Type') ? [Buffer.from(decodePDFRawStream(o).decode()).toString('latin1')] : [])).join('\n')
    }
    const plain = await content({ ...el, label: undefined }), labelled = await content(el)
    const cream = [1, 3, 5].map((i) => String(parseInt(LABEL.paper.slice(i, i + 2), 16) / 255)).join(' ') + ' rg'
    expect(plain).not.toContain(cream)
    expect(labelled).toContain(cream)
    const path = labelled.slice(labelled.indexOf(cream)).split(/\nf\b/)[0]
    const xs = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+) [lm]\b/g)].map((m) => Number(m[1]))
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(mmToPt(drawn(el).w), 1)
    // Everything the bare line drew is still there, after the paper.
    const glyphs = plain.slice(plain.lastIndexOf(' rg'))
    expect(labelled.indexOf(glyphs)).toBeGreaterThan(labelled.indexOf(cream))
  })

  test('on screen, in the preview of a friend\'s cover', () => {
    const html = renderToStaticMarkup(createElement(TextView, { el, scale: 2 }))
    expect(html).toContain(`background:${LABEL.paper}`)
    expect(html).toContain('white-space:nowrap')
    expect(renderToStaticMarkup(createElement(TextView, { el: { ...el, label: undefined }, scale: 2 }))).not.toContain('background')
  })

  test('the print check has nothing against the name on it', () => {
    for (const design of OLD) {
      const b: Book = { ...made(design), crew: [asha()] }
      expect(printCheck(b, items, { copies: true }).filter((i) => i.pageId === null && /name|Asha/.test(i.message)), design).toEqual([])
    }
  })
})
