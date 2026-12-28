// @vitest-environment happy-dom
// Downloads that overlap: two people's with the same names, or the same photo twice. Nothing may be lost, and no photo
// may get the date or place of another.
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { copyPhotos, copySummary } from '../../src/platform/copyPhotos'
import { deviceFolder } from '../../src/platform/deviceFolder'
import { folderFromFiles } from '../../src/platform/folder'
import { readZips } from '../../src/platform/incoming'
import { scanFolder, type ScanProgress } from '../../src/platform/scan'
import { createTrip, getPhoto, getTrip, type DeviceTrip } from '../../src/platform/trips'
import { reset } from './idb-maps'
import { sidecar } from '../fixtures/takeout'
import { zipFile, type Entry } from '../fixtures/zip'

let trip: DeviceTrip
beforeEach(async () => { reset(); trip = await createTrip('Goa') })
const G = 'Takeout/Google Photos/'
const NONE = { takenAt: null, camera: null, orientation: 1, width: 1, height: 1 }
const HIS = '2024-11-05T04:15:00', HERS = '2024-11-09T04:15:00'
const ms = (t: string) => Date.parse(`${t}Z`)
const one = (path: string, data: string, when?: string, gps?: [number, number]): Entry[] =>
  [{ name: path, data }, ...(when ? [{ name: `${path}.json`, data: sidecar(path.slice(path.lastIndexOf('/') + 1), when, gps) }] : [])]
async function brought(files: File[], keys?: string[]) {
  const z = await readZips(files), { photos, left } = z.take(keys ?? z.folders.map((f) => f.key))
  const r = await copyPhotos((await getTrip(trip.id))!, photos, { left })
  const all: Record<string, number | undefined> = {}
  for (const p of (await getTrip(trip.id))!.photos) all[await (await getPhoto(trip.id, p.relPath))!.text()] = p.google?.utc
  return { z, r, left, all }
}
function unpacked(files: Record<string, string>) {
  return folderFromFiles(Object.entries(files).map(([path, body]) => {
    const f = new File([body], path.split('/').pop()!)
    Object.defineProperty(f, 'webkitRelativePath', { value: `Trip/${path}` })
    return f
  }))
}
const scanned = async (files: Record<string, string>, exif = async () => NONE as Awaited<ReturnType<typeof import('../../src/core/media').readExif>>) => scanFolder(unpacked(files), exif)

describe('two downloads with the same names', () => {
  const names: [string, string, string][] = [
    ['two Takeouts', 'takeout-20250110T101500Z-001.zip', 'takeout-20250111T090000Z-001.zip'], ['zips called anything', 'his.zip', 'hers.zip'], ['numbered like parts, without a time', 'Photos-001.zip', 'Photos-002.zip'],
  ]
  it.each(names)('%s: each photo has its own day and place', async (_n, a, b) => {
    const { all, r } = await brought([zipFile(a, one(`${G}Goa/IMG_1.jpg`, 'his', HIS, [15.5, 73.8])), zipFile(b, one(`${G}Goa/IMG_1.jpg`, 'hers', HERS, [27.7, 85.3]))])
    expect(all).toStrictEqual({ his: ms(HIS), hers: ms(HERS) })
    expect(r.added.length).toBe(2)
    expect((await scanFolder(deviceFolder(trip), async () => NONE)).items.map((i) => i.gps).sort()).toEqual([[15.5, 73.8], [27.7, 85.3]])
  })
  it('an edited copy replaces only the original of its own download', async () => {
    for (const p of [`${G}Goa/`, '']) {
      reset(); trip = await createTrip('Goa')
      const { all, left } = await brought([zipFile('his.zip', [...one(`${p}IMG_1.jpg`, 'his'), ...one(`${p}IMG_1-edited.jpg`, 'his, edited')]), zipFile('hers.zip', one(`${p}IMG_1.jpg`, 'hers!'))])
      expect(Object.keys(all).sort()).toEqual(['hers!', 'his, edited'])
      expect(left.edited).toBe(1)
    }
  })
  it('of two originals of one path none gives way to an edited copy, nor gets the JSON', async () => {
    const e = [...one('IMG_1.jpg', 'first', HIS), ...one('IMG_1.jpg', 'second'), ...one('IMG_1-edited.jpg', 'edited')]
    expect((await brought([zipFile('t.zip', e)])).all).toStrictEqual({ first: undefined, second: undefined, edited: undefined })
  })
  it('without a JSON of its own a photo gets no other\'s, and none when two could be it', async () => {
    expect((await brought([zipFile('his.zip', one(`${G}Goa/IMG_1.jpg`, 'his')), zipFile('hers.zip', one(`${G}Goa/IMG_1.jpg`, 'hers', HERS))])).all).toStrictEqual({ his: undefined, hers: ms(HERS) })
    reset(); trip = await createTrip('Goa')
    const json = (when: string) => one(`${G}Goa/IMG_1.jpg`, '', when)[1]
    expect((await brought([zipFile('a.zip', one(`${G}Goa/IMG_1.jpg`, 'his')), zipFile('b.zip', [json(HIS)]), zipFile('c.zip', [json(HERS)])])).all).toStrictEqual({ his: undefined })
  })
  it('parts still find each other, also when two people\'s come together, and one of another time is no part', async () => {
    const p = (when: string) => one(`${G}Goa/IMG_1.jpg`, when === HIS ? 'his' : 'hers', when)
    const [a, aj] = p(HIS), [b, bj] = p(HERS)
    const A = 'takeout-20250110T101500Z-1-', B = 'takeout-20250111T090000Z-1-'
    expect((await brought([zipFile(`${A}001.zip`, [a]), zipFile(`${B}002.zip`, [bj]), zipFile(`${A}002 (1).zip`, [aj]), zipFile(`${B}001.zip`, [b])])).all).toStrictEqual({ his: ms(HIS), hers: ms(HERS) })
    reset(); trip = await createTrip('Goa')
    expect((await brought([zipFile(`${A}001.zip`, [a]), zipFile(`${B}001.zip`, [bj])])).all).toStrictEqual({ his: undefined })
    reset(); trip = await createTrip('Goa')
    expect((await brought([zipFile('one.zip', [a]), zipFile('two.zip', [aj])])).all).toStrictEqual({ his: ms(HIS) })
  })
  it('the same zip chosen twice is one', async () => {
    const e = [...one(`${G}Goa/IMG_1.jpg`, 'his', HIS), ...one(`${G}Goa/IMG_2.jpg`, 'x', HERS)]
    const { all, left } = await brought([zipFile('takeout-20250110T101500Z-001.zip', e), zipFile('takeout-20250110T101500Z-001 (1).zip', e)])
    expect(all).toStrictEqual({ his: ms(HIS), x: ms(HERS) })
    expect(left.twice).toBe(2)
  })
  it('unpacked side by side it is the same', async () => {
    const j = (t: string) => sidecar('IMG_1.jpg', t), p = `${G}Goa/IMG_1`
    const r = await scanned({ [`his/${p}.jpg`]: 'his', [`his/${p}.jpg.json`]: j(HIS), [`his/${p}-edited.jpg`]: 'his, edited', [`hers/${p}.jpg`]: 'hers', [`hers/${p}.jpg.json`]: j(HERS) })
    expect(r.items.map((i) => [i.id, i.google?.utc, i.standIn])).toEqual([
      [`hers/${p}.jpg`, ms(HERS), undefined], [`his/${p}-edited.jpg`, ms(HIS), undefined], [`his/${p}.jpg`, ms(HIS), `his/${p}-edited.jpg`],
    ])
    expect((await scanned({ [`his/${p}.jpg`]: 'his', [`hers/${p}.jpg`]: 'hers', [`x/${p}.jpg.json`]: j(HERS) })).items.map((i) => i.google)).toEqual([undefined, undefined])
  })
})

describe('the same photo twice', () => {
  it('only when it holds the same: a namesake of equal size is another', async () => {
    const both = (a: string, b: string) => [zipFile('t.zip', [...one(`${G}Goa/a.jpg`, a, HIS), ...one(`${G}Nepal/a.jpg`, b, HERS)])]
    expect((await brought(both('goa!!', 'nepal'))).all).toStrictEqual({ 'goa!!': ms(HIS), nepal: ms(HERS) })
    reset(); trip = await createTrip('Goa')
    const { all, r } = await brought(both('same', 'same'))
    expect(Object.keys(all)).toEqual(['same'])
    expect(copySummary(r)).toContain('1 photo came more than once, and is used once.')
  })
  it('in a folder contents are compared too', async () => {
    const f = (a: string, b: string) => ({ [`${G}Goa/a.jpg`]: a, [`${G}Goa/a.jpg.json`]: sidecar('a.jpg', HIS), [`${G}Photos from 2024/a.jpg`]: b, [`${G}Photos from 2024/a.jpg.json`]: sidecar('a.jpg', HIS) })
    expect((await scanned(f('one', 'two'))).items.map((i) => i.standIn)).toEqual([undefined, undefined])
    expect((await scanned(f('one', 'one and more'))).items.map((i) => i.standIn)).toEqual([undefined, undefined])
    expect((await scanned(f('one and more', 'one'))).items.map((i) => i.standIn)).toEqual([undefined, undefined])
    expect((await scanned(f('one', 'one'))).items.map((i) => i.standIn)).toEqual([undefined, `${G}Goa/a.jpg`])
  })
  it('in a folder also when its name was cut short, if the title in the JSON bears it out', async () => {
    const long = 'Holiday_in_the_mountains_with_everyone_from_home', p = `${long.slice(0, 47)}.jpg`, j = `${long.slice(0, 46)}.json`
    const files = (title: string) => Object.fromEntries(['Goa', 'Photos from 2024'].flatMap((d) => [[`${G}${d}/${p}`, 'same'], [`${G}${d}/${j}`, sidecar(title, HIS)]]))
    expect((await scanned(files(`${long}.jpg`))).items.map((i) => i.standIn)).toEqual([undefined, `${G}Goa/${p}`])
    expect((await scanned(files('Another.jpg'))).items.map((i) => i.standIn ?? i.google)).toEqual([undefined, undefined])
  })
  it('has the date of the other where only that has a JSON', async () => {
    expect((await brought([zipFile('t.zip', [...one(`${G}Goa/a.jpg`, 'a'), ...one(`${G}Photos from 2024/a.jpg`, 'a', HIS)])])).all).toStrictEqual({ a: ms(HIS) })
    const r = await scanned({ [`${G}Goa/a.jpg`]: 'a', [`${G}Photos from 2024/a.jpg`]: 'a', [`${G}Photos from 2024/a.jpg.json`]: sidecar('a.jpg', HIS) })
    expect(r.items.map((i) => i.google?.utc)).toEqual([ms(HIS), ms(HIS)])
  })
  it('names that differ only in case each have their own', async () => {
    const e = [...one(`${G}Goa/IMG_1.JPG`, 'upper', HIS), ...one(`${G}Goa/IMG_1.jpg`, 'lower', HERS)]
    expect((await brought([zipFile('t.zip', e)])).all).toStrictEqual({ upper: ms(HIS), lower: ms(HERS) })
    reset(); trip = await createTrip('Goa')
    expect((await brought([zipFile('t.zip', [e[0], e[2], e[3]])])).all).toStrictEqual({ upper: undefined, lower: ms(HERS) })
    // Also when the photo a JSON is of lies in another part.
    reset(); trip = await createTrip('Goa')
    expect((await brought([zipFile('takeout-20250110T101500Z-001.zip', [e[0], e[3]]), zipFile('takeout-20250110T101500Z-002.zip', [e[2]])])).all).toStrictEqual({ upper: undefined, lower: ms(HERS) })
    // The JSON files' own names say nothing here; the titles do.
    const odd = (name: string, title: string, t: string): Entry => ({ name: `${G}Goa/${name}`, data: sidecar(title, t) })
    reset(); trip = await createTrip('Goa')
    expect((await brought([zipFile('t.zip', [e[0], e[2], odd('Img_1.jpg.json', 'IMG_1.JPG', HIS), odd('img_1.jpg.json', 'IMG_1.jpg', HERS)])])).all).toStrictEqual({ upper: ms(HIS), lower: ms(HERS) })
  })
  it('a damaged edited copy gives way to its original, and is named', async () => {
    const { all, r } = await brought([zipFile('t.zip', [...one(`${G}Goa/a.jpg`, 'fine', HIS), { name: `${G}Goa/a-edited.jpg`, data: 'x'.repeat(99), deflate: true, says: { size: 5 } }])])
    expect(all).toStrictEqual({ fine: ms(HIS) })
    expect(copySummary(r)).toBe('1 photo added. 1 could not be read: a-edited.jpg (it is damaged, or was not downloaded completely).')
  })
})

describe('what is no edit, and no Google download', () => {
  it('"-beach" and other words that are not Google\'s leave both', async () => {
    expect(Object.keys((await brought([zipFile('t.zip', [...one(`${G}Goa/goa.jpg`, 'a', HIS), ...one(`${G}Goa/goa-beach.jpg`, 'b')])])).all).sort()).toEqual(['a', 'b'])
  })
  it('JSON files of something else change nothing in a folder', async () => {
    const files = { 'x/a.jpg': 'a', 'x/a.jpg.json': '{"rating":5}', 'x/a.mp4': 'v', 'x/a-edited.jpg': 'b', 'y/a.jpg': 'a', 'y/a.jpg.json': '{"rating":5}' }
    const r = await scanned(files)
    expect([r.videos, r.items.map((i) => i.standIn ?? i.google)]).toEqual([['x/a.mp4'], [undefined, undefined, undefined]])
    const real = await scanned({ ...files, 'x/a.jpg.json': sidecar('a.jpg', HIS) })
    expect([real.videos, real.items.find((i) => i.id === 'x/a.jpg')!.standIn]).toEqual([[], 'x/a-edited.jpg'])
  })
  it('a photo\'s own place and date are not replaced', async () => {
    const own = { ...NONE, takenAt: '2024-01-01T10:00:00', gps: [1, 2] as [number, number] }
    const files = { 'a.jpg': 'a', 'a.jpg.json': sidecar('a.jpg', HIS, [27.7, 85.3]) }
    expect((await scanned(files, async () => own)).items[0]).toMatchObject({ gps: [1, 2], takenAt: own.takenAt })
    expect((await scanned(files, async () => ({ ...own, takenAt: null }))).items[0]).toMatchObject({ gps: [1, 2], google: { utc: ms(HIS) } })
  })
})

describe('whole years and albums', () => {
  const folders = async (...files: [string, Entry[]][]) => (await readZips(files.map(([n, e]) => zipFile(n, e)))).folders.map((f) => [f.name, f.year, f.again])
  it('an album named like a year is one, unless its photos are seen in another folder', async () => {
    expect(await folders(['t.zip', [...one(`${G}Summer in Goa 2024/a.jpg`, 'a'), ...one(`${G}Nepal/b.jpg`, 'b')]])).toEqual([['Nepal', false, false], ['Summer in Goa 2024', false, false]])
    expect(await folders(['t.zip', [...one(`${G}Kuvat vuodelta 2024/a.jpg`, 'a'), ...one(`${G}Nepal/a.jpg`, 'a')]])).toEqual([['Nepal', false, true], ['Kuvat vuodelta 2024', true, true]])
    // Of two that are both named so the one with more is the year.
    expect(await folders(['t.zip', [...one(`${G}Kuvat vuodelta 2024/a.jpg`, 'a'), ...one(`${G}Kuvat vuodelta 2024/b.jpg`, 'b'), ...one(`${G}Goa 2024/a.jpg`, 'a')]])).toEqual([['Goa 2024', false, true], ['Kuvat vuodelta 2024', true, true]])
  })
  it('Google\'s wording is a year whatever lies in it, but is not said to repeat what was not seen', async () => {
    expect(await folders(['t.zip', [...one(`${G}Photos from 2024/b.jpg`, 'b'), { name: `${G}Photos from 2024/b.json`, data: '{}' }, ...one(`${G}Nepal/a.jpg`, 'a')]])).toEqual([['Nepal', false, false], ['Photos from 2024', true, false]])
  })
})

describe('names alike for 46 letters, and numbered ones', () => {
  const L = 'Holiday_in_the_mountains_with_everyone_from_hom', C = L.slice(0, 46) // 47 letters, as Google leaves of a longer name
  const js = (name: string, title: string, when: string): Entry => ({ name: `${G}Goa/${name}.json`, data: sidecar(title, when) })
  const pic = (name: string, data = name): Entry => ({ name: `${G}Goa/${name}`, data })
  /** Zipped, then in a folder: the time each photo gets. */
  const times = async (...e: Entry[]) => {
    reset(); trip = await createTrip('Goa')
    const zipped = (await brought([zipFile('t.zip', e)])).all
    const items = (await scanned(Object.fromEntries(e.map((x) => [x.name as string, x.data as string])))).items
    expect(Object.fromEntries(items.map((i) => [i.id.slice(i.id.lastIndexOf('/') + 1), i.google?.utc]))).toStrictEqual(zipped)
    return zipped
  }
  it('a numbered photo never has the JSON of the name without its number', async () => {
    expect(await times(pic(`${L}.jpg`), pic(`${L}(1).jpg`), js(C, `${L}e.jpg`, HIS))).toStrictEqual({ [`${L}.jpg`]: ms(HIS), [`${L}(1).jpg`]: undefined })
    expect(await times(pic(`${L}.jpg`), pic(`${L}(1).jpg`), js(C, `${L}e.jpg`, HIS), js(`${C}(1)`, `${L}e.jpg`, HERS))).toStrictEqual({ [`${L}.jpg`]: ms(HIS), [`${L}(1).jpg`]: ms(HERS) })
    // Nor the other way round.
    expect(await times(pic(`${L}.jpg`), js(C, `${L}(1).jpg`, HERS))).toStrictEqual({ [`${L}.jpg`]: undefined })
  })
  it('one that has a number of its own may still have a JSON that says so', async () => {
    expect(await times(pic('beach(1).jpg'), js('beach(1)', 'beach(1).jpg', HIS))).toStrictEqual({ 'beach(1).jpg': ms(HIS) })
  })
  it('of several names that a cut one may be of, the title has to tell; numbers say nothing then', async () => {
    const a = `${C}a.jpg`, b = `${C}b.jpg`, b1 = `${C}b(1).jpg`, c = `${C}.jpg`
    expect(await times(pic(a), pic(b), pic(b1), js(C, a, HIS), js(`${C}(1)`, b, HERS))).toStrictEqual({ [a]: ms(HIS), [b]: undefined, [b1]: undefined })
    expect(await times(pic(a), pic(c), js(C, a, HIS))).toStrictEqual({ [a]: ms(HIS), [c]: undefined }) // the other is too short to be cut
    expect(await times(pic(a), pic(c), js(C, c, HIS))).toStrictEqual({ [a]: undefined, [c]: ms(HIS) })
  })
  it('of a JPG and a HEIC of one name only the one the JSON names', async () => {
    expect(await times(pic(`${L}.jpg`), pic(`${L}.heic`), js(C, `${L}e.jpg`, HIS))).toStrictEqual({ [`${L}.jpg`]: ms(HIS), [`${L}.heic`]: undefined })
    expect(await times(pic('a.jpg'), pic('a.heic'), js('a', 'a.heic', HIS))).toStrictEqual({ 'a.jpg': undefined, 'a.heic': ms(HIS) })
  })
  it('an edit of a photo that is itself called "beach(1)" is one, and has its date', async () => {
    const e = [...one(`${G}Goa/beach(1).jpg`, 'original', HIS), pic('beach(1)-edited.jpg', 'edited'), ...one(`${G}Goa/beach.jpg`, 'other', HERS)]
    const { all, left } = await brought([zipFile('t.zip', e)])
    expect([all, left.edited]).toStrictEqual([{ edited: ms(HIS), other: ms(HERS) }, 1])
    const r = await scanned(Object.fromEntries(e.map((x) => [x.name as string, x.data as string])))
    expect(r.items.map((i) => [i.id.slice(i.id.lastIndexOf('/') + 1), i.google?.utc, i.standIn])).toEqual([
      ['beach.jpg', ms(HERS), undefined], ['beach(1)-edited.jpg', ms(HIS), undefined], ['beach(1).jpg', ms(HIS), `${G}Goa/beach(1)-edited.jpg`],
    ])
  })
})

describe('an album and its year', () => {
  it('an edited copy in both is offered once in a folder, with its original\'s date', async () => {
    const files = Object.fromEntries(['Goa', 'Photos from 2024'].flatMap((d) => [[`${G}${d}/a.jpg`, 'original'], [`${G}${d}/a.jpg.json`, sidecar('a.jpg', HIS)], [`${G}${d}/a-edited.jpg`, 'edited']]))
    const { items } = await scanned(files)
    expect(items.filter((i) => !i.standIn).map((i) => i.id)).toEqual([`${G}Goa/a-edited.jpg`])
    expect(items.map((i) => i.google?.utc)).toEqual(Array(4).fill(ms(HIS)))
    // Not where nothing of Google's says that it is an edited copy.
    expect((await scanned(Object.fromEntries(Object.entries(files).filter(([p]) => !/json$/.test(p))))).items.filter((i) => i.standIn)).toEqual([])
  })
  it('a year folder that is not ticked still says when its photos were taken', async () => {
    const e = [...one(`${G}Goa/a.jpg`, 'a'), ...one(`${G}Photos from 2024/a.jpg`, 'a', HIS), ...one(`${G}Photos from 2024/b.jpg`, 'b', HERS)]
    const { all, left } = await brought([zipFile('t.zip', e)], ['Google Photos/Goa'])
    expect(all).toStrictEqual({ a: ms(HIS) })
    expect(left).toMatchObject({ twice: 0, edited: 0 })
  })
  it('one not ticked stands in for none', async () => {
    const e = ['Goa', 'Hampi', 'Nepal'].flatMap((d) => one(`${G}${d}/a.jpg`, 'a', HIS))
    const { all, left } = await brought([zipFile('t.zip', e)], ['Google Photos/Hampi', 'Google Photos/Nepal'])
    expect([all, left.twice]).toStrictEqual([{ a: ms(HIS) }, 1])
  })
})

describe('comparing in an opened folder', () => {
  const big = (n: number, at?: number) => { const b = new Uint8Array(n); if (at !== undefined) b[at] = 1; return b }
  async function pair(x: Uint8Array<ArrayBuffer>, y: Uint8Array<ArrayBuffer>, onProgress?: ScanProgress) {
    const j = sidecar('a.jpg', HIS)
    let read = 0
    const files = ([[`${G}Goa/a.jpg`, x], [`${G}Goa/a.jpg.json`, j], [`${G}Photos from 2024/a.jpg`, y], [`${G}Photos from 2024/a.jpg.json`, j]] as const).map(([path, body]) => {
      const f = new File([body], path.split('/').pop()!), slice = f.slice.bind(f)
      f.slice = (from = 0, to = f.size) => { read += Math.min(to, f.size) - from; return slice(from, to) }
      Object.defineProperty(f, 'webkitRelativePath', { value: `Trip/${path}` })
      return f
    })
    const r = await scanFolder(folderFromFiles(files), async () => NONE, onProgress)
    return { twice: r.items.filter((i) => i.standIn).length, items: r.items.length, read }
  }
  const MB = 1 << 20
  it('small ones whole; of others 16 samples, with the first and the last bytes', async () => {
    expect((await pair(big(60_000), big(60_000, 30_001))).twice).toBe(0)
    for (const at of [0, 5 * MB - 1, Math.round((5 * MB - 4096) / 15)]) expect((await pair(big(5 * MB), big(5 * MB, at))).twice, `${at}`).toBe(0)
    expect(await pair(big(5 * MB), big(5 * MB))).toEqual({ twice: 1, items: 2, read: 2 * 16 * 4096 })
    // A difference between the samples goes unseen: that photo is set aside, and still there to be picked.
    expect(await pair(big(5 * MB), big(5 * MB, 5000))).toMatchObject({ twice: 1, items: 2 })
  })
  it('however large', async () => expect((await pair(big(60_000_000), big(60_000_000))).twice).toBe(1))
  it('a count moves meanwhile', async () => {
    const calls: [string, number, number | null][] = []
    await pair(big(10), big(10), (...c) => calls.push(c))
    expect(calls.filter(([p]) => p === 'comparing')).toEqual([['comparing', 0, 2], ['comparing', 1, 2], ['comparing', 2, 2]])
    expect(calls.at(-1)).toEqual(['reading', 2, 2])
    calls.length = 0
    await scanFolder(unpacked({ 'a/x.jpg': 'x', 'b/x.jpg': 'x' }), async () => NONE, (...c) => calls.push(c))
    expect(calls.some(([p]) => p === 'comparing')).toBe(false)
  })
})

/** The same numbers each time. */
function random(seed: number) {
  let s = seed
  return (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) }
}
describe('many made-up downloads', () => {
  it('every photo arrives or is accounted for, and has only its own date', async () => {
    let dated = 0, edits = 0, twins = 0
    for (let seed = 1; seed <= 300; seed++) {
      reset(); trip = await createTrip('Goa')
      const rnd = random(seed * 7919), files: File[] = [], truth = new Map<string, number>(), tree: Record<string, string> = {}
      const shown = new Set<string>(), originals = new Map<string, string>() // original's body → its edited copy's
      for (let who = 0; who < 1 + rnd(3); who++) {
        const parts: Entry[][] = Array.from({ length: 1 + rnd(3) }, () => []), stamped = rnd(2) === 0
        const place = (e: Entry, i = rnd(parts.length)) => { parts[i].push(e); return i }
        for (let n = 0; n < 1 + rnd(5); n++) {
          const name = `IMG_${rnd(3)}`, ext = ['jpg', 'JPG'][rnd(2)], dir = `${G}${['Goa', 'Nepal 2024'][rnd(2)]}/`, path = `${dir}${name}.${ext}`
          if (parts.some((p) => p.some((e) => e.name === path))) continue
          const body = `${who}/${seed}/${n}/${path.length}`.padEnd(24, '.'), utc = ms(HIS) + (seed * 100 + who * 10 + n) * 60_000
          truth.set(body, utc); shown.add(body)
          place({ name: path, data: body })
          const json: Entry = { name: `${path}.json`, data: sidecar(`${name}.${ext}`, new Date(utc).toISOString().slice(0, 19)) }
          if (rnd(4)) place(json)
          const year = `${G}Photos from 2024/${name}.${ext}` // one of a name in each download, as Google numbers others
          if (rnd(3) === 0 && !parts.some((p) => p.some((e) => e.name === year))) { place({ name: year, data: body }); if (rnd(2)) place({ ...json, name: `${year}.json` }) }
          if (rnd(4) === 0) { const e = `${body} edited`; truth.set(e, utc); shown.add(e); originals.set(body, e); place({ name: `${dir}${name}-edited.${ext}`, data: e }) }
          if (rnd(6) === 0) { const e = `${body} beach`; truth.set(e, NaN); shown.add(e); place({ name: `${dir}${name}-beach.${ext}`, data: e }) }
        }
        parts.forEach((p, i) => {
          const base = stamped ? `takeout-2025011${who}T101500Z-00${i + 1}` : `w${who}p${i}`
          files.push(zipFile(`${base}.zip`, p))
          for (const e of p) tree[`${base}/${e.name as string}`] = e.data as string
        })
      }
      const { all, r } = await brought(files)
      const check = (body: string, utc: number | undefined) => { if (utc !== undefined) { dated++; expect(utc, `seed ${seed}: ${body}`).toBe(truth.get(body)) } }
      for (const [body, utc] of Object.entries(all)) check(body, utc)
      const missing = [...shown].filter((b) => !(b in all))
      for (const b of missing) { edits++; expect(originals.get(b)! in all, `seed ${seed}: ${b} is lost`).toBe(true) }
      expect(r.failed).toEqual([])
      expect(r.left!.edited, `seed ${seed}`).toBeGreaterThanOrEqual(missing.length)
      twins += r.left!.twice
      // The same, unpacked: everything is there, and one another stands in for has the same in it or is its edited copy.
      const folder = await scanned(tree), of = new Map(folder.items.map((i) => [i.id, i]))
      expect(folder.items.length).toBe(Object.keys(tree).filter((p) => /\.jpg$/i.test(p)).length)
      for (const i of folder.items) {
        check(tree[i.id], i.google?.utc)
        if (i.standIn !== undefined) { expect(of.has(i.standIn)).toBe(true); expect([tree[i.id], originals.get(tree[i.id])], `seed ${seed}`).toContain(tree[i.standIn]) }
      }
    }
    expect([dated > 1000, edits > 30, twins > 30]).toEqual([true, true, true]) // that it was no empty exercise
  }, 120_000)
  it('also with long names cut alike, numbers, edits of numbered photos, and albums that repeat in their year', async () => {
    const L = 'Holiday_in_the_mountains_with_everyone_from_ho' // 46 letters
    const seen = { dated: 0, numbered: 0, long: 0, edits: 0, editedTwice: 0, unticked: 0 }
    for (let seed = 1; seed <= 400; seed++) {
      reset(); trip = await createTrip('Goa')
      const rnd = random(seed * 104729), files: File[] = [], truth = new Map<string, number>(), editOf = new Map<string, string>(), tree: Record<string, string> = {}
      for (let who = 0; who < 1 + rnd(2); who++) {
        const parts: Entry[][] = Array.from({ length: 1 + rnd(3) }, () => []), stamped = rnd(2) === 0, taken = new Set<string>()
        // Nobody knows for sure how Google numbers JSON files with cut names: as their photos, or one after another.
        const inARow = rnd(2) === 0, added = rnd(2) === 0 ? '.supplemental-metadata' : ''
        const put = (name: string, data: string) => { taken.add(name); parts[rnd(parts.length)].push({ name, data }) }
        const free = (make: (n: string) => string) => { for (let i = 0; ; i++) { const n = i ? `(${i})` : ''; if (!taken.has(make(n))) return n } }
        const store = (dir: string, title: string, body: string, utc: number, edited: boolean) => {
          const dot = title.lastIndexOf('.'), ext = title.slice(dot), stem = title.slice(0, dot).slice(0, 47)
          const n = free((x) => `${dir}${stem}${x}${ext}`), whole = `${title}${added}`.slice(0, 46)
          put(`${dir}${stem}${n}${ext}`, body)
          const j = inARow ? free((x) => `${dir}${whole}${x}.json`) : n
          // Its place in the row is taken also when the file itself is missing.
          if (rnd(4)) { if (!taken.has(`${dir}${whole}${j}.json`)) put(`${dir}${whole}${j}.json`, sidecar(title, new Date(utc).toISOString().slice(0, 19))) } else taken.add(`${dir}${whole}${j}.json`)
          if (edited) put(`${dir}${stem}-edited${n}${ext}`, `${body} edited`)
        }
        for (let n = 0; n < 2 + rnd(5); n++) {
          const title = [`${L}`, `${L}m`, `${L}me`, `${L}n`, `${L}m(1)`, 'IMG_1', 'beach', 'temple(1)', 'temple(1)'][rnd(9)] + ['.jpg', '.jpg', '.heic'][rnd(3)]
          const body = `${who}/${seed}/${n}`.padEnd(24, '.'), utc = ms(HIS) + (seed * 100 + who * 10 + n) * 60_000, edited = rnd(3) === 0
          truth.set(body, utc)
          if (edited) { truth.set(`${body} edited`, utc); editOf.set(body, `${body} edited`) }
          store(`${G}${['Goa', 'Nepal'][rnd(2)]}/`, title, body, utc, edited)
          if (rnd(2)) store(`${G}Photos from 2024/`, title, body, utc, edited)
        }
        parts.forEach((p, i) => {
          const base = stamped ? `takeout-2025011${who}T101500Z-00${i + 1}` : `w${who}p${i}`
          files.push(zipFile(`${base}.zip`, p))
          for (const e of p) tree[`${base}/${e.name as string}`] = e.data as string
        })
      }
      const check = (body: string, utc: number | undefined, path = '') => {
        if (utc === undefined) return
        seen.dated++; if (/\(\d\)\./.test(path)) seen.numbered++; if (path.includes(L)) seen.long++; if (body.endsWith('edited')) seen.edits++
        expect(utc, `seed ${seed}: ${body} ${path}`).toBe(truth.get(body))
      }
      const { all, r } = await brought(files)
      for (const [body, utc] of Object.entries(all)) check(body, utc)
      for (const b of truth.keys()) if (!(b in all)) expect(editOf.get(b)! in all, `seed ${seed}: ${b} is lost`).toBe(true)
      expect(r.failed).toEqual([])
      // Without the year.
      reset(); trip = await createTrip('Goa')
      const some = await brought(files, ['Google Photos/Goa'])
      for (const [body, utc] of Object.entries(some.all)) { check(body, utc); if (utc !== undefined) seen.unticked++ }
      const folder = await scanned(tree)
      expect(folder.items.length).toBe(Object.keys(tree).filter((p) => !/json$/.test(p)).length)
      for (const i of folder.items) {
        const body = tree[i.id]
        check(body, i.google?.utc, i.id)
        if (i.standIn === undefined) continue
        expect([body, editOf.get(body)], `seed ${seed}: ${i.id}`).toContain(tree[i.standIn])
        if (body.endsWith('edited')) seen.editedTwice++
      }
    }
    for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThan(100)
  }, 240_000)
  it('a great many of one name take no time that grows with their square', async () => {
    const at = async (n: number) => {
      const e = Array.from({ length: n }, (_, i): Entry[] => [{ name: `${G}Goa/a.jpg.json`, data: `${i}` }, { name: `${G}Goa/a.jpg`, data: `p${i}` }, { name: `${G}Goa/a-edited.jpg`, data: `e${i}` }]).flat()
      const f = zipFile('t.zip', e), t = performance.now()
      const z = await readZips([f]); z.take(z.folders.map((x) => x.key))
      return performance.now() - t
    }
    await at(500)
    expect(await at(40_000)).toBeLessThan(8000)
  }, 60_000)
})
