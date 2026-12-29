import exifr from 'exifr'

// Runtime-agnostic: no DOM or Node APIs, safe in a Web Worker.

export interface MediaItem {
  id: string
  relPath: string
  size: number
  kind: 'jpg' | 'png' | 'heic' | 'dng'
  takenAt: string | null // what the file itself says: local wall-clock, YYYY-MM-DDTHH:mm:ss, no timezone
  camera: string | null // below a named folder, with its path before it (see ./whose)
  /** The path of the named folder it is below (see ./whose). */
  from?: string
  orientation: number
  width: number
  height: number
  gps?: [number, number]
  alt?: number // metres above sea level, only with gps
  speedKmh?: number // GPS speed, only with gps
  utc?: number // ms since 1970 UTC, from the GPS stamp or the camera's UTC offset
  /** Only without takenAt: when Google Photos says it was taken, in ms of world time, and whether that may only be when it was uploaded (see ./google). */
  google?: { utc: number; uploaded?: true }
  /** The id of the photo that stands in for this one: its edited copy, or the same photo in another folder of a download. */
  standIn?: string
  /** Only without takenAt: the day it counts for, from its file name, Google Photos or set by hand, and its time if known (see ./photoDates). */
  dated?: { day: string; time?: string; from: 'name' | 'google' | 'hand' }
  /** Only without takenAt: the day its file name holds, whether or not it counts. */
  nameDay?: string
  /** `nameDay` is what Google Photos says, not the name. */
  dayFrom?: 'google'
  /** That day counts by itself, picked or not, unless one was set by hand. */
  nameCounts?: true
}

export type ExifInfo = Pick<MediaItem, 'takenAt' | 'camera' | 'orientation' | 'width' | 'height' | 'gps' | 'alt' | 'speedKmh' | 'utc'>

const MEDIA_EXT = /\.(jpe?g|png|heic|heif|dng)$/i

export function isMediaPath(path: string): boolean {
  const name = path.split('/').pop() ?? path
  if (name.startsWith('._')) return false
  return MEDIA_EXT.test(name)
}

/** Whether a file was named by a chat app, which takes away what the camera wrote. */
export const isChatName = (relPath: string): boolean =>
  /(?:^|[^a-z])(?:whatsapp|telegram|viber|kakaotalk|line_album|skype|snapchat)(?![a-z])|-wa\d+|(?:^|[^a-z])signal-\d|(?:^|[^a-z0-9])photo_\d{4}-\d{2}-\d{2}[_ ]|^(?:fb_img_|received_|mmexport)\d/i
    .test(relPath.slice(relPath.lastIndexOf('/') + 1))

const VIDEO_EXT = /\.(mov|mp4|m4v|avi|mts|3gp)$/i

/** Videos are listed (so the pick screen can say why they are missing) but never used. */
export function isVideoPath(path: string): boolean {
  const name = path.split('/').pop() ?? path
  return !name.startsWith('._') && VIDEO_EXT.test(name)
}

/** Media kind from the file extension (.jpeg -> jpg, .heif -> heic). Assumes isMediaPath(relPath). */
export function kindFromPath(relPath: string): MediaItem['kind'] {
  const ext = (relPath.split('.').pop() ?? '').toLowerCase()
  if (ext === 'png') return 'png'
  if (ext === 'heic' || ext === 'heif') return 'heic'
  if (ext === 'dng') return 'dng'
  return 'jpg'
}

/** 'YYYY:MM:DD HH:mm:ss' -> 'YYYY-MM-DDTHH:mm:ss'; undefined if malformed or out of range. */
function exifDate(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(v.trim())
  if (!m) return undefined
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number)
  if (y < 1 || h > 23 || mi > 59 || se > 59) return undefined
  const t = new Date(Date.UTC(y, mo - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return undefined
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`
}

function cameraName(make: unknown, model: unknown): string | null {
  const mk = typeof make === 'string' ? make.trim() : ''
  const md = typeof model === 'string' ? model.trim() : ''
  if (!mk && !md) return null
  if (!mk) return md
  if (!md) return mk
  return md.toLowerCase().startsWith(mk.toLowerCase()) ? md : `${mk} ${md}`
}

/** Pixel size from JPEG SOF or PNG IHDR; fallback when EXIF has no dimensions. */
function sniffSize(b: Uint8Array): [number, number] | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b.length >= 24) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    return [dv.getUint32(16), dv.getUint32(20)]
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    let p = 2
    while (p + 9 < b.length) {
      if (b[p] !== 0xff) { p++; continue }
      const marker = b[p + 1]
      if (marker === 0xff) { p++; continue }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { p += 2; continue }
      const len = dv.getUint16(p + 2)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return [dv.getUint16(p + 7), dv.getUint16(p + 5)]
      }
      p += 2 + len
    }
  }
  return null
}

const HEAD_BYTES = 2 << 20

async function parseTags(buf: ArrayBuffer): Promise<Record<string, unknown>> {
  // reviveValues:false keeps dates as raw strings so no timezone conversion happens.
  return ((await exifr.parse(buf, {
    tiff: true, exif: true, gps: true, xmp: false, icc: false, iptc: false,
    reviveValues: false, translateValues: false, mergeOutput: true,
  })) ?? {}) as Record<string, unknown>
}

const HOUR = 3_600_000

/** The top of Everest: a greater height is a plane's or a bad fix. */
const MAX_ALT_M = 8849

/** GPSAltitude (+ GPSAltitudeRef, 1 = below sea level) in metres; undefined outside -450..8849. */
function exifAltitude(tags: Record<string, unknown>): number | undefined {
  const a = Number(tags.GPSAltitude)
  if (typeof tags.GPSAltitude !== 'number' || !Number.isFinite(a)) return undefined
  const ref = tags.GPSAltitudeRef
  const below = (typeof ref === 'number' ? ref : (ref as ArrayLike<number> | undefined)?.[0]) === 1
  const alt = below ? -a : a
  return alt >= -450 && alt <= MAX_ALT_M ? alt : undefined
}

/** km/h in one unit of each GPSSpeedRef. */
const SPEED_UNIT: Record<string, number> = { K: 1, M: 1.609344, N: 1.852 }

/** GPSSpeed (+ GPSSpeedRef: K km/h, M mph, N knots; K when missing) in km/h. */
function exifSpeed(tags: Record<string, unknown>): number | undefined {
  const v = tags.GPSSpeed
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return undefined
  const ref = typeof tags.GPSSpeedRef === 'string' ? tags.GPSSpeedRef.trim().toUpperCase() : ''
  const unit = SPEED_UNIT[ref || 'K']
  return unit === undefined ? undefined : v * unit
}

const MIN = 60_000

/**
 * Exact world time. OffsetTimeOriginal (with the wall clock) wins, because Android writes the GPS stamp at the last
 * location fix, which can be hours old; when a GPS stamp also exists and disagrees by more than 5 minutes, neither is
 * trusted. A GPS stamp alone is kept only when the wall clock minus it is within 2 minutes of a whole multiple of
 * 15 minutes (a real time zone). Either way it must be within 14 h of the wall clock.
 */
function exifUtc(tags: Record<string, unknown>, takenAt: string | null): number | undefined {
  if (!takenAt) return undefined
  const wall = parseWall(takenAt)
  let gpsUtc: number | undefined
  const ts = tags.GPSTimeStamp
  const ds = typeof tags.GPSDateStamp === 'string' ? /^(\d{4}):(\d{2}):(\d{2})/.exec(tags.GPSDateStamp.trim()) : null
  if (ds && Array.isArray(ts) && ts.length === 3 && ts.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    gpsUtc = Date.UTC(+ds[1], +ds[2] - 1, +ds[3], ts[0], ts[1], Math.round(ts[2]))
  }
  let offUtc: number | undefined
  const m = typeof tags.OffsetTimeOriginal === 'string' ? /^([+-])(\d{2}):(\d{2})$/.exec(tags.OffsetTimeOriginal.trim()) : null
  if (m && +m[2] <= 14 && +m[3] <= 59) offUtc = wall - (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) * MIN

  let utc: number | undefined
  if (offUtc !== undefined) {
    if (gpsUtc !== undefined && Number.isFinite(gpsUtc) && Math.abs(gpsUtc - offUtc) > 5 * MIN) return undefined
    utc = offUtc
  } else if (gpsUtc !== undefined) {
    const off = wall - gpsUtc
    const zone = Math.round(off / (15 * MIN)) * 15 * MIN
    if (!(Math.abs(off - zone) <= 2 * MIN)) return undefined
    utc = gpsUtc
  }
  if (utc === undefined || !Number.isFinite(utc) || Math.abs(utc - wall) > 14 * HOUR) return undefined
  return utc
}

export async function readExif(blob: Blob): Promise<ExifInfo> {
  // ArrayBuffers work in browsers, workers and Node alike (exifr's Node build rejects Blob).
  // EXIF almost always sits in the first couple of MB; fall back to the whole file otherwise.
  let tags: Record<string, unknown> = {}
  try { tags = await parseTags(await blob.slice(0, HEAD_BYTES).arrayBuffer()) } catch { /* try full */ }
  // Only re-read in full when the slice held no EXIF/TIFF block at all (e.g. HEIC with late meta);
  // never for PNG, which has no EXIF in practice.
  if (Object.keys(tags).length === 0 && blob.size > HEAD_BYTES && blob.type !== 'image/png') {
    try { tags = await parseTags(await blob.arrayBuffer()) } catch { /* no metadata */ }
  }

  const takenAt = exifDate(tags.DateTimeOriginal) ?? exifDate(tags.CreateDate) ?? exifDate(tags.DateTimeDigitized) ?? exifDate(tags.ModifyDate) ?? exifDate(tags.DateTime) ?? null
  const orientation = typeof tags.Orientation === 'number' ? tags.Orientation : 1

  let width = Number(tags.ExifImageWidth ?? tags.ImageWidth ?? 0)
  let height = Number(tags.ExifImageHeight ?? tags.ImageHeight ?? 0)
  if (!width || !height) {
    const head = new Uint8Array(await blob.slice(0, 1 << 20).arrayBuffer())
    const s = sniffSize(head)
    if (s) [width, height] = s
  }

  const out: ExifInfo = { takenAt, camera: cameraName(tags.Make, tags.Model), orientation, width: width || 0, height: height || 0 }
  const lat = tags.latitude
  const lon = tags.longitude
  if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) out.gps = [lat, lon]
  if (out.gps) {
    const alt = exifAltitude(tags)
    if (alt !== undefined) out.alt = alt
    const speed = exifSpeed(tags)
    if (speed !== undefined) out.speedKmh = speed
  }
  const utc = exifUtc(tags, takenAt)
  if (utc !== undefined) out.utc = utc
  return out
}

// Wall-clock arithmetic is done in UTC fields so results never depend on the viewer's
// timezone or DST. The returned Date's UTC components ARE the corrected local wall-clock time.
export function parseWall(s: string): number {
  const [d, t] = s.split('T')
  const [y, mo, da] = d.split('-').map(Number)
  const [h, mi, se] = t.split(':').map(Number)
  return Date.UTC(y, mo - 1, da, h, mi, se)
}

/** When it was taken by the corrected clock, or null when its time of day isn't known (it may still have a day: dayOf). */
export function correctedTime(item: MediaItem, offsets: Record<string, number>): Date | null {
  const wall = item.takenAt ?? (item.dated?.time ? `${item.dated.day}T${item.dated.time}` : null)
  if (!wall) return null
  // Google's time is not by the camera's clock.
  const off = (item.dated?.from !== 'google' && item.camera && offsets[item.camera]) || 0
  return new Date(parseWall(wall) + off * 60_000)
}

const byTime = (a: { t: number | null; item: MediaItem }, b: { t: number | null; item: MediaItem }): number =>
  a.t !== null && b.t !== null ? a.t - b.t : a.t !== null ? -1 : b.t !== null ? 1 : a.item.relPath.localeCompare(b.item.relPath)

const p2 = (n: number) => String(n).padStart(2, '0')
const dateKey = (d: Date) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`

/** The day (YYYY-MM-DD) a photo counts for, or null. */
export function dayOf(item: MediaItem, offsets: Record<string, number>): string | null {
  const t = correctedTime(item, offsets)
  return t ? dateKey(t) : item.dated?.day ?? null
}

/** The photos by day, each day's in time order and then those without a time in name order; those without a day last. */
export function groupByDay(items: MediaItem[], offsets: Record<string, number>): { day: number; date: string | 'undated'; items: MediaItem[] }[] {
  const dated = new Map<string, { t: number | null; item: MediaItem }[]>()
  const undated: MediaItem[] = []
  for (const item of items) {
    const k = dayOf(item, offsets)
    if (k === null) { undated.push(item); continue }
    const arr = dated.get(k) ?? []
    arr.push({ t: correctedTime(item, offsets)?.getTime() ?? null, item })
    dated.set(k, arr)
  }
  const days = [...dated.keys()].sort().map((date, i) => ({
    day: i + 1,
    date,
    items: dated.get(date)!.sort(byTime).map((x) => x.item),
  }))
  if (undated.length) days.push({ day: days.length + 1, date: 'undated', items: undated })
  return days
}

/** '+1:30', '-0:45', '2' (hours) or '' -> minutes; null when it is not an offset. A clock can be off by years: '+26304:00'. */
export function parseOffset(s: string): number | null {
  const t = s.trim()
  if (!t) return 0
  const m = /^([+-])?(\d{1,6})(?::(\d{1,2}))?$/.exec(t)
  if (!m) return null
  const mins = Number(m[3] ?? 0)
  if (mins > 59) return null
  const total = Number(m[2]) * 60 + mins
  return m[1] === '-' ? -total : total
}

export function formatOffset(minutes: number): string {
  const a = Math.abs(minutes)
  return `${minutes < 0 ? '-' : '+'}${Math.floor(a / 60)}:${p2(a % 60)}`
}
