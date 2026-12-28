// What can be done with the selected things as a whole, and what is said about it. The rules are in core/arrange.ts.
import { useCallback, useState } from 'react'
import { orderElements, type Order } from '../../core/arrange'
import { useBook } from '../useBook'
import type { Selection } from './SpreadView'

export interface Arrange {
  order(to: Order): void
}

/** What was last said. `n` makes the same words news again; `quiet`: only for those who can't see it. */
export interface Said { text: string; n: number; quiet: boolean }

const DONE: Record<Order, string> = { front: 'Now in front of everything', back: 'Now behind everything', forward: 'One step forward', backward: 'One step back' }

export function useSaid(): [Said | null, (text: string, quiet?: boolean) => void] {
  const [said, set] = useState<Said | null>(null)
  return [said, useCallback((text: string, quiet = false) => set((was) => ({ text, quiet, n: (was?.n ?? 0) + 1 })), [])]
}

export function useArrange({ selected, say }: { selected: Selection | null; say(text: string): void }): Arrange {
  const { book, apply } = useBook()
  return {
    order: (to) => {
      if (!selected) return
      const next = orderElements(selected.pageId, [selected.elId], to)(book)
      if (next === book) { say(to === 'front' || to === 'forward' ? 'Already in front' : 'Already at the back'); return }
      apply(() => next)
      say(DONE[to])
    },
  }
}
