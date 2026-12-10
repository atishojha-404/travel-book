import { describe, expect, test } from 'vitest'
import { fixtureBlob } from '../fixtures/make'
import { correctedTime, groupByDay, isMediaPath, readExif, type MediaItem } from '../../src/core/media'

function item(takenAt: string | null, camera: string | null, id = Math.random().toString(36)): MediaItem {
  return { id, relPath: id + '.jpg', size: 1, kind: 'jpg', takenAt, camera, orientation: 1, width: 1, height: 1 }
}

describe('isMediaPath', () => {
  test('accepts photos, rejects sidecars and videos', () => {
    expect(isMediaPath('a/IMG_1.HEIC')).toBe(true)
    expect(isMediaPath('x.jpeg')).toBe(true)
    expect(isMediaPath('x.heif')).toBe(true)
    expect(isMediaPath('x.DNG')).toBe(true)
    expect(isMediaPath('x.png')).toBe(true)
    expect(isMediaPath('IMG_1.AAE')).toBe(false)
    expect(isMediaPath('._IMG_1.jpg')).toBe(false)
    expect(isMediaPath('a/._IMG_1.jpg')).toBe(false)
    expect(isMediaPath('v.MOV')).toBe(false)
    expect(isMediaPath('x.json')).toBe(false)
  })
})

describe('readExif', () => {
  test('reads DateTimeOriginal as local', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2024:11:05 09:12:00', make: 'Google', model: 'Pixel 7' }))
    expect(r.takenAt).toBe('2024-11-05T09:12:00')
    expect(r.camera).toBe('Google Pixel 7')
  })
  test('falls back to CreateDate then DateTime', async () => {
    expect((await readExif(fixtureBlob({ createDate: '2024:11:05 10:00:00' }))).takenAt).toBe('2024-11-05T10:00:00')
    expect((await readExif(fixtureBlob({ dateTime: '2024:11:05 11:00:00' }))).takenAt).toBe('2024-11-05T11:00:00')
  })
  test('null when no metadata', async () => {
    const r = await readExif(fixtureBlob({}))
    expect(r.takenAt).toBeNull()
    expect(r.camera).toBeNull()
    expect(r.orientation).toBe(1)
  })
  test('dedupes make in model', async () => {
    expect((await readExif(fixtureBlob({ make: 'Apple', model: 'Apple iPhone 13' }))).camera).toBe('Apple iPhone 13')
    expect((await readExif(fixtureBlob({ make: 'Apple', model: 'iPhone 13' }))).camera).toBe('Apple iPhone 13')
    expect((await readExif(fixtureBlob({ model: 'X100' }))).camera).toBe('X100')
  })
  test('orientation, dimensions and gps', async () => {
    const r = await readExif(fixtureBlob({ orientation: 6, gps: [27.5, 85.25] }))
    expect(r.orientation).toBe(6)
    expect(r.width).toBe(1)
    expect(r.height).toBe(1)
    expect(r.gps![0]).toBeCloseTo(27.5, 3)
    expect(r.gps![1]).toBeCloseTo(85.25, 3)
  })
})

describe('correctedTime', () => {
  test('applies per-camera minutes; unknown camera is 0; undated null', () => {
    expect(correctedTime(item('2024-11-05T10:00:00', 'A'), { A: 90 })).toEqual(new Date(2024, 10, 5, 11, 30, 0))
    expect(correctedTime(item('2024-11-05T10:00:00', null), { A: 90 })).toEqual(new Date(2024, 10, 5, 10, 0, 0))
    expect(correctedTime(item(null, 'A'), { A: 90 })).toBeNull()
  })
})

describe('groupByDay', () => {
  test('camera offset moves photo to next day', () => {
    const g = groupByDay([item('2024-11-05T23:30:00', 'Pixel 7')], { 'Pixel 7': 60 })
    expect(g[0].date).toBe('2024-11-06')
  })
  test('undated goes to Undated day', () => {
    const g = groupByDay([item(null, 'x'), item('2024-11-05T10:00:00', 'x')], {})
    expect(g.at(-1)!.date).toBe('undated')
    expect(g[0].day).toBe(1)
  })
  test('sorts within day, numbers days with photos only', () => {
    const a = item('2024-11-05T15:00:00', null, 'a')
    const b = item('2024-11-05T08:00:00', null, 'b')
    const c = item('2024-11-09T08:00:00', null, 'c')
    const g = groupByDay([c, a, b], {})
    expect(g.map((d) => [d.day, d.date, d.items.map((i) => i.id)])).toEqual([
      [1, '2024-11-05', ['b', 'a']],
      [2, '2024-11-09', ['c']],
    ])
  })
  test('offset reorders within a day', () => {
    const a = item('2024-11-05T10:00:00', 'A', 'a')
    const b = item('2024-11-05T10:30:00', 'B', 'b')
    const g = groupByDay([a, b], { A: 60 })
    expect(g[0].items.map((i) => i.id)).toEqual(['b', 'a'])
  })
})
