// What can be done with the selected things as a whole, and what is said about it. The rules are in core/arrange.ts.
import { useCallback, useState } from 'react'
import { alignElements, orderElements, removeElements, spaceElements, type Align, type Order } from '../../core/arrange'
import { isPanoramaHalf } from '../../core/layout/panorama'
import type { Page } from '../../core/model'
import type { Op } from '../../core/ops'
import { useBook } from '../useBook'
import type { Picked } from './SpreadView'

export interface Arrange {
  /** How many things are selected. */
  count: number
  order(to: Order): void
  align(to: Align): void
  space(way: 'across' | 'down'): void
  remove(): void
  /** Selects everything on the page in use. */
  all(): void
}

/** What was last said. `n` makes the same words news again; `quiet`: only for those who can't see it. */
export interface Said { text: string; n: number; quiet: boolean }
export type Say = (text: string, quiet?: boolean) => void

export const items = (n: number): string => (n === 1 ? '1 item' : `${n} items`)
export const WIDE_ALONE = 'The photo across both pages can only be selected by itself'

const ORDERED: Record<Order, string> = { front: 'Now in front of everything', back: 'Now behind everything', forward: 'One step forward', backward: 'One step back' }
const ALIGNED: Record<Align, string> = { left: 'on the left', middle: 'on their middle', right: 'on the right', top: 'at the top', centre: 'on their centre', bottom: 'at the bottom' }

export function useSaid(): [Said | null, Say] {
  const [said, set] = useState<Said | null>(null)
  return [said, useCallback((text: string, quiet = false) => set((was) => ({ text, quiet, n: (was?.n ?? 0) + 1 })), [])]
}

interface Options {
  picked: Picked | null
  /** Where new things go, and what Select all is about. */
  target: Page | null
  onPick(p: Picked | null): void
  say: Say
}

export function useArrange({ picked, target, onPick, say }: Options): Arrange {
  const { book, apply } = useBook()
  /** One undo step, and its words; `none` when there is nothing to change. */
  const act = (op: Op, done: string, none: string) => {
    const next = op(book)
    if (next === book) { say(none); return }
    apply(() => next)
    say(done)
  }
  const { pageId = '', ids = [] } = picked ?? {}
  return {
    count: ids.length,
    order: (to) => act(orderElements(pageId, ids, to), ORDERED[to], to === 'front' || to === 'forward' ? 'Already in front' : 'Already at the back'),
    align: (to) => act(alignElements(pageId, ids, to), `Lined up ${ALIGNED[to]}`, `Already lined up ${ALIGNED[to]}`),
    space: (way) => act(spaceElements(pageId, ids, way), `Evenly spaced ${way}`, `Already evenly spaced ${way}`),
    remove: () => {
      if (!ids.length) return
      act(removeElements(pageId, ids), `${items(ids.length)} deleted`, 'Nothing to delete')
      onPick(null)
    },
    all: () => {
      const free = target?.elements.filter((e) => !isPanoramaHalf(e)).map((e) => e.id) ?? []
      if (!target || !free.length) { say(target?.elements.length ? WIDE_ALONE : 'Nothing on this page to select'); return }
      onPick({ pageId: target.id, ids: free })
    },
  }
}
