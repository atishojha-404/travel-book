// Made-up libraries of several people, as Google Photos might hand them out: names cut, numbered both ways, and parts lost.
import { zipFile, type Entry } from './zip'

export function dice(seed: number) {
  let a = seed >>> 0
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { int: (n: number) => Math.floor(next() * n), p: (x: number) => next() < x, of: <T>(l: readonly T[]): T => l[Math.floor(next() * l.length)] }
}
export interface Shot { id: string; title: string; utc: number; gps: [number, number] | null; edited: boolean; albums: string[] }
/** `row`: Google numbers the JSON files by themselves, not after the photos. */
export interface Ways { complete: boolean; numbering: 'photo' | 'row'; rare: boolean; long: boolean }
export interface World { zips: File[]; /** The same unpacked: contents by path. */ tree: Record<string, string>; /** The photo of each picture's contents. */ truth: Map<string, Shot>; /** Every path with what it holds, to read when something is wrong. */ list: string[] }

const L = 'Holiday_in_the_mountains_with_everyone_from_ho'
const PLACES: [number, number][] = [[27.72, 85.32], [40.42, -3.7], [40.71, -74], [15.5, 73.83], [-33.87, 151.21]]

export function world(seed: number, o: Ways): World {
  const r = dice(seed), zips: File[] = [], tree: World['tree'] = {}, truth: World['truth'] = new Map(), list: string[] = []
  for (let who = 0, people = 1 + r.int(3); who < people; who++) {
    const shots: Shot[] = Array.from({ length: 2 + r.int(9) }, (_, i) => {
      const names = ['IMG_1', 'IMG_1', 'IMG_2', 'IMG_3', 'beach', 'Été à Goa', 'mum & dad?']
      if (o.rare) names.push('IMG_1(1)', 'beach(1)', 'beach-edited', 'beach-edited(1)', 'IMG_1(2)', 'img_1')
      if (o.long) names.push(L, `${L}me`, `${L}m`, `${L}me_and_more`, L.slice(0, 44), `${L.slice(0, 41)}-edited`, L.slice(0, 41), `${L}m(1)`)
      return {
        id: `${seed}/${who}/${i}`, title: r.of(names) + r.of(['.jpg', '.jpg', '.JPG', '.HEIC', '.png', '.jpeg']), edited: r.p(0.25), albums: ['Goa', 'Nepal 2024', 'Été'].filter(() => r.p(0.35)),
        utc: Date.UTC(r.of([2023, 2024]), r.int(12), 1 + r.int(28), r.int(24), r.int(60), r.int(60)), gps: r.p(0.6) ? r.of(PLACES) : null,
      }
    })
    const files: [string, string][] = [], folders = new Map<string, Shot[]>()
    for (const s of shots) for (const f of [`Photos from ${new Date(s.utc).getUTCFullYear()}`, ...s.albums]) folders.set(f, [...folders.get(f) ?? [], s])
    const added = r.of(['.supplemental-metadata', '.supplemental-metadata', '']), fold = r.p(0.5), word = r.of(['edited', 'edited', 'bearbeitet', 'modifié'])
    for (const [folder, all] of folders) {
      const dir = `Takeout/Google Photos/${folder}/`, taken = new Set<string>(), low = (s: string) => (fold ? s.toLowerCase() : s)
      const take = (name: string) => !taken.has(low(name)) && !!taken.add(low(name))
      const free = (make: (n: string) => string) => { for (let i = 0; ; i++) { const n = i ? `(${i})` : ''; if (take(make(n))) return n } }
      if (!folder.startsWith('Photos from') && r.p(0.8)) files.push([`${dir}metadata.json`, JSON.stringify({ title: folder })])
      for (const s of r.p(0.5) ? [...all].reverse() : all) {
        const dot = s.title.lastIndexOf('.'), ext = s.title.slice(dot), clean = s.title.slice(0, dot).replace(/[&?%#']/g, '_'), stem = clean.slice(0, 51 - ext.length)
        const n = free((x) => `${stem}${x}${ext}`), body = `#${s.id}`.padEnd(30, '.')
        truth.set(body, s)
        files.push([`${dir}${stem}${n}${ext}`, body])
        const cut = `${clean}${ext}${added}`.slice(0, 46), j = o.numbering === 'photo' && take(`${cut}${n}.json`) ? n : free((x) => `${cut}${x}.json`)
        const geo = { latitude: s.gps?.[0] ?? 0, longitude: s.gps?.[1] ?? 0, altitude: 0 }
        if (o.complete || r.p(0.8)) files.push([`${dir}${cut}${j}.json`, JSON.stringify({ title: s.title, creationTime: { timestamp: '1736500000' }, photoTakenTime: { timestamp: String(s.utc / 1000) }, geoData: geo })])
        const edit = `${stem}-${word}${n}${ext === '.HEIC' && s.utc % 2000 === 0 ? '.jpg' : ext}`
        // Two that Google itself could not tell apart are not made: an edit, and a photo that is called one.
        if (s.edited && !all.some((q) => q.title.includes('-edited')) && take(edit)) { const b = `#${s.id} edited`.padEnd(31, '.'); truth.set(b, s); files.push([`${dir}${edit}`, b]) }
      }
    }
    const parts: Entry[][] = Array.from({ length: 1 + r.int(4) }, () => []), mixed = r.p(0.5), naming = r.int(4)
    files.forEach(([name, data], i) => (mixed ? r.of(parts) : parts[Math.floor((i * parts.length) / files.length)]).push({ name, data }))
    parts.forEach((e, i) => {
      if (!o.complete && parts.length > 1 && r.p(0.2)) return
      const base = naming === 0 ? `p${who}-${i}` : `takeout-2025011${who}T101500Z-1-00${i + 1}${naming === 2 && r.p(0.5) ? ' (1)' : ''}`
      zips.push(zipFile(`${base}.zip`, e))
      for (const x of e) {
        const name = `${base}/${x.name as string}`, data = x.data as string
        tree[name] = data
        list.push(`${name}  ${data.startsWith('#') ? data : data.slice(0, 90)}${data.startsWith('#') ? '' : ` ${/Taken.{15}(\d+)/.exec(data)?.[1] ?? ''}`}`)
      }
    })
  }
  if (zips.length && r.p(0.1)) zips.push(zips[0])
  return { zips, tree, truth, list }
}
