// Dev-only tuning aid: npx tsx scripts/pick-report.ts "<trip folder>" [...]
// Reads JPG/PNG only (sharp cannot decode HEIC). Read-only on the source folder.
// Contact sheets are written to the git-ignored .local/ folder; never commit them.
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, basename } from 'node:path'
import sharp from 'sharp'
import { isMediaPath, readExif, type MediaItem } from '../src/core/media'
import { computeFeatures, isRejected, pickPhotos, qualityScore, MIN_SHARPNESS, MIN_LUMA, MAX_LUMA, MAX_CLIPPED, type Features } from '../src/core/score'

async function walk(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...(await walk(p)))
    else if (/\.(jpe?g|png)$/i.test(e.name) && isMediaPath(p)) out.push(p)
  }
  return out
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

async function sheet(files: { path: string; label: string; color: string }[], out: string) {
  if (!files.length) return
  const T = 160, cols = 8, rows = Math.ceil(files.length / cols)
  const tiles = await Promise.all(files.map(async (f, i) => ({
    input: await sharp(f.path).rotate().resize(T - 8, T - 8, { fit: 'contain', background: '#222' })
      .extend({ top: 4, bottom: 4, left: 4, right: 4, background: f.color }).jpeg().toBuffer(),
    left: (i % cols) * T, top: Math.floor(i / cols) * T,
  })))
  await sharp({ create: { width: cols * T, height: rows * T, channels: 3, background: '#111' } }).composite(tiles).jpeg({ quality: 70 }).toFile(out)
}

async function main() {
  for (const root of process.argv.slice(2)) {
    const name = basename(root).replace(/[^\w-]+/g, '_')
    const paths = await walk(root)
    const items: MediaItem[] = []
    const feats = new Map<string, Features>()
    const abs = new Map<string, string>()
    for (const p of paths) {
      const buf = await readFile(p)
      const exif = await readExif(new Blob([buf]))
      const id = relative(root, p)
      const item: MediaItem = { id, relPath: id, size: buf.length, kind: /png$/i.test(p) ? 'png' : 'jpg', ...exif }
      const { data, info } = await sharp(buf).rotate().resize(256, 256, { fit: 'inside' }).greyscale().raw().toBuffer({ resolveWithObject: true })
      feats.set(id, computeFeatures(new Uint8ClampedArray(data), info.width, info.height, item))
      items.push(item); abs.set(id, p)
    }
    const picks = new Set(pickPhotos(items, feats, {}))
    const tally: Record<string, number> = {}
    const rejected: { path: string; label: string; color: string }[] = []
    const picked: { path: string; label: string; color: string }[] = []
    let dup = 0, unpicked = 0, undated = 0
    for (const it of items) {
      const f = feats.get(it.id)!
      if (!it.takenAt) undated++
      if (isRejected(f)) {
        for (const r of reasons(f)) tally[r] = (tally[r] ?? 0) + 1
        rejected.push({ path: abs.get(it.id)!, label: reasons(f).join(','), color: '#c33' })
      } else if (picks.has(it.id)) picked.push({ path: abs.get(it.id)!, label: '', color: '#3c3' })
      else if (it.takenAt) unpicked++
    }
    dup = items.length - rejected.length - picked.length - unpicked - undated
    console.log(`\n== ${root}`)
    console.log(`jpg/png files: ${items.length} (HEIC skipped: sharp cannot decode it)`)
    console.log(`picked ${picked.length}, rejected ${rejected.length} ${JSON.stringify(tally)}, near-dup/not chosen ${unpicked + dup}, undated ${undated}`)
    const sh = [...feats.values()].map((f) => f.sharpness).sort((a, b) => a - b)
    const q = (p: number) => sh[Math.floor(p * (sh.length - 1))]?.toFixed(0)
    console.log(`sharpness p10/p25/p50/p90: ${q(0.1)}/${q(0.25)}/${q(0.5)}/${q(0.9)}; mean quality ${(items.reduce((s, i) => s + qualityScore(feats.get(i.id)!), 0) / Math.max(1, items.length)).toFixed(2)}`)
    await sheet(picked, `.local/${name}-picks.jpg`)
    await sheet(rejected, `.local/${name}-rejects.jpg`)
    console.log(`sheets: .local/${name}-picks.jpg, .local/${name}-rejects.jpg`)
  }
}
main()
