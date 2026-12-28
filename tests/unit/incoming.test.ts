// @vitest-environment happy-dom
// Zips from Google Photos on their way into a trip.
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { copyPhotos, copySummary } from '../../src/platform/copyPhotos'
import { deviceFolder } from '../../src/platform/deviceFolder'
import { nameFromZip, readZips } from '../../src/platform/incoming'
import { scanFolder } from '../../src/platform/scan'
import { createTrip, getPhoto, getTrip, type DeviceTrip } from '../../src/platform/trips'
import { reset } from './idb-maps'
import { makeJpeg } from '../fixtures/make'
import { sidecar, takeout } from '../fixtures/takeout'
import { zipFile, type Entry } from '../fixtures/zip'

let trip: DeviceTrip
beforeEach(async () => { reset(); trip = await createTrip('Nepal') })
const ALBUM = 'Google Photos/Nepal 2024', YEAR = 'Google Photos/Photos from 2024'
const parts = () => { const { one, two } = takeout(); return [zipFile('takeout-20250110T101500Z-1-001.zip', one, { zip64: true }), zipFile('takeout-20250110T101500Z-1-002.zip', two)] }
const names = (z: { photos: { name: string }[] }) => z.photos.map((p) => p.name).sort()

describe('looking into zips', () => {
  it('finds the album and the year, counts what is used, and offers the album\'s name', async () => {
    const z = await readZips(parts())
    expect(z.folders.map((f) => [f.key, f.name, f.photos, f.year])).toEqual([[ALBUM, 'Nepal 2024', 5, false], [YEAR, 'Photos from 2024', 5, true]])
    expect([z.name, z.problems]).toEqual(['Nepal 2024', []])
    const { photos, left } = z.take([ALBUM])
    expect(names({ photos })).toEqual(['Holiday_in_the_mountains_with_everyone_from_hom.jpg', 'lake-edited.jpg', 'sunset.jpg', 'view(1).jpg', 'view.jpg'])
    expect(left).toEqual({ videos: 1, live: 1, edited: 1, twice: 0, others: 1 })
  })
  it('an album and its year together have each photo once; the year alone has them all', async () => {
    const z = await readZips(parts()), both = z.take([ALBUM, YEAR])
    expect([both.photos.length, both.left.twice]).toEqual([5, 5])
    expect(z.take([YEAR]).photos.length).toBe(5)
    expect(z.take([]).photos).toEqual([])
  })
  it('a file whose path is over 1,000 letters is left out, and named', async () => {
    const at = (n: number, end = '.jpg'): Entry => ({ name: `Goa/${'x'.repeat(n - 4 - end.length)}${end}`, data: `${n}` })
    const z = await readZips([zipFile('t.zip', [at(1000), at(1001)])])
    expect([z.folders[0].photos, z.problems]).toEqual([1, [`1 file was left out, as its name is too long: ${'x'.repeat(20)}…${'x'.repeat(8)}.jpg.`]])
    const more = await readZips([zipFile('t.zip', [{ name: 'Goa/a.jpg', data: 'a' }, { name: `${'deep/'.repeat(300)}b.jpg`, data: 'b' }, at(60_000, '.json')])])
    expect([more.folders.map((f) => f.key), more.problems]).toEqual([['Goa'], ['2 files were left out, as their names are too long: b.jpg and 1 more.']])
  })
  it('a thousand of such names take no time', async () => {
    const f = zipFile('t.zip', Array.from({ length: 1000 }, (_, i) => ({ name: `Goa/${i}${'x'.repeat(60_000)}.jpg` }))), t = performance.now()
    expect((await readZips([f])).folders).toEqual([])
    expect(performance.now() - t).toBeLessThan(5000)
  })
  it('matches the JSON files across parts, whatever their order', async () => {
    for (const files of [parts(), parts().reverse()]) {
      const { photos } = (await readZips(files)).take([ALBUM])
      const facts = Object.fromEntries(await Promise.all(photos.map(async (p) => [p.name, (await p.google!())?.utc])))
      expect(Object.values(facts).every(Boolean)).toBe(true)
      expect(facts['view(1).jpg']).toBe(Date.parse('2024-11-06T04:15:00Z'))
      expect(facts['lake-edited.jpg']).toBe(Date.parse('2024-11-07T04:15:00Z'))
    }
  })
  it('knows the album from its year also when the part with metadata.json is not there', async () => {
    expect((await readZips([parts()[1]])).folders.map((f) => [f.name, f.photos, f.year])).toEqual([['Nepal 2024', 4, false], ['Photos from 2024', 5, true]])
  })
  it('an album whose name reads like a year is told by its metadata.json', async () => {
    const z = await readZips([zipFile('t.zip', [{ name: 'Takeout/G/Summer in Goa 2024/metadata.json', data: '{}' }, { name: 'Takeout/G/Summer in Goa 2024/a.jpg', data: 'a' }, { name: 'Takeout/G/Photos from 2024/a.jpg', data: 'a' }])])
    expect(z.folders.map((f) => [f.name, f.year])).toEqual([['Summer in Goa 2024', false], ['Photos from 2024', true]])
  })
  it('an album downloaded from the site has no folders and no JSON', async () => {
    const z = await readZips([zipFile('Goa trip-20250110T101500Z-001.zip', [{ name: 'a.jpg', data: makeJpeg({}) }, { name: 'b.HEIC', data: 'x' }, { name: 'b.MOV', data: 'x' }, { name: 'IMG_1.jpg', data: '1' }, { name: 'IMG_1-edited.jpg', data: '22' }])])
    expect([z.name, z.folders.length]).toEqual(['Goa trip', 1])
    expect(z.take([z.folders[0].key]).left).toMatchObject({ live: 1, edited: 1, videos: 0 })
  })
  it.each([
    ['Goa-20241105T101500Z-1-001.zip', 'Goa'], ['Goa_trip-001.zip', 'Goa trip'], ['Goa.zip', 'Goa'], ['Goa (1).zip', 'Goa'], ['Goa 2024-002.zip', 'Goa 2024'],
    ['takeout-20241105T101500Z-001.zip', null], ['Photos-3-001.zip', null], ['Photos-001 (2).zip', null], ['20241105.zip', null], ['.zip', null],
  ])('%s is of %s', (name, of) => expect(nameFromZip(name)).toBe(of))
  it('says which zip cannot be used and why, and goes on with the others', async () => {
    const good = zipFile('good.zip', [{ name: 'a.jpg', data: 'a' }])
    const z = await readZips([good, zipFile('locked.zip', [{ name: 'a.jpg', data: 'a', says: { flags: 1 } }]), new File(['PK\x03\x04 and no more'], 'half.zip'), new File([Uint8Array.from([0x1f, 0x8b, 8, 0, 0])], 'takeout.tgz')])
    expect(z.folders.map((f) => f.photos)).toEqual([1])
    expect(z.problems).toEqual([
      'locked.zip was left out: it is locked with a password.',
      'half.zip was left out: it is damaged, or was not downloaded completely.',
      'takeout.tgz was left out: it is a .tgz file, which this app cannot open: ask for .zip, or unpack it and open the folder.',
    ])
  })
  it('names a part that is missing', async () => {
    const zip = (n: string) => zipFile(n, [{ name: 'a.jpg', data: 'a' }])
    expect((await readZips([zip('Goa-001.zip'), zip('Goa-003.zip'), zip('Rome-001.zip')])).problems).toEqual(['Of "Goa" part 2 seems to be missing.'])
    expect((await readZips([zip('Goa-20250110T101500Z-004.zip')])).problems).toEqual(['Of "Goa-20250110T101500Z" parts 1, 2, 3 seem to be missing.'])
    // A number that need not be a part's.
    expect((await readZips([zip('Trip-105.zip')])).problems).toEqual([])
    expect((await readZips([zip('Trip-105.zip'), zip('Trip-107.zip')])).problems).toEqual([])
  })
  it('takes an album that starts with a dot, and says how many hidden photos it left out', async () => {
    const z = await readZips([zipFile('a.zip', [{ name: '...and then Goa/a.jpg', data: 'a' }, { name: 'Goa/.trashed-17-b.jpg', data: 'b' }, { name: '.thumbnails/c.jpg', data: 'c' }, { name: '.DS_Store', data: 'd' }])])
    expect(z.folders.map((f) => [f.name, f.photos])).toEqual([['...and then Goa', 1]])
    expect(z.problems).toEqual(['2 photos in hidden folders, such as a trash folder, were left out.'])
    expect(z.take([z.folders[0].key]).left.others).toBe(0)
  })
  it('leaves out what a Mac adds, hidden files and folders', async () => {
    const z = await readZips([zipFile('a.zip', [{ name: 'x/a.jpg', data: 'a' }, { name: '__MACOSX/x/._a.jpg', data: 'b' }, { name: '.trash/c.jpg', data: 'c' }, { name: 'x/' }])])
    expect(z.folders.map((f) => [f.name, f.photos])).toEqual([['x', 1]])
  })
  it('takes loose photos and JSON files dropped together', async () => {
    const z = await readZips([new File(['x'], 'a.jpg', { type: 'image/jpeg' }), new File([sidecar('a.jpg', '2024-11-05T04:15:00')], 'a.jpg.json')])
    expect(await z.take(['']).photos[0].google!()).toEqual({ utc: Date.parse('2024-11-05T04:15:00Z') })
  })
})

describe('copying them into a trip', () => {
  const copy = async (files: File[], keys?: string[]) => { const z = await readZips(files), { photos, left } = z.take(keys ?? z.folders.map((f) => f.key)); return copyPhotos((await getTrip(trip.id))!, photos, { left }) }
  it('keeps the photos whole with what Google says, and nothing else; the trip reads the same later', async () => {
    const r = await copy(parts(), [ALBUM])
    expect(copySummary(r)).toBe('5 photos added. Of 1 photo edited in Google Photos the edited copy is used. 1 video left out. The moving part of a live photo was left out. 1 other file left out.')
    expect(new Uint8Array(await (await getPhoto(trip.id, 'view.jpg'))!.arrayBuffer())).toEqual(makeJpeg({ make: 'Shot 2' }))
    const { items } = await scanFolder(deviceFolder(trip))
    expect(items.find((i) => i.id === 'sunset.jpg')).toMatchObject({ takenAt: null, google: { utc: Date.parse('2024-11-05T18:30:00Z') }, gps: [27.7172, 85.324], alt: 1300 })
    expect(items.every((i) => i.google && i.gps && !i.standIn)).toBe(true)
  })
  it('says that a photo of two folders is used once', async () => {
    expect(copySummary(await copy(parts()))).toContain('5 photos added. 5 photos came more than once, and are used once. Of 1 photo')
  })
  it('a part chosen later gives the photos there their dates', async () => {
    const [one, two] = parts()
    await copy([two], [ALBUM])
    expect((await getTrip(trip.id))!.photos.some((p) => p.google)).toBe(false)
    const r = await copy([one, two], [ALBUM])
    expect([r.added, r.same, r.told!.length]).toEqual([['sunset.jpg'], 4, 4])
    expect(copySummary(r)).toContain('4 of them now have their dates or places from Google Photos.')
    expect((await getTrip(trip.id))!.photos.every((p) => p.google)).toBe(true)
    expect((await copy([one, two], [ALBUM])).told).toBeUndefined()
  })
  it('says nothing came of a JSON file where the photo itself had its date and place', async () => {
    const own = makeJpeg({ dateTimeOriginal: '2024:11:05 10:00:00', gps: [27.7, 85.3] })
    const file = zipFile('t.zip', [{ name: 'a.jpg', data: own }, { name: 'a.jpg.json', data: sidecar('a.jpg', '2024-11-05T04:15:00', [1, 2]) }])
    await copy([zipFile('t.zip', [{ name: 'a.jpg', data: own }])])
    const r = await copy([file])
    expect([r.same, r.told]).toEqual([1, undefined])
  })
  it('a trip cut short remembers that it came in a zip', async () => {
    const stop = new AbortController(), z = await readZips(parts()), { photos, left } = z.take([ALBUM])
    await copyPhotos((await getTrip(trip.id))!, photos, { left, signal: stop.signal, onProgress: (n) => { if (n === 2) stop.abort() } })
    expect((await getTrip(trip.id))!.incomplete).toBeUndefined() // stopped by hand
    await copyPhotos((await getTrip(trip.id))!, photos, { left, onProgress: (n) => { if (n === 3) throw new Error('gone') } }).catch(() => {})
    expect((await getTrip(trip.id))!.incomplete).toEqual({ chosen: expect.any(Number), zip: true })
  })
  it('a photo the zip lies about is named, and the others are kept', async () => {
    const bad: Entry = { name: 'bad.jpg', data: new Uint8Array(200_000), deflate: true, says: { size: 10 } }
    const r = await copy([zipFile('a.zip', [bad, { name: 'ok.jpg', data: 'ok' }])])
    expect([r.added, r.failed]).toEqual([['ok.jpg'], [{ name: 'bad.jpg', why: 'it is damaged, or was not downloaded completely' }]])
  })
})
