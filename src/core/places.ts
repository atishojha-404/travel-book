// The offline place list: a packed file of populated places, and the nearest-place lookup over it.
// Layout (little-endian, then gzipped): "TBPL", u32 version (3), u32 count, count x (i32 lat, i32 lon) in
// 1e-4 degrees sorted by 1-degree cell then lat, count x u32 name offsets, count x u8 sizes (low 7 bits
// placeWeight, high bit a section of a city), then the names joined by "\n".
import { haversineKm } from './layout/routeMap'
import type { MediaItem } from './media'
import { PLACE_MAX_CHARS, type Book } from './model'

/**
 * A place to pack. `weight` is placeWeight of its population; a row without one counts as the smallest (0).
 * `section` marks a part of a city, which names a photo only when no town does.
 */
export interface PlaceRow { name: string; lat: number; lon: number; weight?: number; section?: boolean }

export interface PlaceIndex {
  count: number
  lat: Int32Array
  lon: Int32Array
  /** placeWeight of each place, 0 to 127. */
  weight: Uint8Array
  /** Whether a place is a section of a city. */
  section(i: number): boolean
  nameAt(i: number): string
  /** Cell key -> [first, end) place indexes. */
  cells: Map<number, [number, number]>
}

const MAGIC = 'TBPL'
const VERSION = 3
const SCALE = 1e4
const HEADER = 12
const SECTION = 0x80

const cellKey = (lat: number, lon: number) => (Math.floor(lat) + 90) * 360 + (((Math.floor(lon) + 180) % 360 + 360) % 360)
const toFixed = (v: number) => Math.round(v * SCALE)

/** A population on a log scale, 0 to 127: 16 steps for each power of ten, so 10,000 people is 64. */
export const placeWeight = (population: number): number =>
  Math.min(127, Math.round(16 * Math.log10(Math.max(1, population))))

/** The population a weight stands for, to within about 7%. */
const PEOPLE = Array.from({ length: 128 }, (_, weight) => 10 ** (weight / 16))

export function encodePlaces(rows: PlaceRow[]): Uint8Array {
  const sorted = rows
    .map((r) => ({ name: r.name, lat: toFixed(r.lat), lon: toFixed(r.lon), size: (r.weight ?? 0) | (r.section ? SECTION : 0) }))
    .sort((a, b) => cellKey(a.lat / SCALE, a.lon / SCALE) - cellKey(b.lat / SCALE, b.lon / SCALE) || a.lat - b.lat)
  const enc = new TextEncoder()
  const names = sorted.map((r) => enc.encode(r.name))
  const blobLen = names.reduce((n, b) => n + b.length, 0) + Math.max(0, names.length - 1)
  const n = sorted.length
  const out = new Uint8Array(HEADER + n * 13 + blobLen)
  const view = new DataView(out.buffer)
  out.set(enc.encode(MAGIC), 0)
  view.setUint32(4, VERSION, true)
  view.setUint32(8, n, true)
  let offset = 0
  let blob = HEADER + n * 13
  sorted.forEach((r, i) => {
    view.setInt32(HEADER + i * 8, r.lat, true)
    view.setInt32(HEADER + i * 8 + 4, r.lon, true)
    view.setUint32(HEADER + n * 8 + i * 4, offset, true)
    out[HEADER + n * 12 + i] = r.size
    out.set(names[i], blob)
    blob += names[i].length
    offset += names[i].length
    if (i < n - 1) { out[blob++] = 10; offset++ }
  })
  return out
}

export function parsePlaces(bytes: Uint8Array): PlaceIndex {
  if (bytes.length < HEADER || new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) throw new Error('Not a place file')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(4, true) !== VERSION) throw new Error('Unsupported place file version')
  const count = view.getUint32(8, true)
  const offsetsAt = HEADER + count * 8
  const sizesAt = offsetsAt + count * 4
  const blobAt = sizesAt + count
  if (blobAt > bytes.length) throw new Error('Truncated place file')
  const lat = new Int32Array(count)
  const lon = new Int32Array(count)
  const cells = new Map<number, [number, number]>()
  for (let i = 0; i < count; i++) {
    lat[i] = view.getInt32(HEADER + i * 8, true)
    lon[i] = view.getInt32(HEADER + i * 8 + 4, true)
    const key = cellKey(lat[i] / SCALE, lon[i] / SCALE)
    const cell = cells.get(key)
    if (cell) cell[1] = i + 1
    else cells.set(key, [i, i + 1])
  }
  const dec = new TextDecoder()
  const nameAt = (i: number) => {
    const start = view.getUint32(offsetsAt + i * 4, true)
    const end = i + 1 < count ? view.getUint32(offsetsAt + (i + 1) * 4, true) - 1 : bytes.length - blobAt
    return dec.decode(bytes.subarray(blobAt + start, blobAt + end))
  }
  const sizes = bytes.subarray(sizesAt, blobAt)
  const section = (i: number) => (sizes[i] & SECTION) !== 0
  return { count, lat, lon, weight: sizes.map((b) => b & ~SECTION), section, nameAt, cells }
}

const validFix = (lat: number, lon: number) =>
  Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0) &&
  lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180

const MAX_REACH_KM = 25 // Mumbai's point is 17.5 km from the Gateway of India
/** How far (km) a place may be from the photo and still name it: small places only nearby. */
const reachKm = (people: number) => (people < 1e4 ? 7 : people < 1e5 ? 12 : people < 3e6 ? 15 : MAX_REACH_KM)
const REACH = PEOPLE.map(reachKm)
const KM_PER_DEGREE = 111.32

/**
 * The name for a photo taken at (lat, lon), or null (also for an invalid fix). The nearest place alone gives
 * wrong-sounding names at famous spots (the Eiffel Tower is nearest a suburb), so among the places whose reach covers
 * the photo the highest population / (km + 0.5)² wins. Sections of a city count only when there is no other place.
 */
export function nearestPlace(index: PlaceIndex, lat: number, lon: number): string | null {
  if (!validFix(lat, lon)) return null
  const row = Math.floor(lat) + 90
  const col = Math.floor(lon) + 180
  // enough cells to cover the longest reach; degrees of longitude shrink towards the poles
  const rows = Math.ceil(MAX_REACH_KM / KM_PER_DEGREE)
  const lonKm = KM_PER_DEGREE * Math.cos(Math.min(89.9, Math.abs(lat) + rows) * Math.PI / 180)
  const cols = Math.min(179, Math.ceil(MAX_REACH_KM / lonKm))
  let best = -1
  let bestScore = 0
  let bestIsSection = true
  for (let r = Math.max(0, row - rows); r <= Math.min(180, row + rows); r++) {
    for (let c = col - cols; c <= col + cols; c++) {
      const cell = index.cells.get(r * 360 + (((c % 360) + 360) % 360))
      if (!cell) continue
      for (let i = cell[0]; i < cell[1]; i++) {
        const isSection = index.section(i)
        if (isSection && !bestIsSection) continue
        const km = haversineKm({ lat, lon }, { lat: index.lat[i] / SCALE, lon: index.lon[i] / SCALE })
        if (km > REACH[index.weight[i]]) continue
        const score = PEOPLE[index.weight[i]] / (km + 0.5) ** 2
        if (score > bestScore || (bestIsSection && !isSection)) { best = i; bestScore = score; bestIsSection = isSection }
      }
    }
  }
  return best >= 0 ? index.nameAt(best) : null
}

/** Whether any photo without a place has a GPS fix to look up (else the place list need not be loaded). */
export function needsPlaces(book: Book, items: MediaItem[]): boolean {
  const unnamed = new Set(book.photos.filter((p) => p.place === undefined).map((p) => p.id))
  return items.some((i) => i.gps && unnamed.has(i.id))
}

/**
 * Sets `place` on each photo that has none yet and whose item has a GPS fix near a known place. Never overwrites a
 * place already in the book, so a newer place list does not churn saved books. The same book when nothing changes.
 */
export function namePhotos(book: Book, items: MediaItem[], index: PlaceIndex): Book {
  const gps = new Map(items.flatMap((i) => (i.gps ? [[i.id, i.gps] as const] : [])))
  let changed = false
  const photos = book.photos.map((p) => {
    const fix = p.place === undefined ? gps.get(p.id) : undefined
    const name = fix ? nearestPlace(index, fix[0], fix[1]) : null
    if (!name) return p
    changed = true
    return { ...p, place: name.slice(0, PLACE_MAX_CHARS) }
  })
  return changed ? { ...book, photos } : book
}

const DEDUPE_KM = 1
// "Paris 04 Hôtel-de-Ville", "Lyon 03": arrondissements would beat the city's own name in the centre
const DISTRICT = /^\p{L}+ (0[1-9]|1\d|20)( |$)/u
const GONE = new Set(['PPLH', 'PPLCH', 'PPLQ', 'PPLW']) // historical (also capitals), abandoned, destroyed
// GeoNames lists some places with a population of 0: what their feature code suggests instead
const STAND_IN: Record<string, number> = { PPLC: 200_000, PPLA: 50_000, PPLA2: 5_000, PPLA3: 5_000, PPLA4: 2_000 }
const STAND_IN_OTHER = 300
const standIn = (code: string): number => STAND_IN[code] ?? STAND_IN_OTHER
/** Rows GeoNames has wrong at well-known places, by geonameid. Only what is wrong is given. */
const CORRECTIONS: Record<string, { lat?: number; lon?: number; pop?: number }> = {
  2262912: { lat: 38.801, lon: -9.3783 }, // Sintra: listed 36 km south, in the sea
  1283617: { pop: 80_000 }, // Bhaktapur: listed with nobody, so Kathmandu took photos 1 km from its centre
}

/**
 * Populated places (feature class P) from a GeoNames dump, one row per name and spot: a town rather than a section of
 * a city, then the one with the larger known population, then (neither known) the larger stand-in.
 */
export function rowsFromGeonames(tsv: string): PlaceRow[] {
  type Kept = { name: string; lat: number; lon: number; pop: number; code: string; section: boolean }
  const byName = new Map<string, Kept[]>() // only same-name rows are compared, so this stays linear
  for (const line of tsv.split('\n')) {
    const f = line.split('\t')
    if (f.length < 15 || f[6] !== 'P') continue
    if (GONE.has(f[7]) || (f[7] === 'PPLX' && /\d/.test(f[1])) || DISTRICT.test(f[1])) continue // history, numbered districts
    const fix = CORRECTIONS[f[0]]
    const lat = fix?.lat ?? Number(f[4])
    const lon = fix?.lon ?? Number(f[5])
    const name = [...f[1]].every((ch) => ch >= ' ' && ch <= 'ſ') ? f[1] : f[2]
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const pop = fix?.pop ?? (Number(f[14]) || 0)
    const row: Kept = { name, lat, lon, pop, code: f[7], section: f[7] === 'PPLX' }
    const group = byName.get(name) ?? []
    const twin = group.find((k) => haversineKm(k, { lat, lon }) < DEDUPE_KM)
    if (!twin) { group.push(row); byName.set(name, group) }
    else if (row.section === twin.section ? pop > twin.pop || (!pop && !twin.pop && standIn(row.code) > standIn(twin.code)) : twin.section) Object.assign(twin, row)
  }
  return [...byName.values()].flat().map(({ name, lat, lon, pop, code, section }) =>
    ({ name, lat, lon, weight: placeWeight(pop || standIn(code)), section }))
}
