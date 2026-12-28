// What belongs together in an opened folder that may hold downloads from Google Photos. A name alone proves nothing
// there: a JSON file is read before anything is concluded from its name, and namesakes of one size are compared.
import { readSidecar } from '../core/google/sidecar'
import { sortCalmly, type Found, type Sorted } from '../core/google/sort'
import { breathe } from './breathe'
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
  const step = (file.size - SAMPLE) / (SAMPLES - 1), at = (i: number) => Math.round(i * step)
  const part = file.size <= SAMPLES * SAMPLE ? file : new Blob(Array.from({ length: SAMPLES }, (_, i) => file.slice(at(i), at(i) + SAMPLE)))
  return new Uint8Array(await part.arrayBuffer()) // read in one go, which is much quicker than one by one
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

/** `onProgress`: how many photos of how many were compared; not called when there are none to compare. */
export async function sortFolder(photos: readonly FolderFile[], jsons: readonly FolderFile[], videos: readonly FolderFile[], onProgress?: (done: number, total: number) => void): Promise<Sorted<FolderFile>> {
  /** What was read, by file; null for one that is not from Google. */
  const titles = new Map<FolderFile, { title: string | null } | null>()
  const sort = () => sortCalmly(photos, jsons, videos, { read: (j) => titles.get(j) }, breathe)
  const settled = async () => {
    for (;;) {
      const sorted = await sort()
      if (!sorted.unread.size) return sorted
      await each([...sorted.unread], async (j) => { titles.set(j, readSidecar(await jsonText(j).catch(() => ''))) })
    }
  }
  const sorted = await settled()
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
  return settled() // knowing which photos are the same may bring up files that say more of them
}
