// Someone else's folder, whose photos are copied into the trip folder: what is in it, and the copying. How one file is
// written, so that none that is there can come to harm, is in ./folder (addPhoto). This decides what goes where.
// Google's small files are found by their photo's name, so where one is, names are not changed: everything goes into a
// folder of its own instead.
import { dayOf, type MediaItem } from '../core/media'
import { datedItems } from '../core/photoDates'
import { foldName, NameTaken, photoDirs, PhotoUnreadable, ReadOnlyFolder, type TripFile, type TripFolder } from './folder'
import { isFull } from './idbWrite'
import { sameBytes } from './sameBytes'
import { isTripPhoto, scanFolder, type ScanFailure, type ScanProgress } from './scan'

/** The friend's folder, the same object for all its photos. */
export interface FriendFolder {
  name: string
  /** Where in the trip some of its photos lie already: the folder, as `Ravi/`, and how many. */
  at: Map<string, number>
}
export interface FriendPhoto extends TripFile {
  folder: FriendFolder
  /** Google's small files that say something of it. */
  small: TripFile[]
}
export interface Group { photos: FriendPhoto[]; bytes: number }
/** The first and the last day, YYYY-MM-DD. */
export type Days = [string, string]
export interface Found {
  /** How many photos can be read there, with those the trip has already. */
  photos: number
  /** Exact copies of photos of the trip. */
  same: number
  /** Of the trip's days and one before and after; all that have a day when the trip has none. */
  near: Group
  undated: Group
  far: Group
  friendDays: Days | null
  tripDays: Days | null
  /** Those that cannot be read, or have nothing in them. */
  failures: ScanFailure[]
  videos: number
  zips: number
}

const span = (days: readonly (string | null)[]): Days | null => {
  let out: Days | null = null
  for (const d of days) if (d !== null) out = out ? [d < out[0] ? d : out[0], d > out[1] ? d : out[1]] : [d, d]
  return out
}
const shift = (day: string, by: number): string => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

/** Finds the exact copy of a photo among files of the trip. */
function copies<T extends { relPath: string; size: number }>(trip: readonly T[], open: (t: T) => Promise<Blob | null>): (f: File) => Promise<T | null> {
  const bySize = new Map<number, T[]>()
  for (const t of trip) { const l = bySize.get(t.size); if (l) l.push(t); else bySize.set(t.size, [t]) }
  return async (f) => {
    for (const t of bySize.get(f.size) ?? []) {
      const kept = await open(t).catch(() => null)
      if (!kept || kept.size !== f.size) continue
      // Whichever of the two cannot be read, they are not known to be the same.
      if (await sameBytes(kept, f).catch(() => false)) return t
    }
    return null
  }
}

const note = (folder: FriendFolder, relPath: string, tripPath: string) => {
  const own = safePath(relPath)
  if (!`/${tripPath}`.endsWith(`/${own}`)) return
  const at = tripPath.slice(0, tripPath.length - own.length)
  folder.at.set(at, (folder.at.get(at) ?? 0) + 1)
}

/**
 * What a friend's folder has for the trip. `tripItems`: the photos of the trip with their days (see datedItems), which
 * `offsets`, its clock corrections, are for; the friend's own go by what their clocks said.
 */
export async function lookAt(friend: TripFolder, trip: TripFolder, tripItems: readonly MediaItem[],
  { offsets = {}, onProgress, signal }: { offsets?: Record<string, number>; onProgress?: ScanProgress; signal?: AbortSignal } = {}): Promise<Found> {
  signal?.throwIfAborted()
  const stoppable: TripFolder = { ...friend, async *list() {
    for await (const e of friend.list()) { signal?.throwIfAborted(); yield { ...e, file: async () => { signal?.throwIfAborted(); return e.file() } } }
  } }
  const scan = await scanFolder(stoppable, undefined, onProgress)
  signal?.throwIfAborted()
  const items = datedItems(scan.items, { photos: [], picks: [], cameraOffsetsMin: {} })
  const folder: FriendFolder = { name: friend.name, at: new Map() }
  const group = (): Group => ({ photos: [], bytes: 0 })
  const tripDays = span(tripItems.map((i) => dayOf(i, offsets)))
  const failures = [...scan.failures, ...scan.empty], near = group(), undated = group(), far = group(), days: (string | null)[] = []
  const [from, to] = tripDays ? [shift(tripDays[0], -1), shift(tripDays[1], 1)] : ['', '9999-99-99']
  const copyOf = copies(tripItems, (t) => trip.getFile(t.relPath))
  let same = 0
  for (const i of items) {
    signal?.throwIfAborted()
    const e = scan.files.get(i.id)!
    if (!e.size) { failures.push({ id: i.id, kind: i.kind, error: 'It is empty.' }); continue }
    // A day that is only in its name says enough to offer it.
    const day = dayOf(i, {}) ?? i.nameDay ?? null
    days.push(day)
    const twin = tripItems.some((t) => t.size === e.size) ? await e.file().then(copyOf).catch(() => null) : null
    if (twin) { same++; note(folder, e.relPath, twin.relPath); continue }
    const small = await scan.smallFiles(i.id), g = day === null ? undated : day >= from && day <= to ? near : far
    g.photos.push({ ...e, folder, small })
    g.bytes += e.size
  }
  signal?.throwIfAborted()
  for (const g of [near, undated, far]) for (const j of new Set(g.photos.flatMap((p) => p.small))) g.bytes += j.size
  return { photos: days.length, same, near, undated, far, friendDays: span(days), tripDays, failures, videos: scan.videos.length, zips: scan.zips }
}

export interface CopiedIn {
  /** Where the photos were kept. */
  added: string[]
  /** That were in the trip already. */
  same: number
  failed: { name: string; why: string }[]
  /** It stopped as there was no more room. */
  full: boolean
  cancelled: boolean
}

/** Photos are being added in another window, or here. */
export class AddingElsewhere extends Error {
  constructor() { super('Photos are being added to a trip already, perhaps in another window. Wait until that is done.'); this.name = 'AddingElsewhere' }
}
const LOCK = 'travel-book-adding-photos'

/** Names that Windows takes for devices, whatever their ending. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i
/** A part of a path as every system takes it; mostly as it is. */
const safe = (s: string): string => s.replace(/[<>:"|?*\\/\u0000-\u001f\u007f]/g, '_').replace(/^\.|[. ]$/g, '_').replace(DEVICE, '_$&') // eslint-disable-line no-control-regex
const safePath = (rel: string) => rel.split('/').map(safe).join('/')
const baseOf = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1), dirOf = (rel: string) => rel.slice(0, Math.max(0, rel.lastIndexOf('/')))

const reason = (e: unknown): string => {
  if (e instanceof PhotoUnreadable) return 'it could not be read'
  if (e instanceof NameTaken) return 'another file of its name came in between'
  return e instanceof DOMException ? 'it could not be written into the trip folder' : e instanceof Error ? e.message.replace(/^It /, 'it ').replace(/\.$/, '') : String(e)
}

/**
 * Copies photos of a friend's folder into the folder `dir` of the trip, as `Ravi`, one after the other. What was copied
 * stays, however it ends; doing it again copies the rest. Throws AddingElsewhere, or when the trip cannot be read or `dir`
 * is none for photos, with nothing written.
 */
export async function copyIn(trip: TripFolder, dir: string, files: readonly FriendPhoto[], opts: Copying = {}): Promise<CopiedIn> {
  if (!trip.canWrite || !trip.addPhoto) throw new ReadOnlyFolder()
  const top = photoDirs(dir).join('/')
  return navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => {
    if (!lock) throw new AddingElsewhere()
    return copyNow(trip, top, files, opts)
  })
}

interface Copying { signal?: AbortSignal; onProgress?(done: number, total: number): void }

async function copyNow(trip: TripFolder, top: string, files: readonly FriendPhoto[], { signal, onProgress }: Copying): Promise<CopiedIn> {
  const r: CopiedIn = { added: [], same: 0, failed: [], full: false, cancelled: false }
  /** The files of the trip as they are now, by `foldName`. */
  const there: There = new Map()
  for await (const e of trip.list()) { if (signal?.aborted) return { ...r, cancelled: true }; there.set(foldName(e.relPath), e) }
  const photos = [...there.values()].filter((e) => isTripPhoto(e.relPath)), sizes = new Set(photos.map((e) => e.size))
  const copyOf = copies(photos, (t) => t.file())
  let done = 0
  const step = () => onProgress?.(++done, files.length)
  onProgress?.(0, files.length)

  // Another window may have added the same ones since they were looked at.
  const folders = new Map<FriendFolder, { folder: FriendFolder; files: FriendPhoto[] }>()
  for (const f of files) {
    if (signal?.aborted) return { ...r, cancelled: true }
    let g = folders.get(f.folder)
    if (!g) folders.set(f.folder, (g = { folder: { name: f.folder.name, at: new Map(f.folder.at) }, files: [] }))
    const twin = sizes.has(f.size) ? await f.file().then(copyOf).catch(() => null) : null
    if (!twin) { g.files.push(f); continue }
    r.same++
    note(g.folder, f.relPath, twin.relPath)
    step()
  }

  const put = async (path: string, from: TripFile, exact: boolean): Promise<string> => {
    const file = await from.file().catch((e: unknown) => { throw new PhotoUnreadable(e) })
    const kept = await trip.addPhoto!(dirOf(path), baseOf(path), file, { exact, signal })
    there.set(foldName(kept), { relPath: kept, size: file.size, file: async () => file })
    return kept
  }
  for (const { folder, files } of folders.values()) {
    for (let left = files; left.length;) {
      const { now, later } = apart(left)
      const base = await placeFor(now, folder, top, there)
      for (const f of now) {
        if (signal?.aborted) return { ...r, cancelled: true }
        try {
          // The small files first: a photo that is there already is not looked at again, so they would never follow.
          for (const s of f.small) if (!there.get(foldName(base + safePath(s.relPath)))?.size) await put(base + safePath(s.relPath), s, true)
          r.added.push(await put(base + safePath(f.relPath), f, f.small.length > 0))
        } catch (e) {
          if (signal?.aborted) return { ...r, cancelled: true }
          if (isFull(e)) return { ...r, full: true }
          r.failed.push({ name: f.relPath, why: reason(e) })
        }
        step()
      }
      left = later
    }
  }
  return r
}

type There = Map<string, TripFile>
/**
 * Those that can go into one folder, the ones with small files first, as those keep their names; and the rest: names
 * with small files that differ only in upper and lower case, which some drives take for one.
 */
function apart(files: readonly FriendPhoto[]): { now: FriendPhoto[]; later: FriendPhoto[] } {
  const now: FriendPhoto[] = [], later: FriendPhoto[] = [], names = new Map<string, string>()
  for (const f of files) {
    if (!f.small.length) continue
    const all = [f, ...f.small].map((x) => x.relPath)
    if (all.some((p) => (names.get(foldName(safePath(p))) ?? p) !== p)) { later.push(f); continue }
    for (const p of all) names.set(foldName(safePath(p)), p)
    now.push(f)
  }
  return { now: [...now, ...files.filter((f) => !f.small.length)], later }
}

/** The folder in the trip these go into, as `Ravi/`: where others of their folder are, or that of the person, or a new one below it. */
async function placeFor(files: readonly FriendPhoto[], folder: FriendFolder, top: string, there: There): Promise<string> {
  const known = [...folder.at].filter(([p]) => p.startsWith(`${top}/`)).sort((a, b) => b[1] - a[1]).map(([p]) => p), firm = files.filter((f) => f.small.length)
  if (!firm.length) return known[0] ?? `${top}/`
  const same = async (a: TripFile, b: TripFile) => a.size === b.size && await Promise.all([a.file(), b.file()]).then(([x, y]) => sameBytes(x, y)).catch(() => false)
  // One that cannot be looked at is listed as if it were empty.
  const isTaken = async (e: TripFile | undefined) => !!e && (e.size > 0 || await e.file().then((f) => f.size > 0, () => true))
  /** Whether each would have its name there. */
  const fits = async (base: string): Promise<boolean> => {
    for (const f of firm) {
      if (await isTaken(there.get(foldName(base + safePath(f.relPath))))) return false
      for (const s of f.small) { const e = there.get(foldName(base + safePath(s.relPath))); if (await isTaken(e) && !await same(e!, s)) return false }
    }
    return true
  }
  for (const base of [...known, `${top}/`]) if (await fits(base)) return base
  // There may be what a copying that was cut off left of these very files.
  const ours = new Set(files.flatMap((f) => [f, ...f.small]).map((x) => foldName(safePath(x.relPath))))
  for (let n = 1; ; n++) {
    const path = `${top}/${safe(folder.name) || 'Photos'}${n === 1 ? '' : ` ${n}`}`, low = foldName(path)
    if ([...there.keys()].every((k) => k !== low && (!k.startsWith(`${low}/`) || ours.has(k.slice(low.length + 1)))) && await fits(`${path}/`)) return `${path}/`
  }
}
