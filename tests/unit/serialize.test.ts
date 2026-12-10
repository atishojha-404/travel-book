import { describe, expect, it } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { fromJson, InvalidProject, parseProject, relink, startChoice, toJson } from '../../src/core/serialize'

const item = (relPath: string, size: number, takenAt: string | null): MediaItem => ({
  id: relPath, relPath, size, kind: 'jpg', takenAt, camera: null, orientation: 1, width: 4, height: 3,
})
const crop = { x: 0, y: 0, w: 1, h: 1 }

function sample(): Book {
  return {
    ...newBook('Goa', 'Atish'),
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

  it('accepts a file without the optional fields', () => {
    const p = parseProject(toJson(sample()))
    expect(p.savedAt).toBeNull()
    expect(p.userStickerData).toEqual({})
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
    expect((bad(JSON.stringify(b)) as Error).message).toMatch(/page 1.*element 1/i)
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
    ['text without font', (b) => delete el(b, 1).font],
    ['text with unknown font', (b) => { el(b, 1).font = 'comic' }],
    ['text with bad align', (b) => { el(b, 1).align = 'justify' }],
    ['text with non-number size', (b) => { el(b, 1).sizePt = '12' }],
    ['text with unknown role', (b) => { el(b, 1).role = 'boss' }],
    ['photo with bad frame', (b) => { el(b).frame = 'gold' }],
    ['photo with non-string caption', (b) => { el(b).caption = 5 }],
    ['photo with unknown role', (b) => { el(b).role = 'x' }],
    ['sticker without stickerId', (b) => { b.pages[0].elements.push({ id: 's', type: 'sticker', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0 }) }],
    ['tape without color', (b) => { b.pages[0].elements.push({ id: 't', type: 'tape', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0 }) }],
    ['stamp with non-string lines', (b) => { b.pages[0].elements.push({ id: 't', type: 'stamp', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, lines: [1], color: '#000' }) }],
    ['null element', (b) => { b.pages[0].elements[0] = null }],
    ['crew with non-string nickname', (b) => { b.crew[0].nickname = 3 }],
    ['crew with bad faceCrop', (b) => { b.crew[0].faceCrop = { x: 'a' } }],
    ['crew with non-string note', (b) => { b.crew[0].note = {} }],
    ['page with non-number day', (b) => { b.pages[0].day = 'one' }],
    ['non-finite rotation', (b) => { el(b).rotation = null }],
    ['string over 10000 chars', (b) => { el(b, 1).text = 'x'.repeat(10_001) }],
    ['too many pages', (b) => { b.pages = Array.from({ length: 2001 }, (_, i) => ({ id: `p${i}`, kind: 'content', background: 'lined', elements: [] })) }],
    ['too many elements on a page', (b) => { b.pages[0].elements = Array.from({ length: 501 }, (_, i) => ({ id: `e${i}`, type: 'tape', box: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, color: '#000' })) }],
    ['too many crew', (b) => { b.crew = Array.from({ length: 201 }, (_, i) => ({ id: `c${i}`, name: 'n' })) }],
    ['too many photos', (b) => { b.photos = Array.from({ length: 50_001 }, (_, i) => ({ id: `p${i}`, relPath: `p${i}`, size: 1, takenAt: null })) }],
    ['sticker data that is not an image data URL', (b) => { b.userStickerData = { u1: 'data:text/html;base64,AAAA' } }],
    ['sticker data that is a web URL', (b) => { b.userStickerData = { u1: 'http://example.com/x.png' } }],
    ['sticker data that is not a string', (b) => { b.userStickerData = { u1: 5 } }],
    ['sticker data that is not an object', (b) => { b.userStickerData = [] }],
    ['sticker data over 50 MB in total', (b) => { const big = 'data:image/png;base64,' + 'A'.repeat(26_000_000); b.userStickerData = { a: big, b: big } }],
  ]
  it.each(cases)('rejects %s with InvalidProject', (_name, mutate) => rejects(mutate))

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

  it('does not match on size alone when takenAt is unknown', () => {
    const b = sample()
    const r = relink(b, [item('a.jpg', 100, null), item('sub/b.jpg', 200, null), item('zzz.jpg', 300, null)])
    expect(r.relinked).toEqual([])
    expect(r.missing).toEqual(['c.jpg'])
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
