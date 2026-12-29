// Copies chosen photos into a trip kept in the browser, one at a time and as they are. Phones hand photos over under
// names that say little (image.jpg for each, or another number each time), so a name never decides: the same photo is
// known by what is in it, and another of the same name is kept under a new one.
import type { GoogleFacts } from '../core/google/sidecar'
import { isMediaPath, isVideoPath, readExif } from '../core/media'
import { keptBytes } from '../offline/room'
import { photoDirs } from './folder'
import { isFull } from './idbWrite'
import { fromFile, nameOf, type Incoming, type LeftOut, type Taken } from './incoming'
import { sameBytes } from './sameBytes'
import { TripGone, addFacts, addStandIns, getPhoto, getTrip, putPhoto, removePhotos, updateTrip, withTrip, type DeviceTrip } from './trips'

export interface CopyResult {
  /** The names they were kept under. */
  added: string[]
  /** Already in the trip, or chosen twice. */
  same: number
  videos: number
  notPhotos: number
  failed: { name: string; why: string }[]
  /** Not kept for want of room. */
  full: string[]
  /** There already, and dated or placed only now, by what came from Google Photos with them this time. */
  told?: string[]
  /** Of how many that are there it was said when or where, and they knew it themselves. */
  known?: number
  /** There already, whose copy edited in Google Photos came only now and is used instead. */
  paired?: string[]
  /** What was left out before copying. */
  left?: LeftOut
  cancelled: boolean
}

/** Without the folder it is kept below. */
const plainName = (relPath: string) => relPath.slice(relPath.lastIndexOf('/') + 1)

/** `IMG_1.JPG`, `IMG_1 (2).JPG`, … Upper and lower case are one, as they are on many computers. */
function freePath(name: string, taken: Set<string>, next: Map<string, number>): string {
  const dot = name.lastIndexOf('.'), low = name.toLowerCase()
  for (let n = next.get(low) ?? 1; ; n++) {
    const s = n === 1 ? name : `${name.slice(0, dot)} (${n})${name.slice(dot)}`
    if (!taken.has(s.toLowerCase())) { next.set(low, n + 1); return s }
  }
}

/** A number for how a file begins, so that many of one size need not each be read again to be told apart. */
async function startOf(f: Blob): Promise<number> {
  let h = 0x811c9dc5
  for (const b of new Uint8Array(await f.slice(0, 1 << 12).arrayBuffer())) h = Math.imul(h ^ b, 0x01000193)
  return h
}

/** What is kept besides the photos: a thumbnail of each, and the book with its earlier versions. In bytes, and rather too much. */
export interface Room { perPhoto: number; book: number }
const ROOM: Room = { perPhoto: 120e3, book: 3e6 }
/**
 * A full store takes nothing more, however small, and the book of these photos has to be kept too: the last ones added
 * go again until there is room for that, and one at least.
 */
async function makeRoom(id: string, r: CopyResult, has: { relPath: string; size: number }[], room: Room): Promise<Set<string>> {
  const size = new Map(has.map((p) => [p.relPath, p.size]))
  const gone: string[] = []
  for (let freed = 0; r.added.length && (!gone.length || freed < r.added.length * room.perPhoto + room.book);) {
    const last = r.added.pop()!
    gone.unshift(last)
    freed += size.get(last) ?? 0
  }
  r.full.unshift(...gone.map(plainName))
  if (gone.length) await removePhotos(id, gone)
  return new Set(gone)
}

const reason = (e: unknown): string => {
  if (!(e instanceof Error)) return 'the browser would not keep it'
  if (e.name === 'NotReadableError' || e.name === 'NotFoundError') return 'the device did not hand it over'
  return e instanceof DOMException ? 'the browser would not keep it' : e.message || e.name
}

interface CopyOptions { /** The folder they are kept below, as `Ravi/`: a friend's photos are told apart by it. */ into?: string; signal?: AbortSignal; onProgress?(done: number, total: number): void; room?: Room; left?: LeftOut; /** What goes with photos that come out of zips. */ taken?: Omit<Taken, 'photos' | 'left'> }

/** What a photo of a zip that is still to come is known by, whatever name it is kept under: a number made of its name and size. */
function markOf(name: string, size: number): number {
  let h = 0x811c9dc5
  for (const c of `${name.toLowerCase()}|${size}`) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193)
  return h
}
const markOfFile = (f: Incoming) => markOf(nameOf(f), f.size)
/** All that is settled when a file was gone through: itself and what it stands in for. */
const marksOf = (f: Incoming): number[] => [markOfFile(f), ...(f.or ?? []).flatMap((o) => marksOf(o.photo))]
/** A photo of the trip may have been given a number of the app's own. */
function marksOfKept({ relPath, size }: { relPath: string; size: number }): number[] {
  const name = plainName(relPath)
  return [markOf(name, size), markOf(name.replace(/ \(\d+\)(?=\.[^.]*$)/, ''), size)]
}

/** Some sizes and as many more as bring each to the number it has in `more`. */
function withSizes(sizes: readonly number[], more: readonly number[]): number[] {
  const f = (size: number) => ({ size })
  return [...sizes, ...stillToCome(more.map(f), sizes.map(f)).map((x) => x.size)]
}

/** Those of some files the trip has not got yet, going by their sizes: only what is still to be copied needs room. */
export function stillToCome<T extends { size: number }>(files: readonly T[], here: readonly { size: number }[]): T[] {
  const has = new Map<number, number>()
  for (const p of here) has.set(p.size, (has.get(p.size) ?? 0) + 1)
  return files.filter((f) => { const n = has.get(f.size) ?? 0; if (n) has.set(f.size, n - 1); return !n })
}

/** Throws TripGone when the trip is deleted meanwhile, and at once for an `into` the app does not see as photos' (see photoDirs). */
export const copyPhotos = (trip: DeviceTrip, files: readonly (File | Incoming)[], opts: CopyOptions = {}): Promise<CopyResult> =>
  withTrip(trip.id, () => copyInto(trip.id, files.map((f) => ('open' in f ? f : fromFile(f))), opts))

async function copyInto(id: string, files: readonly Incoming[], { into, signal, onProgress, room = ROOM, left, taken }: CopyOptions): Promise<CopyResult> {
  const dir = into === undefined ? '' : `${photoDirs(into).join('/')}/`
  const r: CopyResult = { added: [], same: 0, videos: 0, notPhotos: 0, failed: [], full: [], cancelled: false, ...(left ? { left: { ...left } } : {}) }
  const trip = await getTrip(id)
  if (!trip) throw new TripGone()
  const has = trip.photos.map((p) => ({ relPath: p.relPath, size: p.size }))
  const inUse = new Set(has.map((p) => p.relPath.toLowerCase())), next = new Map<string, number>()
  const all = files.filter((f) => isMediaPath(nameOf(f))), photos = all.length, before = trip.incomplete, zip = taken?.zips.length ? { zip: true as const } : {}
  const zips = [...new Set([...trip.zips ?? [], ...taken?.zips ?? []])]
  // Should this be cut short, the trip says so, and which photos it was about. What an earlier version noted stays as it is.
  const old = !!before && !before.due && !before.sizes
  const due = [...new Set([...before?.due ?? [], ...all.filter((f) => f.from).map(markOfFile)])], sizes = withSizes(before?.sizes ?? [], all.filter((f) => !f.from).map((f) => f.size))
  const lacking = (due: number[], sizes: number[]) => ({ ...(due.length ? { due } : {}), ...(sizes.length ? { sizes } : {}) })
  const forWhom = before?.into ? { into: before.into } : {}, whose = [...new Set([...(before ? before.into ?? [''] : []), dir])], withThese = whose.some(Boolean) ? { into: whose } : {}
  if (photos || zips.length > (trip.zips?.length ?? 0)) {
    await updateTrip(id, { ...(zips.length ? { zips } : {}), ...(photos ? { incomplete: old ? before : { chosen: has.length + photos, ...before, ...zip, ...lacking(due, sizes), ...withThese } } : {}) })
  }
  onProgress?.(0, files.length)

  /** Under what name the trip has this very photo. */
  const isHere = async (f: File): Promise<string | null> => {
    const some = bySize.get(f.size)
    if (!some?.length) return null
    const start = await startOf(f)
    for (const p of some) {
      if (p.start !== undefined && p.start !== start) continue
      const kept = await getPhoto(id, p.relPath)
      if (!kept) continue
      p.start ??= await startOf(kept)
      if (p.start === start && await sameBytes(kept, f)) return p.relPath
    }
    return null
  }
  const bySize = new Map<number, { relPath: string; start?: number }[]>()
  const note = (relPath: string, size: number) => { const l = bySize.get(size), p = { relPath }; if (l) l.push(p); else bySize.set(size, [p]) }
  for (const p of has) note(p.relPath, p.size)

  /** News of photos that are there already; and under what name each file came to be in the trip. */
  const facts = new Map<string, GoogleFacts>(), keptAs = new Map<Incoming, string>()
  /** Keeps them, and says of which photo that is more than it knew itself. */
  const tell = async () => {
    for (const [relPath, news] of await addFacts(id, facts)) {
      const kept = await getPhoto(id, relPath), own = kept && await readExif(kept).catch(() => null)
      if ((news.utc && !own?.takenAt) || (news.gps && (!own?.gps || (own.gps[0] === 0 && own.gps[1] === 0)))) (r.told ??= []).push(relPath)
      else r.known = (r.known ?? 0) + 1
    }
  }
  const keep = async (f: Incoming): Promise<void> => {
    if (!f.size) throw new Error('it is empty')
    const name = nameOf(f), file = await f.open()
    await file.slice(0, 16).arrayBuffer() // that it can be read at all, before anything is kept
    const here = await isHere(file), google = await f.google?.().catch(() => null)
    if (here !== null) {
      r.same++
      keptAs.set(f, here)
      if (google) facts.set(here, google)
      return
    }
    const relPath = freePath(dir + name, inUse, next)
    const from = f.from && { ...f.from, zip: zips.indexOf(f.from.zip) }
    await putPhoto(id, file, { relPath, size: f.size, type: f.type, lastModified: f.lastModified, ...(google && Object.keys(google).length ? { google } : {}), ...(from && from.zip >= 0 ? { from } : {}) })
    keptAs.set(f, relPath)
    inUse.add(relPath.toLowerCase())
    has.push({ relPath, size: f.size })
    note(relPath, f.size)
    r.added.push(relPath)
  }

  /** Counts what is no photo. */
  const isPhoto = (f: Incoming): boolean => {
    const name = nameOf(f), video = isVideoPath(name) || f.type.startsWith('video/')
    if (video) r.videos++
    else if (!isMediaPath(name)) r.notPhotos++
    else return true
    return false
  }
  let through = 0
  for (const [i, f] of files.entries()) {
    if (signal?.aborted) break
    if (isPhoto(f)) {
      // A damaged one gives way to a photo it was to stand in for, the first that is whole.
      for (const { photo, as } of [{ photo: f, as: null }, ...(f.or ?? [])]) {
        try {
          await keep(photo)
          if (as && r.left) r.left[as]--
          break
        } catch (e) {
          if (e instanceof TripGone) throw e
          if (isFull(e)) { r.full = [f, ...files.slice(i + 1).filter(isPhoto)].map(nameOf); break }
          r.failed.push({ name: photo.name, why: reason(e) })
          if (as && r.left) r.left[as]--
        }
      }
      if (r.full.length) break
    }
    through = i + 1
    onProgress?.(through, files.length)
  }
  // Also when it was pressed while the last one was copied.
  if (signal?.aborted) r.cancelled = true
  const gone = r.full.length ? await makeRoom(id, r, has, room) : new Set<string>()
  if (!r.cancelled) for (const t of taken?.tells ?? []) { const google = facts.has(t.relPath) ? null : await t.google().catch(() => null); if (google) facts.set(t.relPath, google) }
  // What is news of photos that are here is not worth an error when there is no room even for that.
  const fine = (e: unknown) => { if (!isFull(e)) throw e; return [] }
  await tell().catch(fine)
  const by = new Map((taken?.pairs ?? []).flatMap((p) => { const to = typeof p.by === 'string' ? p.by : keptAs.get(p.by); return to === undefined ? [] : [[p.relPath, to] as const] }))
  const paired = await addStandIns(id, by).catch(fine)
  if (paired.length) r.paired = paired
  // What a trip was still to have: until those very photos are here, or were gone through. Earlier versions noted only how many.
  const done = files.slice(0, through).filter((f) => !gone.has(keptAs.get(f) ?? '')), stay = has.filter((p) => !gone.has(p.relPath))
  const settled = new Set([...done, ...taken?.given ?? []].flatMap(marksOf)), here = new Set(stay.flatMap(marksOfKept))
  const dueStill = (r.cancelled ? before?.due ?? [] : due).filter((m) => !here.has(m) && !settled.has(m))
  // Of a size there may be several. One that could not be read, or was the same as another, is not here, but was gone through.
  const met = new Set<string>(), besides = done.filter((f) => { const at = keptAs.get(f); if (at === undefined || met.has(at)) return true; met.add(at); return false })
  const sizesStill = stillToCome((r.cancelled ? before?.sizes ?? [] : sizes).map((size) => ({ size })), [...stay, ...besides]).map((x) => x.size)
  const some = dueStill.length + sizesStill.length > 0
  const short = old ? (r.full.length || r.cancelled || (photos < before.chosen && has.length < before.chosen) ? before : undefined)
    : r.full.length ? { chosen: trip.photos.length + r.added.length + r.full.length, ...zip, ...lacking(dueStill, sizesStill), ...withThese }
      : some ? { chosen: before?.chosen ?? 0, ...(before?.zip ? { zip: true as const } : {}), ...lacking(dueStill, sizesStill), ...forWhom } : undefined
  // With nothing of this time's to take out again, a full store may not even take the mark.
  const marked = await updateTrip(id, ({ incomplete: _, ...t }) => (short ? { ...t, incomplete: short } : t)).catch((e) => { if (isFull(e)) return true; throw e })
  if (!marked) throw new TripGone()
  return r
}

/** Whether so many photos of so many bytes fit in what the browser still gives, with what is kept besides them. */
export async function spaceFor(bytes: number, photos: number, room: Room = ROOM): Promise<{ fits: boolean; /** The photos themselves would, with nothing to spare. */ could: boolean; needed: number; free: number | null }> {
  const needed = Math.ceil(bytes * 1.05) + photos * room.perPhoto + room.book
  const e = await navigator.storage?.estimate?.().catch(() => null)
  let free = e?.quota === undefined ? null : Math.max(0, e.quota - (e.usage ?? 0))
  // What the app keeps of itself counts as used, but goes when photos need its room.
  if (free !== null && free < needed) free += await keptBytes().catch(() => 0)
  return { fits: free === null || needed <= free, could: free === null || bytes <= free, needed, free }
}

const NAMED = 8
export const names = (all: string[], of = all.length): string => all.slice(0, NAMED).join(', ') + (of > NAMED ? ` and ${of - NAMED} more` : '')
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** What did not come along, by name where these are known. */
export function leftWords({ videos, pictures, zips, live, others, names: by }: LeftOut): string {
  const which = (l: string[], n: number) => (l.length ? `: ${names(l, n)}` : '')
  return [
    videos && `${count(videos, 'video')} left out${which(by.videos, videos)}.`,
    pictures && `${count(pictures, 'picture')} of a kind the app cannot use left out${which(by.pictures, pictures)}.`,
    zips && `${count(zips, 'zip')} inside the zip left out${which(by.zips, zips)}.`,
    live && `The moving ${live === 1 ? 'part of a live photo was' : `parts of ${live} live photos were`} left out.`,
    others && `${count(others, 'other file')} left out${which(by.others, others)}.`,
  ].filter(Boolean).join(' ')
}
const NONE: LeftOut = { videos: 0, live: 0, edited: 0, twice: 0, pictures: 0, zips: 0, others: 0, names: { videos: [], pictures: [], zips: [], others: [] } }

/** Photos that were there, and know more now. */
export function toldWords({ told: all, same }: CopyResult): string {
  const told = all?.length ?? 0
  return !told ? '' : told <= same ? `${count(told, 'of them now has its date or place', 'of them now have their dates or places')} from Google Photos.`
    : `${count(told, 'photo of this trip now has its date or place', 'photos of this trip now have their dates or places')} from Google Photos.`
}

/** All that did not come along, of what was chosen. */
export const leftOf = ({ left, videos, notPhotos }: CopyResult): string => leftWords({ ...NONE, ...left, videos: videos + (left?.videos ?? 0), others: notPhotos + (left?.others ?? 0) })

export function copySummary(r: CopyResult): string {
  const n = r.added.length
  const { left } = r, told = r.told?.length ?? 0, paired = r.paired?.length ?? 0
  // Nothing came and nothing was news: "No photos added" alone would read as if it had failed.
  const old = !n && !r.same && !told && !paired && !r.failed.length && !r.full.length && !r.cancelled ? r.known ?? 0 : 0
  return [
    old > 0 ? `Nothing new: ${count(old, 'photo of this trip', 'photos of this trip')} already had the dates or places it gives.`
      : (n > 0 || r.same > 0 || r.failed.length > 0 || r.full.length > 0 || r.cancelled || !(told || paired)) && `${n ? count(n, 'photo') : 'No photos'} added${r.cancelled ? ' before you stopped' : ''}.`,
    r.same && `${count(r.same, 'was', 'were')} there already.`,
    toldWords(r),
    paired > 0 && `Of ${count(paired, 'photo')} that ${paired === 1 ? 'was' : 'were'} here before the edited ${paired === 1 ? 'copy has' : 'copies have'} come. An original you have not picked is now under "Other versions".`,
    left?.twice && (left.twice === 1 ? '1 photo came more than once, and is used once.' : `${left.twice} photos came more than once, and are used once.`),
    left?.edited && `Of ${count(left.edited, 'photo')} edited in Google Photos the edited ${left.edited === 1 ? 'copy is' : 'copies are'} used.`,
    leftOf(r),
    r.failed.length && `${r.failed.length} could not be read: ${names(r.failed.map((f) => `${f.name} (${f.why})`))}.`,
    r.full.length && `There was no room for ${r.full.length} more: ${names(r.full)}.`,
  ].filter(Boolean).join(' ')
}
