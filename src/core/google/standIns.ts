// Photos that came twice: the edited copy stands in for its original, and one copy for the same photo in another folder.
// They are only offered apart, never taken away: a saved book may use them, and a person may like the original better.
import type { MediaItem } from '../media'

/** The photos to choose from: without those another stands in for, except the ones that are picked. */
export function offered(items: MediaItem[], picks: readonly string[]): MediaItem[] {
  if (!items.some((i) => i.standIn)) return items
  const picked = new Set(picks)
  return items.filter((i) => !i.standIn || picked.has(i.id))
}

/** Those left out of `offered`. */
export function stoodInFor(items: MediaItem[], picks: readonly string[]): MediaItem[] {
  const picked = new Set(picks)
  return items.filter((i) => i.standIn && !picked.has(i.id))
}
