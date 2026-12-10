// Regenerates the synthetic e2e trip folder: npx tsx tests/fixtures/make-trip.ts
// Everything here is generated (no personal photos), except the HEIC sample, which is a
// BSD-3-Clause test image from pillow-heif (see CREDITS.md) and is left untouched.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import piexif from 'piexifjs'
import sharp from 'sharp'
import { jpegPreviewPart, makeDng, rawPart, rgbThumbPart } from './dng'

const DIR = join(import.meta.dirname, 'trip')

function svg(w: number, h: number, hue: number, label: string): Buffer {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <rect width="100%" height="100%" fill="hsl(${hue},45%,55%)"/>
  <circle cx="${w * 0.3}" cy="${h * 0.4}" r="${h * 0.22}" fill="hsl(${hue + 40},60%,80%)"/>
  <path d="M0 ${h} L${w * 0.45} ${h * 0.35} L${w * 0.7} ${h * 0.7} L${w * 0.85} ${h * 0.5} L${w} ${h}Z" fill="hsl(${hue + 180},30%,30%)"/>
  <text x="${w / 2}" y="${h * 0.15}" font-size="${h / 10}" text-anchor="middle" fill="#fff" font-family="sans-serif">${label}</text>
</svg>`)
}

function withExif(jpeg: Buffer, date: string, orientation = 1): Buffer {
  const exif = piexif.dump({
    '0th': { [piexif.ImageIFD.Make]: 'Synthetic', [piexif.ImageIFD.Model]: 'Fixture Cam', [piexif.ImageIFD.Orientation]: orientation },
    Exif: { [piexif.ExifIFD.DateTimeOriginal]: date },
  })
  const out = piexif.insert(exif, 'data:image/jpeg;base64,' + jpeg.toString('base64'))
  return Buffer.from(out.split(',')[1], 'base64')
}

async function main() {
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
