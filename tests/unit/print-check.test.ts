import { describe, expect, test } from 'vitest'
import { newBook, type Book, type Element, type Page } from '../../src/core/model'
import type { MediaItem } from '../../src/core/media'
import { fileName, pageLabel, photoUses, printCheck } from '../../src/core/printCheck'
import { captionLook } from '../../src/core/styles'
import { PT_TO_MM } from '../../src/core/style'
import { PAGE_PRESETS } from '../../src/core/units'
import { isBackText } from '../../src/core/backRoles'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { fillBackCover } from '../../src/core/layout/backCover'
import { titlePlaces } from '../../src/core/layout/coverLayout'
import { setBackDesign, setCoverDesign, setTitlePlace } from '../../src/core/look'
import { applyLayout } from '../../src/core/layout/pageLayouts'
import { makePanorama } from '../../src/core/layout/panorama'

type PhotoEl = Extract<Element, { type: 'photo' }>
type TextEl = Extract<Element, { type: 'text' }>

const FULL = { x: 0, y: 0, w: 1, h: 1 }
const photo = (id: string, extra: Partial<PhotoEl> = {}): PhotoEl =>
  ({ id, type: 'photo', box: { x: 50, y: 50, w: 100, h: 100 }, rotation: 0, photoId: 'p', crop: FULL, frame: 'none', ...extra })
const text = (id: string, t: string, extra: Partial<TextEl> = {}): TextEl =>
  ({ id, type: 'text', box: { x: 50, y: 50, w: 60, h: 10 }, rotation: 0, text: t, font: 'caveat', sizePt: 12, color: '#000', align: 'left', ...extra })
const page = (id: string, kind: Page['kind'], elements: Element[] = [], extra: Partial<Page> = {}): Page =>
  ({ id, kind, background: 'plain', elements, ...extra })
const media = (id: string, w: number, h: number, orientation = 1): MediaItem =>
  ({ id, relPath: `trip/${id}.jpg`, size: 1, kind: 'jpg', takenAt: null, camera: null, orientation, width: w, height: h })
/** Pixels across a 100 mm window that give `dpi`. */
const px = (dpi: number, mm = 100) => Math.ceil((dpi * mm) / 25.4)

function book(pages: Page[], extra: Partial<Book> = {}): Book {
  const b = newBook('T', 'A')
  return { ...b, trim: { w: 203.2, h: 203.2, preset: '8in' }, safe: 5, gutterSafe: 15, photos: [{ id: 'p', relPath: 'trip/IMG_1.jpg', size: 1, takenAt: null }], pages, ...extra }
}
/** Pages [cover, page 2 (left), page 3 (right)]: the element under test sits on the page at `at`. */
const onPage = (els: Element[], at: 1 | 2 = 2, extra: Partial<Book> = {}) =>
  book([page('c', 'cover'), page('l', 'content', at === 1 ? els : [text('x', 'x')]), page('r', 'content', at === 2 ? els : [text('y', 'y')])], extra)

describe('blurry', () => {
  const run = (w: number, h = w, el: Partial<PhotoEl> = {}, item?: MediaItem) =>
    printCheck(onPage([photo('e', el)]), [item ?? media('p', w, h)], { copies: false })
  test('120 dpi is a warning, 175 a note, 300 nothing', () => {
    const w = run(px(120))
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ check: 'blurry', severity: 'warn', label: 'Page 3', pageId: 'r', elId: 'e', message: 'IMG_1.jpg will print blurry (120 dpi)', key: 'blurry:r:e' })
    const n = run(px(175))
    expect(n[0]).toMatchObject({ severity: 'note', message: 'IMG_1.jpg may look soft (175 dpi)' })
    expect(run(px(300))).toEqual([])
  })
  test('a crop of 0.5 halves the dpi', () => {
    expect(run(px(300), px(300), { crop: { x: 0, y: 0, w: 0.5, h: 0.5 } })[0].message).toBe('IMG_1.jpg may look soft (150 dpi)')
  })
  test('a polaroid uses its picture window, not its box', () => {
    // 148 dpi over the whole 100 mm box would be a warning; the 94 x 85 mm window makes it 158 dpi, a note
    const r = run(px(148), px(148), { frame: 'polaroid' })
    expect(r.map((i) => [i.severity, i.message])).toEqual([['note', 'IMG_1.jpg may look soft (158 dpi)']])
  })
  test('orientation 6 swaps width and height', () => {
    const box = { x: 50, y: 50, w: 100, h: 50 }
    expect(run(0, 0, { box }, media('p', px(300), 400))).toEqual([])
    expect(run(0, 0, { box }, media('p', px(300), 400, 6)).map((i) => i.message)).toEqual(['IMG_1.jpg will print blurry (102 dpi)'])
  })
  test('a photo of unknown pixel size gets no blurry issue', () => {
    expect(run(0, 0)).toEqual([])
    expect(run(0, 0, {}, media('p', 0, 0))).toEqual([])
    expect(run(0, 0, {}, media('p', 0, 3000))).toEqual([])
    const bg = book([page('c', 'cover', [], { background: 'photo', bgPhotoId: 'p' })])
    expect(printCheck(bg, [media('p', 0, 0)], { copies: false })).toEqual([])
  })
  test('a background photo uses the bleed box the PDF fills', () => {
    const b = book([page('c', 'cover', [], { background: 'photo', bgPhotoId: 'p' })])
    // 203.2 mm trim + 2 x 3 mm bleed = 209.2 mm = 8.236 in: 1000 px is 121 dpi
    const r = printCheck(b, [media('p', 1000, 1000)], { copies: false })
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ severity: 'warn', elId: null, key: 'blurry:c:', message: 'IMG_1.jpg will print blurry (121 dpi)' })
  })
  test('a photo with no MediaItem gives no blurry issue', () => {
    expect(printCheck(onPage([photo('e')]), [], { copies: false })).toEqual([])
  })
})

describe('edge', () => {
  const run = (els: Element[], at: 1 | 2 = 2) => printCheck(onPage(els, at), [media('p', 9999, 9999)], { copies: false })
  test('text 2 mm past the top safe line is a warning', () => {
    const r = run([text('t', 'Hello there', { box: { x: 50, y: 3, w: 60, h: 10 } })])
    expect(r).toEqual([{ check: 'edge', severity: 'warn', pageId: 'r', elId: 't', label: 'Page 3', message: '“Hello there” runs into the edge and may be trimmed', key: 'edge:r:t' }])
  })
  test('0.5 mm past gives nothing; long text is cut to 30 characters', () => {
    expect(run([text('t', 'Hi', { box: { x: 50, y: 4.5, w: 60, h: 10 } })])).toEqual([])
    const r = run([text('t', 'a'.repeat(40), { box: { x: 50, y: 3, w: 60, h: 10 } })])
    expect(r[0].message).toBe(`“${'a'.repeat(30)}…” runs into the edge and may be trimmed`)
  })
  test('tape and doodles past the edge give nothing', () => {
    expect(run([
      { id: 'tp', type: 'tape', box: { x: -10, y: -10, w: 50, h: 10 }, rotation: 0, color: '#fff' },
      { id: 'd', type: 'doodle', box: { x: -10, y: -10, w: 50, h: 50 }, rotation: 0, strokes: [] },
    ])).toEqual([])
  })
  test('a photo past it is a warning', () => {
    const r = run([photo('e', { box: { x: 50, y: 0, w: 100, h: 100 } })])
    expect(r.map((i) => [i.check, i.severity, i.message])).toEqual([['edge', 'warn', 'A photo runs into the edge and may be trimmed']])
  })
  test('a rotated polaroid poking out only by rotation is flagged', () => {
    const box = { x: 50, y: 5, w: 100, h: 100 }
    expect(run([photo('e', { box, frame: 'polaroid' })])).toEqual([])
    expect(run([photo('e', { box, rotation: 30, frame: 'polaroid' })]).map((i) => i.check)).toEqual(['edge'])
  })
  test('stickers, stamps and pieces use their names', () => {
    const b = { x: 50, y: 0, w: 20, h: 20 }
    const r = run([
      { id: 's', type: 'sticker', box: b, rotation: 0, stickerId: 'tw:1' },
      { id: 'm', type: 'stamp', box: b, rotation: 0, lines: ['x'], color: '#000' },
      { id: 'pc', type: 'piece', box: b, rotation: 0, kind: 'ticket', fields: {}, color: '#000' },
    ])
    expect(r.map((i) => i.message)).toEqual([
      'A sticker runs into the edge and may be trimmed',
      'A stamp runs into the edge and may be trimmed',
      'A ticket runs into the edge and may be trimmed',
    ])
  })
})

describe('fold', () => {
  // Page index 2 is a right page: its inner line is the left safe line, at gutterSafe (15 mm).
  const run = (els: Element[], at: 1 | 2 = 2) => printCheck(onPage(els, at), [media('p', 9999, 9999)], { copies: false })
  test('text crossing the inner line by 2 mm is a warning', () => {
    const r = run([text('t', 'Dear', { box: { x: 13, y: 50, w: 60, h: 10 } })])
    expect(r).toEqual([{ check: 'fold', severity: 'warn', pageId: 'r', elId: 't', label: 'Page 3', message: '“Dear” runs into the centre fold', key: 'fold:r:t' }])
  })
  test('on a left page the inner line is the right one', () => {
    const r = run([text('t', 'Dear', { box: { x: 140, y: 50, w: 50, h: 10 } })], 1)
    expect(r.map((i) => i.check)).toEqual(['fold'])
    // the same box on a left page is not at the outer edge either
    expect(run([text('t', 'Dear', { box: { x: 6, y: 50, w: 50, h: 10 } })], 1)).toEqual([])
  })
  test('a photo gives the photo message, a sticker a note', () => {
    expect(run([photo('e', { box: { x: 10, y: 50, w: 50, h: 50 } })]).map((i) => [i.severity, i.message]))
      .toEqual([['warn', 'Part of a photo sits in the centre fold; faces or text there will disappear']])
    expect(run([{ id: 's', type: 'sticker', box: { x: 10, y: 50, w: 20, h: 20 }, rotation: 0, stickerId: 'tw:1' }]).map((i) => [i.severity, i.message]))
      .toEqual([['note', 'A sticker runs into the centre fold']])
  })
  test('the cover never gives a fold issue, and its gutter side uses book.safe', () => {
    const els = [text('t', 'Dear', { box: { x: 6, y: 50, w: 60, h: 10 } })]
    expect(printCheck(book([page('c', 'cover', els)]), [], { copies: false })).toEqual([])
    const at4 = text('t', 'Dear', { box: { x: 2, y: 50, w: 60, h: 10 } })
    expect(printCheck(book([page('c', 'cover', [at4])]), [], { copies: false }).map((i) => [i.check, i.label])).toEqual([['edge', 'Cover']])
  })
  test('background photos never give edge or fold issues', () => {
    const b = book([page('c', 'cover'), page('l', 'content', [], { background: 'photo', bgPhotoId: 'p' })])
    expect(printCheck(b, [media('p', 9999, 9999)], { copies: false })).toEqual([])
  })
})

describe('tiny', () => {
  const run = (els: Element[]) => printCheck(onPage(els), [media('p', 9999, 9999)], { copies: false })
  test('5 pt is a warning, 7 pt a note, 8 pt nothing', () => {
    expect(run([text('t', 'a', { sizePt: 5 })]).map((i) => [i.severity, i.message])).toEqual([['warn', 'Text is too small to read in print (5 pt)']])
    expect(run([text('t', 'a', { sizePt: 7.25 })]).map((i) => [i.severity, i.message])).toEqual([['note', 'Text is very small (7.3 pt)']])
    expect(run([text('t', 'a', { sizePt: 8 })])).toEqual([])
  })
  test('a polaroid caption follows the captionLook size, for every style', () => {
    for (const theme of ['diary', 'minimal', 'vintage', 'scrapbook'] as const) {
      const pt = Math.round(captionLook(theme).sizeMm / PT_TO_MM * 10) / 10
      const r = printCheck(onPage([photo('e', { frame: 'polaroid', caption: 'Hi' })], 2, { theme }), [], { copies: false })
      if (pt >= 8) expect(r).toEqual([])
      else expect(r.map((i) => i.message)).toEqual([pt < 6 ? `Text is too small to read in print (${pt} pt)` : `Text is very small (${pt} pt)`])
    }
    expect(run([photo('e', { frame: 'none', caption: 'Hi' })])).toEqual([]) // only polaroid captions count
  })
  test('a size that rounds up to the next band is judged by the shown number', () => {
    expect(run([text('t', 'a', { sizePt: 7.96 })])).toEqual([])
    expect(run([text('t', 'a', { sizePt: 5.96 })]).map((i) => i.message)).toEqual(['Text is very small (6 pt)'])
  })
  test('piece fields are not checked', () => {
    expect(run([{ id: 'pc', type: 'piece', box: { x: 50, y: 50, w: 50, h: 30 }, rotation: 0, kind: 'ticket', fields: { a: 'tiny' }, color: '#000' }])).toEqual([])
  })
})

describe('empty', () => {
  const run = (pages: Page[]) => printCheck(book(pages), [], { copies: false })
  test('an empty content page is a note; notes pages and background photos are not', () => {
    expect(run([page('c', 'cover'), page('e', 'content')])).toEqual([
      { check: 'empty', severity: 'note', pageId: 'e', elId: null, label: 'Page 2', message: 'This page is empty', key: 'empty:e:' },
    ])
    expect(run([page('c', 'cover'), page('n', 'notes')])).toEqual([])
    expect(run([page('c', 'cover'), page('b', 'content', [], { background: 'photo', bgPhotoId: 'p' })])).toEqual([])
  })
})

describe('unanswered writing prompts', () => {
  const MSG = 'A writing prompt has no answer yet: write something or delete it.'
  const run = (els: Element[]) => printCheck(book([page('c', 'cover'), page('w', 'content', els, { day: 1 })]), [], { copies: false })
  const prompt = (id: string, block: string) => text(id, 'Best thing we ate', { role: 'prompt', block, box: { x: 20, y: 20, w: 60, h: 5 } })
  const answer = (id: string, block: string, t: string) => text(id, t, { role: 'prompt-answer', block, box: { x: 20, y: 26, w: 60, h: 10 } })
  test('a prompt whose answer is blank or gone is a note on its page, pointing at the prompt', () => {
    expect(run([prompt('p1', 'k1'), answer('a1', 'k1', '  ')])).toEqual([
      { check: 'empty', severity: 'note', pageId: 'w', elId: 'p1', label: 'Page 2', message: MSG, key: 'empty:w:p1' },
    ])
    expect(run([prompt('p1', 'k1')]).map((i) => [i.check, i.elId, i.message])).toEqual([['empty', 'p1', MSG]])
  })
  test('an answered prompt is not, and each unanswered block gets its own note', () => {
    expect(run([prompt('p1', 'k1'), answer('a1', 'k1', 'Momos')])).toEqual([])
    const r = run([prompt('p1', 'k1'), answer('a1', 'k1', 'Momos'), prompt('p2', 'k2'), answer('a2', 'k2', ''), prompt('p3', 'k3')])
    expect(r.map((i) => i.elId)).toEqual(['p2', 'p3'])
  })
})

describe('labels', () => {
  test('Cover, Page n, Back cover', () => {
    const b = book([page('c', 'cover'), page('a', 'content'), page('b', 'content'), page('k', 'back')])
    expect([0, 1, 2, 3].map((i) => pageLabel(b, i))).toEqual(['Cover', 'Page 2', 'Page 3', 'Back cover'])
    expect(fileName(b, 'p')).toBe('IMG_1.jpg')
    expect(fileName(b, 'zz')).toBe('zz')
  })
})

describe('order', () => {
  test('page order, then element order, then check order', () => {
    const b = book([
      page('c', 'cover'),
      page('a', 'content', [text('t1', 'One', { sizePt: 5, box: { x: 50, y: 3, w: 60, h: 10 } }), photo('e2')]),
      page('b', 'content'),
    ])
    const r = printCheck(b, [media('p', 100, 100)], { copies: false })
    expect(r.map((i) => `${i.pageId}/${i.elId}/${i.check}`)).toEqual(['a/t1/edge', 'a/t1/tiny', 'a/e2/blurry', 'b/null/empty'])
  })
})

describe('copies', () => {
  const crewBook = (extra: Partial<Book> = {}) => {
    const cover = page('c', 'cover', [photo('hero', { photoId: 'p', role: 'cover-hero', box: { x: 40, y: 40, w: 100, h: 100 } })])
    return book([cover, page('a', 'content', [text('x', 'x')])], {
      photos: [{ id: 'p', relPath: 'IMG_1.jpg', size: 1, takenAt: null }, { id: 'q', relPath: 'maya.jpg', size: 1, takenAt: null }],
      crew: [{ id: 'm', name: 'Maya', coverPhotoId: 'q' }], ...extra,
    })
  }
  const its = [media('p', 9999, 9999), media('q', 300, 300)]
  test('a member with their own low-res cover photo gets a warning with no page', () => {
    const r = printCheck(crewBook(), its, { copies: true })
    const m = r.filter((i) => i.label === "Maya's cover")
    expect(m.map((i) => [i.check, i.severity, i.pageId])).toEqual([['blurry', 'warn', null]])
    expect(m[0].message).toMatch(/^maya\.jpg will print blurry/)
    expect(m[0].key).toBe('blurry:copy-m:cover-hero')
  })
  test('copies: false adds no copy rows', () => {
    expect(printCheck(crewBook(), its, { copies: false })).toEqual([])
  })
  test('a member without their own photo, whose name fits, adds nothing', () => {
    expect(printCheck(crewBook({ crew: [{ id: 'm', name: 'Maya' }] }), its, { copies: true })).toEqual([])
  })
  test('a name crossing the edge on a 60 mm trim adds an edge issue', () => {
    const b = crewBook({ crew: [{ id: 'm', name: 'Maximilian Featherstonehaugh' }], trim: { w: 60, h: 60, preset: 'custom' }, safe: 12, gutterSafe: 5 })
    // the hero stops short of the bleed line on every side, so its edge warning is not a deliberate bleed
    b.pages[0] = page('c', 'cover', [photo('hero', { photoId: 'p', role: 'cover-hero', box: { x: 4, y: 20, w: 40, h: 30 } })])
    const r = printCheck(b, its, { copies: true })
    const copy = r.filter((i) => i.label === "Maximilian Featherstonehaugh's cover" && i.check !== 'tiny')
    expect(copy.map((i) => [i.check, i.pageId, i.message])).toEqual([['edge', null, expect.stringMatching(/^\u201cMaximilian .* runs into the edge and may be trimmed$/)]])
    expect(r.filter((i) => i.label === 'Cover').map((i) => i.elId)).toEqual(['hero'])
  })
})

describe('copy keys', () => {
  test('are stable across runs and unique, even for members with the same name', () => {
    const cover = page('c', 'cover', [photo('hero', { role: 'cover-hero', box: { x: 40, y: 40, w: 100, h: 100 } })])
    const b = book([cover, page('a', 'content', [text('x', 'x')])], {
      photos: [{ id: 'p', relPath: 'p.jpg', size: 1, takenAt: null }, { id: 'q', relPath: 'q.jpg', size: 1, takenAt: null }],
      crew: [{ id: 'm1', name: 'Sam', coverPhotoId: 'q' }, { id: 'm2', name: 'Sam', coverPhotoId: 'q' }],
      trim: { w: 60, h: 60, preset: 'custom' }, safe: 12, gutterSafe: 5,
    })
    const its = [media('p', 9999, 9999), media('q', 300, 300)]
    const keys = () => printCheck(b, its, { copies: true }).filter((i) => i.pageId === null).map((i) => i.key)
    const k1 = keys()
    expect(k1.length).toBeGreaterThanOrEqual(4)
    expect(keys()).toEqual(k1)
    expect(new Set(k1).size).toBe(k1.length)
  })
})

describe('photoUses', () => {
  test('lists element photos, backgrounds and differing copy covers', () => {
    const b = book([
      page('c', 'cover', [photo('hero', { role: 'cover-hero' })]),
      page('a', 'content', [photo('e', { photoId: 'p' })], { background: 'photo', bgPhotoId: 'q' }),
    ], {
      photos: [{ id: 'p', relPath: 'p.jpg', size: 1, takenAt: null }, { id: 'q', relPath: 'q.jpg', size: 1, takenAt: null }],
      crew: [{ id: 'm', name: 'Maya', coverPhotoId: 'q' }, { id: 'n', name: 'Noor' }],
    })
    expect(photoUses(b, { copies: false })).toEqual([
      { pageId: 'c', elId: 'hero', photoId: 'p', label: 'Cover' },
      { pageId: 'a', elId: null, photoId: 'q', label: 'Page 2' },
      { pageId: 'a', elId: 'e', photoId: 'p', label: 'Page 2' },
    ])
    const withCopies = photoUses(b, { copies: true })
    expect(withCopies.slice(3)).toEqual([{ pageId: 'c', elId: 'hero', photoId: 'q', label: "Maya's cover", copyId: 'm', stable: 'cover-hero' }])
  })
})

describe('photoUses brighten', () => {
  test('a crew face is never marked brightened', () => {
    const b = book([page('c', 'cover'), page('a', 'content', [photo('e', { photoId: 'p', brighten: true }), photo('f', { photoId: 'p', role: 'crew-face', brighten: true })])])
    const uses = photoUses(b, { copies: false })
    expect(uses.find((u) => u.elId === 'e')?.brighten).toBe(true)
    expect(uses.find((u) => u.elId === 'f')).toBeDefined()
    expect('brighten' in uses.find((u) => u.elId === 'f')!).toBe(false)
  })
})

describe('the back cover and the Scattered layout', () => {
  const items = Array.from({ length: 12 }, (_, i): MediaItem =>
    ({ id: `i${i}`, relPath: `trip/i${i}.jpg`, size: 1, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: 4000, height: 3000 }))
  const built = (preset: string, theme: Book['theme']) => {
    const base = newBook('Trip', 'A')
    const t = PAGE_PRESETS[preset]
    const b0: Book = { ...base, theme, trim: { w: t.w, h: t.h, preset }, photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: null })), picks: items.map((i) => i.id) }
    return fillBackCover(items)(autoLayout(b0, items))
  }
  test('an auto-built Minimal book gets no tiny-text issue from the back cover', () => {
    for (const preset of ['A5', '8in']) {
      const b = built(preset, 'minimal')
      const back = b.pages.find((p) => p.kind === 'back')!
      expect(back.elements.some(isBackText)).toBe(true)
      expect(printCheck(b, items, { copies: false }).filter((i) => i.check === 'tiny' && i.label === 'Back cover')).toEqual([])
    }
  })
  test('back-cover text under 6 pt is still a warning', () => {
    const t = text('bt', 'tiny', { role: 'back-line', sizePt: 5 })
    const b = book([page('c', 'cover'), page('k', 'back', [t])])
    expect(printCheck(b, [], { copies: false }).map((i) => [i.check, i.severity])).toEqual([['tiny', 'warn']])
  })

  for (const preset of Object.keys(PAGE_PRESETS)) for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    test(`Scattered ${n} photos on ${preset} has no edge or fold issue`, () => {
      const base = newBook('Trip', 'A')
      const t = PAGE_PRESETS[preset]
      for (const polaroid of [true, false]) {
        const els = items.slice(0, n).map((it, k) => photo(`e${k}`, { photoId: it.id, frame: polaroid ? 'polaroid' : 'border', box: { x: 20 + k, y: 40, w: 50, h: 50 } }))
        const pages = [page('c', 'cover'), page('l', 'content', els), page('r', 'content', els.map((e) => ({ ...e, id: `r${e.id}` })))]
        const b0: Book = { ...base, trim: { w: t.w, h: t.h, preset }, photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: null })), pages }
        const b = applyLayout('r', 'scatter')(applyLayout('l', 'scatter')(b0))
        expect(b.pages[1].elements.map((e) => e.box)).not.toEqual(els.map((e) => e.box))
        const bad = printCheck(b, items, { copies: false }).filter((i) => i.check === 'edge' || i.check === 'fold')
        expect(bad).toEqual([])
      }
    })
  }
})

describe('deliberate bleed', () => {
  const T = 203.2
  const FOLD = 'This photo runs into the centre fold; a little of it will be hidden in the binding'
  const NO_BLEED = 'This book has no bleed, so a photo to the page edge may show a thin white line when trimmed'
  const full = { x: -3, y: -3, w: T + 6, h: T + 6 }
  const run = (els: Element[], at: 1 | 2 = 2, extra: Partial<Book> = {}) =>
    printCheck(onPage(els, at, extra), [media('p', 9999, 9999)], { copies: false }).filter((i) => i.elId === 'e')
  const kinds = (r: { check: string; severity: string }[]) => r.map((i) => `${i.check}/${i.severity}`)

  test('a photo on the bleed box: no edge warning, a fold note on an inside page', () => {
    const r = run([photo('e', { box: full })])
    expect(kinds(r)).toEqual(['fold/note'])
    expect(r[0].message).toBe(FOLD)
    expect(r[0].key).toBe('fold:r:e')
  })
  test('the same photo on the cover gives no edge or fold issue', () => {
    expect(printCheck(book([page('c', 'cover', [photo('e', { box: full })])]), [media('p', 9999, 9999)], { copies: false })).toEqual([])
  })
  test('0.4 mm short of the bleed line still counts as reaching it', () => {
    const box = { x: -2.6, y: 50, w: 100, h: 50 }
    expect(run([photo('e', { box })], 1)).toEqual([])
  })
  test('1 mm short of the bleed line warns as today', () => {
    expect(kinds(run([photo('e', { box: { x: -2, y: 50, w: 100, h: 50 } })], 1))).toEqual(['edge/warn'])
  })
  test('past the safe line at the bottom but stopping at the trim warns', () => {
    expect(kinds(run([photo('e', { box: { x: 50, y: 50, w: 100, h: T - 50 } })]))).toEqual(['edge/warn'])
  })
  test('a tilted photo reaching the bleed still warns', () => {
    expect(kinds(run([photo('e', { box: full, rotation: 2 })])).includes('edge/warn')).toBe(true)
  })
  test('with no bleed, a photo on the trim box gets one no-bleed note and no warning', () => {
    const r = run([photo('e', { box: { x: 0, y: 0, w: T, h: T } })], 2, { bleed: 0 })
    expect(r.filter((i) => i.check === 'edge').map((i) => [i.severity, i.message])).toEqual([['note', NO_BLEED]])
    expect(kinds(r)).not.toContain('edge/warn')
  })
  test('with no bleed, a left bleed does not hide a top violation, and the two keys differ', () => {
    const r = run([photo('e', { box: { x: 0, y: 5, w: 100, h: 100 } })], 1, { bleed: 0, safe: 12 }).filter((i) => i.check === 'edge')
    expect(r.map((i) => i.severity).sort()).toEqual(['note', 'warn'])
    expect(new Set(r.map((i) => i.key)).size).toBe(2)
  })
  test('text reaching the bleed line warns as today', () => {
    const t = text('e', 'Hello', { box: { x: -3, y: 50, w: 60, h: 10 } })
    expect(kinds(run([t], 1))).toEqual(['edge/warn'])
  })
})

describe('panorama fold note', () => {
  const NOTE = 'This photo crosses the centre fold; keep faces and text out of the middle'
  const pano = () => {
    const b = book([page('c', 'cover'), page('l', 'content', [photo('e')]), page('r', 'content'), page('s', 'content', [photo('o', { box: { x: 5, y: 50, w: 190, h: 100 } })]), page('t', 'content')])
    return makePanorama('l')(b)
  }
  const run = (b: Book) => printCheck(b, [media('p', 9999, 9999)], { copies: false })

  test('one fold note on the left half only, with its stable key', () => {
    const b = pano()
    const folds = run(b).filter((i) => i.check === 'fold' && i.pageId !== 's')
    expect(folds).toEqual([{ check: 'fold', severity: 'note', pageId: 'l', elId: b.pages[1].elements[0].id, label: 'Page 2', message: NOTE, key: `fold:l:${b.pages[1].elements[0].id}` }])
  })
  test('blurry and no-bleed rows are reported once, on the left half', () => {
    const b = pano()
    const blurryRun = (bk: Book) => printCheck(bk, [media('p', 300, 300)], { copies: false })
    const left = b.pages[1].elements[0].id
    expect(blurryRun(b).filter((i) => i.check === 'blurry' && (i.pageId === 'l' || i.pageId === 'r')).map((i) => i.elId)).toEqual([left])
    const nb = { ...b, bleed: 0 }
    expect(run(nb).filter((i) => i.message.includes('no bleed') && (i.pageId === 'l' || i.pageId === 'r')).map((i) => i.elId)).toEqual([left])
  })
  test('no edge warning on either half', () => {
    expect(run(pano()).filter((i) => i.check === 'edge')).toEqual([])
  })
  test('an ordinary photo in the fold elsewhere still warns', () => {
    const r = run(pano()).filter((i) => i.pageId === 's' || i.pageId === 't')
    expect(r.map((i) => `${i.check}/${i.severity}`)).toContain('fold/warn')
  })
})

describe('QR codes', () => {
  type QrEl = Extract<Element, { type: 'qr' }>
  const long = 'https://example.com/' + 'a'.repeat(180) // 200 characters
  const qr = (id: string, w: number, extra: Partial<QrEl> = {}): QrEl =>
    ({ id, type: 'qr', box: { x: 50, y: 50, w, h: w }, rotation: 0, url: long, ...extra })
  const run = (els: Element[], at: 1 | 2 = 2) => printCheck(onPage(els, at), [media('p', 9999, 9999)], { copies: false })
  test('a 20 mm code of a 200-character link is too small to scan', () => {
    expect(run([qr('q', 20)])).toEqual([{
      check: 'tiny', severity: 'warn', pageId: 'r', elId: 'q', label: 'Page 3',
      message: 'This QR code is too small to scan reliably; make it at least 33 mm wide.', key: 'tiny:r:q',
    }])
  })
  test('a 39 mm one is fine', () => {
    expect(run([qr('q', 39)])).toEqual([])
  })
  test('a code across the fold is a warning', () => {
    const r = run([qr('q', 39, { box: { x: 10, y: 50, w: 39, h: 39 } })])
    expect(r).toEqual([{ check: 'fold', severity: 'warn', pageId: 'r', elId: 'q', label: 'Page 3', message: 'A QR code runs into the centre fold', key: 'fold:r:q' }])
  })
  test('a code outside the safe box gets an edge warning', () => {
    const r = run([qr('q', 39, { box: { x: 50, y: 190, w: 39, h: 39 } })])
    expect(r.map((i) => [i.check, i.message])).toEqual([['edge', 'A QR code runs into the edge and may be trimmed']])
  })
})

describe('the covers\' designs', () => {
  const its = Array.from({ length: 12 }, (_, i): MediaItem =>
    ({ id: `i${i}`, relPath: `trip/i${i}.jpg`, size: 1, kind: 'jpg', takenAt: `2024-11-05T09:${10 + i}:00`, camera: null, orientation: 1, width: 6000, height: 4500 }))
  test('none gives a warning or a note, on any page size, in any style, for friends too', () => {
    for (const [preset, { w, h }] of Object.entries(PAGE_PRESETS)) for (const theme of ['diary', 'minimal'] as const) {
      const made = autoLayout({ ...newBook('Trip to Goa', 'A'), theme, trim: { w, h, preset }, photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
      for (const design of ['plain', 'split', 'framed', 'window', 'collage', 'pattern'] as const) for (const at of titlePlaces(design)) {
        const b = { ...setBackDesign(design, its)(setTitlePlace(at)(setCoverDesign(design, { items: its })(made))), crew: [{ id: 'm', name: 'Maya', coverPhotoId: 'i9' }] }
        const covers = b.pages.filter((p) => p.kind === 'cover' || p.kind === 'back').map((p) => p.id)
        expect(printCheck(b, its, { copies: true }).filter((i) => i.pageId === null || covers.includes(i.pageId)).map((i) => `${i.label}: ${i.message}`), `${preset} ${theme} ${design} ${at}`).toEqual([])
      }
    }
  })
  test('a small photo is still told of on them, and on a friend\'s', () => {
    const made = autoLayout({ ...newBook('Trip', 'A'), photos: its.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: its.map((i) => i.id) }, its)
    const small = its.map((i) => (i.id === 'i9' ? { ...i, width: 400, height: 300 } : i))
    const b = { ...setCoverDesign('collage', { items: its })(made), crew: [{ id: 'm', name: 'Maya', coverPhotoId: 'i9' }] }
    expect(printCheck(b, small, { copies: true }).filter((i) => i.pageId === null).map((i) => [i.label, i.check])).toEqual([["Maya's cover", 'blurry']])
  })
})

describe('the name on a friend\'s cover', () => {
  test('too small to read well is told of, like other text', () => {
    const its = [media('p', 6000, 4500)]
    const run = (name: string, w: number) => {
      const made = autoLayout({ ...newBook('Trip', 'A'), trim: { w, h: w, preset: 'custom' }, gutterSafe: 8, photos: [{ id: 'p', relPath: 'p.jpg', size: 1, takenAt: null }], picks: ['p'] }, its)
      const b = { ...setCoverDesign('plain')(made), crew: [{ id: 'm', name }] }
      return printCheck(b, its, { copies: true }).filter((i) => i.pageId === null).map((i) => [i.check, i.severity, i.key, i.message])
    }
    expect(run('Maximiliana Alexandra Hohenlohe', 60)).toEqual([['tiny', 'note', 'tiny:copy-m:copy-name', expect.stringMatching(/^The name on this copy is very small \(7(\.\d)? pt\)$/)]])
    expect(run('Asha', 203)).toEqual([])
  })
})
