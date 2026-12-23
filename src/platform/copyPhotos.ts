// Copies chosen photos into a trip kept in the browser, one at a time and as they are. Phones hand photos over under
// names that say little (image.jpg for each, or another number each time), so a name never decides: the same photo is
// known by what is in it, and another of the same name is kept under a new one.
import { isMediaPath, isVideoPath } from '../core/media'
import { getPhoto, getTrip, isFull, putPhoto, removePhotos, updateTrip, type DeviceTrip } from './trips'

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
  cancelled: boolean
}

const EXT_OF: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heic', 'image/x-adobe-dng': 'dng' }

/** The name to keep a file under: never hidden, and with an ending the app knows when its type tells one. */
function nameOf(f: File): string {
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

const PIECE = 1 << 20
/** Whether two files of one size hold the same, read a piece at a time. */
async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  for (let at = 0; at < a.size; at += PIECE) {
    const [x, y] = await Promise.all([a, b].map(async (f) => new Uint8Array(await f.slice(at, at + PIECE).arrayBuffer())))
    if (x.some((v, i) => v !== y[i])) return false
  }
  return true
}

const ROOM_SHARE = 0.1, ROOM_MOST = 20e6
/**
 * A full store takes nothing more, however small, and the book of these photos has to be kept too: the last ones added
 * go again, a tenth of what is there but no more than 20 MB, and one at least. The trip stays marked as incomplete.
 */
async function makeRoom(id: string, r: CopyResult, has: { relPath: string; size: number }[]): Promise<void> {
  const size = new Map(has.map((p) => [p.relPath, p.size]))
  const enough = Math.min(ROOM_MOST, has.reduce((n, p) => n + p.size, 0) * ROOM_SHARE)
  const gone: string[] = []
  for (let freed = 0; r.added.length && (!gone.length || freed < enough);) {
    const last = r.added.pop()!
    gone.unshift(last)
    freed += size.get(last) ?? 0
  }
  r.full.unshift(...gone)
  if (gone.length) await removePhotos(id, gone)
}

const reason = (e: unknown): string => (e instanceof Error && e.name === 'NotReadableError' ? 'the device did not hand it over' : e instanceof Error ? e.message || e.name : String(e))

export async function copyPhotos(
  trip: DeviceTrip, files: readonly File[], { signal, onProgress }: { signal?: AbortSignal; onProgress?(done: number, total: number): void } = {},
): Promise<CopyResult> {
  const r: CopyResult = { added: [], same: 0, videos: 0, notPhotos: 0, failed: [], full: [], cancelled: false }
  const has = ((await getTrip(trip.id)) ?? trip).photos.map((p) => ({ relPath: p.relPath, size: p.size }))
  const taken = new Set(has.map((p) => p.relPath.toLowerCase()))
  await updateTrip(trip.id, { incomplete: true })
  onProgress?.(0, files.length)

  /** Whether the trip has this very photo. */
  const isHere = async (f: File): Promise<boolean> => {
    for (const p of has) {
      if (p.size !== f.size) continue
      const kept = await getPhoto(trip.id, p.relPath)
      if (kept && await sameBytes(kept, f)) return true
    }
    return false
  }

  for (const [i, f] of files.entries()) {
    if (signal?.aborted) { r.cancelled = true; break }
    const name = nameOf(f)
    if (isVideoPath(name) || f.type.startsWith('video/')) r.videos++
    else if (!isMediaPath(name)) r.notPhotos++
    else if (!f.size) r.failed.push({ name: f.name, why: 'it is empty' })
    else {
      try {
        await f.slice(0, 16).arrayBuffer() // that it can be read at all, before anything is kept
        if (await isHere(f)) r.same++
        else {
          const relPath = freePath(name, taken)
          await putPhoto(trip.id, f, { relPath, size: f.size, type: f.type, lastModified: f.lastModified })
          taken.add(relPath.toLowerCase())
          has.push({ relPath, size: f.size })
          r.added.push(relPath)
        }
      } catch (e) {
        if (isFull(e)) { r.full = files.slice(i).map(nameOf).filter(isMediaPath); break }
        r.failed.push({ name: f.name, why: reason(e) })
      }
    }
    onProgress?.(i + 1, files.length)
  }
  if (r.full.length) await makeRoom(trip.id, r, has)
  else await updateTrip(trip.id, (t) => { const { incomplete: _, ...done } = t; return done })
  return r
}

/** Whether photos of so many bytes fit in what the browser still gives; a little more is needed than they are. */
export async function spaceFor(bytes: number): Promise<{ fits: boolean; needed: number; free: number | null }> {
  const needed = Math.ceil(bytes * 1.05)
  const e = await navigator.storage?.estimate?.().catch(() => null)
  const free = e?.quota === undefined ? null : Math.max(0, e.quota - (e.usage ?? 0))
  return { fits: free === null || needed <= free, needed, free }
}

const NAMED = 8
const names = (all: string[]): string => all.slice(0, NAMED).join(', ') + (all.length > NAMED ? ` and ${all.length - NAMED} more` : '')
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export function copySummary(r: CopyResult): string {
  const n = r.added.length
  return [
    `${n ? count(n, 'photo') : 'No photos'} added${r.cancelled ? ' before you stopped' : ''}.`,
    r.same && `${count(r.same, 'was', 'were')} there already.`,
    r.videos && `${count(r.videos, 'video')} left out.`,
    r.notPhotos && `${count(r.notPhotos, 'other file')} left out.`,
    r.failed.length && `${r.failed.length} could not be read: ${names(r.failed.map((f) => `${f.name} (${f.why})`))}.`,
    r.full.length && `There was no room for ${r.full.length} more: ${names(r.full)}.`,
  ].filter(Boolean).join(' ')
}
