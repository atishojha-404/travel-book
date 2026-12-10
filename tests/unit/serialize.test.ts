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

  it('never links two photos to the same file', () => {
    const b = sample()
    b.photos = [
      { id: 'one.jpg', relPath: 'one.jpg', size: 5, takenAt: '2024-01-01T00:00:00' },
      { id: 'two.jpg', relPath: 'two.jpg', size: 5, takenAt: '2024-01-01T00:00:00' },
    ]
    b.picks = []; b.crew = []; b.pages = []
    const r = relink(b, [item('only.jpg', 5, '2024-01-01T00:00:00')])
    expect(r.relinked).toHaveLength(1)
    expect(r.missing).toHaveLength(1)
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
