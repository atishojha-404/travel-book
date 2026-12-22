import { describe, expect, test } from 'vitest'
import { applyLook, applyPageLook, lookOf, lookPhotos, type Look } from '../../src/core/bookLook'
import type { MediaItem } from '../../src/core/media'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { backParts, setBackPart } from '../../src/core/layout/backCover'
import { titleAtOf } from '../../src/core/layout/coverLayout'
import { applyStyle, setBackDesign, setBackPhoto, setCollageCount, setCoverDesign, setCoverPhoto, setTitlePlace } from '../../src/core/look'
import { History, removeElement, setPagePaper, setPrintMargins, updateElement, type Op, type PaperPatch } from '../../src/core/ops'
import { BACK_PARTS, newBook, type Book, type CoverDesign, type Element, type FilterId, type FrameId, type Page } from '../../src/core/model'
import { cleanLook, fromJson, toJson } from '../../src/core/serialize'
import { LANGS, say, type LangId } from '../../src/core/lang'
import { setLanguage } from '../../src/core/language'
import { CLOTH_COLOURS, PAPER } from '../../src/core/style'
import { contrast } from '../../src/core/coverColour'
import { paperBase } from '../../src/core/paper'
import { stylePaper } from '../../src/core/styles'
import { PAGE_PRESETS } from '../../src/core/units'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>
const ALL: CoverDesign[] = ['kraft', 'cloth', 'plain', 'photo', 'split', 'framed', 'window', 'collage', 'pattern', 'illustrated']
const crop = { x: 0, y: 0, w: 1, h: 1 }
const box = { x: 10, y: 10, w: 50, h: 50 }
const photo = (id: string, frame: FrameId, extra: Partial<PhotoEl> = {}): PhotoEl =>
  ({ id, type: 'photo', box, rotation: 0, photoId: 'a', crop, frame, ...extra })
const page = (id: string, kind: Page['kind'], paper: Partial<Page>, elements: Element[] = []): Page =>
  ({ id, kind, background: 'lined', ...paper, elements })
const book = (pages: Page[], patch: Partial<Book> = {}): Book => ({
  ...newBook('Goa 2024', 'Atish'),
  photos: [{ id: 'a', relPath: 'a.jpg', size: 1, takenAt: null }],
  pages, ...patch,
})

const p2 = (n: number) => String(n).padStart(2, '0')
function items(n: number): MediaItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-${p2(5 + Math.floor(i / 4))}T${p2(9 + (i % 4))}:00:00`,
    camera: 'cam', orientation: 1, width: 4000, height: 3000,
  }))
}
function laidOut(n = 8): Book {
  const its = items(n)
  const b = newBook('Goa 2024', 'Atish')
  return autoLayout({ ...b, photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
}

const baseLook = (patch: Partial<Look> = {}): Look => ({
  theme: 'minimal',
  cover: { design: 'cloth', clothColor: CLOTH_COLOURS.navy },
  trim: { w: PAGE_PRESETS.A5.w, h: PAGE_PRESETS.A5.h, preset: 'A5' },
  bleed: 4, safe: 6, gutterSafe: 18,
  papers: { content: { background: 'dotted', paperColor: '#eeeeee' } },
  frame: 'round', filter: 'sepia',
  printShop: { binding: 'hardcover' },
  copyNameOnCover: false,
  ...patch,
})

/** What is on the two covers. */
const coversOf = (b: Book) => b.pages.filter((p) => p.kind === 'cover' || p.kind === 'back').map((p) => p.elements)
const photosOf = (b: Book) => b.pages.flatMap((p) => p.elements.filter((e): e is PhotoEl => e.type === 'photo'))

describe('lookOf', () => {
  test('lookOf reads style, cover with cloth colour, size, margins, print shop and name-on-cover', () => {
    const b = book([page('c', 'cover', { background: 'cloth', paperColor: '#123456' })], {
      theme: 'vintage', cover: { design: 'cloth' }, bleed: 2, safe: 7, gutterSafe: 20,
      trim: { w: 200, h: 250, preset: 'custom' }, printShop: { binding: 'hardcover', spineMm: 12 }, copyNameOnCover: false,
    })
    const l = lookOf(b)
    expect(l.theme).toBe('vintage')
    expect(l.cover).toEqual({ design: 'cloth', clothColor: '#123456' })
    expect(l.trim).toEqual({ w: 200, h: 250, preset: 'custom' })
    expect([l.bleed, l.safe, l.gutterSafe]).toEqual([2, 7, 20])
    // The spine width is measured for this book's page count, so a look never carries it.
    expect(l.printShop).toEqual({ binding: 'hardcover' })
    expect(l.copyNameOnCover).toBe(false)

    const ill = lookOf(book([], { cover: { design: 'illustrated', illustration: 'beach' } }))
    expect(ill.cover).toEqual({ design: 'illustrated', illustration: 'beach' })
    expect(ill.printShop).toBeUndefined()
    expect(ill.copyNameOnCover).toBeUndefined()
    // No cover page: the cloth colour stored on the book.
    expect(lookOf(book([], { cover: { design: 'cloth', clothColor: '#654321' } })).cover).toEqual({ design: 'cloth', clothColor: '#654321' })
  })

  test('lookOf takes the most common content paper and skips photo-backed pages', () => {
    const b = book([
      page('1', 'content', { background: 'grid', paperColor: '#111111' }),
      page('2', 'content', { background: 'photo', bgPhotoId: 'a', bgFade: 0.35 }),
      page('3', 'content', { background: 'photo', bgPhotoId: 'a', bgFade: 0.35 }),
      page('4', 'content', { background: 'photo', bgPhotoId: 'a', bgFade: 0.35 }),
      page('5', 'content', { background: 'dotted', paperColor: '#222222' }),
      page('6', 'content', { background: 'dotted', paperColor: '#222222' }),
      page('7', 'notes', { background: 'grid', paperColor: '#333333' }),
      page('8', 'notes', { background: 'dotted', paperColor: '#444444', bgFade: 0.5 }),
    ])
    const l = lookOf(b)
    expect(l.papers.content).toEqual({ background: 'dotted', paperColor: '#222222' })
    // A tie goes to the first page's paper.
    expect(l.papers.notes).toEqual({ background: 'grid', paperColor: '#333333' })
    expect(Object.values(l.papers).some((p) => p && 'bgPhotoId' in p)).toBe(false)
    // No pages of a kind: left out.
    expect(l.papers.crew).toBeUndefined()
    expect(l.papers.dedication).toBeUndefined()
  })

  test('lookOf leaves out a kind whose paper is the style default', () => {
    // Diary's content paper is lined with the default colour, stored without paperColor or with it explicitly.
    const b = book([
      page('1', 'content', { background: 'lined' }),
      page('2', 'content', { background: 'lined', paperColor: PAPER }),
      page('3', 'crew', { background: 'grid', paperColor: '#abcdef' }),
    ])
    expect(stylePaper('diary', 'content')).toEqual({ background: 'lined' })
    const l = lookOf(b)
    expect(l.papers.content).toBeUndefined()
    expect(l.papers.crew).toEqual({ background: 'grid', paperColor: '#abcdef' })
  })

  test('lookOf frame: most used among day photos, ignoring crew faces, cover hero, back photo and panoramas; tie by FRAMES order', () => {
    const b = book([
      page('c', 'cover', { background: 'kraft' }, [photo('h', 'film', { role: 'cover-hero' })]),
      page('w', 'crew', {}, [photo('f1', 'film', { role: 'crew-face' }), photo('f2', 'film', { role: 'crew-face' })]),
      page('1', 'content', {}, [photo('a', 'round'), photo('b', 'border'), photo('p', 'film', { panorama: { id: 'x', half: 'left' } })]),
      page('2', 'content', {}, [photo('d', 'round'), photo('e', 'border'), photo('q', 'film', { panorama: { id: 'x', half: 'right' } })]),
      page('k', 'back', { background: 'kraft' }, [photo('bp', 'film', { role: 'back-photo' })]),
    ])
    expect(lookPhotos(b).map((e) => e.id)).toEqual(['a', 'b', 'd', 'e'])
    // round 2, border 2: border comes first in FRAMES.
    expect(lookOf(b).frame).toBe('border')
    const more = book([page('1', 'content', {}, [photo('a', 'round'), photo('b', 'round'), photo('c', 'none')])])
    expect(lookOf(more).frame).toBe('round')
  })

  test('lookOf filter counts no filter; tie goes to no filter', () => {
    const f = (id: string, filter?: FilterId) => photo(id, 'polaroid', filter ? { filter } : {})
    expect(lookOf(book([page('1', 'content', {}, [f('a', 'sepia'), f('b', 'sepia'), f('c')])])).filter).toBe('sepia')
    expect(lookOf(book([page('1', 'content', {}, [f('a', 'sepia'), f('c')])])).filter).toBeNull()
    expect(lookOf(book([page('1', 'content', {}, [f('a', 'sepia'), f('b'), f('c'), f('d', 'bw')])])).filter).toBeNull()
    expect(lookOf(book([page('1', 'content', {}, [f('a', 'warm'), f('d', 'bw')])])).filter).toBe('bw')
  })

  test('lookOf of a book with no counted photos has no frame or filter', () => {
    const b = book([page('c', 'cover', { background: 'kraft' }, [photo('h', 'film', { role: 'cover-hero', filter: 'bw' })])])
    const l = lookOf(b)
    expect(l.frame).toBeUndefined()
    expect(l.filter).toBeUndefined()
    expect('frame' in l).toBe(false)
    expect('filter' in l).toBe(false)
  })
})

describe('applyLook', () => {
  test('applyLook on a pageless book stores theme, cover (with clothColor), size and pageLook', () => {
    const b = newBook('Next trip', 'Atish')
    const out = applyLook(baseLook(), { pageSize: true })(b)
    expect(out.theme).toBe('minimal')
    expect(out.cover).toEqual({ design: 'cloth', clothColor: CLOTH_COLOURS.navy })
    expect(out.trim).toEqual({ w: PAGE_PRESETS.A5.w, h: PAGE_PRESETS.A5.h, preset: 'A5' })
    expect([out.bleed, out.safe, out.gutterSafe]).toEqual([4, 6, 18])
    expect(out.printShop).toEqual({ binding: 'hardcover' })
    expect(out.copyNameOnCover).toBe(false)
    expect(out.pageLook).toEqual({ papers: { content: { background: 'dotted', paperColor: '#eeeeee' } }, frame: 'round', filter: 'sepia' })
    expect(out.pages).toEqual([])
    // A photo cover is stored as is before the build (the build falls back to kraft if it has no photo).
    expect(applyLook(baseLook({ cover: { design: 'photo' } }), { pageSize: true })(b).cover).toEqual({ design: 'photo' })
    // Missing print shop and name-on-cover remove them.
    const had = { ...b, printShop: { binding: 'softcover' as const }, copyNameOnCover: false }
    const cleared = applyLook(baseLook({ printShop: undefined, copyNameOnCover: undefined, frame: undefined, filter: undefined }), { pageSize: true })(had)
    expect('printShop' in cleared).toBe(false)
    expect('copyNameOnCover' in cleared).toBe(false)
    expect(cleared.pageLook).toEqual({ papers: { content: { background: 'dotted', paperColor: '#eeeeee' } } })
  })

  test('applyLook with pageSize false keeps trim, margins and every page box', () => {
    const b0 = laidOut()
    const out = applyLook(baseLook(), { pageSize: false })(b0)
    expect(out.trim).toEqual(b0.trim)
    expect([out.bleed, out.safe, out.gutterSafe]).toEqual([b0.bleed, b0.safe, b0.gutterSafe])
    // Boxes of everything but the cover (which the cover design re-lays out) stay where they were.
    const boxes = (b: Book) => b.pages.filter((p) => p.kind !== 'cover').map((p) => p.elements.map((e) => e.box))
    expect(boxes(out)).toEqual(boxes(b0))
    expect(out.pages.map((p) => p.id)).toEqual(b0.pages.map((p) => p.id))
  })

  test('applyLook on a built book sets frames and filters on day photos only and papers on non-photo pages', () => {
    const b0 = laidOut()
    const heroPages = b0.pages.filter((p) => p.bgPhotoId).map((p) => p.id)
    const out = applyLook(baseLook({ papers: { content: { background: 'dotted', paperColor: '#eeeeee' }, notes: { background: 'grid' } } }), { pageSize: false })(b0)
    const counted = new Set(lookPhotos(b0).map((e) => e.id))
    expect(counted.size).toBeGreaterThan(0)
    for (const e of photosOf(out)) {
      if (counted.has(e.id)) expect([e.frame, e.filter]).toEqual(['round', 'sepia'])
      else expect(e.filter).toBeUndefined()
    }
    const hero = out.pages.find((p) => p.kind === 'cover')!.elements.find((e) => e.type === 'photo' && e.role === 'cover-hero') as PhotoEl
    expect(hero.frame).toBe('polaroid')
    for (const p of out.pages) {
      if (p.kind === 'content' && !p.bgPhotoId) expect([p.background, p.paperColor]).toEqual(['dotted', '#eeeeee'])
      if (p.kind === 'notes' && !p.bgPhotoId) expect([p.background, p.paperColor]).toEqual(['grid', undefined])
      if (heroPages.includes(p.id)) expect(p.background).toBe('photo')
    }
    // The book now remembers the look for rebuilds.
    expect(out.pageLook?.frame).toBe('round')
  })

  test('applyLook photo cover with no cover photo becomes kraft', () => {
    const b = book([page('c', 'cover', { background: 'cloth', paperColor: CLOTH_COLOURS.charcoal }), page('k', 'back', { background: 'cloth', paperColor: CLOTH_COLOURS.charcoal })], { theme: 'minimal', cover: { design: 'cloth' } })
    const out = applyLook(baseLook({ cover: { design: 'photo' } }), { pageSize: false })(b)
    expect(out.cover).toEqual({ design: 'kraft' })
    expect(out.pages[0].background).toBe('kraft')
  })

  test('applyLook is one Op and never touches title, crew, captions or texts other than restyling', () => {
    const b0 = { ...laidOut(), crew: [{ id: 'm', name: 'Asha', note: 'Hi' }], title: 'Goa', author: 'Atish' }
    const h = new History(b0)
    h.apply(applyLook(baseLook(), { pageSize: true }))
    const out = h.current
    expect([out.title, out.author, out.crew, out.photos, out.picks]).toEqual([b0.title, b0.author, b0.crew, b0.photos, b0.picks])
    const texts = (b: Book) => b.pages.flatMap((p) => p.elements.flatMap((e) => (e.type === 'text' ? [e.text] : [])))
    expect(texts(out)).toEqual(texts(b0))
    const captions = (b: Book) => photosOf(b).map((e) => [e.id, e.caption, e.photoId])
    expect(captions(out)).toEqual(captions(b0))
    expect(h.undo()).toBe(true)
    expect(h.current).toBe(b0)
    expect(h.canUndo).toBe(false)
  })

  test('applyPageLook without a pageLook returns the same book; filter null removes filters', () => {
    const b = book([page('1', 'content', {}, [photo('a', 'round', { filter: 'bw' })])])
    expect(applyPageLook(b)).toBe(b)
    const out = applyPageLook({ ...b, pageLook: { filter: null } })
    expect(photosOf(out)[0].filter).toBeUndefined()
    expect(photosOf(out)[0].frame).toBe('round')
    // No frame or filter in pageLook: photos stay as they are.
    const kept = { ...b, pageLook: { papers: {} } }
    expect(applyPageLook(kept)).toBe(kept)
  })
})

describe('final review calls', () => {
  test('applyLook with style-default papers resets hand-set papers to the style, unrecorded, and a rebuild agrees', () => {
    const a = laidOut()
    expect(lookOf(a).papers).toEqual({})
    const b0 = laidOut()
    const b = { ...b0, pages: b0.pages.map((p) => (p.kind === 'content' && !p.bgPhotoId ? { ...p, background: 'grid' as const, paperColor: '#aabbcc' } : p)) }
    const out = applyLook(lookOf(a), { pageSize: false })(b)
    const papers = (x: Book) => x.pages.filter((p) => !p.bgPhotoId && p.kind !== 'cover' && p.kind !== 'back').map((p) => [p.kind, p.background, p.paperColor])
    for (const p of out.pages) if (p.kind === 'content' && !p.bgPhotoId) expect([p.background, p.paperColor]).toEqual(['lined', undefined])
    expect(out.pageLook?.papers).toEqual({})
    const rebuilt = autoLayout(out, items(8))
    expect(papers(rebuilt)).toEqual(papers(out))
  })

  test('a look never carries the spine width; applying one keeps the book\'s own spine width', () => {
    const src = book([], { printShop: { binding: 'hardcover', spineMm: 12, wrapMm: 15, maxPages: 80 } })
    expect(lookOf(src).printShop).toEqual({ binding: 'hardcover', wrapMm: 15, maxPages: 80 })
    const target = book([], { printShop: { binding: 'softcover', spineMm: 9 } })
    const out = applyLook(baseLook({ printShop: { binding: 'hardcover', spineMm: 30, wrapMm: 15 } }), { pageSize: false })(target)
    expect(out.printShop).toEqual({ binding: 'hardcover', wrapMm: 15, spineMm: 9 })
    expect(applyLook(baseLook({ printShop: { binding: 'hardcover' } }), { pageSize: false })(book([])).printShop).toEqual({ binding: 'hardcover' })
  })

  test('a look with no frame or filter keeps the book\'s remembered frame and filter', () => {
    const b = book([], { pageLook: { papers: { notes: { background: 'grid' } }, frame: 'round', filter: 'sepia' } })
    const out = applyLook(baseLook({ frame: undefined, filter: undefined }), { pageSize: false })(b)
    expect(out.pageLook).toEqual({ papers: { content: { background: 'dotted', paperColor: '#eeeeee' } }, frame: 'round', filter: 'sepia' })
    // A look's own frame and filter still win.
    expect(applyLook(baseLook({ frame: 'film', filter: null }), { pageSize: false })(b).pageLook).toMatchObject({ frame: 'film', filter: null })
  })

  test('lookOf a book with no pages takes papers, frame and filter from its pageLook', () => {
    const b = book([], { pageLook: { papers: { content: { background: 'lined' }, crew: { background: 'grid', paperColor: '#abcdef' } }, frame: 'round', filter: null } })
    const l = lookOf(b)
    // The style's own paper is still left out.
    expect(l.papers).toEqual({ crew: { background: 'grid', paperColor: '#abcdef' } })
    expect(l.frame).toBe('round')
    expect(l.filter).toBeNull()
    expect('frame' in lookOf(book([]))).toBe(false)
  })

  test('a paper with a photo background is never read into a look or pageLook', () => {
    const b = book([page('1', 'content', {})], { pageLook: { papers: { content: { background: 'dotted' } } } })
    const raw = JSON.parse(toJson(b))
    raw.pageLook.papers.notes = { background: 'photo', bgFade: 0.3 }
    expect(fromJson(JSON.stringify(raw)).pageLook).toEqual({ papers: { content: { background: 'dotted' } } })
  })
})

describe('saving', () => {
  test('setCoverDesign records clothColor on book.cover', () => {
    const b0 = laidOut()
    const out = setCoverDesign('cloth', { clothColor: CLOTH_COLOURS.navy })(b0)
    expect(out.cover).toEqual({ design: 'cloth', clothColor: CLOTH_COLOURS.navy, placedIds: ['p0'] })
    expect(setCoverDesign('kraft')(out).cover).toEqual({ design: 'kraft', placedIds: ['p0'] })
  })

  test('a book with pageLook and cover.clothColor round-trips; bad kinds/frames/filters/colours are dropped', () => {
    const b = book([page('1', 'content', {})], {
      cover: { design: 'cloth', clothColor: '#102030' },
      pageLook: { papers: { content: { background: 'dotted', paperColor: '#eeeeee', bgFade: 0.2 }, crew: { background: 'grid' } }, frame: 'round', filter: null },
    })
    expect(fromJson(toJson(b))).toEqual(b)

    const raw = JSON.parse(toJson(b))
    raw.cover.clothColor = 'red'
    raw.pageLook = {
      papers: { content: { background: 'dotted', bgPhotoId: 'a' }, cover: { background: 'kraft' }, notes: { background: 'velvet' }, crew: 'x', dedication: { background: 'grid', paperColor: 'blue' } },
      frame: 'heart', filter: 'neon',
    }
    const read = fromJson(JSON.stringify(raw))
    expect(read.cover).toEqual({ design: 'cloth' })
    expect(read.pageLook).toEqual({ papers: { content: { background: 'dotted' } } })

    raw.pageLook = 'nonsense'
    expect('pageLook' in fromJson(JSON.stringify(raw))).toBe(false)
    raw.pageLook = { filter: 'sepia' }
    expect(fromJson(JSON.stringify(raw)).pageLook).toEqual({ filter: 'sepia' })
  })
})

describe('book language in a look', () => {
  const heading = (lang: 'en' | 'hi'): Element => ({
    id: 'h', type: 'text', box, rotation: 0, text: say(lang, { key: 'day', args: [1] }), font: 'caveat', sizePt: 18, color: '#222222', align: 'left',
    role: 'day-heading', said: { key: 'day', args: [1] },
  })
  test('lookOf always carries lang, English included', () => {
    expect(lookOf(book([], { lang: 'de' })).lang).toBe('de')
    expect(lookOf(book([])).lang).toBe('en')
  })
  test('applyLook with lang sets it and rewrites the recorded words', () => {
    const out = applyLook(baseLook({ lang: 'hi' }), { pageSize: false })(book([page('1', 'content', {}, [heading('en')])]))
    expect(out.lang).toBe('hi')
    expect(out.pages[0].elements[0]).toMatchObject({ text: say('hi', { key: 'day', args: [1] }) })
  })
  test('a look read from an English book switches a Hindi book to English', () => {
    const english = lookOf(book([]))
    const out = applyLook(english, { pageSize: false })(book([page('1', 'content', {}, [heading('hi')])], { lang: 'hi' }))
    expect('lang' in out).toBe(false)
    expect(out.pages[0].elements[0]).toMatchObject({ text: 'Day 1' })
  })
  test('a look saved before this version (no lang) keeps the book\'s language', () => {
    const old = baseLook()
    delete old.lang
    const out = applyLook(old, { pageSize: false })(book([page('1', 'content', {}, [heading('hi')])], { lang: 'hi' }))
    expect(out.lang).toBe('hi')
    expect(out.pages[0].elements[0]).toMatchObject({ text: say('hi', { key: 'day', args: [1] }) })
  })
})

describe('both covers in a look', () => {
  const its = items(12)
  const trip = (prefix: string, n = 12): Book => {
    const own = its.slice(0, n).map((i) => ({ ...i, id: i.id.replace('p', prefix), relPath: `${prefix}${i.relPath}` }))
    return autoLayout({ ...newBook('Goa 2024', 'Atish'), crew: [{ id: 'm', name: 'Asha' }], photos: own.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: own.map((i) => i.id) }, own)
  }
  const use = (look: Look, pageSize = false) => applyLook(look, { pageSize, items: its })
  const chain = (b: Book, ...ops: Op[]) => ops.reduce((x, op) => op(x), b)
  const pageOf = (b: Book, kind: 'cover' | 'back') => b.pages.find((p) => p.kind === kind)!
  const textOf = (b: Book, kind: 'cover' | 'back', role: string) => pageOf(b, kind).elements.find((e): e is TextEl => e.type === 'text' && e.role === role)!
  const lineOf = (b: Book, key: string) => pageOf(b, 'back').elements.find((e): e is TextEl => e.type === 'text' && e.said?.key === key)
  const placed = (b: Book) => pageOf(b, 'cover').elements.filter((e): e is PhotoEl => e.type === 'photo')
  const ticks = (b: Book) => { const p = backParts(b, its); return BACK_PARTS.filter((k) => p[k].on) }
  const styled = () => chain(trip('q'),
    setCoverDesign('collage', { color: '#5c6638', items: [] }), setCollageCount(4, []), setCoverPhoto('q7', 1), setTitlePlace('top'),
    setBackDesign('pattern', [], { color: '#b9c8ab', pattern: 'dots' }), setBackPhoto('q5'), setBackPart('blurb', false, []), setBackPart('made', false, []))

  test('a look carries both covers, and nothing of the photos or of where things were', () => {
    const l = lookOf(styled())
    expect(l.cover).toEqual({ design: 'collage', color: '#5c6638', titleAt: 'top', photoCount: 4 })
    expect(l.back).toEqual({ design: 'pattern', color: '#b9c8ab', pattern: 'dots', off: ['blurb', 'made'] })
    const seen = new Set<string>()
    for (const d of ALL) for (const e of ALL) {
      const b = chain(trip('q'), setCoverDesign(d, { items: [] }), setCoverPhoto('q7'), setBackDesign(e, []), setBackPhoto('q5'), setBackDesign('plain', []), setBackDesign(e, []), setPrintMargins({ safe: 9 }), setBackPart('until', false, []), setBackPart('until', true, []))
      const look = lookOf(b)
      expect(JSON.stringify(look), `${d} ${e}`).not.toMatch(/q\d/)
      Object.keys({ ...look.cover, ...look.back }).forEach((k) => seen.add(k))
      expect(look.back!.design).toBe(e)
      expect(cleanLook(JSON.parse(JSON.stringify(look))), `${d} ${e}`).toEqual(look)
    }
    expect([...seen].sort()).toEqual(['clothColor', 'color', 'design', 'illustration', 'pattern'])
  })

  test('a back that follows the front is Same as front in a look, whatever else it notes', () => {
    const b = trip('q')
    expect(lookOf(b).back).toEqual({})
    const noted = setPrintMargins({ safe: 9 })(b)
    expect(noted.backCover).toBeDefined()
    expect(lookOf(noted).back).toEqual({})
    expect(lookOf(setBackPart('until', true, [])(setBackPart('until', false, [])(noted))).back).toEqual({})
    expect(lookOf(setBackPart('until', false, [])(b)).back).toEqual({ off: ['until'] })
    // What it had before following again is only remembered.
    expect(lookOf(setBackDesign('same', [])(setBackDesign('window', [], { color: '#ffffff' })(b))).back).toEqual({})
  })

  test('the strip beside a photo is a tick of its own, carried only with a design that shows one', () => {
    const tall = { ...trip('q'), trim: { w: 210, h: 297, preset: 'A4' } }
    const b = chain(tall, setBackDesign('window', []), setBackPart('photos', true, []))
    const shown = { ...b, backCover: { ...b.backCover, strip: true as const } }
    expect(lookOf(shown).back).toEqual({ design: 'window', color: '#2c3e5c', strip: true })
    expect(lookOf(setBackDesign('plain', [])(shown)).back).not.toHaveProperty('strip')
  })

  test('using it gives another trip both covers with its own photos, built or not', () => {
    const src = styled(), look = lookOf(src)
    for (const [name, out] of [['built', use(look)(trip('p'))], ['unbuilt', autoLayout(use(look, true)({ ...trip('p'), pages: [], cover: undefined }), its)]] as const) {
      expect(out.cover, name).toMatchObject({ design: 'collage', color: '#5c6638', titleAt: 'top', photoCount: 4 })
      expect(out.backCover, name).toMatchObject({ design: 'pattern', color: '#b9c8ab', pattern: 'dots', off: ['blurb', 'made'] })
      expect(placed(out), name).toHaveLength(4)
      expect(new Set(placed(out).map((e) => e.photoId)).size).toBe(4)
      expect(out.cover!.photoIds, name).toBeUndefined()
      expect(JSON.stringify(out), name).not.toMatch(/"q\d/)
      expect(ticks(out), name).toEqual(ticks(src))
      expect(pageOf(out, 'back')).toMatchObject({ background: 'plain', paperColor: '#b9c8ab', pattern: 'dots' })
      const title = textOf(out, 'cover', 'title').box, want = textOf(src, 'cover', 'title').box
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(title[k], `${name} ${k}`).toBeCloseTo(want[k], 6)
      expect(lookOf(out).cover).toEqual(look.cover)
      expect(lookOf(out).back).toEqual(look.back)
    }
  })

  test('every design on both covers comes over, in another style too', () => {
    for (const theme of ['diary', 'scrapbook'] as const) for (const d of ALL) {
      const src = chain(trip('q'), applyStyle(theme), setCoverDesign(d, { items: [], color: '#efc9c0' }), setBackDesign(d, [], { color: '#1f6b6b' }))
      const out = use(lookOf(src))(chain(trip('p'), applyStyle('minimal'), setCoverDesign('split', { items: its, color: '#000000' }), setTitlePlace('top')))
      for (const kind of ['cover', 'back'] as const) {
        const a = pageOf(out, kind), z = pageOf(src, kind)
        expect([a.background, a.paperColor, a.pattern, a.illustration], `${theme} ${d} ${kind}`).toEqual([z.background, z.paperColor, z.pattern, z.illustration])
      }
      expect(titleAtOf(out.cover!), d).toBe(titleAtOf(src.cover!))
      expect(textOf(out, 'cover', 'title').color).toBe(textOf(src, 'cover', 'title').color)
      expect(lineOf(out, 'until')?.color).toBe(lineOf(src, 'until')?.color)
    }
  })

  test('a look from before says nothing of the back: an own one stays just as it is, one that follows goes along', () => {
    const { back: _back, ...older } = lookOf(chain(trip('q'), setCoverDesign('cloth', { clothColor: '#6e2a35' })))
    void _back
    const b = chain(trip('p'), setBackDesign('window', its, { color: '#ffffff' }), setBackPart('until', false, its))
    const out = use(older)(b)
    expect(out.backCover).toEqual(b.backCover)
    expect(pageOf(out, 'back')).toEqual(pageOf(b, 'back'))
    expect(pageOf(use(older)(trip('p')), 'back')).toMatchObject({ background: 'cloth', paperColor: '#6e2a35' })
  })

  test('Same as front in a look makes a back of its own follow again', () => {
    const look = lookOf(chain(trip('q'), setCoverDesign('plain', { color: '#6e2a35' })))
    const b = chain(trip('p'), setBackDesign('window', its, { color: '#ffffff' }), setBackPart('until', false, its))
    const out = use(look)(b)
    expect(out.backCover?.design).toBeUndefined()
    expect(pageOf(out, 'back').paperColor).toBe('#6e2a35')
    expect(pageOf(out, 'back').elements.some((e) => e.type === 'photo' && e.role === 'back-hero')).toBe(false)
    expect(ticks(out)).toContain('until')
  })

  test('with too few photos the designs give way as they do in a build', () => {
    const want: [CoverDesign, number, CoverDesign][] = [['collage', 1, 'framed'], ['collage', 0, 'plain'], ['split', 0, 'plain'], ['framed', 0, 'plain'], ['window', 0, 'plain'], ['photo', 0, 'kraft'], ['collage', 2, 'collage']]
    for (const [design, n, gets] of want) {
      const look = { ...lookOf(trip('q')), cover: { design, color: '#a84f32', titleAt: 'top' as const }, back: { design, color: '#1f6b6b' } }
      for (const [name, out] of [['built', use(look)(trip('p', n))], ['unbuilt', autoLayout(use(look)({ ...trip('p', n), pages: [], cover: undefined }), its.slice(0, n))]] as const) {
        const at = `${design} ${n} ${name}`
        expect([out.cover!.design, out.backCover!.design], at).toEqual([gets, gets])
        if (gets !== 'kraft') expect([pageOf(out, 'cover').paperColor, pageOf(out, 'back').paperColor], at).toEqual(['#a84f32', '#1f6b6b'])
        else expect(pageOf(out, 'back').background, at).toBe('kraft')
        expect(placed(out).length, at).toBe(Math.min(n, 3))
      }
    }
  })

  test('a look\'s number of photos and title place win over what the book had; without a colour it keeps the book\'s', () => {
    const b = chain(trip('p'), setCoverDesign('collage', { items: its, color: '#ffffff' }), setCollageCount(4, its), setTitlePlace('top'))
    const plain = use({ ...lookOf(trip('q')), cover: { design: 'collage' }, back: { design: 'pattern' } })(b)
    expect(placed(plain)).toHaveLength(3)
    expect(plain.cover!.titleAt).toBeUndefined()
    expect(plain.cover!.color).toBe('#ffffff')
    expect(plain.backCover).toMatchObject({ design: 'pattern', pattern: 'contours', color: '#ffffff' })
  })

  test('what the owner did on the covers stays: pictures, places, words and captions', () => {
    let b = chain(trip('p'), setCoverDesign('collage', { items: its }), setCoverPhoto('p9', 2), setBackDesign('kraft', its))
    const cover = pageOf(b, 'cover'), back = pageOf(b, 'back'), hero = placed(b)[0]
    const until = lineOf(b, 'until')!, blurb = textOf(b, 'back', 'back-blurb'), strip = back.elements.find((e): e is PhotoEl => e.type === 'photo' && e.role === 'back-photo')!
    b = chain(b,
      updateElement(cover.id, hero.id, { box: { ...hero.box, x: hero.box.x + 4 }, frame: 'border', filter: 'bw' }),
      updateElement(back.id, until.id, { text: 'Next: Spiti' }), updateElement(back.id, blurb.id, { box: { ...blurb.box, x: blurb.box.x + 6 } }), updateElement(back.id, strip.id, { caption: 'Us' }))
    const own = lookOf(b)
    const strips = (x: Book) => pageOf(x, 'back').elements.filter((e) => e.type === 'photo' && e.role === 'back-photo')
    // The same covers in another style: nothing the owner placed is laid out again.
    for (const theme of ['diary', 'vintage', 'minimal'] as const) {
      const out = use({ ...own, theme })(b)
      expect(placed(out).map((e) => [e.photoId, e.box, e.frame, e.filter]), theme).toEqual(placed(b).map((e) => [e.photoId, e.box, e.frame, e.filter]))
      expect(out.cover!.photoIds).toEqual(['p9'])
    }
    // A look that leaves parts out takes only the app's own: re-worded and moved lines stay, and the strip is put away whole.
    const less = use({ ...own, back: { design: 'kraft', off: [...BACK_PARTS] } })(b)
    const left = pageOf(less, 'back').elements
    expect(left.find((e) => e.id === until.id)).toMatchObject({ text: 'Next: Spiti', box: until.box })
    expect(left.find((e) => e.id === blurb.id)).toMatchObject({ box: { ...blurb.box, x: blurb.box.x + 6 } })
    expect(ticks(less)).toEqual(['blurb', 'until'])
    expect(less.backCover!.off).toEqual(['photos', 'facts', 'barcode', 'made'])
    expect(strips(less)).toEqual([])
    expect(strips(setBackPart('photos', true, its)(fromJson(toJson(less))))).toEqual(strips(b))
    expect(strips(setBackPart('photos', true, its)(autoLayout(less, its))).map((e) => [e.id, e.box])).toEqual(strips(b).map((e) => [e.id, e.box]))
    // Beside a photo of the back's own the strip is unticked by default, and is put away too.
    const beside = use({ ...own, back: { design: 'window', color: '#ffffff' } })(b)
    expect(strips(beside)).toEqual([])
    expect(strips(setBackDesign('kraft', its)(beside))).toEqual(strips(b))
    // A part the owner deleted by hand stays away, like with another design.
    const gone = removeElement(back.id, back.elements.find((e) => e.type === 'text' && e.said?.key === 'facts')!.id)(b)
    expect(ticks(use(lookOf(gone))(gone))).toEqual(ticks(gone))
  })

  test('a part unticked in the book is ticked again by a look that has it, also once there is room', () => {
    const b = chain(trip('p'), setBackPart('until', false, its), setBackPart('photos', false, its))
    const look = lookOf(trip('q'))
    expect(ticks(use(look)(b))).toEqual([...BACK_PARTS])
    expect(use(look)(b).backCover?.off).toBeUndefined()
    const tight = use({ ...look, back: { design: 'split', color: '#ffffff' } })(b)
    expect(tight.backCover!.off).toBeUndefined()
    expect(ticks(tight)).not.toContain('photos')
    expect(ticks(setBackDesign('kraft', its)(tight))).toEqual([...BACK_PARTS])
  })
})

describe('a cover paper the owner set by hand', () => {
  const its = items(12)
  const papers: PaperPatch[] = [
    { background: 'lined', paperColor: '#ffeeaa' }, { background: 'kraft' }, { background: 'plain', paperColor: '#123456' }, { background: 'cloth', paperColor: '#654321' },
    { background: 'photo', bgPhotoId: 'p5', bgFade: 0.4 },
  ]
  const paperOn = (b: Book, kind: 'cover' | 'back') => { const { background, paperColor, bgPhotoId, bgFade } = b.pages.find((p) => p.kind === kind)!; return { background, paperColor, bgPhotoId, bgFade } }
  const both = (design: CoverDesign, hex = '#b5d3e2') => (b: Book): Book => setBackDesign(design, its, { color: hex })(setCoverDesign(design, { items: its, color: hex })(b))
  const set = (kind: 'cover' | 'back', paper: PaperPatch) => (b: Book): Book => setPagePaper(b.pages.find((p) => p.kind === kind)!.id, paper)(b)
  const use = (from: Book, b: Book) => applyLook(lookOf(from, its), { pageSize: false, items: its })(b)

  /** The colours of the app's words on a cover, the year's bars included. */
  const inks = (b: Book, kind: 'cover' | 'back') => b.pages.find((p) => p.kind === kind)!.elements.flatMap((e) =>
    (e.type === 'text' && ['title', 'dates', 'back-blurb', 'back-line'].includes(e.role ?? '') ? [e.color] : e.type === 'doodle' && e.role === 'back-barcode' ? e.strokes.map((s) => s.color) : []))
  const worst = (b: Book, kind: 'cover' | 'back') => { const p = b.pages.find((x) => x.kind === kind)!; return Math.min(...inks(b, kind).map((c) => contrast(c, paperBase(p.background, p.paperColor)))) }
  /** Elements without the colours of their words. */
  const bare = (els: Element[][]) => els.map((l) => l.map((e) => (e.type === 'text' ? { ...e, color: '' } : e.type === 'doodle' ? { ...e, strokes: e.strokes.map((s) => ({ ...s, color: '' })) } : e)))

  test('has words that read on it, whatever colour the look brings, on both covers', () => {
    const built = laidOut(12)
    const plainPapers = papers.filter((p) => p.background !== 'photo').concat([{ background: 'plain', paperColor: '#888888' }, { background: 'dotted' }])
    for (const theme of ['diary', 'minimal', 'vintage', 'scrapbook'] as const) for (const design of ALL) for (const paper of plainPapers) for (const own of [true, false]) for (const [was, hex] of [['#ffffff', '#2c3e5c'], ['#2c3e5c', '#ffffff']]) {
      const front = setCoverDesign(design, { items: its, color: was })(built), b = own ? setBackDesign(design, its, { color: was })(front) : front
      const look = { ...lookOf(setCoverDesign(design, { items: its, color: hex })(b), its), theme }, where = `${theme} ${design} ${paper.background} ${own ? 'own' : 'same'} ${hex}`
      for (const kind of ['cover', 'back'] as const) {
        const kept = set(kind, paper)(b), out = applyLook(look, { pageSize: false, items: its })(kept)
        expect(paperOn(out, kind), `${where} ${kind}`).toEqual(paperOn(kept, kind))
        expect(worst(out, kind), `${where} ${kind}`).toBeGreaterThanOrEqual(4.5)
        const twice = applyLook(look, { pageSize: false, items: its })(out)
        expect(twice.pages, `${where} ${kind} twice`).toEqual(out.pages)
      }
    }
  }, 60_000)
  test('and the words still follow the cover when its paper goes, except in a colour of the owner\'s', () => {
    const front = setCoverDesign('plain', { color: '#ffffff' })(laidOut(12)), kept = set('back', { background: 'lined' })(front)
    const look = lookOf(setCoverDesign('plain', { color: '#2c3e5c' })(front), its), out = applyLook(look, { pageSize: false, items: its })(kept)
    for (const next of [setCoverDesign('plain', { color: '#6e2a35' })(out), setCoverDesign('cloth')(out), setBackDesign('plain', its, { color: '#1f6b6b' })(out), applyStyle('minimal')(out)]) {
      expect(paperOn(next, 'back')).not.toEqual(paperOn(kept, 'back'))
      expect(worst(next, 'back')).toBeGreaterThanOrEqual(4.5)
    }
    const page = kept.pages.find((p) => p.kind === 'back')!, line = page.elements.find((e): e is TextEl => e.type === 'text' && e.role === 'back-blurb')!
    const mine = applyLook(look, { pageSize: false, items: its })(updateElement(page.id, line.id, { color: '#fdf000' })(kept))
    expect(mine.pages.find((p) => p.kind === 'back')!.elements.find((e) => e.id === line.id)).toMatchObject({ color: '#fdf000' })
  })
  test('of a photo keeps the colour the words had', () => {
    for (const [was, hex] of [['#ffffff', '#2c3e5c'], ['#2c3e5c', '#ffffff']]) {
      const front = setCoverDesign('plain', { color: was })(laidOut(12)), kept = set('back', papers[4])(front)
      const look = lookOf(setCoverDesign('plain', { color: hex })(front), its), out = applyLook(look, { pageSize: false, items: its })(kept)
      expect(new Set(inks(out, 'back'))).toEqual(new Set(inks(kept, 'back')))
      expect(worst(setCoverDesign('plain', { color: hex === '#ffffff' ? '#cfc4e0' : '#6e2a35' })(out), 'back')).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('stays with the book\'s own look, on both covers', () => {
    for (const design of ALL) for (const paper of papers) for (const kind of ['cover', 'back'] as const) {
      const b = set(kind, paper)(both(design)(laidOut(12))), out = use(b, b), where = `${design} ${kind} ${paper.background}`
      expect(paperOn(out, kind), where).toEqual(paperOn(b, kind))
      expect(bare(coversOf(out)), where).toEqual(bare(coversOf(b)))
    }
  })
  test('stays with a look of the same design in another colour, with the colour the words there are made for', () => {
    for (const design of ['plain', 'split', 'framed', 'window', 'collage', 'pattern'] as const) {
      const src = both(design, '#2c3e5c')(laidOut(12))
      const b = set('back', papers[0])(set('cover', papers[0])(both(design)(laidOut(12)))), out = use(src, b)
      expect(paperOn(out, 'cover'), design).toEqual(paperOn(b, 'cover'))
      expect(paperOn(out, 'back'), design).toEqual(paperOn(b, 'back'))
      expect([out.cover!.color, out.backCover!.color], design).toEqual(['#b5d3e2', '#b5d3e2'])
      expect(bare(coversOf(out)), design).toEqual(bare(coversOf(b)))
      // The app's own paper takes the colour.
      expect(paperOn(use(src, both(design)(laidOut(12))), 'cover'), design).toEqual(paperOn(src, 'cover'))
    }
  })
  test('goes with a look of another design', () => {
    const b = set('cover', papers[0])(both('plain')(laidOut(12))), src = both('framed')(laidOut(12))
    expect(paperOn(use(src, b), 'cover')).toEqual(paperOn(src, 'cover'))
  })
})

describe('a look in another language', () => {
  const its = items(12)
  test('ticks the parts by the words the book gets, so none is left off that has room in them', () => {
    const src = (lang: LangId) => setLanguage(lang)(laidOut(12))
    for (const from of LANGS) for (const to of LANGS) for (const design of ['same', 'kraft', 'split', 'pattern'] as const) {
      const look = lookOf(setBackDesign(design, its)(src(from)), its), where = `${from} on ${to} ${design}`
      const out = applyLook(look, { pageSize: false, items: its })(setBackPart('made', false, its)(src(to)))
      const want = backParts(applyLook(look, { pageSize: false, items: its })(setBackPart('made', false, its)(src(from))), its)
      const { made } = backParts(out, its)
      expect(made.on || made.problem !== null, where).toBe(true)
      expect(made, where).toEqual(want.made)
      expect(out.lang ?? 'en', where).toBe(from)
    }
  })
})
