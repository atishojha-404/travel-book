// Someone's photos: what their folder has for the trip, and copying them into it.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { MediaItem } from '../../src/core/media'
import { folderFromFiles, folderFromHandle, ReadOnlyFolder, type TripFolder } from '../../src/platform/folder'
import { AddingElsewhere, copyIn, lookAt, type Found } from '../../src/platform/friendFolder'
import { scanFolder } from '../../src/platform/scan'
import { Disk, type Step } from '../fixtures/disk'
import { world } from '../fixtures/google-world'

let held = false
beforeEach(() => {
  held = false
  vi.stubGlobal('navigator', { locks: { async request(_n: string, o: { ifAvailable: boolean }, run: (l: object | null) => unknown) {
    expect(o).toEqual({ ifAvailable: true })
    if (held) return run(null)
    held = true
    try { return await run({}) } finally { held = false }
  } } })
})

const open = (d: Disk, name = 'Goa 2024') => folderFromHandle(d.handle(name), true)
const day = (n: number) => `IMG_202411${String(n).padStart(2, '0')}_101500.jpg`
const items = async (f: TripFolder) => (await scanFolder(f)).items
const own = (days: string[], size = 9999): MediaItem[] => days.map((d) => ({ id: d, relPath: `${d}.jpg`, size, kind: 'jpg', takenAt: `${d}T10:00:00`, camera: 'C', orientation: 1, width: 1, height: 1 }))
const all = (f: Found) => [...f.near.photos, ...f.undated.photos, ...f.far.photos]
const paths = (g: { photos: { relPath: string }[] }) => g.photos.map((p) => p.relPath)
/** Looks and copies everything. */
async function bring(trip: Disk, friend: Disk, name = 'Goa', opts = {}) {
  const f = await lookAt(open(friend, name), open(trip), await items(open(trip)))
  return { found: f, ...await copyIn(open(trip), 'Ravi', all(f), opts) }
}
const sidecar = (title: string, utc = 1730780100) => JSON.stringify({ title, photoTakenTime: { timestamp: String(utc) }, geoData: { latitude: 27.7, longitude: 85.3, altitude: 0 } })

describe('what is there', () => {
  test('the trip\'s days with one before and after, those without a day, and the rest', async () => {
    const friend = new Disk(Object.fromEntries([1, 3, 4, 9, 10, 11].map((n) => [`DCIM/${day(n)}`, `photo ${n}`])))
    friend.put('beach.jpg', 'no date'); friend.put('clip.mp4', 'v'); friend.put('a.zip', 'z'); friend.put('gone.jpg', ''); friend.put('x/gone.jpg', '')
    for (const p of ['travelbook.json', 'exports/a.png', 'stickers/b.png', 'versions/c.json', '.hidden/d.jpg', '._e.jpg']) friend.put(p, 'theirs')
    const f = await lookAt(open(friend, 'Ravi'), open(new Disk()), own(['2024-11-04', '2024-11-09']))
    expect([paths(f.near), paths(f.undated), paths(f.far)]).toEqual([[3, 4, 9, 10].map((n) => `DCIM/${day(n)}`), ['beach.jpg'], [1, 11].map((n) => `DCIM/${day(n)}`)])
    expect(f).toMatchObject({ photos: 7, same: 0, tripDays: ['2024-11-04', '2024-11-09'], friendDays: ['2024-11-01', '2024-11-11'], videos: 1, zips: 1, near: { bytes: 29 }, undated: { bytes: 7 } })
    expect(f.failures.map((x) => x.id).sort()).toEqual(['gone.jpg', 'x/gone.jpg'])
  })
  test('the trip\'s days go by its corrected clocks', async () => {
    const f = await lookAt(open(new Disk({ [day(4)]: 'x' })), open(new Disk()), own(['2024-11-07']), { offsets: { C: -2 * 24 * 60 } })
    expect([f.tripDays, paths(f.near)]).toEqual([['2024-11-05', '2024-11-05'], [day(4)]])
  })
  test('the trip\'s days are those of the owner\'s photos, and of a friend\'s only where the owner\'s have none', async () => {
    const [mine, ravis, sent] = own(['2024-11-05', '2021-03-03', '2024-11-06']), his = { ...ravis, from: 'Ravi/' }
    const look = (all: MediaItem[]) => lookAt(open(new Disk({ [day(5)]: 'x', 'IMG_20230101_101500.jpg': 'y' })), open(new Disk()), all)
    const f = await look([mine, his])
    expect([f.tripDays, paths(f.near)]).toEqual([['2024-11-05', '2024-11-05'], [day(5)]])
    expect((await look([his, { ...sent, takenAt: null, relPath: 'sent.jpg' }])).tripDays).toEqual(['2021-03-03', '2021-03-03'])
  })
  test('how many of those that are there already are of the trip\'s days', async () => {
    const trip = new Disk({ [day(5)]: 'mine', [`Ravi/${day(6)}`]: 'his 6', 'Ravi/IMG_20210303_101500.jpg': 'old' })
    const f = await lookAt(open(new Disk({ [day(6)]: 'his 6', 'IMG_20210303_101500.jpg': 'old', 'IMG_20210304_101500.jpg': 'older' })), open(trip), (await items(open(trip))).map((i) => (i.relPath.startsWith('Ravi') ? { ...i, from: 'Ravi/' } : { ...i, takenAt: '2024-11-05T10:00:00' })))
    expect([f.same, f.sameNear, f.far.photos.length]).toEqual([2, 1, 1])
  })
  test('across the turn of a year', async () => {
    const f = await lookAt(open(new Disk({ 'IMG_20241231_101500.jpg': 'x', 'IMG_20241230_101500.jpg': 'y' })), open(new Disk()), own(['2025-01-01']))
    expect(paths(f.near)).toEqual(['IMG_20241231_101500.jpg'])
  })
  test('a trip without days takes every day', async () => {
    const f = await lookAt(open(new Disk({ [day(1)]: 'x', 'b.jpg': 'y' })), open(new Disk()), [])
    expect([f.tripDays, paths(f.near), paths(f.undated), f.far.photos]).toEqual([null, [day(1)], ['b.jpg'], []])
  })
  test('exact copies of the trip\'s photos are counted, and one of the same size is not taken for one', async () => {
    const trip = new Disk({ 'mine/a.jpg': 'same', 'b.jpg': 'diff' })
    const f = await lookAt(open(new Disk({ 'x.jpg': 'same', 'y.jpg': 'DIFF' })), open(trip), await items(open(trip)))
    expect([f.same, f.photos, paths(f.undated)]).toEqual([1, 2, ['y.jpg']])
  })
  test.each([['looked at', 0], ['copied', 1]])('among many of one size each is opened a few times only when %s, and a stop is heard at once', async (_what, copying) => {
    const many = (who: string) => new Disk(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${i}.jpg`, `${who} ${String(i).padStart(2, '0')}`])))
    const trip = many('t'), friend = many('f'), known = await items(open(trip)), f = await lookAt(open(friend), open(trip), known)
    const run = (signal?: AbortSignal) => (copying ? copyIn(open(trip), 'Ravi', all(f), { signal }) : lookAt(open(friend), open(trip), known, { signal }))
    let reads = 0
    const c = new AbortController()
    trip.before = (s, p) => { if (s === 'read' && !p.includes('/') && ++reads === (copying ? 65 : 5)) c.abort() }
    if (copying) expect(await run(c.signal)).toMatchObject({ cancelled: true, added: [] })
    else await expect(run(c.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(reads).toBe(copying ? 65 : 5)
    trip.before = (s, p) => { if (s === 'read' && !p.includes('/')) reads++ }
    reads = 0
    const r = await run()
    expect([r.same, reads <= 180]).toEqual([0, true])
  })
  test('photos of one size that begin alike are still told apart', async () => {
    const body = (end: string) => 'x'.repeat(20_000) + end, trip = new Disk({ '1.jpg': body('1'), '2.jpg': body('2') })
    const f = await lookAt(open(new Disk({ 'a.jpg': body('2'), 'b.jpg': body('3') })), open(trip), await items(open(trip)))
    expect([f.same, paths(f.undated)]).toEqual([1, ['b.jpg']])
  })
  test('folders called as the app\'s own are left out only of a trip of this app', async () => {
    const theirs = { 'exports/IMG_1.jpg': '1', 'versions/2.jpg': '22', 'stickers/3.png': '333', 'a.jpg': '4' }
    const f = await lookAt(open(new Disk(theirs)), open(new Disk()), [])
    expect(paths(f.undated).sort()).toEqual(['a.jpg', 'exports/IMG_1.jpg', 'stickers/3.png', 'versions/2.jpg'])
    expect((await copyIn(open(new Disk()), 'Ravi', all(f))).added).toContain('Ravi/exports/IMG_1.jpg')
    expect(paths((await lookAt(open(new Disk({ ...theirs, 'travelbook.json': '{}' })), open(new Disk()), [])).undated)).toEqual(['a.jpg'])
  })
  test('can be stopped', async () => {
    const c = new AbortController(), friend = new Disk({ 'a/1.jpg': '1', 'a/2.jpg': '2' })
    friend.before = (s) => { if (s === 'read') c.abort() }
    await expect(lookAt(open(friend), open(new Disk()), [], { signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
  test('by the plain chooser too', async () => {
    const file = new File(['x'], day(4))
    Object.defineProperty(file, 'webkitRelativePath', { value: `Ravi/DCIM/${day(4)}` })
    const trip = new Disk(), f = await lookAt(folderFromFiles([file]), open(trip), own(['2024-11-04']))
    expect((await copyIn(open(trip), 'Ravi', f.near.photos)).added).toEqual([`Ravi/DCIM/${day(4)}`])
  })
})

describe('copying', () => {
  test('keeps folders, numbers what has a name that is there, and changes nothing of either side', async () => {
    const trip = new Disk({ 'a.jpg': 'mine', 'Ravi/a.jpg': 'older' }), friend = new Disk({ 'a.jpg': 'new', 'DCIM/a.jpg': 'other', 'b.jpg': 'mine' })
    const steps: [number, number][] = []
    const r = await bring(trip, friend, 'Goa', { onProgress: (a: number, b: number) => steps.push([a, b]) })
    expect(r).toMatchObject({ same: 0, failed: [], full: false, cancelled: false, found: { same: 1 } })
    expect(await trip.all()).toEqual({ 'a.jpg': 'mine', 'Ravi/a.jpg': 'older', 'Ravi/a (2).jpg': 'new', 'Ravi/DCIM/a.jpg': 'other' })
    expect(steps).toEqual([[0, 2], [1, 2], [2, 2]])
    expect(friend.modes).toEqual([])
    expect((await bring(trip, friend)).added).toEqual([])
  })
  test('IMG_1.jpg and IMG_1.JPG are both kept, on any drive', async () => {
    for (const folds of [true, false]) {
      const trip = new Disk({}, folds)
      await bring(trip, new Disk({ 'IMG_1.jpg': '1', 'IMG_1.JPG': '2' }))
      expect(Object.values(await trip.all()).sort()).toEqual(['1', '2'])
    }
  })
  test('names that some system refuses are made safe', async () => {
    const file = new File(['x'], 'q')
    Object.defineProperty(file, 'webkitRelativePath', { value: 'Ravi/What?./aux.jpg' })
    const trip = new Disk(), look = () => lookAt(folderFromFiles([file]), open(trip), [])
    expect((await copyIn(open(trip), 'Ravi', (await look()).undated.photos)).added).toEqual(['Ravi/What__/_aux.jpg'])
  })
  test('only one at a time, and what another window added meanwhile is not added twice', async () => {
    const trip = new Disk(), f = await lookAt(open(new Disk({ 'a.jpg': '1', 'b.jpg': '2' })), open(trip), [])
    const first = copyIn(open(trip), 'Ravi', all(f))
    await expect(copyIn(open(trip), 'Ravi', all(f))).rejects.toBeInstanceOf(AddingElsewhere)
    await first
    expect(await copyIn(open(trip), 'Ravi', all(f))).toMatchObject({ added: [], same: 2 })
    expect(await trip.all()).toEqual({ 'Ravi/a.jpg': '1', 'Ravi/b.jpg': '2' })
  })
  test('refuses a trip that is read-only and the app\'s own folders, before anything', async () => {
    const f = await lookAt(open(new Disk({ 'a.jpg': '1' })), open(new Disk()), [])
    await expect(copyIn(folderFromHandle(new Disk().handle(), false), 'Ravi', all(f))).rejects.toBeInstanceOf(ReadOnlyFolder)
    await expect(copyIn(open(new Disk()), 'exports', all(f))).rejects.toThrow('may not add')
  })
  test('an exported picture is no photo of the trip', async () => {
    const trip = new Disk({ 'exports/p1.png': 'pic' })
    expect((await bring(trip, new Disk({ 'p.png': 'pic' }))).added).toEqual(['Ravi/p.png'])
  })
})

describe('where they go', () => {
  const stick = () => new Disk({ 'IMG_1.jpg': 'same', 'IMG_2.jpg': 'two', 'IMG_3.jpg': 'three' })
  test('one photo that is in another folder does not take the others there', async () => {
    const r = await bring(new Disk({ 'Ravi/x.jpg': 'x', 'Ravi/Meera/IMG_1.jpg': 'same' }), stick())
    expect(r.added).toEqual(['Ravi/IMG_2.jpg', 'Ravi/IMG_3.jpg'])
  })
  test('where most of them are, or in the folder made for them, the others follow', async () => {
    expect((await bring(new Disk({ 'Ravi/Phone/IMG_1.jpg': 'same', 'Ravi/Phone/IMG_2.jpg': 'two' }), stick())).added).toEqual(['Ravi/Phone/IMG_3.jpg'])
    expect((await bring(new Disk({ 'Ravi/Goa 2/IMG_1.jpg': 'same' }), stick())).added).toEqual(['Ravi/Goa 2/IMG_2.jpg', 'Ravi/Goa 2/IMG_3.jpg'])
  })
  test('never into a folder that is someone else\'s, whatever is there or what theirs is called', async () => {
    const others = ['Ravi/', 'Ravi/Meera/', 'Other/']
    const most = new Disk({ 'Ravi/Meera/IMG_1.jpg': 'same', 'Ravi/Meera/IMG_2.jpg': 'two' })
    expect((await bring(most, stick(), 'Meera', { others })).added).toEqual(['Ravi/IMG_3.jpg'])
    expect((await bring(new Disk({ 'Ravi/Meera/x.jpg': 'x' }), new Disk({ 'meera/a.jpg': 'a', 'b.jpg': 'b' }), 'Meera', { others })).added.sort()).toEqual(['Ravi/Meera 2/b.jpg', 'Ravi/Meera 2/meera/a.jpg'])
  })
  test('a name that cannot be had there means a folder of their own, not a failure each time', async () => {
    const one = { 'IMG_1.jpg': '1', 'IMG_1.jpg.json': sidecar('IMG_1.jpg') }, sub = { 'DCIM/a.jpg': '1', 'DCIM/a.jpg.json': sidecar('a.jpg') }
    for (const [there, friend, at] of [
      [{ 'Ravi/img_1.jpg': '' }, one, 'Ravi/Goa/IMG_1.jpg'],
      [{ 'Ravi/IMG_1.jpg.JSON': '' }, one, 'Ravi/Goa/IMG_1.jpg'],
      [{ 'Ravi/IMG_1.jpg': 'older', 'Ravi/img_1.jpg': '' }, one, 'Ravi/Goa/IMG_1.jpg'],
      [{ 'Ravi/IMG_1.jpg/x.txt': 'x' }, one, 'Ravi/Goa/IMG_1.jpg'],
      [{ 'Ravi/DCIM': 'a file' }, sub, 'Ravi/Goa/DCIM/a.jpg'],
      [{ 'Ravi/dcim': '' }, { 'DCIM/a.jpg': '1' }, 'Ravi/Goa/DCIM/a.jpg'],
    ] as [Record<string, string>, Record<string, string>, string][]) {
      const trip = new Disk(there)
      expect(await bring(trip, new Disk(friend)), JSON.stringify(there)).toMatchObject({ added: [at], failed: [] })
      expect(await trip.all()).toMatchObject(there)
    }
  })
  test('nor is one tried for ever when the person\'s folder is a file', async () => {
    expect(await bring(new Disk({ Ravi: 'a file' }), stick())).toMatchObject({ added: [], failed: [{}, {}, {}] })
  })
})

describe('cut short', () => {
  const four = () => new Disk({ '1.jpg': 'one', '2.jpg': 'two2', '3.jpg': 'three', '4.jpg': 'four44' })
  test('stopped: what came stays, and doing it again brings the rest', async () => {
    const trip = new Disk(), c = new AbortController()
    trip.before = (s, p) => { if (s === 'write' && p.endsWith('3.jpg')) c.abort() }
    expect(await bring(trip, four(), 'Goa', { signal: c.signal })).toMatchObject({ added: ['Ravi/1.jpg', 'Ravi/2.jpg'], cancelled: true, failed: [] })
    expect(Object.keys(await trip.all())).toEqual(['Ravi/1.jpg', 'Ravi/2.jpg'])
    trip.before = () => {}
    expect((await bring(trip, four())).added).toEqual(['Ravi/3.jpg', 'Ravi/4.jpg'])
  })
  test('a full drive ends it', async () => {
    const trip = new Disk()
    trip.room = 9
    expect(await bring(trip, four())).toMatchObject({ added: ['Ravi/1.jpg', 'Ravi/2.jpg'], full: true, cancelled: false, failed: [] })
    expect(await trip.all()).toEqual({ 'Ravi/1.jpg': 'one', 'Ravi/2.jpg': 'two2' })
  })
  test('a stick pulled out: each photo that did not come is named', async () => {
    const trip = new Disk(), friend = four(), f = await lookAt(open(friend), open(trip), [])
    trip.before = (s, p) => { if (s === 'close' && p.endsWith('2.jpg')) friend.before = () => { throw new DOMException('gone', 'NotFoundError') } }
    expect(await copyIn(open(trip), 'Ravi', all(f))).toMatchObject({ added: ['Ravi/1.jpg', 'Ravi/2.jpg'], failed: [{ name: '3.jpg', why: 'it could not be read' }, { name: '4.jpg' }] })
    expect(Object.keys(await trip.all())).toHaveLength(2)
  })
})

describe('Google\'s small files', () => {
  const goa = () => new Disk({ 'IMG_1.jpg': 'ravi1', 'IMG_1.jpg.json': sidecar('IMG_1.jpg'), 'IMG_1-edited.jpg': 'ravi1 edited', 'plain.jpg': 'p', 'other.json': '{"x":1}', 'IMG_9.jpg.json': sidecar('IMG_9.jpg') })
  test('come with their photos, and nothing else does', async () => {
    const trip = new Disk(), r = await bring(trip, goa())
    expect(Object.keys(await trip.all()).sort()).toEqual(['Ravi/IMG_1-edited.jpg', 'Ravi/IMG_1.jpg', 'Ravi/IMG_1.jpg.json', 'Ravi/plain.jpg'])
    expect(r.added).toHaveLength(3)
    expect((await items(open(trip))).find((i) => i.id === 'Ravi/IMG_1.jpg')).toMatchObject({ google: { utc: 1730780100000 }, gps: [27.7, 85.3], standIn: 'Ravi/IMG_1-edited.jpg' })
  })
  test('where a name is there already, all go into a folder of their own with their names, and the same one the next time', async () => {
    const trip = new Disk({ 'Ravi/img_1.jpg': 'older', 'Ravi/Goa/x.jpg': 'also older' }), c = new AbortController()
    trip.before = (s, p) => { if (s === 'make' && p.endsWith('plain.jpg')) c.abort() }
    expect(await bring(trip, goa(), 'Goa', { signal: c.signal })).toMatchObject({ cancelled: true })
    trip.before = () => {}
    expect((await bring(trip, goa())).added).toEqual(['Ravi/Goa 2/plain.jpg'])
    expect(Object.keys(await trip.all()).sort()).toEqual(['Ravi/Goa 2/IMG_1-edited.jpg', 'Ravi/Goa 2/IMG_1.jpg', 'Ravi/Goa 2/IMG_1.jpg.json', 'Ravi/Goa 2/plain.jpg', 'Ravi/Goa/x.jpg', 'Ravi/img_1.jpg'])
    // Another of the same names, another time.
    const again = await bring(trip, new Disk({ 'IMG_1.jpg': 'third', 'IMG_1.jpg.json': sidecar('IMG_1.jpg', 1700000000) }))
    expect(again.added).toEqual(['Ravi/Goa 3/IMG_1.jpg'])
  })
  test('a small file that is there with other words counts as a name that is taken; the same one does not', async () => {
    const other = new Disk({ 'Ravi/IMG_1.jpg.json': sidecar('IMG_1.jpg', 1) })
    expect((await bring(other, goa())).added[0]).toMatch(/^Ravi\/Goa\//)
    const same = new Disk({ 'Ravi/IMG_1.jpg.json': sidecar('IMG_1.jpg') })
    expect((await bring(same, goa())).added[0]).toBe('Ravi/IMG_1-edited.jpg')
  })
  test('what a computer that stopped left in the new folder is filled', async () => {
    const trip = new Disk({ 'Ravi/IMG_1.jpg': 'older', 'Ravi/Goa/IMG_1.jpg.json': sidecar('IMG_1.jpg'), 'Ravi/Goa/IMG_1.jpg': '' })
    await bring(trip, goa())
    expect(await trip.all()).toMatchObject({ 'Ravi/IMG_1.jpg': 'older', 'Ravi/Goa/IMG_1.jpg': 'ravi1' })
  })
  test('so does one of a photo that is not here, where it says that an edited copy may be of that', async () => {
    const trip = new Disk(), friend = new Disk({ 'beach.jpg': 'jpg', 'beach.jpg.json': sidecar('beach.jpg'), 'beach.png.json': sidecar('beach.png', 1600000000), 'beach-edited.jpg': 'of the png' })
    expect((await items(open(friend))).find((i) => i.id === 'beach-edited.jpg')!.google).toBeUndefined()
    await bring(trip, friend)
    expect((await items(open(trip))).find((i) => i.id === 'Ravi/beach-edited.jpg')!.google).toBeUndefined()
    expect(await trip.all()).toHaveProperty(['Ravi/beach.png.json'])
  })
  test.each([
    ['IMG_1.jpg', 'IMG_1.jpg.json', {}, 'IMG_1 (2).jpg'],
    ['IMG_1.jpg', 'IMG_1.jpg.supplemental-metadata.json', {}, 'IMG_1 (2).jpg'],
    ['IMG_1.jpg', 'IMG_1.json', {}, 'IMG_1 (2).jpg'],
    ['IMG_1(1).jpg', 'IMG_1.jpg(1).json', {}, 'IMG_1(1) (2).jpg'],
    [`${'long'.repeat(12)}.jpg`, `${'long'.repeat(12).slice(0, 46)}.json`, {}, `${'long'.repeat(12)} (2).jpg`],
    ['IMG_1-edited.jpg', 'IMG_1.jpg.json', { 'Ravi/IMG_1.jpg': 'older' }, 'IMG_1-edited (2).jpg'],
    ['IMG_10.jpg', 'IMG_1.jpg.json', {}, 'IMG_10.jpg'],
  ] as [string, string, Record<string, string>, string][])('one that is there gives its date to no other photo: %s beside %s', async (name, json, more, as) => {
    const title = json.includes('long') ? name : 'IMG_1.jpg', trip = new Disk({ [`Ravi/${json}`]: sidecar(title, 1577880000), ...more })
    expect((await bring(trip, new Disk({ [name]: 'ravi1' }))).added).toEqual([`Ravi/${as}`])
    const now = await items(open(trip))
    expect(now.find((i) => i.id === `Ravi/${as}`)!.google).toBeUndefined()
    expect(now.every((i) => !i.standIn)).toBe(true)
  })
  test('none is left of a photo that cannot be read', async () => {
    const trip = new Disk(), friend = goa(), f = await lookAt(open(friend), open(trip), [])
    friend.before = (s, p) => { if (s === 'read' && p === 'IMG_1.jpg') throw new DOMException('gone', 'NotReadableError') }
    expect((await copyIn(open(trip), 'Ravi', all(f).filter((p) => p.relPath === 'IMG_1.jpg'))).failed).toEqual([{ name: 'IMG_1.jpg', why: 'it could not be read' }])
    expect(await trip.all()).toEqual({})
  })
  // Whole made-up libraries: what the trip then knows of each photo is what their own folder said.
  test.each([{ rare: false, long: false }, { rare: true, long: false }, { rare: true, long: true }])('nothing is lost or mixed up by copying (%o)', async (o) => {
    for (let seed = 1; seed <= 30; seed++) for (const folds of [false, true]) {
      const w = world(seed, { complete: seed % 2 === 0, numbering: seed % 3 ? 'photo' : 'row', ...o })
      const friend = new Disk(w.tree), trip = new Disk({ 'Ravi/x.jpg': 'older' }, folds), before = await friend.all()
      const r = await bring(trip, friend)
      expect(r.failed, `seed ${seed}`).toEqual([])
      const read = async (d: Disk) => { const got = await d.all(), l = await items(open(d)); return l.map((i) => ({ i, body: got[i.id], by: i.standIn && got[i.standIn] })) }
      const says = (i: MediaItem) => JSON.stringify([i.google, i.gps]), was = new Map<string, Set<string>>(), old = await read(friend), now = (await read(trip)).filter((x) => x.body !== 'older')
      for (const { i, body } of old) was.set(body, (was.get(body) ?? new Set()).add(says(i)))
      expect(now.map((x) => x.body).sort()).toEqual(old.map((x) => x.body).sort())
      for (const { i, body, by } of now) {
        const shot = w.truth.get(body)!
        // In another folder than one of nearly its name it may be told what it could not be before; that has to be right.
        if (!(i.google && i.google.utc === shot.utc)) expect([...was.get(body)!], `seed ${seed}: ${i.id}`).toContain(says(i))
        if (by && !old.some((o) => o.body === body && o.by === by)) expect(w.truth.get(by)!.id, `seed ${seed}: ${i.id}`).toBe(shot.id)
      }
      expect(await friend.all()).toEqual(before)
    }
  }, 120_000)
  test('when only those of some days are copied, each has the date it had, and none gets that of another', async () => {
    let dated = 0
    for (let seed = 1; seed <= 70; seed++) {
      const w = world(seed, { complete: seed % 2 === 0, numbering: seed % 3 ? 'photo' : 'row', rare: seed % 7 !== 0, long: seed % 5 === 0 })
      const friend = new Disk(w.tree), trip = new Disk({ 'Ravi/x.jpg': 'older' }), f = await lookAt(open(friend), open(trip), own(['2023-10-01', '2024-05-01']))
      await copyIn(open(trip), 'Ravi', f.near.photos)
      const got = await trip.all(), known = new Map<string, Set<string>>()
      const says = (i: MediaItem) => JSON.stringify([i.google, i.gps])
      for (const i of await items(open(friend))) { const b = w.tree[i.id]; known.set(b, (known.get(b) ?? new Set()).add(says(i))) }
      for (const i of await items(open(trip))) {
        if (i.id === 'Ravi/x.jpg') continue
        dated++
        expect([...known.get(got[i.id])!], `seed ${seed}: ${i.id}`).toContain(says(i))
      }
    }
    expect(dated).toBeGreaterThan(200)
  }, 120_000)
})

describe('whatever fails, and whenever', () => {
  const mine = { 'a.jpg': 'mine', 'Ravi/IMG_1.jpg': 'older', 'Ravi/plain.jpg': 'also', 'Ravi/plain (2).jpg': '' }
  const theirs = { 'IMG_1.jpg': 'ravi1', 'IMG_1.jpg.json': sidecar('IMG_1.jpg'), 'plain.jpg': 'plain', 'sub/b.jpg': 'bbbbbb', 'a copy.jpg': 'mine' }
  const run = async (trip: Disk, friend: Disk) => { try { await bring(trip, friend) } catch { /* the trip could not be listed */ } }
  const whole = new Set([...Object.values(theirs), ...Object.values(mine)])

  test.each(['NotReadableError', 'NotFoundError', 'QuotaExceededError', 'NoModificationAllowedError', 'NotAllowedError'])('no photo is harmed by %s at any step, once or from then on, and doing it again ends well', async (name) => {
    const count = new Disk(mine)
    let steps = 0
    count.before = () => { steps++ }
    await run(count, new Disk(theirs))
    expect(steps).toBeGreaterThan(40)
    for (let k = 0; k < steps; k++) for (const forever of [false, true]) {
      const trip = new Disk(mine), friend = new Disk(theirs)
      let n = 0
      trip.before = () => { const i = n++; if (i === k || (forever && i > k)) throw new DOMException(name, name) }
      await run(trip, friend)
      const where = `step ${k}${forever ? ' and on' : ''}`, got = await trip.all()
      expect(got, where).toMatchObject(mine['Ravi/plain (2).jpg'] === got['Ravi/plain (2).jpg'] ? mine : { ...mine, 'Ravi/plain (2).jpg': expect.any(String) })
      for (const [p, v] of Object.entries(got)) expect(whole.has(v), `${where}: ${p}`).toBe(true)
      // Empty ones only where the drive let nothing be taken back any more.
      if (!forever) expect(Object.entries(got).filter(([p, v]) => !v && p !== 'Ravi/plain (2).jpg').map(([p]) => p), where).toEqual([])
      expect(await friend.all()).toEqual(theirs)
      trip.before = () => {}
      await bring(trip, friend)
      const end = await trip.all(), values = Object.values(end)
      for (const v of ['ravi1', 'plain', 'bbbbbb']) expect(values.filter((x) => x === v), `${where}: ${v}`).toHaveLength(1)
      expect(Object.entries(end).filter(([p, v]) => !v && !(p in mine)), where).toEqual([])
      expect(end).toMatchObject({ 'a.jpg': 'mine', 'Ravi/IMG_1.jpg': 'older', 'Ravi/plain.jpg': 'also' })
      expect(Object.keys(end).filter((p) => p.endsWith('.json')).every((p) => end[p.slice(0, -5)] === 'ravi1'), where).toBe(true)
    }
  }, 120_000)
  test('nor by another program that puts a file in the place at any step but the last', async () => {
    for (const step of ['look', 'make', 'read', 'open', 'write'] as Step[]) for (let k = 0; k < 12; k++) {
      const trip = new Disk(mine), put: string[] = []
      let n = 0
      trip.before = (s, p) => { if (s === step && /Ravi\/.*\./.test(p) && !(p in mine) && n++ === k) { trip.put(p, `theirs ${k}`); put.push(p) } }
      await bring(trip, new Disk(theirs))
      const got = await trip.all()
      for (const p of put) expect(got[p], `${step} ${k} ${p}`).toBe(`theirs ${k}`)
      expect(got).toMatchObject({ 'a.jpg': 'mine', 'Ravi/IMG_1.jpg': 'older', 'Ravi/plain.jpg': 'also' })
    }
  })
})

test('a drive that takes accents apart: copied to the folder of that name, and the same again finds them', async () => {
  const trip = new Disk({ [day(5)]: 'mine' }); trip.apart = true
  const google = { 'Jos\u00e9 1/caf\u00e9.jpg': 'one', 'Jos\u00e9 1/caf\u00e9.jpg.json': sidecar('caf\u00e9.jpg'), 'Jos\u00e9 1/b.jpg': 'two', 'Jos\u00e9 1/b.jpg.json': sidecar('b.jpg') }
  const friend = new Disk(google), f = await lookAt(open(friend, 'phone'), open(trip), await items(open(trip)))
  expect((await copyIn(open(trip), 'Jos\u00e9', all(f).slice(0, 1))).added).toHaveLength(1)
  const g = await lookAt(open(friend, 'phone'), open(trip), await items(open(trip)))
  expect(g.same).toBe(1)
  expect((await copyIn(open(trip), 'Jos\u00e9', all(g))).added).toHaveLength(1)
  expect(Object.keys(await trip.all()).map((p) => p.normalize('NFC')).sort()).toEqual([day(5), ...Object.keys(google).map((p) => `Jos\u00e9/${p}`)].sort())
})
