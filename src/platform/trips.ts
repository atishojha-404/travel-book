// Trips whose photos were chosen rather than opened as a folder: copies kept in the browser (IndexedDB), as a page
// cannot come back to photos picked from a gallery. The record of a trip says which photos it has; a photo is stored
// before it is recorded, so one that got in half-way is never listed. The draft, stickers, thumbnails and versions are
// where a folder's are (store.ts, versions.ts), under the trip's key.
import type { GoogleFacts } from '../core/google/sidecar'
import { createStore, del, delMany, get, keys, values, type UseStore } from 'idb-keyval'
import { withRoom } from '../offline/room'
import { deviceKeyOf } from './folder'
import { changeSafely, isFull, putSafely } from './idbWrite'
import { clearTripData, loadAutosave, markDeleted, unmarkDeleted } from './store'
import { TripGone, tellDeleted, tripStore } from './tripGone'
import { deleteAllVersions } from './versions'

export { isDeviceKey } from './folder'
export { TripGone } from './tripGone'

export interface TripPhoto { relPath: string; size: number; type: string; lastModified: number; /** What came with it from Google Photos. */ google?: GoogleFacts
  /** Where in which of the trip's zips it was. */ from?: { zip: number; path: string; content?: number; of?: { path: string; size: number; content?: number } }
  /** The edited copy that is used in its place. */ standIn?: string }
export interface DeviceTrip {
  id: string
  name: string
  createdAt: string
  photos: TripPhoto[]
  /** The zips that were gone through for it, by name. */
  zips?: string[]
  /**
   * Copying was cut short, or not all had room: how many the trip was to have, whether they came in a zip, and which
   * are still to come: from zips (see `markOf`), and the sizes of those that were chosen, as phones give these another
   * name each time. Earlier versions noted neither. `into`: the folders they were for, as `Ravi/`, and '' for the trip's
   * own; left out when they are all its own.
   */
  incomplete?: { chosen: number; zip?: true; due?: number[]; sizes?: number[]; into?: string[] }
  /** The note that the photos came without their places was closed. */
  placeNoteSeen?: true
}

let photos: UseStore | null = null
const photoStore = () => (photos ??= createStore('travel-book-trip-photos', 'photos'))
const photoKey = (id: string, relPath: string) => `${id}/${relPath}`

export const DEFAULT_TRIP_NAME = 'My trip'
const NAME_MAX = 60
/** The name as it can be kept, with a number when it is taken. (`|` divides the parts of a trip's key.) */
export function freeName(name: string, taken: readonly string[]): string {
  // eslint-disable-next-line no-control-regex
  const clean = Array.from(name.replace(/[|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('') || DEFAULT_TRIP_NAME
  for (let n = 1; ; n++) {
    const s = n === 1 ? clean : `${clean} ${n}`
    if (!taken.includes(s)) return s
  }
}

/** The one line said of what a browser may do with trips kept in it. */
export const MAY_BE_CLEARED = "Your browser may clear trips you haven't opened for a while. Keep your own photos, and press Save in the book now and then: the copy it downloads opens on a computer, together with the photos."

export const deviceKey = (t: Pick<DeviceTrip, 'id' | 'name'>): string => deviceKeyOf(t.name, t.id)

export async function listTrips(): Promise<DeviceTrip[]> {
  return (await values<DeviceTrip>(tripStore())).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Whether any trip is kept here. */
export const hasTrips = async (): Promise<boolean> => (await keys(tripStore())).length > 0

export async function getTrip(id: string): Promise<DeviceTrip | null> {
  return (await get<DeviceTrip>(id, tripStore())) ?? null
}

/** Makes a trip with no photos yet, under `name` or, when that is taken, one near it. */
export async function createTrip(name: string): Promise<DeviceTrip> {
  const trip: DeviceTrip = { id: crypto.randomUUID(), name: freeName(name, (await listTrips()).map((t) => t.name)), createdAt: new Date().toISOString(), photos: [] }
  await withRoom(() => putSafely(tripStore(), trip.id, trip))
  return trip
}

/** When a trip's book was last changed: its draft's time, or when it was made. */
export async function lastChanged(t: DeviceTrip): Promise<string> {
  return (await loadAutosave(deviceKey(t)).catch(() => null))?.savedAt ?? t.createdAt
}

/** Changes a trip's record as it is now; false when the trip is gone. */
export function updateTrip(id: string, change: Partial<DeviceTrip> | ((t: DeviceTrip) => DeviceTrip)): Promise<boolean> {
  return withRoom(() => changeSafely<DeviceTrip>(tripStore(), id, (t) => (typeof change === 'function' ? change(t) : { ...t, ...change })))
}

const turns = new Map<string, Promise<unknown>>()
/** One at a time per trip, in all tabs where the browser can say so. */
export function withTrip<T>(id: string, run: () => Promise<T>): Promise<T> {
  const locks = (navigator as { locks?: { request<R>(name: string, f: () => Promise<R>): Promise<R> } }).locks
  if (locks) return locks.request(`travel-book-trip-${id}`, run)
  const p = (turns.get(id) ?? Promise.resolve()).then(run, run)
  turns.set(id, p)
  return p
}

/** Stores a copy of a photo and records it. */
export async function putPhoto(id: string, file: Blob, meta: TripPhoto): Promise<void> {
  const k = photoKey(id, meta.relPath)
  try {
    await withRoom(() => putSafely(photoStore(), k, file))
  } catch (e) {
    if (isFull(e)) throw e
    // Safari has had versions that refuse to keep a file ("Error preparing Blob/File data"); its bytes they do keep.
    const bytes = await file.arrayBuffer()
    await withRoom(() => putSafely(photoStore(), k, { bytes }))
  }
  try {
    if (!(await updateTrip(id, (t) => ({ ...t, photos: [...t.photos.filter((p) => p.relPath !== meta.relPath), meta] })))) throw new TripGone()
  } catch (e) {
    await del(k, photoStore()) // not recorded, it would only take up room
    throw e
  }
}

/** Notes what Google Photos says of photos that are there already, and tells for each which of it was news. All at once, as the record is written whole. */
export async function addFacts(id: string, facts: ReadonlyMap<string, GoogleFacts>): Promise<Map<string, { utc: boolean; gps: boolean }>> {
  const news = new Map<string, { utc: boolean; gps: boolean }>()
  if (facts.size) await updateTrip(id, (t) => ({ ...t, photos: t.photos.map((p) => {
    const google = facts.get(p.relPath), has = p.google
    if (!google) return p
    const is = { utc: has?.utc === undefined && google.utc !== undefined, gps: !has?.gps && !!google.gps }
    if (!is.utc && !is.gps) return p
    news.set(p.relPath, is)
    // A time goes with what is said of it, and a place with its height.
    const { utc, uploaded, gps, alt } = google
    return { ...p, google: { ...has, ...(is.utc ? { utc, ...(uploaded ? { uploaded } : {}) } : {}), ...(is.gps ? { gps, ...(alt !== undefined ? { alt } : {}) } : {}) } }
  }) }))
  return news
}

/** Notes which photos have an edited copy in the trip now, by name; returns those of which that is new. */
export async function addStandIns(id: string, by: ReadonlyMap<string, string>): Promise<string[]> {
  let news: string[] = []
  if (by.size) await updateTrip(id, (t) => {
    const here = new Set(t.photos.map((p) => p.relPath))
    news = []
    return { ...t, photos: t.photos.map((p) => {
      const standIn = by.get(p.relPath)
      if (standIn === undefined || standIn === p.relPath || standIn === p.standIn || !here.has(standIn)) return p
      news.push(p.relPath)
      return { ...p, standIn }
    }) }
  })
  return news
}

/** Takes photos out of a trip again. */
export async function removePhotos(id: string, relPaths: readonly string[]): Promise<void> {
  // The copies first: with the store full, that is what makes room to write the record.
  await delMany(relPaths.map((p) => photoKey(id, p)), photoStore())
  await updateTrip(id, (t) => ({ ...t, photos: t.photos.filter((p) => !relPaths.includes(p.relPath)) }))
}

/** `known`: its record, where that is at hand; reading the trip's for each of many photos takes long. */
export async function getPhoto(id: string, relPath: string, known?: TripPhoto): Promise<File | null> {
  const [kept, trip] = await Promise.all([get<Blob | { bytes: ArrayBuffer }>(photoKey(id, relPath), photoStore()), known ? null : getTrip(id)])
  if (!kept) return null
  const meta = known ?? trip?.photos.find((p) => p.relPath === relPath)
  return new File([kept instanceof Blob ? kept : kept.bytes], relPath.slice(relPath.lastIndexOf('/') + 1), { type: meta?.type, lastModified: meta?.lastModified })
}

/**
 * The trip with all that is kept for it. Its photos go after its record: from then on no other tab can add one, and
 * what is left of them should this be cut short is cleared away by sweepPhotos.
 */
export async function deleteTrip(id: string): Promise<void> {
  const trip = await getTrip(id)
  if (!trip) return
  const key = deviceKey(trip)
  const clear = async () => {
    await deleteAllVersions(trip.name, (_b, v) => v.folderKey === key)
    await clearTripData(key)
  }
  markDeleted(key)
  try {
    await clear()
    await del(id, tripStore())
  } catch (e) {
    unmarkDeleted(key) // still there: what is done in it is kept again
    throw e
  }
  tellDeleted(id)
  // What another window wrote meanwhile; from here on it finds the record gone, and takes it out itself.
  await clear().catch(() => {})
  await delMany((await keys(photoStore())).filter((k) => typeof k === 'string' && k.startsWith(`${id}/`)), photoStore())
}

/** Clears away photos of trips that are no more. A trip has its record before its first photo, so none being made is touched. */
export async function sweepPhotos(): Promise<void> {
  const all = await keys(photoStore()) // before the trips: a photo stored since is of a trip that is there
  const known = new Set(await keys(tripStore()))
  await delMany(all.filter((k) => typeof k === 'string' && !known.has(k.slice(0, k.indexOf('/')))), photoStore())
}
