// @vitest-environment happy-dom
// Which JSON file and which edited copy is a photo's, one case each, from a zip and unpacked. See google-world for all at once.
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import type { MediaItem } from '../../src/core/media'
import { newBook } from '../../src/core/model'
import { datedItems } from '../../src/core/photoDates'
import { relink } from '../../src/core/serialize'
import { copyPhotos } from '../../src/platform/copyPhotos'
import { deviceFolder } from '../../src/platform/deviceFolder'
import { folderFromFiles } from '../../src/platform/folder'
import { readZips } from '../../src/platform/incoming'
import { scanFolder } from '../../src/platform/scan'
import { createTrip, getTrip } from '../../src/platform/trips'
import { makeJpeg } from '../fixtures/make'
import { sidecar } from '../fixtures/takeout'
import { zipFile, type Entry } from '../fixtures/zip'
import { reset } from './idb-maps'

beforeEach(() => reset())
const KTM: [number, number] = [27.7, 85.3], MAD: [number, number] = [40.4, -3.7]
const NOV = '2024-11-05T04:00:00', JUNE = '2024-06-20T10:00:00'
const A = 'Takeout/Google Photos/Goa/', Y = 'Takeout/Google Photos/Photos from 2024/'
const pic = (dir: string, name: string, id: string): Entry => ({ name: dir + name, data: makeJpeg({ make: id }) })
const json = (dir: string, title: string, utc: string, gps?: [number, number], name = `${title}.supplemental-metadata`): Entry => ({ name: `${dir}${name.slice(0, 46)}.json`, data: sidecar(title, utc, gps) })
/** What each picture came to: its day and place, and `in` whose stead; the pictures by their maker. */
const told = (items: MediaItem[]) => Object.fromEntries([...items].sort((a, b) => Number(!!b.standIn) - Number(!!a.standIn)).map((i) => [i.camera, [i.google ? new Date(i.google.utc).toISOString().slice(0, 10) : null, i.gps ? (i.gps[0] === KTM[0] ? 'KTM' : i.gps[0] === MAD[0] ? 'MAD' : i.gps) : null, ...(i.standIn ? [`gives way to ${items.find((o) => o.id === i.standIn)!.camera}`] : [])]]))
async function fromZips(...zips: Entry[][]) {
  const z = await readZips(zips.map((e, i) => zipFile(`${'ab'[i]}.zip`, e))), taken = z.take(z.folders.map((f) => f.key)), trip = await createTrip('T')
  await copyPhotos(trip, taken.photos, { left: taken.left, taken })
  return told((await scanFolder(deviceFolder((await getTrip(trip.id))!))).items)
}
async function unpacked(...zips: Entry[][]) {
  return told((await scanFolder(folderFromFiles(zips.flatMap((e, i) => e.map((x) => {
    const path = x.name as string, f = new File([x.data as BlobPart], path.split('/').pop()!)
    Object.defineProperty(f, 'webkitRelativePath', { value: `Trip/${'ab'[i]}/${path}` })
    return f
  }))))).items)
}
type Told = ReturnType<typeof told>
const cases: [string, Entry[][], Told][] = [
  ['an edited JPG beside a HEIC and a JPG of its name is of neither, surely', [[
    pic(A, 'IMG_1.HEIC', 'heic'), json(A, 'IMG_1.HEIC', NOV, KTM), pic(A, 'IMG_1-edited.jpg', 'edit'), pic(A, 'IMG_1.jpg', 'jpg'), json(A, 'IMG_1.jpg', JUNE, MAD),
  ]], { heic: ['2024-11-05', 'KTM'], jpg: ['2024-06-20', 'MAD'], edit: [null, null] }],
  ['nor of a PNG when the JSON of a JPG says that there was one', [[
    pic(A, 'beach-edited.jpg', 'edit'), json(A, 'beach.jpg', NOV, KTM), pic(A, 'beach.png', 'png'), json(A, 'beach.png', JUNE, MAD),
  ]], { png: ['2024-06-20', 'MAD'], edit: [null, null] }],
  ['one called "-edited" by the person has a JSON of its own, though only in the year', [[
    pic(A, 'beach-edited.jpg', 'mine'), pic(Y, 'beach-edited.jpg', 'mine'), json(Y, 'beach-edited.jpg', NOV, KTM), pic(A, 'beach.jpg', 'other'), json(A, 'beach.jpg', JUNE, MAD),
  ]], { mine: ['2024-11-05', 'KTM'], other: ['2024-06-20', 'MAD'] }],
  ['and also when the JSON\'s name was cut', [[
    ...['Screenshot_20241105-102345_Instagram'].flatMap((s) => [pic(A, `${s}-edited.jpg`, 'mine'), json(A, `${s}-edited.jpg`, NOV), pic(A, `${s}.jpg`, 'other'), json(A, `${s}.jpg`, JUNE)]),
  ]], { mine: ['2024-11-05', null], other: ['2024-06-20', null] }],
  ['the JSON of the same photo in its own download goes before another\'s beside it in name only', [
    [pic(A, 'IMG_2.jpg', 'mine'), pic(Y, 'IMG_2.jpg', 'mine'), json(Y, 'IMG_2.jpg', NOV, KTM)], [json(A, 'IMG_2.jpg', JUNE, MAD)],
  ], { mine: ['2024-11-05', 'KTM'] }],
  ['one titled "(1)" has the JSON with its very title', [[
    pic(A, 'IMG_1.jpg', 'plain'), json(A, 'IMG_1.jpg', NOV, KTM), pic(A, 'IMG_1(1).jpg', 'titled'), json(A, 'IMG_1(1).jpg', JUNE, MAD), { name: `${A}IMG_1.jpg.supplemental-metadata(1).json`, data: sidecar('IMG_1.jpg', '2023-01-01T10:00:00') },
  ]], { plain: ['2024-11-05', 'KTM'], titled: ['2024-06-20', 'MAD'] }],
  ['two JSON files that say different things equally well: none', [[
    pic(A, 'IMG_1.jpg', 'one'), { name: `${A}IMG_1.jpg.json`, data: sidecar('IMG_1.jpg', NOV, KTM) }, { name: `${A}IMG_1.jpg.supplemental-metadata.json`, data: sidecar('IMG_1.jpg', JUNE, MAD) },
  ]], { one: [null, null] }],
]
const L = 'Holiday_in_the_mountains_with_everyone_from_home_'
cases.push(['names cut alike whose endings differ in case only', [[
  pic(A, `${L.slice(0, 47)}.JPG`, 'one'), pic(A, `${L.slice(0, 47)}.jpg`, 'two'), json(A, `${L}a.JPG`, NOV, KTM), { ...json(A, `${L}b.jpg`, JUNE, MAD), name: `${A}${L.slice(0, 46)}(1).json` },
]], { one: ['2024-11-05', 'KTM'], two: [null, null] }])

const LONG = 'original_1b2c3d4e-5f60-7a8b-9c0d-1e2f3a4b5c6666_P'
cases.push(['the edited copy of a photo with a very long name has the original\'s day', [[
  pic(A, `${LONG.slice(0, 47)}.jpg`, 'original'), json(A, `${LONG.slice(0, 47)}.jpg`, NOV, KTM), pic(A, `${LONG.slice(0, 47)}-edited.jpg`, 'edit'),
]], { edit: ['2024-11-05', 'KTM'] }])
const raw = (...more: Entry[]) => [[pic(A, 'DSC_1.jpg', 'jpg'), pic(A, 'DSC_1.dng', 'dng'), pic(A, 'DSC_1-edited.jpg', 'edit'), json(A, 'DSC_1.jpg', NOV, KTM), ...more]]
cases.push(
  ['the edit of a photo taken as JPG and DNG has the day both have, and hides neither', raw(json(A, 'DSC_1.dng', NOV, KTM)), { edit: ['2024-11-05', 'KTM'], jpg: ['2024-11-05', 'KTM'], dng: ['2024-11-05', 'KTM'] }],
  ['but none when they say another time', raw(json(A, 'DSC_1.dng', JUNE, KTM)), { edit: [null, null], jpg: ['2024-11-05', 'KTM'] }],
  ['nor another place, or one says none', raw(json(A, 'DSC_1.dng', NOV)), { edit: [null, null] }],
  ['nor when one of them has no JSON', raw(), { edit: [null, null] }],
  ['nor when a JSON speaks of a third', raw(json(A, 'DSC_1.dng', NOV, KTM), json(A, 'DSC_1.png', NOV, KTM)), { edit: [null, null] }],
  ['nor when the JSON is there by its name alone', raw(json(A, 'something else.dng', NOV, KTM, 'DSC_1.dng.supplemental-metadata')), { edit: [null, null] }],
)

describe.each([['from zips', fromZips], ['unpacked', unpacked]] as const)('%s', (_n, run) => {
  it.each(cases)('%s', async (_c, zips, want) => {
    const got = await run(...zips)
    for (const [k, v] of Object.entries(want)) expect([k, got[k]]).toEqual([k, v])
  })
  it('0, 0 in the photo itself is no place when Google has one, and tells no zone', async () => {
    const zero = (name: string, dateTimeOriginal?: string): Entry => ({ name: A + name, data: makeJpeg({ make: name, dateTimeOriginal, gps: [0, 0] }) })
    const got = await run([zero('a.jpg'), json(A, 'a.jpg', NOV, KTM), zero('b.jpg', '2024:11:07 09:00:00'), json(A, 'b.jpg', NOV, MAD), zero('c.jpg'), json(A, 'c.jpg', NOV)])
    expect(got).toEqual({ 'a.jpg': ['2024-11-05', 'KTM'], 'b.jpg': [null, 'MAD'], 'c.jpg': ['2024-11-05', [0, 0]] })
  })
})

it('a book with an original finds it in the unpacked download, though its edited copy came later', async () => {
  const all = [A, Y].flatMap((d) => [pic(d, 'lake.jpg', 'lake'), json(d, 'lake.jpg', NOV), pic(d, 'lake-edited.jpg', 'edited, and longer')])
  const { items } = await scanFolder(folderFromFiles(all.map((x) => {
    const f = new File([x.data as BlobPart], (x.name as string).split('/').pop()!)
    Object.defineProperty(f, 'webkitRelativePath', { value: `Trip/${x.name as string}` })
    return f
  })))
  expect(items.filter((i) => !i.standIn).map((i) => i.id)).toEqual([`${A}lake-edited.jpg`])
  const lake = items.find((i) => i.id === `${A}lake.jpg`)!
  const r = relink({ ...newBook('T', ''), photos: [{ id: 'lake.jpg', relPath: 'lake.jpg', size: lake.size, takenAt: null }] }, items)
  expect([r.relinked, r.ambiguous]).toEqual([[{ from: 'lake.jpg', to: `${A}lake.jpg` }], []])
})

describe('the nearest photo', () => {
  const item = (id: string, at: string, gps?: [number, number]): MediaItem => ({ id, relPath: id, size: 1, kind: 'jpg', takenAt: null, camera: null, orientation: 1, width: 1, height: 1, google: { utc: Date.parse(at) }, ...(gps ? { gps } : {}) })
  const dated = (...l: MediaItem[]) => datedItems(l, { photos: [], picks: [], cameraOffsetsMin: {} }).map((i) => `${i.dated!.day} ${i.dated!.time}`)
  it('tells the zone, and that the hour of the photo\'s own day', () => {
    expect(dated(item('a.jpg', '2024-03-30T12:00:00Z', MAD), item('b.jpg', '2024-04-02T22:30:00Z'))[1]).toMatch(/^2024-04-03 00:30/)
  })
  it('but not when its place is 0, 0', () => {
    expect(dated(item('a.jpg', '2024-11-05T12:00:00Z', KTM), item('z.jpg', '2024-11-06T20:00:00Z', [0, 0]), item('b.jpg', '2024-11-06T20:10:00Z'))[2]).toMatch(/^2024-11-07 01:55/)
  })
})
