// Loads the bundled place list (public/places/places.bin.gz) from the app's own origin, once.
import { gunzipSync } from 'fflate'
import { parsePlaces, type PlaceIndex } from '../core/places'
import { loadFile } from './latePart'
import { publicUrl } from './publicUrl'

let cached: Promise<PlaceIndex | null> | null = null

/** The place index, or null when it cannot be had (the app then carries on without place names). */
export function loadPlaces(fetchFn: (url: string) => Promise<Response> = loadFile): Promise<PlaceIndex | null> {
  // Only a success is kept: a failed load (offline dev server, say) is tried again next time.
  cached ??= read(fetchFn).then((index) => { if (!index) cached = null; return index })
  return cached
}

async function read(fetchFn: (url: string) => Promise<Response>): Promise<PlaceIndex | null> {
  try {
    const res = await fetchFn(publicUrl('places/places.bin.gz'))
    if (!res.ok) return null
    const bytes = new Uint8Array(await res.arrayBuffer())
    // A server may send it with Content-Encoding: gzip, and then the browser has already unpacked it.
    return parsePlaces(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes)
  } catch {
    return null
  }
}
