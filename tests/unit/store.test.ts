import { describe, expect, test } from 'vitest'
import { newBook, type Book } from '../../src/core/model'
import { chooseAutosave, isLegacyThumbKey, stickerKeyFor, thumbKey, type Autosave } from '../../src/platform/store'

const book = (title: string, relPaths: string[] = []): Book => ({ ...newBook(title, ''), photos: relPaths.map((r) => ({ id: r, relPath: r, size: 1, takenAt: null })) })
const save = (title: string, savedAt: string, relPaths?: string[]): Autosave => ({ savedAt, book: book(title, relPaths) })

describe('chooseAutosave (the folder key changes when photos are added or removed)', () => {
  const entries: [IDBValidKey, Autosave][] = [
    ['Langtang|10|500', save('old', '2024-11-01T00:00:00Z')],
    ['Langtang|11|600', save('newer', '2024-11-05T00:00:00Z')],
    ['Lang|3|9', save('other trip, similar name', '2024-12-01T00:00:00Z')],
    ['Goa|2|2', save('another trip', '2024-12-02T00:00:00Z')],
  ]

  test('the exact key wins', () => {
    expect(chooseAutosave('Langtang', 'Langtang|10|500', entries)).toMatchObject({ key: 'Langtang|10|500', book: { title: 'old' } })
  })

  test('no exact key: the newest autosave of a folder with the same name is offered', () => {
    expect(chooseAutosave('Langtang', 'Langtang|12|700', entries)).toMatchObject({ key: 'Langtang|11|600', book: { title: 'newer' } })
  })

  test('nothing for a folder name with no autosave', () => {
    expect(chooseAutosave('Pokhara', 'Pokhara|1|1', entries)).toBeNull()
  })

  test('a same-name folder that shares none of the photos is not offered', () => {
    const e: [IDBValidKey, Autosave][] = [['Photos|2|2', save('someone else', '2024-11-01T00:00:00Z', ['a.jpg', 'b.jpg'])]]
    expect(chooseAutosave('Photos', 'Photos|3|3', e, (b) => b.photos.some((p) => p.relPath === 'c.jpg'))).toBeNull()
    expect(chooseAutosave('Photos', 'Photos|3|3', e, (b) => b.photos.some((p) => p.relPath === 'a.jpg'))).toMatchObject({ key: 'Photos|2|2' })
  })
})

describe('thumbnail and sticker keys', () => {
  test('thumbnails are keyed per photo (name, path, size), not by the whole folder', () => {
    expect(thumbKey('Langtang', { relPath: 'd1/IMG_1.HEIC', size: 123 })).toBe('Langtang|d1/IMG_1.HEIC|123')
  })

  test('legacy folder-keyed thumbnails are recognised for clean-up, new ones are not', () => {
    expect(isLegacyThumbKey('Langtang', 'Langtang|977|5000000/IMG_1.HEIC')).toBe(true)
    expect(isLegacyThumbKey('Langtang', 'Langtang|IMG_1.HEIC|123')).toBe(false)
    expect(isLegacyThumbKey('Langtang', 'Langtang|12|34')).toBe(false)
    expect(isLegacyThumbKey('Langtang', 'Goa|2|2/IMG_1.HEIC')).toBe(false)
  })

  test('a user sticker saved under an older folder key is still found by its id', () => {
    const keys = ['Langtang|10|500/abc', 'Goa|1|1/zzz']
    expect(stickerKeyFor(keys, 'Langtang|11|600', 'abc')).toBe('Langtang|10|500/abc')
    expect(stickerKeyFor(keys, 'Langtang|11|600', 'nope')).toBeNull()
  })
})
