// A made-up trip as friends share it: camera photos, photos sent by WhatsApp inside and outside the trip's days, and
// photos that say nothing about when they were taken. Written where a test asks for it; every picture is generated.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import piexif from 'piexifjs'
import sharp from 'sharp'

/** A landscape no other index looks like, so that none is taken for a near-copy of another. */
function picture(i: number, w: number, h: number): Buffer {
  let s = (i + 1) * 7919
  const r = () => (s = (s * 48271) % 2147483647) / 2147483647
  const hue = Math.round(r() * 360)
  const hills = Array.from({ length: 4 }, (_, k) => {
    const y = h * (0.35 + k * 0.15)
    return `<path d="M0 ${h} L0 ${y + r() * 60} ${Array.from({ length: 6 }, (_, j) => `L${((j + 1) * w) / 6} ${y + (r() - 0.5) * h * 0.4}`).join(' ')} L${w} ${h}Z" fill="hsl(${(hue + 120 + k * 25) % 360},${25 + k * 8}%,${58 - k * 11}%)"/>`
  }).join('')
  const dots = Array.from({ length: 40 }, () => `<rect x="${r() * w}" y="${r() * h}" width="${8 + r() * 50}" height="${8 + r() * 50}" fill="hsl(${Math.round(r() * 360)},45%,${30 + r() * 45}%)"/>`).join('')
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${hue},50%,65%)"/><circle cx="${r() * w}" cy="${h * 0.25}" r="${h * 0.12}" fill="hsl(${(hue + 40) % 360},80%,85%)"/>${hills}${dots}</svg>`)
}

export async function writePhoto(path: string, i: number, taken?: string): Promise<void> {
  const jpeg = await sharp(picture(i, 1200, 900)).jpeg({ quality: 80 }).toBuffer()
  if (!taken) { writeFileSync(path, jpeg); return }
  const exif = piexif.dump({ '0th': { [piexif.ImageIFD.Make]: 'Synthetic', [piexif.ImageIFD.Model]: 'Fixture Cam' }, Exif: { [piexif.ExifIFD.DateTimeOriginal]: taken }, GPS: {} })
  writeFileSync(path, Buffer.from(piexif.insert(exif, 'data:image/jpeg;base64,' + jpeg.toString('base64')).split(',')[1], 'base64'))
}

/** Six camera photos on 5, 6 and 8 Nov 2024; five sent on 5-7 Nov and one on 1 Dec; `unknown` that say nothing. */
export async function writeChatTrip(dir: string, unknown = 4): Promise<void> {
  mkdirSync(dir, { recursive: true })
  const shots: [string, string?][] = [
    ['DSC_0001.JPG', '2024:11:05 08:10:00'], ['DSC_0002.JPG', '2024:11:05 13:30:00'], ['DSC_0003.JPG', '2024:11:06 09:00:00'],
    ['DSC_0004.JPG', '2024:11:06 17:45:00'], ['DSC_0005.JPG', '2024:11:08 07:20:00'], ['DSC_0006.JPG', '2024:11:08 12:00:00'],
    ['IMG-20241105-WA0001.jpg'], ['IMG-20241105-WA0002.jpg'], ['IMG-20241107-WA0003.jpg'], ['WhatsApp Image 2024-11-07 at 18.02.11.jpeg'], ['IMG-20241106-WA0004.jpg'],
    ['IMG-20241201-WA0005.jpg'],
    ...Array.from({ length: unknown }, (_, i): [string] => [`photo ${i + 1}.jpg`]),
  ]
  for (const [i, [name, taken]] of shots.entries()) await writePhoto(join(dir, name), i, taken)
}
