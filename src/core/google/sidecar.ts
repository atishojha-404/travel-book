// What Google Takeout says of a photo, in a small JSON file beside it. Google says nowhere how these are
// named: this goes by what is seen in real downloads. Names are cut short in ways that cannot be undone, so a match is
// looked for from exact to loose (see ./sort), and a loose one counts only when the title inside agrees.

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

export const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** Where in a folder's path its last `Takeout/` starts and ends; both 0 without one. */
function takeoutIn(dir: string): [number, number] {
  const at = `/${dir}/`.toLowerCase().lastIndexOf('/takeout/')
  return at < 0 ? [0, 0] : [at, at + 'takeout/'.length]
}
const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
/** The folder a file is in as Google sees it: parts of one download have the same folders after `Takeout/`. */
export const folderOf = (path: string): string => { const dir = dirOf(path); return dir.slice(takeoutIn(dir)[1]) }
/** The folder `Takeout/` lies in, which tells one unpacked download from another; '' for none. */
export const folderPlace = (path: string): string => { const dir = dirOf(path); return dir.slice(0, takeoutIn(dir)[0]).replace(/\/$/, '') }

/** `IMG_1(2).JPG` as `IMG_1`, `.JPG` and `(2)`. */
export function nameParts(path: string): { base: string; stem: string; ext: string; n: string } {
  const base = baseOf(path).normalize('NFC'), dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : ''
  const n = /\(\d+\)$/.exec(stem)?.[0] ?? ''
  return { base, stem: n ? stem.slice(0, -n.length) : stem, ext, n }
}

/** A photo's own name in Google's file may be cut from here on. */
const CUT = 40

export interface Match<T> {
  json: T
  /** Whose name to look for in it. */
  of: string
  /** It has the photo's whole name; without that its title has to agree. */
  sure: boolean
  /** The title has to be the very name, as another photo's differs only in upper and lower case. */
  strict?: true
}

/** Whether the title in a JSON file is this photo's; the photo's own name may have been cut. */
export function titleFits(title: string | null, path: string): boolean {
  if (!title) return false
  const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '_')
  const whole = plain(title.replace(/\.[A-Za-z0-9]{2,5}$/, '')), own = plain(nameParts(path).stem)
  return whole === own || (own.length >= CUT && whole.startsWith(own))
}

/** Whether what a JSON file says is of the photo it was found for. */
export const fits = (m: Match<unknown>, title: string | null): boolean =>
  (m.strict ? title?.normalize('NFC') === baseOf(m.of).normalize('NFC') : m.sure || titleFits(title, m.of))

/** The facts of a photo from the first of its files that is readable and its own. */
export async function factsOf<T>(matches: readonly Match<T>[], read: (json: T) => Promise<string | null>): Promise<GoogleFacts | null> {
  for (const m of matches) {
    const text = await read(m.json).catch(() => null)
    const got = text === null ? null : readSidecar(text)
    if (got && fits(m, got.title)) return got.facts
  }
  return null
}
