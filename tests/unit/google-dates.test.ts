// Dates from Google Photos: world time told as the clock where the photo was taken.
import { describe, expect, test } from 'vitest'
import { correctedTime, dayOf, type MediaItem } from '../../src/core/media'
import { localTimes } from '../../src/core/google/localTime'
import { offsetIn, zoneAt } from '../../src/core/google/zones'
import { offered, stoodInFor } from '../../src/core/google/standIns'
import { newBook, type PhotoRef } from '../../src/core/model'
import { datedItems, setPhotoDays } from '../../src/core/photoDates'

const LAST = '2026-12-24', KATHMANDU: [number, number] = [27.7, 85.32], GOA: [number, number] = [15.5, 73.83]
const utc = (s: string) => Date.parse(`${s}Z`)
const item = (relPath: string, extra: Partial<MediaItem> = {}): MediaItem => ({
  id: relPath, relPath, size: 1000, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: 1600, height: 1200, ...extra,
})
const g = (relPath: string, at: string, extra: Partial<MediaItem> = {}) => item(relPath, { google: { utc: utc(at) }, ...extra })
const dates = (items: MediaItem[], photos: PhotoRef[] = [], picks: string[] = [], offsets = {}) => datedItems(items, { photos, picks, cameraOffsetsMin: offsets }, LAST)
const local = (items: MediaItem[], i: MediaItem, home = 'UTC', offsets = {}) => {
  const { day, time } = localTimes(items, offsets, () => null, home)(i as MediaItem & { google: { utc: number } })
  return `${day} ${time}`
}

describe('the zone of a place', () => {
  test.each<[string, number, number, number, number]>([ // hours ahead in January and July
    ['Kathmandu', 27.7, 85.3, 5.75, 5.75], ['Delhi', 28.6, 77.2, 5.5, 5.5], ['Beijing', 39.9, 116.4, 8, 8], ['Lhasa', 29.7, 91.1, 8, 8],
    ['Barcelona', 41.4, 2.2, 1, 2], ['Lisbon', 38.7, -9.1, 0, 1], ['Denver', 39.7, -105, -7, -6], ['Phoenix', 33.4, -112.1, -7, -7],
    ['Cusco', -13.5, -72, -5, -5], ['Sydney', -33.9, 151.2, 11, 10], ['Reykjavik', 64.1, -21.9, 0, 0], ['Suva', -18.1, 178.4, 12, 12], ['Apia, over the date line', -13.8, -171.8, 13, 13],
  ])('%s', (_n, lat, lon, winter, summer) => {
    const zone = zoneAt(lat, lon)!
    expect([offsetIn(zone, utc('2024-01-15T12:00:00')) / 60, offsetIn(zone, utc('2024-07-15T12:00:00')) / 60]).toEqual([winter, summer])
  })
})

describe('the local day of a photo Google dates', () => {
  test('by its place', () => {
    const i = g('a.jpg', '2024-11-05T19:30:00', { gps: KATHMANDU })
    expect(local([i], i)).toBe('2024-11-06 01:15:00')
  })
  test('by the photo nearest in time that knows its clock and world time', () => {
    const items = [
      item('n.jpg', { takenAt: '2024-11-05T10:00:00', utc: utc('2024-11-05T04:15:00') }), // +5:45
      item('t.jpg', { takenAt: '2024-11-09T10:00:00', utc: utc('2024-11-09T03:00:00') }), // +7
    ]
    const early = g('x.jpg', '2024-11-05T18:30:00'), late = g('y.jpg', '2024-11-09T17:30:00'), before = g('w.jpg', '2024-11-01T18:30:00')
    expect([early, late, before].map((i) => local(items, i))).toEqual(['2024-11-06 00:15:00', '2024-11-10 00:30:00', '2024-11-02 00:15:00'])
  })
  test('by a photo with a clock and a place, or one Google dates and places', () => {
    const x = g('x.jpg', '2024-11-05T19:00:00')
    expect(local([item('a.jpg', { takenAt: '2024-11-05T10:00:00', gps: GOA })], x)).toBe('2024-11-06 00:30:00')
    expect(local([g('b.jpg', '2024-11-05T10:00:00', { gps: GOA })], x)).toBe('2024-11-06 00:30:00')
  })
  test('a camera whose clock was wrong tells nothing', () => {
    const cam = item('a.jpg', { takenAt: '2024-11-05T10:00:00', utc: utc('2024-11-05T04:15:00'), camera: 'C' })
    expect(local([cam], g('x.jpg', '2024-11-05T19:00:00'), 'UTC', { C: 120 })).toBe('2024-11-05 19:00:00')
  })
  test('by this device when nothing tells', () => {
    expect(local([], g('x.jpg', '2024-11-05T19:00:00'), 'Asia/Kolkata')).toBe('2024-11-06 00:30:00')
    expect(local([], g('x.jpg', '2024-07-05T03:00:00'), 'America/New_York')).toBe('2024-07-04 23:00:00')
  })
  test('by the time in its name, before its place; but a Pixel name is in world time', () => {
    const [a, b, c] = dates([
      g('IMG_20241106_011500-edited.jpg', '2024-11-05T19:30:00', { gps: GOA }), // +5:45 by the name
      g('PXL_20241105_193000123.jpg', '2024-11-05T19:30:00', { gps: KATHMANDU }),
      g('IMG_20241105_102300-edited.jpg', '2024-11-05T19:30:00', { gps: KATHMANDU }), // no zone fits
    ])
    expect([a, b, c].map((i) => `${i.dated!.day} ${i.dated!.time}`)).toEqual(['2024-11-06 01:15:00', '2024-11-06 01:15:00', '2024-11-06 01:15:00'])
  })
})

describe('which date a photo gets', () => {
  const cam = item('IMG_0001.JPG', { takenAt: '2024-11-05T09:00:00', gps: KATHMANDU }), end = item('IMG_0009.JPG', { takenAt: '2024-11-08T09:00:00', gps: KATHMANDU })
  test("Google's counts by itself, inside the trip or not, and says where it is from", () => {
    const out = dates([cam, end, g('a.jpg', '2024-11-06T04:15:00'), g('b.jpg', '2024-11-20T04:15:00')])
    expect(out[2]).toMatchObject({ takenAt: null, utc: utc('2024-11-06T04:15:00'), nameDay: '2024-11-06', dayFrom: 'google', nameCounts: true, dated: { day: '2024-11-06', time: '10:00:00', from: 'google' } })
    expect(dayOf(out[3], {})).toBe('2024-11-20')
  })
  test('one that may only be the upload is a guess, and the name goes first', () => {
    const up = (n: string, at: string) => item(n, { google: { utc: utc(at), uploaded: true } })
    const out = dates([cam, end, up('a.jpg', '2024-11-06T04:15:00'), up('b.jpg', '2024-11-20T04:15:00'), up('IMG-20241107-WA0001.jpg', '2024-11-20T04:15:00')])
    expect(out.slice(2).map((i) => [i.dated?.day ?? null, i.dated?.from ?? null, i.nameDay])).toEqual([
      ['2024-11-06', 'google', '2024-11-06'], [null, null, '2024-11-20'], ['2024-11-07', 'name', '2024-11-07'],
    ])
    expect(out[3].utc).toBeUndefined()
  })
  test("the photo's own date, a day set by hand and a camera's name go before it; another name does not", () => {
    const own = item('o.jpg', { takenAt: '2024-11-05T12:00:00', google: { utc: utc('2024-12-01T00:00:00') } })
    const hand = g('h.jpg', '2024-11-06T04:15:00'), camera = g('IMG_20241107_080000.jpg', '2024-11-06T04:15:00'), chat = g('IMG-20241107-WA0001.jpg', '2024-11-06T04:15:00')
    const ref = (i: MediaItem, setDay: string): PhotoRef => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: null, setDay })
    const out = dates([cam, own, hand, camera, chat], [ref(hand, '2024-11-08')])
    expect(out.slice(1).map((i) => [dayOf(i, {}), i.dated?.from ?? null])).toEqual([['2024-11-05', null], ['2024-11-08', 'hand'], ['2024-11-07', 'name'], ['2024-11-06', 'google']])
    expect(out[2].utc).toBeUndefined()
  })
  test('a clock in the name further off than any zone is not of that photo', () => {
    const at = '2024-11-05T04:15:00', i = g('x.jpg', at) as MediaItem & { google: { utc: number } }
    const told = (time: string, day = '2024-11-05') => { const l = localTimes([i], {}, () => ({ day, time }), 'UTC')(i); return `${l.day} ${l.time}` }
    expect(told('18:15:00')).toBe('2024-11-05 18:15:00') // 14 hours ahead
    expect(told('18:30:00')).toBe('2024-11-05 04:15:00')
    expect(told('16:15:00', '2024-11-04')).toBe('2024-11-04 16:15:00') // 12 behind
    expect(told('16:00:00', '2024-11-04')).toBe('2024-11-05 04:15:00')
  })
  test("a camera clock's correction does not move it", () => {
    const i = dates([g('a.jpg', '2024-11-05T04:15:00', { camera: 'C', gps: KATHMANDU })], [], [], { C: 600 })[0]
    expect(correctedTime(i, { C: 600 })?.toISOString()).toBe('2024-11-05T10:00:00.000Z')
  })
  test('dating what is dated already gives the same', () => {
    const once = dates([cam, g('a.jpg', '2024-11-06T04:15:00')])
    expect(dates(once)).toEqual(once)
  })
  test('a time after tomorrow is none', () => {
    expect(dates([g('a.jpg', '2030-01-01T00:00:00')])[0].dated).toBeUndefined()
  })
  test('a date taken away stays away, which has to be noted', () => {
    const a = g('a.jpg', '2024-11-06T04:15:00')
    const book = { ...newBook('T', ''), photos: [{ id: a.id, relPath: a.relPath, size: 1000, takenAt: null }], picks: [a.id] }
    const off = setPhotoDays(new Map([[a.id, null]]), new Set([a.id]))(book)
    expect(off.photos[0].setDay).toBeNull()
    expect(dates([cam, a], off.photos)[1]).toMatchObject({ nameDay: '2024-11-06' })
    expect(dates([cam, a], off.photos)[1].dated).toBeUndefined()
  })
  test('ten thousand photos are dated quickly', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => (i % 2 ? g(`p${i}.jpg`, '2024-11-05T04:15:00') : item(`c${i}.jpg`, { takenAt: '2024-11-05T10:00:00', gps: [20 + (i % 900) / 100, 80] })))
    const t = performance.now()
    dates(many)
    expect(performance.now() - t).toBeLessThan(3000)
  })
})

test('a photo another stands in for is offered only when it is picked', () => {
  const all = [item('a.jpg', { standIn: 'a-edited.jpg' }), item('a-edited.jpg'), item('b.jpg')]
  expect(offered(all, []).map((i) => i.id)).toEqual(['a-edited.jpg', 'b.jpg'])
  expect(stoodInFor(all, []).map((i) => i.id)).toEqual(['a.jpg'])
  expect(offered(all, ['a.jpg'])).toEqual(all)
  expect(stoodInFor(all, ['a.jpg'])).toEqual([])
  const plain = all.slice(1)
  expect(offered(plain, [])).toBe(plain)
})
