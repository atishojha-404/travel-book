// A trip kept in the browser as the folder the rest of the app works on: read-only, as saving is a download.
import { ReadOnlyFolder, type TripFolder } from './folder'
import { deviceKey, getPhoto, getTrip, type DeviceTrip, type TripPhoto } from './trips'

export function deviceFolder(trip: Pick<DeviceTrip, 'id' | 'name'>): TripFolder {
  const file = async (p: TripPhoto): Promise<File> => {
    const f = await getPhoto(trip.id, p.relPath, p)
    if (!f) throw new DOMException('This photo is no longer kept in the browser.', 'NotFoundError')
    return f
  }
  return {
    name: trip.name,
    key: deviceKey(trip),
    device: trip.id,
    canWrite: false,
    // As it is now: photos may have been added since it was opened.
    async *list() {
      const photos = (await getTrip(trip.id))?.photos ?? [], here = new Set(photos.map((p) => p.relPath))
      for (const p of photos) yield { relPath: p.relPath, size: p.size, file: () => file(p), ...(p.google ? { google: p.google } : {}), ...(p.standIn !== undefined && here.has(p.standIn) ? { standIn: p.standIn } : {}) }
    },
    readText: async () => null,
    getFile: (rel) => getPhoto(trip.id, rel),
    topNames: async () => [...new Set(((await getTrip(trip.id))?.photos ?? []).map((p) => p.relPath.split('/')[0]))],
    async writeFile() { throw new ReadOnlyFolder() },
    listVersionFiles: async () => [],
    async removeVersionFile() { throw new ReadOnlyFolder() },
  }
}
