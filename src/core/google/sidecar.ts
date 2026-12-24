// What Google Takeout says of a photo, in a small JSON file beside it, and which file is whose. Google says nowhere how
// these are named: this goes by what is seen in real downloads. Names are cut short in ways that cannot be undone, so a
// match is looked for from exact to loose, and a loose one counts only when the title inside agrees.
import { kindFromPath } from '../media'

export interface GoogleFacts {
  /** When it was taken, in ms of world time. */
  utc?: number
  /** That is when it was uploaded too, so it may only be that. */
  uploaded?: true
  gps?: [number, number]
  alt?: number
}

/** More than this is no such file. */
export const MAX_JSON = 1 << 20
const FIRST = Date.UTC(1900, 0, 1), DAY = 86_400_000, MIN = 60_000

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
function moment(v: unknown): number | undefined {
  const s = obj(v).timestamp
  if (typeof s !== 'number' && !(typeof s === 'string' && /^-?\d+$/.test(s))) return undefined
  const ms = Number(s) * 1000
  return ms !== 0 && ms >= FIRST && ms <= Date.now() + DAY ? ms : undefined
}
function position(v: unknown): Pick<GoogleFacts, 'gps' | 'alt'> | null {
  const { latitude: lat, longitude: lon, altitude: alt } = obj(v)
  if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) return null
  return { gps: [lat, lon], ...(typeof alt === 'number' && alt !== 0 && alt >= -450 && alt <= 8849 ? { alt } : {}) }
}

/** What the text of such a file says, and the photo's name in Google Photos; null when it is not one. */
export function readSidecar(text: string): { title: string | null; facts: GoogleFacts } | null {
  let o: Record<string, unknown>
  try { o = obj(JSON.parse(text.replace(/^\uFEFF/, ''))) } catch { return null }
  if (!('photoTakenTime' in o) && !('geoData' in o)) return null
  const utc = moment(o.photoTakenTime), up = moment(o.creationTime)
  return {
    title: typeof o.title === 'string' ? o.title : null,
    facts: { ...(utc !== undefined ? { utc, ...(up !== undefined && Math.abs(up - utc) <= 2 * MIN ? { uploaded: true as const } : {}) } : {}), ...(position(o.geoData) ?? position(o.geoDataExif)) },
  }
}

const same = (s: string) => s.normalize('NFC').toLowerCase()
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/**
 * The folder a file counts as being in. Parts of one download unpacked beside each other, or read as several zips, have
 * the same folders after `Takeout/`.
 */
export const folderOf = (path: string): string => {
  const dir = path.slice(0, Math.max(0, path.lastIndexOf('/')))
  const at = `/${dir}/`.toLowerCase().lastIndexOf('/takeout/')
  return at < 0 ? dir : dir.slice(at + 'takeout/'.length)
}

interface Name { stem: string; ext: string; n: string }
/** `IMG_1(2).jpg` as `IMG_1`, `.jpg` and `(2)`, in one case. */
function parts(path: string): Name {
  const base = same(baseOf(path)), dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : ''
  const n = /\(\d+\)$/.exec(stem)?.[0] ?? ''
  return { stem: n ? stem.slice(0, -n.length) : stem, ext, n }
}

const ADDED = '.supplemental-metadata'
/** Google keeps about 46 characters of a name; a shorter match within the photo's own name is no match. */
const CUT = 40

export interface Match {
  path: string
  /** Whose name to look for in it. */
  of: string
  /** It has the photo's whole name; without that its title has to agree. */
  sure: boolean
}

const EDITED = new Set(['edited', 'effects', 'bearbeitet', 'modifié', 'editado', 'editada', 'ha editado', 'editat', 'modificato', 'modificata', 'bewerkt', 'edytowane', 'redigerad', 'redigeret', 'redigert', 'muokattu', 'upraveno', 'düzenlendi', 'изменено', '編集済み', '已修改', '수정됨'].map(same))

export interface Sorted {
  /** The JSON files that may be of a photo, the likeliest first. */
  jsonOf: Map<string, Match[]>
  /** Photos that another file stands in for: the edited copy, or the same one in another folder of the download. */
  insteadOf: Map<string, string>
  /** Videos that are the moving part of a photo. */
  live: Set<string>
  /** Folders that hold a whole year, whose photos are in the albums' folders again. */
  years: Set<string>
}

/**
 * Tells what belongs together among the files of a download. `google`: they are known to come from Google Photos, so
 * names alone say what an edited copy or a live photo's video is; otherwise a JSON file has to bear it out.
 */
export function sortGoogle(photos: readonly { path: string; size: number }[], jsons: readonly string[], videos: readonly string[], google = false): Sorted {
  const out: Sorted = { jsonOf: new Map(), insteadOf: new Map(), live: new Set(), years: new Set() }
  if (!google && !jsons.length) return out

  const index = new Map<string, string[]>()
  const key = (folder: string, body: string, n: string) => `${folder}\n${body}\n${n}`
  const put = <V,>(m: Map<string, V[]>, k: string, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) }
  const albums = new Set<string>()
  for (const path of jsons) {
    const m = /^(.*?)(\(\d+\))?\.json$/s.exec(same(baseOf(path)))
    if (!m) continue
    put(index, key(folderOf(path), m[1], m[2] ?? ''), path)
    if (m[1].length < CUT && !m[1].includes('.')) albums.add(folderOf(path)) // metadata.json, in the person's language
  }

  function jsonFor(path: string): Match[] {
    const folder = folderOf(path), { stem, ext, n } = parts(path), found: Match[] = []
    const look = (body: string, number: string, sure: boolean) => {
      for (const p of index.get(key(folder, body, number)) ?? []) if (!found.some((f) => f.path === p)) found.push({ path: p, of: path, sure })
    }
    const names: [string, string][] = n ? [[stem + ext, n], [stem + n + ext, '']] : [[stem + ext, '']]
    for (const [name, number] of names) for (let to = ADDED.length; to >= 0; to--) look(name + ADDED.slice(0, to), number, true)
    for (const [name, number] of names) for (let to = name.length - 1; to >= CUT; to--) look(name.slice(0, to), number, false)
    look(stem, n, false)
    if (n) look(stem + n, '', false)
    return found
  }
  const has = (path: string) => jsonFor(path).some((m) => m.sure)

  const byStem = new Map<string, string[]>()
  for (const { path } of photos) {
    const found = jsonFor(path), { stem, n } = parts(path)
    if (found.length) out.jsonOf.set(path, found)
    put(byStem, key(folderOf(path), stem, n), path)
  }
  const sure = (path: string) => !!out.jsonOf.get(path)?.some((m) => m.sure)

  for (const { path } of photos) {
    const { stem, n } = parts(path), dash = stem.lastIndexOf('-'), word = stem.slice(dash + 1)
    if (dash < 1 || !/^\p{L}[\p{L}\p{M} ]{1,20}$/u.test(word)) continue
    const from = byStem.get(key(folderOf(path), stem.slice(0, dash), n)) ?? []
    const original = from.find((p) => kindFromPath(p) === kindFromPath(path)) ?? from[0]
    if (original === undefined || sure(path)) continue
    if (!(EDITED.has(word) ? google || sure(original) : sure(original))) continue
    out.insteadOf.set(original, path)
    out.jsonOf.set(path, [...(out.jsonOf.get(path) ?? []), ...(out.jsonOf.get(original) ?? [])])
  }

  for (const path of videos) {
    const { stem, n } = parts(path), still = byStem.get(key(folderOf(path), stem, n))
    if (still && !has(path) && (google || still.some(sure))) out.live.add(path)
  }

  for (const folder of new Set(photos.map((p) => folderOf(p.path)))) {
    const name = baseOf(folder)
    // "Photos from 2024" in any language; "Nepal 2024" is an album whose metadata.json is in another part.
    if (!albums.has(folder) && (/^\p{L}[\p{L}\p{M}’']*(?: [\p{L}\p{M}’']+)+ (?:19|20)\d\d$/u.test(name) || /^(?:19|20)\d\d ?[年년]/.test(name))) out.years.add(folder)
  }
  const first = new Map<string, string>()
  const lastYears = [...photos].sort((a, b) => Number(out.years.has(folderOf(a.path))) - Number(out.years.has(folderOf(b.path))))
  for (const { path, size } of lastYears) {
    if (!size || !(google || out.jsonOf.has(path))) continue
    const k = `${same(baseOf(path))}\n${size}`, other = first.get(k)
    if (other === undefined) first.set(k, path)
    else if (folderOf(other) !== folderOf(path) && !out.insteadOf.has(path)) out.insteadOf.set(path, out.insteadOf.get(other) ?? other)
  }
  return out
}

/** Whether the title in a JSON file is this photo's; the photo's own name may have been cut. */
export function titleFits(title: string | null, path: string): boolean {
  if (!title) return false
  const plain = (s: string) => same(s).replace(/[^\p{L}\p{M}\p{N}]/gu, '_')
  const { stem } = parts(path), whole = plain(title.replace(/\.[A-Za-z0-9]{2,5}$/, '')), own = plain(stem)
  return whole === own || (own.length >= CUT && whole.startsWith(own))
}

/** The facts of a photo from the first of its files that is readable and its own. */
export async function factsOf(matches: readonly Match[], read: (path: string) => Promise<string | null>): Promise<GoogleFacts | null> {
  for (const m of matches) {
    const text = await read(m.path).catch(() => null)
    const got = text === null ? null : readSidecar(text)
    if (got && (m.sure || titleFits(got.title, m.of))) return got.facts
  }
  return null
}
