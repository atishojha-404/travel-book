// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { copyPhotos, copySummary, spaceFor, stillToCome, type CopyResult } from '../../src/platform/copyPhotos'
import { createTrip, deleteTrip, getPhoto, listTrips, getTrip, updateTrip, type DeviceTrip } from '../../src/platform/trips'
import { reset, trouble } from './idb-maps'

let trip: DeviceTrip
beforeEach(async () => { reset(); trip = await createTrip('Goa') })
const file = (name: string, data: number[], type = 'image/jpeg') => new File([new Uint8Array(data)], name, { type })
/** Room to leave for the book, small as the files here are. */
const room = { perPhoto: 0, book: 2 }
const kept = async () => (await getTrip(trip.id))!.photos.map((p) => p.relPath)
const first = async (rel: string) => new Uint8Array(await (await getPhoto(trip.id, rel))!.arrayBuffer())[0]

describe('copying photos into a trip', () => {
  it('keeps different photos of one name apart, and knows the same photo under any', async () => {
    const r = await copyPhotos(trip, [file('image.jpg', [1, 1]), file('image.jpg', [2, 2]), file('image.jpg', [3, 3]), file('1000012.jpg', [2, 2])])
    expect(await kept()).toEqual(['image.jpg', 'image (2).jpg', 'image (3).jpg'])
    expect([await first('image.jpg'), await first('image (2).jpg'), await first('image (3).jpg')]).toEqual([1, 2, 3])
    expect([r.added.length, r.same]).toEqual([3, 1])
  })
  it('names differ in more than their case, as some computers take IMG.JPG and img.jpg for one', async () => {
    await copyPhotos(trip, [file('IMG.JPG', [1]), file('img.jpg', [2])])
    expect(await kept()).toEqual(['IMG.JPG', 'img (2).jpg'])
  })
  it('compares what is in them only when the sizes are the same', async () => {
    const all = [file('a.jpg', [1]), file('b.jpg', [1, 2]), file('c.jpg', [1, 2, 3])]
    const reads = all.map((f) => vi.spyOn(f, 'arrayBuffer'))
    await copyPhotos(trip, all)
    expect(reads.map((s) => s.mock.calls.length)).toEqual([0, 0, 0])
    await copyPhotos((await getTrip(trip.id))!, [file('d.jpg', [9, 9])])
    expect(await kept()).toHaveLength(4)
  })
  it('choosing all of them again adds none', async () => {
    const all = () => [file('a.jpg', [1]), file('b.jpg', [2]), file('c.jpg', [3, 3])]
    await copyPhotos(trip, all())
    const r = await copyPhotos((await getTrip(trip.id))!, all())
    expect([r.added, r.same]).toEqual([[], 3])
  })
  it('counts what is no photo, and names what cannot be read', async () => {
    const bad = file('bad.jpg', [1]); vi.spyOn(bad, 'slice').mockImplementation(() => { throw new DOMException('gone', 'NotReadableError') })
    const r = await copyPhotos(trip, [file('v.mp4', [1], 'video/mp4'), file('n.txt', [1], 'text/plain'), file('empty.jpg', []), bad, file('ok.jpg', [1])])
    expect([r.videos, r.notPhotos, r.added]).toEqual([1, 1, ['ok.jpg']])
    expect(r.failed.map((f) => f.name)).toEqual(['empty.jpg', 'bad.jpg'])
    expect(r.failed[0].why).toBe('it is empty')
    expect(await kept()).toEqual(['ok.jpg'])
  })
  it('takes a photo whose name says nothing by its type', async () => {
    const r = await copyPhotos(trip, [file('1000012345', [1], 'image/heic'), file('photo', [2, 2], 'image/jpeg')])
    expect(r.added).toEqual(['1000012345.heic', 'photo.jpg'])
  })
  it('a full store: the last photo makes room for the book, the ones before it stay, and the rest are named', async () => {
    trouble.bytes = 7
    const r = await copyPhotos(trip, [file('a.jpg', [1, 1]), file('b.jpg', [2, 2]), file('c.jpg', [3, 3]), file('d.jpg', [4, 4]), file('e.jpg', [5])], { room })
    expect(r.added).toEqual(['a.jpg', 'b.jpg'])
    expect(r.full).toEqual(['c.jpg', 'd.jpg', 'e.jpg'])
    expect(await kept()).toEqual(['a.jpg', 'b.jpg'])
    expect(await getPhoto(trip.id, 'c.jpg')).toBeNull(); expect(await getPhoto(trip.id, 'd.jpg')).toBeNull()
    expect((await getTrip(trip.id))!.incomplete).toEqual({ chosen: 5, sizes: [2, 2, 1] }) // and says so in the list
    await updateTrip(trip.id, { placeNoteSeen: true }) // there is room to write again
  })
  it('a full store: what follows is no photo and is counted as what it is', async () => {
    trouble.bytes = 6
    const r = await copyPhotos(trip, [file('a.jpg', [1, 1]), file('v1.mp4', [1], 'video/mp4'), file('b.jpg', [2, 2]), file('c.jpg', [3, 3, 3]), file('v2.mov', [1], 'video/quicktime'), file('n.txt', [1], 'text/plain'), file('d.jpg', [4, 4]), file('clip', [1], 'video/mp4')], { room })
    expect([r.added, r.full, r.videos, r.notPhotos]).toEqual([['a.jpg'], ['b.jpg', 'c.jpg', 'd.jpg'], 3, 1])
    expect(copySummary(r)).toBe('1 photo added. 3 videos left out. 1 other file left out. There was no room for 3 more: b.jpg, c.jpg, d.jpg.')
  })
  it('a full store takes back only what was just added, never what the trip had', async () => {
    await copyPhotos(trip, [file('a.jpg', [1, 1]), file('b.jpg', [2, 2])])
    trouble.bytes = 5
    const r = await copyPhotos((await getTrip(trip.id))!, [file('c.jpg', [3, 3])], { room })
    expect([r.added, r.full, await kept()]).toEqual([[], ['c.jpg'], ['a.jpg', 'b.jpg']])
  })
  it('stops before the next photo when cancelled, one at a time throughout', async () => {
    const stop = new AbortController(), seen: number[] = []
    const r = await copyPhotos(trip, [file('a.jpg', [1]), file('b.jpg', [2]), file('c.jpg', [3])], { signal: stop.signal, onProgress: (done) => { seen.push(done); if (done === 2) stop.abort() } })
    expect([r.added, r.cancelled]).toEqual([['a.jpg', 'b.jpg'], true])
    expect(seen).toEqual([0, 1, 2])
  })
  it('leaves room for a thumbnail of each photo, and for the book', async () => {
    trouble.bytes = 60
    const ten = Array.from({ length: 40 }, (_, i) => file(`${i}.jpg`, [i, i]))
    const r = await copyPhotos(trip, ten, { room: { perPhoto: 1, book: 9 } })
    // 30 fit; with 17 of them kept, 26 bytes are free: 17 thumbnails and the book.
    expect([r.added.length, r.full.length]).toEqual([17, 23])
  })
  it('tells a photo the browser would not keep from one that cannot be read', async () => {
    const f = file('a.jpg', [1]); vi.spyOn(f, 'arrayBuffer').mockRejectedValue(new DOMException('', 'UnknownError')); trouble.noBlobs = true
    const r = await copyPhotos(trip, [f])
    expect(r.failed).toEqual([{ name: 'a.jpg', why: 'the browser would not keep it' }])
  })
  it('photos copied into one trip from two tabs at once do not overwrite each other', async () => {
    const [a, b] = await Promise.all([copyPhotos(trip, [file('image.jpg', [1])]), copyPhotos(trip, [file('image.jpg', [2])])])
    expect([a.added, b.added]).toEqual([['image.jpg'], ['image (2).jpg']])
    expect([await first('image.jpg'), await first('image (2).jpg')]).toEqual([1, 2])
  })
  it('stops when the trip is deleted meanwhile', async () => {
    const p = copyPhotos(trip, [file('a.jpg', [1]), file('b.jpg', [2]), file('c.jpg', [3])], { onProgress: (n) => { if (n === 1) void deleteTrip(trip.id) } })
    await expect(p).rejects.toMatchObject({ name: 'TripGone' })
    expect(await listTrips()).toEqual([])
  })
  it('one that was cut short stays so until its photos are there, or the person says it is well', async () => {
    await updateTrip(trip.id, { incomplete: { chosen: 3 } })
    const now = async () => (await getTrip(trip.id))!, again = () => [file('a.jpg', [1]), file('b.jpg', [2]), file('c.jpg', [3])]
    const stop = new AbortController(); stop.abort()
    await copyPhotos(await now(), again(), { signal: stop.signal }); expect((await now()).incomplete).toEqual({ chosen: 3 })
    await copyPhotos(await now(), again().slice(0, 1)); expect((await now()).incomplete).toEqual({ chosen: 3 })
    await copyPhotos(await now(), [file('v.mp4', [1], 'video/mp4')]); expect((await now()).incomplete).toEqual({ chosen: 3 })
    await copyPhotos(await now(), again()); expect((await now()).incomplete).toBeUndefined()
  })
  it('is incomplete until every file was dealt with', async () => {
    const during: unknown[] = []
    const watch = async () => { during.push((await getTrip(trip.id))!.incomplete) }
    const pending: Promise<void>[] = []
    await copyPhotos(trip, [file('a.jpg', [1]), file('b.txt', [2], 'text/plain')], { onProgress: () => { pending.push(watch()) } })
    await Promise.all(pending)
    expect(during[0]).toEqual({ chosen: 1, sizes: [1] })
    expect((await getTrip(trip.id))!.incomplete).toBeUndefined()
    const stop = new AbortController(); stop.abort()
    await copyPhotos((await getTrip(trip.id))!, [file('c.jpg', [3])], { signal: stop.signal })
    expect((await getTrip(trip.id))!.incomplete).toBeUndefined() // the person chose to stop
  })
})

describe('chosen photos cut short, and handed over again', () => {
  const five = (from: number) => [1, 2, 3, 4, 5].map((n) => file(`${from + n}.jpg`, Array<number>(n).fill(n)))
  const cut = (files: File[], at = 2) => copyPhotos(trip, files, { onProgress: (n) => { if (n === at) throw new Error('gone') } }).catch(() => {})
  const again = async (files: File[]) => { await copyPhotos((await getTrip(trip.id))!, files); return (await getTrip(trip.id))!.incomplete }
  it('under other names, as phones do: it is no longer said that some are missing', async () => {
    await cut(five(100)); expect((await getTrip(trip.id))!.incomplete).toBeDefined()
    expect(await again(five(200))).toBeUndefined()
    expect(await kept()).toHaveLength(5)
  })
  it('only some of them, or others: it is still said, until the last is here', async () => {
    await cut(five(100))
    expect(await again([file('x.jpg', Array<number>(9).fill(9))])).toBeDefined()
    expect(await again(five(200).slice(2, 4))).toBeDefined()
    expect(await again(five(300).slice(4))).toBeUndefined()
  })
  it('two of one size are two', async () => {
    const two = (n: string) => [file(`${n}a.jpg`, [1, 1]), file(`${n}b.jpg`, [2, 2])]
    await cut(two('x'), 1)
    expect(await again(two('y').slice(0, 1))).toBeDefined()
    expect(await again(two('z'))).toBeUndefined()
  })
  it('one that cannot be read, or was chosen twice, was gone through all the same', async () => {
    const all = () => [file('a.jpg', [1]), file('b.jpg', [1]), file('c.jpg', [])]
    await cut(all(), 1)
    expect(await again(all())).toBeUndefined()
  })
  it('a mark of the version before, which says only how many, goes when as many are here', async () => {
    await copyPhotos(trip, five(100).slice(0, 2)); await updateTrip(trip.id, { incomplete: { chosen: 5 } })
    expect(await again(five(200).slice(2, 4))).toEqual({ chosen: 5 })
    expect(await again(five(300))).toBeUndefined()
  })
})

describe('room for them', () => {
  it('is asked only for what the trip has not got', () => {
    const f = (size: number) => ({ size })
    expect(stillToCome([f(1), f(2), f(2), f(3)], [f(2), f(3), f(9)])).toEqual([f(1), f(2)])
  })
  const free = (quota?: number, usage?: number) => vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota, usage }) } })
  it('a little more than the photos is needed', async () => {
    free(1000, 0); expect(await spaceFor(900, 1, { perPhoto: 5, book: 50 })).toEqual({ fits: true, could: true, needed: 1000, free: 1000 })
    free(1000, 100); expect(await spaceFor(900, 1, { perPhoto: 5, book: 50 })).toEqual({ fits: false, could: true, needed: 1000, free: 900 })
    free(1000, 101); expect(await spaceFor(900, 1, { perPhoto: 5, book: 50 })).toMatchObject({ fits: false, could: false })
  })
  it('fits when the browser does not say', async () => {
    free(); expect(await spaceFor(900, 1)).toMatchObject({ fits: true, free: null })
    vi.stubGlobal('navigator', {}); expect(await spaceFor(900, 1)).toMatchObject({ fits: true, free: null })
  })
})

describe('what is said of it', () => {
  const r = (over: Partial<CopyResult>): CopyResult => ({ added: [], same: 0, videos: 0, notPhotos: 0, failed: [], full: [], cancelled: false, ...over })
  it.each<[Partial<CopyResult>, string]>([
    [{ added: Array(112).fill('x'), same: 3, videos: 2 }, '112 photos added. 3 were there already. 2 videos left out.'],
    [{ added: ['x'], same: 1, videos: 1, notPhotos: 1 }, '1 photo added. 1 was there already. 1 video left out. 1 other file left out.'],
    [{ same: 4 }, 'No photos added. 4 were there already.'],
    [{ added: ['x'], failed: [{ name: 'a.jpg', why: 'it is empty' }] }, '1 photo added. 1 could not be read: a.jpg (it is empty).'],
    [{ added: ['x'], full: ['b.jpg', 'c.jpg'] }, '1 photo added. There was no room for 2 more: b.jpg, c.jpg.'],
    [{ added: ['x'], cancelled: true }, '1 photo added before you stopped.'],
    [{}, 'No photos added.'],
    [{ known: 3, videos: 1 }, 'Nothing new: 3 photos of this trip already had the dates or places it gives. 1 video left out.'],
    [{ known: 1, added: ['x'] }, '1 photo added.'],
    [{ known: 2, told: ['a.jpg'] }, '1 photo of this trip now has its date or place from Google Photos.'],
  ])('%j', (over, words) => { expect(copySummary(r(over))).toBe(words) })
})
