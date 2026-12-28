// What belongs together in an opened folder that may hold downloads from Google Photos. A name alone proves nothing
// there: a JSON file is read before anything is concluded from its name, and namesakes of one size are compared.
import { fits, readSidecar } from '../core/google/sidecar'
import { sortGoogle, type Found, type Sorted } from '../core/google/sort'
import type { TripFile } from './folder'

/** A larger file is compared by so many samples of so many bytes, the first and the last bytes among them. */
const SAMPLES = 16, SAMPLE = 4096
/** Of namesakes that all differ, so many are compared with each. */
const KINDS = 8
const AT_ONCE = 8

export interface FolderFile extends Found { file: TripFile }
export const jsonText = async (j: FolderFile): Promise<string> => (await j.file.file()).text()

async function each<T>(all: readonly T[], run: (it: T) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, all.length) }, async () => { while (i < all.length) await run(all[i++]) }))
}

/**
 * What two photos of one name and size are told apart by: reading gigabytes whole at every opening would take minutes.
 * It is enough here, as a photo taken for another is not lost: it can be picked under "Other versions".
 */
async function samples(file: File): Promise<Uint8Array> {
  if (file.size <= SAMPLES * SAMPLE) return new Uint8Array(await file.arrayBuffer())
  const out = new Uint8Array(SAMPLES * SAMPLE), step = (file.size - SAMPLE) / (SAMPLES - 1)
  await Promise.all(Array.from({ length: SAMPLES }, async (_, i) => {
    const at = Math.round(i * step)
    out.set(new Uint8Array(await file.slice(at, at + SAMPLE).arrayBuffer()), i * SAMPLE)
  }))
  return out
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

/** `onProgress`: how many photos of how many were compared; not called when there are none to compare. */
export async function sortFolder(photos: readonly FolderFile[], jsons: readonly FolderFile[], videos: readonly FolderFile[], onProgress?: (done: number, total: number) => void): Promise<Sorted<FolderFile>> {
  /** What was read, by file; null for one that is not from Google. */
  const read = new Map<FolderFile, { title: string | null } | null>()
  const sort = () => sortGoogle(photos, jsons, videos, { isIts: (m) => { const got = read.get(m.json); return got === undefined || (got !== null && fits(m, got.title)) } })
  let sorted = sort()
  for (;;) {
    const ask = [...sorted.relied].filter((j) => !read.has(j))
    if (!ask.length) break
    await each(ask, async (j) => { read.set(j, readSidecar(await jsonText(j).catch(() => ''))) })
    sorted = sort()
  }
  if (!sorted.unsettled.length) return sorted
  const total = sorted.unsettled.reduce((n, g) => n + g.length, 0)
  let done = 0, next = 0
  onProgress?.(0, total)
  await each(sorted.unsettled, async (group) => {
    const kinds: { bytes: Uint8Array; content: number }[] = []
    for (const p of group) {
      const bytes = await p.file.file().then(samples).catch(() => null)
      if (bytes) {
        const kind = kinds.find((k) => same(k.bytes, bytes))
        p.content = kind?.content ?? ++next
        if (!kind && kinds.length < KINDS) kinds.push({ bytes, content: p.content })
      }
      onProgress?.(++done, total)
    }
  })
  return sort()
}
