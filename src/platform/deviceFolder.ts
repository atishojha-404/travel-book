// A trip kept in the browser as the folder the rest of the app works on: read-only, as saving is a download.
import { ReadOnlyFolder, type TripFolder } from './folder'
import { deviceKey, getPhoto, getTrip, type DeviceTrip } from './trips'

export function deviceFolder(trip: Pick<DeviceTrip, 'id' | 'name'>): TripFolder {
  const file = async (relPath: string): Promise<File> => {
    const f = await getPhoto(trip.id, relPath)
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
      for (const p of (await getTrip(trip.id))?.photos ?? []) yield { relPath: p.relPath, size: p.size, file: () => file(p.relPath), ...(p.google ? { google: p.google } : {}) }
    },
    readText: async () => null,
    getFile: (rel) => getPhoto(trip.id, rel),
    async writeFile() { throw new ReadOnlyFolder() },
    listVersionFiles: async () => [],
    async removeVersionFile() { throw new ReadOnlyFolder() },
  }
}
