import { afterEach, describe, expect, test } from 'vitest'
import { fixtureBlob } from '../fixtures/make'
import { correctedTime, groupByDay, isMediaPath, isVideoPath, kindFromPath, readExif, type MediaItem } from '../../src/core/media'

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
  test('invalid DateTimeOriginal falls back to valid CreateDate', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2024:00:00 00:00:00', createDate: '2024:11:05 10:00:00' }))
    expect(r.takenAt).toBe('2024-11-05T10:00:00')
  })
  test('all-invalid dates give null', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2024:13:01 00:00:00', createDate: '2024:02:30 10:00:00', dateTime: '2024:01:01 25:00:00' }))
    expect(r.takenAt).toBeNull()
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
  test('altitude with gps', async () => {
    expect((await readExif(fixtureBlob({ gps: [27.9, 86.8], alt: 4380.4 }))).alt).toBeCloseTo(4380.4, 1)
    expect((await readExif(fixtureBlob({ gps: [31.5, 35.5], alt: -420 }))).alt).toBeCloseTo(-420, 0)
  })
  test('altitude dropped without gps or out of range', async () => {
    expect((await readExif(fixtureBlob({ alt: 500 }))).alt).toBeUndefined()
    expect((await readExif(fixtureBlob({ gps: [1, 1], alt: 12000 }))).alt).toBeUndefined()
    expect((await readExif(fixtureBlob({ gps: [1, 1], alt: -500 }))).alt).toBeUndefined()
  })
  test('altitude is never kept above the top of Everest', async () => {
    expect((await readExif(fixtureBlob({ gps: [27.988, 86.925], alt: 8849 }))).alt).toBe(8849)
    expect((await readExif(fixtureBlob({ gps: [27.988, 86.925], alt: 8849.5 }))).alt).toBeUndefined()
  })
  test('speed in km/h, from km/h, mph and knots; km/h when the unit is missing', async () => {
    const speed = async (speed: number, speedRef?: string) => (await readExif(fixtureBlob({ gps: [27.7, 85.3], speed, speedRef }))).speedKmh
    expect(await speed(300, 'K')).toBeCloseTo(300, 1)
    expect(await speed(300)).toBeCloseTo(300, 1)
    expect(await speed(200, 'M')).toBeCloseTo(321.87, 1)
    expect(await speed(200, 'N')).toBeCloseTo(370.4, 1)
    expect(await speed(200, 'X')).toBeUndefined()
  })
  test('no speed without a place, or when none is recorded', async () => {
    expect('speedKmh' in (await readExif(fixtureBlob({ speed: 300, speedRef: 'K' })))).toBe(false)
    expect('speedKmh' in (await readExif(fixtureBlob({ gps: [27.7, 85.3] })))).toBe(false)
  })
  test('world time from the gps stamp', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', gps: [27.7, 85.3], gpsStamp: { date: '2026:10:14', time: [0, 15, 0] } }))
    expect(r.utc).toBe(Date.UTC(2026, 9, 14, 0, 15, 0))
  })
  test('world time from the offset when there is no gps stamp', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', offset: '+05:45' }))
    expect(r.utc).toBe(Date.UTC(2026, 9, 14, 0, 15, 0))
  })
  test('offset and gps stamp that agree give world time', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', offset: '+05:45', gps: [27.7, 85.3], gpsStamp: { date: '2026:10:14', time: [0, 17, 0] } }))
    expect(r.utc).toBe(Date.UTC(2026, 9, 14, 0, 15, 0))
  })
  test('offset and a stale gps stamp 3 h apart: no world time', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', offset: '+05:45', gps: [27.7, 85.3], gpsStamp: { date: '2026:10:13', time: [21, 15, 0] } }))
    expect(r.utc).toBeUndefined()
  })
  test('a gps stamp alone is kept only at a real time zone from the camera clock', async () => {
    const off = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', gps: [27.7, 85.3], gpsStamp: { date: '2026:10:14', time: [2, 53, 0] } }))
    expect(off.utc).toBeUndefined() // 3 h 07 min
    const ok = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', gps: [27.7, 85.3], gpsStamp: { date: '2026:10:14', time: [0, 15, 0] } }))
    expect(ok.utc).toBe(Date.UTC(2026, 9, 14, 0, 15, 0)) // 5 h 45 min
  })
  test('a negative offset', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', offset: '-08:00' }))
    expect(r.utc).toBe(Date.UTC(2026, 9, 14, 14, 0, 0))
  })
  test('world time dropped when more than 14 h from the camera clock', async () => {
    const r = await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00', gps: [1, 1], gpsStamp: { date: '2026:10:12', time: [0, 0, 0] } }))
    expect(r.utc).toBeUndefined()
    expect((await readExif(fixtureBlob({ dateTimeOriginal: '2026:10:14 06:00:00' }))).utc).toBeUndefined()
  })
})

describe('correctedTime', () => {
  test('applies per-camera minutes; unknown camera is 0; undated null (UTC fields = wall clock)', () => {
    expect(correctedTime(item('2024-11-05T10:00:00', 'A'), { A: 90 })!.toISOString()).toBe('2024-11-05T11:30:00.000Z')
    expect(correctedTime(item('2024-11-05T10:00:00', null), { A: 90 })!.toISOString()).toBe('2024-11-05T10:00:00.000Z')
    expect(correctedTime(item(null, 'A'), { A: 90 })).toBeNull()
  })
})

describe('timezone independence', () => {
  const orig = process.env.TZ
  afterEach(() => { if (orig === undefined) delete process.env.TZ; else process.env.TZ = orig })
  test.each(['UTC', 'America/New_York', 'Asia/Kathmandu', 'Pacific/Auckland'])('same results under TZ=%s', (tz) => {
    process.env.TZ = tz
    // wall time inside New York's spring-forward gap must not shift
    expect(correctedTime(item('2024-03-10T02:30:00', null), {})!.toISOString()).toBe('2024-03-10T02:30:00.000Z')
    expect(correctedTime(item('2024-03-10T01:30:00', 'A'), { A: 60 })!.toISOString()).toBe('2024-03-10T02:30:00.000Z')
    const g = groupByDay([item('2024-03-10T23:30:00', 'A'), item('2024-11-03T01:30:00', null)], { A: 60 })
    expect(g.map((d) => d.date)).toEqual(['2024-03-11', '2024-11-03'])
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

describe('kindFromPath', () => {
  test('maps extensions onto MediaItem kinds', () => {
    expect(kindFromPath('a/IMG_1.HEIC')).toBe('heic')
    expect(kindFromPath('a/x.heif')).toBe('heic')
    expect(kindFromPath('b.JPEG')).toBe('jpg')
    expect(kindFromPath('b.jpg')).toBe('jpg')
    expect(kindFromPath('c.PNG')).toBe('png')
    expect(kindFromPath('raw/d.dng')).toBe('dng')
  })
})

describe('isVideoPath', () => {
  test('recognises video containers, not photos or AppleDouble files', () => {
    expect(isVideoPath('Day2/IMG_8.MOV')).toBe(true)
    expect(isVideoPath('clip.mp4')).toBe(true)
    expect(isVideoPath('._clip.mp4')).toBe(false)
    expect(isVideoPath('IMG_1.JPG')).toBe(false)
  })
})
