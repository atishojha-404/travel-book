// @vitest-environment happy-dom
// A friend's photos in a trip kept in the browser: they lie below a folder of theirs, as `Ravi/`, and everything that
// goes by a photo's path goes on working.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook, type FontId } from '../../src/core/model'
import { relink } from '../../src/core/serialize'
import { withPeople } from '../../src/core/whose'
import { copyPhotos, copySummary } from '../../src/platform/copyPhotos'
import { deviceFolder } from '../../src/platform/deviceFolder'
import { createExportDeps } from '../../src/platform/exportDeps'
import { readZips } from '../../src/platform/incoming'
import { scanFolder } from '../../src/platform/scan'
import { cacheThumb, getThumb, thumbKey } from '../../src/platform/store'
import { createTrip, deleteTrip, deviceKey, getPhoto, getTrip, listTrips, removePhotos, sweepPhotos, type DeviceTrip } from '../../src/platform/trips'
import { sidecar } from '../fixtures/takeout'
import { zipFile, type Entry } from '../fixtures/zip'
import { FakeWorker } from './fakeWorker'
import { dbs, reset, trouble } from './idb-maps'

let trip: DeviceTrip
beforeEach(async () => { reset(); trip = await createTrip('Goa 2024') })
afterEach(() => vi.unstubAllGlobals())
const into = 'Ravi/', room = { perPhoto: 0, book: 2 }
const file = (name: string, data: number[] | string, type = 'image/jpeg') => new File([typeof data === 'string' ? data : new Uint8Array(data)], name, { type })
const now = async () => (await getTrip(trip.id))!
const kept = async () => (await now()).photos.map((p) => p.relPath)
const text = async (rel: string) => (await getPhoto(trip.id, rel))!.text()
const NONE = async () => ({ takenAt: null, camera: 'Pixel 7', orientation: 1, width: 1, height: 1 })
const scan = async () => scanFolder(deviceFolder(await now()), NONE)

describe('copying into a folder of the trip', () => {
  it('puts it before each name, and numbers only what is taken there', async () => {
    await copyPhotos(trip, [file('image.jpg', 'mine')])
    const r = await copyPhotos(await now(), [file('image.jpg', 'one'), file('IMAGE.jpg', 'two'), file('1000', 'three', 'image/heic')], { into })
    expect(r.added).toEqual(['Ravi/image.jpg', 'Ravi/IMAGE (2).jpg', 'Ravi/1000.heic'])
    expect(await kept()).toEqual(['image.jpg', ...r.added])
    expect([await text('image.jpg'), await text('Ravi/image.jpg'), await text('Ravi/IMAGE (2).jpg')]).toEqual(['mine', 'one', 'two'])
  })
  it('an incomplete trip notes whose photos are still to come', async () => {
    const three = () => [file('a.jpg', [1, 1]), file('b.jpg', [2, 2, 2]), file('c.jpg', [3, 3, 3, 3])]
    trouble.bytes = 6
    await copyPhotos(trip, three(), { into, room })
    expect((await now()).incomplete?.into).toEqual([into])
    trouble.bytes = 3
    await copyPhotos(await now(), [file('m.jpg', [5]), file('n.jpg', [6, 6, 6, 6, 6])], { room })
    expect((await now()).incomplete?.into).toEqual([into, ''])
    trouble.bytes = Infinity
    await copyPhotos(await now(), three(), { into })
    await copyPhotos(await now(), [file('m.jpg', [5]), file('n.jpg', [6, 6, 6, 6, 6])])
    expect((await now()).incomplete).toBeUndefined()
  })
  it('a dot in the folder is no ending, and a slash in a name makes no folder', async () => {
    const r = await copyPhotos(trip, [file('a/b.jpg', 'x'), file('../.c.jpg', 'yy'), file('b.jpg', 'z'), file('b.jpg', 'w')], { into: 'Dr. Ravi/' })
    expect(r.added).toEqual(['Dr. Ravi/a-b.jpg', 'Dr. Ravi/-.c.jpg', 'Dr. Ravi/b.jpg', 'Dr. Ravi/b (2).jpg'])
  })
  it('a photo the trip has anywhere is not copied again', async () => {
    await copyPhotos(trip, [file('a.jpg', 'same')])
    const r = await copyPhotos(await now(), [file('b.jpg', 'same'), file('c.jpg', 'new')], { into })
    expect([r.added, r.same]).toEqual([['Ravi/c.jpg'], 1])
    const back = await copyPhotos(await now(), [file('d.jpg', 'new')])
    expect([back.added, back.same]).toEqual([[], 1])
  })
  it.each(['', '/', 'exports/', 'Stickers/', '.ravi/', '../', 'Ravi/../x/', 'a//b/'])('none into "%s", where the scan would not find them', async (into) => {
    await expect(copyPhotos(trip, [file('a.jpg', 'x')], { into })).rejects.toThrow('may not add photos')
    expect(await now()).toEqual(trip)
  })
  it('without room: what goes again goes from there only, and is named as it was handed over', async () => {
    await copyPhotos(trip, [file('b.jpg', [9])])
    trouble.bytes = 6
    const r = await copyPhotos(await now(), [file('a.jpg', [1, 1]), file('b.jpg', [2, 2]), file('c.jpg', [3, 3])], { into, room })
    expect([r.added, r.full]).toEqual([['Ravi/a.jpg'], ['b.jpg', 'c.jpg']])
    expect(copySummary(r)).toBe('1 photo added. There was no room for 2 more: b.jpg, c.jpg.')
    expect(await kept()).toEqual(['b.jpg', 'Ravi/a.jpg'])
    expect(await getPhoto(trip.id, 'Ravi/b.jpg')).toBeNull()
  })
})

describe('one that was cut short', () => {
  const cut = { onProgress: (n: number) => { if (n === 1) throw new Error('gone') } }
  it('of chosen photos: said until they are here, also under other names', async () => {
    await copyPhotos(trip, [file('1.jpg', 'a'), file('2.jpg', 'bb'), file('3.jpg', 'ccc')], { into, ...cut }).catch(() => {})
    expect(await kept()).toEqual(['Ravi/1.jpg']); expect((await now()).incomplete).toBeDefined()
    await copyPhotos(await now(), [file('8.jpg', 'bb')], { into }); expect((await now()).incomplete).toBeDefined()
    await copyPhotos(await now(), [file('9.jpg', 'ccc')], { into }); expect((await now()).incomplete).toBeUndefined()
  })
  it('of a zip: one that is here is known by its name, whatever folder it is in', async () => {
    const zip = (...n: string[]) => zipFile('Goa.zip', n.map((x) => ({ name: `Goa/${x}.jpg`, data: `photo ${x}` })))
    const add = async (f: File, o = {}) => { const z = await readZips([f], { trip: await now() }), taken = z.take(['Goa']); return copyPhotos(await now(), taken.photos, { into, taken, ...o }) }
    await add(zip('a', 'b', 'c'), cut).catch(() => {})
    expect(await kept()).toEqual(['Ravi/a.jpg']); expect((await now()).incomplete?.due).toHaveLength(3)
    // Without a: that it is here has to be told from its record.
    await add(zip('b')); expect((await now()).incomplete?.due).toHaveLength(1)
    await add(zip('c')); expect((await now()).incomplete).toBeUndefined()
  })
  it('of a zip: so is one that was given a number', async () => {
    await copyPhotos(trip, [file('a.jpg', 'another')], { into })
    const add = async (names: string[], o = {}) => { const z = await readZips([zipFile('Goa.zip', names.map((x) => ({ name: `Goa/${x}.jpg`, data: `photo ${x}` })))]), taken = z.take(['Goa']); return copyPhotos(await now(), taken.photos, { into, taken, ...o }) }
    await add(['a', 'b'], cut).catch(() => {})
    expect(await kept()).toEqual(['Ravi/a.jpg', 'Ravi/a (2).jpg'])
    await add(['b']); expect((await now()).incomplete).toBeUndefined()
  })
})

describe('from zips', () => {
  const HIS = '2024-11-05T04:15:00', HERS = '2024-11-09T04:15:00', ms = (t: string) => Date.parse(`${t}Z`)
  const of = (name: string, data: string, when?: string): Entry[] => [{ name: `Takeout/Google Photos/Goa/${name}`, data }, ...(when ? [{ name: `Takeout/Google Photos/Goa/${name}.json`, data: sidecar(name, when) }] : [])]
  const add = async (files: File[], into?: string) => { const z = await readZips(files, { trip: await now() }), taken = z.take(z.folders.map((f) => f.key)); return copyPhotos(await now(), taken.photos, { left: taken.left, taken, ...(into ? { into } : {}) }) }
  it('two people\'s downloads with the same names each keep their dates', async () => {
    await add([zipFile('takeout-20250110T101500Z-001.zip', of('IMG_1.jpg', 'mine', HERS))])
    const r = await add([zipFile('takeout-20250111T090000Z-001.zip', of('IMG_1.jpg', 'his', HIS))], into)
    expect(r.added).toEqual(['Ravi/IMG_1.jpg'])
    expect((await scan()).items.map((i) => [i.relPath, i.google?.utc]).sort()).toEqual([['IMG_1.jpg', ms(HERS)], ['Ravi/IMG_1.jpg', ms(HIS)]])
  })
  it('a part that comes later gives the photos in the folder their dates and edited copies', async () => {
    const p1 = 'takeout-20250111T090000Z-1-001.zip', p2 = 'takeout-20250111T090000Z-1-002.zip'
    await copyPhotos(trip, [file('IMG_1.jpg', 'mine')])
    await add([zipFile(p1, of('IMG_1.jpg', 'his'))], into)
    const r = await add([zipFile(p2, [of('IMG_1.jpg', '', HIS)[1], ...of('IMG_1-edited.jpg', 'edited')])], into)
    expect([r.added, r.told, r.paired]).toEqual([['Ravi/IMG_1-edited.jpg'], ['Ravi/IMG_1.jpg'], ['Ravi/IMG_1.jpg']])
    const { items } = await scan(), at = (id: string) => items.find((i) => i.id === id)!
    expect([at('Ravi/IMG_1.jpg').standIn, at('Ravi/IMG_1.jpg').google?.utc]).toEqual(['Ravi/IMG_1-edited.jpg', ms(HIS)])
    expect([at('IMG_1.jpg').standIn, at('IMG_1.jpg').google]).toEqual([undefined, undefined])
  })
})

describe('a trip with a friend\'s photos', () => {
  beforeEach(async () => {
    await copyPhotos(trip, [file('a.jpg', 'mine')])
    await copyPhotos(await now(), [file('a.jpg', 'Ravi\'s'), file('b.jpg', 'another')], { into })
  })
  it('is scanned with them, and they are told to be the friend\'s', async () => {
    const s = await scan()
    expect(s.key).toBe(deviceKey(trip)); expect([s.failures, s.empty]).toEqual([[], []])
    expect(s.items.map((i) => [i.id, i.size]).sort()).toEqual([['Ravi/a.jpg', 6], ['Ravi/b.jpg', 7], ['a.jpg', 4]])
    expect(await (await s.files.get('Ravi/a.jpg')!.file()).text()).toBe('Ravi\'s')
    expect(withPeople(s.items, [{ path: into, name: 'Ravi' }]).filter((i) => i.from).map((i) => [i.id, i.camera]).sort()).toEqual([['Ravi/a.jpg', 'Ravi/Pixel 7'], ['Ravi/b.jpg', 'Ravi/Pixel 7']])
  })
  it('counts them in the list, with their sizes, and gives them back under their plain names', async () => {
    const [t] = await listTrips()
    expect([t.photos.length, t.photos.reduce((n, p) => n + p.size, 0)]).toEqual([3, 17])
    expect((await getPhoto(trip.id, 'Ravi/a.jpg'))!.name).toBe('a.jpg')
  })
  it('has a thumbnail for each of one name, and deleting it leaves nothing', async () => {
    const key = deviceKey(trip), { items } = await scan()
    for (const i of items) await cacheThumb(thumbKey(key, i), { id: i.id } as never)
    for (const i of items) expect(await getThumb(thumbKey(key, i))).toMatchObject({ id: i.id })
    await sweepPhotos(); expect(await kept()).toHaveLength(3); expect(dbs.get('travel-book-trip-photos')!.size).toBe(3)
    await deleteTrip(trip.id)
    expect([...dbs.values()].flatMap((d) => [...d.keys()])).toEqual([])
  })
  it('loses only the one that is taken out', async () => {
    await removePhotos(trip.id, ['Ravi/a.jpg'])
    expect([await kept(), await text('a.jpg'), await getPhoto(trip.id, 'Ravi/a.jpg')]).toEqual([['a.jpg', 'Ravi/b.jpg'], 'mine', null])
  })
  it('a book that knows them finds each at its path', async () => {
    const { items } = await scan(), book = { ...newBook('Goa 2024', ''), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: i.size, takenAt: i.takenAt })) }
    const r = relink(book, items)
    expect([r.missing, r.ambiguous, r.changed, r.relinked]).toEqual([[], [], [], []])
  })
  it('exports the photo of that path, not its namesake', async () => {
    const sent: File[] = []
    vi.stubGlobal('Worker', class extends FakeWorker {
      postMessage(m: { jobId: number; file?: File }) { if (m.file) sent.push(m.file); queueMicrotask(() => this.say({ jobId: m.jobId, bytes: new Uint8Array([1]) })) }
    })
    vi.stubGlobal('BroadcastChannel', undefined)
    vi.stubGlobal('fetch', async () => new Response('script'))
    const { items } = await scan(), deps = await createExportDeps({ book: newBook('Goa 2024', ''), items, folder: deviceFolder(trip), folderKey: deviceKey(trip), fonts: {} as Record<FontId, ArrayBuffer> })
    for (const id of ['Ravi/a.jpg', 'a.jpg']) expect(await deps.loadImage(id, { x: 0, y: 0, w: 1, h: 1 }, { w: 1, h: 1 }, 0.9)).toEqual(new Uint8Array([1]))
    deps.dispose?.()
    expect(await Promise.all(sent.map((f) => f.text()))).toEqual(['Ravi\'s', 'mine'])
  })
})
