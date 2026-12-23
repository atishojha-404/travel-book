// Makes the pictures an installed app is shown by from the app's own mark (public/favicon.svg): `npm run make-icons`.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url))
const PAPER = '#faf6ee' // --tb-bg
const mark = readFileSync(`${PUBLIC}favicon.svg`)

/** `share`: how much of the picture's width the mark takes. Without `ground` what is around it is clear. */
async function icon(name: string, size: number, share: number, ground?: string) {
  const w = Math.round(size * share), at = Math.round((size - w) / 2)
  const drawn = await sharp(mark, { density: (72 * w) / 48 }).resize(w, w).png().toBuffer()
  await sharp({ create: { width: size, height: size, channels: 4, background: ground ?? { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: drawn, left: at, top: at }]).png({ compressionLevel: 9 }).toFile(PUBLIC + name)
}
await icon('icon-192.png', 192, 1)
await icon('icon-512.png', 512, 1)
// Cut to a circle, a drop or a square with round corners by the system: only the middle is sure to be seen.
await icon('icon-maskable-512.png', 512, 0.66, PAPER)
await icon('apple-touch-icon.png', 180, 0.7, PAPER)
