import piexif from 'piexifjs'

// Smallest valid 1x1 JPEG; EXIF is injected with piexifjs. Generated in memory, no personal photos.
const BASE_JPEG =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='

export interface FixtureExif {
  dateTimeOriginal?: string // 'YYYY:MM:DD HH:mm:ss'
  createDate?: string
  dateTime?: string
  make?: string
  model?: string
  orientation?: number
  gps?: [number, number]
  alt?: number // metres; negative -> GPSAltitudeRef 1
  speed?: number // GPSSpeed, in the unit of speedRef
  speedRef?: string // GPSSpeedRef: 'K', 'M' or 'N'; left out when undefined
  gpsStamp?: { date: string /* 'YYYY:MM:DD' */; time: [number, number, number] }
  offset?: string // '+05:45', written as OffsetTimeOriginal
}

function rational(v: number): [[number, number], [number, number], [number, number]] {
  const a = Math.abs(v)
  const d = Math.floor(a)
  const m = Math.floor((a - d) * 60)
  const s = Math.round(((a - d) * 60 - m) * 60 * 100)
  return [[d, 1], [m, 1], [s, 100]]
}

export function makeJpeg(e: FixtureExif): Uint8Array {
  const zeroth: Record<number, unknown> = {}
  const exif: Record<number, unknown> = {}
  const gps: Record<number, unknown> = {}
  if (e.make) zeroth[piexif.ImageIFD.Make] = e.make
  if (e.model) zeroth[piexif.ImageIFD.Model] = e.model
  if (e.orientation) zeroth[piexif.ImageIFD.Orientation] = e.orientation
  if (e.dateTime) zeroth[piexif.ImageIFD.DateTime] = e.dateTime
  if (e.dateTimeOriginal) exif[piexif.ExifIFD.DateTimeOriginal] = e.dateTimeOriginal
  if (e.createDate) exif[piexif.ExifIFD.DateTimeDigitized] = e.createDate
  if (e.gps) {
    gps[piexif.GPSIFD.GPSLatitudeRef] = e.gps[0] >= 0 ? 'N' : 'S'
    gps[piexif.GPSIFD.GPSLatitude] = rational(e.gps[0])
    gps[piexif.GPSIFD.GPSLongitudeRef] = e.gps[1] >= 0 ? 'E' : 'W'
    gps[piexif.GPSIFD.GPSLongitude] = rational(e.gps[1])
  }
  if (e.alt !== undefined) {
    gps[piexif.GPSIFD.GPSAltitudeRef] = e.alt < 0 ? 1 : 0
    gps[piexif.GPSIFD.GPSAltitude] = [Math.round(Math.abs(e.alt) * 10), 10]
  }
  if (e.speed !== undefined) gps[piexif.GPSIFD.GPSSpeed] = [Math.round(e.speed * 10), 10]
  if (e.speedRef) gps[piexif.GPSIFD.GPSSpeedRef] = e.speedRef
  if (e.gpsStamp) {
    gps[piexif.GPSIFD.GPSDateStamp] = e.gpsStamp.date
    gps[piexif.GPSIFD.GPSTimeStamp] = e.gpsStamp.time.map((n) => [n, 1])
  }
  // piexifjs predates EXIF 2.31 and does not know OffsetTimeOriginal (0x9011).
  if (e.offset) {
    piexif.TAGS.Exif[0x9011] = { name: 'OffsetTimeOriginal', type: 'Ascii' }
    exif[0x9011] = e.offset
  }
  const bytes = piexif.dump({ '0th': zeroth, Exif: exif, GPS: gps })
  const out = piexif.insert(bytes, 'data:image/jpeg;base64,' + BASE_JPEG)
  const bin = atob(out.split(',')[1])
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export function fixtureBlob(e: FixtureExif): Blob {
  return new Blob([makeJpeg(e) as BlobPart], { type: 'image/jpeg' })
}
