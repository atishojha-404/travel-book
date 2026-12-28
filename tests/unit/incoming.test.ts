// @vitest-environment happy-dom
// Zips from Google Photos on their way into a trip.
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { copyPhotos, copySummary } from '../../src/platform/copyPhotos'
import { deviceFolder } from '../../src/platform/deviceFolder'
import { fromFile, nameFromZip, readZips, usable } from '../../src/platform/incoming'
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
    expect(left).toEqual({ videos: 1, live: 1, edited: 1, twice: 0, pictures: 1, zips: 0, others: 1, names: { videos: ['film.MP4'], pictures: ['joke.webp'], zips: [], others: [] } })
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
  const copy = async (files: File[], keys?: string[]) => { const kept = (await getTrip(trip.id))!, z = await readZips(files, { trip: kept }), taken = z.take(keys ?? z.folders.map((f) => f.key)); return copyPhotos(kept, taken.photos, { left: taken.left, taken }) }
  it('keeps the photos whole with what Google says, and nothing else; the trip reads the same later', async () => {
    const r = await copy(parts(), [ALBUM])
    expect(copySummary(r)).toBe('5 photos added. Of 1 photo edited in Google Photos the edited copy is used. 1 video left out: film.MP4. 1 picture of a kind the app cannot use left out: joke.webp. The moving part of a live photo was left out. 1 other file left out.')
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
    const stop = new AbortController(), z = await readZips(parts()), taken = z.take([ALBUM]), { photos, left } = taken
    await copyPhotos((await getTrip(trip.id))!, photos, { left, taken, signal: stop.signal, onProgress: (n) => { if (n === 2) stop.abort() } })
    expect((await getTrip(trip.id))!.incomplete).toBeUndefined() // stopped by hand
    await copyPhotos((await getTrip(trip.id))!, photos, { left, taken, onProgress: (n) => { if (n === 3) throw new Error('gone') } }).catch(() => {})
    expect((await getTrip(trip.id))!.incomplete).toEqual({ chosen: expect.any(Number), zip: true, due: expect.any(Array) })
  })
  it('a photo the zip lies about is named, and the others are kept', async () => {
    const bad: Entry = { name: 'bad.jpg', data: new Uint8Array(200_000), deflate: true, says: { size: 10 } }
    const r = await copy([zipFile('a.zip', [bad, { name: 'ok.jpg', data: 'ok' }])])
    expect([r.added, r.failed]).toEqual([['ok.jpg'], [{ name: 'bad.jpg', why: 'it is damaged, or was not downloaded completely' }]])
  })
})

const P1 = 'takeout-20250110T101500Z-1-001.zip', P2 = 'takeout-20250110T101500Z-1-002.zip', P3 = 'takeout-20250110T101500Z-1-003.zip', GOA = 'Takeout/Google Photos/Goa/'
const NOV = '2024-11-05T04:15:00'
const add = async (...files: File[]) => {
  const kept = (await getTrip(trip.id))!, z = await readZips(files, { trip: kept }), taken = z.take(z.folders.map((f) => f.key))
  return { z, taken, r: await copyPhotos(kept, taken.photos, { left: taken.left, taken }) }
}
const record = async () => Object.fromEntries((await getTrip(trip.id))!.photos.map((p) => [p.relPath, p]))

describe('a part that comes later by itself', () => {
  it('dates the photos of its own download that are here, also when it has nothing but JSON files', async () => {
    await add(zipFile(P1, [{ name: `${GOA}a.jpg`, data: 'a' }, { name: `${GOA}b.jpg`, data: 'bb' }]))
    const { z, r } = await add(zipFile(P2, [{ name: `${GOA}a.jpg.json`, data: sidecar('a.jpg', NOV, [27.7, 85.3]) }, { name: `${GOA}c.jpg.json`, data: sidecar('c.jpg', NOV) }]))
    expect([z.folders, z.problems, r.added, r.told]).toEqual([[], [], [], ['a.jpg']])
    expect((await record())['a.jpg'].google).toEqual({ utc: Date.parse(`${NOV}Z`), gps: [27.7, 85.3], alt: 1300 })
    expect((await record())['b.jpg'].google).toBeUndefined()
    expect(copySummary(r)).toBe('1 photo of this trip now has its date or place from Google Photos.')
    expect((await getTrip(trip.id))!.zips).toEqual([P1, P2])
  })
  it('but not those of another download, nor ones chosen by themselves', async () => {
    await add(zipFile(P1, [{ name: `${GOA}a.jpg`, data: 'a' }]))
    await copyPhotos((await getTrip(trip.id))!, [new File(['b'], 'b.jpg')])
    const { r } = await add(zipFile('takeout-20250203T101500Z-1-001.zip', ['a', 'b'].map((n) => ({ name: `${GOA}${n}.jpg.json`, data: sidecar(`${n}.jpg`, NOV) }))))
    expect(r.told).toBeUndefined()
  })
  it('that says only what the photos know themselves is not told as a failure', async () => {
    const own = makeJpeg({ dateTimeOriginal: '2024:11:05 10:00:00' })
    await add(zipFile(P1, [{ name: `${GOA}a.jpg`, data: own }]))
    const { r } = await add(zipFile(P2, [{ name: `${GOA}a.jpg.json`, data: sidecar('a.jpg', NOV) }]))
    expect([r.told, r.known]).toEqual([undefined, 1])
    expect(copySummary(r)).toBe('Nothing new: 1 photo of this trip already had the dates or places it gives.')
  })
  it('never replaces what is known', async () => {
    await add(zipFile('a.zip', [{ name: 'a.jpg', data: 'a' }, { name: 'a.jpg.json', data: sidecar('a.jpg', NOV) }]))
    const { r } = await add(zipFile('b.zip', [{ name: 'a.jpg.json', data: sidecar('a.jpg', '2020-01-01T00:00:00') }]))
    expect([r.told, (await record())['a.jpg'].google!.utc]).toEqual([undefined, Date.parse(`${NOV}Z`)])
  })
  it('with only JSON files and nothing to say of what is here it says what it is', async () => {
    const z = await readZips([zipFile(P1, [{ name: `${GOA}a.jpg.json`, data: sidecar('a.jpg', NOV) }])])
    expect([z.folders, z.none]).toEqual([[], 'There are no photos in it, only the small files that say when and where photos were taken. Choose it together with the other parts.'])
  })
  it('with an edited copy of a photo that is here, the original stands back, and is told truly', async () => {
    await add(zipFile(P1, [{ name: `${GOA}lake.jpg`, data: 'lake' }, { name: `${GOA}lake.jpg.json`, data: sidecar('lake.jpg', NOV) }]))
    const { r } = await add(zipFile(P2, [{ name: `${GOA}lake-edited.jpg`, data: 'edited' }]))
    expect(copySummary(r)).toBe('1 photo added. Of 1 photo that was here before the edited copy has come. An original you have not picked is now under "Other versions".')
    const { items } = await scanFolder(deviceFolder((await getTrip(trip.id))!))
    expect(items.map((i) => [i.id, i.standIn, i.google?.utc])).toEqual([['lake-edited.jpg', undefined, Date.parse(`${NOV}Z`)], ['lake.jpg', 'lake-edited.jpg', Date.parse(`${NOV}Z`)]])
    // Both parts again: no news, and nothing untrue.
    const again = await add(zipFile(P1, [{ name: `${GOA}lake.jpg`, data: 'lake' }]), zipFile(P2, [{ name: `${GOA}lake-edited.jpg`, data: 'edited' }]))
    expect(copySummary(again.r)).not.toContain('Of 1 photo')
    expect(await record()).toHaveProperty(['lake.jpg', 'standIn'], 'lake-edited.jpg')
  })
  it('dates an edited copy whose original was left out for it', async () => {
    await add(zipFile(P1, [{ name: `${GOA}lake.jpg`, data: 'lake' }, { name: `${GOA}lake-edited.jpg`, data: 'edited' }]))
    expect(Object.keys(await record())).toEqual(['lake-edited.jpg'])
    expect((await add(zipFile(P2, [{ name: `${GOA}lake.jpg.json`, data: sidecar('lake.jpg', NOV) }]))).r.told).toEqual(['lake-edited.jpg'])
  })
  it('with the original of an edited copy that is here, that original is not needed', async () => {
    await add(zipFile(P2, [{ name: `${GOA}lake-edited.jpg`, data: 'edited' }]))
    const { r } = await add(zipFile(P1, [{ name: `${GOA}lake.jpg`, data: 'lake' }, { name: `${GOA}lake.jpg.json`, data: sidecar('lake.jpg', NOV) }]))
    expect(Object.keys(await record())).toEqual(['lake-edited.jpg'])
    expect([r.added, r.told]).toEqual([[], ['lake-edited.jpg']])
  })
  it('tells only of photos that it says something new of', async () => {
    await add(zipFile(P1, [{ name: `${GOA}a.jpg`, data: 'a' }, { name: `${GOA}b.jpg`, data: 'bb' }, { name: `${GOA}b.jpg.json`, data: sidecar('b.jpg', NOV) }]))
    const two = zipFile(P2, [{ name: `${GOA}a.jpg.json`, data: sidecar('a.jpg', NOV) }, { name: `${GOA}b.jpg.supplemental-metadata.json`, data: sidecar('b.jpg', NOV) }])
    expect((await add(two)).taken.tells.map((t) => t.relPath)).toEqual(['a.jpg'])
    expect((await add(two)).taken.tells).toEqual([])
  })
  it('knows the parts that came before', async () => {
    await add(zipFile(P1, [{ name: `${GOA}a.jpg`, data: 'a' }]))
    expect((await add(zipFile(P3, [{ name: `${GOA}c.jpg`, data: 'c' }]))).z.problems.join()).toMatch(/part 2 seems to be missing/)
  })
})

describe('a copy that was cut short', () => {
  const first = () => zipFile(P1, ['a', 'b', 'c'].map((n) => ({ name: `${GOA}${n}.jpg`, data: n.repeat(3) }))), second = () => zipFile(P2, ['d', 'e', 'f'].map((n) => ({ name: `${GOA}${n}.jpg`, data: n.repeat(4) })))
  const cut = async () => { const z = await readZips([first()]), taken = z.take([z.folders[0].key]); await copyPhotos(trip, taken.photos, { left: taken.left, taken, onProgress: (n) => { if (n === 1) throw new Error('gone') } }).catch(() => {}) }
  const mark = async () => (await getTrip(trip.id))!.incomplete
  it('stays marked until its very photos are here', async () => {
    await cut(); expect((await mark())!.due).toHaveLength(3)
    await add(second()); expect((await mark())!.due).toHaveLength(2)
    await add(first()); expect(await mark()).toBeUndefined()
    expect(Object.keys(await record())).toHaveLength(6)
  })
  it('noted by an earlier version, goes when as many are there', async () => {
    await cut()
    const { updateTrip } = await import('../../src/platform/trips')
    await updateTrip(trip.id, { incomplete: { chosen: 3, zip: true } })
    await copyPhotos((await getTrip(trip.id))!, [new File(['x'], 'x.jpg')]); expect(await mark()).toEqual({ chosen: 3, zip: true })
    await add(first()); expect(await mark()).toBeUndefined()
  })
  it('Cancel counts also when it came with the last photo', async () => {
    const stop = new AbortController(), f = fromFile(new File(['x'], 'x.jpg'))
    const r = await copyPhotos(trip, [{ ...f, open: async () => { stop.abort(); return f.open() } }], { signal: stop.signal })
    expect(r.cancelled).toBe(true)
  })
})

describe('what cannot be used', () => {
  it('is counted and named wherever it lies, zips inside the zip too', async () => {
    const z = await readZips([zipFile('Trip.zip', ['Goa/a.jpg', 'Goa/x.gif', 'Hampi/b.webp', 'Hampi/c.CR2', 'Clips/film.mp4', 'More/part2.zip', 'Notes/readme.txt'].map((name) => ({ name, data: name })))])
    expect(z.notes).toEqual(['The app cannot use what is in "Hampi" (2 pictures of another kind: b.webp, c.CR2), "Clips" (1 video: film.mp4), "More" (1 zip: part2.zip). Unpack a zip that is inside another, or choose it by itself.'])
    const taken = z.take(['Goa']), r = await copyPhotos(trip, taken.photos, { left: taken.left, taken })
    expect(copySummary(r)).toBe('1 photo added. 1 video left out: film.mp4. 3 pictures of a kind the app cannot use left out: x.gif, b.webp, c.CR2. 1 zip inside the zip left out: part2.zip. 1 other file left out.')
  })
  it('a zip with only zips in it says so', async () => {
    const z = await readZips([zipFile('all.zip', [{ name: 'one.zip', data: 'x' }])])
    expect(z.none).toBe('There are no photos in it that the app can use (JPG, PNG, HEIC or DNG). The app cannot use 1 zip: one.zip. Unpack a zip that is inside another, or choose it by itself.')
  })
  it('without any photo that is said first, and what lies outside folders in plain words', async () => {
    expect((await readZips([zipFile('a.zip', [{ name: 'a.webp', data: 'x' }, { name: 'v.mp4', data: 'x' }, { name: 'Goa/b.gif', data: 'x' }])])).none)
      .toBe('There are no photos in it that the app can use (JPG, PNG, HEIC or DNG). The app cannot use 1 picture of another kind: a.webp; 1 video: v.mp4. The app cannot use what is in "Goa" (1 picture of another kind: b.gif).')
    // One that could not be opened may well have photos.
    expect((await readZips([zipFile('l.zip', [{ name: 'a.jpg', data: 'a', says: { flags: 1 } }])])).none).toBe('l.zip was left out: it is locked with a password.')
  })
  it('one that says it is far larger than a photo is named, and needs no room', async () => {
    const z = await readZips([zipFile('a.zip', [{ name: 'ok.jpg', data: 'ok' }, { name: 'huge.jpg', data: 'x', says: { size: 4e9 } }], { zip64: true })])
    expect([z.folders[0].photos, z.folders[0].bytes, z.problems]).toEqual([1, 2, ['1 file was left out, as it is far larger than a photo: huge.jpg.']])
  })
  it('however many names are too long, the rest is taken and they are counted', async () => {
    const z = await readZips([zipFile('a.zip', [{ name: 'ok.jpg', data: 'ok' }, ...Array.from({ length: 3 }, (_, i) => ({ name: `${i}${'x'.repeat(1200)}.jpg`, data: 'x' }))])])
    expect(z.folders[0].photos).toBe(1)
    expect(z.problems).toHaveLength(1); expect(z.problems[0]).toMatch(/^3 files were left out, as their names are too long: 0xx.* and 2 more\.$/)
  })
  it('of loose files only photos are counted', () => {
    const u = usable(['a.jpg', 'ticket.pdf', 'c.webp', 'd.mp4'].map((n) => new File(['x'], n)))
    expect([u.photos.map((f) => f.name), u.left.names]).toEqual([['a.jpg'], { videos: ['d.mp4'], pictures: ['c.webp'], zips: [], others: ['ticket.pdf'] }])
  })
})

describe('counts and words', () => {
  it('the same part twice counts each photo once', async () => {
    const [, two] = parts(), z = await readZips([two, new File([two], P2.replace('.zip', ' (1).zip'))])
    expect(z.folders.map((f) => f.photos)).toEqual((await readZips([two])).folders.map((f) => f.photos))
  })
  it('knows whether there was a zip at all', async () => {
    expect((await readZips([new File(['x'], 'a.jpg'), new File([sidecar('a.jpg', NOV)], 'a.jpg.json')])).zipped).toBe(false)
    expect((await readZips(parts())).zipped).toBe(true)
  })
})

describe('very many files', () => {
  it('can be called off, and never hold the page for long', async () => {
    const many = zipFile('a.zip', Array.from({ length: 6000 }, (_, i) => [{ name: `Goa/IMG_${i}.jpg`, data: `${i}` }, { name: `Goa/IMG_${i}.jpg.json`, data: '{}' }]).flat())
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 5)
    await expect(readZips([many], { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' })
    clearTimeout(t)
    expect((await readZips([many])).folders[0].photos).toBe(6000)
  })
})
