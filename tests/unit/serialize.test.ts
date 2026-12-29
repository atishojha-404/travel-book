import { describe, expect, it } from 'vitest'
import { autoLayout } from '../../src/core/layout/autoLayout'
import type { MediaItem } from '../../src/core/media'
import { BACK_PARTS, FRAMES, newBook, PATTERN_IDS, PIECE_KINDS, TITLE_PLACES, type BackChoice, type Book, type CoverChoice, type DoodleEl, type PieceEl } from '../../src/core/model'
import { PIECE_FIELDS } from '../../src/core/pieces'
import { cleanLook, fromJson, InvalidProject, LIMITS, parseProject, relink, SHARED_PHOTOS_ENOUGH, sharesPhotos, startChoice, toJson, withPhotos } from '../../src/core/serialize'

const item = (relPath: string, size: number, takenAt: string | null): MediaItem => ({
  id: relPath, relPath, size, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 4, height: 3,
})
const crop = { x: 0, y: 0, w: 1, h: 1 }

function sample(): Book {
  return {
    ...newBook('Goa', 'Anita'),
    dateRange: ['2024-11-02', '2024-11-04'],
    photos: [
      { id: 'a.jpg', relPath: 'a.jpg', size: 100, takenAt: '2024-11-02T08:00:00' },
      { id: 'sub/b.jpg', relPath: 'sub/b.jpg', size: 200, takenAt: '2024-11-03T09:00:00' },
      { id: 'c.jpg', relPath: 'c.jpg', size: 300, takenAt: null },
    ],
    picks: ['a.jpg', 'sub/b.jpg'],
    crew: [{ id: 'm1', name: 'Asha', facePhotoId: 'a.jpg', note: 'Thanks' }],
    pages: [{
      id: 'p1', kind: 'content', background: 'lined', day: 1, elements: [
        { id: 'e1', type: 'photo', box: { x: 1, y: 2, w: 3, h: 4 }, rotation: 2, photoId: 'sub/b.jpg', crop, frame: 'polaroid', caption: 'Hi' },
        { id: 'e2', type: 'text', box: { x: 1, y: 2, w: 3, h: 4 }, rotation: 0, text: 'नमस्ते', font: 'kalam', sizePt: 12, color: '#000', align: 'left', role: 'title' },
      ],
    }],
    cameraOffsetsMin: { 'Fixture Cam': 90 },
    userStickers: [{ id: 'u1', relPath: 'stickers/u1.png' }],
  }
}

describe('toJson / fromJson', () => {
  it('round-trips a book', () => {
    const b = sample()
    expect(fromJson(toJson(b))).toEqual(b)
  })

  it('round-trips a text with the body role', () => {
    const b = sample()
    b.pages[0].elements.push({ id: 'e3', type: 'text', box: { x: 1, y: 2, w: 3, h: 4 }, rotation: 0, text: 'Camera', font: 'kalam', sizePt: 12, color: '#000', align: 'left', role: 'body' })
    expect(fromJson(toJson(b))).toEqual(b)
  })

  it('is pretty and stable: key order does not depend on construction order', () => {
    const b = sample()
    const shuffled = { ...Object.fromEntries(Object.entries(b).reverse()) } as Book
    expect(toJson(shuffled)).toBe(toJson(b))
    expect(toJson(b)).toMatch(/^\{\n  "version": 1,\n/)
    expect(toJson(b).endsWith('}\n')).toBe(true)
  })

  it('keeps savedAt and embedded sticker data outside the book', () => {
    const text = toJson(sample(), { savedAt: '2026-12-10T10:00:00.000Z', userStickerData: { u1: 'data:image/png;base64,AAAA' } })
    const p = parseProject(text)
    expect(p.savedAt).toBe('2026-12-10T10:00:00.000Z')
    expect(p.userStickerData).toEqual({ u1: 'data:image/png;base64,AAAA' })
    expect(p.book).toEqual(sample())
    expect('savedAt' in p.book).toBe(false)
  })

  it('accepts text in each of the 8 fonts', () => {
    const fonts = ['caveat', 'kalam', 'special-elite', 'patrick-hand', 'shadows', 'amatic', 'playfair', 'nunito'] as const
    for (const font of fonts) {
      const b = sample()
      b.pages[0].elements = [{ id: 'x', type: 'text', box: { x: 10, y: 10, w: 50, h: 10 }, rotation: 0, text: 'Hi', font, sizePt: 12, color: '#000000', align: 'left' }]
      expect(fromJson(toJson(b)).pages[0].elements[0]).toMatchObject({ font })
    }
  })

  it('accepts a file without the optional fields', () => {
    const p = parseProject(toJson(sample()))
    expect(p.savedAt).toBeNull()
    expect(p.userStickerData).toEqual({})
  })
})

describe('photo places', () => {
  it('round-trips a photo place', () => {
    const b = sample()
    b.photos[0] = { ...b.photos[0], place: 'Lukla' }
    expect(fromJson(toJson(b)).photos[0].place).toBe('Lukla')
  })

  it('drops a place that is not a string or is too long, and still loads the rest', () => {
    const raw = JSON.parse(toJson(sample()))
    raw.photos[0].place = 42
    raw.photos[1].place = 'x'.repeat(201)
    raw.photos[2].place = ''
    const b = fromJson(JSON.stringify(raw))
    expect('place' in b.photos[0]).toBe(false)
    expect('place' in b.photos[1]).toBe(false)
    expect('place' in b.photos[2]).toBe(false)
    expect(b.photos).toHaveLength(3)
    expect(b.pages).toEqual(sample().pages)
  })
})

describe('fromJson errors', () => {
  const bad = (text: string) => { try { fromJson(text) } catch (e) { return e } return null }

  it('rejects version 2 with a message that says the file is from a newer version', () => {
    const e = bad(JSON.stringify({ ...sample(), version: 2 }))
    expect(e).toBeInstanceOf(InvalidProject)
    expect((e as Error).message).toMatch(/newer version of Travel Book/)
    expect((e as Error).message).toMatch(/version 2/)
  })

  it('rejects text that is not JSON', () => {
    const e = bad('{"version": 1,')
    expect(e).toBeInstanceOf(InvalidProject)
    expect((e as Error).message).toMatch(/not valid JSON/)
  })

  it('rejects JSON that is not a book', () => {
    expect((bad('[]') as Error).message).toMatch(/not a Travel Book file/)
    expect((bad('{"hello":1}') as Error).message).toMatch(/version/)
  })

  it('names the missing or wrong field', () => {
    const { pages, ...noPages } = sample()
    void pages
    expect((bad(JSON.stringify(noPages)) as Error).message).toMatch(/"pages"/)
    expect((bad(JSON.stringify({ ...sample(), trim: { w: 'x', h: 1, preset: 'A4' } })) as Error).message).toMatch(/"trim"/)
    const b = sample()
    b.pages[0].elements[0] = { id: 'x', type: 'photo' } as never
    expect(parseProject(JSON.stringify(b)).skipped).toEqual(['page 1, element 1']) // left out, not fatal
  })
})

describe('personal copies fields', () => {
  const load = (mutate: (b: any) => void) => {
    const b = JSON.parse(toJson(sample()))
    mutate(b)
    return () => parseProject(JSON.stringify(b))
  }

  it('a crew member\'s coverPhotoId round-trips', () => {
    const book = sample()
    book.crew = [{ ...book.crew[0], coverPhotoId: book.photos[0].id }]
    expect(fromJson(toJson(book)).crew[0].coverPhotoId).toBe(book.photos[0].id)
  })

  it('an unknown coverPhotoId is dropped and the person still loads', () => {
    const r = load((b) => { b.crew = [{ id: 'c1', name: 'Asha', coverPhotoId: 'nope', note: 'hi' }] })()
    expect(r.book.crew).toEqual([{ id: 'c1', name: 'Asha', note: 'hi' }])
    expect('coverPhotoId' in r.book.crew[0]).toBe(false)
  })

  it('a non-string coverPhotoId fails like other damaged crew', () => {
    expect(load((b) => { b.crew = [{ id: 'c1', name: 'Asha', coverPhotoId: 5 }] })).toThrow(InvalidProject)
  })

  it('copyNameOnCover: false round-trips, absent stays absent, a non-boolean fails', () => {
    expect(fromJson(toJson({ ...sample(), copyNameOnCover: false })).copyNameOnCover).toBe(false)
    expect('copyNameOnCover' in fromJson(toJson(sample()))).toBe(false)
    expect(load((b) => { b.copyNameOnCover = 'no' })).toThrow(InvalidProject)
  })

  it('relink remaps a crew coverPhotoId', () => {
    const b = sample()
    b.crew = [{ ...b.crew[0], coverPhotoId: 'a.jpg' }]
    const r = relink(b, [item('moved/a.jpg', 100, null), item('sub/b.jpg', 200, null), item('c.jpg', 300, null)])
    expect(r.book.crew[0].coverPhotoId).toBe('moved/a.jpg')
  })
})

describe('hostile or malformed projects', () => {
  const rejects = (mutate: (b: any) => void, textOverride?: string) => {
    const b = JSON.parse(toJson(sample()))
    mutate(b)
    let err: unknown = null
    try { parseProject(textOverride ?? JSON.stringify(b)) } catch (e) { err = e }
    expect(err).toBeInstanceOf(InvalidProject)
  }
  const el = (b: any, i = 0) => b.pages[0].elements[i]
  const cases: [string, (b: any) => void][] = [
    ['crew with non-string nickname', (b) => { b.crew[0].nickname = 3 }],
    ['crew with bad faceCrop', (b) => { b.crew[0].faceCrop = { x: 'a' } }],
    ['crew with non-string note', (b) => { b.crew[0].note = {} }],
    ['page with non-number day', (b) => { b.pages[0].day = 'one' }],
    ['too many pages', (b) => { b.pages = Array.from({ length: 2001 }, (_, i) => ({ id: `p${i}`, kind: 'content', background: 'lined', elements: [] })) }],
    ['too many elements on a page', (b) => { b.pages[0].elements = Array.from({ length: 501 }, (_, i) => ({ id: `e${i}`, type: 'tape', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, color: '#000' })) }],
    ['too many crew', (b) => { b.crew = Array.from({ length: 201 }, (_, i) => ({ id: `c${i}`, name: 'n' })) }],
    ['too many photos', (b) => { b.photos = Array.from({ length: 50_001 }, (_, i) => ({ id: `p${i}`, relPath: `p${i}`, size: 1, takenAt: null })) }],
    ['sticker data that is not an object', (b) => { b.userStickerData = [] }],
    ['sticker data over 50 MB in total', (b) => { const big = 'data:image/png;base64,' + 'A'.repeat(26_000_000); b.userStickerData = { a: big, b: big } }],
  ]
  it.each(cases)('rejects %s with InvalidProject', (_name, mutate) => rejects(mutate))

  const elementCases: [string, (b: any) => void][] = [
    ['text without font', (b) => delete el(b, 1).font],
    ['text with unknown font', (b) => { el(b, 1).font = 'comic' }],
    ['text with bad align', (b) => { el(b, 1).align = 'justify' }],
    ['text with non-number size', (b) => { el(b, 1).sizePt = '12' }],
    ['text with unknown role', (b) => { el(b, 1).role = 'boss' }],
    ['photo with non-string caption', (b) => { el(b).caption = 5 }],
    ['photo with unknown role', (b) => { el(b).role = 'x' }],
    ['sticker without stickerId', (b) => { b.pages[0].elements.push({ id: 's', type: 'sticker', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0 }) }],
    ['tape without color', (b) => { b.pages[0].elements.push({ id: 't', type: 'tape', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0 }) }],
    ['stamp with non-string lines', (b) => { b.pages[0].elements.push({ id: 't', type: 'stamp', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, lines: [1], color: '#000' }) }],
    ['null element', (b) => { b.pages[0].elements[0] = null }],
    ['non-finite rotation', (b) => { el(b).rotation = null }],
  ]
  it.each(elementCases)('a damaged element (%s) is left out; the rest of the book opens', (_name, mutate) => {
    const b = JSON.parse(toJson(sample()))
    const before = b.pages[0].elements.length
    mutate(b)
    const p = parseProject(JSON.stringify(b))
    expect(p.book.pages[0].elements.length).toBe(b.pages[0].elements.length - 1)
    expect(p.book.pages[0].elements.length).toBeLessThanOrEqual(before)
    expect(p.skipped).toEqual(['page 1, element ' + (b.pages[0].elements.findIndex((e: any) => !p.book.pages[0].elements.some((k) => k === e || (e && k.id === e.id && k.type === e.type))) + 1)])
    expect(p.book.title).toBe('Goa')
  })

  it('a diary page of several thousand words opens again (long texts are allowed)', () => {
    const b = sample()
    const long = 'नमस्ते and a long day of walking. '.repeat(1500) // ~50k characters
    ;(b.pages[0].elements[1] as any).text = long
    expect(parseProject(toJson(b)).book.pages[0].elements[1]).toMatchObject({ text: long })
  })

  it('a text over the limit is clipped to it, not fatal', () => {
    const b = JSON.parse(toJson(sample()))
    b.pages[0].elements[1].text = 'x'.repeat(LIMITS.stringChars + 5)
    expect((parseProject(JSON.stringify(b)).book.pages[0].elements[1] as any).text).toHaveLength(LIMITS.stringChars)
  })

  it('one bad embedded sticker is skipped, the others and the book are kept', () => {
    const b = sample()
    b.userStickers = [{ id: 'u1', relPath: 'stickers/u1.png' }, { id: 'u2', relPath: 'stickers/u2.png' }]
    const text = toJson(b, { userStickerData: { u1: 'data:application/octet-stream;base64,AAAA', u2: 'data:image/png;base64,AAAA', u3: 5 as any, u4: 'http://x/y.png' } })
    const p = parseProject(text)
    expect(p.userStickerData).toEqual({ u2: 'data:image/png;base64,AAAA' })
    expect(p.book.userStickers.map((s) => s.id)).toEqual(['u1', 'u2'])
  })

  it('geometry from a crafted file is clamped to what the app can make', () => {
    const b = JSON.parse(toJson(sample()))
    b.trim = { w: 1e9, h: 10, preset: 'custom' }
    b.bleed = 1e6; b.safe = -5; b.gutterSafe = 99
    b.pages[0].elements[0].box = { x: -1e9, y: 1e9, w: 1e9, h: -3 }
    b.pages[0].elements[0].crop = { x: -1, y: 0.5, w: 7, h: 0.5 }
    b.pages[0].elements[1].sizePt = 1e6
    const p = parseProject(JSON.stringify(b)).book
    expect(p.trim).toEqual({ w: 600, h: 60, preset: 'custom' })
    expect([p.bleed, p.safe, p.gutterSafe]).toEqual([10, 0, 40])
    const [ph, tx] = p.pages[0].elements as any[]
    expect(ph.box).toEqual({ x: -1000, y: 1000, w: 1000, h: 0 })
    expect(ph.crop).toEqual({ x: 0, y: 0.5, w: 1, h: 0.5 })
    expect(tx.sizePt).toBe(200)
  })

  it('a zero-size or out-of-image crop from a crafted file becomes a small crop inside the image', () => {
    const b = JSON.parse(toJson(sample()))
    b.pages[0].elements[0].crop = { x: 0.9999, y: 2, w: 0, h: -1 }
    const ph = parseProject(JSON.stringify(b)).book.pages[0].elements[0] as any
    expect(ph.crop.w).toBeGreaterThan(0)
    expect(ph.crop.h).toBeGreaterThan(0)
    expect(ph.crop.x + ph.crop.w).toBeLessThanOrEqual(1)
    expect(ph.crop.y + ph.crop.h).toBeLessThanOrEqual(1)
  })

  it.each([['null', 'null'], ['a number', '5'], ['a string', '"hi"'], ['empty', ''], ['pages as object', '{"version":1,"pages":{}}']])('rejects %s', (_n, text) => {
    expect(() => parseProject(text)).toThrow(InvalidProject)
  })

  it('accepts the allowed image types as embedded stickers', () => {
    const b = sample()
    const text = toJson(b, { userStickerData: { u1: 'data:image/svg+xml;base64,AAAA' } })
    expect(parseProject(text).userStickerData.u1).toBe('data:image/svg+xml;base64,AAAA')
  })

  it('replaces a sticker path that points outside stickers/ with one derived from its id', () => {
    for (const bad of ['IMG_0001.JPG', 'travelbook.json', '../x.png', 'stickers/../a.png', 'stickers/a/b.png', '/etc/passwd', 'stickers/x.exe']) {
      const b = sample()
      b.userStickers = [{ id: 'u1', relPath: bad }]
      const p = parseProject(toJson(b, { userStickerData: { u1: 'data:image/png;base64,AAAA' } }))
      expect(p.book.userStickers).toEqual([{ id: 'u1', relPath: 'stickers/u1.png' }])
    }
  })

  it('drops a sticker whose id cannot be a file name', () => {
    const b = sample()
    b.userStickers = [{ id: '../../evil', relPath: 'x' }, { id: 'ok_1-a', relPath: 'stickers/ok_1-a.svg' }]
    expect(parseProject(toJson(b)).book.userStickers).toEqual([{ id: 'ok_1-a', relPath: 'stickers/ok_1-a.svg' }])
  })

  it('drops unknown top-level fields', () => {
    const b = JSON.parse(toJson(sample())); b.evil = { x: 1 }
    expect('evil' in parseProject(JSON.stringify(b)).book).toBe(false)
  })
})

describe('relink', () => {
  it('of an original in album and year, both with an edited copy, takes the album\'s', () => {
    // The book was made before the edited copy came, and has the original.
    const Y = 'Photos from 2024/', at = (id: string, size: number, standIn?: string) => ({ ...item(id, size, null), ...(standIn ? { standIn } : {}) })
    const rest = [item('sub/b.jpg', 200, null), item('c.jpg', 300, null)]
    const all = [at('Goa/a-edited.jpg', 150), at('Goa/a.jpg', 100, 'Goa/a-edited.jpg'), at(`${Y}a-edited.jpg`, 150, 'Goa/a-edited.jpg'), at(`${Y}a.jpg`, 100, `${Y}a-edited.jpg`)]
    for (const items of [all, [...all].reverse()]) {
      const r = relink(sample(), [...items, ...rest])
      expect([r.relinked, r.ambiguous]).toEqual([[{ from: 'a.jpg', to: 'Goa/a.jpg' }], []])
    }
  })
  it('one that stands back for something else is no less likely than another file', () => {
    const r = relink(sample(), [item('x/a.jpg', 100, null), { ...item('y/a.jpg', 100, null), standIn: 'y/a-edited.jpg' }, item('y/a-edited.jpg', 150, null), item('sub/b.jpg', 200, null), item('c.jpg', 300, null)])
    expect([r.relinked, r.ambiguous]).toEqual([[], ['a.jpg']])
  })
  it('of the same photo in an album and its year takes the one that stands for both; without that sign neither', () => {
    const b = sample(), rest = [item('sub/b.jpg', 200, null), item('c.jpg', 300, null)]
    const both = (standIn?: string) => relink(b, [item('Goa/a.jpg', 100, null), { ...item('Photos from 2024/a.jpg', 100, null), ...(standIn ? { standIn } : {}) }, ...rest])
    expect(both('Goa/a.jpg').relinked).toEqual([{ from: 'a.jpg', to: 'Goa/a.jpg' }])
    expect([both().relinked, both().ambiguous]).toEqual([[], ['a.jpg']])
  })
  it('leaves a book alone when every photo is where it was', () => {
    const b = sample()
    const r = relink(b, [item('a.jpg', 100, '2024-11-02T08:00:00'), item('sub/b.jpg', 200, '2024-11-03T09:00:00'), item('c.jpg', 300, null)])
    expect(r.book).toBe(b)
    expect(r.missing).toEqual([])
    expect(r.relinked).toEqual([])
  })

  it('relinks a renamed file by size + takenAt and rewrites every reference', () => {
    const b = sample()
    const r = relink(b, [item('a.jpg', 100, '2024-11-02T08:00:00'), item('sub/b-renamed.jpg', 200, '2024-11-03T09:00:00'), item('c.jpg', 300, null)])
    expect(r.missing).toEqual([])
    expect(r.relinked).toEqual([{ from: 'sub/b.jpg', to: 'sub/b-renamed.jpg' }])
    expect(r.book.photos[1]).toEqual({ id: 'sub/b-renamed.jpg', relPath: 'sub/b-renamed.jpg', size: 200, takenAt: '2024-11-03T09:00:00' })
    expect(r.book.picks).toEqual(['a.jpg', 'sub/b-renamed.jpg'])
    const el = r.book.pages[0].elements[0]
    expect(el.type === 'photo' && el.photoId).toBe('sub/b-renamed.jpg')
    expect(b.pages[0].elements[0]).toMatchObject({ photoId: 'sub/b.jpg' }) // input untouched
  })

  it('relinks a moved file by name + size, and updates crew face photos', () => {
    const b = sample()
    const r = relink(b, [item('moved/a.jpg', 100, null), item('sub/b.jpg', 200, null), item('c.jpg', 300, null)])
    expect(r.relinked).toEqual([{ from: 'a.jpg', to: 'moved/a.jpg' }])
    expect(r.book.crew[0].facePhotoId).toBe('moved/a.jpg')
  })

  it('relinks a page\'s background photo (a photo cover or photo paper), so the next save keeps it', () => {
    const b: Book = { ...sample(), pages: [
      { id: 'cv', kind: 'cover', background: 'photo', bgPhotoId: 'a.jpg', bgFade: 0, elements: [] },
      { id: 'p2', kind: 'content', background: 'photo', bgPhotoId: 'c.jpg', bgFade: 0.35, elements: [] },
    ] }
    const r = relink(b, [item('moved/a.jpg', 100, null), item('sub/b.jpg', 200, null), item('c.jpg', 300, null)])
    expect(r.book.pages[0].bgPhotoId).toBe('moved/a.jpg')
    expect(r.book.pages[1].bgPhotoId).toBe('c.jpg')
    expect(fromJson(toJson(r.book)).pages[0].bgPhotoId).toBe('moved/a.jpg')
  })

  it('prefers name + size over takenAt + size', () => {
    const b = sample()
    const r = relink(b, [
      item('x/other.jpg', 100, '2024-11-02T08:00:00'), // same size + time as a.jpg
      item('x/a.jpg', 100, '2020-01-01T00:00:00'), // same name + size
      item('sub/b.jpg', 200, '2024-11-03T09:00:00'), item('c.jpg', 300, null),
    ])
    expect(r.relinked).toEqual([{ from: 'a.jpg', to: 'x/a.jpg' }])
  })

  it('never links two photos to the same file (ambiguous matches are listed, not guessed)', () => {
    const b = sample()
    b.photos = [
      { id: 'one.jpg', relPath: 'one.jpg', size: 5, takenAt: '2024-01-01T00:00:00' },
      { id: 'two.jpg', relPath: 'two.jpg', size: 5, takenAt: '2024-01-01T00:00:00' },
    ]
    b.picks = []; b.crew = []; b.pages = []
    const r = relink(b, [item('only.jpg', 5, '2024-01-01T00:00:00')])
    expect(r.relinked).toEqual([])
    expect(r.ambiguous.sort()).toEqual(['one.jpg', 'two.jpg'])
    expect(r.missing).toEqual([])
  })

  it('two files with the same name and size are ambiguous for a missing photo', () => {
    const b = sample()
    const r = relink(b, [item('x/a.jpg', 100, null), item('y/a.jpg', 100, null), item('sub/b.jpg', 200, null), item('c.jpg', 300, null)])
    expect(r.relinked).toEqual([])
    expect(r.ambiguous).toEqual(['a.jpg'])
    expect(r.book.photos[0].id).toBe('a.jpg')
  })

  it('burst photos with the same takenAt and size are ambiguous', () => {
    const b = sample()
    const t = '2024-11-02T08:00:00'
    const r = relink(b, [item('n1.jpg', 100, t), item('n2.jpg', 100, t), item('sub/b.jpg', 200, null), item('c.jpg', 300, null)])
    expect(r.relinked).toEqual([])
    expect(r.ambiguous).toEqual(['a.jpg'])
  })

  it('a unique match is still taken when another photo is ambiguous', () => {
    const b = sample()
    const r = relink(b, [item('x/a.jpg', 100, null), item('y/a.jpg', 100, null), item('sub/b2.jpg', 200, '2024-11-03T09:00:00'), item('c.jpg', 300, null)])
    expect(r.relinked).toEqual([{ from: 'sub/b.jpg', to: 'sub/b2.jpg' }])
    expect(r.ambiguous).toEqual(['a.jpg'])
  })

  it('a file at the same path with another size is matched but listed as changed', () => {
    const b = sample()
    const r = relink(b, [item('a.jpg', 101, '2024-11-02T08:00:00'), item('sub/b.jpg', 200, null), item('c.jpg', 300, null)])
    expect(r.changed).toEqual(['a.jpg'])
    expect(r.missing).toEqual([])
    expect(r.book.photos[0].size).toBe(101)
  })

  it('lists photos that cannot be found and keeps their ids, so they render as placeholders', () => {
    const b = sample()
    const r = relink(b, [item('a.jpg', 100, '2024-11-02T08:00:00'), item('other.jpg', 999, null)])
    expect(r.missing).toEqual(['sub/b.jpg', 'c.jpg'])
    expect(r.book.photos.map((p) => p.id)).toEqual(['a.jpg', 'sub/b.jpg', 'c.jpg'])
    expect(r.book.picks).toEqual(['a.jpg', 'sub/b.jpg'])
  })

  it('matches on the exact size alone only when neither has a time, one to one', () => {
    const b = sample(), here = [item('a.jpg', 100, null), item('sub/b.jpg', 200, null)]
    expect(relink(b, [...here, item('zzz.jpg', 300, null)]).relinked).toEqual([{ from: 'c.jpg', to: 'zzz.jpg' }])
    const not = (b: Book, extra: MediaItem[]) => { const r = relink(b, [...here, ...extra]); expect(r.relinked).toEqual([]); return r }
    expect(not(b, [item('zzz.jpg', 301, null)]).missing).toEqual(['c.jpg'])
    expect(not(b, [item('zzz.jpg', 300, '2024-11-02T08:00:00')]).missing).toEqual(['c.jpg']) // it has a time, the book's has none
    expect(not(b, [item('y.jpg', 300, null), item('zzz.jpg', 300, null)]).ambiguous).toEqual(['c.jpg'])
    expect(not(b, [{ ...item('zzz.png', 300, null), kind: 'png' }]).missing).toEqual(['c.jpg'])
    const timed: Book = { ...b, photos: b.photos.map((p) => (p.id === 'c.jpg' ? { ...p, takenAt: '2024-11-02T08:00:00' } : p)) }
    expect(not(timed, [item('zzz.jpg', 300, null)]).missing).toEqual(['c.jpg'])
    // The size is another photo's of the book as well, one that is still here: the new file may be a copy of that one.
    const twin: Book = { ...b, photos: [...b.photos, { id: 'd.jpg', relPath: 'd.jpg', size: 300, takenAt: null }] }
    not(twin, [item('d.jpg', 300, null), item('zzz.jpg', 300, null)])
  })
})

describe('withPhotos (photos added to the folder after the book was made)', () => {
  it('adds new photos and refreshes size and time of known ones; missing ones stay', () => {
    const b = sample()
    const items = [item('a.jpg', 111, '2024-11-02T08:30:00'), item('sub/b.jpg', 200, '2024-11-03T09:00:00'), item('new.jpg', 50, '2024-11-04T10:00:00')]
    const next = withPhotos(b, items)
    expect(next.photos).toEqual([
      { id: 'a.jpg', relPath: 'a.jpg', size: 111, takenAt: '2024-11-02T08:30:00' },
      { id: 'sub/b.jpg', relPath: 'sub/b.jpg', size: 200, takenAt: '2024-11-03T09:00:00' },
      { id: 'c.jpg', relPath: 'c.jpg', size: 300, takenAt: null },
      { id: 'new.jpg', relPath: 'new.jpg', size: 50, takenAt: '2024-11-04T10:00:00' },
    ])
    // A new photo saved in the book can be relinked later after a rename.
    const reopened = relink(fromJson(toJson(next)), [item('renamed.jpg', 50, '2024-11-04T10:00:00')])
    expect(reopened.relinked).toContainEqual({ from: 'new.jpg', to: 'renamed.jpg' })
  })

  it('returns the same book when nothing changed', () => {
    const b = sample()
    expect(withPhotos(b, [item('a.jpg', 100, '2024-11-02T08:00:00'), item('c.jpg', 300, null)])).toBe(b)
  })
})

describe('sharesPhotos', () => {
  it('true when at least half of its photos are here with the same size, by path or by name after a move', () => {
    expect(sharesPhotos(sample(), [item('a.jpg', 100, null), item('c.jpg', 300, null)])).toBe(true)
    expect(sharesPhotos(sample(), [item('moved/a.jpg', 100, null), item('elsewhere/c.jpg', 300, null)])).toBe(true)
    expect(sharesPhotos(sample(), [item('a.jpg', 100, null), item('new.jpg', 5, null)])).toBe(false) // 1 of 3
  })
  it('a same path with another size is another photo (two trips in folders both called "Photos")', () => {
    expect(sharesPhotos(sample(), [item('a.jpg', 1, null), item('sub/b.jpg', 2, null), item('c.jpg', 3, null)])).toBe(false)
  })
  it('enough shared photos count even when most of the trip was deleted from the folder', () => {
    const many: Book = { ...sample(), photos: Array.from({ length: 20 }, (_, i) => ({ id: `p${i}.jpg`, relPath: `p${i}.jpg`, size: 1000 + i, takenAt: null })) }
    const kept = (n: number) => Array.from({ length: n }, (_, i) => item(`p${i}.jpg`, 1000 + i, null))
    expect(sharesPhotos(many, kept(SHARED_PHOTOS_ENOUGH))).toBe(true)
    expect(sharesPhotos(many, kept(SHARED_PHOTOS_ENOUGH - 1))).toBe(false)
  })
  it('a book with no photos is not claimed', () => {
    expect(sharesPhotos({ ...sample(), photos: [] }, [item('a.jpg', 100, null)])).toBe(false)
  })
  it('one that has only a friend\'s name is, when photos are in the folder of that name: copying them was cut off', () => {
    const b = { photos: [], folders: [{ path: 'Ravi/', name: 'Ravi' }] }
    expect(sharesPhotos(b, [item('Ravi/a.jpg', 100, null)])).toBe(true)
    expect(sharesPhotos(b, [item('a.jpg', 100, null), item('Ravi 2/a.jpg', 100, null)])).toBe(false)
  })
  it('a friend\'s folder that is gone does not count against it', () => {
    const ref = (relPath: string, size: number) => ({ id: relPath, relPath, size, takenAt: null }), folders = [{ path: 'Ravi/', name: 'Ravi' }]
    const own = [1, 2, 3].map((n) => ref(`${n}.jpg`, n)), his = [4, 5, 6, 7, 8].map((n) => ref(`Ravi/${n}.jpg`, n)), here = own.map((p) => item(p.relPath, p.size, null))
    expect(sharesPhotos({ photos: [...own, ...his], folders }, here)).toBe(true)
    expect(sharesPhotos({ photos: [...own, ...his] }, here)).toBe(false)
    expect(sharesPhotos({ photos: [...own, ...his], folders }, here.slice(0, 1))).toBe(false)
    expect(sharesPhotos({ photos: his, folders }, here)).toBe(false)
    // Still so when it was only renamed.
    expect(sharesPhotos({ photos: his, folders }, his.map((p) => item(p.relPath.replace('Ravi', 'Phone'), p.size, null)))).toBe(true)
  })
})

describe('startChoice', () => {
  const a = sample()
  const edited: Book = { ...sample(), title: 'Goa 2' }
  const file = (book: Book, savedAt: string | null) => ({ book, savedAt })
  const auto = (book: Book, savedAt: string) => ({ book, savedAt })

  it('offers the file alone when there is no autosave, and the autosave alone when there is no file', () => {
    expect(startChoice(file(a, 't1'), null)).toEqual({ primary: { source: 'file', book: a, savedAt: 't1' }, alternate: null })
    expect(startChoice(null, auto(a, 't1'))).toEqual({ primary: { source: 'autosave', book: a, savedAt: 't1' }, alternate: null })
    expect(startChoice(null, null)).toBeNull()
  })

  it('offers the newer one by default, the other as alternate', () => {
    const newer = startChoice(file(a, '2026-12-10T10:00:00Z'), auto(edited, '2026-12-10T11:00:00Z'))!
    expect(newer.primary.source).toBe('autosave')
    expect(newer.alternate?.source).toBe('file')
    const older = startChoice(file(edited, '2026-12-10T12:00:00Z'), auto(a, '2026-12-10T11:00:00Z'))!
    expect(older.primary.source).toBe('file')
    expect(older.alternate?.source).toBe('autosave')
  })

  it('treats an autosave identical to the file as the same book', () => {
    const c = startChoice(file(a, '2026-12-10T10:00:00Z'), auto(structuredClone(a), '2026-12-10T10:00:05Z'))!
    expect(c.primary.source).toBe('file')
    expect(c.alternate).toBeNull()
  })

  it('a file without a timestamp counts as older than any autosave', () => {
    expect(startChoice(file(a, null), auto(edited, '2026-12-10T11:00:00Z'))!.primary.source).toBe('autosave')
  })
})

describe('book look fields', () => {
  const KINDS = ['lined', 'dotted', 'grid', 'plain', 'kraft', 'cloth', 'watercolour', 'map', 'photo'] as const
  const withPages = (pages: Book['pages']): Book => ({ ...sample(), pages })
  const textOf = (mutate: (o: Record<string, any>) => void): string => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const o = JSON.parse(toJson(sample()))
    mutate(o)
    return JSON.stringify(o)
  }

  it('round-trips every PaperKind with paperColor, bgPhotoId, bgFade and illustration', () => {
    const b = withPages(KINDS.map((k, i) => ({
      id: `p${i}`, kind: 'content' as const, background: k, elements: [],
      paperColor: '#aabbcc', bgPhotoId: 'a.jpg', bgFade: 0.25, illustration: 'beach' as const,
    })))
    expect(fromJson(toJson(b))).toEqual(b)
  })

  it('round-trips cover and each StyleId', () => {
    for (const theme of ['diary', 'minimal', 'vintage', 'scrapbook'] as const) {
      const b = { ...sample(), theme, cover: { design: 'illustrated' as const, illustration: 'snow' as const } }
      expect(fromJson(toJson(b))).toEqual(b)
    }
    for (const design of ['kraft', 'cloth', 'photo'] as const) {
      const b = { ...sample(), cover: { design } }
      expect(fromJson(toJson(b))).toEqual(b)
    }
  })

  it('a project saved before the book look loads unchanged', () => {
    const b = sample()
    expect(b.theme).toBe('diary')
    expect('cover' in b).toBe(false)
    expect(fromJson(toJson(b))).toEqual(b)
    expect(JSON.parse(toJson(b)).cover).toBeUndefined()
  })

  it('drops a bgPhotoId that names no photo of the book instead of failing', () => {
    const b = withPages([{ id: 'p1', kind: 'content', background: 'photo', elements: [], bgPhotoId: 'gone.jpg', bgFade: 0.5 }])
    const back = fromJson(toJson(b))
    expect(back.pages[0].bgPhotoId).toBeUndefined()
    expect(back.pages[0].bgFade).toBe(0.5)
  })

  it.each([
    ['a paperColor that is not #rrggbb', (o: any) => { o.pages[0].paperColor = 'red' }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ['a short paperColor', (o: any) => { o.pages[0].paperColor = '#abc' }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ['a bgFade above 1', (o: any) => { o.pages[0].bgFade = 1.5 }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ['a bgFade below 0', (o: any) => { o.pages[0].bgFade = -0.1 }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ['an unknown page illustration', (o: any) => { o.pages[0].illustration = 'moon' }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ['an unknown background', (o: any) => { o.pages[0].background = 'velvet' }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ['an unknown cover design', (o: any) => { o.cover = { design: 'leather' } }], // eslint-disable-line @typescript-eslint/no-explicit-any
    ['an unknown theme', (o: any) => { o.theme = 'neon' }], // eslint-disable-line @typescript-eslint/no-explicit-any
  ])('rejects %s', (_n, mutate) => {
    expect(() => fromJson(textOf((o) => { o.pages = JSON.parse(toJson(withPages([{ id: 'p1', kind: 'content', background: 'lined', elements: [] }]))).pages; mutate(o) })))
      .toThrow(InvalidProject)
  })
})

describe('photo frame and filter', () => {
  const photoBook = (extra: Record<string, unknown>): Book => {
    const b = sample()
    b.pages[0].elements = [{ id: 'e1', type: 'photo', box: { x: 1, y: 2, w: 3, h: 4 }, rotation: 0, photoId: 'a.jpg', crop, frame: 'none', ...extra } as Book['pages'][0]['elements'][0]]
    return b
  }
  const textWith = (extra: Record<string, unknown>): string => {
    const o = JSON.parse(toJson(photoBook({})))
    Object.assign(o.pages[0].elements[0], extra)
    return JSON.stringify(o)
  }
  const photoOf = (b: Book) => b.pages[0].elements[0] as Extract<Book['pages'][0]['elements'][0], { type: 'photo' }>

  it('reads every frame', () => {
    for (const frame of FRAMES) {
      const b = photoBook({ frame })
      expect(fromJson(toJson(b))).toEqual(b)
    }
    expect(FRAMES).toHaveLength(6)
  })

  it('reads an unknown frame as none', () => {
    const back = fromJson(textWith({ frame: 'hexagon' }))
    expect(back.pages[0].elements).toHaveLength(1)
    expect(photoOf(back).frame).toBe('none')
  })

  it.each([['a missing frame', undefined], ['a non-string frame', 7]])('reads %s as none', (_n, frame) => {
    const o = JSON.parse(textWith({}))
    if (frame === undefined) delete o.pages[0].elements[0].frame; else o.pages[0].elements[0].frame = frame
    const back = fromJson(JSON.stringify(o))
    expect(photoOf(back).frame).toBe('none')
  })

  it('keeps a known filter and drops an unknown one', () => {
    const kept = fromJson(textWith({ filter: 'sepia' }))
    expect(photoOf(kept).filter).toBe('sepia')
    const dropped = fromJson(textWith({ filter: 'neon' }))
    expect(dropped.pages[0].elements).toHaveLength(1)
    expect('filter' in photoOf(dropped)).toBe(false)
    expect('filter' in photoOf(fromJson(textWith({ filter: 5 })))).toBe(false)
  })

  it('a photo without filter saves without the key', () => {
    expect(toJson(photoBook({}))).not.toContain('"filter"')
  })

  it('keeps brighten only when it is exactly true', () => {
    const b = photoBook({ brighten: true })
    expect(fromJson(toJson(b))).toEqual(b)
    expect(photoOf(fromJson(toJson(b))).brighten).toBe(true)
    for (const v of [false, 'yes', 1]) {
      const back = fromJson(textWith({ brighten: v }))
      expect(back.pages[0].elements).toHaveLength(1)
      expect('brighten' in photoOf(back)).toBe(false)
    }
  })

  it('an old book without brighten loads unchanged and saves without the key', () => {
    const b = photoBook({ filter: 'sepia' })
    expect(fromJson(toJson(b))).toEqual(b)
    expect(toJson(b)).not.toContain('"brighten"')
  })

  describe('travel pieces', () => {
    const piece = (over: Record<string, unknown> = {}): PieceEl => ({
      id: 'pc', type: 'piece', box: { x: 1, y: 2, w: 70, h: 32 }, rotation: 0, kind: 'ticket', fields: { title: 'Train' }, color: '#c0392b', ...over,
    } as PieceEl)
    const withPieces = (...els: unknown[]): Book => {
      const b = sample()
      return { ...b, pages: [{ ...b.pages[0], elements: [...b.pages[0].elements, ...els as PieceEl[]] }] }
    }
    const piecesOf = (b: Book) => b.pages[0].elements.filter((e) => e.type === 'piece') as PieceEl[]

    it('every kind round-trips', () => {
      const els = PIECE_KINDS.map((kind) => piece({ id: kind, kind, fields: kind === 'day' ? { weather: 'rain', mood: 'party' } : { [PIECE_FIELDS[kind][0].key]: 'x' } }))
      const b = withPieces(...els)
      expect(fromJson(toJson(b))).toEqual(b)
    })
    it('an unknown kind is skipped', () => {
      expect(piecesOf(fromJson(toJson(withPieces(piece({ kind: 'ferry' })))))).toEqual([])
    })
    it('an unknown field key is dropped', () => {
      const out = piecesOf(fromJson(toJson(withPieces(piece({ fields: { title: 'Train', seat: '1A', evil: 'x' } })))))
      expect(out[0].fields).toEqual({ title: 'Train' })
    })
    it('a bad weather or mood is dropped', () => {
      const out = piecesOf(fromJson(toJson(withPieces(piece({ kind: 'day', fields: { weather: 'hail', mood: 'happy' } })))))
      expect(out[0].fields).toEqual({ mood: 'happy' })
      const out2 = piecesOf(fromJson(toJson(withPieces(piece({ kind: 'day', fields: { weather: 'sunny', mood: 'grumpy' } })))))
      expect(out2[0].fields).toEqual({ weather: 'sunny' })
    })
    it('a bad colour skips the element', () => {
      expect(piecesOf(fromJson(toJson(withPieces(piece({ color: 'red' })))))).toEqual([])
    })
    it('a non-string field value is dropped', () => {
      expect(piecesOf(fromJson(toJson(withPieces(piece({ fields: { title: 5, place: 'Oslo' } })))))[0].fields).toEqual({ place: 'Oslo' })
    })
    it('an over-long value is clipped', () => {
      const out = piecesOf(fromJson(toJson(withPieces(piece({ fields: { title: 'x'.repeat(LIMITS.stringChars + 50) } })))))
      expect(out[0].fields.title).toHaveLength(LIMITS.stringChars)
    })
  })
})

describe('doodles', () => {
  const doodle = (strokes: unknown[], over: Record<string, unknown> = {}): DoodleEl => ({
    id: 'dd', type: 'doodle', box: { x: 10, y: 20, w: 40, h: 30 }, rotation: 0, strokes, ...over,
  } as DoodleEl)
  const ok = (over: Record<string, unknown> = {}) => ({ color: '#2f6fd6', width: 0.03, pts: [0.1, 0.2, 0.5, 0.6, 0.9, 0.1], ...over })
  const withDoodle = (el: unknown): Book => {
    const b = sample()
    return { ...b, pages: [{ ...b.pages[0], elements: [...b.pages[0].elements, el as DoodleEl] }] }
  }
  const doodlesOf = (b: Book) => b.pages[0].elements.filter((e) => e.type === 'doodle') as DoodleEl[]
  const read = (el: unknown) => doodlesOf(fromJson(toJson(withDoodle(el))))

  it('round-trips a dot, a vertical line and a normal stroke', () => {
    const b = withDoodle(doodle([
      { color: '#222222', width: 1, pts: [0.5, 0.5] },
      { color: '#ffffff', width: 0.04, pts: [0.5, 0, 0.5, 1] },
      ok(),
    ]))
    expect(fromJson(toJson(b))).toEqual(b)
  })

  it('drops a stroke with a bad colour, odd-length or non-finite points, or a width of 0 or over 1', () => {
    const bad = [
      ok({ color: 'red' }), ok({ color: '#fff' }), ok({ pts: [0.1, 0.2, 0.3] }), ok({ pts: [0.1, null] }), ok({ pts: [0.1, '0.2'] }),
      ok({ width: 0 }), ok({ width: 1.5 }), ok({ width: -0.1 }), ok({ width: '0.1' }), ok({ pts: [] }), ok({ pts: 'x' }), 'stroke', null,
    ]
    const out = read(doodle([...bad, ok({ color: '#c0392b' })]))
    expect(out).toHaveLength(1)
    expect(out[0].strokes).toEqual([ok({ color: '#c0392b' })])
  })

  it('drops a stroke with a non-finite point written by hand', () => {
    const text = toJson(withDoodle(doodle([ok(), ok({ color: '#c0392b', pts: [0.1, 0.123456] })]))).replace('0.123456', '1e999')
    expect(doodlesOf(fromJson(text))[0].strokes).toEqual([ok()])
  })

  it('keeps at most 500 strokes and 4000 numbers per stroke', () => {
    const many = Array.from({ length: 501 }, () => ok())
    expect(read(doodle(many))[0].strokes).toHaveLength(500)
    const long = Array.from({ length: 4002 }, (_, i) => (i % 10) / 10)
    const s = read(doodle([ok({ pts: long })]))[0].strokes[0]
    expect(s.pts).toHaveLength(4000)
    expect(s.pts).toEqual(long.slice(0, 4000))
  })

  it('clamps out-of-range points to [-0.05, 1.05]', () => {
    expect(read(doodle([ok({ pts: [-3, 0.5, 9, 1.02, -0.04, 1.2] })]))[0].strokes[0].pts).toEqual([-0.05, 0.5, 1.05, 1.02, -0.04, 1.05])
  })

  it('keeps a back-barcode role and drops an unknown one, keeping the strokes', () => {
    expect(read(doodle([ok()], { role: 'back-barcode' }))[0].role).toBe('back-barcode')
    const out = read(doodle([ok()], { role: 'nonsense' }))
    expect(out).toHaveLength(1); expect(out[0].role).toBeUndefined(); expect(out[0].strokes).toEqual([ok()])
  })

  it('keeps a day-map role and drops role other', () => {
    expect(read(doodle([ok()], { role: 'day-map' }))[0].role).toBe('day-map')
    expect(read(doodle([ok()], { role: 'other' }))[0].role).toBeUndefined()
  })

  it('round-trips a day line and a day map', () => {
    const b = withDoodle(doodle([ok()], { role: 'day-map' }))
    b.pages[0].elements.push({ id: 'dl', type: 'text', box: { x: 1, y: 1, w: 50, h: 6 }, rotation: 0, text: 'Wed 14 Oct 2026', font: 'kalam', sizePt: 11, color: '#222222', align: 'left', role: 'day-line' })
    const out = fromJson(toJson(b))
    expect(out).toEqual(b)
    expect(out.pages[0].elements.map((e) => (e as { role?: string }).role).slice(-2)).toEqual(['day-map', 'day-line'])
  })

  it('round-trips back-cover text and photo roles', () => {
    const b = withDoodle(doodle([ok()], { role: 'back-barcode' }))
    b.pages[0].elements.push(
      { id: 'bt', type: 'text', box: { x: 1, y: 1, w: 50, h: 10 }, rotation: 0, text: 'hi', font: 'kalam', sizePt: 14, color: '#fdf6e3', align: 'center', role: 'back-blurb' },
      { id: 'bl', type: 'text', box: { x: 1, y: 1, w: 50, h: 10 }, rotation: 0, text: 'yo', font: 'caveat', sizePt: 12, color: '#fdf6e3', align: 'center', role: 'back-line' },
      { id: 'bp', type: 'photo', box: { x: 1, y: 1, w: 20, h: 20 }, rotation: 0, photoId: 'a.jpg', crop: { x: 0, y: 0, w: 1, h: 1 }, frame: 'polaroid', role: 'back-photo' },
    )
    const roles = fromJson(toJson(b)).pages[0].elements.map((e) => (e as { role?: string }).role).slice(-4)
    expect(roles).toEqual(['back-barcode', 'back-blurb', 'back-line', 'back-photo'])
  })

  it('a doodle with no valid stroke is dropped', () => {
    const p = parseProject(toJson(withDoodle(doodle([ok({ color: 'red' })]))))
    expect(doodlesOf(p.book)).toEqual([])
    expect(p.skipped).toEqual(['page 1, element 3'])
    expect(read(doodle([]))).toEqual([])
    expect(read({ ...doodle([ok()]), strokes: 'x' })).toEqual([])
  })
})

describe('printShop', () => {
  const withPs = (ps: unknown): string => JSON.stringify({ ...JSON.parse(toJson(sample())), printShop: ps })
  it('round-trips', () => {
    const b = { ...sample(), printShop: { binding: 'hardcover' as const, spineMm: 12, wrapMm: 18, maxPages: 300 } }
    expect(fromJson(toJson(b))).toEqual(b)
  })
  it('drops an invalid binding and keeps the rest', () => {
    const b = fromJson(withPs({ binding: 'paper' }))
    expect(b.printShop).toBeUndefined()
    expect(b.title).toBe('Goa')
  })
  it('drops an out-of-range number only', () => {
    expect(fromJson(withPs({ binding: 'softcover', spineMm: 200, wrapMm: 5 })).printShop).toEqual({ binding: 'softcover', wrapMm: 5 })
  })
  it('rounds the most pages to a whole number', () => {
    expect(fromJson(withPs({ binding: 'softcover', maxPages: 150.6 })).printShop).toEqual({ binding: 'softcover', maxPages: 151 })
  })
})

describe('qr elements', () => {
  const qrBook = (el: Record<string, unknown>): Book => {
    const b = sample()
    b.pages[0].elements.push({ id: 'q', type: 'qr', box: { x: 10, y: 10, w: 30, h: 36 }, rotation: 0, url: 'https://youtu.be/abc', caption: 'Scan to watch', ...el } as never)
    return b
  }
  const read = (el: Record<string, unknown>) => parseProject(toJson(qrBook(el))).book.pages[0].elements.find((e) => e.id === 'q') as unknown as Record<string, unknown> | undefined

  it('round-trips', () => {
    const b = qrBook({})
    expect(fromJson(toJson(b))).toEqual(b)
  })
  it('drops one with a bad link', () => {
    expect(read({ url: 'javascript:alert(1)' })).toBeUndefined()
    expect(read({ url: 42 })).toBeUndefined()
  })
  it('reads a hand-edited height back as width + 6 with a caption, width without', () => {
    expect((read({ box: { x: 10, y: 10, w: 30, h: 50 } })!.box as { h: number }).h).toBe(36)
    expect((read({ box: { x: 10, y: 10, w: 30, h: 50 }, caption: undefined })!.box as { h: number }).h).toBe(30)
  })
  it('keeps the width at least 15 mm', () => {
    expect((read({ box: { x: 10, y: 10, w: 3, h: 3 } })!.box as { w: number; h: number })).toMatchObject({ w: 15, h: 21 })
  })
  it('clamps the width so the height stays within 1000 mm', () => {
    expect((read({ box: { x: 0, y: 0, w: 5000, h: 5006 } })!.box as { w: number; h: number })).toMatchObject({ w: 994, h: 1000 })
    expect((read({ box: { x: 0, y: 0, w: 5000, h: 5000 }, caption: undefined })!.box as { w: number; h: number })).toMatchObject({ w: 1000, h: 1000 })
  })
  it('reads a blank caption as no caption and drops a non-string one', () => {
    expect(read({ caption: '   ' })).not.toHaveProperty('caption')
    expect(read({ caption: 5 })).not.toHaveProperty('caption')
    expect(read({ caption: 5 })!.box).toMatchObject({ h: 30 })
  })
})


describe('keepHome', () => {
  it('survives save and load, and any value but true is dropped', () => {
    const b: Book = { ...newBook('T', 'A'), keepHome: true }
    expect(fromJson(toJson(b))).toEqual(b)
    for (const bad of [false, 'yes', 1, null]) {
      const raw = { ...JSON.parse(toJson(newBook('T', 'A'))), keepHome: bad }
      expect('keepHome' in fromJson(JSON.stringify(raw))).toBe(false)
    }
  })
})

describe('cover styles', () => {
  const NEW_DESIGNS = ['plain', 'split', 'framed', 'window', 'collage', 'pattern'] as const
  const look = { crop: { x: 0.125, y: 0, w: 0.75, h: 1 }, filter: 'sepia' as const, brighten: true as const, caption: 'Day 1', captionSaid: { key: 'day' as const, args: [1] } }
  const front: CoverChoice = {
    design: 'collage', illustration: 'snow', clothColor: '#2c3e5c', color: '#b5d3e2', pattern: 'dots', titleAt: 'bottom', photoIds: ['a.jpg', 'c.jpg'],
    placedIds: ['a.jpg', 'sub/b.jpg', 'a.jpg'], fitted: { title: 21.5 }, photoCount: 2, keptPhotoId: 'sub/b.jpg', photoLooks: { 'a.jpg': look, 'c.jpg': { crop } }, stickersOff: true, between: [{ id: 's1', on: 1 }, { id: 's2', on: 3 }],
  }
  const { titleAt: _t, stickersOff: _s, fitted: _f, between: _b, ...shared } = front
  void _t; void _s; void _f; void _b
  const back: BackChoice = { ...shared, design: 'pattern', off: ['made', 'photos'], strip: true, taken: ['facts'] }
  const withCovers = (cover: unknown, backCover?: unknown): string => {
    const o = JSON.parse(toJson(sample()))
    if (cover !== undefined) o.cover = cover
    if (backCover !== undefined) o.backCover = backCover
    return JSON.stringify(o)
  }

  it('round-trips every field of both covers', () => {
    const b: Book = { ...sample(), cover: front, backCover: back }
    expect(fromJson(toJson(b))).toEqual(b)
    expect(Object.keys(JSON.parse(toJson(b))).slice(5, 7)).toEqual(['cover', 'backCover'])
  })

  it('round-trips every design, pattern, title place, count and part', () => {
    const covers: CoverChoice[] = [
      ...NEW_DESIGNS.map((design) => ({ design })), ...PATTERN_IDS.map((pattern) => ({ design: 'pattern' as const, pattern })),
      ...TITLE_PLACES.map((titleAt) => ({ design: 'plain' as const, titleAt })), ...([2, 3, 4] as const).map((photoCount) => ({ design: 'collage' as const, photoCount })),
    ]
    for (const cover of covers) {
      const b: Book = { ...sample(), cover }
      expect(fromJson(toJson(b))).toEqual(b)
    }
    const b: Book = { ...sample(), backCover: { off: [...BACK_PARTS] } }
    expect(fromJson(toJson(b))).toEqual(b)
  })

  it('a book saved before the cover styles gains nothing', () => {
    const b: Book = { ...sample(), cover: { design: 'cloth', clothColor: '#2c3e5c' } }
    expect(fromJson(toJson(b))).toEqual(b)
    expect('backCover' in fromJson(toJson(sample()))).toBe(false)
  })

  it('round-trips a page\'s pattern and drops an unknown one', () => {
    const b = sample()
    b.pages[0] = { ...b.pages[0], pattern: 'contours' }
    expect(fromJson(toJson(b))).toEqual(b)
    const o = JSON.parse(toJson(b))
    o.pages[0].pattern = 'zebra'
    expect(fromJson(JSON.stringify(o))).toEqual(sample())
  })

  it('round-trips the new photo roles', () => {
    for (const role of ['cover-extra', 'back-hero'] as const) {
      const b = sample()
      b.pages[0].elements = [{ id: 'e1', type: 'photo', box: { x: 1, y: 2, w: 3, h: 4 }, rotation: 0, photoId: 'a.jpg', crop, frame: 'none', role }]
      expect(fromJson(toJson(b))).toEqual(b)
    }
  })

  const without = (c: object, key: string) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== key))
  const damaged: [string, unknown][] = [
    ['clothColor', 'navy'], ['clothColor', 5], ['color', '#abc'], ['color', 'red'], ['color', '#12345g'], ['color', 7], ['color', 'x'.repeat(LIMITS.stringChars + 1)],
    ['pattern', 'zebra'], ['pattern', 3], ['fitted', 'x'], ['fitted', { title: 'big', dates: -1 }], ['placedIds', 'a.jpg'], ['placedIds', ['gone.jpg', 'a.jpg']], ['photoIds', 'a.jpg'], ['photoIds', ['gone.jpg']], ['photoIds', [1, null, {}]],
    ['photoCount', 7], ['photoCount', 1], ['photoCount', '3'], ['photoCount', 2.5], ['keptPhotoId', 'gone.jpg'], ['keptPhotoId', { id: 'a.jpg' }],
    ['photoLooks', 'x'], ['photoLooks', [1, 2]], ['photoLooks', { 'gone.jpg': look }], ['photoLooks', { 'a.jpg': { crop: 'all' }, 'c.jpg': null }],
    ['photoLooks', Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`x${i}.jpg`, look]))],
  ]
  it.each([...damaged, ['illustration', 'moon'], ['illustration', 4], ['titleAt', 'left'], ['titleAt', 1], ['stickersOff', 'yes'], ['stickersOff', false], ['between', 's1'], ['between', [{ id: 1, on: 1 }, { id: 's1' }, null, { id: 's1', on: -1 }]], ['somethingElse', 1]] as [string, unknown][])(
    'front: drops a damaged %s alone (case %#)', (key, bad) => {
      expect(fromJson(withCovers({ ...front, [key]: bad }))).toEqual({ ...sample(), cover: without(front, key) })
    })
  it.each([...damaged, ['illustration', 'moon'], ['off', 'photos'], ['off', ['title', 4]], ['strip', 'yes'], ['taken', 'facts'], ['taken', ['title']], ['titleAt', 'top'], ['stickersOff', true], ['between', [{ id: 's1', on: 1 }]]] as [string, unknown][])(
    'back: drops a damaged %s alone (case %#)', (key, bad) => {
      expect(fromJson(withCovers(undefined, { ...back, [key]: bad }))).toEqual({ ...sample(), backCover: without(back, key) })
    })

  it('an illustrated cover with a damaged illustration opens, and is built and picked again with the first one', () => {
    const { cover, ...rest } = fromJson(withCovers({ design: 'illustrated', illustration: 'moon' }))
    expect(cover).toEqual({ design: 'illustrated' })
    const page = autoLayout({ ...rest, cover }, []).pages[0]
    expect([page.kind, page.illustration]).toEqual(['cover', 'mountains'])
  })

  it('a saved look drops only a damaged illustration, and an unknown design still refuses it', () => {
    const saved = (cover: unknown) => ({ theme: 'diary', cover, trim: { w: 200, h: 200, preset: '8in' }, bleed: 3, safe: 5, gutterSafe: 15, papers: {} })
    for (const illustration of ['moon', 4, null]) expect(cleanLook(saved({ design: 'illustrated', illustration }))!.cover).toEqual({ design: 'illustrated' })
    expect(cleanLook(saved({ design: 'illustrated', illustration: 'snow' }))!.cover).toEqual({ design: 'illustrated', illustration: 'snow' })
    expect(cleanLook(saved({ design: 'leather', illustration: 'snow' }))).toBeNull()
  })

  it('counts a repeated photo once', () => {
    const photoIds = ['a.jpg', 'a.jpg', 'a.jpg', 'a.jpg', 'c.jpg', 'sub/b.jpg', 'c.jpg']
    const b = fromJson(withCovers({ ...front, photoIds }, { photoIds }))
    expect(b.cover!.photoIds).toEqual(['a.jpg', 'c.jpg', 'sub/b.jpg'])
    expect(b.backCover).toEqual({ photoIds: ['a.jpg', 'c.jpg', 'sub/b.jpg'] })
  })

  it('keeps the good entries of a list or of the photo settings', () => {
    const b = fromJson(withCovers(
      { ...front, photoIds: ['gone.jpg', 'a.jpg', 9, 'c.jpg'], photoLooks: { 'a.jpg': { crop, filter: 'neon', brighten: 'yes', extra: 1 }, 'c.jpg': { filter: 'bw' }, 'sub/b.jpg': look } },
      { off: ['blurb', 'nope', 'blurb', 'made'] },
    ))
    expect(b.cover!.photoIds).toEqual(['a.jpg', 'c.jpg'])
    expect(b.cover!.photoLooks).toEqual({ 'a.jpg': { crop }, 'sub/b.jpg': look })
    expect(b.backCover).toEqual({ off: ['blurb', 'made'] })
  })

  it('bounds the photos and the photo settings, and keeps a crop inside its photo', () => {
    const b = sample()
    b.photos = Array.from({ length: 5000 }, (_, i) => ({ id: `n${i}`, relPath: `n${i}.jpg`, size: i, takenAt: null }))
    const o = JSON.parse(toJson({ ...b, picks: [], crew: [], pages: [] }))
    o.cover = { design: 'collage', photoIds: b.photos.map((p) => p.id), photoLooks: Object.fromEntries(b.photos.map((p) => [p.id, { crop: { x: -5, y: 0.9, w: 0, h: 3 } }])) }
    const { cover } = fromJson(JSON.stringify(o))
    expect(cover!.photoIds).toEqual(['n0', 'n1', 'n2', 'n3'])
    expect(Object.keys(cover!.photoLooks!)).toHaveLength(LIMITS.photoLooks)
    // The latest ones, which come last.
    expect(cover!.photoLooks!.n0).toBeUndefined()
    const c = cover!.photoLooks!.n4999.crop
    expect(c.w).toBeGreaterThan(0)
    expect([c.x, c.y, c.h]).toEqual([0, 0, 1])
  })

  it('limits a remembered caption as one on a page is', () => {
    const caption = 'x'.repeat(LIMITS.stringChars + 5)
    const b = fromJson(withCovers({ ...front, photoLooks: { 'a.jpg': { crop, caption } } }, { ...back, photoLooks: { 'a.jpg': { crop, caption } } }))
    for (const c of [b.cover, b.backCover]) expect(c!.photoLooks!['a.jpg'].caption).toHaveLength(LIMITS.stringChars)
  })

  it('keeps the recorded pages and sizes within what the app accepts', () => {
    const wild = { w: 1e9, h: 0.001, bleed: 500, safe: 1e6, gutterSafe: 1e6 }, tame = { w: 600, h: 60, bleed: 10, safe: 30, gutterSafe: 40 }
    const { w, h, bleed } = tame
    const b = fromJson(withCovers(
      { ...front, placedOn: { ...wild, count: 2 }, wordsOn: wild, fitted: { title: 1e7, dates: 0.01 } },
      { ...back, placedOn: wild, laidOn: wild, partsOn: { facts: wild }, laid: { facts: { box: { x: 1, y: 2, w: 30, h: 4 }, pt: 1e7 } } },
    ))
    expect(b.cover).toMatchObject({ placedOn: { w, h, bleed, count: 2 }, wordsOn: tame, fitted: { title: 200, dates: 4 } })
    expect(b.backCover).toMatchObject({ placedOn: { w, h, bleed }, laidOn: tame, partsOn: { facts: tame }, laid: { facts: { pt: 200 } } })
    expect(fromJson(withCovers({ ...front, wordsOn: { ...wild, safe: 'x' } })).cover).toEqual(front)
  })

  it('an unknown front design still refuses the file; an unknown back design falls back to Same as front', () => {
    for (const design of ['leather', 5, null]) {
      expect(() => fromJson(withCovers({ ...front, design }))).toThrow(InvalidProject)
      expect(fromJson(withCovers(undefined, { ...back, design })).backCover).toEqual(without(back, 'design'))
    }
    for (const bad of ['kraft', 5, null, ['kraft']]) expect('backCover' in fromJson(withCovers(undefined, bad))).toBe(false)
  })

  it('relinks the photos both covers remember', () => {
    const b: Book = { ...sample(), cover: front, backCover: back }
    const { book } = relink(b, [item('moved/a.jpg', 100, '2024-11-02T08:00:00'), item('moved/b.jpg', 200, '2024-11-03T09:00:00'), item('c.jpg', 300, null)])
    const moved = { photoIds: ['moved/a.jpg', 'c.jpg'], placedIds: ['moved/a.jpg', 'moved/b.jpg', 'moved/a.jpg'], keptPhotoId: 'moved/b.jpg', photoLooks: { 'moved/a.jpg': look, 'c.jpg': { crop } } }
    expect(book.cover).toEqual({ ...front, ...moved })
    expect(book.backCover).toEqual({ ...back, ...moved })
    const plain = { ...sample(), cover: { design: 'kraft' as const } }
    expect(relink(plain, [item('moved/a.jpg', 100, '2024-11-02T08:00:00')]).book.cover).toEqual({ design: 'kraft' })
  })
})
