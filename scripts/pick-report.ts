// Dev-only tuning aid: npx tsx scripts/pick-report.ts "<trip folder>" [...]
// Reads JPG/PNG (sharp) and HEIC (libheif-js, the same decoder the app uses). Read-only on the source
// folder: everything it writes goes to the git-ignored .local/ folder (contact sheets and a features
// cache, so thresholds can be re-evaluated without decoding again). Never commit those files.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve } from 'node:path'
import sharp from 'sharp'
import { isMediaPath, kindFromPath, readExif, type MediaItem } from '../src/core/media'
import { computeFeatures, isRejected, pickPhotos, qualityScore, MIN_SHARPNESS, MIN_LUMA, MAX_LUMA, MAX_CLIPPED, type Features } from '../src/core/score'

const OUT = resolve(import.meta.dirname, '../.local')
const THUMB_EDGE = 512 // as src/platform/thumbnail.ts: decode to 512 px, then a 256 px grey image
const FEATURE_EDGE = 256

interface HeifImage { get_width(): number; get_height(): number; is_primary(): boolean; display(d: { data: Uint8ClampedArray; width: number; height: number }, cb: (r: unknown) => void): void; free(): void }
interface HeifLib { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[]; decoder: unknown }; heif_context_free(c: unknown): void }
let heif: HeifLib | null = null
const libheif = (): HeifLib => (heif ??= createRequire(import.meta.url)('libheif-js/wasm-bundle') as HeifLib)

async function walk(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...(await walk(p)))
    else if (/\.(jpe?g|png|heic|heif)$/i.test(e.name) && isMediaPath(p)) out.push(p)
  }
  return out.sort()
}

/** Upright 512 px RGB image as a sharp pipeline input. */
async function upright(buf: Buffer, kind: MediaItem['kind']): Promise<sharp.Sharp> {
  if (kind !== 'heic') return sharp(buf).rotate().resize(THUMB_EDGE, THUMB_EDGE, { fit: 'inside', withoutEnlargement: true })
  const lib = libheif()
  const dec = new lib.HeifDecoder()
  const imgs = dec.decode(new Uint8Array(buf))
  try {
    const img = imgs.find((i) => i.is_primary()) ?? imgs[0]
    if (!img) throw new Error('HEIC: no image')
    const width = img.get_width(), height = img.get_height()
    const data = new Uint8ClampedArray(width * height * 4)
    const ok = await new Promise((r) => img.display({ data, width, height }, r))
    if (!ok) throw new Error('HEIC: decode failed')
    const small = await sharp(Buffer.from(data.buffer), { raw: { width, height, channels: 4 } })
      .resize(THUMB_EDGE, THUMB_EDGE, { fit: 'inside', withoutEnlargement: true }).removeAlpha().png().toBuffer()
    return sharp(small)
  } finally {
    for (const i of imgs) i.free()
    if (dec.decoder) lib.heif_context_free(dec.decoder)
  }
}

function reasons(f: Features): string[] {
  const r: string[] = []
  if (f.sharpness < MIN_SHARPNESS) r.push('blurry')
  if (f.meanLuma < MIN_LUMA) r.push('dark')
  if (f.meanLuma > MAX_LUMA) r.push('bright')
  if (f.clipped > MAX_CLIPPED) r.push('clipped')
  if (f.isScreenshot) r.push('screenshot')
  return r
}

async function sheet(tiles: { png: Buffer; color: string }[], out: string) {
  if (!tiles.length) return
  const T = 200, cols = 6, rows = Math.ceil(tiles.length / cols)
  const parts = await Promise.all(tiles.map(async (t, i) => ({
    input: await sharp(t.png).resize(T - 8, T - 8, { fit: 'contain', background: '#222' })
      .extend({ top: 4, bottom: 4, left: 4, right: 4, background: t.color }).jpeg().toBuffer(),
    left: (i % cols) * T, top: Math.floor(i / cols) * T,
  })))
  await sharp({ create: { width: cols * T, height: rows * T, channels: 3, background: '#111' } }).composite(parts).jpeg({ quality: 75 }).toFile(out)
}

interface Cached { item: MediaItem; f: Features }

async function main() {
  await mkdir(OUT, { recursive: true })
  for (const root of process.argv.slice(2)) {
    const name = basename(root).replace(/[^\w-]+/g, '_')
    const cacheFile = join(OUT, `${name}-features.json`)
    let rows: Cached[]
    if (existsSync(cacheFile)) rows = JSON.parse(await readFile(cacheFile, 'utf8'))
    else {
      rows = []
      const paths = await walk(root)
      let n = 0
      for (const p of paths) {
        const id = relative(root, p)
        try {
          const buf = await readFile(p)
          const exif = await readExif(new Blob([buf])).catch(() => ({}))
          const kind = kindFromPath(p)
          const img = await upright(buf, kind)
          const { data, info } = await img.resize(FEATURE_EDGE, FEATURE_EDGE, { fit: 'inside', withoutEnlargement: true })
            .greyscale().raw().toBuffer({ resolveWithObject: true })
          const item: MediaItem = { id, relPath: id, size: buf.length, kind, takenAt: null, camera: null, orientation: 1, width: 0, height: 0, ...exif }
          rows.push({ item, f: computeFeatures(new Uint8ClampedArray(data), info.width, info.height, item) })
        } catch (e) { console.warn(`skip ${id}: ${String(e)}`) }
        if (++n % 50 === 0) console.log(`${name}: ${n}/${paths.length}`)
      }
      await writeFile(cacheFile, JSON.stringify(rows))
    }
    const items = rows.map((r) => r.item)
    const feats = new Map(rows.map((r) => [r.item.id, r.f]))
    const picks = new Set(pickPhotos(items, feats, {}))
    const tally: Record<string, number> = {}
    const rejected = rows.filter((r) => isRejected(r.f))
    for (const r of rejected) for (const why of reasons(r.f)) tally[why] = (tally[why] ?? 0) + 1
    const pct = (k: number) => `${((100 * k) / Math.max(1, rows.length)).toFixed(1)}%`
    console.log(`\n== ${root}`)
    console.log(`thresholds: sharpness<${MIN_SHARPNESS}, luma<${MIN_LUMA} or >${MAX_LUMA}, clipped>${MAX_CLIPPED}`)
    console.log(`photos scored: ${rows.length} (${items.filter((i) => i.kind === 'heic').length} HEIC); picked ${picks.size}`)
    console.log(`rejected ${rejected.length} (${pct(rejected.length)}) ${JSON.stringify(tally)}`)
    const q = (xs: number[], p: number) => xs[Math.floor(p * (xs.length - 1))]
    const sh = rows.map((r) => r.f.sharpness).sort((a, b) => a - b)
    const lu = rows.map((r) => r.f.meanLuma).sort((a, b) => a - b)
    const cl = rows.map((r) => r.f.clipped).sort((a, b) => a - b)
    console.log(`sharpness p1/p5/p10/p50: ${[0.01, 0.05, 0.1, 0.5].map((p) => q(sh, p)?.toFixed(0)).join('/')}`)
    console.log(`meanLuma p1/p5/p95/p99: ${[0.01, 0.05, 0.95, 0.99].map((p) => q(lu, p)?.toFixed(0)).join('/')}; clipped p95/p99: ${[0.95, 0.99].map((p) => q(cl, p)?.toFixed(3)).join('/')}`)
    console.log(`mean quality ${(rows.reduce((s, r) => s + qualityScore(r.f), 0) / Math.max(1, rows.length)).toFixed(2)}`)
    for (const r of rejected) console.log(`  reject ${r.item.relPath}: ${reasons(r.f).join(',')} sharp=${r.f.sharpness.toFixed(0)} luma=${r.f.meanLuma.toFixed(0)} clip=${r.f.clipped.toFixed(3)}`)
    // Contact sheet of the rejects (decoded again: only the rejects, so it is quick).
    const tiles: { png: Buffer; color: string }[] = []
    for (const r of rejected.filter((x) => !x.f.isScreenshot)) {
      const buf = await readFile(join(root, r.item.relPath))
      tiles.push({ png: await (await upright(buf, r.item.kind)).png().toBuffer(), color: '#c33' })
    }
    const out = join(OUT, `${name}-rejects.jpg`)
    await sheet(tiles, out)
    console.log(`reject sheet: ${tiles.length ? out : '(none)'}`)
  }
}
main()
