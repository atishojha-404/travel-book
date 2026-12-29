// Whether to say beside the slider that picks changed by hand before the book noted such things may be replaced.
import { untracked } from '../core/choose'
import type { MediaItem } from '../core/media'
import type { Book } from '../core/model'
import type { Features } from '../core/score'
import { personOf } from '../core/whose'

/** How many times photos may have been added since the picks were made. */
const MOST = 8

/**
 * `untracked` for a book that may have changed since its picks were made, without anyone touching them: it got photos,
 * such as a friend's, which are not picked by themselves, or a clock was corrected, which gives photos another day.
 * `Book.photos` tells which came later: those of one reading are in the order of their paths, and the next stand behind them.
 */
export function pickedByHand(items: MediaItem[], feats: Map<string, Features>, perDay: number, book: Book): boolean {
  const { photos, folders, cameraOffsetsMin } = book
  // As the clocks are, as they were before a friend's was corrected, and before any was.
  const owners = Object.fromEntries(Object.entries(cameraOffsetsMin).filter(([c]) => !personOf(c, folders)))
  const all = Object.keys(cameraOffsetsMin).length, some = Object.keys(owners).length
  const books = [book, ...(some < all ? [{ ...book, cameraOffsetsMin: owners }] : []), ...(some ? [{ ...book, cameraOffsetsMin: {} }] : [])]
  const byHand = (among: MediaItem[]) => books.every((b) => untracked(among, feats, perDay, b))
  if (!byHand(items)) return false
  const picked = new Set(book.picks), known = new Set<string>()
  const last = photos.findLastIndex((p) => picked.has(p.id)), here = new Set(items.map((i) => i.id))
  const starts: number[] = []
  let prev: string | null = null
  photos.forEach((p, k) => {
    if (!here.has(p.id)) return
    if (k > last && prev !== null && (prev.localeCompare(p.relPath) > 0 || personOf(prev, folders)?.path !== personOf(p.relPath, folders)?.path)) starts.push(k)
    prev = p.relPath
  })
  let k = 0
  for (const start of starts.slice(0, MOST)) {
    for (; k < start; k++) known.add(photos[k].id)
    if (!byHand(items.filter((i) => known.has(i.id)))) return false
  }
  return true
}
