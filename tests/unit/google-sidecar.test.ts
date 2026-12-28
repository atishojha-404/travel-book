// Google Takeout's JSON files: what they say, and whose they are.
import { describe, expect, test } from 'vitest'
import { agrees, factsOf, type Claim } from '../../src/core/google/evidence'
import { folderOf, readSidecar } from '../../src/core/google/sidecar'
import { sortGoogle as sortFound, type Found } from '../../src/core/google/sort'

/** The same by paths; photos of one size hold the same. */
function sortGoogle(photos: { path: string; size: number }[], jsons: string[], videos: string[], google = false) {
  const plain = (path: string): Found => ({ path, size: 1 })
  const s = sortFound(photos.map((p): Found => ({ ...p, content: 1 })), jsons.map(plain), videos.map(plain), { google })
  return {
    jsonOf: new Map([...s.claims].map(([p, m]) => [p.path, m.map(({ json, row, ...rest }) => ({ ...rest, json: json.path, ...(row ? { row: row.map((r) => r.path) } : {}) }))])),
    insteadOf: new Map([...s.standIns()].map(([p, { by }]) => [p.path, by.path])), live: new Set([...s.live].map((v) => v.path)), years: s.years,
  }
}

const json = (o: object) => JSON.stringify(o)
const at = (s: string) => ({ timestamp: String(Date.parse(`${s}Z`) / 1000), formatted: 'whatever' })
const F = 'Takeout/Google Photos/Goa/'

describe('readSidecar', () => {
  test('the time in world time and the place', () => {
    expect(readSidecar(json({ title: 'a.jpg', photoTakenTime: at('2024-11-05T04:15:00'), creationTime: at('2024-12-01T00:00:00'), geoData: { latitude: 15.5, longitude: 73.8, altitude: 12.5 } })))
      .toEqual({ title: 'a.jpg', facts: { utc: Date.parse('2024-11-05T04:15:00Z'), gps: [15.5, 73.8], alt: 12.5 } })
  })
  test('a time that is also the upload says so', () => {
    expect(readSidecar(json({ photoTakenTime: at('2024-11-05T04:15:00'), creationTime: at('2024-11-05T04:16:10') }))?.facts.uploaded).toBe(true)
  })
  test('0, 0 is no place, and then the one in the photo is used', () => {
    const zero = { latitude: 0, longitude: 0, altitude: 0 }
    expect(readSidecar(json({ geoData: zero, geoDataExif: zero }))!.facts).toEqual({})
    expect(readSidecar(json({ geoData: zero, geoDataExif: { latitude: 1, longitude: 2, altitude: 0 } }))!.facts).toEqual({ gps: [1, 2] })
  })
  test.each(['', '{', 'null', '[]', '5', '"x"', json({ title: 'Goa', date: at('2024-11-05T00:00:00') }), '<html>'])('not one: %s', (t) => expect(readSidecar(t)).toBeNull())
  test.each([{ timestamp: '0' }, { timestamp: 'x' }, { timestamp: '99999999999999' }, { timestamp: '-9999999999' }, {}, null, 'x', { timestamp: null }])('no time in %j', (photoTakenTime) => {
    expect(readSidecar(json({ photoTakenTime }))!.facts).toEqual({})
  })
  test.each([{ latitude: 91, longitude: 0 }, { latitude: '1', longitude: '2' }, { latitude: 1 }, null, 'x'])('no place in %j', (geoData) => {
    expect(readSidecar(json({ geoData }))!.facts).toEqual({})
  })
  test('a time before 1970, and a byte order mark', () => {
    expect(readSidecar('\uFEFF' + json({ photoTakenTime: at('1965-06-01T00:00:00') }))!.facts.utc).toBeLessThan(0)
  })
})

const jsonOf = (photo: string, ...jsons: string[]) => sortGoogle([{ path: F + photo, size: 1 }], jsons.map((j) => F + j), []).jsonOf.get(F + photo)?.map((m) => m.json.slice(F.length)) ?? []

describe('whose a JSON file is', () => {
  const LONG = 'Screenshot_2024-11-05-10-23-45-123_com.google.android' // 53 characters
  test.each<[string, string]>([
    ['IMG_1.jpg', 'IMG_1.jpg.json'], ['IMG_1.jpg', 'IMG_1.jpg.supplemental-metadata.json'], ['IMG_1.jpg', 'IMG_1.jpg.supplemental-meta.json'], ['IMG_1.jpg', 'IMG_1.jpg.s.json'], ['IMG_1.jpg', 'IMG_1.jpg..json'],
    ['IMG_1.jpg', 'IMG_1.json'], ['IMG_1.HEIC', 'IMG_1.HEIC.supplemental-metadata.json'], ['IMG_1.JPG', 'img_1.jpg.JSON'],
    ['IMG_1(1).jpg', 'IMG_1.jpg(1).json'], ['IMG_1(1).jpg', 'IMG_1.jpg.supplemental-metadata(1).json'], ['IMG_1(2).jpg', 'IMG_1(2).jpg.json'], ['IMG_1(2).jpg', 'IMG_1(2).jpg.supplemental-metadata.json'], ['IMG_1(1).jpg', 'IMG_1.jpg.suppl(1).json'],
    [`${LONG}.jpg`, `${LONG.slice(0, 46)}.json`], [`${LONG.slice(0, 47)}.jpg`, `${LONG.slice(0, 46)}.json`], [`${LONG.slice(0, 47)}(1).jpg`, `${LONG.slice(0, 46)}(1).json`],
    ['cafe\u0301.jpg', 'caf\u00e9.jpg.json'],
  ])('%s has %s', (photo, name) => expect(jsonOf(photo, name)).toEqual([name]))
  test.each<[string, string]>([
    ['IMG_1.jpg', 'IMG_1.jpg(1).json'], ['IMG_1.jpg', 'IMG_10.jpg.json'], ['IMG_10.jpg', 'IMG_1.jpg.json'], ['IMG_1(1).jpg', 'IMG_1.jpg.json'], ['IMG_1.jpg', 'metadata.json'],
    ['IMG_12345678.jpg', 'IMG_1234.json'], ['IMG_1.jpg', 'IMG_1.jpg.other.json'],
  ])('%s has not %s', (photo, name) => expect(jsonOf(photo, name)).toEqual([]))
  test('the exact one comes first', () => {
    expect(jsonOf('IMG_1(1).jpg', 'IMG_1(1).jpg.json', 'IMG_1(1).json', 'IMG_1.jpg.supplemental-metadata(1).json')[0]).toBe('IMG_1.jpg.supplemental-metadata(1).json')
  })
  test('only in the same folder, but parts of a download are one, in any language', () => {
    const photo = { path: 'part 2/Takeout/Google Fotos/Fotos von 2024/a.jpg', size: 1 }
    const find = (j: string) => sortGoogle([photo], [j], []).jsonOf.size
    expect(find('part 1/Takeout/Google Fotos/Fotos von 2024/a.jpg.json')).toBe(1)
    expect(find('Takeout/Google Fotos/Fotos von 2024/a.jpg.json')).toBe(1)
    expect(find('part 1/Takeout/Google Fotos/Goa/a.jpg.json')).toBe(0)
    expect([folderOf('a.jpg'), folderOf('x/Takeout/G/a.jpg'), folderOf('Goa/a.jpg')]).toEqual(['', 'G', 'Goa'])
  })
  test('a cut name counts only when the title agrees', async () => {
    const photo = `${LONG.slice(0, 47)}.jpg`, cut = `${LONG.slice(0, 46)}.json`
    const facts = (title: string) => factsOf(sortGoogle([{ path: photo, size: 1 }], [cut], []).jsonOf.get(photo)!, async () => json({ title, photoTakenTime: at('2024-11-05T04:15:00') }))
    expect(await facts(`${LONG}.apps.maps.jpg`)).toMatchObject({ utc: expect.any(Number) })
    expect(await facts('Screenshot_2024-11-05-10-23-45-123_com.google.chrome.jpg')).toBeNull()
  })
  test('a broken one is passed over for the next', async () => {
    const m = ['a', 'b', 'c'].map((json): Claim<string> => ({ json, of: 'IMG_1.jpg', whole: true, near: 0, mine: true }))
    expect(await factsOf(m, async (p) => { if (p === 'a') throw new Error('gone'); return p === 'b' ? '{' : json({ geoData: { latitude: 1, longitude: 2 } }) })).toEqual({ gps: [1, 2] })
    expect(await factsOf(m, async () => null)).toBeNull()
  })
  test('titles are compared without what file names cannot hold', () => {
    expect(agrees("Tom & Mia's.jpg", 'Tom _ Mia_s.jpg')).toBe(5)
    expect(agrees('IMG_1.jpg', 'IMG_1(1).jpg', true)).toBe(4)
    expect(agrees('IMG_1.jpg', 'IMG_1(1).jpg')).toBe(0)
    expect(agrees('IMG_12.jpg', 'IMG_1.jpg')).toBe(0)
  })
})

describe('photos that came twice, and live photos', () => {
  const sort = (photos: string[], jsons: string[] = [], videos: string[] = [], google = false) => sortGoogle(photos.map((path) => ({ path, size: 5 })), jsons, videos, google)
  test('the edited copy stands in for the original, and has its JSON', () => {
    const s = sort(['IMG_1.jpg', 'IMG_1-edited.jpg', 'IMG_2(1).HEIC', 'IMG_2-bearbeitet(1).jpg'], ['IMG_1.jpg.json', 'IMG_2.HEIC(1).json'])
    expect([...s.insteadOf]).toEqual([['IMG_1.jpg', 'IMG_1-edited.jpg'], ['IMG_2(1).HEIC', 'IMG_2-bearbeitet(1).jpg']])
    expect(s.jsonOf.get('IMG_1-edited.jpg')).toEqual([{ json: 'IMG_1.jpg.json', of: 'IMG_1.jpg', whole: true, near: 0, mine: false }])
  })
  test('only a word of Google\'s tells an edited copy; a collage has a JSON of its own', () => {
    expect(sort(['IMG_1.jpg', 'IMG_1-muutettu.jpg'], ['IMG_1.jpg.json']).insteadOf.size).toBe(0)
    expect(sort(['IMG_1.jpg', 'IMG_1-edited.jpg'], ['IMG_1.jpg.json', 'IMG_1-edited.jpg.json']).insteadOf.size).toBe(0)
    expect(sort(['IMG_1.jpg', 'IMG_1-COLLAGE.jpg'], ['IMG_1.jpg.json', 'IMG_1-COLLAGE.jpg.json']).insteadOf.size).toBe(0)
  })
  test('in a folder that says nothing of Google, names alone mean nothing', () => {
    expect(sort(['IMG_1.jpg', 'IMG_1-edited.jpg'], [], ['IMG_1.MOV'])).toMatchObject({ insteadOf: new Map(), live: new Set() })
    expect(sort(['IMG_1.jpg', 'IMG_1-edited.jpg'], ['other.jpg.json']).insteadOf.size).toBe(0)
    expect(sort(['IMG_1.jpg', 'IMG_1-edited.jpg'], [], [], true).insteadOf.size).toBe(1)
    expect(sort(['IMG_1.jpg', 'IMG_1-beach.jpg'], [], [], true).insteadOf.size).toBe(0)
  })
  test('a live photo\'s video has no JSON of its own', () => {
    const jsons = ['IMG_1.HEIC.supplemental-metadata.json', 'IMG_2.HEIC.json', 'IMG_2.MP4.json']
    expect([...sort(['IMG_1.HEIC', 'IMG_2.HEIC'], jsons, ['IMG_1.MP4', 'IMG_2.MP4', 'IMG_3.MP4']).live]).toEqual(['IMG_1.MP4'])
  })
  test('one photo in an album and in its year counts once, in the album', () => {
    const y = 'Takeout/Google Photos/Photos from 2024/', a = 'Takeout/Google Photos/Goa 2024/'
    const s = sort([y + 'a.jpg', a + 'a.jpg', y + 'b.jpg'], [y + 'a.jpg.json', a + 'a.jpg.json', y + 'b.jpg.json', a + 'metadata.json'])
    expect([...s.years]).toEqual(['Google Photos/Photos from 2024'])
    expect([...s.insteadOf]).toEqual([[y + 'a.jpg', a + 'a.jpg']])
  })
  test('the original in the year is not used beside the edited copy in the album', () => {
    const y = 'Takeout/G/Photos from 2024/', a = 'Takeout/G/Goa/'
    const s = sort([y + 'a.jpg', a + 'a.jpg', a + 'a-edited.jpg'], [y + 'a.jpg.json', a + 'a.jpg.json'])
    expect(Object.fromEntries(s.insteadOf)).toEqual({ [a + 'a.jpg']: a + 'a-edited.jpg', [y + 'a.jpg']: a + 'a.jpg' }) // and so by its edited copy
  })
  test('photos of one name and size in folders not from Google are left alone', () => {
    expect(sort(['x/a.jpg', 'y/a.jpg'], ['x/other.jpg.json']).insteadOf.size).toBe(0)
  })
})
