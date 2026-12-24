// What belongs together in an opened folder that may hold downloads from Google Photos. A name alone proves nothing
// there: a JSON file is read before anything is concluded from its name, and namesakes of one size are compared.
import { fits, readSidecar } from '../core/google/sidecar'
import { sortGoogle, type Found, type Sorted } from '../core/google/sort'
import type { TripFile } from './folder'
import { sameBytes } from './sameBytes'

/** Larger ones are not compared, as both have to be read whole. */
const MOST = 50_000_000
/** Of namesakes that all differ, so many are compared with each. */
const KINDS = 8
const AT_ONCE = 8

export interface FolderFile extends Found { file: TripFile }
export const jsonText = async (j: FolderFile): Promise<string> => (await j.file.file()).text()

async function each<T>(all: readonly T[], run: (it: T) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, all.length) }, async () => { while (i < all.length) await run(all[i++]) }))
}

/** `uncompared`: how many were kept beside a namesake only because they are too large to compare. */
export async function sortFolder(photos: readonly FolderFile[], jsons: readonly FolderFile[], videos: readonly FolderFile[]): Promise<Sorted<FolderFile> & { uncompared: number }> {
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
  let uncompared = 0, next = 0
  await each(sorted.unsettled, async (group) => {
    if (group[0].size > MOST) { uncompared += group.length - 1; return }
    const kinds: { file: File; content: number }[] = []
    for (const p of group) {
      const file = await p.file.file().catch(() => null)
      if (!file) continue
      let same: number | undefined
      for (const k of kinds) if (await sameBytes(k.file, file).catch(() => false)) { same = k.content; break }
      p.content = same ?? ++next
      if (same === undefined && kinds.length < KINDS) kinds.push({ file, content: p.content })
    }
  })
  return { ...(sorted.unsettled.length ? sort() : sorted), uncompared }
}
