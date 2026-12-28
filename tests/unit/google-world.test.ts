// @vitest-environment happy-dom
// Hundreds of made-up downloads, complete and in part, renamed, numbered both ways: no photo may have another's date or
// place, or be taken for another; and of complete ones nearly all have to have theirs.
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => import('./idb-maps'))
import { copyPhotos } from '../../src/platform/copyPhotos'
import { deviceFolder } from '../../src/platform/deviceFolder'
import { folderFromFiles } from '../../src/platform/folder'
import { readZips } from '../../src/platform/incoming'
import { scanFolder } from '../../src/platform/scan'
import { createTrip, getPhoto, getTrip } from '../../src/platform/trips'
import { world, type Shot, type Ways, type World } from '../fixtures/google-world'
import { reset } from './idb-maps'

beforeEach(() => reset())
const NONE = async () => ({ takenAt: null, camera: null, orientation: 1, width: 1, height: 1 })
interface Seen { body: string; utc?: number; gps?: readonly number[]; standIn?: string }
async function viaZips(w: World): Promise<Seen[]> {
  const z = await readZips(w.zips), taken = z.take(z.folders.map((f) => f.key)), trip = await createTrip('T')
  await copyPhotos(trip, taken.photos, { left: taken.left, taken })
  const { items } = await scanFolder(deviceFolder((await getTrip(trip.id))!), NONE), of = new Map<string, string>()
  for (const i of items) of.set(i.id, await (await getPhoto(trip.id, i.id))!.text())
  return items.map((i) => ({ body: of.get(i.id)!, utc: i.google?.utc, gps: i.gps, standIn: i.standIn && of.get(i.standIn) }))
}
async function viaFolder(w: World): Promise<Seen[]> {
  const { items } = await scanFolder(folderFromFiles(Object.entries(w.tree).map(([path, body]) => {
    const f = new File([body], path.split('/').pop()!)
    Object.defineProperty(f, 'webkitRelativePath', { value: `Trip/${path}` })
    return f
  })), NONE)
  return items.map((i) => ({ body: w.tree[i.id], utc: i.google?.utc, gps: i.gps, standIn: i.standIn && w.tree[i.standIn] }))
}
/** What is wrong, in words; and how many of the photos have their date. */
function judge(w: World, seen: Seen[], zips: boolean): { wrong: string[]; dated: number; all: number; excused: number } {
  const wrong: string[] = [], shot = (b: string): Shot => w.truth.get(b)!
  /**
   * An edited copy of which the download lacks the original in some folder, and its JSON file too: when another photo of that
   * name lies there, nothing tells that it is not of that one.
   */
  const blind = (b: string) => {
    const who = b.split('/')[1], hers = Object.entries(w.tree).filter(([p]) => p.startsWith(`p${who}-`) || p.startsWith(`takeout-2025011${who}`)), dir = (p: string) => p.slice(p.indexOf('/'), p.lastIndexOf('/'))
    return b.includes(' edited') && hers.some(([p, x]) => x === b && !hers.some(([q, y]) => dir(q) === dir(p) && ((y.startsWith('#') && y !== b && shot(y) === shot(b)) || y.includes(`"title":"${shot(b).title}"`))))
  }
  const lost: string[] = [], excused = new Set<string>()
  let dated = 0
  for (const s of seen) {
    const is = shot(s.body)
    if (s.utc !== undefined) dated++
    const off = [...(s.utc !== undefined && s.utc !== is.utc ? ['date'] : []), ...(s.gps && (s.gps[0] !== is.gps?.[0] || s.gps[1] !== is.gps[1]) ? ['place'] : [])]
    if (off.length) { if (blind(s.body)) excused.add(s.body); else wrong.push(`${s.body} has another's ${off.join(' and ')}`) }
    if (s.standIn && shot(s.standIn) !== is) { if (blind(s.standIn)) excused.add(s.standIn); else wrong.push(`${s.body} is taken for ${s.standIn}`) }
  }
  const here = new Set(seen.map((s) => s.body))
  for (const b of new Set(Object.values(w.tree))) {
    if (!b.startsWith('#') || here.has(b)) continue
    if (!zips || ![...here].some((h) => h.includes(' edited') && shot(h) === shot(b))) lost.push(b)
  }
  if (lost.length > [...here].filter(blind).length) wrong.push(...lost.map((b) => `${b} is lost`))
  else for (const b of lost) excused.add(b)
  return { wrong, dated, all: seen.length, excused: excused.size }
}

const TIMES = Number(process.env.WORLDS ?? 40), FROM = Number(process.env.WORLDS_FROM ?? 0)
const ways: [string, Ways, number][] = [
  ['complete, plain names', { complete: true, numbering: 'photo', rare: false, long: false }, 0.9],
  ['complete, long and rare names', { complete: true, numbering: 'photo', rare: true, long: true }, 0.8],
  ['complete, JSON numbered by themselves', { complete: true, numbering: 'row', rare: false, long: true }, 0.8],
  ['in part, plain names', { complete: false, numbering: 'photo', rare: false, long: false }, 0.5],
  ['in part, long names', { complete: false, numbering: 'photo', rare: false, long: true }, 0.4],
]
describe('downloads as Google might make them', () => {
  it.each(ways)('%s', async (_n, way, least) => {
    const wrong: string[] = [], got = { dated: 0, all: 0, excused: 0 }
    for (let i = 0; i < TIMES; i++) {
      const w = world(FROM + i, way)
      for (const [how, seen] of [['zips', await viaZips(w)], ['folder', await viaFolder(w)]] as const) {
        const j = judge(w, seen, how === 'zips')
        got.dated += j.dated; got.all += j.all; got.excused += j.excused
        if (j.wrong.length) wrong.push([`seed ${FROM + i}, ${how}`, ...j.wrong, ...w.list].join('\n  '))
      }
      reset()
    }
    if (process.env.WORLDS) console.log(_n, got.dated / got.all, got.excused, wrong.map((x) => x.split('\n').filter((l) => !/Takeout/.test(l)).join()))
    expect(wrong.slice(0, 2).join('\n')).toBe('')
    expect(got.dated / got.all).toBeGreaterThan(least)
    expect(got.excused / got.all).toBeLessThan(0.001)
  }, 600_000)
})
