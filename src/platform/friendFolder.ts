// Someone else's folder, whose photos are copied into the trip folder: what is in it, and the copying. How one file is
// written, so that none that is there can come to harm, is in ./folder (addPhoto). This decides what goes where.
// Google's small files are found by their photo's name, so where one is, names are not changed: everything goes into a
// folder of its own instead.
import { dayOf, type MediaItem } from '../core/media'
import { datedItems } from '../core/photoDates'
import { foldName, NameTaken, photoDirs, PhotoUnreadable, ReadOnlyFolder, type TripFile, type TripFolder } from './folder'
import { isFull } from './idbWrite'
import { sameBytes } from './sameBytes'
import { isTripPhoto, scanFolder, spokenFor, type ScanFailure, type ScanProgress } from './scan'

/** The friend's folder, the same object for all its photos. */
export interface FriendFolder {
  name: string
  /** How many photos can be read there. */
  photos: number
  /** Where in the trip some of its photos lie already: the folder, as `Ravi/`, and how many. */
  at: Map<string, number>
}
export interface FriendPhoto extends TripFile {
  folder: FriendFolder
  /** Google's small files that say something of it; what that is, is in `google`. */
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
  /** How many of those are from the trip's days, by the friend's own clock. */
  sameNear: number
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

const SAMPLE = 4096
/** A number made from a photo's first bytes and some from its middle, as uncompressed ones of one camera may begin alike. */
async function sampleOf(f: Blob): Promise<number> {
  const mid = Math.max(SAMPLE, Math.floor(f.size / 2)), bytes = new Uint8Array(await new Blob([f.slice(0, SAMPLE), f.slice(mid, mid + SAMPLE)]).arrayBuffer())
  let h = 0x811c9dc5
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193)
  return h
}

/**
 * Finds the exact copy of a photo among files of the trip. A camera may make thousands of one size, so each is opened
 * once, and only those with the same sample are compared.
 */
function copies<T extends { relPath: string; size: number }>(trip: readonly T[], open: (t: T) => Promise<Blob | null>, signal?: AbortSignal): (f: TripFile) => Promise<T | null> {
  const bySize = new Map<number, T[]>(), sampled = new Map<number, Map<number, T[]>>()
  for (const t of trip) { const l = bySize.get(t.size); if (l) l.push(t); else bySize.set(t.size, [t]) }
  const samplesOf = async (size: number, all: readonly T[]) => {
    const known = sampled.get(size)
    if (known) return known
    const out = new Map<number, T[]>()
    for (const t of all) {
      signal?.throwIfAborted()
      const s = await open(t).then((kept) => (kept ? sampleOf(kept) : null)).catch(() => null)
      if (s !== null) out.set(s, [...out.get(s) ?? [], t])
    }
    sampled.set(size, out)
    return out
  }
  return async (e) => {
    const all = bySize.get(e.size)
    if (!all) return null
    const f = await e.file(), s = await sampleOf(f)
    for (const t of (await samplesOf(e.size, all)).get(s) ?? []) {
      signal?.throwIfAborted()
      const kept = await open(t).catch(() => null)
      if (!kept || kept.size !== f.size) continue
      // Whichever of the two cannot be read, they are not known to be the same.
      if (await sameBytes(kept, f).catch(() => false)) return t
    }
    return null
  }
}

const note = (folder: FriendFolder, relPath: string, tripPath: string) => {
  // A drive may write accents another way than the friend's, and finds a folder written either way.
  const own = safePath(relPath).normalize('NFC'), there = tripPath.normalize('NFC')
  if (!`/${there}`.endsWith(`/${own}`)) return
  const at = there.slice(0, there.length - own.length)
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
  // Folders called exports, stickers or versions are the app's only in a trip of this app; else they hold photos as any other.
  const isTrip = await friend.getFile('travelbook.json').then((f) => f !== null, () => true)
  const scan = await scanFolder(stoppable, undefined, onProgress, isTrip)
  signal?.throwIfAborted()
  const items = datedItems(scan.items, { photos: [], picks: [], cameraOffsetsMin: {} })
  const folder: FriendFolder = { name: friend.name, photos: 0, at: new Map() }
  const group = (): Group => ({ photos: [], bytes: 0 })
  const daysOf = (all: readonly MediaItem[]) => span(all.map((i) => dayOf(i, offsets)))
  // A friend's may be of a whole camera, or of a wrong year: they tell the trip's days only when the owner's don't.
  const tripDays = daysOf(tripItems.filter((i) => !i.from)) ?? daysOf(tripItems)
  const failures = [...scan.failures, ...scan.empty], near = group(), undated = group(), far = group(), days: (string | null)[] = []
  const [from, to] = tripDays ? [shift(tripDays[0], -1), shift(tripDays[1], 1)] : ['', '9999-99-99']
  const copyOf = copies(tripItems, (t) => trip.getFile(t.relPath), signal)
  const isNear = (day: string) => day >= from && day <= to
  let same = 0, sameNear = 0
  for (const i of items) {
    signal?.throwIfAborted()
    const e = scan.files.get(i.id)!
    if (!e.size) { failures.push({ id: i.id, kind: i.kind, error: 'It is empty.' }); continue }
    // A day that is only in its name says enough to offer it.
    const day = dayOf(i, {}) ?? i.nameDay ?? null
    days.push(day)
    const twin = await copyOf(e).catch(() => null)
    if (twin) { same++; if (day !== null && isNear(day)) sameNear++; note(folder, e.relPath, twin.relPath); continue }
    const small = await scan.smallFiles(i.id), g = day === null ? undated : isNear(day) ? near : far
    g.photos.push({ ...e, folder, small, ...(small.length ? { google: { ...i.google, ...(i.gps ? { gps: i.gps, ...(i.alt !== undefined ? { alt: i.alt } : {}) } : {}) } } : {}) })
    g.bytes += e.size
  }
  signal?.throwIfAborted()
  folder.photos = days.length
  for (const g of [near, undated, far]) for (const j of new Set(g.photos.flatMap((p) => p.small))) g.bytes += j.size
  return { photos: days.length, same, sameNear, near, undated, far, friendDays: span(days), tripDays, failures, videos: scan.videos.length, zips: scan.zips }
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
 * is none for photos, with nothing written. `others`: the folders named as someone's, as `Ravi/Meera/`; none goes into one
 * of those inside `dir`, as it would be shown as that person's.
 */
export async function copyIn(trip: TripFolder, dir: string, files: readonly FriendPhoto[], opts: Copying = {}): Promise<CopiedIn> {
  if (!trip.canWrite || !trip.addPhoto) throw new ReadOnlyFolder()
  const top = photoDirs(dir).join('/')
  return navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => {
    if (!lock) throw new AddingElsewhere()
    return copyNow(trip, top, files, opts)
  })
}

interface Copying { others?: readonly string[]; signal?: AbortSignal; onProgress?(done: number, total: number): void }

async function copyNow(trip: TripFolder, top: string, files: readonly FriendPhoto[], { others = [], signal, onProgress }: Copying): Promise<CopiedIn> {
  const r: CopiedIn = { added: [], same: 0, failed: [], full: false, cancelled: false }
  const there = new There(), photos: TripFile[] = []
  for await (const e of trip.list()) {
    if (signal?.aborted) return { ...r, cancelled: true }
    there.add(e)
    if (isTripPhoto(e.relPath)) photos.push(e)
  }
  const inside = others.map(foldName).filter((o) => o.startsWith(`${foldName(top)}/`) && o.length > top.length + 1)
  const copyOf = copies(photos, (t) => t.file(), signal)
  let done = 0
  const step = () => onProgress?.(++done, files.length)
  onProgress?.(0, files.length)

  // Another window may have added the same ones since they were looked at.
  const folders = new Map<FriendFolder, { folder: FriendFolder; files: FriendPhoto[] }>()
  for (const f of files) {
    if (signal?.aborted) return { ...r, cancelled: true }
    let g = folders.get(f.folder)
    if (!g) folders.set(f.folder, (g = { folder: { ...f.folder, at: new Map(f.folder.at) }, files: [] }))
    const twin = await copyOf(f).catch(() => null)
    if (!twin) { g.files.push(f); continue }
    r.same++
    note(g.folder, f.relPath, twin.relPath)
    step()
  }

  const unreadable = (e: unknown) => { throw new PhotoUnreadable(e) }
  const put = async (path: string, from: TripFile, how: { exact?: boolean; numbered?: boolean }): Promise<string> => {
    const file = await from.file().catch(unreadable)
    const kept = await trip.addPhoto!(dirOf(path), baseOf(path), file, { ...how, signal })
    there.add({ relPath: kept, size: file.size, file: async () => file })
    return kept
  }
  for (const { folder, files } of folders.values()) {
    for (let left = files; left.length;) {
      const { now, later } = apart(left)
      const base = await placeFor(now, folder, top, there, inside)
      // A small file that is there without its photo, or beside another, would give its date to one that has none.
      const own = new Set(now.flatMap((f) => f.small.map((s) => foldName(base + safePath(s.relPath)))))
      const dated = spokenFor(there.smallFiles().filter((p) => !own.has(foldName(p))))
      for (const f of now) {
        if (signal?.aborted) return { ...r, cancelled: true }
        try {
          // The small files first: a photo that is there already is not looked at again, so they would never follow.
          // And one of a photo that never comes would be left for another's.
          if (f.small.length) await f.file().then((x) => x.slice(0, SAMPLE).arrayBuffer()).catch(unreadable)
          for (const s of f.small) { const as = base + safePath(s.relPath); if (!there.at(as).some((e) => e.size)) await put(as, s, { exact: true }) }
          const as = base + safePath(f.relPath)
          r.added.push(await put(as, f, f.small.length ? { exact: true } : { numbered: dated(as) }))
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

/** The files of the trip as they are now, found by `foldName`: some drives have two of a name that is one on others. */
class There {
  private files = new Map<string, TripFile[]>()
  private dirs = new Set<string>()
  add(e: TripFile) {
    const k = foldName(e.relPath)
    this.files.set(k, [...this.at(k).filter((o) => o.relPath !== e.relPath), e])
    for (let d = dirOf(k); d && !this.dirs.has(d); d = dirOf(d)) this.dirs.add(d)
  }
  at(path: string): readonly TripFile[] { return this.files.get(foldName(path)) ?? [] }
  isDir(path: string): boolean { return this.dirs.has(foldName(path)) }
  paths(): string[] { return [...this.files.keys()] }
  /** Those with something in them. */
  smallFiles(): string[] { return [...this.files.values()].flat().filter((e) => e.size && /\.json$/i.test(e.relPath)).map((e) => e.relPath) }
}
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

/**
 * The folder in the trip these go into, as `Ravi/`: where others of their folder are, or that of the person, or a new one
 * below it. `inside`: folders below it that are someone else's, as `foldName` has them.
 */
async function placeFor(files: readonly FriendPhoto[], folder: FriendFolder, top: string, there: There, inside: readonly string[]): Promise<string> {
  const made = `${top}/${safe(folder.name) || 'Photos'}`
  // One photo that is somewhere else too says nothing of the others: only a folder made for them does, or one with most of them.
  const isMade = (p: string) => { const k = foldName(p), m = foldName(made); return k === `${foldName(top)}/` || (k.startsWith(m) && /^(?: \d+)?\/$/.test(k.slice(m.length))) }
  const known = [...folder.at].filter(([p, n]) => foldName(p).startsWith(`${foldName(top)}/`) && (isMade(p) || n * 2 > folder.photos)).sort((a, b) => b[1] - a[1]).map(([p]) => p)
  const same = async (a: TripFile, b: TripFile) => a.size === b.size && await Promise.all([a.file(), b.file()]).then(([x, y]) => sameBytes(x, y)).catch(() => false)
  // One that cannot be looked at is listed as if it were empty.
  const isFilled = async (e: TripFile) => e.size > 0 || await e.file().then((f) => f.size > 0, () => true)
  /** Whether what is there leaves the name free. An empty one can only be filled under its very name (see addPhoto). */
  const isFree = async (path: string, small?: TripFile): Promise<boolean> => {
    if (there.isDir(path)) return false
    for (const e of there.at(path)) if (await isFilled(e) ? !small || !await same(e, small) : baseOf(e.relPath) !== baseOf(path)) return false
    return true
  }
  /** Whether each can go there, and those with small files under their names. */
  const fits = async (base: string): Promise<boolean> => {
    for (const f of files) {
      const path = base + safePath(f.relPath), low = foldName(path)
      if (inside.some((o) => low.startsWith(o))) return false
      // A file where a folder has to be.
      for (let d = dirOf(path); d.length > top.length; d = dirOf(d)) if (there.at(d).length) return false
      if (!f.small.length) continue
      if (!await isFree(path)) return false
      for (const s of f.small) if (!await isFree(base + safePath(s.relPath), s)) return false
    }
    return true
  }
  for (const base of [...known, `${top}/`]) if (await fits(base)) return base
  // There may be what a copying that was cut off left of these very files.
  const ours = new Set(files.flatMap((f) => [f, ...f.small]).map((x) => foldName(safePath(x.relPath))))
  for (let n = 1; ; n++) {
    const path = `${made}${n === 1 ? '' : ` ${n}`}`, low = foldName(path)
    if (there.paths().every((k) => k !== low && (!k.startsWith(`${low}/`) || ours.has(k.slice(low.length + 1)))) && await fits(`${path}/`)) return `${path}/`
  }
}
