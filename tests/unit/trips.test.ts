// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { newBook, type Book } from '../../src/core/model'
import { deviceFolder } from '../../src/platform/deviceFolder'
import { scanFolder } from '../../src/platform/scan'
import { autosave, cacheThumb, clearFolderAutosaves, findAutosave, loadAutosave, putUserSticker, thumbKey } from '../../src/platform/store'
import { createTrip, deleteTrip, deviceKey, freeName, getPhoto, getTrip, isDeviceKey, listTrips, putPhoto, sweepPhotos, updateTrip, type DeviceTrip } from '../../src/platform/trips'
import { folderNameOf, sameTrip, versionKey } from '../../src/platform/versions'
import { dbs, reset, set, trouble } from './idb-maps'

beforeEach(reset)
const bytes = async (f: Blob | null) => f && Array.from(new Uint8Array(await f.arrayBuffer()))
const photo = (relPath: string, data: number[]) => ({ file: new File([new Uint8Array(data)], relPath, { type: 'image/jpeg', lastModified: 1234 }), meta: { relPath, size: data.length, type: 'image/jpeg', lastModified: 1234 } })
const put = async (t: DeviceTrip, relPath: string, data: number[]) => { const p = photo(relPath, data); await putPhoto(t.id, p.file, p.meta) }
const bookOf = (photos: { relPath: string; size: number }[]): Book => ({ ...newBook('My trip', ''), photos: photos.map((p) => ({ id: p.relPath, takenAt: null, ...p })) })

describe('names', () => {
  it('a taken one gets a number', () => {
    expect(freeName('My trip', [])).toBe('My trip')
    expect(freeName('My trip', ['My trip', 'My trip 2'])).toBe('My trip 3')
    expect(freeName('  ', ['My trip'])).toBe('My trip 2')
    expect(freeName(' Goa | 2024\n', [])).toBe('Goa 2024')
    expect(freeName('x'.repeat(90), [])).toHaveLength(60)
    expect(freeName('नेपाल यात्रा', [])).toBe('नेपाल यात्रा')
  })
})

describe('a trip on the device', () => {
  it('gives a photo back as it was, and null for one it lacks', async () => {
    const t = await createTrip('Goa')
    await put(t, 'a.jpg', [1, 2, 3])
    const f = (await getPhoto(t.id, 'a.jpg'))!
    expect([f.name, f.type, f.lastModified, await bytes(f)]).toEqual(['a.jpg', 'image/jpeg', 1234, [1, 2, 3]])
    expect(await getPhoto(t.id, 'b.jpg')).toBeNull()
    expect((await getTrip(t.id))!.photos.map((p) => p.relPath)).toEqual(['a.jpg'])
  })
  it('keeps the bytes where a browser will not keep a file', async () => {
    trouble.noBlobs = true
    const t = await createTrip('Goa')
    await put(t, 'a.jpg', [4, 5])
    const f = (await getPhoto(t.id, 'a.jpg'))!
    expect([f.name, f.type, await bytes(f)]).toEqual(['a.jpg', 'image/jpeg', [4, 5]])
  })
  it('lists no photo that did not get in', async () => {
    const t = await createTrip('Goa')
    trouble.bytes = 4
    await put(t, 'a.jpg', [1, 2, 3])
    await expect(put(t, 'b.jpg', [1, 2, 3])).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect((await getTrip(t.id))!.photos.map((p) => p.relPath)).toEqual(['a.jpg'])
    expect(await getPhoto(t.id, 'b.jpg')).toBeNull()
  })
  it('that was deleted takes no more photos, and none is left lying', async () => {
    const t = await createTrip('Goa')
    await put(t, 'a.jpg', [1]); await deleteTrip(t.id)
    await expect(put(t, 'b.jpg', [2])).rejects.toMatchObject({ name: 'TripGone' })
    expect([...(dbs.get('travel-book-trip-photos')?.keys() ?? [])]).toEqual([])
    expect(await listTrips()).toEqual([])
  })
  it('photos of no trip are cleared away, those of one never', async () => {
    const t = await createTrip('Goa'); await put(t, 'a.jpg', [1])
    await set('gone/x.jpg', new Blob(['x']), 'travel-book-trip-photos')
    await sweepPhotos()
    expect([...dbs.get('travel-book-trip-photos')!.keys()]).toEqual([`${t.id}/a.jpg`])
  })
  it('newest first, and what is noted about it stays', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') })
    const a = await createTrip('A')
    vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
    const b = await createTrip('A')
    vi.useRealTimers()
    expect(b.name).toBe('A 2')
    await updateTrip(a.id, { placeNoteSeen: true })
    expect((await listTrips()).map((t) => [t.name, !!t.placeNoteSeen])).toEqual([['A 2', false], ['A', true]])
  })
  it('is one trip whatever is added to it', async () => {
    const t = await createTrip('Goa | 24')
    await put(t, 'a.jpg', [1])
    const key = (await scanFolder(deviceFolder((await getTrip(t.id))!), async () => ({ takenAt: null, camera: null, orientation: 1, width: 1, height: 1 }))).key
    await put(t, 'b.jpg', [1, 2])
    const scan = await scanFolder(deviceFolder((await getTrip(t.id))!), async () => ({ takenAt: null, camera: null, orientation: 1, width: 1, height: 1 }))
    expect(scan.key).toBe(key); expect(key).toBe(deviceKey(t))
    expect(scan.items.map((i) => [i.relPath, i.size])).toEqual([['a.jpg', 1], ['b.jpg', 2]])
    expect(folderNameOf(key)).toBe('Goa 24'); expect(isDeviceKey(key)).toBe(true); expect(isDeviceKey('Goa|2|3')).toBe(false)
    const folder = deviceFolder(t)
    expect([folder.name, folder.canWrite, folder.device]).toEqual(['Goa 24', false, t.id])
    await expect(folder.writeFile('travelbook.json', '')).rejects.toThrow()
  })
})

describe('trips and folders of the same name', () => {
  const photos = [{ relPath: 'a.jpg', size: 3 }, { relPath: 'b.jpg', size: 4 }]
  it('neither finds, clears nor claims what is the other\'s', async () => {
    const t = await createTrip('My trip'), key = deviceKey(t), folder = 'My trip|2|7', book = bookOf(photos)
    await autosave(key, { ...book, title: 'device' })
    expect(await findAutosave('My trip', folder, () => true)).toBeNull()
    await clearFolderAutosaves('My trip', folder, () => true)
    expect((await loadAutosave(key))!.book.title).toBe('device')
    await autosave(folder, { ...book, title: 'folder' })
    expect((await findAutosave('My trip', key, () => true))!.book.title).toBe('device')
    expect(sameTrip({ folderKey: key, photos: book.photos }, { folderKey: folder, photos: book.photos })).toBe(false)
    expect(sameTrip({ folderKey: key, photos: [] }, { folderKey: key, photos: book.photos })).toBe(true)
  })
  it('deleting one takes all that is its own and nothing else', async () => {
    const a = await createTrip('My trip'), b = await createTrip('My trip 2')
    for (const t of [a, b]) {
      await put(t, 'a.jpg', [1, 2, 3])
      await autosave(deviceKey(t), bookOf(photos))
      await putUserSticker(deviceKey(t), 's1', new Blob(['x']))
      await cacheThumb(thumbKey(deviceKey(t), photos[0]), { id: 'a.jpg' } as never)
      await set(versionKey(t.name, `v-${t.id}`), { id: `v-${t.id}`, folderName: t.name, folderKey: deviceKey(t), savedAt: '2026-12-23T10:00:00Z', reason: 'auto', pages: 0, book: bookOf(photos) }, 'travel-book-versions')
    }
    await autosave('My trip|2|7', bookOf(photos))
    await cacheThumb(thumbKey('My trip', photos[0]), { id: 'a.jpg' } as never)
    await deleteTrip(a.id)
    expect((await listTrips()).map((t) => t.name)).toEqual(['My trip 2'])
    const left = [...dbs.values()].flatMap((d) => [...d.keys()].map(String))
    expect(left.filter((k) => k.includes(a.id))).toEqual([])
    expect(left.filter((k) => k.includes(b.id)).length).toBe(6) // record, photo, draft, sticker, thumbnail, version
    expect(left).toContain('My trip|2|7'); expect(left).toContain('My trip|a.jpg|3')
  })
  it('that could not be deleted goes on keeping what is done in it', async () => {
    const t = await createTrip('Goa'), k = deviceKey(t)
    trouble.undeletable = ['travel-book-trips']
    await expect(deleteTrip(t.id)).rejects.toBeTruthy()
    expect((await listTrips()).map((x) => x.name)).toEqual(['Goa'])
    await autosave(k, bookOf([])); expect(await loadAutosave(k)).not.toBeNull()
    await putUserSticker(k, 's', new Blob(['x']))
    await deleteTrip(t.id); await expect(autosave(k, bookOf([]))).rejects.toThrow('deleted') // and once it is, not
  })
})
