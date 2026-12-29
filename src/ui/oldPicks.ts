// Whether to say beside the slider that picks changed by hand before the book noted such things may be replaced.
import { untracked } from '../core/choose'
import type { MediaItem } from '../core/media'
import type { Book } from '../core/model'
import type { Features } from '../core/score'
import { personOf } from '../core/whose'

/** How many times photos may have been added since the picks were made. */
const MOST = 8

/**
 * `untracked` for a book that may have got photos since its picks were made, such as a friend's, which are not picked by
 * themselves: the app's picks were made from fewer photos then. `Book.photos` tells which: those of one reading are in the
 * order of their paths, and what comes later stands behind them.
 */
export function pickedByHand(items: MediaItem[], feats: Map<string, Features>, perDay: number, book: Book): boolean {
  if (!untracked(items, feats, perDay, book)) return false
  const picked = new Set(book.picks), known = new Set<string>(), { photos, folders } = book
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
    if (!untracked(items.filter((i) => known.has(i.id)), feats, perDay, book)) return false
  }
  return true
}
