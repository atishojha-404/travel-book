// Regenerates the synthetic e2e trip folder: npx tsx tests/fixtures/make-trip.ts
// Everything here is generated (no personal photos), except the HEIC sample, which is a
// BSD-3-Clause test image from pillow-heif (see CREDITS.md) and is left untouched.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import piexif from 'piexifjs'
import sharp from 'sharp'
import { jpegPreviewPart, makeDng, rawPart, rgbThumbPart } from './dng'

const DIR = join(import.meta.dirname, 'trip')
const GPS_DIR = join(import.meta.dirname, 'trip-gps')

function svg(w: number, h: number, hue: number, label: string): Buffer {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <rect width="100%" height="100%" fill="hsl(${hue},45%,55%)"/>
  <circle cx="${w * 0.3}" cy="${h * 0.4}" r="${h * 0.22}" fill="hsl(${hue + 40},60%,80%)"/>
  <path d="M0 ${h} L${w * 0.45} ${h * 0.35} L${w * 0.7} ${h * 0.7} L${w * 0.85} ${h * 0.5} L${w} ${h}Z" fill="hsl(${hue + 180},30%,30%)"/>
  <text x="${w / 2}" y="${h * 0.15}" font-size="${h / 10}" text-anchor="middle" fill="#fff" font-family="sans-serif">${label}</text>
</svg>`)
}

/** A coordinate as EXIF degrees/minutes/seconds rationals. */
function dms(v: number): [[number, number], [number, number], [number, number]] {
  const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60)
  return [[d, 1], [m, 1], [Math.round(((a - d) * 60 - m) * 60 * 10000), 10000]]
}

function withExif(jpeg: Buffer, date: string, orientation = 1, gps?: [number, number]): Buffer {
  const exif = piexif.dump({
    '0th': { [piexif.ImageIFD.Make]: 'Synthetic', [piexif.ImageIFD.Model]: 'Fixture Cam', [piexif.ImageIFD.Orientation]: orientation },
    Exif: { [piexif.ExifIFD.DateTimeOriginal]: date },
    ...(gps ? { GPS: {
      [piexif.GPSIFD.GPSLatitudeRef]: gps[0] < 0 ? 'S' : 'N', [piexif.GPSIFD.GPSLatitude]: dms(gps[0]),
      [piexif.GPSIFD.GPSLongitudeRef]: gps[1] < 0 ? 'W' : 'E', [piexif.GPSIFD.GPSLongitude]: dms(gps[1]),
    } } : {}),
  })
  const out = piexif.insert(exif, 'data:image/jpeg;base64,' + jpeg.toString('base64'))
  return Buffer.from(out.split(',')[1], 'base64')
}

// Five photos over two days near Langtang, each with EXIF GPS, for the route map.
async function writeGpsTrip() {
  await mkdir(GPS_DIR, { recursive: true })
  const shots: [string, string, [number, number]][] = [
    ['IMG_0101.JPG', '2024:11:02 08:00:00', [28.158, 85.33]],
    ['IMG_0102.JPG', '2024:11:02 11:00:00', [28.17, 85.355]],
    ['IMG_0103.JPG', '2024:11:02 15:00:00', [28.19, 85.38]],
    ['IMG_0104.JPG', '2024:11:03 09:00:00', [28.21, 85.42]],
    ['IMG_0105.JPG', '2024:11:03 13:00:00', [28.213, 85.5]],
  ]
  for (const [i, [name, date, gps]] of shots.entries()) {
    const jpeg = await sharp(svg(640, 480, i * 60, name)).jpeg({ quality: 80 }).toBuffer()
    await writeFile(join(GPS_DIR, name), withExif(jpeg, date, 1, gps))
  }
}

async function main() {
  await writeGpsTrip()
  await mkdir(DIR, { recursive: true })
  const shots: [string, string, number][] = [
    ['IMG_0001.JPG', '2024:11:02 08:15:00', 1],
    ['IMG_0002.JPG', '2024:11:02 12:40:10', 1],
    ['IMG_0003.JPG', '2024:11:03 07:05:30', 6], // stored landscape, displayed portrait
    ['IMG_0004.JPG', '2024:11:03 16:20:00', 1],
    ['IMG_0005.jpeg', '2024:11:04 09:00:00', 1],
    ['IMG_0006.JPG', '2024:11:04 18:45:00', 1],
  ]
  for (const [i, [name, date, o]] of shots.entries()) {
    const jpeg = await sharp(svg(640, 480, i * 55, name)).jpeg({ quality: 80 }).toBuffer()
    await writeFile(join(DIR, name), withExif(jpeg, date, o))
  }
  const preview = await sharp(svg(640, 480, 300, 'DNG preview')).jpeg({ quality: 80 }).toBuffer()
  const dng = makeDng({ ifd0: rgbThumbPart(64, 48), subIfds: [rawPart(64, 48), jpegPreviewPart(new Uint8Array(preview), 640, 480)] })
  await writeFile(join(DIR, 'RAW_0007.DNG'), dng)
  await writeFile(join(DIR, 'IMG_0008.MOV'), 'not a real movie: the app must ignore .MOV files\n')
  await writeFile(join(DIR, 'IMG_0001.AAE'), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict/></plist>\n')
}

main().catch((e) => { console.error(e); process.exit(1) })
