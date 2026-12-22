import { describe, expect, test } from 'vitest'
import { applyLook, applyPageLook, lookOf, lookPhotos, type Look } from '../../src/core/bookLook'
import type { MediaItem } from '../../src/core/media'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { setCoverDesign } from '../../src/core/look'
import { History } from '../../src/core/ops'
import { newBook, type Book, type Element, type FilterId, type FrameId, type Page } from '../../src/core/model'
import { fromJson, toJson } from '../../src/core/serialize'
import { say } from '../../src/core/lang'
import { CLOTH_COLOURS, PAPER } from '../../src/core/style'
import { stylePaper } from '../../src/core/styles'
import { PAGE_PRESETS } from '../../src/core/units'

type PhotoEl = Extract<Element, { type: 'photo' }>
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
