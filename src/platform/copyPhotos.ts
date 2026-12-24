// Copies chosen photos into a trip kept in the browser, one at a time and as they are. Phones hand photos over under
// names that say little (image.jpg for each, or another number each time), so a name never decides: the same photo is
// known by what is in it, and another of the same name is kept under a new one.
import { isMediaPath, isVideoPath } from '../core/media'
import { keptBytes } from '../offline/room'
import { isFull } from './idbWrite'
import { fromFile, type Incoming, type LeftOut } from './incoming'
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
function freePath(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.')
  for (let n = 1; ; n++) {
    const s = n === 1 ? name : `${name.slice(0, dot)} (${n})${name.slice(dot)}`
    if (!taken.has(s.toLowerCase())) return s
  }
}

const PIECE = 1 << 20, FIRST = 1 << 12 // two photos of one size mostly differ at once
/** Whether two files of one size hold the same, read a piece at a time. */
async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  for (let at = 0, n = FIRST; at < a.size; at += n, n = PIECE) {
    const [x, y] = await Promise.all([a, b].map(async (f) => new Uint8Array(await f.slice(at, at + n).arrayBuffer())))
    if (x.some((v, i) => v !== y[i])) return false
  }
  return true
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
  const r: CopyResult = { added: [], same: 0, videos: 0, notPhotos: 0, failed: [], full: [], cancelled: false, ...(left ? { left } : {}) }
  const trip = await getTrip(id)
  if (!trip) throw new TripGone()
  const has = trip.photos.map((p) => ({ relPath: p.relPath, size: p.size }))
  const taken = new Set(has.map((p) => p.relPath.toLowerCase()))
  const photos = files.filter((f) => isMediaPath(nameOf(f))).length, before = trip.incomplete
  // Should this be cut short, the trip says so.
  if (photos) await updateTrip(id, { incomplete: before ?? { chosen: has.length + photos } })
  onProgress?.(0, files.length)

  /** Under what name the trip has this very photo. */
  const isHere = async (f: File): Promise<string | null> => {
    for (const p of has) {
      if (p.size !== f.size) continue
      const kept = await getPhoto(id, p.relPath)
      if (kept && await sameBytes(kept, f)) return p.relPath
    }
    return null
  }

  for (const [i, f] of files.entries()) {
    if (signal?.aborted) { r.cancelled = true; break }
    const name = nameOf(f)
    if (isVideoPath(name) || f.type.startsWith('video/')) r.videos++
    else if (!isMediaPath(name)) r.notPhotos++
    else if (!f.size) r.failed.push({ name: f.name, why: 'it is empty' })
    else {
      try {
        const file = await f.open()
        await file.slice(0, 16).arrayBuffer() // that it can be read at all, before anything is kept
        const here = await isHere(file), google = await f.google?.().catch(() => null)
        if (here !== null) {
          r.same++
          if (google && await addFacts(id, here, google)) (r.told ??= []).push(here)
        } else {
          const relPath = freePath(name, taken)
          await putPhoto(id, file, { relPath, size: f.size, type: f.type, lastModified: f.lastModified, ...(google && Object.keys(google).length ? { google } : {}) })
          taken.add(relPath.toLowerCase())
          has.push({ relPath, size: f.size })
          r.added.push(relPath)
        }
      } catch (e) {
        if (e instanceof TripGone) throw e
        if (isFull(e)) { r.full = files.slice(i).map(nameOf).filter(isMediaPath); break }
        r.failed.push({ name: f.name, why: reason(e) })
      }
    }
    onProgress?.(i + 1, files.length)
  }
  if (r.full.length) await makeRoom(id, r, has, room)
  /** How many it was to have, where it has not got them; a trip cut short before stays so until its photos are here, or as many were gone through. */
  const short = r.full.length ? { chosen: trip.photos.length + r.added.length + r.full.length }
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
    left?.twice && (left.twice === 1 ? '1 photo came in two folders, and is used once.' : `${left.twice} photos came in two folders, and are used once.`),
    left?.edited && `Of ${count(left.edited, 'photo')} edited in Google Photos the edited ${left.edited === 1 ? 'copy is' : 'copies are'} used.`,
    videos && `${count(videos, 'video')} left out.`,
    left?.live && `The moving ${left.live === 1 ? 'part of a live photo was' : `parts of ${left.live} live photos were`} left out.`,
    others && `${count(others, 'other file')} left out.`,
    r.failed.length && `${r.failed.length} could not be read: ${names(r.failed.map((f) => `${f.name} (${f.why})`))}.`,
    r.full.length && `There was no room for ${r.full.length} more: ${names(r.full)}.`,
  ].filter(Boolean).join(' ')
}
