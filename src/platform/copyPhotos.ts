// Copies chosen photos into a trip kept in the browser, one at a time and as they are. Phones hand photos over under
// names that say little (image.jpg for each, or another number each time), so a name never decides: the same photo is
// known by what is in it, and another of the same name is kept under a new one.
import type { GoogleFacts } from '../core/google/sidecar'
import { isMediaPath, isVideoPath, readExif } from '../core/media'
import { keptBytes } from '../offline/room'
import { isFull } from './idbWrite'
import { fromFile, type Incoming, type LeftOut } from './incoming'
import { sameBytes } from './sameBytes'
import { TripGone, addFacts, getPhoto, getTrip, putPhoto, removePhotos, updateTrip, withTrip, type DeviceTrip } from './trips'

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
  /** What of a zip was left out before copying. */
  left?: LeftOut
  cancelled: boolean
}

const EXT_OF: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heic', 'image/x-adobe-dng': 'dng' }

/** The name to keep a file under: never hidden, and with an ending the app knows when its type tells one. */
function nameOf(f: Pick<Incoming, 'name' | 'type'>): string {
  const name = f.name.replace(/[/\\]/g, '-').replace(/^\.+/, '') || 'photo'
  const ext = EXT_OF[f.type]
  return ext && !isMediaPath(name) && !isVideoPath(name) ? `${name}.${ext}` : name
}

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
async function makeRoom(id: string, r: CopyResult, has: { relPath: string; size: number }[], room: Room): Promise<void> {
  const size = new Map(has.map((p) => [p.relPath, p.size]))
  const gone: string[] = []
  for (let freed = 0; r.added.length && (!gone.length || freed < r.added.length * room.perPhoto + room.book);) {
    const last = r.added.pop()!
    gone.unshift(last)
    freed += size.get(last) ?? 0
  }
  r.full.unshift(...gone)
  if (gone.length) await removePhotos(id, gone)
}

const reason = (e: unknown): string => {
  if (!(e instanceof Error)) return 'the browser would not keep it'
  if (e.name === 'NotReadableError' || e.name === 'NotFoundError') return 'the device did not hand it over'
  return e instanceof DOMException ? 'the browser would not keep it' : e.message || e.name
}

interface CopyOptions { signal?: AbortSignal; onProgress?(done: number, total: number): void; room?: Room; left?: LeftOut }

/** Throws TripGone when the trip is deleted meanwhile. */
export const copyPhotos = (trip: DeviceTrip, files: readonly (File | Incoming)[], opts: CopyOptions = {}): Promise<CopyResult> =>
  withTrip(trip.id, () => copyInto(trip.id, files.map((f) => ('open' in f ? f : fromFile(f))), opts))

async function copyInto(id: string, files: readonly Incoming[], { signal, onProgress, room = ROOM, left }: CopyOptions): Promise<CopyResult> {
  const r: CopyResult = { added: [], same: 0, videos: 0, notPhotos: 0, failed: [], full: [], cancelled: false, ...(left ? { left: { ...left } } : {}) }
  const trip = await getTrip(id)
  if (!trip) throw new TripGone()
  const has = trip.photos.map((p) => ({ relPath: p.relPath, size: p.size }))
  const taken = new Set(has.map((p) => p.relPath.toLowerCase())), next = new Map<string, number>()
  const photos = files.filter((f) => isMediaPath(nameOf(f))).length, before = trip.incomplete, zip = left ? { zip: true as const } : {}
  // Should this be cut short, the trip says so.
  if (photos) await updateTrip(id, { incomplete: before ?? { chosen: has.length + photos, ...zip } })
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

  /** Keeps a facts' news with a photo that is there already, and says so if the photo itself had not known it. */
  const tell = async (relPath: string, google: GoogleFacts) => {
    const news = await addFacts(id, relPath, google)
    if (!news.utc && !news.gps) return
    const kept = await getPhoto(id, relPath), own = kept && await readExif(kept).catch(() => null)
    if ((news.utc && !own?.takenAt) || (news.gps && !own?.gps)) (r.told ??= []).push(relPath)
  }
  const keep = async (f: Incoming): Promise<void> => {
    if (!f.size) throw new Error('it is empty')
    const name = nameOf(f), file = await f.open()
    await file.slice(0, 16).arrayBuffer() // that it can be read at all, before anything is kept
    const here = await isHere(file), google = await f.google?.().catch(() => null)
    if (here !== null) {
      r.same++
      if (google) await tell(here, google)
      return
    }
    const relPath = freePath(name, taken, next)
    await putPhoto(id, file, { relPath, size: f.size, type: f.type, lastModified: f.lastModified, ...(google && Object.keys(google).length ? { google } : {}) })
    taken.add(relPath.toLowerCase())
    has.push({ relPath, size: f.size })
    note(relPath, f.size)
    r.added.push(relPath)
  }

  for (const [i, f] of files.entries()) {
    if (signal?.aborted) { r.cancelled = true; break }
    const name = nameOf(f)
    if (isVideoPath(name) || f.type.startsWith('video/')) r.videos++
    else if (!isMediaPath(name)) r.notPhotos++
    else {
      // A damaged one gives way to a photo it was to stand in for, the first that is whole.
      for (const { photo, as } of [{ photo: f, as: null }, ...(f.or ?? [])]) {
        try {
          await keep(photo)
          if (as && r.left) r.left[as]--
          break
        } catch (e) {
          if (e instanceof TripGone) throw e
          if (isFull(e)) { r.full = files.slice(i).map(nameOf).filter(isMediaPath); break }
          r.failed.push({ name: photo.name, why: reason(e) })
          if (as && r.left) r.left[as]--
        }
      }
      if (r.full.length) break
    }
    onProgress?.(i + 1, files.length)
  }
  if (r.full.length) await makeRoom(id, r, has, room)
  /** How many it was to have, where it has not got them; a trip cut short before stays so until its photos are here, or as many were gone through. */
  const short = r.full.length ? { chosen: trip.photos.length + r.added.length + r.full.length, ...zip }
    : r.cancelled || (before && photos < before.chosen && has.length < before.chosen) ? before : undefined
  // With nothing of this time's to take out again, a full store may not even take the mark.
  const marked = await updateTrip(id, ({ incomplete: _, ...t }) => (short ? { ...t, incomplete: short } : t)).catch((e) => { if (isFull(e)) return true; throw e })
  if (!marked) throw new TripGone()
  return r
}

/** Whether so many photos of so many bytes fit in what the browser still gives, with what is kept besides them. */
export async function spaceFor(bytes: number, photos: number, room: Room = ROOM): Promise<{ fits: boolean; needed: number; free: number | null }> {
  const needed = Math.ceil(bytes * 1.05) + photos * room.perPhoto + room.book
  const e = await navigator.storage?.estimate?.().catch(() => null)
  let free = e?.quota === undefined ? null : Math.max(0, e.quota - (e.usage ?? 0))
  // What the app keeps of itself counts as used, but goes when photos need its room.
  if (free !== null && free < needed) free += await keptBytes().catch(() => 0)
  return { fits: free === null || needed <= free, needed, free }
}

const NAMED = 8
const names = (all: string[]): string => all.slice(0, NAMED).join(', ') + (all.length > NAMED ? ` and ${all.length - NAMED} more` : '')
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export function copySummary(r: CopyResult): string {
  const n = r.added.length
  const { left } = r, videos = r.videos + (left?.videos ?? 0), others = r.notPhotos + (left?.others ?? 0)
  return [
    `${n ? count(n, 'photo') : 'No photos'} added${r.cancelled ? ' before you stopped' : ''}.`,
    r.same && `${count(r.same, 'was', 'were')} there already.`,
    r.told?.length && `${count(r.told.length, 'of them now has its date or place', 'of them now have their dates or places')} from Google Photos.`,
    left?.twice && (left.twice === 1 ? '1 photo came more than once, and is used once.' : `${left.twice} photos came more than once, and are used once.`),
    left?.edited && `Of ${count(left.edited, 'photo')} edited in Google Photos the edited ${left.edited === 1 ? 'copy is' : 'copies are'} used.`,
    videos && `${count(videos, 'video')} left out.`,
    left?.live && `The moving ${left.live === 1 ? 'part of a live photo was' : `parts of ${left.live} live photos were`} left out.`,
    others && `${count(others, 'other file')} left out.`,
    r.failed.length && `${r.failed.length} could not be read: ${names(r.failed.map((f) => `${f.name} (${f.why})`))}.`,
    r.full.length && `There was no room for ${r.full.length} more: ${names(r.full)}.`,
  ].filter(Boolean).join(' ')
}
