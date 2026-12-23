// Trips whose photos were chosen rather than opened as a folder: copies kept in the browser (IndexedDB), as a page
// cannot come back to photos picked from a gallery. The record of a trip says which photos it has; a photo is stored
// before it is recorded, so one that got in half-way is never listed. The draft, stickers, thumbnails and versions are
// where a folder's are (store.ts, versions.ts), under the trip's key.
import { createStore, del, delMany, get, keys, set, update, values, type UseStore } from 'idb-keyval'
import { deviceKeyOf } from './folder'
import { clearTripData, loadAutosave } from './store'
import { deleteAllVersions } from './versions'

export { isDeviceKey } from './folder'

export interface TripPhoto { relPath: string; size: number; type: string; lastModified: number }
export interface DeviceTrip {
  id: string
  name: string
  createdAt: string
  photos: TripPhoto[]
  /** Copying was begun and has not come to its end. */
  incomplete?: true
  /** The note that the photos came without their places was closed. */
  placeNoteSeen?: true
}

let trips: UseStore | null = null, photos: UseStore | null = null
const tripStore = () => (trips ??= createStore('travel-book-trips', 'trips'))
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
export const MAY_BE_CLEARED = "Your browser may clear trips you haven't opened for a while. Keep your own photos, and press Save in the book now and then to download a copy of it."

export const deviceKey = (t: Pick<DeviceTrip, 'id' | 'name'>): string => deviceKeyOf(t.name, t.id)

export async function listTrips(): Promise<DeviceTrip[]> {
  return (await values<DeviceTrip>(tripStore())).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function getTrip(id: string): Promise<DeviceTrip | null> {
  return (await get<DeviceTrip>(id, tripStore())) ?? null
}

/** Makes a trip with no photos yet, under `name` or, when that is taken, one near it. */
export async function createTrip(name: string): Promise<DeviceTrip> {
  const trip: DeviceTrip = { id: crypto.randomUUID(), name: freeName(name, (await listTrips()).map((t) => t.name)), createdAt: new Date().toISOString(), photos: [] }
  await set(trip.id, trip, tripStore())
  return trip
}

/** When a trip's book was last changed: its draft's time, or when it was made. */
export async function lastChanged(t: DeviceTrip): Promise<string> {
  return (await loadAutosave(deviceKey(t)).catch(() => null))?.savedAt ?? t.createdAt
}

/** Changes a trip's record as it is now; nothing when it is gone. */
export async function updateTrip(id: string, change: Partial<DeviceTrip> | ((t: DeviceTrip) => DeviceTrip)): Promise<void> {
  if (!(await getTrip(id))) return
  await update<DeviceTrip>(id, (t) => (typeof change === 'function' ? change(t!) : { ...t!, ...change }), tripStore())
}

export const isFull = (e: unknown): boolean => e instanceof DOMException && e.name === 'QuotaExceededError'

/** Stores a copy of a photo and records it. */
export async function putPhoto(id: string, file: Blob, meta: TripPhoto): Promise<void> {
  const k = photoKey(id, meta.relPath)
  try {
    await set(k, file, photoStore())
  } catch (e) {
    if (isFull(e)) throw e
    // Safari has had versions that refuse to keep a file ("Error preparing Blob/File data"); its bytes they do keep.
    await set(k, { bytes: await file.arrayBuffer() }, photoStore())
  }
  try {
    await updateTrip(id, (t) => ({ ...t, photos: [...t.photos.filter((p) => p.relPath !== meta.relPath), meta] }))
  } catch (e) {
    await del(k, photoStore()) // not recorded, it would only take up room
    throw e
  }
}

/** Takes photos out of a trip again. */
export async function removePhotos(id: string, relPaths: readonly string[]): Promise<void> {
  // The copies first: with the store full, that is what makes room to write the record.
  await delMany(relPaths.map((p) => photoKey(id, p)), photoStore())
  await updateTrip(id, (t) => ({ ...t, photos: t.photos.filter((p) => !relPaths.includes(p.relPath)) }))
}

export async function getPhoto(id: string, relPath: string): Promise<File | null> {
  const [kept, trip] = await Promise.all([get<Blob | { bytes: ArrayBuffer }>(photoKey(id, relPath), photoStore()), getTrip(id)])
  if (!kept) return null
  const meta = trip?.photos.find((p) => p.relPath === relPath)
  return new File([kept instanceof Blob ? kept : kept.bytes], relPath.slice(relPath.lastIndexOf('/') + 1), { type: meta?.type, lastModified: meta?.lastModified })
}

/** The trip with all that is kept for it. Its record goes last, so that one half deleted is still listed and can be deleted again. */
export async function deleteTrip(id: string): Promise<void> {
  const trip = await getTrip(id)
  if (!trip) return
  const key = deviceKey(trip)
  await deleteAllVersions(trip.name, (_b, v) => v.folderKey === key)
  await clearTripData(key)
  await delMany((await keys(photoStore())).filter((k) => typeof k === 'string' && k.startsWith(`${id}/`)), photoStore())
  await del(id, tripStore())
}
