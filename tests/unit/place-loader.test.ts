import { gzipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book } from '../../src/core/model'
import { encodePlaces, namePhotos, parsePlaces } from '../../src/core/places'

const rows = [{ name: 'Lukla', lat: 27.6869, lon: 86.7314 }, { name: 'Namche Bazaar', lat: 27.8069, lon: 86.7140 }]
const raw = encodePlaces(rows)
const index = parsePlaces(raw)

const item = (id: string, gps?: [number, number]): MediaItem => ({
  id, relPath: id, size: 1, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: 4, height: 3, ...(gps ? { gps } : {}),
})
const bookOf = (photos: Book['photos']): Book => ({ ...newBook('Trek', 'A'), photos })
const ref = (id: string, place?: string) => ({ id, relPath: id, size: 1, takenAt: null, ...(place ? { place } : {}) })

describe('namePhotos', () => {
  it('names a photo taken near a place', () => {
    const b = namePhotos(bookOf([ref('a.jpg')]), [item('a.jpg', [27.688, 86.732])], index)
    expect(b.photos[0].place).toBe('Lukla')
  })

  it('keeps a place the photo already has', () => {
    const book = bookOf([ref('a.jpg', 'Home'), ref('b.jpg')])
    const b = namePhotos(book, [item('a.jpg', [27.688, 86.732]), item('b.jpg', [27.807, 86.714])], index)
    expect(b.photos[0].place).toBe('Home')
    expect(b.photos[1].place).toBe('Namche Bazaar')
  })

  it('leaves photos without GPS or far from any place, returning the same book', () => {
    const book = bookOf([ref('a.jpg'), ref('b.jpg')])
    // 0.2 degrees of latitude south of Lukla: about 22 km
    const b = namePhotos(book, [item('a.jpg'), item('b.jpg', [27.4869, 86.7314])], index)
    expect(b).toBe(book)
    expect('place' in b.photos[0] || 'place' in b.photos[1]).toBe(false)
  })
})

describe('loadPlaces', () => {
  let loadPlaces: typeof import('../../src/platform/places').loadPlaces
  beforeEach(async () => {
    vi.resetModules() // a fresh cache per test
    ;({ loadPlaces } = await import('../../src/platform/places'))
  })
  const ok = (bytes: Uint8Array) => vi.fn(async (_url: string) => new Response(bytes as Uint8Array<ArrayBuffer>))

  it('reads the gzipped file from the app\'s own places folder', async () => {
    const f = ok(gzipSync(raw))
    const idx = await loadPlaces(f as unknown as typeof fetch)
    expect(idx?.count).toBe(2)
    expect(String(f.mock.calls[0][0])).toMatch(/places\/places\.bin\.gz$/)
  })

  it('reads bytes a server already decoded', async () => {
    expect((await loadPlaces(ok(raw) as unknown as typeof fetch))?.count).toBe(2)
  })

  it('gives null for a missing file, a failed fetch or garbage', async () => {
    expect(await loadPlaces((async () => new Response('nope', { status: 404 })) as unknown as typeof fetch)).toBeNull()
    expect(await loadPlaces((async () => { throw new Error('offline') }) as unknown as typeof fetch)).toBeNull()
    expect(await loadPlaces(ok(new TextEncoder().encode('garbage bytes here')) as unknown as typeof fetch)).toBeNull()
  })

  it('fetches only once', async () => {
    const f = ok(gzipSync(raw))
    const a = await loadPlaces(f as unknown as typeof fetch)
    const b = await loadPlaces(f as unknown as typeof fetch)
    expect(b).toBe(a)
    expect(f).toHaveBeenCalledTimes(1)
  })
})
