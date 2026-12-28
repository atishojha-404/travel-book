// What can be done with the selected things as a whole, and what is said about it. The rules are in core/arrange.ts.
import { useCallback, useState } from 'react'
import { alignElements, orderElements, removeElements, spaceElements, type Align, type Order } from '../../core/arrange'
import { canCut, copyElements, pasted, pasteElements, type Clip } from '../../core/clipboard'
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
  copy(): void
  cut(): void
  paste(): void
  /** Copies beside the originals; what was copied before stays so. */
  duplicate(): void
  /** Something was copied or cut in this trip. */
  canPaste: boolean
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
  /** What was copied or cut, and keeping it: it lives as long as the trip is open. */
  clip: Clip | null
  onClip(c: Clip): void
  say: Say
}

export function useArrange({ picked, target, onPick, clip, onClip, say }: Options): Arrange {
  const { book, apply } = useBook()
  /** One undo step, and its words; `none` when there is nothing to change. */
  const act = (op: Op, done: string, none: string) => {
    const next = op(book)
    if (next === book) { say(none); return }
    apply(() => next)
    say(done)
  }
  const { pageId = '', ids = [] } = picked ?? {}
  const put = (what: Clip, to: string, done: (n: number) => string) => {
    const made = pasted(book, what, to)
    if (typeof made === 'string') { say(made === 'full' ? 'This page is full' : 'What was copied is no longer in the book'); return }
    apply(pasteElements(to, made, what.stickers))
    onPick({ pageId: to, ids: made.map((e) => e.id) })
    say(done(made.length))
  }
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
    copy: () => {
      const got = copyElements(book, pageId, ids)
      if (!got) { if (ids.length) say('An empty text can\'t be copied'); return }
      onClip(got)
      say(`${items(got.elements.length)} copied`)
    },
    cut: () => {
      const got = copyElements(book, pageId, ids, true)
      if (!got) { if (ids.length) say('A photo across both pages can\'t be cut. Copy it, or go back to one page.'); return }
      onClip(got)
      apply(removeElements(pageId, got.elements.filter(canCut).map((e) => e.id)))
      onPick(null)
      say(`${items(got.elements.length)} cut`)
    },
    paste: () => {
      if (!clip) { say('Nothing copied yet'); return }
      if (target) put(clip, target.id, (n) => `${items(n)} pasted on page ${book.pages.indexOf(target) + 1}`)
    },
    duplicate: () => {
      const got = copyElements(book, pageId, ids)
      if (got) put(got, pageId, (n) => `${items(n)} duplicated`)
      else if (ids.length) say('An empty text can\'t be copied')
    },
    canPaste: clip !== null,
    all: () => {
      const free = target?.elements.filter((e) => !isPanoramaHalf(e)).map((e) => e.id) ?? []
      if (!target || !free.length) { say(target?.elements.length ? WIDE_ALONE : 'Nothing on this page to select'); return }
      onPick({ pageId: target.id, ids: free })
      say(`${free.length} selected`, true)
    },
  }
}
